#!/usr/bin/env python3
"""Write the Irish governments from 1997 as tenures of offices (the facts model, docs/facts-model.md):
the Taoiseach, the Tánaiste, the ministers of the Government, the Ministers of State and the Ceann
Comhairle.

Reads the cache harvest_government_offices.py fills (.cache/oireachtas-governments/):
  - the Houses of the Oireachtas member records of the 28th Dáil (1997) on and the 21st Seanad on,
    whose memberships list the offices held (title and dates). One member's records of an office
    under the same title are joined where they meet, overlap, or are parted only by a dissolution
    (the record of one Dáil ends on its dissolution and the next begins on polling day; a minister
    stays in office meanwhile, Bunreacht na hÉireann Article 28.11);
  - data/offices/ie-government-official-report.json: the Taoiseach, Tánaiste and Ceann Comhairle
    tenures read from the Dáil Official Report and the divisions, which replace any member record of
    the same person and office they overlap (the member records hold no Ceann Comhairle before 2016
    and no Tánaiste after 2016, and date the June 2017 Taoiseach two days late);
  - data/offices/ie-government-appointments.json: the Attorney General, the Government Chief Whip
    and the Ministers of State before the member records begin, read from the Official Report's
    nominations and announcements of appointments. A holder who was never a member is named there
    and registered once as a non-candidate (data/elections/persons/non-candidate-persons.json, the
    900001 block), found again by name and office on every later run.
and writes:
  data/offices/tenures/ireland-governments.json   one tenure per unbroken holding of a title
  data/offices/offices.json                       the offices and the institution dail-eireann
                                                  (added once, never rewritten)

Each title is its own office (ie-<title>): a department renamed between two holders is not joined to
its old name here, since the member records do not say which renames carried a department on.
Ministers of State share the office ie-minister-of-state, the title in each tenure's note; the member
records hold them from the 32nd Dáil (2016), ie-government-appointments.json from 1997. The
Government Chief Whip (ie-government-chief-whip) and the Attorney General (ie-attorney-general)
are offices of their own; a Chief Whip's Minister of State tenure stays under Minister of State.

Who each holder is: the person the registry holds with the member's Oireachtas member code
(person_registry.json or non-candidate-persons.json, officialPersonIds oireachtas:<code>). A member
no person holds is listed and gets no tenure: no id is made for a member here, only for a holder of
ie-government-appointments.json who was never one.

Further citations (a book) come from data/offices/tenure-extra-citations.json by tenure id. A
tenure of another file with the same person and office that overlaps one written here fails the
build: the two must be joined by hand first (keepIds in the supplement keeps the older id).

  python scripts/ingest/oireachtas/build_government_tenures.py [--check]
"""
from __future__ import annotations

import json
import re
import sys
import unicodedata
import urllib.parse
from datetime import date, timedelta
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
CACHE = REPO / '.cache' / 'oireachtas-governments'
OFFICES = REPO / 'data' / 'offices' / 'offices.json'
TENURES_DIR = REPO / 'data' / 'offices' / 'tenures'
OUT = TENURES_DIR / 'ireland-governments.json'
SUPPLEMENT = REPO / 'data' / 'offices' / 'ie-government-official-report.json'
APPOINTMENTS = REPO / 'data' / 'offices' / 'ie-government-appointments.json'
EXTRA_CITATIONS = REPO / 'data' / 'offices' / 'tenure-extra-citations.json'
REGISTRY = REPO / 'data' / 'elections' / 'persons' / 'person_registry.json'
NON_CANDIDATES = REPO / 'data' / 'elections' / 'persons' / 'non-candidate-persons.json'

FROM = '1997-06-26'  # the 28th Dáil met and Bertie Ahern's first government was appointed
ACCESSED = '2026-11-30'
MEMBER_URL = 'https://www.oireachtas.ie/en/members/member/{code}/'
DEBATE_URL = 'https://www.oireachtas.ie/en/debates/debate/{chamber}/{date}/{section}/'
CHAMBERS = {'dail': 'Dáil Éireann', 'seanad': 'Seanad Éireann'}
OIREACHTAS = 'Houses of the Oireachtas'
MOS_OFFICE = 'ie-minister-of-state'
DAIL = {'id': 'dail-eireann', 'name': 'Dáil Éireann', 'kind': 'legislature', 'jurisdiction': 'ireland', 'bodySlug': 'dail-eireann'}
NAMED_OFFICES = {'Taoiseach': 'taoiseach', 'Tánaiste': 'tanaiste', 'Ceann Comhairle': 'ceann-comhairle'}
CEANN_COMHAIRLE = {
    'id': 'ceann-comhairle', 'name': 'Ceann Comhairle', 'institution': 'dail-eireann', 'jurisdiction': 'ireland', 'kind': 'speaker',
    'start': None, 'startPrecision': None, 'end': None, 'endPrecision': None, 'nameHistory': [],
    'note': 'The chair of Dáil Éireann, elected by its members (Bunreacht na hÉireann, Article 15.9).',
    'citations': [{'kind': 'official', 'title': 'Bunreacht na hÉireann, Article 15.9', 'publisher': 'Government of Ireland',
                   'url': 'https://www.irishstatutebook.ie/eli/cons/en/html'}],
}
CONSTITUTION = {'kind': 'official', 'title': 'Bunreacht na hÉireann, Article 28.11.2', 'publisher': 'Government of Ireland',
                'url': 'https://www.irishstatutebook.ie/eli/cons/en/html'}
# A Minister of State in office at a dissolution holds office until the successor of the Taoiseach
# then in office is appointed (section 1(2)); one deemed to have resigned with the Taoiseach carries
# on until then (section 1(3)).
MOS_ACT = {'kind': 'official', 'title': 'Ministers and Secretaries (Amendment) (No. 2) Act 1977, section 1(2)', 'publisher': 'Government of Ireland',
           'url': 'https://www.irishstatutebook.ie/eli/1977/act/28/section/1/enacted/en/html'}
MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']


def fold(text: str) -> str:
    text = unicodedata.normalize('NFKD', str(text or '')).encode('ascii', 'ignore').decode('ascii').lower()
    return re.sub(r'[^a-z0-9]+', ' ', re.sub(r"[’'`.]", '', text)).strip()


def slug(text: str) -> str:
    return fold(text).replace(' ', '-')


def long_date(iso: str) -> str:
    y, m, d = iso.split('-')
    return f'{int(d)} {MONTHS[int(m) - 1]} {y}'


def sentence(text: str) -> str:
    """A note's text ending in a full stop, so another can follow it."""
    return text if text.endswith(('.', '!', '?')) else f'{text}.'


def next_day(iso: str) -> str:
    return (date.fromisoformat(iso) + timedelta(days=1)).isoformat()


def classify(title: str) -> tuple[str, str | None] | None:
    """(office id, the tenure's note) for a title the member records give, or None for an office
    out of scope (Leas-Cheann Comhairle, Cathaoirleach, Leas-Cathaoirleach)."""
    if title in NAMED_OFFICES:
        return NAMED_OFFICES[title], None
    if 'Minister of State' in title or 'Chief Whip' in title:
        return MOS_OFFICE, title
    if title.lower() == 'minister without portfolio':
        return 'ie-minister-without-portfolio', None
    if title.startswith('Minister for '):
        return f'ie-{slug(title)}', None
    return None


def office_name(office_id: str, title: str) -> str:
    return 'Minister without portfolio (Ireland)' if office_id == 'ie-minister-without-portfolio' else f'{title} (Ireland)'


def member_citation(code: str, name: str) -> dict:
    return {'kind': 'official', 'title': f'{OIREACHTAS}, member record: {name}', 'publisher': OIREACHTAS,
            'url': MEMBER_URL.format(code=urllib.parse.quote(code, safe="-.'")), 'accessed': ACCESSED}


def read_records() -> tuple[list[dict], dict[str, dict], list[tuple[str, str]]]:
    """Every office of every membership from the 28th Dáil and 21st Seanad on, one row each; the
    members by code; and the dissolution gaps (one Dáil's end, the next one's start)."""
    houses = json.loads((CACHE / 'houses-dail.json').read_text(encoding='utf-8'))
    terms = sorted((int(h['house']['houseNo']), h['house']['dateRange']) for h in houses['results'])
    gaps = [(a[1]['end'][:10], b[1]['start'][:10]) for a, b in zip(terms, terms[1:]) if a[1].get('end')]
    rows, members = [], {}
    for path in sorted(CACHE.glob('*-[0-9]*.json')):
        chamber, number = path.stem.split('-')
        for row in json.loads(path.read_text(encoding='utf-8'))['results']:
            member = row['member']
            members[member['memberCode']] = member
            for wrapped in member['memberships']:
                ms = wrapped['membership']
                if ms['house']['houseCode'] != chamber or str(ms['house']['houseNo']) != number:
                    continue
                for o in ms.get('offices') or []:
                    o = o['office']
                    title = re.sub(r'\s+', ' ', o['officeName']['showAs']).strip()
                    rows.append({'code': member['memberCode'], 'title': title, 'start': o['dateRange']['start'][:10],
                                 'end': (o['dateRange'].get('end') or '')[:10] or None})
    return rows, members, gaps


def join(rows: list[dict], gaps: list[tuple[str, str]]) -> list[dict]:
    """One member's records of one title, joined where they meet, overlap or straddle a dissolution
    (gaps: each dissolution with the day the next record may begin: polling day, or the day the next
    Government was appointed)."""
    out: list[dict] = []
    for r in sorted(rows, key=lambda r: (r['start'], r['end'] or '9999')):
        last = out[-1] if out else None
        if last and (last['end'] is None or r['start'] <= next_day(last['end']) or (last['end'], r['start']) in gaps):
            if last['end'] is not None and (r['end'] is None or r['end'] > last['end']):
                last['end'] = r['end']
            if r.get('fix'):
                last['fixes'] = [*last.get('fixes', []), r['fix']]
            continue
        out.append({**r, 'fixes': [r['fix']] if r.get('fix') else []})
    return out


def overlaps(a: dict, b: dict) -> bool:
    a_end, b_end = a.get('end') or '9999', b.get('end') or '9999'
    a_start, b_start = a.get('start') or a.get('startBy') or '0000', b.get('start') or b.get('startBy') or '0000'
    return a_start < b_end and b_start < a_end


def known_overlaps(other: dict, t: dict) -> bool:
    """Another file's tenure clashes with one of ours only over the days it is known to cover: an open
    tenure of a journal article (end null) runs to the last date a source shows the person in post
    (stillInPostOn, else startBy or start), not on to today."""
    known_end = other.get('end') or other.get('stillInPostOn') or other.get('startBy') or other.get('start')
    if known_end and len(known_end) < 10:
        known_end += '-12-31' if len(known_end) == 4 else '-31'
    return overlaps({**other, 'end': known_end}, t)


def debate_citation(ref: dict) -> dict:
    chamber = ref.get('chamber') or 'dail'
    return {'kind': 'official', 'title': f"{CHAMBERS[chamber]} debate, {long_date(ref['date'])}: {ref['title']}", 'publisher': OIREACHTAS,
            'url': DEBATE_URL.format(chamber=chamber, date=ref['date'], section=ref['section']), 'accessed': ACCESSED}


def debate_path(ref: dict) -> Path:
    """The cached debate XML of a cited sitting day (the Dáil's as <date>.xml, the Seanad's as seanad-<date>.xml)."""
    chamber = ref.get('chamber') or 'dail'
    return CACHE / 'debates' / (f"{ref['date']}.xml" if chamber == 'dail' else f"{chamber}-{ref['date']}.xml")


def division(ref: dict) -> tuple[dict, str]:
    """The division's citation and its tallies as a short phrase, read from the cached API answer."""
    doc = json.loads((CACHE / 'divisions' / f"{ref['date']}.json").read_text(encoding='utf-8'))
    found = [r['division'] for r in doc['results'] if r['division']['voteId'] == ref['vote']]
    if len(found) != 1 or 'Taoiseach' not in found[0]['debate']['showAs']:
        sys.exit(f"FAIL: no Taoiseach division {ref['vote']} on {ref['date']} in the cache")
    d = found[0]
    tallies = d['tallies']
    ta, nil = tallies['taVotes']['tally'], tallies['nilVotes']['tally']
    staon = (tallies.get('staonVotes') or {}).get('tally') or 0
    number = ref['vote'].split('_')[1]
    phrase = f"nominated by Dáil Éireann on {long_date(ref['date'])} by {ta} votes to {nil}" + (f', {staon} abstaining' if staon else '')
    return ({'kind': 'official', 'title': f"Dáil Éireann division, {long_date(ref['date'])}, vote {number}: {d['debate']['showAs'].strip().rstrip('.').strip()}",
             'publisher': OIREACHTAS, 'url': d['uri'], 'accessed': ACCESSED}, phrase)


def holder_name(entry: dict, members: dict[str, dict]) -> tuple[str, str]:
    """The holder's full name and surname: the member record's, or the name an appointment gives."""
    if entry.get('memberCode'):
        member = members[entry['memberCode']]
        return member['fullName'], member['lastName']
    return entry['person'], entry['person'].split()[-1]


def verify_debates(entry: dict, members: dict[str, dict]) -> None:
    """Each cited sitting day is in the cache and names the holder, or the successor a day cited for
    the end of a tenure names instead (the reference's `names`): a check that the day is right."""
    full, last = holder_name(entry, members)
    for ref in entry['debates']:
        path = debate_path(ref)
        if not path.exists():
            sys.exit(f'FAIL: {path.name} not in the cache: run harvest_government_offices.py')
        if fold(ref.get('names') or last) not in fold(re.sub(r'<[^>]+>', ' ', path.read_text(encoding='utf-8'))):
            sys.exit(f"FAIL: the debate of {ref['date']} does not name {ref.get('names') or full}")


def person_index() -> tuple[dict[str, str], set[str]]:
    registry = json.loads(REGISTRY.read_text(encoding='utf-8'))['entities']
    by_code: dict[str, str] = {}
    for entity in registry:
        for official in entity.get('officialPersonIds') or []:
            if official.startswith('oireachtas:'):
                by_code.setdefault(official[len('oireachtas:'):], str(entity['personId']))
    for p in json.loads(NON_CANDIDATES.read_text(encoding='utf-8'))['persons']:
        for official in p.get('officialPersonIds') or []:
            if official.startswith('oireachtas:'):
                by_code.setdefault(official[len('oireachtas:'):], str(int(p['personId'])))
    return by_code, {str(e['personId']) for e in registry}


def registered_index(nc_doc: dict) -> dict[tuple[str, str], str]:
    """The registered non-candidates by (folded name, office they are registered for)."""
    return {(fold(p['displayName']), basis): p['personId'] for p in nc_doc['persons'] for basis in p['basis']}


def build() -> tuple[list[dict], dict[str, str], list[str], list[dict]]:
    """The tenures, the new offices' titles by id, the unmatched holders, and the newly registered people."""
    rows, members, gaps = read_records()
    supplement = json.loads(SUPPLEMENT.read_text(encoding='utf-8'))
    appointed = json.loads(APPOINTMENTS.read_text(encoding='utf-8'))
    statutes = appointed.get('statutes') or {}
    nc_doc = json.loads(NON_CANDIDATES.read_text(encoding='utf-8'))
    registered = registered_index(nc_doc)
    next_id = max(int(p['personId']) for p in nc_doc['persons']) + 1
    new_people: list[dict] = []
    keep_ids = supplement.get('keepIds') or {}
    by_code, known_ids = person_index()
    extra = json.loads(EXTRA_CITATIONS.read_text(encoding='utf-8'))['tenures'] if EXTRA_CITATIONS.exists() else {}

    for fix in supplement.get('corrections', []):
        hits = [r for r in rows if r['code'] == fix['memberCode'] and r['title'] == fix['title'] and r['start'] == fix['start'] and r['end'] == fix['end']]
        if len(hits) != 1:
            sys.exit(f"FAIL: {SUPPLEMENT.name}: correction of {fix['memberCode']} {fix['title']} {fix['start']} matches {len(hits)} member records")
        verify_debates(fix, members)
        hits[0].update(fix['set'])
        hits[0]['fix'] = fix
    grouped: dict[tuple[str, str], list[dict]] = {}
    titles: dict[str, str] = {}
    for r in rows:
        kind = classify(r['title'])
        if not kind or (r['end'] and r['end'] <= FROM):
            continue
        office, note = kind
        if office.startswith('ie-minister-') and office != MOS_OFFICE:
            titles.setdefault(office, 'Minister without portfolio' if office == 'ie-minister-without-portfolio' else r['title'])
        grouped.setdefault((r['code'], r['title']), []).append({**r, 'office': office, 'note': note})
    appointments = sorted((s['start'], s) for s in supplement['tenures'] if s.get('officeId') == 'taoiseach')
    dissolutions = {end for end, _ in gaps}
    bridges = gaps + [(end, next(d for d, _ in appointments if d > end)) for end in dissolutions if any(d > end for d, _ in appointments)]
    holdings = [h for group in grouped.values() for h in join(group, bridges)]

    official = []
    for s in supplement['tenures']:
        if s['memberCode'] not in members:
            sys.exit(f"FAIL: {SUPPLEMENT.name}: no member record for {s['memberCode']}")
        verify_debates(s, members)
        office = s.get('officeId') or classify(s['title'])[0]
        if s.get('title') and office not in NAMED_OFFICES.values():
            titles.setdefault(office, s['title'])
        official.append({'code': s['memberCode'], 'title': s.get('title'), 'office': office, 'start': s['start'], 'end': s['end'],
                         'note': s.get('note'), 'began': s['began'], 'ended': s['ended'], 'source': s})
    for a in appointed['tenures']:
        if a.get('memberCode') and a['memberCode'] not in members:
            sys.exit(f"FAIL: {APPOINTMENTS.name}: no member record for {a['memberCode']}")
        if bool(a.get('memberCode')) == bool(a.get('person')):
            sys.exit(f"FAIL: {APPOINTMENTS.name}: {a['officeId']} from {a.get('start') or a.get('startBy')} names neither or both of memberCode and person")
        if a.get('personId') and (a['personId'] not in known_ids or not a.get('matchedBy')):
            sys.exit(f"FAIL: {APPOINTMENTS.name}: {a['person']} links to person {a['personId']}, which the registry does not hold or no evidence (matchedBy) is given")
        if not a['debates'] and not a.get('citations'):
            sys.exit(f"FAIL: {APPOINTMENTS.name}: {a.get('person') or a.get('memberCode')} {a['officeId']} cites nothing")
        verify_debates(a, members)
        title = a.get('title')
        note = ' '.join(sentence(x) if i == 0 and a.get('note') else x
                        for i, x in enumerate(y for y in [title if a['officeId'] == MOS_OFFICE else None, a.get('note')] if y)) or None
        official.append({'code': a.get('memberCode'), 'person': a.get('person'), 'title': title, 'office': a['officeId'],
                         'start': a.get('start'), 'startBy': a.get('startBy'), 'end': a.get('end'), 'note': note,
                         'began': a.get('began', 'appointed'), 'ended': a.get('ended'), 'source': a, 'appointment': True})
    replaced = []
    for o in official:
        for h in holdings:
            # a Minister of State's record is replaced only by the same title (one person may hold
            # two such posts at once); any other office's by any overlapping holding
            if o['code'] and h['code'] == o['code'] and h['office'] == o['office'] and overlaps(h, o) \
                    and (o['office'] != MOS_OFFICE or h['title'] == o['title']):
                replaced.append(h)
    holdings = [h for h in holdings if not any(h is r for r in replaced)] + official
    # A member of the Government stays in office through a dissolution until the next Government is
    # appointed (Article 28.11.2), and so does a Minister of State (the Ministers and Secretaries
    # (Amendment) (No. 2) Act 1977, section 1(2)); a member record that ends on the day of a
    # dissolution is carried to that appointment, the day the Official Report records it.
    for h in holdings:
        if h.get('source') or h['end'] not in dissolutions:
            continue
        nxt = next(((d, s) for d, s in appointments if d > h['end']), None)
        if not nxt:
            continue
        ref = next(r for r in nxt[1]['debates'] if r['date'] == nxt[0])
        h['carried'] = {'from': h['end'], 'ref': ref}
        h['end'] = nxt[0]

    tenures, unmatched = [], {}
    order = lambda h: (h['office'], h['start'] or h.get('startBy') or '', h['code'] or '', h.get('person') or '', h['title'] or '')  # noqa: E731
    for h in sorted(holdings, key=order):
        source = h.get('source')
        if h['code']:
            member = members[h['code']]
            person = by_code.get(h['code'])
            if not person:
                unmatched.setdefault(h['code'], f"{member['fullName']} ({h['code']}): {h['title'] or h['office']} from {h['start']}")
                continue
            matched = 'Oireachtas member code, held with the person record'
            citations = [member_citation(h['code'], member['fullName'])]
        elif source and source.get('personId'):
            # an existing person, linked on the evidence the appointment gives (matchedBy)
            member = {}
            person = source['personId']
            matched = source['matchedBy']
            citations = []
        else:
            member = {}
            person = registered.get((fold(h['person']), h['office']))
            if not person:
                person = str(next_id)
                next_id += 1
                registered[(fold(h['person']), h['office'])] = person
                first = debate_citation(source['debates'][0]) if source['debates'] else source['citations'][0]
                new_people.append({'personId': person, 'key': fold(h['person']), 'displayName': h['person'], 'aliases': [h['person']],
                                   'officialPersonIds': [f"wikidata:{source['wikidata']}"] if source.get('wikidata') else [],
                                   'basis': [h['office']], 'citations': [first]})
            matched = source.get('matchedBy') or 'registered non-candidate: named in the Dáil Official Report, never a member of the Oireachtas'
            citations = []
        note = h['note']
        if h.get('appointment'):
            # the Official Report gives the appointment; the member record, where there is one, who the holder is
            citations = ([debate_citation(ref) for ref in source['debates']] + citations + [statutes[k] for k in source.get('statutes', [])]
                         + source.get('citations', []))
        elif source:
            citations += [debate_citation(ref) for ref in source['debates']] + source.get('citations', [])
            phrases = []
            for ref in source.get('divisions', []):
                cite, phrase = division(ref)
                citations.append(cite)
                phrases.append(phrase)
            if phrases:
                votes = '; '.join(phrases)
                note = f'{votes[0].upper()}{votes[1:]}.' + (f' {note}' if note else '')
        for fix in h.get('fixes', []):
            citations += [debate_citation(ref) for ref in fix['debates']]
            note = f"{sentence(note)} {fix['note']}" if note else fix['note']
        if h.get('carried'):
            mos = h['office'] == MOS_OFFICE
            citations += [MOS_ACT if mos else CONSTITUTION, debate_citation(h['carried']['ref'])]
            rule = 'the Ministers and Secretaries (Amendment) (No. 2) Act 1977, section 1(2)' if mos else 'Bunreacht na hÉireann, Article 28.11.2'
            whom = "the Taoiseach's successor" if mos else 'the next Government'
            carried = (f"The member record ends with the dissolution of the Dáil on {long_date(h['carried']['from'])}; in office until "
                       f"{whom} was appointed on {long_date(h['end'])} ({rule}).")
            note = f'{sentence(note)} {carried}' if note else carried
        died = (member.get('dateOfDeath') or '')[:10]
        start_key = h['start'] or f"by-{h['startBy']}"
        tid = f"{h['office']}:{int(person)}:{start_key}"
        n = 2
        while any(t['id'] == tid for t in tenures):
            tid = f"{h['office']}:{int(person)}:{start_key}:{n}"
            n += 1
        tid = keep_ids.get(tid, tid)
        given = source if h.get('appointment') else {}
        tenure = {
            'id': tid, 'personId': str(int(person)), 'officeId': h['office'],
            'start': h['start'], 'startPrecision': given.get('startPrecision') or ('day' if h['start'] else None),
            'end': h['end'], 'endPrecision': given.get('endPrecision') or ('day' if h['end'] else None),
            'began': h.get('began') or 'appointed',
            'ended': h.get('ended') if source else ('died' if died and died == h['end'] else None),
        }
        if h.get('startBy'):
            tenure['startBy'] = h['startBy']
        if note:
            tenure['note'] = note
        tenure['matchedBy'] = matched
        tenure['citations'] = citations + extra.get(tid, [])
        tenures.append(tenure)

    mine = {t['id'] for t in tenures}
    stray = sorted(k for k in extra if k.split(':')[0] in {t['officeId'] for t in tenures} and k not in mine)
    if stray:
        sys.exit(f'FAIL: {EXTRA_CITATIONS.name} cites tenure(s) not written: {", ".join(stray)}')
    return tenures, titles, sorted(unmatched.values()), new_people


def main(argv: list[str]) -> int:
    check_only = '--check' in argv
    tenures, titles, unmatched, new_people = build()
    clashes = []
    for path in sorted(TENURES_DIR.glob('*.json')):
        if path == OUT:
            continue
        for other in json.loads(path.read_text(encoding='utf-8'))['tenures']:
            for t in tenures:
                if other['personId'] == t['personId'] and other['officeId'] == t['officeId'] and known_overlaps(other, t):
                    clashes.append(f"{t['id']} overlaps {other['id']} ({path.name})")
    by_office: dict[str, int] = {}
    for t in tenures:
        by_office[t['officeId']] = by_office.get(t['officeId'], 0) + 1
    print(f'{len(tenures)} tenures of {len({t["personId"] for t in tenures})} people in {len(by_office)} offices; '
          f'{len(unmatched)} holder(s) no person holds; {len(new_people)} newly registered')
    for p in new_people:
        print(f"  registered: {p['personId']} {p['displayName']} ({p['basis'][0]})")
    for line in unmatched:
        print(f'  unmatched: {line}')
    if clashes:
        print(f'FAIL: {len(clashes)} tenure(s) overlap a tenure of another file (join them by hand, keepIds):', file=sys.stderr)
        for line in clashes:
            print(f'  {line}', file=sys.stderr)
        return 1
    if check_only:
        return 0
    offices = json.loads(OFFICES.read_text(encoding='utf-8'))
    if not any(i['id'] == DAIL['id'] for i in offices['institutions']):
        offices['institutions'].append(DAIL)
    have = {o['id'] for o in offices['offices']}
    added = []
    if CEANN_COMHAIRLE['id'] not in have:
        added.append(CEANN_COMHAIRLE)
    for office in json.loads(APPOINTMENTS.read_text(encoding='utf-8')).get('offices', []):
        if office['id'] not in have:
            added.append(office)
            have.add(office['id'])
    for office_id in sorted(by_office):
        if office_id in have or office_id in NAMED_OFFICES.values() or office_id == MOS_OFFICE or office_id not in titles:
            continue
        added.append({'id': office_id, 'name': office_name(office_id, titles[office_id]), 'institution': 'ie-government',
                      'jurisdiction': 'ireland', 'kind': 'minister', 'start': None, 'startPrecision': None, 'end': None,
                      'endPrecision': None, 'nameHistory': [], 'citations': []})
    offices['offices'].extend(added)
    OFFICES.write_text(json.dumps(offices, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
    OUT.write_text(json.dumps({
        'schemaVersion': 1,
        'description': ('Tenures of the Government of Ireland and the chair of Dáil Éireann from 26 June 1997: the Taoiseach, the '
                        'Tánaiste, the ministers (one office per title as the Houses of the Oireachtas record it, joined by the '
                        'renames of data/offices/offices.json), the Ministers of State (the title in each note), the Government Chief '
                        'Whip, the Attorney General and the Ceann Comhairle. From the Houses of the Oireachtas member records '
                        '(api.oireachtas.ie) and the Dáil Official Report and divisions (data/offices/ie-government-official-report.json '
                        'for the Taoiseach, the Tánaiste and the Ceann Comhairle; data/offices/ie-government-appointments.json for the '
                        'Attorney General, the Chief Whip and the Ministers of State before 2017). Written by '
                        'scripts/ingest/oireachtas/build_government_tenures.py; the people are joined by Oireachtas member code, or '
                        'registered by name where never a member. Schema: data/schemas/tenures.schema.json.'),
        'tenures': tenures,
    }, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
    if new_people:
        nc_doc = json.loads(NON_CANDIDATES.read_text(encoding='utf-8'))
        nc_doc['persons'].extend(new_people)
        NON_CANDIDATES.write_text(json.dumps(nc_doc, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
    print(f'wrote {OUT.relative_to(REPO)}; {len(added)} office(s) added; {len(new_people)} person(s) registered')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
