"""Families by religion in 1766, by civil parish: the table and the statistic, from returns.txt (28 parishes of Louth, Armagh, Tyrone,
Londonderry and Dublin, as four journal articles print the returns). The names of the parishes and their counties are those of the 1821 table.

    python scripts/ingest/census-1766/build_returns_1766.py
"""
import csv
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
OUT = 'data/census/derived/ireland-1766-parish-2026-12-29.csv'
ENTRIES = 'data/database/data-entries/history-1766.json'
PARISHES = 'data/census/derived/ireland-1821-parish-2026-12-26-6.csv'
PARISHES_DRAWN = 2422
SOURCE = {
    'title': "Returns of 1766 to the Irish House of Lords, as printed by L. P. Murray, 'The History of the Parish of Creggan in the 17th and 18th Centuries' and "
             "'A List of Families around Ardee, 1766', Journal of the County Louth Archaeological Society 8 (1934) and 10 (1941); and by Tomás Ó Fiaich, 'The 1766 Religious Census for Some County Louth Parishes', Journal of the County Louth Archaeological Society 14 (1958), and "
             "'The 1766 Religious Census for Some County Tyrone Parishes', Seanchas Ardmhacha 4 (1960)",
    'url': 'https://doi.org/10.2307/27728950',
    'licence': {'name': 'Public domain (returns of 1766); facts only from the articles', 'short': 'Public domain', 'url': 'https://creativecommons.org/publicdomain/mark/1.0/'}}
ARTICLES = {'louth': 'Ó Fiaich 1958', 'creggan': 'Murray 1934', 'ardee': 'Murray 1941', 'tyrone': 'Ó Fiaich 1960'}
COLUMNS = ['area_id', 'Geography', 'County', 'Returned_as_1766', 'Families', 'Protestant', 'Catholic', 'Catholic_pct', 'Pages']


def rows():
    with open(REPO / PARISHES, encoding='utf-8', newline='') as f:
        places = {r['area_id']: r for r in csv.DictReader(f)}
    for line in (HERE / 'returns.txt').read_text(encoding='utf-8').splitlines():
        if not line or line.startswith('#'):
            continue
        area, protestant, catholic, name, article, page, note = [part.strip() for part in line.split('|', 6)]
        families = int(protestant) + int(catholic)
        yield [area, places[area]['Geography'], places[area]['County'], name, families, int(protestant), int(catholic), round(100 * int(catholic) / families, 1), f"{ARTICLES[article]}, {page.replace('-', '–')}"], note


def statistic(table):
    counted = [r[1] for r, note in table if note.startswith('counted')]
    key = 'ireland-1766-catholic-families-parish'
    return {
        'id': key, 'type': 'data-entry', 'name': 'Roman Catholic families 1766 (by civil parish)', 'slug': key, 'category': 'data-population', 'description': '',
        'valueColumn': 'Catholic_pct', 'valueLabel': 'Roman Catholics (%)', 'logarithmic': False, 'tableColumns': COLUMNS[2:7] + ['Pages'],
        'keywords': ['historic', 'data', 'religion', 'roman catholics', 'protestants', 'families', 'civil parish', '1766'], 'source': SOURCE,
        'geography': 'civil-parishes-by-province', 'csv': OUT, 'joinKey': 'area_id', 'csvKeyColumn': 'area_id', 'areaType': 'Civil parish', 'jurisdiction': 'ireland',
        'provider': 'Irish House of Lords', 'columnLabels': {'Returned_as_1766': 'As returned'},
        'parts': [{'geography': 'civil-parishes-connacht'}, {'geography': 'civil-parishes-leinster', 'joinKey': 'id'}, {'geography': 'civil-parishes-munster', 'joinKey': 'id'}, {'geography': 'civil-parishes-ulster'}],
        'year': 1766, 'topic': 'families-by-religion-1766', 'topicLabel': 'Families by religion 1766', 'theme': 'religion', 'unit': 'percent', 'ramp': 'viridis', 'domain': [0, 100], 'breaks': [10, 25, 50, 75, 90],
        'numeratorColumn': 'Catholic', 'denominator': {'column': 'Families', 'label': 'families'}, 'noFigureNote': 'Blank parishes have no confirmed figure.',
        'noteFields': [['calculated', ', '.join(sorted(counted))], ['blank', f'{PARISHES_DRAWN - len(table):,} of {PARISHES_DRAWN:,} parishes']]}


if __name__ == '__main__':
    table = sorted(rows(), key=lambda r: (r[0][2], r[0][1]))
    with open(REPO / OUT, 'w', encoding='utf-8', newline='') as f:
        w = csv.writer(f, lineterminator='\n')
        w.writerow(COLUMNS)
        w.writerows(r for r, _ in table)
    (REPO / ENTRIES).write_text(json.dumps({'dataEntries': [statistic(table)]}, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
    print(f'{len(table)} parishes, {sum(r[4] for r, _ in table):,} families: {sum(r[5] for r, _ in table):,} Protestant, {sum(r[6] for r, _ in table):,} Catholic')
