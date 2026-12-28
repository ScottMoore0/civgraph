#!/usr/bin/env python3
"""People of each Westminster constituency in 1901 by religion, and those who could not read or write.

Source: Census of Ireland 1901, the book of each county and city, Table XXXIV, held as printed in census-1901-seats.txt.
A constituency that lies in several counties is the sum of its parts. The three of Limerick have a blank row: the copy of its
book that is held is compressed until digits change. In North Londonderry the book has lost the first digit of
the Protestant Episcopalians.

Checks, all fatal: the religions of every line are its people, or fewer where one cannot be read; the illiterate are the
printed proportion of those aged five and over (PRINT_ERRORS: the book's own slips); the divisions of Dublin in each of
its two books add to the line for the borough; with Limerick's 146,098 people the seats have the 4,458,775 of all Ireland;
every constituency is on the map of the Act of 1885, by its name there.

    python scripts/ingest/census/build_census_1901_seats.py [--check]

Outputs (tracked): data/census/derived/ireland-1901-westminster-constituency.csv, data/database/data-entries/census-1901-seats.json
(then npm run build:owner-notes and build:data-entries).
"""
import csv, io, json, sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
SOURCE = Path(__file__).with_name('census-1901-seats.txt')
CSV = 'data/census/derived/ireland-1901-westminster-constituency.csv'
ENTRIES = 'data/database/data-entries/census-1901-seats.json'
SEATS_1891 = 'data/census/derived/ireland-1891-westminster-constituency.csv'
RELIGIONS = ['Catholic', 'ChurchOfIreland', 'Presbyterian', 'Methodist', 'OtherReligion']
DUBLIN = {'College Green', 'Dublin Harbour', 'St Stephens Green', 'St Patricks'}
PRINT_ERRORS = {('North Sligo', 'Sligo'): 15.6}
IRELAND, LIMERICK = 4458775, 146098
BLANK = 'East Limerick, Limerick City, West Limerick (the copy held is not legible)'
ONE_LOST = 'North Londonderry (a digit is missing in print)'


def add(rows):
    return [None if None in column else sum(column) for column in zip(*rows)]


def read():
    seats, boroughs = {}, {}
    for line in SOURCE.read_text(encoding='utf8').splitlines():
        if line.startswith('//'):
            continue
        name, book, page, religions, reading = line.split('|')
        people = [None if f == '?' else int(f) for f in religions.split(' ')]
        aged, illiterate, printed = (float(f) for f in reading.split(' '))
        rest = sum(f or 0 for f in people[1:])
        assert (rest < people[0]) if None in people else (rest == people[0]), line
        assert abs(100 * illiterate / aged - printed) < 0.051 or PRINT_ERRORS.get((name, book)) == printed, line
        figures = [*people, int(aged), int(illiterate)]
        if name.startswith('= '):
            boroughs[book] = figures
        else:
            seats.setdefault(name, []).append((f'{book} {page}', book, figures))
    for book, printed in boroughs.items():
        assert add(f for name, parts in seats.items() if name in DUBLIN for _, b, f in parts if b == book) == printed, book
    return seats


def table():
    seats = read()
    with (REPO / SEATS_1891).open(encoding='utf8', newline='') as file:
        on_map = list(csv.DictReader(file))
    keys = {row['Constituency'].lower(): row for row in on_map}
    assert len(keys) == 100 and not [name for name in seats if name.lower() not in keys] and len(seats) == 97
    header = ['Constituency', 'Geography', 'Population_1901', *RELIGIONS, 'Aged_5_and_over', 'Cannot_read_or_write', 'Catholic_pct', 'ChurchOfIreland_pct', 'Presbyterian_pct',
              'Cannot_read_or_write_pct', 'Members', 'People_per_seat_calculated', 'Act', 'Table', 'Page']
    rows, people = [], 0
    for name, parts in seats.items():
        row = keys[name.lower()]
        figures = add(f for _, _, f in parts)
        population, *religions, aged, illiterate = figures
        people += population
        shares = ['' if n is None else round(100 * n / population, 1) for n in religions[:3]]
        rows.append([row['Constituency'], row['Geography'], population, *('' if n is None else n for n in religions), aged, illiterate, *shares, round(100 * illiterate / aged, 1),
                     row['Members'], round(population / int(row['Members'])), row['Act'], 'Table XXXIV', '; '.join(page for page, _, _ in parts)])
    assert people + LIMERICK == IRELAND, people
    unread = [row for key, row in keys.items() if key not in {name.lower() for name in seats}]
    assert [row['Constituency'] for row in unread] and len(unread) == 3
    rows += [[*(row.get(column, '') if column in ('Constituency', 'Geography', 'Members', 'Act') else '' for column in header)] for row in unread]
    out = io.StringIO()
    csv.writer(out, lineterminator='\n').writerows([header, *sorted(rows, key=lambda row: row[1])])
    return out.getvalue()


def entry(id, name, value, label, columns, keywords, **rest):
    return {
        'id': id, 'type': 'data-entry', 'name': f'{name} 1901 (by Westminster constituency)', 'slug': id, 'category': 'data-population', 'description': '',
        'geography': 'pc-1885-ireland', 'csv': CSV, 'joinKey': 'C1885', 'csvKeyColumn': 'Constituency', 'areaType': 'Westminster constituency 1885', 'jurisdiction': 'ireland',
        'provider': 'Census of Ireland', 'table': 'Table XXXIV', 'year': 1901, 'valueColumn': value, 'valueLabel': label, 'logarithmic': False, 'ramp': 'viridis',
        'source': {'title': 'Census of Ireland, 1901, county books, Table XXXIV (Central Statistics Office copies)', 'url': 'https://archive.org/details/civgraph-cso-historical-reports',
                   'licence': {'name': 'Public domain', 'short': 'Public domain', 'url': 'https://creativecommons.org/publicdomain/mark/1.0/'}},
        'tableColumns': ['Geography', *columns, 'Page', value], 'columnLabels': {'Members': 'Seats', 'People_per_seat_calculated': 'People per seat (calculated by Civgraph)', 'Page': 'Page in the county report'},
        'keywords': ['census', 'historic', 'data', 'constituency', 'westminster', *keywords, 'all-island', '1901'],
        'noteFields': [['boundaries', '1885'], *([['ages', '5 and over']] if 'Aged_5_and_over' in columns else []), ['blank', BLANK if value != 'ChurchOfIreland_pct' else f'{BLANK}; {ONE_LOST}']], **rest}


def share(column, denominator, label, breaks, domain=(0, 100)):
    return {'unit': 'percent', 'domain': list(domain), 'breaks': breaks, 'numeratorColumn': column, 'denominator': {'column': denominator, 'label': label}}


def entries():
    people = ['Population_1901', *RELIGIONS]
    return [
        entry('ireland-1901-roman-catholics-westminster', 'Roman Catholics', 'Catholic_pct', 'Roman Catholics (%)', people, ['religion', 'roman catholics'], topic='roman-catholics-historic',
              topicLabel='Roman Catholics (early censuses)', theme='religion', **share('Catholic', 'Population_1901', 'people', [10, 25, 50, 75, 90, 95, 99])),
        entry('ireland-1901-church-of-ireland-westminster', 'Church of Ireland', 'ChurchOfIreland_pct', 'Church of Ireland (%)', people, ['religion', 'church of ireland'], topic='church-of-ireland-historic',
              topicLabel='Church of Ireland (early censuses)', theme='religion', **share('ChurchOfIreland', 'Population_1901', 'people', [1, 5, 10, 20, 30, 50])),
        entry('ireland-1901-presbyterians-westminster', 'Presbyterians', 'Presbyterian_pct', 'Presbyterians (%)', people, ['religion', 'presbyterians'], topic='presbyterians-historic',
              topicLabel='Presbyterians (early censuses)', theme='religion', **share('Presbyterian', 'Population_1901', 'people', [1, 5, 10, 25, 50, 75])),
        entry('ireland-1901-cannot-read-or-write-westminster', 'People who could not read or write', 'Cannot_read_or_write_pct', 'Cannot read or write (%)', ['Cannot_read_or_write', 'Aged_5_and_over'],
              ['illiteracy', 'literacy', 'education'], topic='cannot-read-or-write', topicLabel='People who cannot read or write', theme='education',
              **share('Cannot_read_or_write', 'Aged_5_and_over', 'people aged 5 and over', [4, 6, 8, 10, 15, 25], (0, 62))),
        entry('ireland-1901-people-per-seat-westminster', 'People per seat', 'People_per_seat_calculated', 'People per seat (calculated by Civgraph)', ['Population_1901', 'Members'],
              ['population', 'seats', 'representation'], topic='people-per-seat', topicLabel='People per seat', theme='population', unit='count', domain=[10000, 125000], breaks=[30000, 35000, 40000, 45000, 50000, 55000, 60000]),
    ]


def main():
    files = {CSV: table(), ENTRIES: json.dumps({'dataEntries': entries()}, ensure_ascii=False, indent=1) + '\n'}
    for name, text in files.items():
        if '--check' in sys.argv:
            assert (REPO / name).read_text(encoding='utf8') == text, f'{name} is not what the script writes'
        else:
            (REPO / name).write_text(text, encoding='utf8', newline='\n')
        print(name, 'checked' if '--check' in sys.argv else 'written')


if __name__ == '__main__':
    main()
