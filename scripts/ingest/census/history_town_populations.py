"""Population of 87 towns in Ulster at the censuses of 1851 to 1891, from the printed county books: the statistics drawn from
data/census/derived/ulster-town-population-1851-1891-2026-12-26.csv. Writes data/database/data-entries/history-towns.json.

The nine county books of 1891 print every town in the townland table with its people at the five censuses, so one book gives them all on one
footing. Each figure was read twice from the page images (w69-fill-gaps, 26 Dec 2026). Printed_<year> is the lines of a town as printed, joined
by " + " where it lies in more than one parish, barony or county; Population_<year> is their sum. One figure is from another book: Warrenpoint in
1851 is 1,769 (775 males, 994 females) in the county book of 1851, misprinted 2,769 in that of 1891. Desertmartin is not returned as a town in
1881 and 1891, so it is blank. The volumes of 1851, 1861 and 1871 were the check on the earlier figures.
What a town was changed: to 1861 the enumerators drew its edge, and from 1871, 1881 or 1891 a town with commissioners is its legal township.

These figures replace those of the street directories (w64-directories), which repeat the census loosely: some leave out the workhouse, some give
one part of a town, and some print one census's figure for the next. Settlement is the town's 2015 settlement: NISRA's code north of the border,
the Tailte Eireann GUID south of it. Lurgan and Portadown have none: the 2015 map draws them with Craigavon as one.
"""
import json

from history_entries import entry
from history_lib import REPO
from history_townland_entries import source

OUT = REPO / 'data/database/data-entries/history-towns.json'
CENSUSES = (1851, 1861, 1871, 1881, 1891)
# No sentence under these maps: the owner removed it (24 Dec 2026, the structured-labels table, number 42). The year of the
# outlines is the one field: both settlement maps are of 2015, when most of these towns covered far more ground than at the census.


def entries():
    return [entry(
        f'ulster-{year}-population-town', f'Population {year} (towns in Ulster)', value=f'Population_{year}', label=f'Population {year}',
        columns=['Town', 'County', f'Population_{year}', f'Printed_{year}'], keywords=['population', 'town', 'ulster', str(year)],
        source=source('population of each town', [1851, 1891] if year == 1851 else [1891]),
        geography='settlements-2015', csv='data/census/derived/ulster-town-population-1851-1891-2026-12-26.csv', joinKey='Code', csvKeyColumn='Settlement',
        parts=[{'geography': 'settlements-2015'}, {'geography': 'roi-settlements-ungeneralised', 'joinKey': 'GUID'}], areaNameColumn='Town', areaType='Settlement', jurisdiction='ireland',
        provider='Census of Ireland', table='1851 townland table; 1891 townland table' if year == 1851 else '1891 townland table', year=year, topic='town-population-historic', topicLabel='Population of towns in Ulster (1851 to 1891)',
        theme='population', unit='count', ramp='viridis', domain=[100, 35000], breaks=[500, 1000, 2000, 5000, 10000],
        noteFields=[['boundaries', '2015']]) for year in CENSUSES]


if __name__ == '__main__':
    made = entries()
    OUT.write_text(json.dumps({'dataEntries': made}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    print(f'{OUT.name}: {len(made)} entries')
