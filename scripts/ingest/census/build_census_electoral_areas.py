#!/usr/bin/env python3
"""People and members of each county and borough electoral area of the Republic at each census, 1936 to 1991, and people
and area of each county electoral division of Northern Ireland in 1937.

census-electoral-areas.txt holds the tables as printed in Volume I of the CSO's Census of Population reports. Every
figure was read from the page images twice.

Checks, all fatal. In every county each column adds to the printed total; males and females are the persons; the whole
adds to the State's population (STATE), and the earlier census's column to that census's. The 1966 table counts two
people more than the State's, in Donegal (108,551; the 1971 report prints 108,549). A figure too worn to read ("?")
stays empty, and its column and row go unchecked. Each area is matched to the council contest Civgraph holds for the
elections whose areas the table uses, by county, name and number of members.

What the reports do not print, and is worked out here, is in a column whose name ends in _calculated.
No map of the Republic's areas before 1998 exists, and Northern Ireland's map of 1935 leaves three divisions out, so these
are tables only.

    python scripts/ingest/census/build_census_electoral_areas.py [--check]

Outputs (tracked): data/census/derived/roi-<year>-council-electoral-area.csv, ni-1937-county-electoral-division.csv
"""
import csv
import io
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
SOURCE = Path(__file__).with_name('census-electoral-areas.txt')
DERIVED = REPO / 'data/census/derived'
STATE = {1926: 2971992, 1936: 2968420, 1946: 2955107, 1951: 2960593, 1956: 2898264, 1961: 2818341, 1966: 2884002,
         1971: 2978248, 1979: 3368217, 1981: 3443405, 1986: 3540643, 1991: 3525719}
NORTH = {1926: 1256561 - 415151 - 45159, 1937: 1279745 - 438086 - 47813}  # Northern Ireland less its two county boroughs
PRINT_ERRORS = {(1966, 'Persons'): 2}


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


def north(table):
    return table['year'] == 1937


def check(table):
    year, totals = table['year'], dict.fromkeys(table['columns'], 0)
    whole = NORTH if north(table) else STATE
    worn = set()
    for council, areas in table['councils']:
        where = f'{year} {council["name"]}'
        assert areas and len({a['name'] for a in areas}) == len(areas), f'{where}: areas'
        for row in (council, *areas):
            if None not in (row['Persons'], row['Males'], row['Females']):
                assert row['Persons'] == row['Males'] + row['Females'], f'{where} {row["name"]}: males and females'
        for column in table['columns']:
            figures = [a[column] for a in areas]
            if None in figures:
                assert all(a['worn'] for a in areas if a[column] is None), f'{where}: {column} is not printed'
                worn.add(column)
                continue
            assert council[column] in (None, sum(figures)), f'{where}: {column} adds to {sum(figures)}, printed {council[column]}'
            totals[column] += sum(figures)
    for column in totals:
        census = year if column == 'Persons' else int(column[8:]) if column.startswith('Persons_') else None
        if census and column not in worn:
            assert totals[column] == whole[census] + PRINT_ERRORS.get((year, column), 0), f'{year}: {column} adds to {totals[column]}'


def rows_of(table):
    if north(table):
        yield ['County', 'County_electoral_division', *table['columns'], 'Map', 'Name_on_map', 'Table', 'Page']
        for county, divisions in table['councils']:
            for d in divisions:
                yield [county['name'], d['name'], *(d[c] for c in table['columns']), f'county-ed-{table["election"]}', d['contest'],
                       f'County report Table {table["table"]}', d['page']]
        return
    yield ['Council', 'Electoral_area', *table['columns'], 'People_per_member_calculated', 'Council_elections', 'Contest', 'Table', 'Page']
    for council, areas in table['councils']:
        for a in areas:
            each = round(a['Persons'] / a['Members']) if a['Persons'] else ''
            yield [council['name'], a['name'], *('' if a[c] is None else a[c] for c in table['columns']), each,
                   table['election'], a['contest'], f'Volume I Table {table["table"]}', a['page']]


def main():
    for table in read():
        check(table)
        out = io.StringIO()
        csv.writer(out, lineterminator='\n').writerows(rows_of(table))
        path = DERIVED / ('ni-1937-county-electoral-division.csv' if north(table) else f'roi-{table["year"]}-council-electoral-area.csv')
        if '--check' in sys.argv:
            assert path.read_text(encoding='utf8') == out.getvalue(), f'{path.name} is not what the script writes'
        else:
            path.write_text(out.getvalue(), encoding='utf8', newline='\n')
        print(path.name, out.getvalue().count('\n') - 1, 'areas')


if __name__ == '__main__':
    main()
