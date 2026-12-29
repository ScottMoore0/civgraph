#!/usr/bin/env python3
"""People, households and rooms in Northern Ireland from the printed census reports: by ward in 1981 and by
district electoral division (DED) in 1926, 1937, 1951, 1961 and 1971.

1981. Source: The Northern Ireland Census 1981, Summary Report (Belfast: HMSO, 1983), Table 4, pages 4 to 10.
scripts/ingest/census/census-ni-wards-1981.txt holds the table as printed, but for the book's estimate of
the people in households that were not counted, whose wards do not add to their districts.

The persons are the usual residents who were counted. The 1981 populations already on the map of these wards
are the people present on census night, from the Preliminary Report: another count, not another reading.

Checks, all fatal: 526 wards in 26 districts; in every line males and females are the persons, and the people
in private households no more than the persons; every column of the wards adds to its district, and of the
districts to Northern Ireland; every ward has its key in the wards-1972 crosswalk, each once.

1926. Source: the report of each county, Table 5, and of each county borough, Table 3, held as printed in
scripts/ingest/census/census-ni-deds-1926.txt. A division's areas leave out the larger rivers and lakes. Six
populations of 1911 are the census's own estimates (*): the change from 1911 is not worked out from them.
Where the map divides two neighbours otherwise than the printed areas do (TOGETHER), both have the figures of the two.

Checks, all fatal: 701 divisions, each one area of the map of 24 June 1925, which draws the divisions of 1926; in
every line males and females are the persons, and the people in private families no more; every column adds to the
129 county electoral divisions and the two county boroughs, but that of 1911 where the book leaves a gap.

1937 to 1971. Source: the report of each county and county borough, Table 4, held as printed in
scripts/ingest/census/census-ni-deds-<year>.txt. Each book gives the population of the census before (that of 1971
the two before) on its own boundaries, and every change is worked out from one book. That of 1971 did not do so for
21 divisions whose area had changed (*): no change, and no density of 1966, is worked out for them. The map of each
census is that of the divisions in force; it leaves out some, most of them in towns, whose rows have no key.
The two of TOGETHER name each other in Shared_with: their one figure is counted once.

Checks, all fatal: in every line males and females are the persons, and the people in private households no more (but
in the lines of PEOPLE_OVER, where the book says so); every column adds to its district's printed total, or misses it
by what NOT_ADDING says of the book; every area of the map has one line.

    python scripts/ingest/census/build_census_ni_housing.py [--check]   (then npm run build:owner-notes, which writes the notes of the changes)

Outputs (tracked): data/census/derived/ni-1981-housing-ward1972.csv, data/census/derived/ni-1926-ded.csv,
data/census/derived/ni-<1937, 1951, 1961, 1971>-ded.csv, data/database/data-entries/census-ni-housing.json
"""
import csv, io, json, re, sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
HERE = Path(__file__).parent
OGL = {'name': 'Open Government Licence v3.0', 'short': 'OGL v3.0', 'url': 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/'}
WARD_COLUMNS = ['Persons', 'Males', 'Females', 'Dwellings_occupier_absent', 'Dwellings_vacant', 'Households', 'People_in_households', 'Rooms', 'Households_not_counted_estimate', 'Hectares']


def bare(text):
    # The map prints "Belleek & Boa" where the reports print "Belleek and Boa"; its keys drop the sign.
    return re.sub(r'\band\b|[^a-z]', '', re.sub(r'[^a-z]+', ' ', text.lower()))


def lines(name):
    return [line for line in (HERE / name).read_text(encoding='utf8').splitlines() if line and not line.startswith('//')]


def table(header, rows):
    out = io.StringIO()
    csv.writer(out, lineterminator='\n').writerows([header, *rows])
    return out.getvalue()


def add(rows):
    return [sum(column) for column in zip(*rows)]


def wards_1981():
    areas = []
    for line in lines('census-ni-wards-1981.txt'):
        head = line.startswith('# ')
        name, *page, figures = line.removeprefix('# ').split('|')
        figures = [int(f) for f in figures.split(' ')]
        assert len(figures) == len(WARD_COLUMNS), line
        if head:
            areas.append((name, page[0], figures, []))
        else:
            areas[-1][3].append((name, figures))
        persons, males, females, *_ = figures
        assert males + females == persons and figures[6] <= persons, line
    (_, _, total, none), *districts = areas
    assert not none and len(districts) == 26 and add(d[2] for d in districts) == total
    crosswalk = json.loads((REPO / 'data/database/census-join-crosswalks/wards-1972.json').read_text(encoding='utf8'))['map']
    keys = {tuple(map(bare, key.split('--'))): key for key in crosswalk}
    rows = []
    for district, page, printed, wards in districts:
        assert add(f for _, f in wards) == printed, district
        rows += [[keys.pop((bare(district), bare(name))), name, district, *f, round(f[6] / f[5], 2), round(f[7] / f[6], 2), page] for name, f in wards]
    assert len(rows) == 526 and not keys, sorted(keys)
    return table(['W72_ID', 'Geography', 'District', *WARD_COLUMNS, 'People_per_household', 'Rooms_per_person', 'Page'], rows)


# The book gives Portadown South East 190 acres and South West 137, the map 141 and 190; Bessbrook North 211 and South 357,
# the map 476 and 93. Each two come to the same area in both.
TOGETHER = [('Portadown South East', 'Portadown South West'), ('Bessbrook North', 'Bessbrook South')]
ACRE_KM2 = 0.0040468564224


def divisions_1926():
    groups = []
    for line in lines('census-ni-deds-1926.txt'):
        *head, figures = line.removeprefix('# ').split('|')
        acres, roods, perches, *figures = figures.split(' ')
        estimated = figures[0].endswith('*')
        figures = [None if f == '-' else int(f.rstrip('*')) for f in figures]
        area = int(acres) * 160 + int(roods) * 40 + int(perches)
        assert len(figures) == 7 and figures[2] + figures[3] == figures[1] and figures[5] <= figures[1], line
        if line.startswith('# '):
            groups.append((head, [area, *figures], []))
        else:
            groups[-1][2].append([*head, area, *figures, estimated])
    together, rows = {}, []
    for (county, name), printed, members in groups:
        for column, total in enumerate(printed):
            values = [m[3 + column] for m in members]
            assert None in (total, *values) or sum(values) == total, (county, name, column)
        for m in members:
            pair = next((p for p in TOGETHER if m[0] in p), None)
            row = [m[0], name if name.endswith('Borough') else county, m[2], *m[3:], m[1], '']
            if pair:
                together.setdefault(pair, []).append(row)
            else:
                rows.append(row)
    for (first, second), (a, b) in together.items():
        both = [None if None in v else sum(v) for v in zip(a[3:11], b[3:11])]
        assert a[2] == b[2] and first == a[0]
        rows += [[f'{first} and {second} together', a[1], a[2], *both, a[11] or b[11], key[12], other] for key, other in ((a, second), (b, first))]
    out = []
    for name, county, page, area, before, persons, males, females, families, people, rooms, estimated, key, shared in rows:
        acres = area / 160
        change = '' if before is None or estimated else round(100 * (persons / before - 1), 1)
        out.append([key, name, shared, county, round(acres, 2), '' if before is None else before, persons, males, females, families, people, rooms,
                    round(persons / (acres * ACRE_KM2), 1), change, round(100 * females / persons, 1), round(rooms / people, 2), page])
    assert sorted(int(r[0]) for r in out) == list(range(701))
    return table(['civ_fid', 'District', 'Shared_with', 'County', 'Acres', 'Population_1911', 'Population_1926', 'Males', 'Females', 'Private_families', 'People_in_private_families',
                  'Rooms', 'People_per_km2', 'Change_1911_1926_pct', 'Female_pct', 'Rooms_per_person', 'Page'], out)


LATER = {  # census: its map, the areas on it, the columns of population, how the book calls households
    1937: ('ded-1935-06-26', 688, [1926, 1937], 'families'), 1951: ('ded-1950-04-01', 637, [1937, 1951], 'households'),
    1961: ('ded-1958-04-01', 622, [1951, 1961], 'households'), 1971: ('ded-1969-04-02', 609, [1961, 1966, 1971], 'households'),
}
# Printed total less the sum of the printed lines, where the book itself does not add (area in 1971: hundredths of a hectare).
# Coleraine Rural's 19,298 of 1961 is its population before its boundary changed; its divisions' are of after.
NOT_ADDING = {
    (1951, 'Coleraine Rural District', 'people'): -3, (1961, 'Ballymoney Rural District', 'people'): -20,
    (1971, 'Larne Municipal Borough', 'area'): 20, (1971, 'Bangor Municipal Borough', 'area'): -1, (1971, 'Magherafelt Rural District', 'area'): -1,
    (1971, 'Moira Rural District', 'rooms'): 30, (1971, 'Clogher Rural District', 'rooms'): -2, (1971, 'Coleraine Rural District', 1961): 598,
}
PEOPLE_OVER = {(1951, 'Drumcroon'), (1961, 'Lisburn South'), (1961, 'Newtownabbey Carnmoney'), (1961, 'Derrylea')}


def percent(part, whole):
    return '' if None in (part, whole) else round(100 * part / whole, 1)


def divisions_later(year):
    layer, shapes, populations, homes = LATER[year]
    fields = ['area', *populations, 'males', 'females', 'homes', 'people', 'rooms']
    # Whole acres, and hundredths of a hectare; the map's own divisor for the density.
    number = lambda f: None if f in '-?' else round(float(f) * 100) if '.' in f else int(f)
    out, together, seen, districts = [], [], {}, []
    for line in lines(f'census-ni-deds-{year}.txt'):
        *head, figures = line.removeprefix('# ').split('|')
        if line.startswith('# '):
            districts.append((head, None if figures == 'one' else dict(zip(fields, map(number, figures.split(' ')), strict=True)), []))
            continue
        name, key, page = head
        moved = '*' in figures
        row = {**dict(zip(fields, map(number, figures.replace('*', '').split(' ')), strict=True)), 'moved': moved}
        assert row['males'] + row['females'] == row[year], line
        assert row['people'] is None or row['people'] <= row[year] or (year, name) in PEOPLE_OVER, line
        assert not key or key not in seen, (key, name)
        seen[key] = name
        districts[-1][2].append(row)
        out.append([key, name, *reversed(districts[-1][0]), row, page, ''])
    for (county, name), printed, members in districts:
        assert (printed is None) == (len(members) == 1), name
        for f in fields if printed else []:
            values = [m[f] for m in members]
            if None in (printed[f], *values):
                continue
            # The roods and perches left out are less than an acre in each line.
            short, room = printed[f] - sum(values), len(members) if f == 'area' and year in (1951, 1961) else 0
            assert 0 <= short <= room or short == NOT_ADDING.get((year, name, f)), (year, name, f, short)
    assert sorted(int(k) for k in seen if k) == list(range(shapes)), year
    first, second = TOGETHER[1]
    pair = [r for r in out if r[1] in (first, second)]
    both = {**{f: sum(r[4][f] for r in pair) for f in fields}, 'moved': False}
    for r in pair:
        r[1], r[4], r[6] = f'{first} and {second} together', both, second if r[1] == first else first
    change = lambda row, a, b: '' if row['moved'] or None in (row[a], row[b]) else round(100 * (row[b] / row[a] - 1), 1)
    show = lambda v: '' if v is None else v
    header = ['civ_fid', 'District', 'Shared_with', 'Borough_or_district', 'County', 'Hectares' if year == 1971 else 'Acres', *(f'Population_{p}' for p in populations),
              'Males', 'Females', f'Private_{homes}', f'People_in_private_{homes}', 'Rooms',
              *(['People_per_km2_1966'] if year == 1971 else []), 'People_per_km2',
              *(f'Change_{a}_{b}_pct' for a, b in zip(populations, populations[1:])), 'Female_pct', 'Rooms_per_person', 'Page']
    table_rows = []
    for key, name, district, county, row, page, shared in out:
        area = None if row['area'] is None else row['area'] / 100 if year == 1971 else row['area']
        km2 = None if area is None else area / 100 if year == 1971 else area * ACRE_KM2
        density = lambda p: '' if km2 is None else round(row[p] / km2, 1)
        table_rows.append([key, name, shared, district, county, show(area), *(show(row[p]) for p in populations), row['males'], row['females'], *(show(row[f]) for f in ('homes', 'people', 'rooms')),
                           *(['' if row['moved'] else density(1966)] if year == 1971 else []), density(year), *(change(row, a, b) for a, b in zip(populations, populations[1:])),
                           percent(row['females'], row[year]), '' if None in (row['rooms'], row['people']) else round(row['rooms'] / row['people'], 2), page])
    return table(header, table_rows)


def ward_entry(id, name, value, columns, keywords, **rest):
    return {
        'id': id, 'type': 'data-entry', 'name': name, 'slug': id, 'category': 'data-population', 'description': '',
        'geography': 'wards-1972', 'csv': 'data/census/derived/ni-1981-housing-ward1972.csv', 'joinKey': 'W72_ID', 'csvKeyColumn': 'W72_ID',
        'valueColumn': value, 'ramp': 'viridis', 'logarithmic': False, 'tableColumns': ['Geography', 'District', *columns, 'Page', value],
        'keywords': ['census', 'historic', '1981', 'data', *keywords, 'ward', '1972'],
        'source': {'title': 'The Northern Ireland Census 1981, Summary Report, Table 4 (Registrar General Northern Ireland, HMSO, 1983)',
                   'url': 'https://www.nisra.gov.uk/publications/1981-census-reports', 'licence': OGL},
        'joinCrosswalk': 'data/database/census-join-crosswalks/wards-1972.json', 'year': 1981, 'areaType': 'Ward 1972', 'jurisdiction': 'ni',
        'provider': 'Registrar General for Northern Ireland', 'table': '1981 Summary Report Table 4', 'unit': 'ratio',
        'noteFields': [*([KITCHENS[1981]] if value == 'Rooms_per_person' else []), ['notCounted', '5,971 households (estimate)']], **rest}


DENSITY = dict(topic='population-density-historic', topicLabel='Population density per km² (early censuses)', theme='population', unit='density', ramp='viridis', domain=[0.5, 50000],
               breaks=[15, 25, 35, 50, 100, 1000, 10000])
CHANGE = dict(topic='population-present-change', topicLabel='Change in population present on census night', theme='population', unit='change', ramp='change', domain=[-50, 250],
              breaks=[-30, -20, -10, 0, 10, 30])
FEMALE = dict(topic='female-share-historic', topicLabel='Female population share (early censuses)', theme='population', unit='percent', ramp='viridis', domain=[20, 65],
              breaks=[44, 46, 47.5, 49, 50, 52], numeratorColumn='Females')
ROOMS = dict(topic='rooms-per-person', topicLabel='Rooms per person', theme='housing', unit='ratio', ramp='viridis', domain=[0.4, 3], breaks=[0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75])
# Whether a kitchen is a room, as each census prints it: from 1971 every kitchen of a size, before that one lived in.
KITCHENS = {year: ['kitchens', text] for year, text in {
    1926: '“including bedrooms and kitchens, but excluding sculleries (i.e., rooms used only for washing, cleaning, or cooking)” (General Report, p. xix)',
    1937: '“including bedrooms and kitchens, but excluding sculleries (i.e., rooms used only for washing, cleaning, or cooking)” (General Summary, p. iv)',
    1951: '“including bedrooms and kitchens but excluding sculleries (i.e., compartments used only for washing, cleaning, or cooking)” (General Report, p. xiv)',
    1961: '“normally used by the household for living, eating or sleeping purposes” (General Report, p. xix)',
    1971: '“provided they were at least 6 feet wide” (Summary Tables, p. vii)',
    1981: 'Not “less than 2 metres (6 feet 6 inches) wide” (Summary Report, p. x)'}.items()}


def not_drawn(year):
    """The field on the divisions the map lacks: how many, and how much of the people."""
    book = 1971 if year == 1966 else year
    rows = list(csv.DictReader(io.StringIO(divisions_later(book))))
    people = {(r['District'] if r['District'].endswith(' together') else i): int(r[f'Population_{year}']) for i, r in enumerate(rows)}
    left = [int(r[f'Population_{year}']) for r in rows if not r['civ_fid']]
    return f'{len(left)} of {len(rows)} divisions, {round(100 * sum(left) / sum(people.values()))}% of people'


def blanks(year, column):
    """The divisions on the map that have no figure in a column of divisions_later(year): the printed figure it needs is not legible, or is a misprint the book shows."""
    rows = [r for r in csv.DictReader(io.StringIO(divisions_later(year))) if r['civ_fid']]
    return [f"{len(names)} of {len(rows)} divisions: {', '.join(names)} (print not clear)" for names in [sorted(r['District'] for r in rows if r[column] == '')] if names]


def later_entries(year):
    """The statistics only Northern Ireland has: those both sides have are in build_census_island_deds.py."""
    layer, _, populations, homes = LATER[year]
    area = 'Hectares' if year == 1971 else 'Acres'
    by = '(Northern Ireland, by District Electoral Division)'
    undrawn = ['notOnMap', not_drawn(year)]

    def entry(id, name, value, label, columns, keywords, **rest):
        fields = [*([KITCHENS[year]] if value == 'Rooms_per_person' else []), undrawn, *(['blank', b] for b in blanks(year, value))]
        made = division_entry(id, name, value, label, columns, keywords, **rest, noteFields=fields)
        source = {'title': f'Registrar General for Northern Ireland, Census of Population of Northern Ireland {year}, the report of each county and county borough, Table 4', 'licence': OGL}
        return {**made, 'geography': layer, 'csv': f'data/census/derived/ni-{year}-ded.csv', 'source': source, 'areaType': f'DED {year}', 'table': f'{year} County Reports Table 4',
                'tableColumns': ['District', 'Shared_with', 'Borough_or_district', *made['tableColumns'][2:]], 'keywords': [*made['keywords'][:-1], str(year)]}

    made = []
    if year == 1937:
        made.append(entry('ni-1937-population-density-ded', f'Population density 1937 {by}', 'People_per_km2', 'People per km²', ['Population_1937', area], ['population density'], year=year, **DENSITY))
    if year < 1971:
        a = populations[0]
        made.append(entry(f'ni-{a}-{year}-population-change-ded', f'Population change {a} to {year} {by}', f'Change_{a}_{year}_pct', f'Change {a} to {year} (%)',
                          [f'Population_{a}', f'Population_{year}'], ['population change', str(a)], period=f'{a}–{year}', **CHANGE))
    if year == 1937:
        made.append(entry('ni-1937-female-share-ded', f'Female population share 1937 {by}', 'Female_pct', 'Female (%)', ['Males', 'Females', 'Population_1937'],
                          ['female population share', 'women', 'sex'], year=year, **FEMALE, denominator={'column': 'Population_1937', 'label': 'people'}))
    made.append(entry(f'ni-{year}-rooms-per-person-ded', f'Rooms per person {year} {by}', 'Rooms_per_person', 'Rooms per person', [f'Private_{homes}', f'People_in_private_{homes}', 'Rooms'],
                      ['rooms', 'housing', 'overcrowding'], year=year, **ROOMS))
    return made


def division_entry(id, name, value, label, columns, keywords, **rest):
    return {
        'id': id, 'type': 'data-entry', 'name': name, 'slug': id, 'category': 'data-population', 'description': '',
        'geography': 'ded-1925-06-24', 'csv': 'data/census/derived/ni-1926-ded.csv', 'joinKey': 'civ_fid', 'csvKeyColumn': 'civ_fid',
        'valueColumn': value, 'valueLabel': label, 'logarithmic': False, 'tableColumns': ['District', 'Shared_with', 'County', *columns, 'Page', value],
        'keywords': ['census', 'historic', 'data', *keywords, 'ded', '1926'],
        'source': {'title': 'Registrar General for Northern Ireland, Census of Population of Northern Ireland 1926, the report of each county, Table 5, and county borough, Table 3', 'licence': OGL},
        'areaType': 'DED 1926', 'jurisdiction': 'ni', 'provider': 'Registrar General for Northern Ireland', 'table': '1926 County Reports Table 5', **rest}


def entries():
    return [
        division_entry('ni-1926-rooms-per-person-ded', 'Rooms per person 1926 (Northern Ireland, by District Electoral Division)', 'Rooms_per_person', 'Rooms per person',
                       ['Private_families', 'People_in_private_families', 'Rooms'], ['rooms', 'housing', 'overcrowding'], year=1926, **ROOMS, noteFields=[KITCHENS[1926]]),
        *(entry for year in LATER for entry in later_entries(year)),
        ward_entry('ni-1981-household-size-ward1972', 'Average household size (Census 1981, by 1972 Ward)', 'People_per_household', ['Households', 'People_in_households'],
                   ['average household size'], topic='household-size', topicLabel='Average household size', theme='households', domain=[1.5, 5], breaks=[2.5, 2.75, 3, 3.25, 3.5, 4]),
        ward_entry('ni-1981-rooms-per-person-ward1972', 'Rooms per person (Census 1981, by 1972 Ward)', 'Rooms_per_person', ['People_in_households', 'Rooms'],
                   ['rooms', 'housing', 'overcrowding'], **ROOMS),
    ]


def without_notes(text):
    """A file as it is but for the notes, which are written after this script (npm run build:owner-notes)."""
    return re.sub(r',\n +"legendNote": "[^"\n]*"', '', text)


def main():
    files = {'data/census/derived/ni-1981-housing-ward1972.csv': wards_1981(), 'data/census/derived/ni-1926-ded.csv': divisions_1926(),
             **{f'data/census/derived/ni-{year}-ded.csv': divisions_later(year) for year in LATER},
             'data/database/data-entries/census-ni-housing.json': json.dumps({'dataEntries': entries()}, ensure_ascii=False, indent=1) + '\n'}
    for name, text in files.items():
        if '--check' in sys.argv:
            assert without_notes((REPO / name).read_text(encoding='utf8')) == without_notes(text), f'{name} is not what the script writes'
        else:
            (REPO / name).write_text(text, encoding='utf8', newline='\n')
        print(name, 'checked' if '--check' in sys.argv else 'written')


if __name__ == '__main__':
    main()
