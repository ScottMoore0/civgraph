"""The statistics of the townland and civil parish tables (history_townlands.py, history_parish_religion.py):
writes data/database/data-entries/history-townlands.json and data/census/derived/townland-tables/index.json.

CSO_REPORTS: the list of the CSO's scanned reports and their addresses (scrape-cso-historical-reports.mjs), not in git."""
import json
import os
import re
from pathlib import Path

from history_entries import POPULATION, RELIGIONS, entry
from history_lib import REPO

OUT = REPO / 'data/database/data-entries/history-townlands.json'
FOLDER = 'data/census/derived/townland-tables'
NI = ('antrim', 'armagh', 'down', 'fermanagh', 'londonderry', 'tyrone')
COUNTIES = sorted((*NI, 'carlow', 'cavan', 'clare', 'cork', 'donegal', 'dublin', 'galway', 'kerry', 'kildare', 'kilkenny', 'laois', 'leitrim',
                   'limerick', 'longford', 'louth', 'mayo', 'meath', 'monaghan', 'offaly', 'roscommon', 'sligo', 'tipperary', 'waterford',
                   'westmeath', 'wexford', 'wicklow'))
OLD_NAMES = {'laois': "Queen's County", 'offaly': "King's County"}
YEARS = (1841, 1851, 1861, 1871, 1881, 1891, 1901, 1911)
BOOKS = (1851, 1891, 1901, 1911)
# Two books the CSO's set lacks, in the University of Southampton's copies.
ELSEWHERE = {('dublin', 1851): 'op1247341-1001', ('limerick', 1901): 'op1254512-1001'}
ARCHIVE = 'https://archive.org/details/civgraph-cso-historical-reports'
# Draft wording: data/owner-wording.json.
TOWNS = 'A town or village counted on a line of its own is not in its townland’s figure.'
UNCLEAR = 'Townlands whose figures we could not confirm have no colour.'


UNCLEAR_LABEL = {'Unclear': 'Figures not confirmed'}
# The figures are the printed census's, published 1843 to 1913 under a Crown copyright long run out; only the figures are
# taken from the scans of the books (the CSO's, CC BY 4.0, and the two Southampton copies in ELSEWHERE). So the census is
# the provider and the figures public domain, as the towns' figures (history_town_populations.py) and the Local Government Board's return of 1901 (w64-combined, 24 Dec 2026).
# Draft wording of the licence's name: data/owner-wording.json (townland-licence).
PROVIDER = 'Census of Ireland'
LICENCE = {'name': 'Public domain (the printed census); facts only from the scans', 'short': 'Public domain',
           'url': 'https://creativecommons.org/publicdomain/mark/1.0/'}


def source(what, books):
    return {'title': f'Census of Ireland, {" and ".join(map(str, books))}, county books: {what} (Central Statistics Office copies)', 'url': ARCHIVE, 'licence': LICENCE}


def townlands(table):
    file = lambda county: f'{FOLDER}/{county}-{table}.csv'
    return {'geography': 'ni-townlands-1844', 'csv': file(COUNTIES[0]), 'joinKey': 'OBJECTID', 'csvKeyColumn': 'Id', 'areaType': 'Townland',
            'jurisdiction': 'ireland', 'provider': PROVIDER, 'columnLabels': UNCLEAR_LABEL,
            'parts': [{'geography': f'{county}-townlands', 'csv': file(county), 'joinKey': 'TOWNLAND_ID' if county in NI else 'OBJECTID', 'csvKeyColumn': 'Id'} for county in COUNTIES]}


def book(year):
    """The book a census is read from: 1841 is in the book of 1851, 1861 to 1881 in that of 1891."""
    return 1851 if year <= 1851 else 1891 if year <= 1891 else year


def townland_entries():
    out = []
    people, houses, land = townlands('people'), townlands('houses'), townlands('land')
    counted = [f'Population_{y}' for y in YEARS]
    for year in YEARS:
        out.append(entry(
            f'ireland-{year}-population-density-townland', f'Population density {year} (by townland)', value=f'People_per_km2_{year}', label='People per km²',
            columns=['Parish', 'County', *counted, 'Unclear', f'People_per_km2_{year}'], keywords=['population', 'population density', 'townland', 'all-island', str(year)],
            source=source('population of each townland', [book(year)]), **people, year=year, topic='population-density-historic',
            topicLabel='Population density per km² (early censuses)', theme='population', table=f'{book(year)} townland table', unit='density', ramp='viridis',
            domain=[0.5, 5000], breaks=[5, 10, 20, 40, 80, 160, 500], legendNote=f'By the area the census gives, or the map’s where we could not read it. {TOWNS}', noFigureNote=UNCLEAR))
    for a, b, books, extra in ((1841, 1851, [1851], ['famine']), (1841, 1911, [1851, 1911], [])):
        out.append(entry(
            f'ireland-{a}-{b}-population-change-townland', f'Population change {a} to {b} (by townland)', value=f'Change_{a}_{b}_pct', label=f'Change {a} to {b} (%)',
            columns=['Parish', 'County', *counted, 'Unclear', f'Change_{a}_{b}_pct'], keywords=['population change', 'townland', 'all-island', str(a), str(b), *extra],
            source=source('population of each townland', books), **people, period=f'{a}–{b}', **{**POPULATION, 'domain': [-100, 200], 'breaks': [-75, -50, -25, -10, 0, 10, 50]},
            table='Townland tables', legendNote=('Both figures are from the 1851 census, for the same boundaries. ' if b == 1851 else
                                               'Only townlands whose boundaries were much the same at both dates. ') + TOWNS,
            noFigureNote=UNCLEAR + ' Nor have those with fewer than ten people in 1841.'))
    for year in (1841, 1851, 1891, 1901, 1911):
        out.append(entry(
            f'ireland-{year}-people-per-house-townland', f'People per inhabited house {year} (by townland)', value=f'People_per_house_{year}', label='People per inhabited house',
            columns=['Parish', 'County', f'Houses_{year}', f'Inhabited_{year}', 'Unclear', f'People_per_house_{year}'], keywords=['houses', 'housing', 'townland', 'all-island', str(year)],
            source=source('houses of each townland', [book(year)]), **houses, year=year, topic='people-per-house-historic', topicLabel='People per inhabited house (early censuses)',
            theme='housing', table=f'{book(year)} townland table', unit='ratio', ramp='viridis', domain=[1, 12], breaks=[3, 4, 5, 6, 7, 8], legendNote=TOWNS, noFigureNote=UNCLEAR))
    for year in BOOKS:
        out.append(entry(
            f'ireland-{year}-valuation-per-acre-townland', f'Valuation per acre {year} (by townland)', value=f'Pounds_per_acre_{year}', label='£ per acre',
            columns=['Parish', 'County', f'Acres_{year}', f'Valuation_{year}', 'Unclear', f'Pounds_per_acre_{year}'], keywords=['valuation', 'land', 'townland', 'all-island', str(year)],
            source=source('area and valuation of each townland', [year]), **land, year=year, topic='land-valuation-historic', topicLabel='Valuation per acre (early censuses)',
            theme='housing', table=f'{year} townland table', unit='pounds', ramp='viridis', domain=[0.01, 20], breaks=[0.1, 0.25, 0.5, 0.75, 1, 1.5, 3],
            legendNote='The yearly value for rates of the land and buildings, divided by the acres.', noFigureNote=UNCLEAR))
    return out


# The groups of the map's early religion statistics, and Methodists, which only the parish tables give.
PARISH_GROUPS = [*RELIGIONS, ('methodists-historic', 'Methodists (early censuses)', 'Methodist', [0.5, 1, 2, 5, 10, 20])]


def parish_entries():
    out = []
    for year in (1891, 1901, 1911):
        # 1911 has a second edition: the first gave Castletownkindalen's figures to Castletowndelvin
        csv = f'data/census/derived/ireland-{year}-parish-religion{"-2" if year == 1911 else ""}.csv'
        for topic, label, column, breaks in PARISH_GROUPS:
            name = label.replace(' (early censuses)', '')
            out.append(entry(
                f'ireland-{year}-{column.lower()}-parish', f'{name} {year} (by civil parish)', value=f'{column}_pct', label=f'{name} (%)',
                columns=['Barony', 'County', 'Persons', *(c for _, _, c, _ in PARISH_GROUPS), 'OtherReligion', 'Unclear', f'{column}_pct'],
                keywords=['religion', name.lower(), 'civil parish', 'all-island', str(year)], source=source('religion in each parish', [year]),
                geography='civil-parishes-by-province', csv=csv, joinKey='id', areaType='Civil parish', jurisdiction='ireland', provider=PROVIDER, columnLabels=UNCLEAR_LABEL,
                parts=[{'geography': f'civil-parishes-{p}'} for p in ('connacht', 'leinster', 'munster', 'ulster')],
                year=year, topic=topic, topicLabel=label, theme='religion', table='Table XXVIII' if year == 1891 else 'Table XXIX', unit='percent', ramp='viridis', domain=[0, 100], breaks=breaks,
                numeratorColumn=column, denominator={'column': 'Persons', 'label': 'people'},
                legendNote='A parish that lies in two counties is the sum of its parts.', noFigureNote='Parishes whose figures we could not confirm have no colour.'))
    return out


def books():
    """The CSO's copy of each county's books, for the page's links."""
    found = {}
    for asset in json.loads(Path(os.environ['CSO_REPORTS']).read_text(encoding='utf-8'))['assets']:
        m = re.search(r'(1851|1891|1901|1911)_-?_?([A-Za-z_ ]+?)\.pdf$', asset['url'])
        if m:
            found[(m.group(1), re.sub(r'[^a-z]', '', m.group(2).lower()))] = asset['url']
    return found


def index():
    urls = books()
    out = {}
    for county in COUNTIES:
        name = county.title()
        old = re.sub(r'[^a-z]', '', OLD_NAMES.get(county, '').lower())
        mine = {}
        for year in BOOKS:
            url = next((urls[(str(year), k)] for k in (county, f'{county}county', old) if (str(year), k) in urls), None)
            if (county, year) in ELSEWHERE:
                item = ELSEWHERE[(county, year)]
                url = f'https://archive.org/download/{item}/{item}.pdf'
            # Cork and Tipperary are two books each in 1851, and King's and Queen's County were found elsewhere: no link.
            mine[str(year)] = {'title': f'Census of Ireland {year}, {OLD_NAMES.get(county, "County " + name)}', **({'url': url} if url else {})}
        out[county] = {'name': name, 'map': f'{county}-townlands', 'books': mine}
    return out


if __name__ == '__main__':
    made = townland_entries() + parish_entries()
    OUT.write_text(json.dumps({'dataEntries': made}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    (REPO / FOLDER / 'index.json').write_text(json.dumps({'counties': index()}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    print(f'{OUT.name}: {len(made)} entries')
