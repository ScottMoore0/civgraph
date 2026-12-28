"""Write data/database/data-entries/history.json: the statistics drawn from the CSVs of history_counties.py,
history_deds_1911.py and history_deds_1926.py."""
import json

from history_lib import REPO

OUT = REPO / 'data/database/data-entries/history.json'
CC_BY = {'name': 'Creative Commons Attribution 4.0 International', 'short': 'CC BY 4.0', 'url': 'https://creativecommons.org/licenses/by/4.0/'}
FEMALE_SHARE = 'Female population share (early censuses)'  # one series, 1926 to 1991


# The Republic's statistics that the whole island's took in (island-deds.json, which is built from them): kept as its parts
# but not shown, and their old addresses open the island's (ISLAND_STATISTIC_IDS, packages/core/src/layer-renames.mjs).
IN_THE_ISLANDS = {*(f'roi-{years}-population-change-ded' for years in ('1911-1926', '1961-1966', '1966-1971')),
                  *(f'roi-{year}-population-density-ded' for year in (1926, 1951, 1961, 1966, 1971)), 'roi-1926-female-share-ded'}


def entry(id, name, *, value, label, columns, keywords, source, **rest):
    return {
        'id': id, 'type': 'data-entry', 'name': name, 'slug': id, 'category': 'data-population', 'description': '',
        'valueColumn': value, 'valueLabel': label, 'logarithmic': False, 'tableColumns': columns,
        'keywords': ['census', 'historic', 'data', *keywords], 'source': source, **({'hidden': True} if id in IN_THE_ISLANDS else {}), **rest}


# ---- Counties, 1841 to 2021/2022 -----------------------------------------------------------------------------

COUNTY = {
    'geography': 'counties-ireland', 'csv': 'data/census/derived/island-county-population-1841-2022.csv',
    'joinKey': 'COUNTY', 'areaType': 'County', 'jurisdiction': 'ireland', 'theme': 'population',
    'provider': ['CSO', 'NISRA', 'Registrar General for Northern Ireland']}
TOGETHER = 'Antrim, Down and Belfast are counted as one area, because Belfast grew across both counties: both counties show the figure for all three.'
NI_2021 = ("Northern Ireland's latest figure is usual residents in 2021, with each county approximated by NISRA from whole Data Zones; "
           "the Republic's is people present on census night in 2022.")
ACT_1898 = ('Boundaries moved under the Local Government (Ireland) Act 1898, and the figures are not adjusted. On the 1911 boundaries the 1891 '
            'population is 5% higher in Westmeath, 4% in Wicklow and 3% in Carlow, 4% lower in Armagh and Sligo and 3% in Waterford; ten other counties '
            'differ by under 2% and thirteen not at all. Dublin, Antrim and Down could not be compared.')
AS_THEN = 'Each census counts a county within its boundaries at the time.'


def county_source(table, latest):
    title = 'CSO, Population at Each Census (F1001); Census of Population 1971, Northern Ireland, county reports, Table 2'
    return {'title': title + ('; NISRA, Census 2021, people by county' if latest else '') + ' (Northern Ireland figures: Open Government Licence v3.0)',
            'url': 'https://data.cso.ie/table/F1001', 'licence': CC_BY}


def counties():
    out = []
    for year in (1841, 1851, 1911, 1926, 1961, 2022):
        latest = year == 2022
        shown = '2021/2022' if latest else str(year)
        out.append(entry(
            f'ireland-{year}-population-county', f'Population {shown} (by county)', value=f'Population_{year}', label=f'Population {shown}',
            columns=['Geography', f'Population_{year}'], keywords=['population', 'county', 'all-island', shown],
            source=county_source('F1001', latest), **COUNTY, year=year, topic='county-population', topicLabel='Population of counties',
            table='F1001; 1971 Table 2' + ('; COUNTY_NI' if latest else ''), unit='count', ramp='viridis', domain=[25000, 1500000],
            breaks=[50000, 100000, 150000, 200000, 300000, 500000],
            legendNote=' '.join([TOGETHER, *([NI_2021] if latest else [AS_THEN])]), **({'estimate': True} if latest else {})))
    for a, b in ((1841, 1851), (1851, 1911), (1911, 1926), (1926, 1961), (1961, 2022), (1841, 2022)):
        latest = b == 2022
        shown = '2021/2022' if latest else str(b)
        moved = a <= 1891 and b >= 1901
        out.append(entry(
            f'ireland-{a}-{b}-population-change-county', f'Population change {a} to {shown} (by county)', value=f'Change_{a}_{b}_pct',
            label=f'Change {a} to {shown} (%)', columns=['Geography', f'Population_{a}', f'Population_{b}', f'Change_{a}_{b}_pct'],
            keywords=['population change', 'county', 'all-island', str(a), shown, *(['famine'] if (a, b) == (1841, 1851) else [])],
            source=county_source('F1001', latest), **COUNTY, period=f'{a}–{b}', topic='county-population-change',
            topicLabel='Change in the population of counties', table='F1001; 1971 Table 2' + ('; COUNTY_NI' if latest else ''),
            unit='change', ramp='change', domain=[-80, 300], breaks=[-50, -30, -20, -10, 0, 10, 30, 100],
            legendNote=' '.join([TOGETHER, *([ACT_1898] if moved else []), *([AS_THEN] if not moved else []),
                                 *(['Later boundary changes are not adjusted for either.' if moved else 'Boundary changes since 1961 are not adjusted for.', NI_2021] if latest else [])]),
            **({'estimate': True} if latest else {})))
    return out


# ---- District electoral divisions, 1911 and 1926 -------------------------------------------------------------

def ded_source(tables):
    return {'title': 'CSO, Historical Censuses of Population, ' + '; '.join(f'{name} ({table})' for table, name in tables.items()),
            'url': f'https://data.cso.ie/table/{next(iter(tables))}', 'licence': CC_BY}


DED_1911 = {
    'geography': 'eds-1911', 'csv': 'data/census/derived/ireland-1911-ded.csv', 'joinKey': 'civ_fid', 'areaType': 'DED 1911', 'jurisdiction': 'ireland', 'provider': 'CSO',
    'parts': [{'geography': 'eds-connacht-1911', 'csvKeyColumn': 'fid_connacht'}, {'geography': 'eds-1911-leinster', 'csvKeyColumn': 'fid_leinster'},
              {'geography': 'eds-munster-1911', 'csvKeyColumn': 'fid_munster'}, {'geography': 'eds-ulster-1911', 'csvKeyColumn': 'fid_ulster'}]}
DED_1926 = {
    'geography': 'eds-1926', 'csv': 'data/census/derived/roi-1926-ded-2026-12-26.csv', 'joinKey': 'civ_fid', 'areaType': 'DED 1926', 'jurisdiction': 'roi', 'provider': 'CSO',
    'parts': [{'geography': f'eds-{p}-1926', 'csvKeyColumn': f'fid_{p}'} for p in ('connacht', 'leinster', 'munster', 'ulster')]}
POPULATION = {'topic': 'population-present-change', 'topicLabel': 'Change in population present on census night', 'theme': 'population',
              'unit': 'change', 'ramp': 'change', 'domain': [-50, 250], 'breaks': [-30, -20, -10, 0, 10, 30]}
# (topic, label, CSV column, class limits), the same in both years.
RELIGIONS = [('roman-catholics-historic', 'Roman Catholics (early censuses)', 'Catholic', [10, 25, 50, 75, 90, 95, 99]),
             ('church-of-ireland-historic', 'Church of Ireland (early censuses)', 'ChurchOfIreland', [1, 5, 10, 20, 30, 50]),
             ('presbyterians-historic', 'Presbyterians (early censuses)', 'Presbyterian', [1, 5, 10, 25, 50, 75])]


def ded_religions(year, where, jurisdiction, table, note):
    out = []
    for topic, label, column, breaks in RELIGIONS:
        plain = label.split(' (')[0]
        notes = [*(['The census calls them Protestant Episcopalians.'] if column == 'ChurchOfIreland' else []), *([note] if note else [])]
        out.append(entry(
            f'{jurisdiction}-{year}-{topic}-ded', f'{plain} {year} (by District Electoral Division)', value=f'{column}_pct', label=f'{plain} (%)',
            columns=['District', 'County', column, f'Population_{year}', f'{column}_pct'], keywords=['religion', plain.lower(), 'ded', str(year)],
            source=ded_source({table: 'religion'}), **where, year=year, table=table, topic=topic, topicLabel=label, theme='religion', unit='percent', ramp='viridis',
            domain=[0, 100], breaks=breaks, numeratorColumn=column, denominator={'column': f'Population_{year}', 'label': 'people'},
            **({'legendNote': ' '.join(notes)} if notes else {})))
    return out


def deds_1911():
    def one(id, name, value, label, columns, words, tables, **rest):
        return entry(id, f'{name} (by District Electoral Division)', value=value, label=label, columns=['District', 'County', *columns, value],
                     keywords=[*words, 'ded', 'all-island'], source=ded_source(tables), **DED_1911, table='; '.join(tables), **rest)
    return [
        one('ireland-1891-1911-population-change-ded', 'Population change 1891 to 1911', 'Change_1891_1911_pct', 'Change 1891 to 1911 (%)',
            ['Population_1891', 'Population_1901', 'Population_1911'], ['population change', '1891', '1911'], {'HCA04': 'area, houses and population'},
            period='1891–1911', **POPULATION,
            legendNote='The 1891 populations are those the CSO table gives for the divisions of 1911. Where a boundary moved between the two censuses, the figure may not be fully adjusted. '
                       'City wards and some towns, 90 divisions, have no 1891 figure and are blank.'),
        one('ireland-1911-population-density-ded', 'Population density 1911', 'People_per_km2', 'People per km²', ['Population_1911', 'Acres'],
            ['population density', '1911'], {'HCA04': 'area, houses and population'}, year=1911, topic='population-density-historic',
            topicLabel='Population density per km² (early censuses)', theme='population', unit='density', ramp='viridis', domain=[1, 45000],
            breaks=[15, 25, 35, 50, 100, 1000, 10000],
            legendNote='By the area the census gives. Eighteen divisions in seven towns have none and are blank: Ballymena, Banbridge, Dungarvan, Kilkenny, Mullingar, Strabane and Wexford.'),
        *ded_religions(1911, DED_1911, 'ireland', 'HCA09', None),
        one('ireland-1911-cannot-read-or-write-ded', 'People who could not read or write 1911', 'Cannot_read_or_write_pct', 'Cannot read or write (%)',
            ['Cannot_read_or_write', 'Aged_9_and_over'], ['illiteracy', 'literacy', 'education', '1911'], {'HCA09': 'religion and literacy'}, year=1911,
            topic='cannot-read-or-write', topicLabel='People who cannot read or write', theme='education', unit='percent', ramp='viridis', domain=[0, 62],
            breaks=[4, 6, 8, 10, 15, 25], numeratorColumn='Cannot_read_or_write', denominator={'column': 'Aged_9_and_over', 'label': 'people aged 9 and over'}, noteFields=[['ages', '9 and over']]),
        one('ireland-1911-one-room-homes-ded', 'People living in one-room homes 1911', 'People_in_one_room_homes_pct', 'In one-room homes (%)',
            ['One_room_homes', 'People_in_one_room_homes', 'Population_1911'], ['housing', 'tenements', 'overcrowding', '1911'], {'HCA13': 'tenements of one room by occupants'},
            year=1911, topic='one-room-homes', topicLabel='People living in one-room homes', theme='housing', unit='percent', ramp='viridis', domain=[0, 41],
            breaks=[0.5, 1, 2, 4, 8, 15], numeratorColumn='People_in_one_room_homes', denominator={'column': 'Population_1911', 'label': 'people'}, estimate=True,
            legendNote='Estimated from the number of one-room tenements by occupants, counting "12 or more" as 12, as the CSO does.')]


def deds_1926():
    irish = {**DED_1926, 'theme': 'language', 'table': 'HCA32; HCA25'}
    source = ded_source({'HCA32': 'Irish speakers', 'HCA25': 'population'})
    gaps = 'Twelve divisions whose boundaries had moved have no 1911 figure and are blank.'
    out = [entry(
        'roi-1911-1926-population-change-ded', 'Population change 1911 to 1926 (by District Electoral Division)', value='Change_1911_1926_pct', label='Change 1911 to 1926 (%)',
        columns=['District', 'County', 'Population_1911', 'Population_1926', 'Change_1911_1926_pct'], keywords=['population change', 'ded', '1911', '1926'],
        source=ded_source({'HCA25': 'population'}), **DED_1926, period='1911–1926', table='HCA25', **POPULATION,
        legendNote='The 1911 populations are those the CSO table gives for the divisions of 1926; where boundaries moved they were refigured.'),
        *ded_religions(1926, DED_1926, 'roi', 'HCA29', '')]
    for year in (1911, 1926):
        out.append(entry(
            f'roi-{year}-irish-speakers-ded', f'Irish speakers {year} (by District Electoral Division of 1926)', value=f'Irish_speakers_{year}_pct', label=f'Irish speakers {year} (%)',
            columns=['District', 'County', f'Irish_speakers_{year}', f'Population_{year}', f'Irish_speakers_{year}_pct'], keywords=['irish language', 'gaeltacht', 'ded', str(year)],
            source=source, **irish, year=year, topic='irish-speakers-historic', topicLabel='Irish speakers (early censuses)', unit='percent', ramp='viridis', domain=[0, 100],
            breaks=[2, 5, 10, 25, 50, 75], numeratorColumn=f'Irish_speakers_{year}', denominator={'column': f'Population_{year}', 'label': 'people'},
            **({'legendNote': f'On the boundaries of 1926. {gaps}'} if year == 1911 else {})))
    out.append(entry(
        'roi-1911-1926-irish-speakers-change-ded', 'Change in Irish speakers 1911 to 1926 (by District Electoral Division)', value='Irish_speakers_change_points',
        label='Change 1911 to 1926 (percentage points)', columns=['District', 'County', 'Irish_speakers_1911_pct', 'Irish_speakers_1926_pct', 'Irish_speakers_change_points'],
        keywords=['irish language', 'gaeltacht', 'ded', '1911', '1926'], source=source, **irish, period='1911–1926', topic='irish-speakers-historic-change',
        topicLabel='Change in Irish speakers (early censuses)', unit='change', ramp='change', domain=[-41, 35], breaks=[-20, -10, -5, 0, 5, 10],
        legendNote=f'Both years on the boundaries of 1926. {gaps}'))
    return out


if __name__ == '__main__':
    entries = counties() + deds_1911() + deds_1926()
    OUT.write_text(json.dumps({'dataEntries': entries}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    print(f'{OUT.name}: {len(entries)} entries')
