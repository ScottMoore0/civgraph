#!/usr/bin/env python3
"""Load the office-holders of the Belfast and Ulster street directories, 1843-1900.

The owner's approval of 23 Dec 2026 (stream w64-directories): Belfast's council 1843-1900, the lieutenants and high
sheriffs of the nine Ulster counties 1852-1900, and the district councils in the directories of 1899 and 1900, "once
names are checked". Every name was read by eye on the page image of the Public Record Office of Northern Ireland's
scans. Facts only, each cited to its directory, year and page: no scan, no text, no address and no ordinary resident.

What a directory shows. It names who held an office when it was printed, not when he took it or left it. So a tenure
has no start and no end: `startBy` is the first directory that names him ("in post by") and `stillInPostOn` the last
of an unbroken run of the directories read. A directory between two that leaves him out ends the run, and he gets a
second tenure. A high sheriff and a mayor have the year the directory prints for them.

Who is joined to whom. A person Civgraph holds is used only where the name and two further facts agree (the area and
the same office, title, seat or residence; owner, 23 Dec 2026). The same ward and the same full name are enough by his
answer of the same day, within 15 years. Everyone else is registered from 912001. The pairs that rest on one fact are in
the stream's report, not joined here.

Input (outside the repository):
  --rows   the people and tenures the w64-directories stream prepared (import.json)

Writes (with --write):
  data/offices/tenures/ulster-directories.json, data/offices/offices.json (its institutions and offices) and
  data/elections/persons/non-candidate-persons.json (912001 to 912999). A second run writes the same files.

  python scripts/ingest/facts/import_ulster_directories.py --rows <import.json> [--write]
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
TENURES_DIR = os.path.join(REPO, 'data', 'offices', 'tenures')
OUT_FILE = os.path.join(TENURES_DIR, 'ulster-directories.json')
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
NONCAND_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'non-candidate-persons.json')
REGISTER_FROM, REGISTER_TO = 912001, 912999
TAG = '@w64-directories'
PRONI = 'Public Record Office of Northern Ireland, street directories'
PRONI_URL = 'https://www.nidirect.gov.uk/services/search-street-directories'
DESCRIPTION = (
    'Office-holders named in the Belfast and Ulster street directories of 1843 to 1900: the aldermen, councillors and mayors of Belfast, the '
    'lieutenants and high sheriffs of the nine Ulster counties, and the district councils in the directories of 1899 and 1900. A directory shows who '
    'was in post when it was printed: startBy is the first that names the person, stillInPostOn the last of an unbroken run; no start or end is known. '
    'Written by scripts/ingest/facts/import_ulster_directories.py (w64-directories, owner approval of 23 Dec 2026).')
# a directory as PRONI lists it -> its title
TITLES = {'Henderson': "Henderson's Belfast Directory", 'Belfast And Ulster': 'Belfast and Province of Ulster Directory', 'Belfast': 'Belfast Directory'}

BELFAST = {'id': 'belfast-corporation', 'name': 'Belfast Corporation (before 1921)', 'kind': 'council', 'jurisdiction': 'ireland'}
COUNTIES = {'id': 'irish-county-offices', 'name': 'County offices in Ireland', 'kind': 'public-body', 'jurisdiction': 'ireland'}
BELFAST_OFFICES = {
    'alderman-belfast-corporation': ('Alderman of Belfast (before 1921)', 'councillor'),
    'councillor-belfast-corporation': ('Councillor of Belfast (before 1921)', 'councillor'),
    'member-belfast-corporation': ('Member of Belfast Town Council, 1846 (alderman or councillor not stated)', 'councillor'),
    'mayor-belfast-corporation': ('Mayor of Belfast (before 1921; Lord Mayor from 1892)', 'mayor'),
}
COUNTY_OFFICES = {'lord-lieutenant': ('Lord Lieutenant', 'county-lieutenant'), 'vice-lieutenant': ('Vice-Lieutenant', 'county-lieutenant'), 'high-sheriff': ('High Sheriff', 'high-sheriff')}
WIKIPEDIA_AREAS = {'kind': 'web', 'title': 'Wikipedia, List of Irish local government areas 1898–1921', 'publisher': 'Wikipedia', 'url': 'https://en.wikipedia.org/wiki/List_of_Irish_local_government_areas_1898%E2%80%931921'}
CSO = 'https://www.cso.ie/en/media/csoie/census/census{}results/volume1/{}.pdf'


def census_towns(page):
    """The census tables that print a town under the Towns Improvement Act of 1854 by its old name, by both and by the new one."""
    rows = (('1926', 'Saorstát Éireann, Census of Population 1926, volume I', 'Table 7', '15', 'C_1926_V1_T7_ocr'),
            ('1936', 'Saorstát Éireann, Census of Population 1936, volume I', 'Table 13', page, 'C_1936_Vol_1_T13'),
            ('1946', 'Census of Population of Ireland 1946, volume I', 'Table 7', '14', 'C_1946_V1_T7'))
    return [{'kind': 'book', 'title': f'{title}, {table}, p. {p}', 'publisher': 'Stationery Office', 'page': p, 'url': CSO.format(year, file)}
            for year, title, table, p, file in rows]


# The rural districts of the Castleblayney union: the ids carry the names of 1899, and each council changed its name while it stood (they were never
# joined). A renamed office keeps its id (docs/facts-model.md). council id -> its later name, the name before with its last date, its end, the sources.
RENAMED = {
    'castleblayney-no-1-rural-district-council': ('Castleblayney Rural District Council', {'name': 'Castleblayney No. 1 Rural District Council', 'until': '1902', 'note': 'Renamed: by 1902'}, None, [WIKIPEDIA_AREAS]),
    'castleblayney-no-2-rural-district-council': ('Crossmaglen Rural District Council', {'name': 'Castleblayney No. 2 Rural District Council', 'until': '1899-06'}, '1921-04-01', [
        {**WIKIPEDIA_AREAS, 'note': 'Belfast News-Letter, 13 June 1899, p. 6, for the name; as Wikipedia cites it'},
        {'kind': 'book', 'title': 'Census of Northern Ireland 1926: County of Armagh, p. vi', 'publisher': 'HMSO', 'page': 'vi',
         'url': 'https://www.nisra.gov.uk/sites/nisra.gov.uk/files/publications/1926-census-county-armagh-report.PDF'}]),
    # one body under two names: the censuses of 1926 and 1946 print the towns under the Act of 1854 with the same nine members and
    # the same acres (744; 507), first as Bagenalstown and Maryborough, then as Muine Beag (Bagenalstown) and Port Laoighise
    # (Maryborough); the list of 1936 has the new names already (w85-gaps-1). The later name as Ireland: A Directory 1981 prints it.
    'bagnalstown-town-commissioners': ('Muine Bheag Town Commissioners', {'name': 'Bagnalstown Town Commissioners', 'until': '1936', 'note': 'Renamed: by 1936'}, None, census_towns('141')),
    'maryborough-town-commissioners': ('Portlaoise Town Commissioners', {'name': 'Maryborough Town Commissioners', 'until': '1936', 'note': 'Renamed: by 1936'}, None, census_towns('142')),
}
COUNCIL_OFFICES = {'chair': ('Chairman of', 'council-chair'), 'vice-chair': ('Vice-Chairman of', 'council-vice-chair'),
                   'deputy-vice-chair': ('Deputy vice-chairman of', 'council-vice-chair'), 'councillor': ('Member of', 'councillor')}


def dump(path, doc):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


def in_place(rows, mine, key='id'):
    """The rows with those of `mine` (id -> row) written where they stand, the new ones at the end."""
    held = {r[key] for r in rows}
    return [mine.get(r[key], r) for r in rows] + [r for i, r in mine.items() if i not in held]


def renamed(office, prefix):
    """The office of a council that changed its name, with its later name, the name before, its end and the sources; any other office as it is.
    prefix: the office's words before the council's name."""
    if office['institution'] not in RENAMED:
        return office
    name, before, end, cites = RENAMED[office['institution']]
    return {**office, 'name': f'{prefix} {name}', 'end': end, 'endPrecision': 'day' if end else None,
            'nameHistory': [{**before, 'name': f'{prefix} {before["name"]}'}], 'citations': cites}


def council_name(cid, name):
    return RENAMED[cid][0] if cid in RENAMED else name


def title_of(directory):
    """The directory's title and year: "Belfast And Ulster 1884" is the Belfast and Province of Ulster Directory, 1884."""
    name, year = directory.rsplit(' ', 1)
    return f'{TITLES[name]}, {year}'


def citation(c):
    title = title_of(c['directory'])
    return {'kind': 'book', 'title': f'{title} ({PRONI}), p. {c["page"]}', 'publisher': None, 'url': PRONI_URL, 'page': str(c['page']),
            'citation': f'{title}, p. {c["page"]}', 'fact': f'proni-{c["asset"]}{TAG}'}


def office_of(oid, councils):
    """(name, institution, kind) of an office id"""
    if oid in BELFAST_OFFICES:
        name, kind = BELFAST_OFFICES[oid]
        return name, BELFAST['id'], kind
    for stem, (label, kind) in COUNTY_OFFICES.items():
        if oid == f'{stem}-carrickfergus':
            return f'{label} of Carrickfergus (county of the town)', COUNTIES['id'], kind
        if oid.startswith(f'{stem}-county-'):
            return f'{label} of County {oid[len(stem) + 8:].title()}', COUNTIES['id'], kind
    for stem, (label, kind) in COUNCIL_OFFICES.items():
        cid = oid[len(stem) + 1:]
        if oid.startswith(stem + '-') and cid in councils:
            return f'{label} {councils[cid]}', cid, kind
    sys.exit(f'FAIL: no office {oid}')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--rows', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    with open(a.rows, encoding='utf-8') as fh:
        rows = json.load(fh)
    from import_journal_offices import tenure_id   # noqa: E402

    ids, n = {}, REGISTER_FROM
    for p in rows['people']:
        if p['id']:
            ids[p['key']] = p['id']
            n += 1 if p.get('hadNumber') else 0   # joined after the numbers were given: his stays unused, so no other person's moves
        else:
            ids[p['key']] = str(n)
            n += 1
    if n > REGISTER_TO + 1:
        sys.exit('FAIL: more people than the block holds')
    people = {p['key']: p for p in rows['people']}

    taken = set()
    for f in sorted(os.listdir(TENURES_DIR)):
        if f.endswith('.json') and f != os.path.basename(OUT_FILE):
            taken |= {t['id'] for t in json.load(open(os.path.join(TENURES_DIR, f), encoding='utf-8'))['tenures']}
    tenures = []
    for r in rows['tenures']:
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
    # in place: another step may use an institution or an office of this one (the district councils of Newry, the county offices),
    # so only what this step wrote before and no longer needs goes, and what it keeps stays where it is
    before = {t['officeId'] for t in json.load(open(OUT_FILE, encoding='utf-8'))['tenures']} if os.path.exists(OUT_FILE) else set()
    others = {t['officeId'] for f in os.listdir(TENURES_DIR) if f.endswith('.json') and f != os.path.basename(OUT_FILE)
              for t in json.load(open(os.path.join(TENURES_DIR, f), encoding='utf-8'))['tenures']}
    offices = {}
    for oid in sorted({t['officeId'] for t in tenures}):
        name, inst, kind = office_of(oid, councils)
        offices[oid] = {'id': oid, 'name': name, 'institution': inst, 'jurisdiction': 'ireland', 'kind': kind, 'start': None, 'startPrecision': None,
                        'end': None, 'endPrecision': None, 'nameHistory': [], 'citations': []}
        if inst in RENAMED:
            offices[oid] = renamed(offices[oid], name[:-len(councils[inst]) - 1])
    if {o['id'] for o in off['offices'] if o['institution'] not in {BELFAST['id'], COUNTIES['id'], *councils}} & set(offices):
        sys.exit('FAIL: an office id of this step is taken')
    off['offices'] = in_place([o for o in off['offices'] if o['id'] not in before - others - set(offices)], offices)
    off['institutions'] = in_place(off['institutions'], {i['id']: i for i in [BELFAST, COUNTIES] + [
        {'id': cid, 'name': council_name(cid, name), 'kind': 'council', 'jurisdiction': 'ireland'} for cid, name in sorted(councils.items())]})

    persons = []
    for p in rows['people']:
        if p['id']:
            continue
        own = [t for t in tenures if t['personId'] == ids[p['key']]]
        plain = p['name'][4:] if p['name'].startswith('Sir ') else p['name']
        persons.append({'personId': ids[p['key']], 'key': plain.lower(), 'displayName': plain, 'aliases': list(dict.fromkeys([plain, *p['aliases']])), 'officialPersonIds': [],
                        'basis': sorted({t['officeId'] for t in own}), 'citations': [min(own, key=lambda t: t['startBy'])['citations'][0]]})
    print(f'{len(tenures)} tenures, {len({t["officeId"] for t in tenures})} offices, {len(councils) + 2} institutions, {len(persons)} persons registered, '
          f'{len(people) - len(persons)} joined to persons held')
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
