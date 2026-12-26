#!/usr/bin/env python3
"""People, electors and seats of each constituency at each census, 1891 and 1926 to 1991, and the electors of 1835, from the printed reports.

census-seats.txt holds the tables as printed: the Dail's from the CSO's Census of Population reports (1926 to
1991), Stormont's and Westminster's from the Registrar General for Northern Ireland's (1926 to 1966), and all Ireland's
Westminster constituencies from two parliamentary papers: those of 1832 (electors in January 1835, paper of 1836) and
those of 1885 (people in 1891, electors in 1893, paper of 1894). The figures were read from the page images, twice.

Checks, all fatal. Every column adds to its printed total, or where the page prints none, to the State's
population in the CSO's table F1001 (STATE), and the seats to the number the Act gives (MEMBERS); males and females
are the persons; religions add to the persons; a printed number of people per member is the people over the members.
The report's own slips are listed in PRINT_ERRORS, no others are allowed. A total misprinted for one constituency, where
its parts and every printed total of the page prove it, is put right in MISPRINTS; the table gives both figures. Every constituency is on the map of its
Act, by its name there, and every one on the map has its row. A census is matched to the constituencies its table
uses, which may be later than the census (1946, 1961, 1981, 1986 and 1991): the Act is in each row.

What the reports do not print, and is worked out here, is in a column whose name ends in _calculated.
No map of the Dail constituencies of 1923 and 1935, or of the Westminster ones of 1832, exists yet, so 1926, 1936 and
1835 are tables only.

    python scripts/ingest/census/build_census_seats.py [--check]

Outputs (tracked): data/census/derived/<jurisdiction>-<year>-<kind>-constituency.csv and
data/database/data-entries/census-seats.json (then npm run build:owner-notes and build:data-entries).
"""
import csv
import io
import json
import re
import sys
from pathlib import Path

from build_census_electoral_areas import JOINT_VALUE, read as read_electoral_areas

REPO = Path(__file__).resolve().parents[3]
SOURCE = Path(__file__).with_name('census-seats.txt')
DERIVED = 'data/census/derived/'
ENTRIES = REPO / 'data/database/data-entries/census-seats.json'
# Each map's feature index lies beside the layer metadata, whose place packages/config names.
INDEXES = REPO / re.search(r"layerMetadata: '(.+)/[^/']+'", (REPO / 'packages/config/src/node.mjs').read_text(encoding='utf8'))[1] / 'feature-indexes'

STATE = {1926: 2971992, 1936: 2968420, 1946: 2955107, 1951: 2960593, 1956: 2898264, 1961: 2818341, 1966: 2884002,
         1971: 2978248, 1979: 3368217, 1981: 3443405}
MEMBERS = {1935: 138, 1947: 147, 1961: 144, 1969: 144, 1974: 148, 1980: 166, 1983: 166, 1990: 166}
# (year, kind, area, column): the printed figure less what the page's own figures give.
PRINT_ERRORS = {
    (1926, 'westminster', '=', 'Electors_females'): 1000,
    (1951, 'stormont', '=', 'Electors'): -8016, (1951, 'stormont', '=', 'Electors_males'): -5761, (1951, 'stormont', '=', 'Electors_females'): -2255,
    (1961, 'stormont', '=', 'Electors'): -12091,
}
# (year, kind, column): a constituency's total misprinted -> the figure printed and its classes of elector (owners, occupiers,
# lodgers). In 1893 the classes of the 85 county seats add to the page's own totals, 11,372, 623,079 and 2,675, and those to its 637,126.
MISPRINTS = {(1893, 'westminster', 'Electors'): {'Carlow': (6711, (313, 6384, 13)), 'North Sligo': (8204, (76, 8121, 6))}}
# A table changed after its file was made public has a new name.
EDITIONS = {(1893, 'westminster'): '-2026-12-26-2'}
QUALIFICATIONS = ('Freeholders_50', 'Freeholders_20', 'Freeholders_10', 'Leaseholders_20', 'Leaseholders_10', 'Rent_charges_50', 'Rent_charges_20',
                  'Freemen', 'Free_burgesses', 'Householders')
# What the return of 1836 says of a number, in its own words.
RETURN_NOTES = {
    'Carrickfergus county town': 'A considerable number of the above are duplicates; but there is not any document in my office by which I can ascertain which are duplicates and which are not.',
    'Donegal county': 'Number of voters registered under the 2 & 3 Will. 4, c. 88, from 10 October 1832 to 23 June 1834',
    'Dublin county': 'many of those names, I am convinced, are not now, nor were at the last election, living, independent of there appearing on the books, in many instances, the same name two and three times repeated.',
    'Galway county': 'Number of freeholders who were registered and qualified to vote at the last general election',
    'Kilkenny city': 'eight only of said electors voted at said election, the contest having been given up on the first day of the polling.',
    'Limerick county': 'No Return.',
    'Tipperary county': 'There was no contest for the county or these two boroughs at the last election.',
    'Clonmel borough': 'There was no contest for the county or these two boroughs at the last election.',
    'Cashel borough': 'There was no contest for the county or these two boroughs at the last election.',
    'New Ross borough': 'The number of electors who had registered as qualified to vote in this borough at the time of the last general election, amounted to 186, of which number 12 died and 17 removed from their residences previous to said general election; but as the clerk of the peace for the county of Wexford is the proper officer with whom the records of such registries are deposited, I beg leave to refer you to his return relative thereto.'}
RATE_ERRORS = {(1961, 'stormont', 'Antrim'), (1961, 'stormont', 'Oldpark'), (1961, 'stormont', 'City of Londonderry')}
ALL_IRELAND = (1832, 1885)  # the Acts whose constituencies cover the island
# The paper of 1894 names a borough by its town alone.
BOROUGHS_1885 = {**{town: f'{town} City' for town in ('Cork', 'Galway', 'Kilkenny', 'Limerick', 'Londonderry', 'Waterford')},
                 'North Derry': 'NORTH LONDONDERRY', 'South Derry': 'SOUTH LONDONDERRY'}
# Pieces of a map that are no constituency: 37 hectares at Blackrock the map leaves between North and South Dublin.
NO_CONSTITUENCY = {'pc-1885-ireland': ['North/South Dublin']}
# The Act's year -> the map, and the names it spells otherwise.
DAIL_MAPS = {1947: 'dail-1947', 1961: 'dail-1961', 1969: 'dail-1969', 1974: 'dail-1974', 1980: 'dail-1980', 1983: 'dail-1983', 1990: 'dail-1990'}
OTHER_NAMES = {
    'Cork City (North-West)': 'Cork North-West', 'Cork City (South-East)': 'Cork South-East',
    'Fermanagh and Tyrone Counties': 'FERMANAGH AND TYRONE', 'Fermanagh and Tyrone Parliamentary Co.': 'FERMANAGH AND TYRONE',
    'Londonderry County and County Borough': 'LONDONDERRY', 'Londonderry Parliamentary Co.': 'LONDONDERRY'}
CC_BY = {'name': 'Creative Commons Attribution 4.0 International', 'short': 'CC BY 4.0', 'url': 'https://creativecommons.org/licenses/by/4.0/'}
PUBLIC_DOMAIN = {'name': 'Public domain (a parliamentary paper of 1894); facts only from the scan, which is CC BY-NC-ND 3.0', 'short': 'Public domain',
                 'url': 'https://creativecommons.org/publicdomain/mark/1.0/'}
OGL = {'name': 'Open Government Licence v3.0', 'short': 'OGL v3.0', 'url': 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/'}


def number(text):
    return None if text in '-?' else float(text) if '.' in text else int(text)


def read():
    tables = []
    for line in SOURCE.read_text(encoding='utf8').splitlines():
        if not line or line.startswith('//'):
            continue
        if line.startswith('# '):
            year, kind, table, page, act, columns, register = line[2:].split('|')
            tables.append({'year': int(year), 'kind': kind, 'table': table, 'page': page, 'act': act, 'columns': columns.split(),
                           'register': register, 'rows': [], 'county': {}, 'total': None})
            continue
        table = tables[-1]
        mark = line[0] if line[:2] in ('= ', '+ ') else ''
        name, figures = (line[2:] if mark else line).split('|')
        row = dict(zip(table['columns'], map(number, figures.split()), strict=True))
        if mark == '=':
            table['total'] = row
        elif mark == '+':
            table['county'][name] = (len(table['rows']), row)
        else:
            assert name not in dict(table['rows']), name
            table['rows'].append((name, row))
    return tables


def correct(table):
    """The misprinted totals put right, each beside the figure printed."""
    for (year, kind, column), slips in MISPRINTS.items():
        if (year, kind) != (table['year'], table['kind']):
            continue
        rows = dict(table['rows'])
        for name, (printed, classes) in slips.items():
            assert rows[name][column] == printed, (year, name, 'the reading is not the figure printed')
            rows[name][column] = sum(classes)
            table.setdefault('misprints', {})[name] = f'{printed:,} printed, {sum(classes):,} used'


def add(rows, column):
    return sum(r[column] or 0 for _, r in rows)


RATES = re.compile(r'_per_|_pct$')


def check(table):
    """The page against itself, and against the State's population."""
    year, kind, rows = table['year'], table['kind'], table['rows']
    where = f'{year} {kind}'
    scheme = int(table['act'][-4:])
    for column in table['columns']:
        if RATES.search(column):
            continue
        if table['total'] and table['total'][column] is None:  # a column the page does not add
            continue
        if table['total']:
            slip = table['total'][column] - add(rows, column)
            assert slip == PRINT_ERRORS.get((year, kind, '=', column), 0), (where, column, slip)
        elif column.startswith('Population_') or column == 'Persons':
            assert add(rows, column) == STATE[int(column[-4:]) if column != 'Persons' else year], (where, column)
        if column == 'Members' and kind == 'dail':
            assert add(rows, column) == MEMBERS[scheme], (where, column)
    start = 0
    for name, (end, printed) in table['county'].items():
        for column in table['columns']:
            assert RATES.search(column) or printed[column] == add(rows[start:end], column), (where, name, column)
        start = end
    for name, r in rows:
        people = r.get(f'Population_{year}', r.get('Persons'))
        for whole, men, women in ((people, f'Males_{year}', f'Females_{year}'), (people, 'Males', 'Females'), (r.get('Electors'), 'Electors_males', 'Electors_females')):
            if whole is not None and men in r:
                assert r[men] + r[women] == whole, (where, name, men)
        if kind == 'religion':
            assert r['Catholics'] + r['Other_religions'] == r['Persons'] and sum(r[c] or 0 for c in table['columns'][3:]) == r['Other_religions'], (where, name)
        if kind == 'over-21':
            assert abs(r['Electors_residence_pct'] - 100 * r['Electors_residence'] / r['Persons_21_and_over']) < 0.051, (where, name)
        if 'Population_per_member' in r:
            assert abs(r['Population_per_member'] - people / r['Members']) < 1, (where, name)
        if r.get('Residence_per_1000') is not None and (year, kind, name) not in RATE_ERRORS:
            assert abs(r['Residence_per_1000'] - 1000 * r['Electors_residence'] / people) <= 1, (where, name)
        classes = [r[c] for c in QUALIFICATIONS if r.get(c) is not None]
        assert not classes or sum(classes) == r['Electors'], (where, name, 'qualifications')
        assert (r.get('Electors_who_voted') or 0) <= (r.get('Electors') or 0), (where, name, 'voted')


def check_1835(tables):
    """The House of 1832 had 65 county and borough constituencies in Ireland besides Dublin University's: 32 counties, 33 boroughs."""
    rows = next(t for t in tables if t['year'] == 1835)['rows']
    counties = [n for n, _ in rows if n.endswith(' county') or n.endswith("'s county")]
    assert (len(rows), len(counties)) == (65, 32), (len(rows), len(counties))
    assert set(RETURN_NOTES) <= {n for n, _ in rows}
    assert [n for n, r in rows if r['Electors'] is None] == ['Limerick county']


def check_over_21(tables):
    """The county reports' electors are the General Summary's, Fermanagh and Tyrone's in two parts."""
    by_kind = {t['kind']: t for t in tables if t['year'] == 1937}
    parts = {}
    for name, r in by_kind['over-21']['rows']:
        name = letters(name.split(' (part of)')[0])
        parts[name] = parts.get(name, 0) + r['Electors_residence']
    summary = {letters(name.replace('Parliamentary Co.', 'Parliamentary County')): r['Electors_residence'] for name, r in by_kind['westminster']['rows'] if r['Persons']}
    assert parts == summary, (parts, summary)


def letters(name):
    """The letters of a name's words, in any order: "East Cork" and "Cork East" are one constituency."""
    name = re.sub(r"'", '', name.upper().replace('Ú', 'U'))
    name = re.sub(r' (PARLIAMENTARY )?COUNTY$', '', name)
    return ''.join(sorted(re.findall(r'[A-Z]+', name)))


def map_of(table):
    scheme = int(table['act'][-4:])
    if table['kind'] == 'dail':
        return DAIL_MAPS.get(scheme)
    if table['kind'] == 'stormont':
        return 'stormont-1929'
    return {1885: 'pc-1885-ireland', 1920: 'pc-1920', 1948: 'pc-1948'}.get(scheme) if table['kind'] == 'westminster' else None


def names_on_map(geography):
    items = json.loads((INDEXES / f'{geography}-vector.json').read_text(encoding='utf8'))['items']
    out = {letters(re.sub(r'^BELFAST ', '', i['name']) if geography == 'stormont-1929' else i['name']): i['name'] for i in items}
    assert len(out) == len(items), geography
    return out


# The footnotes of Table 5, as printed: Dublin's borough constituencies, and in 1936 County Dublin's.
MAINS_NOTE = 'Excludes Valuation of Gas, Water and Electric Mains, etc.'
COUNTY_DUBLIN_NOTE = f'{MAINS_NOTE}, for the portion of Dublin County Borough included in this Constituency.'


def valuation_note(year, name):
    if year == 1936 and name == 'Dublin':
        return COUNTY_DUBLIN_NOTE
    return MAINS_NOTE if name.startswith(('Dublin North', 'Dublin South', 'Dublin Townships')) else ''


def check_valuations(tables):
    """The constituencies' valuations and the council electoral areas' are two printed tables of the same land."""
    areas = {t['year']: t for t in read_electoral_areas()}
    for table in tables:
        if 'Valuation_pounds' in table['columns']:
            year = table['year']
            land = sum(a['Valuation_pounds'] or 0 for _, rows in areas[year]['councils'] for a in rows) + (JOINT_VALUE if year == 1936 else 0)
            assert add(table['rows'], 'Valuation_pounds') == land, (year, 'valuation', land)


JURISDICTION = {'dail': 'roi', 'religion': 'roi', 'stormont': 'ni', 'westminster': 'ni', 'over-21': 'ni'}
UNIVERSITY = ("Queen's University", "The Queen's University")


def all_ireland(table):
    return int(table['act'][-4:]) in ALL_IRELAND


def jurisdiction_of(table):
    return 'ireland' if all_ireland(table) else JURISDICTION[table['kind']]


def rows_of(table):
    geography = map_of(table)
    left = names_on_map(geography) if geography else {}
    for piece in NO_CONSTITUENCY.get(geography, []):
        left.pop(letters(piece))
    other_names = BOROUGHS_1885 if all_ireland(table) else OTHER_NAMES
    dail = table['kind'] in ('dail', 'religion')
    add_people = dail and table['kind'] == 'dail' and 'Population_per_member' not in table['columns']
    add_people = add_people or (table['kind'] == 'westminster' and (table['year'] == 1937 or all_ireland(table) and 'Electors' not in table['columns']))
    valued = 'Valuation_pounds' in table['columns']
    add_electors = 'Electors' not in table['columns'] and 'Electors_males' in table['columns']
    quoted = table['year'] == 1835
    pages = [] if 'Page' in table['columns'] else [table['page']]  # or each row has its own
    misprints = table.get('misprints')
    header = [*(['Constituency'] if geography else []), 'Geography', *table['columns'], *(['Valuation_note'] if valued else []), *(['Electors_calculated'] if add_electors else []),
              *(['People_per_seat_calculated'] if add_people else []), *(['Return_note'] if quoted else []), 'Act', *(['Register'] if table['register'] else []), 'Table', *(['Page'] if pages else []), *(['Misprint'] if misprints else [])]
    out = [header]
    for name, r in table['rows']:
        key = []
        if geography:
            key = [''] if name.startswith(UNIVERSITY) else [left.pop(letters(other_names.get(name, name)))]
        people = r.get(f'Population_{table["year"]}', r.get('Persons'))
        out.append([*key, name, *('' if v is None else v for v in r.values()),
                    *([valuation_note(table['year'], name)] if valued else []),
                    *([r['Electors_males'] + r['Electors_females']] if add_electors else []),
                    *([round(people / r['Members']) if people else ''] if add_people else []),
                    *([RETURN_NOTES.get(name, '')] if quoted else []),
                    table['act'], *([table['register']] if table['register'] else []), table['table'], *pages, *([misprints.get(name, '')] if misprints else [])])
    assert not left, (table['year'], table['kind'], sorted(left.values()))
    return out


# ---- The map entries ------------------------------------------------------------------------------------------

AREA = {'dail': 'Dáil constituency', 'stormont': 'Stormont constituency', 'westminster': 'Westminster constituency'}
JOIN = {'dail': 'CON_NAME', 'stormont': 'NAME', 'westminster': 'Name'}
BREAKS = {'dail': [17000, 18000, 19000, 20000, 21000, 22000, 25000], 'stormont': [20000, 25000, 30000, 35000, 45000, 60000],
          'westminster': [90000, 100000, 110000, 120000, 140000, 170000]}
ELECTOR_BREAKS = {'stormont': [10000, 13000, 16000, 19000, 22000, 30000], 'westminster': [60000, 70000, 80000, 100000, 120000]}
# Those of 1885, about half the size.
BREAKS_1885 = {'people-per-seat': [30000, 35000, 40000, 45000, 50000, 55000, 60000], 'parliamentary-electors': [3000, 5000, 6000, 7000, 8000, 9000, 10000]}
# The same classes at every census, so that a colour means one thing.
DOMAINS = {('people-per-seat', 'westminster', 1885): [10000, 90000], ('parliamentary-electors', 'westminster', 1885): [1000, 14000],
           ('people-per-seat', 'dail'): [14000, 46000], ('people-per-seat', 'stormont'): [11000, 75000], ('people-per-seat', 'westminster'): [83000, 201000],
           ('parliamentary-electors', 'stormont'): [7000, 44000], ('parliamentary-electors', 'westminster'): [43000, 137000]}
# Printed figures that look wrong, beside the ones to compare them with (packages/map/src/views/statistic-notes.mjs); every other
# note is made of the owner's approved patterns by owner-notes.mjs. 1961: the rate worked out from the printed electors by
# residence and people. 1966: the census of 1961 and the electorate of the Stormont election of November 1965 (West Tyrone's is not held).
NOTE_FACTS = {
    'ni-1961-parliamentary-electors-stormont': {
        'noteFields': [['boundaries', '1929']],
        'noteTable': {'of': 'Electors by residence per 1,000 people', 'columns': ['asPrinted', 'calculated'], 'rows': [['Antrim', '554', '544'], ['Oldpark', '590', '596']]}},
    'ni-1966-parliamentary-electors-stormont': {
        'noteFields': [['boundaries', '1929']],
        'noteTable': {'of': 'Electors', 'columns': ['1961', 'November 1965', '1966'], 'rows': [['South Tyrone', '17,518', '17,807', '15,646'], ['West Tyrone', '15,209', '', '17,408']]}}}
LABELS = {
    'Valuation_pounds': 'Rateable valuation (£)', 'Valuation_note': 'Note on the valuation',
    'Population_per_member': 'People per seat', 'People_per_seat_calculated': 'People per seat (calculated by Civgraph)', 'Members': 'Seats',
    'Members_NI': 'Seats at Stormont', 'Members_UK': 'Seats at Westminster', 'Persons': 'People', 'Area_acres': 'Area (acres)',
    'Electors_males': 'Electors, men', 'Electors_females': 'Electors, women', 'Electors_residence': 'Electors by residence',
    'Residence_per_1000': 'Electors by residence per 1,000 people', 'Other_per_1000': 'Other electors per 1,000 people',
    'Males_21_and_over': 'Men aged 21 and over', 'Females_30_and_over': 'Women aged 30 and over',
    'Electors_calculated': 'Electors (men and women added by Civgraph)', 'Page': 'Page in the report', 'Misprint': 'Misprint corrected'}
CSO_FILES = {1946: 'census1946results/volume1/C_1946_V1_T5.pdf', 1951: 'census1951results/volume1/C_1951_V1_T5.pdf', 1956: 'census1956results/volume1/C_1956_VOL_1_T5.pdf',
             1961: 'census1961results/volume1/C_1961_VOL_1_T5.pdf', 1966: 'census1966results/volume1/C_1966_VOL_1_T14.pdf', 1971: 'census1971results/volume1/C_1971_V1_T14.pdf',
             1979: 'census1979results/volume1/C_1979_V1_T10.pdf', 1981: 'census1981results/volume1/C_1981_V1_T15.pdf', 1986: 'census1986results/volume1/C_1986_V1_T15.pdf',
             1991: 'census1991results/volume1/C1991_V1_T16.pdf'}


def source_of(table):
    year = table['year']
    if table['kind'] == 'dail':
        volume, number_ = table['table'].split(' Table ')
        return {'title': f'CSO, Census of Population {year}, {volume}, Table {number_}, p. {table["page"]}: population of each constituency',
                'url': f'https://www.cso.ie/en/media/csoie/census/{CSO_FILES[year]}', 'licence': CC_BY}
    if all_ireland(table):
        return {'title': f'Return of the population, inhabited houses and electors of each parliamentary county and borough in Ireland (House of Commons Papers 1894 (126), vol. LXVIII, p. 315), pp. {table["page"].replace("-", "–")}',
                'url': 'https://archive.org/details/op1253275-1001', 'licence': PUBLIC_DOMAIN}
    report, number_ = table['table'].split(' Table ')
    return {'title': f'Registrar General for Northern Ireland, Census of Population of Northern Ireland {year}, {report}, Table {number_}, p. {table["page"]}: parliamentary constituencies',
            'licence': OGL}


def entries_of(table, rows):
    geography, kind, year = map_of(table), table['kind'], table['year']
    if not geography:
        return []
    header = rows[0]
    scheme = int(re.search(r'\d{4}', geography)[0])
    jurisdiction = jurisdiction_of(table)
    provider = 'CSO' if kind == 'dail' else 'House of Commons' if all_ireland(table) else 'Registrar General for Northern Ireland'
    drawn = [dict(zip(header, r)) for r in rows[1:] if r[0]]
    base = {'type': 'data-entry', 'category': 'data-population', 'description': '', 'logarithmic': False, 'ramp': 'viridis', 'unit': 'count',
            'geography': geography, 'csv': DERIVED + file_of(table), 'joinKey': 'C1885' if all_ireland(table) else JOIN[kind], 'csvKeyColumn': 'Constituency', 'areaType': f'{AREA[kind]} {scheme}',
            'jurisdiction': jurisdiction, 'provider': provider, 'theme': 'population',
            'table': f'{year} {table["table"]}', 'year': year, 'source': source_of(table)}
    shown = [c for c in header[1:] if c not in ('Act', 'Register', 'Table')]
    where = {'dail': 'Dáil', 'stormont': 'Stormont', 'westminster': 'Westminster'}[kind]

    def one(topic, label, name, value, breaks, words):
        domain = DOMAINS.get((topic, kind, scheme)) or DOMAINS[topic, kind]
        breaks = BREAKS_1885[topic] if scheme == 1885 else breaks
        assert all(domain[0] <= r[value] <= domain[1] for r in drawn), (year, topic, kind)
        id = f'{jurisdiction}-{year}-{topic}-{kind}'
        return {'id': id, 'name': f'{name} {year} (by {where} constituency)', 'slug': id, **base, 'valueColumn': value, 'valueLabel': label,
                'tableColumns': shown, 'columnLabels': {c: LABELS[c] for c in shown if c in LABELS}, 'keywords': ['census', 'historic', 'data', 'constituency', where.lower(), *words, str(year)],
                'topic': topic, 'topicLabel': name, 'domain': domain, 'breaks': breaks, **NOTE_FACTS.get(id, {})}
    out = []
    value = next((c for c in ('Population_per_member', 'People_per_seat_calculated') if c in header), 'Persons' if 'Persons' in header else None)
    if value:
        # Each seat of Stormont, and of Westminster from 1948, is a constituency of its own: its people are the printed ones.
        out.append(one('people-per-seat', LABELS[value] if value != 'Persons' else 'People per seat', 'People per seat', value, BREAKS[kind], ['population', 'seats', 'representation']))
    electors = next((c for c in ('Electors', 'Electors_calculated') if c in header), None)
    if electors:
        register = table['register'].replace('Register of ', '').replace(' register', '')
        label = f'Electors, register of {register}' if electors == 'Electors' else f'Electors, register of {register} (men and women added by Civgraph)'
        out.append(one('parliamentary-electors', label, 'Parliamentary electors', electors, ELECTOR_BREAKS[kind], ['electors', 'electorate', 'voters', 'register']))
    return out


def file_of(table):
    kind = {'religion': 'dail-constituency-religion', 'over-21': 'westminster-constituency-over-21'}.get(table['kind'], f'{table["kind"]}-constituency')
    return f'{jurisdiction_of(table)}-{table["year"]}-{kind}{EDITIONS.get((table["year"], table["kind"]), "")}.csv'


def main():
    files, entries = {}, []
    tables = read()
    check_valuations(tables)
    check_over_21(tables)
    check_1835(tables)
    for table in tables:
        correct(table)
        check(table)
        rows = rows_of(table)
        out = io.StringIO()
        csv.writer(out, lineterminator='\n').writerows(rows)
        files[REPO / DERIVED / file_of(table)] = out.getvalue()
        entries += entries_of(table, rows)
        print(file_of(table), len(rows) - 1, 'rows')
    # The notes scripts/build/owner-notes.mjs wrote stay.
    held = {e['id']: e.get('legendNote') for e in json.loads(ENTRIES.read_text(encoding='utf8'))['dataEntries']} if ENTRIES.exists() else {}
    for entry in entries:
        if held.get(entry['id']) and entry['id'] not in NOTE_FACTS:
            entry['legendNote'] = held[entry['id']]
    files[ENTRIES] = json.dumps({'dataEntries': entries}, ensure_ascii=False, indent=1) + '\n'
    for path, text in files.items():
        if '--check' in sys.argv:
            assert path.read_text(encoding='utf8') == text, f'{path.name} is not what the script writes'
        else:
            path.write_text(text, encoding='utf8', newline='\n')
    print(len(entries), 'map entries')


if __name__ == '__main__':
    main()
