"""One room dwellings by county, 1901 to 2016, from the CSO's table CNA06 (CC BY 4.0, CSO):

    CSO_PXSTAT_DIR=<PxStat mirror> python scripts/ingest/census/one_room_dwellings.py

writes data/census/derived/roi-one-room-dwellings-<edition>-map-<date>.csv, one a county map, and
data/database/data-entries/one-room-dwellings.json.

CNA06 is "One Room Dwellings in Permanent Private Households" (table updated 11 May 2020; JSON-stat copy taken
15 Dec 2026, sha256 38d6460f...f778f592), for the State, the four provinces and the 26 counties at 15 censuses. It counts
dwellings. The other one-room statistic (HCA13, history_deds_1911.py) counts the people living in them.

The table has no city or county borough: each is counted in its county, and Fingal, South Dublin and Dun
Laoghaire-Rathdown in Dublin. It gives North and South Tipperary at every census, and Tipperary whole from 2011.

Each census is drawn on the county map in force on census day (MAPS): the local authority editions that the
Irish speakers by county are drawn on, with the edition of 1966 for April 1966 and, for 1901 and 1911, the map of
1915, whose 26-county areas are the administrative counties and county boroughs of 1899. A city and its county
council each carry the county's figure, and so do the three county councils of Dublin.
"""
import json

from history_lib import REPO, cube, whole, write_csv
from irish_county import AREA_TYPE, EDITIONS, edition_names

OUT = REPO / 'data/database/data-entries/one-room-dwellings.json'
CC_BY = {'name': 'Creative Commons Attribution 4.0 International', 'short': 'CC BY 4.0', 'url': 'https://creativecommons.org/licenses/by/4.0/'}
YEARS = (1901, 1911, 1926, 1936, 1946, 1961, 1966, 1971, 1981, 1986, 1991, 2002, 2006, 2011, 2016)
# In the CSVs' names: the data store never overwrites a file, so a change of figures takes a new date.
BUILT = '2026-12-16'
# The maps whose rows changed since: Leix, not Laoighis, up to 1957 (Phelim Birch's spelling, owner, 26 Dec 2026).
REBUILT = {1931: '2026-12-26', 1944: '2026-12-26', 1957: '2026-12-26'}
MAPS = {**EDITIONS, 1901: 1915, 1911: 1915, 1966: 1966}
# The map of 1915 is the only edition with the names of before 1922.
OLD_NAMES = {'TIRCONAILL': 'DONEGAL', 'LEIX': "QUEEN'S", 'OFFALY': "KING'S"}
DUBLIN = ('FINGAL', 'SOUTH DUBLIN', 'DUN LAOGHAIRE')
FORMER = {"KING'S": 'Offaly', "QUEEN'S": 'Laois', 'LEIX': 'Laois', 'LAOIGHIS': 'Laois', 'TIRCONAILL': 'Donegal'}


def authorities(edition):
    """The local authorities of the 26 counties on an edition of the map, by their ENGLISH names in the tiles."""
    if edition != 1915:
        return edition_names(edition)
    names = []
    for name in edition_names(1921):
        first, rest = name.split(' ', 1)
        names.append(f'{OLD_NAMES.get(first, first)} {rest}')
    return names


def area_of(name):
    """The table's area that a local authority is, or is counted in."""
    if name.startswith(DUBLIN):
        return 'Dublin'
    if 'TIPPERARY' in name and ('NORTH' in name or 'SOUTH' in name):
        return 'North Tipperary' if 'NORTH' in name else 'South Tipperary'
    first = name.split(' ')[0]
    return FORMER.get(first, first.title())


def read():
    """{area label: {year: dwellings}}, checked: household sizes and counties each add up to the table's totals."""
    values, dims, labels = cube('CNA06')
    size, area, year = (dims.index(d) for d in ('C02254V02726', 'C02779V03348', 'TLIST(A1)'))
    sizes = labels['C02254V02726']
    every = next(code for code, label in sizes.items() if label == 'All private households')
    out, by_size = {}, {}
    for at, value in values.items():
        key = (labels['C02779V03348'][at[area]], int(at[year]))
        if at[size] == every:
            out.setdefault(key[0], {})[key[1]] = whole(value)
        else:
            by_size[key] = by_size.get(key, 0) + (whole(value) or 0)
    provinces = ('Leinster', 'Munster', 'Connacht', 'Ulster (part of)')
    counties = {area_of(name) for name in authorities(2002)}
    assert len(counties) == 27 and set(out) == counties | {'State', 'Tipperary', *provinces}, sorted(out)
    for y in YEARS:
        state = out['State'][y]
        assert state == sum(out[p][y] for p in provinces) == sum(out[c][y] for c in counties), y
        assert out['Tipperary'][y] in (None, out['North Tipperary'][y] + out['South Tipperary'][y]), y
        assert all((row[y] or 0) == by_size[(name, y)] for name, row in out.items()), y
    assert set(YEARS) == set(out['State'])
    return out


def csv_name(edition):
    return f'roi-one-room-dwellings-{edition}-map-{REBUILT.get(edition, BUILT)}.csv'


def table(figures, edition):
    """An edition's CSV: one row a local authority, with the table's area and its dwellings at each census drawn on the edition."""
    years = [y for y in YEARS if MAPS[y] == edition]
    rows = [{'Authority': name, 'Geography': area_of(name), **{f'Dwellings_{y}': figures[area_of(name)][y] for y in years}}
            for name in sorted(authorities(edition))]
    for y in years:
        assert sum({row['Geography']: row[f'Dwellings_{y}'] for row in rows}.values()) == figures['State'][y], y
    return rows


def entries():
    out = []
    for y in YEARS:
        edition = MAPS[y]
        notes = ['Dwellings, not people.',
                 'The table counts a city with its county: both show the figure for the two together.' if edition >= 2002 else
                 'The table counts a county borough with its county: both show the figure for the two together.']
        if edition >= 1994:
            notes.append('Fingal, South Dublin, Dún Laoghaire–Rathdown and Dublin city each show the figure for all of Dublin.')
        if edition == 1915:
            notes.append('The table covers the 26 counties only.')
        out.append({
            'id': f'roi-{y}-one-room-dwellings-county', 'type': 'data-entry',
            'name': f'One room dwellings in permanent private households {y} ({"by county or county borough" if edition < 2002 else "by county or city"})',
            'slug': f'roi-{y}-one-room-dwellings-county', 'category': 'data-population', 'description': '',
            'valueColumn': f'Dwellings_{y}', 'valueLabel': f'One room dwellings {y} (dwellings)', 'logarithmic': False,
            'tableColumns': ['Geography', f'Dwellings_{y}'],
            'keywords': ['census', 'historic', 'data', 'housing', 'one room', 'dwellings', 'households', 'county', str(y)],
            'source': {'title': 'CSO, One Room Dwellings in Permanent Private Households (CNA06)', 'url': 'https://data.cso.ie/table/CNA06', 'licence': CC_BY},
            'geography': f'local-authorities-{edition}', 'csv': f'data/census/derived/{csv_name(edition)}', 'joinKey': 'ENGLISH', 'csvKeyColumn': 'Authority',
            'areaType': 'County or county borough 1915' if edition == 1915 else AREA_TYPE[edition], 'jurisdiction': 'roi', 'theme': 'housing',
            'provider': 'CSO', 'year': y, 'topic': 'one-room-dwellings', 'topicLabel': 'One room dwellings in permanent private households',
            'table': 'CNA06', 'unit': 'count', 'ramp': 'viridis', 'domain': [30, 28000], 'breaks': [100, 250, 500, 1000, 2500, 5000],
            'legendNote': ' '.join(notes)})
    return out


def main():
    figures = read()
    for edition in sorted(set(MAPS[y] for y in YEARS)):
        write_csv(csv_name(edition), table(figures, edition))
    OUT.write_text(json.dumps({'dataEntries': entries()}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    print(f'{OUT.relative_to(REPO)}: {len(entries())} statistics')


if __name__ == '__main__':
    main()
