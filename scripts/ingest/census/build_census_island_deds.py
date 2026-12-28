"""People of the whole island by district electoral division at the censuses both sides took: 1926, 1951, 1961, 1966, 1971.
Writes data/database/data-entries/island-deds.json, data/census/derived/island/ni-<year>-ded.csv and, for the censuses that print one
figure for several of the Republic's divisions, data/census/derived/island/roi-<year>-ded.csv.

Each statistic is the Republic's (history_deds_printed.py, history_returns_1926.py, history_entries.py: its maps, table and
classes) with Northern Ireland's divisions (build_census_ni_housing.py) as one map more, and names the books of both. The
Northern Ireland tables written here are the same figures under the names the Republic's columns have, and the Republic's are
its own tables with Shared_with, the other divisions that have the same one figure; no figure is worked out here. A change is given only where both sides measure the same years: 1911 to 1926, 1961 to 1966 and 1966 to 1971. The
figures of 1966 for Northern Ireland are those its book of 1971 prints, which has no males and females of 1966.

What differs between the two sides (the day of the census, the book, the boundaries of a change) and what the map lacks are fields
(noteFields). Run it after those scripts, then npm run build:owner-notes, which writes the notes. --check compares and writes nothing.
"""
import csv
import io
import json
import sys
from datetime import date

from build_census_ni_housing import LATER, blanks, not_drawn, table
from history_deds_printed import sexes, shared_with
from history_lib import REPO

ENTRIES = REPO / 'data/database/data-entries'
BOOK = 'Registrar General for Northern Ireland, Census of Population of Northern Ireland {}, {} (Open Government Licence v3.0)'
LATER_BOOK = 'the report of each county and county borough, Table 4'
# The census: Northern Ireland's map and the census whose book its figures are in.
NORTH = {1926: ('ded-1925-06-24', 1926), **{y: (LATER[book][0], book) for y, book in ((1951, 1951), (1961, 1961), (1966, 1971), (1971, 1971))}}
# The day each census of Northern Ireland was taken, as its report prints it; the Republic's are data/registries/census-dates.json. Both sides had that of 2 April 1911.
TAKEN = {1911: '1911-04-02', 1926: '1926-04-18', 1951: '1951-04-08', 1961: '1961-04-23', 1966: '1966-10-09', 1971: '1971-04-25'}
SIDES = ('Republic', 'Northern Ireland')
STATISTICS = [
    *((f'roi-{y}-population-density-ded', y) for y in NORTH), *((f'roi-{y}-female-share-ded', y) for y in (1926, 1951, 1961, 1971)),
    ('roi-1911-1926-population-change-ded', 1926), ('roi-1961-1966-population-change-ded', 1966), ('roi-1966-1971-population-change-ded', 1971),
]


def north(year):
    """The divisions of Northern Ireland at a census, in the Republic's columns."""
    book = NORTH[year][1]
    with open(REPO / f'data/census/derived/ni-{book}-ded.csv', encoding='utf8', newline='') as held:
        rows = list(csv.DictReader(held))
    before = {1926: 1911, 1966: 1961, 1971: 1966}.get(year)
    sexed, area = year == book, 'Hectares' if book == 1971 else 'Acres'
    header = ['civ_fid', 'Geography', 'Shared_with', 'District', 'County', *([f'Population_{before}'] if before else []), f'Population_{year}', f'Males_{year}', f'Females_{year}',
              *([f'Change_{before}_{year}_pct'] if before else []), area, 'Area_from', 'People_per_km2', f'Females_pct_{year}', 'Page']
    return table(header, [[
        r['civ_fid'], r['District'], r['Shared_with'], r.get('Borough_or_district', ''), r['County'], *([r[f'Population_{before}']] if before else []), r[f'Population_{year}'],
        r['Males'] if sexed else '', r['Females'] if sexed else '', *([r[f'Change_{before}_{year}_pct']] if before else []), r[area], 'Census' if r[area] else '',
        r['People_per_km2' if sexed else f'People_per_km2_{year}'], r['Female_pct'] if sexed else '', r['Page']] for r in rows])


def held_rows(csv_path):
    with open(REPO / csv_path, encoding='utf8', newline='') as held:
        return list(csv.DictReader(held))


def south_shared(year, csv_path):
    """The Republic's table of a census with Shared_with, or None where no two divisions share a figure."""
    rows = held_rows(csv_path)
    shared = shared_with(year, rows)
    columns = list(rows[0])
    at = columns.index('Geography') + 1
    return shared and table([*columns[:at], 'Shared_with', *columns[at:]], [[*list(r.values())[:at], other, *list(r.values())[at:]] for r, other in zip(rows, shared)])


def each_side(texts):
    """One text for both sides, or each side's own."""
    return texts[0] if texts[0] == texts[1] else '; '.join(f'{side}: {text}' for side, text in zip(SIDES, texts))


def facts(year, change, south):
    """The fields of a map: the censuses' days, the books of a change and of 1966 and their boundaries, the divisions not on the map or without a figure."""
    registry = json.loads((REPO / 'data/registries/census-dates.json').read_text(encoding='utf8'))['censuses']
    taken = {1911: TAKEN[1911], **{int(c['date'][:4]): c['date'] for c in registry if c['jurisdiction'] == 'roi'}}
    said = lambda day: f'{date.fromisoformat(day):%d %B %Y}'.lstrip('0')
    years, book = (*([change] if change else []), year), NORTH[year][1]
    out = [['censusDate', each_side([' and '.join(said(days[y]) for y in years) for days in (taken, TAKEN)])]]
    if change or book != year:
        out += [['figuresFrom', each_side([f'{year} census', f'{book} census'])], ['boundaries', each_side([str(year), str(book)])]]
    if year > 1926:
        out.append(['notOnMap', f'Northern Ireland: {not_drawn(year)}'])
    value = south['valueColumn']
    drawn = [r for r in held_rows(south['csv']) if any(r[c] for c in r if c.startswith('fid_'))]
    none = [r for r in drawn if r[value] == '']
    assert all(change and r[f'Population_{change}'] == '0' for r in none), (year, none)
    if none:
        out.append(['blank', f"Republic: {len(none)} of {len(drawn):,} divisions: {', '.join(r['Geography'] for r in none)} (no people in {change})"])
    rows = [r for r in csv.DictReader(io.StringIO(north(year))) if r['civ_fid']]
    if change == 1911:
        without = [r for r in rows if r[value] == '']
        estimated = sum(r['Population_1911'] != '' for r in without)
        out.append(['blank', f'Northern Ireland: {len(without)} of {len(rows)} divisions ({len(without) - estimated} have no 1911 population in the 1926 census, {estimated} an estimate)'])
    elif year > 1926 and value != f'Females_pct_{year}':
        out += [['blank', f'Northern Ireland: {b}'] for b in blanks(book, value if book == year or change else f'{value}_{year}')]
    return out


def entries():
    held = {e['id']: e for name in ('history', 'history-1926', 'history-deds') for e in json.loads((ENTRIES / f'{name}.json').read_text(encoding='utf8'))['dataEntries']}
    held |= {e['id']: e for e in sexes()}
    out = []
    for own, year in STATISTICS:
        south, (geography, book) = held[own], NORTH[year]
        id = own.replace('roi-', 'ireland-', 1)
        source = BOOK.format(book, 'the report of each county, Table 5, and county borough, Table 3' if book == 1926 else LATER_BOOK)
        one = {**south, 'id': id, 'slug': id, 'name': south['name'].replace('(by ', '(all Ireland, by '), 'jurisdiction': 'ireland', 'provider': ['CSO', 'Registrar General for Northern Ireland'],
               'keywords': [*south['keywords'], 'ireland', 'all-island'], 'source': {**south['source'], 'title': f"{south['source']['title']}; {source}"},
               'table': f"{south['table']}; {book} County Reports Table {5 if book == 1926 else 4}",
               'parts': [*south['parts'], {'geography': geography, 'csv': f'data/census/derived/island/ni-{year}-ded.csv', 'csvKeyColumn': 'civ_fid'}]}
        change = int(south['period'][:4]) if south['unit'] == 'change' else None
        if not south['csv'].endswith('-sexes.csv') and south_shared(year, south['csv']):  # the tables of the sexes have it already
            one['csv'] = f'data/census/derived/island/roi-{year}-ded.csv'
        one['tableColumns'] = [*(['Shared_with'] if 'Shared_with' not in south['tableColumns'] else []), *south['tableColumns']]
        one.pop('hidden', None)
        if change != 1911:  # how the CSO's table gives the people of 1911 is said as it is on the Republic's map
            one.pop('legendNote', None)
        one['noteFields'] = facts(year, change, south)
        out.append(one)
    return out


def main():
    made = entries()
    file = ENTRIES / 'island-deds.json'
    if '--check' in sys.argv:
        assert [{k: v for k, v in e.items() if k != 'legendNote'} for e in json.loads(file.read_text(encoding='utf8'))['dataEntries']] == [{k: v for k, v in e.items() if k != 'legendNote'} for e in made]
    else:
        file.write_text(json.dumps({'dataEntries': made}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    south = {f'roi-{year}': south_shared(year, held['csv']) for year in NORTH for held in json.loads((ENTRIES / 'history-deds.json').read_text(encoding='utf8'))['dataEntries'] if held['id'] == f'roi-{year}-population-density-ded'}
    for name, text in {**{f'ni-{year}': north(year) for year in NORTH}, **{name: text for name, text in south.items() if text}}.items():
        file = REPO / f'data/census/derived/island/{name}-ded.csv'
        if '--check' in sys.argv:
            assert file.read_text(encoding='utf8') == text, file
        else:
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text, encoding='utf8', newline='\n')
    print('checked' if '--check' in sys.argv else 'written')


if __name__ == '__main__':
    main()
