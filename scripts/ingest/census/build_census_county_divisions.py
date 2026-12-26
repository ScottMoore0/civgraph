#!/usr/bin/env python3
"""People, houses, area and valuation of each county electoral division of Northern Ireland, 1926 and 1937.

census-county-divisions.txt holds the tables as printed in the Registrar General's county reports. Every figure was read
from the page images, twice, or once against the scan's own text.

Checks, all fatal. In every county each column adds to the printed total, areas in acres, roods and perches and valuations
in pounds and shillings; males and females are the persons; the six counties and the two county boroughs are Northern
Ireland's people. Every division on the map of its date has its row, by county and name, and every row is on the map but
the three the map of 1935 leaves out.

    python scripts/ingest/census/build_census_county_divisions.py [--check]

Outputs (tracked): data/census/derived/ni-<year>-county-electoral-division.csv and
data/database/data-entries/census-county-divisions.json (then npm run build:owner-notes and build:data-entries).
"""
import csv
import io
import json
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
SOURCE = Path(__file__).with_name('census-county-divisions.txt')
DERIVED = 'data/census/derived/'
ENTRIES = REPO / 'data/database/data-entries/census-county-divisions.json'
INDEXES = REPO / re.search(r"layerMetadata: '(.+)/[^/']+'", (REPO / 'packages/config/src/node.mjs').read_text(encoding='utf8'))[1] / 'feature-indexes'
NORTH = {1926: 1256561, 1937: 1279745}
BOROUGHS = {1926: 415151 + 45159, 1937: 438086 + 47813}  # Belfast and Londonderry, which have no county divisions
LEFT_OUT = {1926: [], 1937: ['Glenarm', 'Larne', 'Omagh Urban']}
CARRY = [('Area_perches', 'Area_roods', 40), ('Area_roods', 'Area_acres', 4), ('Valuation_shillings', 'Valuation_pounds', 20)]
OGL = {'name': 'Open Government Licence v3.0', 'short': 'OGL v3.0', 'url': 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/'}
LABELS = {'Persons': 'People', 'Inhabited_houses': 'Inhabited houses', 'Private_families': 'Private families', 'Rooms': 'Rooms occupied by private families',
          'Area_acres': 'Area (acres)', 'Valuation_pounds': 'Rateable valuation (£)', 'Persons_1911': 'People, 1911', 'Persons_1926': 'People, 1926',
          'County_electoral_division': 'Division', 'Page': 'Page in the county report'}
# A draft for the owner (data/owner-wording.json); the note of 1926 is made of his approved pattern by owner-notes.mjs.
DRAFT_NOTES = {1937: 'The boundaries are those of 1935. Glenarm, Larne and Omagh Urban are not on this map.'}


def read():
    tables = []
    for line in SOURCE.read_text(encoding='utf8').splitlines():
        if not line or line.startswith('//'):
            continue
        if line.startswith('# '):
            year, table, date, columns = line[2:].split('|')
            tables.append({'year': int(year), 'table': table, 'date': date, 'columns': columns.split(), 'counties': []})
        elif line.startswith('p '):
            page = line[2:]
        else:
            name, figures, *on_map = line.removeprefix('+ ').split('|')
            row = {'name': name, 'page': page, 'map': on_map[0].replace('.', '') if on_map else name,
                   **dict(zip(tables[-1]['columns'], (None if f == '-' else int(f) for f in figures.split()), strict=True))}
            if line.startswith('+ '):
                tables[-1]['counties'].append((row, []))
            else:
                tables[-1]['counties'][-1][1].append(row)
    return tables


def check(table):
    year = table['year']
    for county, divisions in table['counties']:
        where = f'{year} {county["name"]}'
        for row in (county, *divisions):
            assert row['Persons'] == row['Males'] + row['Females'], f'{where} {row["name"]}: males and females'
        sums = {c: sum(d[c] or 0 for d in divisions) for c in table['columns']}
        for small, large, size in CARRY:
            if small in sums:
                sums[large] += sums[small] // size
                sums[small] %= size
        for column, total in sums.items():
            if all(d[column] is not None for d in divisions):
                assert total == county[column], f'{where}: {column} adds to {total}, printed {county[column]}'
            else:
                assert column == 'Persons_1911' and total < county[column], f'{where}: {column}'
    assert len(table['counties']) == 6
    assert sum(c['Persons'] for c, _ in table['counties']) + BOROUGHS[year] == NORTH[year], year


def keys(date):
    """(county, name) of each division on the map -> what its tiles are joined by."""
    if date == '1924-06-20':
        features = json.loads((REPO / 'data/elections/ni-local/layer-features.json').read_text(encoding='utf8'))['layers'][f'county-ed-{date}']['features']
        out = {(f['county'], f['label']): f['id'] for f in features}
    else:
        features = json.loads((INDEXES / f'county-ed-{date}-vector.json').read_text(encoding='utf8'))['items']
        out = {(f['aliases'][-1], f['name']): f['id'] for f in features}
    assert len(out) == len(features), date
    return out


# The property the tiles carry: the map of 1924 lists each division's district divisions, the map of 1935 numbers them.
JOIN = {1926: 'DEDS', 1937: 'civ_fid'}


def rows_of(table):
    left = keys(table['date'])
    yield ['County', 'County_electoral_division', *table['columns'], 'Map', 'Name_on_map', 'Map_key', 'Table', 'Page']
    out = []
    for county, divisions in table['counties']:
        for d in divisions:
            if not d['map']:
                out.append(d['name'])
            yield [county['name'], d['name'], *('' if d[c] is None else d[c] for c in table['columns']), f'county-ed-{table["date"]}', d['map'],
                   left.pop((county['name'], d['map'])) if d['map'] else '', f'County report Table {table["table"]}', d['page']]
    assert not left and out == LEFT_OUT[table['year']], (table['year'], left, out)


def entry_of(table):
    year = table['year']
    people = [d['Persons'] for _, divisions in table['counties'] for d in divisions]
    domain = [2000, 17000]
    assert domain[0] <= min(people) and max(people) <= domain[1], (year, min(people), max(people))
    id = f'ni-{year}-population-county-ed'
    shown = ['County_electoral_division', 'County', *(c for c in table['columns'] if c not in ('Area_roods', 'Area_perches', 'Valuation_shillings')), 'Page']
    return {'id': id, 'type': 'data-entry', 'name': f'Population {year} (by county electoral division)', 'slug': id, 'category': 'data-population', 'description': '',
            'geography': f'county-ed-{table["date"]}', 'csv': f'{DERIVED}ni-{year}-county-electoral-division.csv', 'joinKey': JOIN[year], 'csvKeyColumn': 'Map_key',
            'valueColumn': 'Persons', 'valueLabel': 'People', 'ramp': 'viridis', 'domain': domain, 'logarithmic': False, 'breaks': [3000, 5000, 7000, 9000, 11000],
            'tableColumns': shown, 'columnLabels': {c: LABELS[c] for c in shown if c in LABELS}, 'keywords': ['census', 'historic', 'data', 'population', 'county electoral division', 'valuation', str(year)],
            'source': {'title': f'Registrar General for Northern Ireland, Census of Population of Northern Ireland {year}, the report of each county, Table {table["table"]}: county electoral divisions', 'licence': OGL},
            'topic': 'population-present', 'topicLabel': 'Population present on census night', 'theme': 'population', 'year': year, 'areaType': f'County electoral division {table["date"][:4]}',
            'jurisdiction': 'ni', 'provider': 'Registrar General for Northern Ireland', 'table': f'{year} County Reports Table {table["table"]}', 'unit': 'count',
            **({'legendNote': DRAFT_NOTES[year]} if year in DRAFT_NOTES else {})}


def main():
    files, entries = {}, []
    for table in read():
        check(table)
        out = io.StringIO()
        csv.writer(out, lineterminator='\n').writerows(rows_of(table))
        files[REPO / DERIVED / f'ni-{table["year"]}-county-electoral-division.csv'] = out.getvalue()
        entries.append(entry_of(table))
        print(table['year'], out.getvalue().count('\n') - 1, 'divisions')
    # The notes scripts/build/owner-notes.mjs wrote stay.
    held = {e['id']: e.get('legendNote') for e in json.loads(ENTRIES.read_text(encoding='utf8'))['dataEntries']} if ENTRIES.exists() else {}
    for entry in entries:
        if held.get(entry['id']) and 'legendNote' not in entry:
            entry['legendNote'] = held[entry['id']]
    files[ENTRIES] = json.dumps({'dataEntries': entries}, ensure_ascii=False, indent=1) + '\n'
    for path, text in files.items():
        if '--check' in sys.argv:
            assert path.read_text(encoding='utf8') == text, f'{path.name} is not what the script writes'
        else:
            path.write_text(text, encoding='utf8', newline='\n')


if __name__ == '__main__':
    main()
