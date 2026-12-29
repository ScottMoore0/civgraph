#!/usr/bin/env python3
"""Build the Seanad Eireann election files from IrelandElection.com's parsed contests and the
Oireachtas members harvest (harvest_seanad.py).

Writes, for each Seanad general election whose count is on file (2002-2025):
  data/elections-source/data/elections/seanad-eireann/<date>/<contest>.json  (+ _index.json)
  the seanad-eireann body of data/elections-source/data/elections_index.json
  the Seanad links of data/elections/persons/official-person-ids.json (system oireachtas: the
    member code of each elected senator, matched in the Oireachtas list of that Seanad's members
    for the same panel or university)
and prints the arithmetic checks and the winners it could not match (the doubtful ones), which
it also writes to the report file given with --report. Then the contests whose sources name only
the winners (winners_only.py): the general elections of 1938-1997 and the by-elections.

An election is filed under the day the Oireachtas gives as the start of that Seanad's term
(api.oireachtas.ie houses): polling for a Seanad general election runs by post over several
weeks, and the term starts when the panel polls close. A contest is written only when its count
adds up (see check_contest); one that does not is read from the official result volume where
data/elections/seanad-official-counts.json holds it (official_counts.py), else reported and left
out, never forced.

  python scripts/ingest/seanad/build_seanad.py --ie <irelandelection structured dir> [--report <csv>] [--official-only]
--official-only writes just the contests of seanad-official-counts.json, adding them to the
election files, the index and the links already on file.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import runpy
import sys
import unicodedata
from pathlib import Path
from types import SimpleNamespace

REPO = Path(__file__).resolve().parents[3]
CACHE = REPO / '.cache' / 'seanad'
OUT = REPO / 'data' / 'elections-source' / 'data' / 'elections' / 'seanad-eireann'
INDEX = REPO / 'data' / 'elections-source' / 'data' / 'elections_index.json'
OFFICIAL = REPO / 'data' / 'elections' / 'persons' / 'official-person-ids.json'
CHECKS = REPO / 'data' / 'elections' / 'persons' / 'seanad-member-checks.csv'
BODY = 'Seanad Éireann'
SLUG = 'seanad-eireann'
# IrelandElection.com numbers the Seanad general elections from 250 (April 1938, the 2nd Seanad).
IE_FIRST_ELECTION, FIRST_HOUSE = 250, 2
PANELS = ['Administrative Panel', 'Agricultural Panel', 'Cultural and Educational Panel', 'Industrial and Commercial Panel', 'Labour Panel']
UNIVERSITIES = ['National University of Ireland', 'University of Dublin']
CONTESTS = PANELS + UNIVERSITIES
PAPER_VALUE = 1000  # Seanad Electoral (Panel Members) Act 1947, Second Schedule: each paper is worth 1,000
PARTY_LABELS = {'Labour Party': 'Irish Labour', 'Green Party': 'Green', 'Solidarity - People Before Profit': 'Solidarity-PBP'}
PANEL_ELECTORATE = ('the members of the incoming Dáil, the outgoing Seanad and the city and county councils '
                    '(Seanad Electoral (Panel Members) Act 1947, s. 44)')
UNIVERSITY_ELECTORATE = {
    'National University of Ireland': "the university's graduates who are Irish citizens and registered (Seanad Electoral (University Members) Act 1937)",
    'University of Dublin': "the university's graduates and scholars who are Irish citizens and registered (Seanad Electoral (University Members) Act 1937)",
}
IE_OFFICIAL: dict[str, set[str]] = {}
CHECKED: dict[tuple[str, str, str], dict] = {}
USED_CHECKS: set[tuple[str, str, str]] = set()
OIREACHTAS_MEMBER_URL = 'https://www.oireachtas.ie/en/members/member/{id}/'


def fold(text: str) -> str:
    text = unicodedata.normalize('NFKD', str(text or '')).encode('ascii', 'ignore').decode('ascii').lower()
    text = re.sub(r"[’'`.]", '', text)
    return re.sub(r'[^a-z0-9]+', ' ', text).strip()


def slugify(text: str) -> str:
    return fold(text).replace(' ', '-')


def houses() -> dict[int, dict]:
    doc = json.loads((CACHE / 'oireachtas' / 'houses.json').read_text(encoding='utf-8'))
    return {int(r['house']['houseNo']): r['house'] for r in doc['results'] if str(r['house']['houseNo']).isdigit()}


def members_of(house_no: int) -> list[dict]:
    """The members elected to a panel or university at the start of a term: code, names, contest."""
    doc = json.loads((CACHE / 'oireachtas' / f'house-{house_no}.json').read_text(encoding='utf-8'))
    out = []
    for row in doc['results']:
        member = row['member']
        for wrapped in member['memberships']:
            ms = wrapped['membership']
            if ms['house']['houseCode'] != 'seanad' or str(ms['house']['houseNo']) != str(house_no):
                continue
            for rep in ms['represents']:
                contest = rep['represent']['showAs']
                if contest in CONTESTS:
                    out.append({'code': member['memberCode'], 'name': member['fullName'], 'first': member.get('firstName') or '',
                                'last': member.get('lastName') or '', 'contest': contest, 'start': ms['dateRange']['start']})
    return out


def match_winner(name: str, contest: str, members: list[dict], term_start: str) -> tuple[dict | None, str]:
    """The Oireachtas member a winner is: one of those seated for the same panel or university
    within four months of the term's start, by the same name (accents, punctuation and spacing
    aside), else the only one with the same surname and first initial, else the only one with
    the same surname."""
    seen, pool = set(), []
    for m in members:
        if m['contest'] == contest and abs(day_number(m['start']) - day_number(term_start)) <= 120 and m['code'] not in seen:
            seen.add(m['code'])
            pool.append(m)
    compact = lambda text: fold(text).replace(' ', '')
    exact = [m for m in pool if compact(m['name']) == compact(name)]
    if len(exact) == 1:
        return exact[0], 'name'
    words = fold(name).split()
    surname = lambda m: compact(m['last']).endswith(compact(words[-1])) if words else False
    near = [m for m in pool if surname(m) and fold(m['first'])[:1] == words[0][:1]]
    if len(near) == 1:
        return near[0], 'surname and initial'
    by_surname = [m for m in pool if surname(m)]
    if len(by_surname) == 1:
        return by_surname[0], 'surname alone'
    return None, f'{len(exact)} by name, {len(near)} by surname and initial, {len(by_surname)} by surname'


def member_checks() -> dict[tuple[str, str, str], dict]:
    """The winners whose match was checked by hand (data/elections/persons/seanad-member-checks.csv):
    each row names the election, contest and winner as written, the Oireachtas member code, the
    verdict ('accept': join to that code; 'unjoined': no code; winners_only.py also reads
    'accept-without-ie-id', join to the code but carry no IrelandElection.com person id; 'not-elected': a losing
    candidate who sat in another term, joined to that code, IrelandElection.com's person id not carried; and 'not-seated', the
    Oireachtas record is no winner of that contest) and the evidence (the member's panel or
    university and term in the Oireachtas record). Keyed by (election, contest, name), a
    not-seated row by (election, contest, member code)."""
    if not CHECKS.exists():
        return {}
    with open(CHECKS, encoding='utf-8', newline='') as handle:
        rows = list(csv.DictReader(handle))
    out = {}
    for row in rows:
        # A not-seated row (an Oireachtas record that is no winner) is keyed by its member code.
        key = (row['election'], row['contest'], row['oireachtas_code'] if row['verdict'] == 'not-seated' else row['name'])
        if key in out or row['verdict'] not in ('accept', 'accept-without-ie-id', 'not-elected', 'unjoined', 'not-seated'):
            sys.exit(f'FAIL: {CHECKS.name}: {key} is listed twice or has an unknown verdict')
        out[key] = row
    return out


def checked_member(name: str, contest: str, date: str, members: list[dict], found: dict | None) -> tuple[dict | None, str] | None:
    """A winner the checks file lists: the member it names (who must sit for the same contest in
    this term, and must be the one the name match found, if it found one), or none if the verdict
    is 'unjoined'. None when the winner is not listed."""
    check = CHECKED.get((f'{SLUG}__{date}', contest, name))
    if not check:
        return None
    USED_CHECKS.add((f'{SLUG}__{date}', contest, name))
    if check['verdict'] == 'unjoined':
        return None, 'checked: kept unjoined'
    code = check['oireachtas_code']
    if found and found['code'] != code:
        sys.exit(f"FAIL: {CHECKS.name}: {date} {contest} {name} names {code}, but the member list matches {found['code']}")
    member = next((m for m in members if m['code'] == code and m['contest'] == contest), None)
    if not member:
        sys.exit(f'FAIL: {CHECKS.name}: {code} does not sit for {contest} in the Seanad of {date}')
    return member, 'checked'


def day_number(iso: str) -> int:
    from datetime import date
    return date.fromisoformat(iso[:10]).toordinal()


def ie_official_ids() -> dict[str, set[str]]:
    """The Oireachtas member codes the person registry already holds with each IrelandElection.com
    person id (data/elections/persons/person_registry.json, as committed)."""
    registry = json.loads((REPO / 'data' / 'elections' / 'persons' / 'person_registry.json').read_text(encoding='utf-8'))
    out: dict[str, set[str]] = {}
    for entity in registry['entities']:
        codes = {i for i in entity.get('officialPersonIds') or [] if i.startswith('oireachtas:')}
        for source_id in entity.get('sourcePersonIds') or []:
            if source_id.startswith('ie:') and codes:
                out.setdefault(source_id, set()).update(codes)
    return out


def check_contest(contest: str, ie: dict) -> list[str]:
    """The arithmetic: first preferences add up to the valid poll (valued at 1,000 a paper on a
    panel), the quota is the Droop quota of that poll, no count's total exceeds it, and the
    winners fill the seats."""
    problems = []
    seats = int(ie['seats'])
    value = PAPER_VALUE if contest in PANELS else 1
    firsts = [c['first_pref'] or 0 for c in ie['candidates']]
    poll = sum(firsts)
    quota = poll // (seats + 1) + 1
    if ie.get('quota') and int(ie['quota']) != quota:
        problems.append(f'quota {ie["quota"]}, but the first preferences ({poll}) over {seats} seats give {quota}')
    if ie.get('valid') and poll > int(ie['valid']) * value:
        problems.append(f'first preferences add up to {poll}, more than the valid poll {ie["valid"]} x {value}')
    for n in range(max((len(c['counts']) for c in ie['candidates']), default=0)):
        total = sum((c['counts'][n] or 0) for c in ie['candidates'] if n < len(c['counts']) and c['counts'][n] is not None)
        if total > poll:
            problems.append(f'count {n + 1} totals {total}, more than the valid poll {poll}')
    for c in ie['candidates']:
        counts, transfers = c['counts'], c['transfers']
        for n in range(1, len(counts)):
            if counts[n] is None or counts[n - 1] is None or transfers[n] is None:
                continue
            if counts[n - 1] + transfers[n] != counts[n]:
                problems.append(f'{c["name"]}: count {n} {counts[n - 1]} {transfers[n]:+d} is not count {n + 1} {counts[n]}')
    elected = sum(1 for c in ie['candidates'] if c['elected'])
    if elected != seats:
        problems.append(f'{elected} elected for {seats} seats')
    return problems


def contest_file(contest: str, date: str, house: dict, ie: dict, links: list, doubtful: list, members: list) -> dict:
    panel = contest in PANELS
    seats = int(ie['seats'])
    rows = []
    for index, cand in enumerate(sorted(ie['candidates'], key=lambda c: -(c['first_pref'] or 0))):
        name = cand['name']
        counts = cand['counts']
        last = max((n for n, v in enumerate(counts) if v is not None), default=0)
        decided = cand.get('elected_at_count') if cand['elected'] else last + 1
        party = PARTY_LABELS.get(cand['party'], cand['party']) or ''
        for n, total in enumerate(counts):
            if total is None:
                continue
            status = ''
            if cand['elected'] and n + 1 == cand.get('elected_at_count'):
                status = 'Elected'
            elif not cand['elected'] and n == last:
                status = 'Excluded'
            transfer = cand['transfers'][n] if n < len(cand['transfers']) else None
            rows.append({
                'Candidate_Id': str(index + 1),
                'Count_Number': str(n + 1),
                'Firstname': name.split(' ', 1)[0],
                'Surname': name.split(' ', 1)[1] if ' ' in name else '',
                'candidateName': name,
                'Party_Name': party,
                'Candidate_First_Pref_Votes': str(cand['first_pref'] or 0),
                'Transfers': '' if transfer is None else str(transfer),
                'Total_Votes': str(total),
                'Status': status,
                'Occurred_On_Count': str(decided or n + 1),
                'source_person_id': cand.get('source_person_id') or '',
            })
        if cand['elected']:
            member, how = match_winner(name, contest, members, house['dateRange']['start'])
            checked = checked_member(name, contest, date, members, member)
            if checked:
                member, how = checked
            known = IE_OFFICIAL.get(cand.get('source_person_id') or '', set())
            if member and known and f"oireachtas:{member['code']}" not in known:
                # IrelandElection.com gives this senator the person id of another member of the
                # Oireachtas: its id joins two people, so it is not carried.
                doubtful.append({'election': date, 'contest': contest, 'name': name, 'oireachtas': member['name'], 'code': member['code'],
                                 'note': f"IrelandElection.com id {cand['source_person_id']} is held with {', '.join(sorted(known))}: not carried"})
                for row in rows:
                    if row['Candidate_Id'] == str(index + 1):
                        row['source_person_id'] = ''
            if member:
                links.append({'system': 'oireachtas', 'id': member['code'], 'election': f'{SLUG}__{date}', 'constituency': contest,
                              'name': name, 'candidateId': str(index + 1), 'confidence': 'high' if how in ('name', 'checked') else 'medium'})
                if how not in ('name', 'checked'):
                    doubtful.append({'election': date, 'contest': contest, 'name': name, 'oireachtas': member['name'], 'code': member['code'], 'note': f'matched by {how}'})
            else:
                doubtful.append({'election': date, 'contest': contest, 'name': name, 'oireachtas': '', 'code': '', 'note': f'no Oireachtas member matched ({how})'})
        elif (CHECKED.get((f'{SLUG}__{date}', contest, name)) or {}).get('verdict') == 'not-elected':
            USED_CHECKS.add((f'{SLUG}__{date}', contest, name))
            for row in rows:
                if row['Candidate_Id'] == str(index + 1):
                    row['source_person_id'] = ''
            links.append({'system': 'oireachtas', 'id': CHECKED[(f'{SLUG}__{date}', contest, name)]['oireachtas_code'], 'election': f'{SLUG}__{date}',
                          'constituency': contest, 'name': name, 'candidateId': str(index + 1), 'confidence': 'high'})
    valid_poll = sum(c['first_pref'] or 0 for c in ie['candidates'])
    info = {
        'Constituency_Name': contest,
        'Number_Of_Seats': str(seats),
        'Quota': str(ie['quota'] or ''),
        'Valid_Poll': str(valid_poll),
        'Total_Electorate': '' if panel else str(ie.get('electorate') or ''),
        'Spoiled': '' if panel or ie.get('spoilt') is None else str(ie['spoilt']),
        'Total_Poll': '' if panel or ie.get('spoilt') is None else str(valid_poll + int(ie['spoilt'])),
        'Seat_Type': 'Senator',
    }
    ie_url = ie['pages'].get('electiondetail') or ie['pages'].get('election')
    out = {
        'body': BODY,
        'date': date,
        'constituency': contest,
        'seats': seats,
        'source_url': ie_url,
        'source': {
            'title': f"IrelandElection.com, {ie['election_label']}: {ie['constituency']}",
            'publisher': 'IrelandElection.com',
            'url': ie_url,
            'kind': 'web',
            'check': (f"The count is IrelandElection.com's; the first preferences add up to the valid poll and the {seats} winners "
                      f"fill the seats. Each winner was checked against the Houses of the Oireachtas list of the members of the "
                      f"{house['showAs']} for this {'panel' if panel else 'constituency'} (api.oireachtas.ie, seanad-build, Nov 2026)."),
        },
        'franchise': PANEL_ELECTORATE if panel else UNIVERSITY_ELECTORATE[contest],
        'sourceNote': (f"Filed under {date}, the day the Houses of the Oireachtas give as the start of the {house['showAs']}; "
                       'a Seanad general election is held by post, and its polls close over several days.'),
    }
    papers_given = ie.get('valid')
    if papers_given and valid_poll < int(papers_given) * (PAPER_VALUE if panel else 1):
        out['correctionNote'] = (f"IrelandElection.com gives {int(papers_given):,} valid papers, but the first preferences add up to "
                                 f"{valid_poll:,}{' (' + format(valid_poll // PAPER_VALUE, ',') + ' papers)' if panel else ''}, and the quota of "
                                 f"{int(ie['quota']):,} is the quota of that poll: the valid poll here is the first preferences' total.")
    if panel:
        papers = valid_poll // PAPER_VALUE
        out['countSourceNote'] = (f'Each valid ballot paper is valued at 1,000 so that fractions of a vote can be transferred '
                                  f'(Seanad Electoral (Panel Members) Act 1947): {int(papers):,} valid papers make a valid poll of {valid_poll:,}, '
                                  'and every figure is a value, not a number of papers.' if papers else
                                  'Each valid ballot paper is valued at 1,000 so that fractions of a vote can be transferred; every figure is a value.')
        if ie.get('electorate'):
            out['electorateNote'] = f"{int(ie['electorate']):,} electors: {PANEL_ELECTORATE}."
        out['note'] = ('The panel has two sub-panels, candidates nominated by members of the Oireachtas and candidates '
                       'nominated by registered nominating bodies, and a minimum number of seats goes to each.')
    out['Constituency'] = {'countInfo': {k: v for k, v in info.items()}, 'countGroup': rows}
    return out


def run_winners_only(terms: dict[int, dict], ie_dir: Path, links: list, doubtful: list, dates: dict) -> int:
    """The general elections of 1938-1997 and every by-election, winners only (winners_only.py).
    Returns the number of contests written."""
    module = __import__('runpy').run_path(str(Path(__file__).resolve().parent / 'winners_only.py'))
    official = json.loads(OFFICIAL.read_text(encoding='utf-8'))
    names_by_code = {l['id']: l['name'] for l in official['links'] if l.get('system') == 'oireachtas' and str(l.get('election', '')).startswith(f'{SLUG}__')}
    names_by_code.update({l['id']: l['name'] for l in links})
    ctx = {'fold': fold, 'slugify': slugify, 'SLUG': SLUG, 'BODY': BODY, 'OUT': OUT, 'PANELS': PANELS, 'CONTESTS': CONTESTS,
           'PARTY_LABELS': PARTY_LABELS, 'PANEL_ELECTORATE': PANEL_ELECTORATE, 'UNIVERSITY_ELECTORATE': UNIVERSITY_ELECTORATE,
           'IE_OFFICIAL': IE_OFFICIAL, 'CHECKED': CHECKED, 'IE_FIRST_ELECTION': IE_FIRST_ELECTION, 'FIRST_HOUSE': FIRST_HOUSE,
           'NAMES_BY_CODE': names_by_code}
    w = module['WinnersOnly'](ctx, CACHE, ie_dir)
    for house_no in module['HOUSES_GENERAL']:
        w.general(house_no, terms[house_no])
    if w.unsettled:
        for r in w.report:
            print(f"{r['election']} {r['contest']} {r['name']}: {r['note']}", file=sys.stderr)
        sys.exit(f'FAIL: winners the sources name differently, not settled in {CHECKS.name}: {w.unsettled}')
    w.by_elections(terms)
    w.flush()
    USED_CHECKS.update(w.used_checks)
    links.extend(w.links)
    doubtful.extend(w.report)
    for day, items in w.dates.items():
        if day in dates:
            sys.exit(f'FAIL: {day} holds both a counted election and winners-only contests')
        dates[day] = items
    return sum(len(v) for v in w.dates.values())


def run_free_state(links: list, dates: dict) -> int:
    """The Seanad of the Irish Free State, 1922-1936 (free_state.py, from
    data/elections/seanad-free-state.json): one contest per election day; two by-elections on one
    day (two vacancies filled together) are one contest of two seats, unless each has its own name (1929-06-20)."""
    module = __import__('runpy').run_path(str(Path(__file__).resolve().parent / 'free_state.py'))
    by_day: dict[tuple[str, str], tuple[dict, list]] = {}
    for day, data, day_links in module['contests'](REPO, SLUG, BODY):
        at = (day, data['constituency'])
        if at in by_day:
            held, held_links = by_day[at]
            offset = len({r['Candidate_Id'] for r in held['Constituency']['countGroup']})
            for row in data['Constituency']['countGroup']:
                held['Constituency']['countGroup'].append({**row, 'Candidate_Id': str(int(row['Candidate_Id']) + offset)})
            held_links += [{**l, 'candidateId': str(int(l['candidateId']) + offset)} for l in day_links]
            held['seats'] += data['seats']
            held['Constituency']['countInfo']['Number_Of_Seats'] = str(held['seats'])
            seats_of = [re.match(r'To fill the seat of (.*) \((Wikipedia, [^)]*)\)$', c) for c in (held.get('cause'), data.get('cause')) if c]
            if seats_of and all(seats_of):
                held['cause'] = f"To fill the seats of {' and '.join(m.group(1) for m in seats_of)} ({seats_of[0].group(2)})"
            continue
        by_day[at] = (data, list(day_links))
    for (day, _), (data, day_links) in sorted(by_day.items()):
        folder = OUT / day
        folder.mkdir(parents=True, exist_ok=True)
        name = f'{slugify(data["constituency"])}.json'
        (folder / name).write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
        dates.setdefault(day, []).append({'name': data['constituency'], 'seats': data['seats'],
                                          'candidates': len({r['Candidate_Id'] for r in data['Constituency']['countGroup']}),
                                          'quota': data['Constituency']['countInfo'].get('Quota') or None, 'file': name})
        links.extend(day_links)
    return len(by_day)


def add_to_files(dates: dict, links: list, doubtful: list) -> None:
    """--official-only: add the contests written to their elections' _index.json, to the elections
    index and to the member links, leaving everything else on file as it is."""
    index = json.loads(INDEX.read_text(encoding='utf-8'))
    body = next(b for b in index['bodies'] if b.get('slug') == SLUG)
    for date, items in dates.items():
        path = OUT / date / '_index.json'
        names = {i['name'] for i in items}
        held = [i for i in json.loads(path.read_text(encoding='utf-8')) if i['name'] not in names] + items
        held.sort(key=lambda i: CONTESTS.index(i['name']))
        path.write_text(json.dumps(held, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
        next(d for d in body['dates'] if d['date'] == date)['constituencies'] = [i['name'] for i in held]
    INDEX.write_text(json.dumps(index, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
    official = json.loads(OFFICIAL.read_text(encoding='utf-8'))
    added = {(l['election'], l['constituency']) for l in links}
    official['links'] = [l for l in official['links'] if (l.get('election'), l.get('constituency')) not in added] + links
    OFFICIAL.write_text(json.dumps(official, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
    for row in doubtful:
        print(f"{row['election']} {row['contest']} {row['name']}: {row['note']}", file=sys.stderr)
    print(f'{sum(len(v) for v in dates.values())} official contests written; {len(links)} winners linked')


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--ie', required=True, help="IrelandElection.com's structured folder (index.jsonl, contests/)")
    parser.add_argument('--report', help='write the doubtful matches and the contests left out to this CSV')
    parser.add_argument('--official-only', action='store_true', help='write only the contests of data/elections/seanad-official-counts.json')
    args = parser.parse_args(argv)
    ie_dir = Path(args.ie)
    IE_OFFICIAL.update(ie_official_ids())
    CHECKED.update(member_checks())
    terms = houses()
    contests = [json.loads(line) for line in (ie_dir / 'index.jsonl').read_text(encoding='utf-8').splitlines() if line.strip()]
    contests = [c for c in contests if c['election_type'] == 'seanad' and c['constituency'] in CONTESTS and c['num_counts']]
    links, doubtful, left_out, dates = [], [], [], {}
    official_counts = SimpleNamespace(**runpy.run_path(str(Path(__file__).resolve().parent / 'official_counts.py')))
    sheets = official_counts.load(REPO)
    if args.official_only:
        contests = [c for c in contests if c['key'] in sheets]
    for entry in sorted(contests, key=lambda c: (c['key'].split('_')[1], CONTESTS.index(c['constituency']))):
        house_no = int(entry['key'].split('_')[1]) - IE_FIRST_ELECTION + FIRST_HOUSE
        house = terms[house_no]
        date = house['dateRange']['start']
        ie = json.loads((ie_dir / 'contests' / f"{entry['key']}.json").read_text(encoding='utf-8'))
        sheet = sheets.get(entry['key'])
        if sheet:
            ie = official_counts.as_parsed(ie, sheet, fold)
        problems = check_contest(entry['constituency'], ie)
        if problems:
            left_out.append({'election': date, 'contest': entry['constituency'], 'name': '', 'oireachtas': '', 'code': '', 'note': '; '.join(problems)})
            print(f"{date} {entry['constituency']}: does not add up: {'; '.join(problems)}", file=sys.stderr)
            continue
        data = contest_file(entry['constituency'], date, house, ie, links, doubtful, members_of(house_no))
        if sheet:
            data = official_counts.finish(data, sheet, house, entry['constituency'] in PANELS)
        folder = OUT / date
        folder.mkdir(parents=True, exist_ok=True)
        name = f"{slugify(entry['constituency'])}.json"
        (folder / name).write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
        dates.setdefault(date, []).append({'name': entry['constituency'], 'seats': int(ie['seats']), 'candidates': len(ie['candidates']),
                                           'quota': ie['quota'], 'file': name})
    if args.official_only:
        add_to_files(dates, links, doubtful)
        return 0
    winners_only = run_winners_only(terms, ie_dir, links, doubtful, dates)
    winners_only += run_free_state(links, dates)
    for date, items in dates.items():
        (OUT / date / '_index.json').write_text(json.dumps(items, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')

    index = json.loads(INDEX.read_text(encoding='utf-8'))
    body = {'name': BODY, 'slug': SLUG, 'dates': [{'date': d, 'constituencies': [i['name'] for i in items]} for d, items in sorted(dates.items(), reverse=True)]}
    bodies = [b for b in index['bodies'] if b.get('slug') != SLUG]
    at = next((i for i, b in enumerate(bodies) if b.get('slug') == 'dail-eireann'), len(bodies) - 1) + 1
    bodies.insert(at, body)
    index['bodies'] = bodies
    INDEX.write_text(json.dumps(index, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')

    official = json.loads(OFFICIAL.read_text(encoding='utf-8'))
    official['links'] = [l for l in official['links'] if not str(l.get('election', '')).startswith(f'{SLUG}__')] + links
    OFFICIAL.write_text(json.dumps(official, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')

    print(f'{sum(len(v) for v in dates.values())} contests in {len(dates)} elections; {len(links)} winners linked to Oireachtas member codes; '
          f'{len(doubtful)} doubtful; {len(left_out)} contests left out; {winners_only} winners-only contests')
    unused = sorted(set(CHECKED) - USED_CHECKS)
    if unused:
        sys.exit(f'FAIL: {CHECKS.name}: rows that match no winner: {unused}')
    if args.report:
        with open(args.report, 'w', encoding='utf-8', newline='') as handle:
            writer = csv.DictWriter(handle, fieldnames=['election', 'contest', 'name', 'oireachtas', 'code', 'note'])
            writer.writeheader()
            writer.writerows(doubtful + left_out)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
