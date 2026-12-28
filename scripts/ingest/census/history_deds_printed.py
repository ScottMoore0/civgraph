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

roi-1936-ded-religion.csv is Volume 3, Part 1, Table 12 of 1936, the last census to print religion by DED. Its persons are
those of Volume 1 for every DED. Seven of its figures do not show on the page. Six are blank, none of them on a map. The Presbyterians
of Old Leighlin are worked out: its nine people of other religions are all Church of Ireland, so there are none.

roi-<year>-ded-sexes.csv is written here from roi-<year>-ded.csv: the printed males and females of each division, and
the women as a share of its people. The tables give 1979 no sexes. Shared_with names the other divisions that have the same one
printed figure (census-roi-shared-divisions.txt), which is counted once.
"""
import csv
import io
import json
from pathlib import Path

from history_entries import CC_BY, FEMALE_SHARE, POPULATION, RELIGIONS, entry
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
# Bray's four divisions, printed together, had the area of Bray No 1 alone (1966, 1971).
# The acres of some divisions were another census's: each is now as its own Table 11 prints it (1936, 1946, 1951, 1961, 1966, 1971).
# The map of 1957 has Rathcooney in two parts, and the one figure is on a row for each (1956, 1961).
# Where the book misprints a figure ours is the right one, and Note keeps the printed one: the 1926 people of two Dublin wards,
# which Table 6 has right (1936); Killmallock and Killoughrum, given each other's acres (1946); Mount Falcon (1956); Owenbrin (1971).
CORRECTED = {1936: '-2026-12-28', 1946: '-2026-12-28', 1951: '-2026-12-28', 1956: '-2026-12-28-2', 1961: '-2026-12-28-2', 1966: '-2026-12-28-2', 1971: '-2026-12-28-2', 1981: '-2026-12-26'}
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


def shared_with(year, rows):
    """For each row of a census's table, the other divisions of the map that share its figure; or None when no two do."""
    names, together = {}, {}
    for line in Path(__file__).with_name('census-roi-shared-divisions.txt').read_text(encoding='utf8').splitlines():
        if not line.startswith('//') and str(year) in line.split('|')[0].split(' '):
            province, group = line.split('|')[1].split(' ', 1)
            names |= {(f'fid_{province}', *part.split('=')[:1]): part.split('=')[1] for part in group.split(', ')}
    for at, row in enumerate(rows):
        together.setdefault((row['Geography'], row['District']), []).append(at)
    out = [''] * len(rows)
    for members in together.values():
        if len(members) > 1:
            own = {at: next(names.pop((column, value)) for column, value in rows[at].items() if column.startswith('fid_') and value) for at in members}
            for at in members:
                out[at] = ', '.join(name for other, name in own.items() if other != at)
    assert not names, (year, names)
    return out if any(out) else None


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


def religions_1936():
    geography, files, _, _ = CENSUSES[1936]
    table = '1936 Volume 3 Part 1 Table 12'
    drawn = {**where(1936, geography, files), 'csv': 'data/census/derived/roi-1936-ded-religion.csv', 'table': table}
    printed = {'title': 'CSO, Census of Population 1936, Volume 3, Part 1, Table 12: religions in each District Electoral Division',
               'url': REPORTS + 'census1936results/volume3/C_1936_VOL_3_Pt1_T12.pdf', 'licence': CC_BY}
    return [entry(
        f'roi-1936-{topic}-ded', f'{plain} 1936 (by District Electoral Division)', value=f'{column}_pct', label=f'{plain} (%)',
        columns=['District', 'County', column, 'Population_1936', 'Page', f'{column}_pct'], keywords=['religion', plain.lower(), 'ded', '1936'],
        source=printed, **drawn, year=1936, topic=topic, topicLabel=label, theme='religion', unit='percent', ramp='viridis', domain=[0, 100], breaks=breaks,
        numeratorColumn=column, denominator={'column': 'Population_1936', 'label': 'people'},
        **({'legendNote': 'The census calls them Protestant Episcopalians.'} if column == 'ChurchOfIreland' else {}),
        **({'noteFields': [['calculated', 'Old Leighlin']]} if column == 'Presbyterian' else {}))
        for topic, label, column, breaks in RELIGIONS for plain in [label.split(' (')[0]]]


def sexes():
    """The share of women in every census that prints the sexes, one series with 1926 (history_returns_1926.py). Also writes its tables."""
    out = []
    for year, (geography, files, _, report) in CENSUSES.items():
        drawn = where(year, geography, files)
        people, males, females, share = f'Population_{year}', f'Males_{year}', f'Females_{year}', f'Females_pct_{year}'
        with open(REPO / drawn['csv'], encoding='utf8', newline='') as held:
            rows = list(csv.DictReader(held))
        kept = [*(f'fid_{province}' for province in PROVINCES), 'Geography', 'District', 'County', people, males, females]
        text = io.StringIO()
        table = csv.writer(text, lineterminator='\n')
        shared = shared_with(year, rows)
        table.writerow([*kept, *(['Shared_with'] if shared else []), share, 'Page'])
        for at, row in enumerate(rows):
            count = int(row[people])
            assert int(row[males]) + int(row[females]) == count, row
            table.writerow([*(row[column] for column in kept), *([shared[at]] if shared else []), round(100 * int(row[females]) / count, 1) if count else '', row['Page']])
        drawn['csv'] = f'data/census/derived/roi-{year}-ded-sexes.csv'
        (REPO / drawn['csv']).write_text(text.getvalue(), encoding='utf8', newline='\n')
        out.append(entry(
            f'roi-{year}-female-share-ded', f'Female population share {year} (by District Electoral Division)', value=share, label='Female (%)',
            columns=[*(['Shared_with'] if shared else []), 'District', 'County', males, females, people, 'Page', share], keywords=['female population share', 'women', 'sex', 'ded', str(year)],
            source=source(year, report), **drawn, year=year, topic='female-share-historic', topicLabel=FEMALE_SHARE, theme='population', unit='percent',
            ramp='viridis', domain=[20, 65], breaks=[44, 46, 47.5, 49, 50, 52], numeratorColumn=females, denominator={'column': people, 'label': 'people'}))
    return out


def change(before, after, year, drawn, printed):
    value = f'Change_{before}_{after}_pct'
    return entry(
        f'roi-{before}-{after}-population-change-ded', f'Population change {before} to {after} (by District Electoral Division)', value=value, label=f'Change {before} to {after} (%)',
        columns=['District', 'County', f'Population_{before}', f'Population_{after}', 'Page', value], keywords=['population change', 'ded', str(before), str(after)],
        source=printed, **drawn, period=f'{before}–{after}', **POPULATION)


if __name__ == '__main__':
    # The women of 1951, 1961 and 1971 are on the maps of the whole island (build_census_island_deds.py).
    made = entries() + religions_1936() + [e for e in sexes() if e['year'] not in (1951, 1961, 1971)]
    OUT.write_text(json.dumps({'dataEntries': made}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    print(f'{OUT.name}: {len(made)} entries')
