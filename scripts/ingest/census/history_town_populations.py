"""Population of towns in Ulster at the censuses of 1851 to 1891, as the Belfast and Province of Ulster Directories repeat them: the
statistics drawn from data/census/derived/ulster-town-population-1831-1891.csv. Writes data/database/data-entries/history-towns.json.

The CSV was read by eye from the page images of the Public Record Office of Northern Ireland's street directories (owner, 23 Dec 2026; stream
w64-directories). A directory repeats the last census for years, so a figure belongs to its census, not to the directory: Population_<year> is
the figure and Printed_<year> every reading with the directories that print it. A figure has no Population_<year> where the directories disagree
or print it for two censuses, and an estimate is not in the file. Settlement is the town's 2015 settlement: NISRA's code north of the border, the
Tailte Eireann GUID south of it. Lurgan and Portadown have none: the 2015 map draws them with Craigavon as one.
"""
import json

from history_entries import entry
from history_lib import REPO

OUT = REPO / 'data/database/data-entries/history-towns.json'
CENSUSES = (1851, 1861, 1871, 1881, 1891)
PRONI = 'https://www.nidirect.gov.uk/services/search-street-directories'
# Draft wording: data/owner-wording.json.
NOTE = ('The census figure as the street directories repeat it, sometimes rounded: not a new count. A town is drawn within its 2015 boundary. '
        'Figures on which the directories disagree are left out.')


def entries():
    return [entry(
        f'ulster-{year}-population-town', f'Population {year} (towns in Ulster)', value=f'Population_{year}', label=f'Population {year}',
        columns=['Town', 'County', f'Population_{year}', f'Printed_{year}'], keywords=['population', 'town', 'ulster', 'street directory', str(year)],
        source={'title': f'Census of Ireland {year}, as repeated in the Belfast and Province of Ulster Directory (Public Record Office of Northern Ireland, street directories)', 'url': PRONI,
                'licence': {'name': f'Public domain (figures of the census of {year}); facts only from the directories', 'short': 'Public domain', 'url': 'https://creativecommons.org/publicdomain/mark/1.0/'}},
        geography='settlements-2015', csv='data/census/derived/ulster-town-population-1831-1891.csv', joinKey='Code', csvKeyColumn='Settlement',
        parts=[{'geography': 'settlements-2015'}, {'geography': 'roi-settlements-ungeneralised', 'joinKey': 'GUID'}], areaNameColumn='Town', areaType='Settlement', jurisdiction='ireland',
        provider='Census of Ireland', table='Ulster street directories', year=year, topic='town-population-historic', topicLabel='Population of towns in Ulster (1851 to 1891)',
        theme='population', unit='count', ramp='viridis', domain=[100, 35000], breaks=[500, 1000, 2000, 5000, 10000], legendNote=NOTE) for year in CENSUSES]


if __name__ == '__main__':
    made = entries()
    OUT.write_text(json.dumps({'dataEntries': made}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    print(f'{OUT.name}: {len(made)} entries')
