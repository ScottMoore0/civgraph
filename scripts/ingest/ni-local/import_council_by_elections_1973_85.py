"""Northern Ireland council by-elections, June 1973 to December 1985, from the newspapers of the time.

Two steps, each repeatable:

  python scripts/ingest/ni-local/import_council_by_elections_1973_85.py --refresh byelections-final.json
      copies the facts of the by-elections not yet on file out of the research file into
      data/elections/ni-local/council-by-elections-1973-85.json, field by field from the list below:
      the research file's own notes, open questions and wording for the owner are never copied.
  python scripts/ingest/ni-local/import_council_by_elections_1973_85.py [--check]
      writes, from that copy and council-by-elections-1973-85-decisions.json (which person, which
      party, who left the seat), the contest files, their _council_map.json, and the by-elections'
      dates in elections_index.json; and fills the blanks the decisions list in four contests that
      were already on file, never changing a figure that is there. --check writes nothing and exits 1
      if a file would change.

What a source does not give stays blank (""), never 0 and never an estimate. What is worked out from
printed figures (a valid poll that is the sum of the votes, a quota by the formula, papers not
transferred) is named as worked out in the contest's source.check.
"""
import argparse
import hashlib
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
FACTS = os.path.join(ROOT, 'data', 'elections', 'ni-local', 'council-by-elections-1973-85.json')
DECISIONS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'council-by-elections-1973-85-decisions.json')
SOURCE = os.path.join(ROOT, 'data', 'elections-source', 'data')
CONTESTS = os.path.join(SOURCE, 'elections', 'local-government')
INDEX = os.path.join(SOURCE, 'elections_index.json')
BLANK = ''
MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
ORDINALS = {1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth'}
INA = 'https://irishnewsarchive.com/?a=d&d='
INA_NAME, BNA_NAME = 'the Irish Newspaper Archives', 'the British Newspaper Archive'
# Words of the research file that belong to its working notes: a copy holding one is refused.
PRIVATE = re.compile(r'coordinator|note_for_owner|the owner|[A-Za-z]:[\\/]|to be checked|my inference', re.I)


def read(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def key_of(row):
    return f"{row['date']}|{row['council']}|{row['area']}"


# ---- the public copy of the facts

def vacancy_digest(row):
    """The words on who left the seat are not copied (the decisions word them); this tells when they change."""
    text = f"{row.get('vacated_by')}|{row.get('vacancy_cause')}"
    return hashlib.sha1(text.encode('utf-8')).hexdigest()[:12]


def public_row(row):
    seen, citations = set(), []
    for group in row['citations'].values():
        for c in group:
            k = (c['newspaper'], c['date'], c.get('page'))
            if k in seen:
                continue
            seen.add(k)
            citations.append({'newspaper': c['newspaper'], 'date': c['date'], 'page': c.get('page'), **({'ina': c['ina']} if c.get('ina') else {})})
    return {
        'date': row['polling_date'], 'council': row['council'], 'area': row['area'],
        'dateCertain': bool(row['date_certain']), 'status': row['status'], 'seats': row['seats'],
        'vacancyDigest': vacancy_digest(row),
        'candidates': [{'name': c['name'], 'party': c['party_as_printed'], 'firstPreferences': c['first_preferences'], 'elected': bool(c['elected'])} for c in row['candidates']],
        'laterCounts': [{'count': c['count'], 'totals': [{'name': t['name'], 'total': t['total'], 'transfer': t['transfer']} for t in c['totals']]} for c in row['later_counts']],
        'quota': row['quota'], 'quotaWorkedOut': bool(row.get('quota_worked_out')),
        'electorate': row['electorate'], 'turnout': row['turnout'],
        'validVotes': row['valid_votes'], 'validWorkedOut': bool(row.get('valid_worked_out')),
        'spoiled': row['spoiled'], 'totalPoll': row['total_poll'],
        'citations': citations,
    }


def refresh(path):
    old = {key_of(r): r for r in read(FACTS)['byElections']} if os.path.exists(FACTS) else {}
    rows = [public_row(r) for r in read(path) if not r.get('already_on_civgraph')]
    rows.sort(key=key_of)
    doc = {
        'schemaVersion': 1,
        'about': 'Northern Ireland council by-elections, June 1973 to December 1985, that Civgraph lacked: the facts the newspapers of the time print, with their citations. Null: not printed on the pages read. Written by scripts/ingest/ni-local/import_council_by_elections_1973_85.py --refresh; the contest files under data/elections-source are made from it.',
        'byElections': rows,
    }
    text = json.dumps(doc, ensure_ascii=False, indent=1) + '\n'
    hit = PRIVATE.search(text)
    if hit:
        raise SystemExit(f'the copy holds a working note ("{text[max(0, hit.start() - 60):hit.end() + 40]}"): not written')
    write(FACTS, text)
    new = {key_of(r): r for r in rows}
    for k in sorted(set(old) | set(new)):
        if k not in old or k not in new:
            print(('added   ' if k in new else 'removed ') + k)
        elif old[k] != new[k]:
            print('changed ' + k + ': ' + ', '.join(f for f in new[k] if new[k][f] != old[k].get(f)))
    print(f'{len(rows)} by-elections in {os.path.relpath(FACTS, ROOT)}')


# ---- the contests

def long_date(iso):
    y, m, d = iso.split('-')
    return f'{int(d)} {MONTHS[int(m) - 1]} {y}'


def figure(v):
    return BLANK if v is None else str(v)


def votes(v):
    return BLANK if v is None else f'{v}.00'


def thousands(v):
    return f'{v:,}'


def tidy_name(name):
    """The name without a title and without the research file's variants in brackets."""
    n = re.sub(r'\s*\([^)]*\)', '', name)
    return re.sub(r'^(Mrs|Miss|Ms|Mr|Dr)\.?\s+', '', n).strip()


def source_of(row, check):
    papers = {'News Letter': 'Belfast News-Letter'}
    titles, by_archive, urls = [], {INA_NAME: [], BNA_NAME: []}, []
    for c in row['citations']:
        paper = papers.get(c['newspaper'], c['newspaper'])
        title = f"{paper}, {long_date(c['date'])}, p. {c['page']}"
        if title not in titles:  # one page read in both archives is one source
            titles.append(title)
        archive = by_archive[INA_NAME if c.get('ina') else BNA_NAME]
        if paper not in archive:
            archive.append(paper)
        if c.get('ina'):
            urls.append(INA + c['ina'])
    out = {
        'title': '; '.join(titles),
        'publisher': '; '.join(f"{' / '.join(p)} (via {a})" for a, p in by_archive.items() if p),
        'kind': 'news',
        'check': check,
    }
    if urls:
        out.update(url=urls[0], urls=urls)
    return out


def note_of(row, decision, date, name):
    seats = {1: 'one seat', 2: 'two seats'}[row['seats']]
    certain = row['dateCertain']
    day = long_date(date) if certain else long_date(date).split(' ', 1)[1]
    s = f"By-election of {day} for {seats} in {name} ({decision['council']})"
    if decision.get('cause'):
        s += f", caused by {decision['cause']}"
    elif decision.get('seatOf'):
        s += f", for the seat of {decision['seatOf']}"
    s += '.'
    if row['status'] == 'unopposed':
        # Filed on the day of the return where a report gives it, else on the day fixed for the poll.
        s += ' Returned unopposed: no poll was held' + ('; the date is the day fixed for the poll.' if decision.get('pollFixedFor') == date else '.')
    if not certain:
        s += f" The report of {long_date(decision['datedFromReport'])} does not give the polling day; the by-election is dated the day before it."
    return s


def later_counts(row, names, elected_at, valid):
    """The held votes and the transfers of every candidate at every count after the first."""
    held = {n: c['firstPreferences'] for n, c in zip(names, row['candidates'])}
    out, stages = set(), []
    for c in row['laterCounts']:
        stage, cells = c['count'], {}
        printed = {}
        for t in c['totals']:
            matches = [n for n, k in zip(names, row['candidates']) if t['name'] in (n, tidy_name(k['name'])) or tidy_name(k['name']).split()[-1] == t['name'] or n.split()[-1] == t['name'] or tidy_name(k['name']).split()[0] == t['name']]
            if len(matches) != 1:
                raise SystemExit(f"{key_of(row)}: count {stage}: \"{t['name']}\" is {matches}")
            printed[matches[0]] = t
        for n in names:
            before = held[n]
            if n in printed:
                t = printed[n]
                total, transfer = t['total'], t['transfer']
                if transfer is None and before is not None:
                    transfer = total - before
                if transfer is not None and before is not None and before + transfer != total:
                    raise SystemExit(f'{key_of(row)}: {n} at count {stage}: {before} + {transfer} is not {total}')
                cells[n] = (transfer, total)
            elif n in out:
                cells[n] = (0, 0)
            elif elected_at.get(n) and elected_at[n] < stage:
                # Elected at an earlier count: a surplus that was passed on leaves the quota.
                passed = row['quota'] if elected_at[n] == stage - 1 and before - row['quota'] >= sum(t['transfer'] for t in c['totals']) else before
                cells[n] = (passed - before, passed)
            elif n in row.get('stillIn', {}).get(str(stage), []):
                cells[n] = (None, None)
            else:
                cells[n] = (None if before is None else -before, 0)
                out.add(n)
            held[n] = cells[n][1]
        totals = [cells[n][1] for n in names]
        cells[None] = None if valid is None or None in totals else valid - sum(totals)
        stages.append((stage, cells))
    return stages, out


def build(row, decision, decisions, date):
    area = decision.get('area', row['area'])
    name = f"{decision['council']} Area {area}"
    parties, people = decisions['parties'], decisions['people']
    cands = []
    for c in row['candidates']:
        label = decision.get('labels', {}).get(c['name'], c['party'])
        party = parties[label]
        person = people.get(f"{decision['council']}|{c['name']}", {})
        plain = person.get('printed') or tidy_name(c['name'])
        shown = person.get('name') or plain
        ident = person.get('id') or 'T' + str(int(hashlib.md5(f"{shown}|{decision['council']}|council by-elections 1973-85".lower().encode('utf-8')).hexdigest()[:8], 16))
        first, _, last = shown.rpartition(' ')
        cands.append({'c': c, 'name': shown, 'first': first, 'last': last, 'id': ident, 'party': {**party, **decision.get('party', {}).get(c['name'], {})},
                      'label': party.get('printed', label), 'printed': plain if plain != shown else None})
    names = [k['name'] for k in cands]
    row = {**row, 'laterCounts': [] if decision.get('firstCountOnly') else row['laterCounts'], 'stillIn': decision.get('stillIn', {})}
    unopposed = row['status'] == 'unopposed'
    valid, spoiled, total = row['validVotes'], row['spoiled'], row['totalPoll']
    known = [c['firstPreferences'] for c in row['candidates']]
    check = []
    if unopposed:
        check.append('Return without a contest as printed' + (f". The poll was fixed for {long_date(decision['pollFixedFor'])}." if decision.get('pollFixedFor', date) != date else '.'))
    else:
        if None not in known:
            if sum(known) != valid:
                raise SystemExit(f"{key_of(row)}: first preferences add to {sum(known)}, valid votes {valid}")
            adds = '+'.join(map(thousands, known)) + f' = {thousands(valid)}'
            check.append(adds + (' (valid poll, worked out from the votes)' if row['validWorkedOut'] or decision.get('validWorkedOut') else ', the printed valid vote') + '.')
        if row['quota']:
            formula = valid // (row['seats'] + 1) + 1 if valid else None
            if formula and formula != row['quota']:
                raise SystemExit(f"{key_of(row)}: quota {row['quota']}, by the formula {formula}")
            if formula:
                check.append(f"Quota floor({thousands(valid)}/{row['seats'] + 1})+1 = {thousands(formula)}" + (' (worked out, not printed).' if row['quotaWorkedOut'] or decision.get('quotaWorkedOut') else ', as printed.'))
        if valid is not None and spoiled is not None:
            if total is None:
                total = valid + spoiled
                check.append(f'{thousands(valid)} + {spoiled} spoilt = {thousands(total)} total (worked out).')
            elif valid + spoiled != total:
                raise SystemExit(f'{key_of(row)}: {valid} + {spoiled} is not {total}')
            elif decision.get('spoiledWorkedOut'):
                check.append(f'{thousands(total)} total less {thousands(valid)} valid = {spoiled} spoilt (worked out).')
        elif valid is not None and total is not None:
            spoiled = total - valid
            check.append(f'{thousands(total)} total less {thousands(valid)} valid = {spoiled} spoilt (worked out).')
    elected = {k['name'] for k in cands if k['c']['elected']}
    last_count = row['laterCounts'][-1]['count'] if row['laterCounts'] else 1
    elected_at = {}
    for k in cands:
        if k['name'] in elected:
            fp = k['c']['firstPreferences']
            reached = fp is not None and row['quota'] is not None and fp >= row['quota']
            elected_at[k['name']] = 1 if unopposed or reached else decision.get('electedAt', last_count)
    stages, out = later_counts(row, names, elected_at, valid)
    if stages and all(cells[None] is not None for _, cells in stages):
        check.append('Papers not transferred are worked out: the valid poll less the votes the candidates hold.')
    if row['turnout'] and not decision.get('turnoutInCheck'):
        check.append(f"Turnout printed {decision.get('turnout', row['turnout']).replace('%', ' pc')}.")
    if decision.get('check'):
        check.append(decision['check'])
    # The pages show the check, not the note.
    if unopposed and decision.get('pollFixedFor') == date:
        check.append('The date is the day fixed for the poll.')
    info = {
        'Constituency_Name': name, 'Constituency_Number': BLANK, 'Number_Of_Seats': str(row['seats']),
        'Quota': figure(row['quota']), 'Total_Electorate': figure(row['electorate'] if isinstance(row['electorate'], int) and not decision.get('electorateRounded') else None),
        'Total_Poll': figure(total), 'Valid_Poll': figure(valid), 'Spoiled': figure(spoiled),
        'Council_Name': decision['council'], 'DEA_Vintage_Year': '1972',
    }
    # The printed turnout is a figure of its own only where the poll and the electorate do not give it.
    turnout = re.fullmatch(r'(\d+(?:\.\d+)?)%', decision.get('turnout', row['turnout'] or ''))
    if turnout and not decision.get('turnoutConflicts') and not (info['Total_Electorate'] and info['Total_Poll']):
        info['Turnout_Pct'] = turnout.group(1)
    group = []
    exclusion = {}
    for n in out:
        exclusion[n] = next(s for s, cells in stages if cells[n][1] == 0) - 1
    for k in cands:
        n, fp = k['name'], k['c']['firstPreferences']
        status = 'Elected' if n in elected else 'Excluded' if n in out else 'Not Elected'
        at = elected_at.get(n) or exclusion.get(n) or (last_count if last_count > 1 else BLANK)
        for stage, cell in [(1, (0, fp))] + [(s, cells[n]) for s, cells in stages]:
            r = {
                'Constituency_Number': BLANK, 'Candidate_Id': k['id'], 'Count_Number': str(stage), 'Firstname': k['first'], 'Surname': k['last'],
                'Candidate_First_Pref_Votes': votes(fp), 'Transfers': BLANK if unopposed or (stage == 1 and fp is None) else votes(cell[0]), 'Total_Votes': votes(cell[1]),
                'Status': status, 'Occurred_On_Count': str(at), 'Party_Name': k['party']['name'], 'Party_Colour': k['party']['colour'],
                'candidateName': n, 'id': len(group), 'Party_As_Printed': k['label'],
            }
            if k['printed']:
                r['Name_As_Printed'] = k['printed']
            if k['party'].get('inferred'):
                r['Party_Inferred'] = True
            if k['party'].get('basis'):
                r['Party_Basis'] = k['party']['basis']
            if unopposed:
                r['unopposed'] = True
            group.append(r)
    before = 0
    for stage, cells in stages:
        if cells[None] is None:
            continue
        group.append({
            'Constituency_Number': BLANK, 'Candidate_Id': BLANK, 'Count_Number': str(stage), 'Firstname': 'Non-transferable', 'Surname': BLANK,
            'Candidate_First_Pref_Votes': BLANK, 'Transfers': votes(cells[None] - before), 'Total_Votes': votes(cells[None]), 'Status': BLANK,
            'Occurred_On_Count': BLANK, 'Party_Name': 'Non-transferable', 'Party_Colour': '#666666', 'candidateName': 'Non-transferable', 'id': len(group),
        })
        before = cells[None]
    contest = {'source': source_of(row, ' '.join(check)), 'figureSources': {'all': 1}, 'note': note_of(row, decision, date, name), 'Constituency': {'countInfo': info, 'countGroup': group}}
    slug = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')
    return name, slug, contest


def fill(contest, wanted, where):
    """Fill what is blank; a value already there must be the same, or the import stops."""
    info = contest['Constituency']['countInfo']
    for field, value in wanted.get('countInfo', {}).items():
        if info.get(field, BLANK) not in (BLANK, value):
            raise SystemExit(f'{where}: {field} is {info[field]}, not blank: left alone')
        info[field] = value
    for old, new in wanted.get('text', {}).items():
        for holder, field in ((contest, 'note'), (contest['source'], 'check')):
            if old in holder[field] and new not in holder[field]:
                holder[field] = holder[field].replace(old, new)
                break
        else:
            if not any(new in h[f] for h, f in ((contest, 'note'), (contest['source'], 'check'))):
                raise SystemExit(f'{where}: no "{old}" to add to')
    for source in wanted.get('sources', []):
        if source['title'] not in contest['source']['title']:
            contest['source']['title'] += '; ' + source['title']
            contest['source']['publisher'] += '; ' + source['publisher']
            contest['source'].setdefault('urls', []).extend(source['urls'])
    contest.setdefault('figureSources', {'all': 1})  # the file has one source record, which names every paper
    for printed, fields in wanted.get('candidates', {}).items():
        rows = [r for r in contest['Constituency']['countGroup'] if printed in (r['candidateName'], r.get('Name_As_Printed'))]
        if not rows:
            raise SystemExit(f'{where}: no candidate {printed}')
        for r in rows:
            for field, value in fields.items():
                r[field] = value


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)


def outputs():
    """Every file the import writes: {path: text}."""
    decisions, files, maps = read(DECISIONS), {}, {}
    index = read(INDEX)
    facts = {key_of(r): r for r in read(FACTS)['byElections']}
    if set(facts) != set(decisions['contests']):
        raise SystemExit(f"facts without a decision or a decision without facts: {sorted(set(facts) ^ set(decisions['contests']))}")
    for k, row in sorted(facts.items()):
        decision = decisions['contests'][k]
        if decision['vacancyDigest'] != row['vacancyDigest']:
            raise SystemExit(f"{k}: who left the seat, or why, has changed in the research file ({row['vacancyDigest']}): read it, correct the decision's cause and digest")
        date = decision.get('date', row['date'])
        name, slug, contest = build(row, decision, decisions, date)
        files[os.path.join(CONTESTS, date, slug + '.json')] = json.dumps(contest, ensure_ascii=False, indent=1) + '\n'
        maps.setdefault(date, {})[slug] = {'dea': name, 'council': decision['council']}
        bodies = [b for b in index['bodies'] if b.get('slug') == 'local-government' and b['name'] == decision['council']
                  and any(d['date'] == '1973-05-30' for d in b['dates'])]  # Belfast's council of 2015 is a body of its own
        if len(bodies) != 1:
            raise SystemExit(f"{decision['council']}: {len(bodies)} bodies in the index")
        dates = bodies[0]['dates']
        entry = next((d for d in dates if d['date'] == date), None)
        if entry is None:
            entry = {'date': date, 'constituencies': []}
            dates.append(entry)
            dates.sort(key=lambda d: d['date'])
        if name not in entry['constituencies']:
            entry['constituencies'].append(name)
    for date, added in maps.items():
        path = os.path.join(CONTESTS, date, '_council_map.json')
        files[path] = json.dumps({**(read(path) if os.path.exists(path) else {}), **added}, ensure_ascii=False)
    for rel, wanted in decisions['fills'].items():
        path = os.path.join(CONTESTS, *rel.split('/'))
        contest = read(path)
        fill(contest, wanted, rel)
        files[path] = json.dumps(contest, ensure_ascii=False, indent=1) + '\n'
    files[INDEX] = json.dumps(index, ensure_ascii=False, indent=2) + '\n'
    return files


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--refresh', metavar='FILE', help='the research file (byelections-final.json)')
    ap.add_argument('--check', action='store_true')
    args = ap.parse_args()
    if args.refresh:
        refresh(args.refresh)
        return
    changed = []
    for path, text in outputs().items():
        old = open(path, encoding='utf-8', newline='').read().replace('\r\n', '\n') if os.path.exists(path) else None
        if old != text:
            changed.append(os.path.relpath(path, ROOT).replace(os.sep, '/'))
            if not args.check:
                write(path, text)
    print(f"{len(changed)} files {'would change' if args.check else 'written'}")
    if args.check and changed:
        print('\n'.join(changed))
        sys.exit(1)


if __name__ == '__main__':
    main()
