#!/usr/bin/env python3
"""Households and rooms in Northern Ireland by ward in 1981, from the printed census report.

Source: The Northern Ireland Census 1981, Summary Report (Belfast: HMSO, 1983), Table 4, pages 4 to 10.
scripts/ingest/census/census-ni-wards-1981.txt holds the table as printed, but for the book's estimate of
the people in households that were not counted, whose wards do not add to their districts.

The persons are the usual residents who were counted. The 1981 populations already on the map of these wards
are the people present on census night, from the Preliminary Report: another count, not another reading.

Checks, all fatal: 526 wards in 26 districts; in every line males and females are the persons, and the people
in private households no more than the persons; every column of the wards adds to its district, and of the
districts to Northern Ireland; every ward has its key in the wards-1972 crosswalk, each once.

    python scripts/ingest/census/build_census_ni_housing.py [--check]

Outputs (tracked): data/census/derived/ni-1981-housing-ward1972.csv, data/database/data-entries/census-ni-housing.json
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
        'legendNote': 'Counted households only: an estimated 5,971 were not counted.', **rest}


def entries():
    return [
        ward_entry('ni-1981-household-size-ward1972', 'Average household size (Census 1981, by 1972 Ward)', 'People_per_household', ['Households', 'People_in_households'],
                   ['average household size'], topic='household-size', topicLabel='Average household size', theme='households', domain=[1.5, 5], breaks=[2.5, 2.75, 3, 3.25, 3.5, 4]),
        ward_entry('ni-1981-rooms-per-person-ward1972', 'Rooms per person (Census 1981, by 1972 Ward)', 'Rooms_per_person', ['People_in_households', 'Rooms'],
                   ['rooms', 'housing', 'overcrowding'], topic='rooms-per-person', topicLabel='Rooms per person', theme='housing', domain=[0.9, 3], breaks=[1.25, 1.4, 1.5, 1.6, 1.75, 2]),
    ]


def main():
    files = {'data/census/derived/ni-1981-housing-ward1972.csv': wards_1981(),
             'data/database/data-entries/census-ni-housing.json': json.dumps({'dataEntries': entries()}, ensure_ascii=False, indent=1) + '\n'}
    for name, text in files.items():
        if '--check' in sys.argv:
            assert (REPO / name).read_text(encoding='utf8') == text, f'{name} is not what the script writes'
        else:
            (REPO / name).write_text(text, encoding='utf8', newline='\n')
        print(name, 'checked' if '--check' in sys.argv else 'written')


if __name__ == '__main__':
    main()
