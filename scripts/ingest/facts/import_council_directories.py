#!/usr/bin/env python3
"""Load the council members and office-holders of the Louth, Sligo, Cork, Dublin and Newry directories, 1868-1925.

The owner's instruction of 25 Dec 2026 (stream w67-council-directories): the council members, mayors, chairmen, town clerks and
sheriffs the directories print, chiefly from Tempest's Annual (Dundalk, 1916 to 1925) and Kilgannon's Almanac (Sligo, 1906), with
the corporations of 1884 in Thom's Directory, Cork and its towns in Guy's Directory of 1875-76 and Newry in 1868. Facts only, each
cited to its book, year and page: no scan, no text and no address.

What a directory shows. It names who sat when it was compiled, not who won an election. So a tenure has no start and no end:
`startBy` is the first directory that names the person ("in post by") and `stillInPostOn` the last of an unbroken run of the
directories read. A directory between two that leaves him out ends the run, and he gets a second tenure. A high sheriff has the year
the directory prints. The same form as ulster-directories.json, whose importer this one follows.

Who is joined to whom. A person Civgraph holds is used only where the name and two further facts agree (the letters M.P. or T.D., the
same council and a seat on it at the time, a title; owner, 23 Dec 2026). Everyone else is registered from 918001. The pairs that rest
on less are in the stream's report, not joined here. Sixteen members of the Dundalk council elected on 15 January 1920 are also candidates of
that election (ireland-local/1920-01-15): once the person registry holds the candidate, his terms take the candidate's id and nobody is
registered here for him; the numbers of the others do not move.

Boards of guardians (owner, 26 Dec 2026) are institutions of their own kind. The rural councillors of a union were its guardians by law and are
listed as councillors; the guardians here are those a directory lists as guardians.

Input (outside the repository):
  --rows   the people and tenures the w67-council-directories stream prepared (import.json)

Writes (with --write):
  data/offices/tenures/council-directories.json, data/offices/offices.json (its institutions and offices, those of other steps left
  as they are) and data/elections/persons/non-candidate-persons.json (918001 to 919999, then 923001 to 926999). A second run writes the same files.

  python scripts/ingest/facts/import_council_directories.py --rows <import.json> [--write]
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from import_journal_offices import tenure_id   # noqa: E402
from import_ulster_directories import COUNTIES, COUNTY_OFFICES, NONCAND_FILE, OFFICES_FILE, RENAMED, REPO, TENURES_DIR, council_name, dump, in_place, renamed   # noqa: E402

REGISTRY_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'person_registry.json')
OUT_FILE = os.path.join(TENURES_DIR, 'council-directories.json')
BLOCKS = ((918001, 919999), (923001, 926999))   # this step's two blocks of registered ids; the second is taken up when the first is full
REGISTER_FROM = BLOCKS[0][0]
OWN = lambda i: any(a <= int(i) <= b for a, b in BLOCKS)
TAG = '@w67-council-directories'
DESCRIPTION = (
    "Council members, town commissioners, poor law guardians and office-holders named in directories of 1820 to 1925: Tempest's Annual (Louth, with the chairmen of the councils of south "
    "Monaghan, south Armagh and Newry) 1916-1925, Kilgannon's Almanac (Sligo) 1906, Thom's Directory (corporations, town commissioners, poor law "
    "unions, lieutenants and high sheriffs of all Ireland) 1857 and 1884, Guy's Directory (Cork, its towns and its boards of guardians) 1875-76, the Newry directory of 1868 "
    "and Pigot's Directory (the heads and clerks of the old corporations) 1820. A directory shows who was in post when it was compiled, not who was elected: "
    'startBy is the first that names the person, stillInPostOn the last of an unbroken run of the directories read; no start or end is known. '
    'Written by scripts/ingest/facts/import_council_directories.py (w67-council-directories, owner instruction of 25 Dec 2026).')
LOUTH = 'https://apps.louthcoco.ie/'
# a directory of the rows -> its title with the year, where the scan came from, the address of the scan
BOOKS = {
    **{f't{y}': (f"Tempest's Annual, {y}", 'Louth County Archives', LOUTH + path) for y, path in {
        '1916': 'digitalarchives/TempestAnnuals/PP00089_056.pdf', '1919': 'digitalarchives/TempestAnnuals/PP00089_059.pdf', '1920': 'DUDCMinuteBooks/PP89_60/PP89_60.pdf',
        '1921': 'DUDCMinuteBooks/PP89_61/PP89_61.pdf', '1923': 'digitalarchives/TempestAnnuals/PP00089_063.pdf', '1924': 'digitalarchives/TempestAnnuals/PP00089_064.pdf',
        '1925': 'digitalarchives/TempestAnnuals/PP303_65.pdf'}.items()},
    'sligo1906a': ("Kilgannon's Almanac for North Connaught, 1906", 'Internet Archive', 'https://archive.org/details/KilgannonsAlmanacForNorthConnaught1906SligoBusinessDirectoryJPFVol.1SligoTown'),
    'thom1884': ("Thom's Official Directory of the United Kingdom of Great Britain and Ireland, 1884", 'Internet Archive', 'https://archive.org/details/vol1884thomsoffi00unse'),
    'guy1875': ("Francis Guy's County and City of Cork Directory, 1875-76", 'Internet Archive', 'https://archive.org/details/francisguyscount00guycuoft'),
    'thom1857': ("Thom's Irish Almanac and Official Directory, 1857", 'Internet Archive', 'https://archive.org/details/ThomIrishAlmanacOfficialDirectory1857'),
    'pigot1820': ("Pigot's Commercial Directory of Ireland, Scotland, and the Four most Northern Counties of England, 1820", 'Internet Archive', 'https://archive.org/details/commercialdirect1820dire'),
    'newry1868': ('Directory and Hand-book for Newry, 1868', 'Internet Archive', 'https://archive.org/details/directoryhandboo00unse'),
}
# the county councils Civgraph has already, by the id their offices use
HELD_COUNCILS = {'louth': ('council-louth', 'Louth County Council'), 'sligo': ('council-sligo', 'Sligo County Council')}
# Terms another step loads from a fuller source: Thom prints for 1884 the man Potter's lives and list give for those years
# (one office, one man, one term; w68-offices, 26 Dec 2026). The people keep their place in the register's count.
ELSEWHERE = {
    ('mayor-limerick-corporation', '1884'): 'Maurice Lenihan: mayor-limerick-city 1884, books-limerick-mayors.json',
    ('high-sheriff-limerick-city', '1883'): 'William Boyd: high-sheriff-limerick-city 1882 and 1883, books-limerick-sheriffs.json',
}
SEATS = {'alderman': ('Alderman of', 'councillor'), 'councillor': ('Member of', 'councillor'), 'chair': ('Chairman of', 'council-chair'), 'vice-chair': ('Vice-Chairman of', 'council-vice-chair'),
         'deputy-vice-chair': ('Deputy vice-chairman of', 'council-vice-chair'), 'mayor': ('Mayor of', 'mayor'), 'town-clerk': ('Town Clerk,', 'official'),
         'clerk': ('Clerk,', 'official'), 'secretary': ('Secretary,', 'official'), 'guardian': ('Guardian,', 'member'), 'commissioner': ('Commissioner in place of', 'commissioner')}
# a board of guardians is not a council: its chairmen are of the kinds a public body's are
BOARD = '-board-of-guardians'
BOARD_KINDS = {'council-chair': 'chair', 'council-vice-chair': 'chair'}
LORD_MAYORS = {'dublin-corporation'}
# the head of an old corporation by the name the town used (one office of a town, w68-old-mayors has the same ids): office id = stem-town;
# a deputy mayor's is stem-town-corporation, for a council of today may have the plain one
TOWN_HEADS = {'sovereign': 'Sovereign of', 'vice-sovereign': 'Vice-Sovereign of', 'provost': 'Provost of', 'deputy-mayor': 'Deputy Mayor of'}


CANDIDATE = "name, ward and date: elected to the council on 15 January 1920 (its minute book, p. 121)"


def citation(c):
    title, holder, url = BOOKS[c['source']]
    return {'kind': 'book', 'title': f'{title} ({holder}), p. {c["page"]}', 'publisher': None, 'url': url, 'page': str(c['page']),
            'citation': f'{title}, p. {c["page"]}', 'fact': f'{c["source"]}-{c["scan"]}{TAG}'}


def place(slug):
    """county-louth -> County Louth; kings-county -> King's County; cork-city -> the City of Cork; drogheda-town -> the Town of Drogheda"""
    if slug.startswith('county-'):
        return f'County {slug[7:].title()}'
    head, tail = slug.rsplit('-', 1)
    if tail == 'county':
        return {'kings': "King's County", 'queens': "Queen's County"}[head]
    return f'the {tail.title()} of {head.title()}'


def office_of(oid, councils, on_site=()):
    """(name, institution, kind) of an office id; a council another step has already (council-<id>) is used, not made again"""
    if oid == 'high-sheriff-carrickfergus':
        return 'High Sheriff of Carrickfergus (county of the town)', COUNTIES['id'], 'high-sheriff'
    for stem, (label, kind) in COUNTY_OFFICES.items():
        if oid.startswith(stem + '-'):
            return f'{label} of {place(oid[len(stem) + 1:])}', COUNTIES['id'], kind
    if oid.startswith('sheriff-'):   # the sheriffs of a city before 1841, two a year
        return f'Sheriff of {place(oid[8:])}', COUNTIES['id'], 'high-sheriff'
    for stem, label in TOWN_HEADS.items():
        town = oid[len(stem) + 1:].removesuffix('-corporation')
        if oid.startswith(stem + '-') and f'{town}-corporation' in councils:
            return f'{label} {councils[f"{town}-corporation"].split(" Corporation")[0]}', f'{town}-corporation', 'mayor'
    for stem, (label, kind) in SEATS.items():
        cid = oid[len(stem) + 1:]
        if oid.startswith(stem + '-') and cid in HELD_COUNCILS:
            return f'{label} {HELD_COUNCILS[cid][1]}', HELD_COUNCILS[cid][0], kind
        if oid.startswith(stem + '-') and cid in councils:
            if cid.endswith(BOARD):
                return f'{label} {councils[cid]}', cid, BOARD_KINDS.get(kind, kind)
            inst = f'council-{cid}' if f'council-{cid}' in on_site else cid
            return f'{"Lord Mayor of" if stem == "mayor" and cid in LORD_MAYORS else label} {councils[cid]}', inst, kind
    sys.exit(f'FAIL: no office {oid}')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--rows', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    with open(a.rows, encoding='utf-8') as fh:
        rows = json.load(fh)

    stood = {k: str(e['personId']) for e in json.load(open(REGISTRY_FILE, encoding='utf-8'))['entities'] for k in e.get('sourceIds') or []}
    ids, n, room = {}, 0, [i for a, b in BLOCKS for i in range(a, b + 1)]
    if len(rows['people']) > len(room):
        sys.exit('FAIL: more people than the blocks hold')
    for p in rows['people']:
        if p['id']:
            ids[p['key']] = p['id']
            n += bool(p.get('reserved'))   # registered once, since joined to a person held: the number stays his, unused
            continue
        ids[p['key']] = str(room[n])
        n += 1
        if p.get('candidacy') in stood:   # the number stays his, unused, so no other person's moves
            p['id'] = ids[p['key']] = stood[p['candidacy']]
            p['how'] = CANDIDATE
    people = {p['key']: p for p in rows['people']}

    taken, others = set(), set()
    for f in sorted(os.listdir(TENURES_DIR)):
        if f.endswith('.json') and f != os.path.basename(OUT_FILE):
            held = json.load(open(os.path.join(TENURES_DIR, f), encoding='utf-8'))['tenures']
            taken |= {t['id'] for t in held}
            others |= {t['officeId'] for t in held}
    tenures = []
    for r in rows['tenures']:
        if (r['office'], r['startBy']) in ELSEWHERE:
            continue
        p = people[r['person']]
        t = {'id': None, 'personId': ids[r['person']], 'officeId': r['office'], 'start': None, 'startPrecision': None, 'end': None, 'endPrecision': None,
             'began': None, 'ended': None, 'startBy': r['startBy']}
        if r['still']:
            t['stillInPostOn'] = r['still']
        if r['note']:
            t['note'] = r['note']
        t['matchedBy'] = f'the person Civgraph holds: {p["how"]}' if p['id'] else 'registered by this step: no person Civgraph holds agrees by name and two further facts'
        if p.get('same'):
            t['matchedBy'] += f'; one man in lists apart: {p["same"]}'
        t['citations'] = [citation(c) for c in r['cites']]
        t['id'] = tenure_id(t, taken)
        tenures.append(t)
    tenures.sort(key=lambda t: (t['officeId'], t['startBy'], int(t['personId']), t['id']))

    councils = rows['councils']
    off = json.load(open(OFFICES_FILE, encoding='utf-8'))
    before = {t['officeId'] for t in json.load(open(OUT_FILE, encoding='utf-8'))['tenures']} if os.path.exists(OUT_FILE) else set()
    have = {o['id']: o for o in off['offices']}
    known = {i['id'] for i in off['institutions']}
    offices = {}
    for oid in sorted({t['officeId'] for t in tenures}):
        name, inst, kind = office_of(oid, councils, known)
        if oid in have and oid not in before:   # an office of another step: used as it is, never written over
            if (have[oid]['institution'], have[oid]['kind']) != (inst, kind):
                sys.exit(f'FAIL: {oid} is another office on the site')
            continue
        offices[oid] = {'id': oid, 'name': name, 'institution': inst, 'jurisdiction': 'ireland', 'kind': kind, 'start': None, 'startPrecision': None,
                        'end': None, 'endPrecision': None, 'nameHistory': [], 'citations': []}
        if inst in RENAMED:
            offices[oid] = renamed(offices[oid], name[:-len(councils[inst]) - 1])
    offices = {i: have[i] if i in others and i in have else o for i, o in offices.items()}
    keep = {t['officeId'] for t in tenures}
    off['offices'] = in_place([o for o in off['offices'] if o['id'] not in before - others - keep], offices)
    off['institutions'] += [{'id': cid, 'name': council_name(cid, name), 'kind': 'board-of-guardians' if cid.endswith(BOARD) else 'council', 'jurisdiction': 'ireland'} for cid, name in sorted(councils.items()) if not {cid, f'council-{cid}'} & known]

    persons = []
    for p in rows['people']:
        if p['id']:
            continue
        own = [t for t in tenures if t['personId'] == ids[p['key']]]
        if not own:   # his one term is loaded by another step (ELSEWHERE)
            continue
        plain = p['name'][4:] if p['name'].startswith('Sir ') else p['name']
        persons.append({'personId': ids[p['key']], 'key': plain.lower(), 'displayName': plain, 'aliases': list(dict.fromkeys([plain, *p['aliases']])), 'officialPersonIds': [],
                        'basis': sorted({t['officeId'] for t in own}), 'citations': [min(own, key=lambda t: t['startBy'])['citations'][0]]})
    print(f'{len(tenures)} tenures in {len(keep)} offices ({len(offices)} written by this step), {len(councils)} councils, {len(persons)} persons registered, '
          f'{sum(1 for p in rows['people'] if p['id'])} joined to persons held')
    if not a.write:
        return
    dump(OUT_FILE, {'schemaVersion': 1, 'description': DESCRIPTION, 'tenures': tenures})
    dump(OFFICES_FILE, off)
    nc = json.load(open(NONCAND_FILE, encoding='utf-8'))
    mine = {p['personId']: p for p in persons}
    nc['persons'] = in_place([p for p in nc['persons'] if p['personId'] in mine or not OWN(p['personId'])], mine, 'personId')
    dump(NONCAND_FILE, nc)


if __name__ == '__main__':
    main()
