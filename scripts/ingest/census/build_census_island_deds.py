"""People of the whole island by district electoral division at the censuses both sides took: 1926, 1951, 1961, 1966, 1971.
Writes data/database/data-entries/island-deds.json and data/census/derived/island/ni-<year>-ded.csv.

Each statistic is the Republic's (history_deds_printed.py, history_returns_1926.py, history_entries.py: its maps, table and
classes) with Northern Ireland's divisions (build_census_ni_housing.py) as one map more, and names the books of both. The
Northern Ireland tables written here are the same figures under the names the Republic's columns have; no figure is worked
out here. A change is given only where both sides measure the same years: 1911 to 1926, 1961 to 1966 and 1966 to 1971. The
figures of 1966 for Northern Ireland are those its book of 1971 prints, which has no males and females of 1966.

Run it after those scripts and npm run build:owner-notes, which writes the Republic's notes: a note here is the Republic's,
then what is so of Northern Ireland. --check compares and writes nothing.
"""
import csv
import json
import re
import sys

from build_census_ni_housing import LATER, not_drawn, table
from history_deds_printed import sexes
from history_lib import REPO

ENTRIES = REPO / 'data/database/data-entries'
BOOK = 'Registrar General for Northern Ireland, Census of Population of Northern Ireland {}, {} (Open Government Licence v3.0)'
LATER_BOOK = 'the report of each county and county borough, Table 4'
# The census: Northern Ireland's map and the census whose book its figures are in.
NORTH = {1926: ('ded-1925-06-24', 1926), **{y: (LATER[book][0], book) for y, book in ((1951, 1951), (1961, 1961), (1966, 1971), (1971, 1971))}}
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
    header = ['civ_fid', 'Geography', 'District', 'County', *([f'Population_{before}'] if before else []), f'Population_{year}', f'Males_{year}', f'Females_{year}',
              *([f'Change_{before}_{year}_pct'] if before else []), area, 'Area_from', 'People_per_km2', f'Females_pct_{year}', 'Page']
    return table(header, [[
        r['civ_fid'], r['District'], r.get('Borough_or_district', ''), r['County'], *([r[f'Population_{before}']] if before else []), r[f'Population_{year}'],
        r['Males'] if sexed else '', r['Females'] if sexed else '', *([r[f'Change_{before}_{year}_pct']] if before else []), r[area], 'Census' if r[area] else '',
        r['People_per_km2' if sexed else f'People_per_km2_{year}'], r['Female_pct'] if sexed else '', r['Page']] for r in rows])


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
        # The women's note is the density's without the areas, which it does not use.
        note = re.sub(r'^The census gives no areas for .*? from the map\. ?', '', held[f'roi-{year}-population-density-ded'].get('legendNote', '')) if 'female' in id else south.get('legendNote', '')
        if id == 'ireland-1911-1926-population-change-ded':
            note += ' Northern Ireland’s are both from the 1926 census, for the same boundaries.'
        if year == 1966:
            first, rest = ('', note) if south['unit'] != 'change' else re.match(r'(Both figures .*?\. )(.*)', note).groups()
            note = f'{first}Northern Ireland’s figures are from the 1971 census. {rest}'
        if year != 1926:
            note += f' {not_drawn(year)}'
        one.pop('legendNote', None)
        one.pop('hidden', None)
        if note:
            one['legendNote'] = note
        out.append(one)
    return out


def main():
    made = entries()
    file = ENTRIES / 'island-deds.json'
    if '--check' in sys.argv:
        assert json.loads(file.read_text(encoding='utf8'))['dataEntries'] == made
    else:
        file.write_text(json.dumps({'dataEntries': made}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    for year in NORTH:
        file, text = REPO / f'data/census/derived/island/ni-{year}-ded.csv', north(year)
        if '--check' in sys.argv:
            assert file.read_text(encoding='utf8') == text, file
        else:
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text, encoding='utf8', newline='\n')
    print('checked' if '--check' in sys.argv else 'written')


if __name__ == '__main__':
    main()
