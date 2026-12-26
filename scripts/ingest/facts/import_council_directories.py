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
on less are in the stream's report, not joined here.

Input (outside the repository):
  --rows   the people and tenures the w67-council-directories stream prepared (import.json)

Writes (with --write):
  data/offices/tenures/council-directories.json, data/offices/offices.json (its institutions and offices, those of other steps left
  as they are) and data/elections/persons/non-candidate-persons.json (918001 to 919999). A second run writes the same files.

  python scripts/ingest/facts/import_council_directories.py --rows <import.json> [--write]
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from import_journal_offices import tenure_id   # noqa: E402
from import_ulster_directories import COUNTIES, COUNTY_OFFICES, NONCAND_FILE, OFFICES_FILE, TENURES_DIR, dump, in_place   # noqa: E402

OUT_FILE = os.path.join(TENURES_DIR, 'council-directories.json')
REGISTER_FROM, REGISTER_TO = 918001, 919999
TAG = '@w67-council-directories'
DESCRIPTION = (
    "Council members and office-holders named in directories of 1868 to 1925: Tempest's Annual (Louth, with the chairmen of the councils of south "
    "Monaghan, south Armagh and Newry) 1916-1925, Kilgannon's Almanac (Sligo) 1906, Thom's Directory (the corporations and the high sheriffs) 1884, Guy's "
    'Directory (Cork and its towns) 1875-76 and the Newry directory of 1868. A directory shows who was in post when it was compiled, not who was elected: '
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
         'mayor': ('Mayor of', 'mayor'), 'town-clerk': ('Town Clerk,', 'official'), 'commissioner': ('Commissioner in place of', 'commissioner')}
LORD_MAYORS = {'dublin-corporation'}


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


def office_of(oid, councils):
    """(name, institution, kind) of an office id"""
    for stem, (label, kind) in COUNTY_OFFICES.items():
        if oid.startswith(stem + '-'):
            return f'{label} of {place(oid[len(stem) + 1:])}', COUNTIES['id'], kind
    for stem, (label, kind) in SEATS.items():
        cid = oid[len(stem) + 1:]
        if oid.startswith(stem + '-') and cid in HELD_COUNCILS:
            return f'{label} {HELD_COUNCILS[cid][1]}', HELD_COUNCILS[cid][0], kind
        if oid.startswith(stem + '-') and cid in councils:
            return f'{"Lord Mayor of" if stem == "mayor" and cid in LORD_MAYORS else label} {councils[cid]}', cid, kind
    sys.exit(f'FAIL: no office {oid}')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--rows', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    with open(a.rows, encoding='utf-8') as fh:
        rows = json.load(fh)

    ids, n = {}, REGISTER_FROM
    for p in rows['people']:
        if p['id']:
            ids[p['key']] = p['id']
        else:
            ids[p['key']] = str(n)
            n += 1
    if n > REGISTER_TO + 1:
        sys.exit('FAIL: more people than the block holds')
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
    offices = {}
    for oid in sorted({t['officeId'] for t in tenures}):
        name, inst, kind = office_of(oid, councils)
        if oid in have and oid not in before:   # an office of another step: used as it is, never written over
            if (have[oid]['institution'], have[oid]['kind']) != (inst, kind):
                sys.exit(f'FAIL: {oid} is another office on the site')
            continue
        offices[oid] = {'id': oid, 'name': name, 'institution': inst, 'jurisdiction': 'ireland', 'kind': kind, 'start': None, 'startPrecision': None,
                        'end': None, 'endPrecision': None, 'nameHistory': [], 'citations': []}
    offices = {i: have[i] if i in others and i in have else o for i, o in offices.items()}
    keep = {t['officeId'] for t in tenures}
    off['offices'] = in_place([o for o in off['offices'] if o['id'] not in before - others - keep], offices)
    known = {i['id'] for i in off['institutions']}
    off['institutions'] += [{'id': cid, 'name': name, 'kind': 'council', 'jurisdiction': 'ireland'} for cid, name in sorted(councils.items()) if cid not in known]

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
    nc['persons'] = in_place([p for p in nc['persons'] if p['personId'] in mine or not REGISTER_FROM <= int(p['personId']) <= REGISTER_TO], mine, 'personId')
    dump(NONCAND_FILE, nc)


if __name__ == '__main__':
    main()
