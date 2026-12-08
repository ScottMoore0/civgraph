"""Write data/database/data-entries/history.json: the statistics drawn from the CSVs of history_counties.py,
history_deds_1911.py and history_deds_1926.py."""
import json

from history_lib import REPO

OUT = REPO / 'data/database/data-entries/history.json'
CC_BY = {'name': 'Creative Commons Attribution 4.0 International', 'short': 'CC BY 4.0', 'url': 'https://creativecommons.org/licenses/by/4.0/'}


def entry(id, name, *, value, label, columns, keywords, source, **rest):
    return {
        'id': id, 'type': 'data-entry', 'name': name, 'slug': id, 'category': 'data-population', 'description': '',
        'valueColumn': value, 'valueLabel': label, 'logarithmic': False, 'tableColumns': columns,
        'keywords': ['census', 'historic', 'data', *keywords], 'source': source, **rest}


# ---- Counties, 1841 to 2021/2022 -----------------------------------------------------------------------------

COUNTY = {
    'geography': 'counties-ireland', 'csv': 'data/census/derived/island-county-population-1841-2022.csv',
    'joinKey': 'COUNTY', 'areaType': 'County', 'jurisdiction': 'ireland', 'theme': 'population',
    'provider': 'CSO, NISRA and the Registrar General for Northern Ireland'}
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


if __name__ == '__main__':
    entries = counties()
    OUT.write_text(json.dumps({'dataEntries': entries}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    print(f'{OUT.name}: {len(entries)} entries')
