#!/usr/bin/env python3
"""People and members of each county and borough electoral area of the Republic at each census, 1936 to 1991.

census-electoral-areas.txt holds the tables as printed in Volume I of the CSO's Census of Population reports, and
census-borough-wards.txt the wards printed inside the borough areas from 1936 to 1961. Every figure was read from the page
images twice.

Checks, all fatal. In every county each column adds to the printed total; males and females are the persons; the whole
adds to the State's population (STATE), and the earlier census's column to that census's. A council's
valuations add to its printed total, but for Dublin County Borough's, which also counts gas, water and electric mains; and
the wards' figures add to their area's. The 1966 table counts two
people more than the State's, in Donegal (108,551; the 1971 report prints 108,549). A figure too worn to read ("?")
stays empty, and its column and row go unchecked. Each area is matched to the council contest Civgraph holds for the
elections whose areas the table uses, by county, name and number of members.

What the reports do not print, and is worked out here, is in a column whose name ends in _calculated.
No map of the areas before 1998 exists, so these are tables only.

    python scripts/ingest/census/build_census_electoral_areas.py [--check]

Outputs (tracked): data/census/derived/roi-<year>-council-electoral-area.csv and roi-<year>-borough-ward.csv
"""
import csv
import io
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
SOURCE = Path(__file__).with_name('census-electoral-areas.txt')
WARDS = Path(__file__).with_name('census-borough-wards.txt')
DERIVED = REPO / 'data/census/derived'
STATE = {1926: 2971992, 1936: 2968420, 1946: 2955107, 1951: 2960593, 1956: 2898264, 1961: 2818341, 1966: 2884002,
         1971: 2978248, 1979: 3368217, 1981: 3443405, 1986: 3540643, 1991: 3525719}
PRINT_ERRORS = {(1966, 'Persons'): 2}
VALUATION = 'Valuation_pounds'
# Printed once for two areas: no figure of their own.
JOINT_VALUATION = {(1936, 'Waterford No. 3'), (1936, 'Waterford No. 4')}
JOINT_VALUE = 14604
JOINT_NOTE = 'Printed as 14604 for Waterford No. 3 and No. 4 together'
MAINS_NOTE = 'Excludes Valuation of Gas, Water and Electric Mains, etc.'


def number(text):
    return None if text in '-?' else int(text)


def read():
    tables = []
    for line in SOURCE.read_text(encoding='utf8').splitlines():
        if not line or line.startswith('//'):
            continue
        if line.startswith('# '):
            year, table, election, columns = line[2:].split('|')
            tables.append({'year': int(year), 'table': table, 'election': election, 'columns': columns.split(), 'councils': []})
        elif line.startswith('p '):
            page = line[2:]
        else:
            name, figures, *contest = line.removeprefix('+ ').split('|')
            row = {'name': name, 'page': page, 'contest': contest[0] if contest else '', 'worn': '?' in figures.split(),
                   **dict(zip(tables[-1]['columns'], map(number, figures.split()), strict=True))}
            if line.startswith('+ '):
                tables[-1]['councils'].append((row, []))
            else:
                tables[-1]['councils'][-1][1].append(row)
    return tables


def check(table):
    year, totals = table['year'], dict.fromkeys(table['columns'], 0)
    worn = set()
    for council, areas in table['councils']:
        where = f'{year} {council["name"]}'
        assert areas and len({a['name'] for a in areas}) == len(areas), f'{where}: areas'
        for row in (council, *areas):
            if None not in (row['Persons'], row['Males'], row['Females']):
                assert row['Persons'] == row['Males'] + row['Females'], f'{where} {row["name"]}: males and females'
        for column in table['columns']:
            figures = [a[column] for a in areas]
            if column == VALUATION:
                check_valuation(year, council, areas)
                continue
            if None in figures:
                assert all(a['worn'] for a in areas if a[column] is None), f'{where}: {column} is not printed'
                worn.add(column)
                continue
            assert council[column] in (None, sum(figures)), f'{where}: {column} adds to {sum(figures)}, printed {council[column]}'
            totals[column] += sum(figures)
    for column in totals:
        census = year if column == 'Persons' else int(column[8:]) if column.startswith('Persons_') else None
        if census and column not in worn:
            assert totals[column] == STATE[census] + PRINT_ERRORS.get((year, column), 0), f'{year}: {column} adds to {totals[column]}'


def check_valuation(year, council, areas):
    joint = [a for a in areas if (year, a['name']) in JOINT_VALUATION]
    assert all(a[VALUATION] is None for a in joint), f'{year}: a joint valuation has figures of its own'
    total = sum(a[VALUATION] for a in areas if a not in joint) + (JOINT_VALUE if joint else 0)
    printed = council[VALUATION]
    dublin = council['name'] == 'Dublin County Borough'
    assert printed is None or (total < printed if dublin else total == printed), f'{year} {council["name"]}: valuations add to {total}, printed {printed}'


def valuation_note(year, council, area):
    return JOINT_NOTE if (year, area) in JOINT_VALUATION else MAINS_NOTE if council == 'Dublin County Borough' else ''


def ward_tables(tables):
    """The wards of each census under their areas, each area's figures added up and compared."""
    areas = {(t['year'], c['name'], a['name']): (t, a) for t in tables for c, rows in t['councils'] for a in rows}
    wards = {}
    for line in WARDS.read_text(encoding='utf8').splitlines():
        if not line or line.startswith('//'):
            continue
        if line.startswith('# '):
            year, page = line[2:].split('|')
            wards[int(year)] = []
        elif line.startswith('@ '):
            council, area = line[2:].split('|')
            wards[int(year)].append((council, area, page, []))
        else:
            name, *figures = line.split('|')
            wards[int(year)][-1][3].append((name, [number(f) for f in figures]))
    for year, groups in wards.items():
        for council, area, _, rows in groups:
            table, printed = areas[year, council, area]
            columns = table['columns'][1:]
            for name, figures in rows:
                assert len(figures) == len(columns) and figures[1] == figures[2] + figures[3], f'{year} {name}'
            for i, column in enumerate(columns):
                figures = [f[i] for _, f in rows]
                joint = None in figures
                assert (joint and (year, area) in JOINT_VALUATION) or sum(figures) == printed[column], f'{year} {area}: {column}'
        yield year, table['columns'][1:], groups


def ward_rows(year, columns, groups):
    yield ['Council', 'Electoral_area', 'Ward', *columns, 'Valuation_note', 'Table', 'Page']
    for council, area, page, rows in groups:
        for name, figures in rows:
            yield [council, area, name, *('' if f is None else f for f in figures), valuation_note(year, council, area), 'Volume I Table 6', page]


def rows_of(table):
    valued = VALUATION in table['columns']
    yield ['Council', 'Electoral_area', *table['columns'], *(['Valuation_note'] if valued else []), 'People_per_member_calculated',
           'Council_elections', 'Contest', 'Table', 'Page']
    for council, areas in table['councils']:
        for a in areas:
            each = round(a['Persons'] / a['Members']) if a['Persons'] else ''
            yield [council['name'], a['name'], *('' if a[c] is None else a[c] for c in table['columns']),
                   *([valuation_note(table['year'], council['name'], a['name'])] if valued else []), each,
                   table['election'], a['contest'], f'Volume I Table {table["table"]}', a['page']]


def write(path, rows, what):
    out = io.StringIO()
    csv.writer(out, lineterminator='\n').writerows(rows)
    if '--check' in sys.argv:
        assert path.read_text(encoding='utf8') == out.getvalue(), f'{path.name} is not what the script writes'
    else:
        path.write_text(out.getvalue(), encoding='utf8', newline='\n')
    print(path.name, out.getvalue().count('\n') - 1, what)


def main():
    tables = read()
    for table in tables:
        check(table)
        write(DERIVED / f'roi-{table["year"]}-council-electoral-area.csv', rows_of(table), 'areas')
    for year, columns, groups in ward_tables(tables):
        write(DERIVED / f'roi-{year}-borough-ward.csv', ward_rows(year, columns, groups), 'wards')


if __name__ == '__main__':
    main()
