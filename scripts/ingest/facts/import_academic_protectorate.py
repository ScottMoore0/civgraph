#!/usr/bin/env python3
"""Load the Irish members of the Protectorate Parliaments, 1654-59 (rank 19 of the w58-academic ledger).

The owner's approvals of 18 and 20 Dec 2026 (the body "Protectorate Parliament (Irish seats)"; decision B7; stream
w60-data): the thirty Irish members of each of the parliaments of 1654, 1656 and 1659 and the one by-election, from the
appendix of Little, 'Irish Representation in the Protectorate Parliaments' (Parliamentary History 23(3), 2004, pp.
354-356). Stream w59-page-images read the pages again and put 12 seats right; the seats agree with the Ordinance of 27
June 1654 and with Wikipedia's table. The model is the Irish House of Commons': one office a constituency, one tenure a
member and parliament, no election files (no polls are known). Facts only, no text of the article is held.

A tenure runs from the day its parliament met to the day it ended, unless a source says the member left sooner. Five of
the members are men Civgraph holds; Sir John Temple is the sixth, the History of Parliament's biography of 900798
naming this seat. Arthur Hill and Thomas Stanley are perhaps 900215 and 901368, which no source says: they are
registered apart. They and the other 52 are registered from 908001.

Inputs (outside the repository):
  --rows     the prepared rows (protectorate-import.csv of w60-data: fact_id, person, constituency, officeId, page)
Writes (with --write):
  data/offices/tenures/academic-w60-protectorate.json, data/offices/offices.json (one institution, 20 offices),
  data/elections/persons/non-candidate-persons.json (908001-908099)

A second run writes every file byte for byte.
"""
import argparse
import csv
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
TENURES_DIR = os.path.join(REPO, 'data', 'offices', 'tenures')
OUT_FILE = os.path.join(TENURES_DIR, 'academic-w60-protectorate.json')
NONCAND_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'non-candidate-persons.json')
REGISTER_FROM, REGISTER_TO = 908001, 908099   # this step's block of registered ids (frozen: never reused or moved)
TAG = '@w60-protectorate'
INSTITUTION = {'id': 'protectorate-parliament', 'name': 'Protectorate Parliament (Irish seats, 1654-1659)', 'kind': 'legislature', 'jurisdiction': 'ireland'}
PREFIX = 'protectorate-commons-'
DESCRIPTION = (
    'The Irish members of the Protectorate Parliaments at Westminster: the thirty returned to each of the parliaments of '
    '1654, 1656 and 1659 and one by-election, from the appendix of Little (Parliamentary History 23(3), 2004, pp. 354-356), '
    'checked against the Ordinance of 27 June 1654 and Wikipedia\'s table. A tenure runs from the day the parliament met to '
    'the day it ended unless a source says the member left sooner. Written by '
    'scripts/ingest/facts/import_academic_protectorate.py (w60-data, owner approvals of 18 and 20 Dec 2026).')
LITTLE = {'kind': 'academic', 'title': "Little, Patrick, 'Irish Representation in the Protectorate Parliaments', Parliamentary History 23(3) (2004), pp. 336-356",
          'url': 'https://doi.org/10.1111/j.1750-0206.2004.tb00506.x'}
WIKI = {'kind': 'web', 'title': 'Wikipedia, "MPs for Ireland in the Protectorate Parliament" (after Browne Willis, Notitia Parliamentaria)',
        'url': 'https://en.wikipedia.org/wiki/MPs_for_Ireland_in_the_Protectorate_Parliament', 'accessed': '2026-12-20'}
ORDINANCE = {'kind': 'official', 'title': 'Ordinance of 27 June 1654 for the distribution of the Irish seats, in C. H. Firth and R. S. Rait (eds), Acts and Ordinances of the Interregnum, 1642-1660 (1911), pp. 932-933',
             'url': 'https://www.british-history.ac.uk/no-series/acts-ordinances-interregnum/pp932-933', 'accessed': '2026-12-20'}
HOP_TEMPLE = {'kind': 'book', 'title': 'The History of Parliament: the House of Commons 1660-1690, ed. B. D. Henning (1983), member biography: TEMPLE, Sir John (c.1601-77) (Sligo, Roscommon and Leitrim 1654)',
              'url': 'https://www.historyofparliamentonline.org/volume/1660-1690/member/temple-sir-john-1601-77'}
PARLIAMENTS = {'1654-09-03': '1655-01-22', '1656-09-17': '1658-02-04', '1659-01-27': '1659-04-22'}
HELD = {   # printed name -> person id, and the evidence (w60-data phase 1; Temple: phase 2)
    'Sir Charles Coote': ('902063', 'the president of Connacht, later 1st Earl of Mountrath, returned for Galway and Mayo'),
    'Lord Broghill': ('901117', 'Roger Boyle, Baron Broghill, returned for County Cork'),
    'Sir Hardress Waller': ('900545', 'member for Askeaton in 1634, later major-general in Ireland'),
    'George Rawdon': ('900524', 'member for Carlingford from 1661, returned for Down, Antrim and Armagh'),
    'Sir Paul Davies': ('900948', 'clerk of the Irish council, member for Enniskillen in 1634'),
    'Sir John Temple': ('900798', 'the History of Parliament\'s biography names this seat'),
}
REGISTER = [   # in order from 908001
    'Sir Robert King', 'John Reynolds', 'Jerome Sankey', 'Henry Ingoldsby', 'William Jephson', 'Vincent Gookin', 'William Halsey',
    'William Purefoy', 'John Clarke', 'Thomas Newburgh', 'John Cole', 'Arthur Hill', 'Robert Venables', 'Daniel Redman', 'Ralph King',
    'John Hewson', 'William Cadogan', 'John Fowke', 'Theophilus Jones', 'Thomas Scot', 'Daniel Axtell', 'Thomas Sadleir',
    'William Meredith', 'Anthony Morgan', 'Daniel Hutchinson', 'John Bridges', 'John Brett', 'Daniel Abbott', 'Walter Waller',
    'Tristram Beresford', 'Richard Blayney', 'Thomas Cooper', 'James Traill', 'John Davies', 'John Bisse', 'William Aston',
    'Henry Owen', 'Richard Tighe', 'Robert Parke', 'Thomas Waller', 'Maurice Fenton', 'Thomas Stanley', 'Francis Foulke',
    'George Ingoldsby', 'Alexander Staples', 'John Gorges', 'Thomas Coote', 'Sir John Skeffington', 'John Duckenfield',
    'Francis Aungier', 'Henry Peirce', 'Henry Markham', 'Dudley Loftus', 'Arthur Annesley',
]
NOT_JOINED = {'Arthur Hill': 'he may be 900215 (Carysfort, 1641); no source joins them',
              'Thomas Stanley': 'he may be 901368 (County Louth, 1661); no source joins them'}
WEB_REYNOLDS = {'kind': 'web', 'title': 'Wikipedia, "John Reynolds (Roundhead)" (drowned 5 December 1657)', 'url': 'https://en.wikipedia.org/wiki/John_Reynolds_(Roundhead)', 'accessed': '2026-12-20'}
WEB_KING = {'kind': 'web', 'title': 'Wikipedia, "Robert King (died 1657)"', 'url': 'https://en.wikipedia.org/wiki/Robert_King_(died_1657)', 'accessed': '2026-12-20'}
LEFT = {   # fact -> (end, ended, note, further citation)
    'r19-0031': ('1657', 'died', None, WEB_KING),
    'r19-0037': ('1657-12', 'died', None, WEB_REYNOLDS),
    'r19-0059': ('1657-02', None, 'Also returned for Kerry, Limerick and Clare, which he chose; replaced here about February 1657.', None),
}
ALSO = {   # double returns, as the appendix brackets them
    'r19-0004': 'Also returned for Tipperary and Waterford.', 'r19-0007': 'Also returned for Galway and Mayo.',
    'r19-0038': 'Also returned for Kildare and Wicklow.', 'r19-0035': 'Also returned for Edinburgh.', 'r19-0067': 'Also returned for New Woodstock.',
}
BY_ELECTION = 'r19-0091'
ONE_SOURCE = 'By-election about February 1657, in place of Sir Hardress Waller. Rests on one source.'


def precision(d):
    return None if not d else {4: 'year', 7: 'month', 10: 'day'}[len(d)]


def dump(path, doc):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


def plain(name):
    return name[4:] if name.startswith('Sir ') else name


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--rows', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    with open(a.rows, encoding='utf-8-sig', newline='') as fh:
        rows = list(csv.DictReader(fh))
    from import_journal_offices import tenure_id   # noqa: E402
    ids = {name: str(REGISTER_FROM + i) for i, name in enumerate(REGISTER)}
    names = {r['person'] for r in rows}
    if names != set(ids) | set(HELD) or len(rows) != 91:
        sys.exit(f'FAIL: the rows are not the 91 of w60-data: {sorted(names ^ (set(ids) | set(HELD)))}')

    taken = set()
    for f in sorted(os.listdir(TENURES_DIR)):
        if f.endswith('.json') and f != os.path.basename(OUT_FILE):
            taken |= {t['id'] for t in json.load(open(os.path.join(TENURES_DIR, f), encoding='utf-8'))['tenures']}
    tenures, offices, seats = [], {}, {}
    for r in rows:
        by = r['fact_id'] == BY_ELECTION
        pid, how = HELD.get(r['person']) or (ids[r['person']], None)
        end, ended, note, more = LEFT.get(r['fact_id'], (r['end'], None if by else 'term-ended', ALSO.get(r['fact_id']), None))
        if by:
            note = ONE_SOURCE
        elif r['start'] not in PARLIAMENTS or r['end'] != PARLIAMENTS[r['start']]:
            sys.exit(f"FAIL: {r['fact_id']}: {r['start']} to {r['end']} is no Protectorate Parliament")
        if not r['officeId'].startswith(PREFIX):
            sys.exit(f"FAIL: {r['fact_id']}: {r['officeId']}")
        seats.setdefault(r['start'], []).append(r['officeId'])
        offices[r['officeId']] = r['constituency']
        t = {'id': None, 'personId': pid, 'officeId': r['officeId'], 'start': r['start'], 'startPrecision': precision(r['start']),
             'end': end, 'endPrecision': precision(end), 'began': 'elected', 'ended': ended}
        if note:
            t['note'] = note
        t['matchedBy'] = (f'the person Civgraph holds: {how}' if how else
                          'registered by this step: ' + NOT_JOINED.get(r['person'], 'no person Civgraph holds is this man, by name, seat and years'))
        t['citations'] = [dict(LITTLE, page=r['page'], fact=r['fact_id'] + TAG)] + ([] if by else [WIKI])
        if r['person'] == 'Sir John Temple':
            t['citations'].append(HOP_TEMPLE)
        if more:
            t['citations'].append(more)
        t['id'] = tenure_id(t, taken)
        tenures.append(t)
    sizes = {d: sorted(o) for d, o in seats.items() if d in PARLIAMENTS}
    if len(offices) != 20 or any(len(o) != 30 for o in sizes.values()) or len({tuple(o) for o in sizes.values()}) != 1:
        sys.exit('FAIL: the three parliaments do not have 30 members each over the same 20 constituencies')
    tenures.sort(key=lambda t: (t['officeId'], t['start'], t['id']))

    off = json.load(open(OFFICES_FILE, encoding='utf-8'))
    if INSTITUTION['id'] not in {i['id'] for i in off['institutions']}:
        off['institutions'].append(INSTITUTION)
    have = {o['id'] for o in off['offices']}
    for oid in sorted(offices):
        if oid not in have:
            off['offices'].append({'id': oid, 'name': f'Member for {offices[oid].replace("Co. ", "County ")} (Protectorate Parliament)', 'institution': INSTITUTION['id'],
                                   'jurisdiction': 'ireland', 'kind': 'member', 'start': '1654-06-27', 'startPrecision': 'day', 'end': '1659-04-22',
                                   'endPrecision': 'day', 'nameHistory': [], 'citations': [ORDINANCE]})

    persons = []
    for name, pid in ids.items():
        own = [t for t in tenures if t['personId'] == pid]
        first = min(own, key=lambda t: t['start'])
        persons.append({'personId': pid, 'key': plain(name).lower(), 'displayName': plain(name),
                        'aliases': [plain(name)] + ([name] if name != plain(name) else []), 'officialPersonIds': [],
                        'basis': sorted({t['officeId'] for t in own}), 'citations': [first['citations'][0]]})
    print(f'{len(tenures)} tenures, {len(offices)} offices, {len(persons)} persons registered')
    if not a.write:
        return
    dump(OUT_FILE, {'schemaVersion': 1, 'description': DESCRIPTION, 'tenures': tenures})
    dump(OFFICES_FILE, off)
    nc = json.load(open(NONCAND_FILE, encoding='utf-8'))
    nc['persons'] = [p for p in nc['persons'] if not REGISTER_FROM <= int(p['personId']) <= REGISTER_TO] + persons
    dump(NONCAND_FILE, nc)


if __name__ == '__main__':
    main()
