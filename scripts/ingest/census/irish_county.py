"""Irish speakers by county, 1851 to 2022, from Phelim Birch's workbook irish.xlsx (CC BY 4.0, Phelim Birch):

    python scripts/ingest/census/irish_county.py <irish.xlsx>

writes data/census/derived/irish-speakers-*.csv and data/database/data-entries/irish-county.json.

The workbook is Phelim's version of 14 Dec 2026 (irish-2026-12-14.xlsx, sha256 fa140234...edd5a0f6, 83,094
bytes). It replaces his version of 13 Dec 2026 (sha256 a2a7d568...6e43c8c3, 83,066 bytes) by one fix: the 1926
(aged 3+) Leinster formulas add County Kilkenny again, so his Leinster and Republic totals for 1926 are the sum
of the counties. The 13 Dec version replaced his version of 22 Jul 2026 (sha256 c75aaf29...0b2f5b63, 151,746
bytes): the 1926 aged-3+ figures for Galway city and Kilkenny city are removed (they were total populations,
under-3s included), and on the NI sheet the "Armagh (city)" label and the Armagh total population rows of
1991-2021 are corrected. None of these is drawn: 1926 shows Galway and Kilkenny whole, and the totals are
speakers and non-speakers.

It has two sheets, each with blocks of speakers, non-speakers, total population and percentages:
- "Irish (Republic of Ireland)": the 26 counties, 1851 to 2022, with the four county boroughs and Galway
  and Kilkenny cities split from the rest of their counties, and the Tipperary ridings;
- "Irish (Northern Ireland)": the six counties, 1851 to 1911 and 1991 to 2021, with Belfast and the
  other cities split out in some years.

Each census is drawn on the county map of its time, its areas given the workbook's row that matches:
- 1851 to 1911: the 32 counties (counties-ireland), each whole with its county borough. In 1851, 1861
  and 1901 the workbook has no Antrim or Down total, only each without Belfast and Belfast whole, so the
  two counties carry the three together. (The map of the administrative counties and county boroughs
  of 1899 is not on the site: it is listed as to be added, owner 21 Nov 2026.)
- The Republic, 1926 to 2022: the local authority map in force on census day (EDITIONS). A city
  (corporation or city council) has the city's row, its county council the rest of the county; Galway
  before 1986 and Kilkenny always are whole, as no city council is drawn for them. From 1994 Fingal,
  South Dublin and Dun Laoghaire-Rathdown each carry County Dublin outside the city.
- Northern Ireland, 1991 to 2021: the six counties (counties-ni-1915).

A percentage is speakers over speakers and non-speakers, as the workbook works it. 1926 is the
workbook's "1926 (age 3+)" column.
"""
import json
import sys
from pathlib import Path

import openpyxl

from history_lib import REPO, share, whole, write_csv

OUT = REPO / 'data/database/data-entries/irish-county.json'
CC_BY = {'name': 'Creative Commons Attribution 4.0 International', 'short': 'CC BY 4.0', 'url': 'https://creativecommons.org/licenses/by/4.0/'}
ROI_SHEET, NI_SHEET = 'Irish (Republic of Ireland)', 'Irish (Northern Ireland)'

# The census years and the map each is drawn on.
ALL_ISLAND = (1851, 1861, 1871, 1881, 1891, 1901, 1911)
# The years the workbook has no Antrim or Down total for.
TOGETHER_YEARS = (1851, 1861, 1901)
EDITIONS = {1926: 1921, 1936: 1931, 1946: 1944, 1961: 1957, 1971: 1966, 1981: 1980, 1986: 1986, 1991: 1986,
            1996: 1994, 2002: 2002, 2006: 2002, 2011: 2008, 2016: 2014, 2022: 2024}
NI_YEARS = (1991, 2001, 2011, 2021)
# The area type of each map; a map that already carries statistics keeps the one it has.
AREA_TYPE = {1921: 'County or county borough', 1931: 'County or county borough', 1944: 'County or county borough',
             1957: 'County or county borough', 1966: 'County or county borough', 1980: 'County or county borough',
             1986: 'County or county borough', 1994: 'County or county borough', 2002: 'County or city 2002',
             2008: 'County or city 2008', 2014: 'County or city 2014', 2024: 'County or city 2019'}

COUNTIES = ['Carlow', 'Cavan', 'Clare', 'Cork', 'Donegal', 'Dublin', 'Galway', 'Kerry', 'Kildare', 'Kilkenny', 'Laois',
            'Leitrim', 'Limerick', 'Longford', 'Louth', 'Mayo', 'Meath', 'Monaghan', 'Offaly', 'Roscommon', 'Sligo',
            'Tipperary', 'Waterford', 'Westmeath', 'Wexford', 'Wicklow']
# The workbook's rows that are not simply the county's name.
LABEL = {'Laois': "Laois (formerly Queen's County)", 'Offaly': "Offaly (formerly King's County)"}
BOROUGHS = ('Cork', 'Dublin', 'Limerick', 'Waterford')


def english(label):
    """The English half of a row's name: 'Ceatharlach/Carlow' -> 'Carlow'."""
    return str(label).rsplit('/', 1)[-1].strip()


def read(path):
    """{sheet: {'speakers' | 'others': {row: {column: count}}}}, by the English row name and the column heading."""
    book = openpyxl.load_workbook(path, data_only=True, read_only=True)
    out = {}
    for sheet in (ROI_SHEET, NI_SHEET):
        rows = list(book[sheet].iter_rows(values_only=True))
        heads = [str(int(h)) if isinstance(h, float) else str(h or '') for h in rows[0]]
        blocks, block = {}, None
        for row in rows[1:]:
            name = str(row[0] or '').strip()
            if not name:
                continue
            if name.startswith('Number of Irish Speakers'):
                block = blocks.setdefault('speakers', {})
            elif name.startswith('Number of Non-Irish Speakers'):
                block = blocks.setdefault('others', {})
            elif name.startswith('Total Population'):
                block = None
            elif block is not None:
                block[english(name)] = {h: whole(v) if isinstance(v, (int, float)) else None for h, v in zip(heads[1:], row[1:]) if h}
        out[sheet] = blocks
    return out


class Figures:
    def __init__(self, book):
        self.book = book

    def get(self, sheet, rows, column):
        """(speakers, speakers and non-speakers) for the rows added together, or (None, None)."""
        s = o = 0
        for row in rows:
            a = self.book[sheet]['speakers'][row][column]
            b = self.book[sheet]['others'][row][column]
            if a is None or b is None:
                return None, None
            s, o = s + a, o + b
        return s, s + o


def column(year):
    return '1926 (age 3+)' if year == 1926 else str(year)


def roi_rows(county, part=''):
    name = LABEL.get(county, county)
    return [f'{name} ({part})' if part else name]


# The data store never overwrites a file, so changed rows take a new date (26 Dec 2026: Leix on the maps up to 1957).
ROI_TABLE = 'irish-speakers-roi-1926-2022-2026-12-26.csv'

# ---- the maps ----------------------------------------------------------------------------------------------

def county_code(county):
    return county.upper()


def all_island_rows(code, year):
    """The workbook rows for a county of counties-ireland in an early census."""
    ni = {'ARMAGH': 'Armagh', 'FERMANAGH': 'Fermanagh', 'DERRY': 'Derry', 'TYRONE': 'Tyrone', 'ANTRIM': 'Antrim', 'DOWN': 'Down'}
    if code in ni:
        if code in ('ANTRIM', 'DOWN') and year in TOGETHER_YEARS:
            return NI_SHEET, ['Antrim (minus Belfast)', 'Down (minus Belfast)', 'Belfast (total)'], 'Antrim, Down and Belfast together'
        return NI_SHEET, [ni[code]], ni[code]
    county = next(c for c in COUNTIES if county_code(c) == code)
    return ROI_SHEET, roi_rows(county), county


def edition_names(edition):
    """The local authorities of an edition of the Republic's map, by their ENGLISH names in the tiles."""
    names = []
    for county in COUNTIES:
        up = county.upper()
        if county == 'Dublin' and edition >= 1994:
            names += ['FINGAL COUNTY COUNCIL', 'SOUTH DUBLIN COUNTY COUNCIL', 'DUN LAOGHAIRE-RATHDOWN COUNTY COUNCIL']
        elif county in ('Limerick', 'Waterford') and edition >= 2014:
            names.append(f'{up} CITY AND COUNTY COUNCIL')
        elif county == 'Tipperary':
            names += (['TIPPERARY COUNTY COUNCIL'] if edition >= 2014 else
                      ['NORTH TIPPERARY COUNTY COUNCIL', 'SOUTH TIPPERARY COUNTY COUNCIL'] if edition >= 2002 else
                      ['TIPPERARY (NORTH RIDING) COUNTY COUNCIL', 'TIPPERARY (SOUTH RIDING) COUNTY COUNCIL'])
        else:
            if county == 'Laois':
                up = 'LEIX' if edition <= 1957 else 'LAOIGHIS' if edition < 2002 else 'LAOIS'
            if county == 'Donegal' and edition < 1931:
                up = 'TIRCONAILL'
            names.append(f'{up} COUNTY COUNCIL')
        if county in BOROUGHS + ('Galway',) and not (county == 'Galway' and edition < 1986) \
                and not (county in ('Limerick', 'Waterford') and edition >= 2014):
            names.append(f'{county.upper()} {"CORPORATION" if edition < 2002 else "CITY COUNCIL"}')
    return names


def authority_rows(name, edition):
    """The workbook rows for a local authority of the Republic."""
    if name.startswith(('FINGAL', 'SOUTH DUBLIN', 'DUN LAOGHAIRE')):
        return roi_rows('Dublin', 'rest of county')
    if 'TIPPERARY' in name and ('NORTH' in name or 'SOUTH' in name):
        return ['North Tipperary' if 'NORTH' in name else 'South Tipperary']
    first = name.split(' ')[0]
    county = {'LEIX': 'Laois', 'LAOIGHIS': 'Laois', 'TIRCONAILL': 'Donegal'}.get(first, first.title())
    if name.endswith(('CORPORATION', ' CITY COUNCIL')):
        return roi_rows(county, 'city')
    has_city = any(n.startswith(first + ' ') and n.endswith(('CORPORATION', ' CITY COUNCIL')) for n in edition_names(edition))
    return roi_rows(county, 'rest of county' if has_city else '')


NI_COUNTIES = {'ANTRIM': 'Antrim', 'ARMAGH': 'Armagh', 'DOWN': 'Down', 'FERMANAGH': 'Fermanagh', 'LONDONDERRY': 'Derry', 'TYRONE': 'Tyrone'}


# ---- the tables ---------------------------------------------------------------------------------------------

def table(figures, key, names, years, rows_of):
    """A CSV's rows: one an area of the map, with each year's area name, speakers, total and percentage."""
    out = []
    for name in names:
        row = {key: name}
        for year in years:
            sheet, rows, area = rows_of(name, year)
            s, t = figures.get(sheet, rows, column(year)) if rows else (None, None)
            row.update({f'Area_{year}': area if rows else '', f'Speakers_{year}': s, f'Total_{year}': t, f'Speakers_{year}_pct': share(s, t)})
        out.append(row)
    return out


# Where the workbook's own total is not the sum of its areas (speakers, everyone). 1871 and 1881: its Northern
# Ireland total is 5,000 above and 80 below the six counties, which add up to the census's 1,359,190 and
# 1,304,816. 1991: the six counties have 549 fewer speakers than its Northern Ireland total, not settled here.
KNOWN_GAPS = {('island', 1871): (0, 5000), ('island', 1881): (0, -80), ('ni', 1991): (549, 549)}


def check_totals(scope, figures, rows, years, whole_rows):
    """Each area's figure counted once adds up to the workbook's total for the country or island."""
    for year in years:
        seen = {}
        for row in rows:
            if row[f'Area_{year}']:
                seen[row[f'Area_{year}']] = (row[f'Speakers_{year}'], row[f'Total_{year}'])
        got = tuple(sum(v[i] or 0 for v in seen.values()) for i in (0, 1))
        want = tuple(map(sum, zip(*[figures.get(sheet, [r], column(year)) for sheet, r in whole_rows])))
        gap = tuple(w - g for g, w in zip(got, want))
        assert gap == KNOWN_GAPS.get((scope, year), (0, 0)), (year, got, want)


def main(path):
    figures = Figures(read(path))
    early = table(figures, 'COUNTY', sorted(county_code(c) for c in COUNTIES + ['Antrim', 'Armagh', 'Down', 'Fermanagh', 'Derry', 'Tyrone']),
                  ALL_ISLAND, lambda code, year: all_island_rows(code, year))
    check_totals('island', figures, early, ALL_ISLAND, [(ROI_SHEET, 'Republic of Ireland'), (NI_SHEET, 'Northern Ireland')])
    write_csv('irish-speakers-county-1851-1911.csv', early)

    authorities = sorted({n for e in set(EDITIONS.values()) for n in edition_names(e)})

    def roi(name, year):
        edition = EDITIONS[year]
        if name not in edition_names(edition):
            return ROI_SHEET, [], ''
        rows = authority_rows(name, edition)
        return ROI_SHEET, rows, rows[0]
    roi_table = table(figures, 'Authority', authorities, list(EDITIONS), roi)
    check_totals('roi', figures, roi_table, list(EDITIONS), [(ROI_SHEET, 'Republic of Ireland')])
    write_csv(ROI_TABLE, roi_table)

    ni = table(figures, 'CountyName', list(NI_COUNTIES), NI_YEARS, lambda code, year: (NI_SHEET, [NI_COUNTIES[code]], NI_COUNTIES[code]))
    check_totals('ni', figures, ni, NI_YEARS, [(NI_SHEET, 'Northern Ireland')])
    write_csv('irish-speakers-ni-1991-2021.csv', ni)

    OUT.write_text(json.dumps({'dataEntries': entries()}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    print(f'{OUT.relative_to(REPO)}: {len(entries())} statistics')


# ---- the statistics -----------------------------------------------------------------------------------------

SOURCE = {'title': 'Phelim Birch, Irish speakers by county (irish.xlsx), from the census reports', 'url': '', 'licence': CC_BY}
TOGETHER = 'Antrim, Down and Belfast are counted as one area, because Belfast grew across both counties: both counties show the figure for all three.'
AS_THEN = 'Each census counts a county within its boundaries at the time.'
ANSWERED = 'Of those who answered: “not stated” is left out.'
DUBLIN = 'Fingal, South Dublin and Dún Laoghaire–Rathdown each show the figure for County Dublin outside the city.'


def entries():
    out = []

    def add(place, year, geography, csv, key, area_type, jurisdiction, by, people, notes):
        out.append({
            'id': f'{place}-{year}-irish-speakers-by-county', 'type': 'data-entry', 'name': f'Irish speakers {year} ({by})',
            'slug': f'{place}-{year}-irish-speakers-by-county', 'category': 'data-population', 'description': '',
            'valueColumn': f'Speakers_{year}_pct', 'valueLabel': f'Irish speakers {year} (%)', 'logarithmic': False,
            'tableColumns': [f'Area_{year}', f'Speakers_{year}', f'Total_{year}', f'Speakers_{year}_pct'],
            'keywords': ['census', 'historic', 'data', 'irish language', 'irish speakers', 'county', str(year)],
            'source': SOURCE, 'geography': geography, 'csv': f'data/census/derived/{csv}', 'joinKey': key,
            'areaType': area_type, 'jurisdiction': jurisdiction, 'theme': 'language', 'provider': 'Phelim Birch', 'year': year,
            'topic': 'irish-speakers-by-county', 'topicLabel': 'Irish speakers by county', 'table': 'irish.xlsx', 'unit': 'percent',
            'ramp': 'viridis', 'domain': [0, 100], 'breaks': [2, 5, 10, 25, 50, 75],
            'numeratorColumn': f'Speakers_{year}', 'denominator': {'column': f'Total_{year}', 'label': people},
            **({'legendNote': ' '.join(notes)} if notes else {})})

    for year in ALL_ISLAND:
        add('ireland', year, 'counties-ireland', 'irish-speakers-county-1851-1911.csv', 'COUNTY', 'County', 'ireland', 'by county', 'people',
            [TOGETHER, AS_THEN] if year in TOGETHER_YEARS else [AS_THEN])
    for year, edition in EDITIONS.items():
        key = 'ENG_NAME_VALUE' if edition == 2024 else 'ENGLISH'
        by = 'by county or county borough' if edition < 2002 else 'by county or city'
        notes = ([ANSWERED] if year >= 1996 else []) + ([DUBLIN] if edition >= 1994 else [])
        add('roi', year, f'local-authorities-{edition}', ROI_TABLE, key, AREA_TYPE[edition], 'roi', by,
            'people aged 3 and over', notes)
        out[-1]['csvKeyColumn'] = 'Authority'
    for year in NI_YEARS:
        add('ni', year, 'counties-ni-1915', 'irish-speakers-ni-1991-2021.csv', 'CountyName', 'County', 'ni', 'by county',
            'people aged 3 and over', [])
    return out


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]))
