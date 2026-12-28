"""Population by district electoral division, 1936 to 1991: the statistics drawn from data/census/derived/roi-<year>-ded.csv.
Writes data/database/data-entries/history-deds.json.

The CSVs are read from the printed tables (Volume 1, Table 11; Table 12 in 1981 and 1986, 13 in 1991) of the CSO's scanned reports, which have
no digital edition by DED. Every district's DEDs add to its printed total and every county's to the CSO's table F1001
(persons, males and females); history-ded-statistics.test.mjs holds the totals. fid_<province> is the DED's
row in that province's map file, which is civ_fid in its tiles; a figure the book gives for several DEDs together is
on a row for each. A row with no fid is an area added to a town that no map draws. Area_from is Map where the book
prints no area (Dublin City in 1971, Limerick City in 1956; in 1986 and 1991 Dublin, the wards of Galway and Waterford
Cities, and four towns with ground added to them); Census and map where a division lies partly in such a town; Census 1986
where the 1991 book gives none and the 1986 book does. Page is the printed page. Geography is the name as that census
prints it, without its footnote marks and "(pt.)"; a figure for several divisions together carries our own label.
In 1986 and 1991 a division printed in two parts, one in a town and one outside it, is their sum, and Page gives both pages.
One digit is unreadable: the females of Howth in 1991, printed 4,7?0; 4,750 is its persons less its males.
"""
import json

from history_entries import CC_BY, POPULATION, entry
from history_lib import REPO

OUT = REPO / 'data/database/data-entries/history-deds.json'
PROVINCES = ('connacht', 'leinster', 'munster', 'ulster')
# census: (the map of its date, that map's four files, the earlier censuses its table gives, report file on cso.ie)
CENSUSES = {
    1936: ('eds-roi-1936', (1919, 1936, 1921, 1921), (1926,), 'census1936results/volume1/C_1936_Vol_1_T11.pdf'),
    1946: ('eds-roi-1946', (1919, 1946, 1944, 1921), (1936,), 'census1946results/volume1/C_1946_V1_T11.pdf'),
    1951: ('eds-roi-1950', (1919, 1949, 1950, 1921), (1946,), 'census1951results/volume1/C_1951_V1_T11.pdf'),
    # Munster 1957: the ground taken into Cork and Waterford in 1955, which the census counts, is not on the 1954 map.
    1956: ('eds-roi-1954', (1919, 1954, 1957, 1921), (1951,), 'census1956results/volume1/C_1956_VOL_1_T11.pdf'),
    1961: ('eds-roi-1957', (1957, 1957, 1957, 1921), (1956,), 'census1961results/volume1/C_1961_VOL_1_T11.pdf'),
    1966: ('eds-roi-1966', (1957, 1963, 1966, 1963), (1961,), 'census1966results/volume1/C_1966_VOL_1_T11.pdf'),
    1971: ('eds-1971', (1957, 1971, 1971, 1963), (1966,), 'census1971results/volume1/C_1971_V1_T11.pdf'),
    1981: ('eds-1980', (1957, 1979, 1980, 1963), (1971, 1979), 'census1981results/volume1/C_1981_V1_T12.pdf'),
    1986: ('eds-1986', (1986, 1986, 1983, 1963), (1981,), 'census1986results/volume1/C_1986_V1_T12.pdf'),
    1991: ('eds-1986', (1986, 1986, 1983, 1963), (1986,), 'census1991results/volume1/C1991_V1_T13.pdf'),
}
# A table corrected since it was published has a new name: Custom House A and B of Waterford City had each other's figures (1981);
# the map of 1957 has Rathcooney in two parts, and the one figure is on a row for each (1956, 1961); 151 divisions had a later census's
# acres, and Table 11 misprints the 1926 people of two Dublin wards, which Table 6 has right (1936); 164 divisions had
# another census's acres, and the book gives Killmallock and Killoughrum each other's (1946);
# the book misprints the acres of Mount Falcon (1956). Note keeps a figure printed otherwise.
CORRECTED = {1936: '-2026-12-28', 1946: '-2026-12-28', 1956: '-2026-12-28-2', 1961: '-2026-12-28', 1981: '-2026-12-26'}
# The number of the table in Volume 1, where it is not 11.
TABLES = {1981: 12, 1986: 12, 1991: 13}
# A census drawn on an earlier one's map has its areas (a map has one kind of area).
AREA_TYPES = {1991: 'DED 1986'}
# The years whose census gives some divisions no area (their Area_from column says which are measured from the map).
AREA_FROM_MAP = (1956, 1971, 1986, 1991)
# The notes under these maps (legendNote) are written from the owner's approved patterns, with facts read from the tables
# written here: data/owner-wording.json, scripts/build/owner-notes.mjs (run it after this script).
REPORTS = 'https://www.cso.ie/en/media/csoie/census/'


def source(year, report):
    return {'title': f'CSO, Census of Population {year}, Volume 1, Table {TABLES.get(year, 11)}: population and area of each District Electoral Division', 'url': REPORTS + report, 'licence': CC_BY}


def where(year, geography, files):
    return {'geography': geography, 'csv': f'data/census/derived/roi-{year}-ded{CORRECTED.get(year, "")}.csv', 'joinKey': 'civ_fid', 'areaType': AREA_TYPES.get(year, f'DED {year}'), 'jurisdiction': 'roi', 'provider': 'CSO',
            'table': f'{year} Volume 1 Table {TABLES.get(year, 11)}',
            'parts': [{'geography': f'eds-{province}-{file}', 'csvKeyColumn': f'fid_{province}'} for province, file in zip(PROVINCES, files)]}


def entries():
    out = []
    for year, (geography, files, earlier, report) in CENSUSES.items():
        drawn, printed = where(year, geography, files), source(year, report)
        out.append(entry(
            f'roi-{year}-population-density-ded', f'Population density {year} (by District Electoral Division)', value='People_per_km2', label='People per km²',
            columns=['District', 'County', f'Population_{year}', f'Males_{year}', f'Females_{year}', 'Page', *(['Area_from'] if year in AREA_FROM_MAP else []), 'People_per_km2'], keywords=['population', 'population density', 'ded', str(year)],
            source=printed, **drawn, year=year, topic='population-density-historic', topicLabel='Population density per km² (early censuses)', theme='population',
            unit='density', ramp='viridis', domain=[0.5, 50000], breaks=[15, 25, 35, 50, 100, 1000, 10000]))
        pairs = [(before, year) for before in earlier] + ([(1971, 1979)] if year == 1981 else [])
        out += [change(before, after, year, drawn, printed) for before, after in pairs]
    return out


def change(before, after, year, drawn, printed):
    value = f'Change_{before}_{after}_pct'
    return entry(
        f'roi-{before}-{after}-population-change-ded', f'Population change {before} to {after} (by District Electoral Division)', value=value, label=f'Change {before} to {after} (%)',
        columns=['District', 'County', f'Population_{before}', f'Population_{after}', 'Page', value], keywords=['population change', 'ded', str(before), str(after)],
        source=printed, **drawn, period=f'{before}–{after}', **POPULATION)


if __name__ == '__main__':
    made = entries()
    OUT.write_text(json.dumps({'dataEntries': made}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    print(f'{OUT.name}: {len(made)} entries')
