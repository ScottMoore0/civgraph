"""Readers for the NISRA census files behind build_ni_stats.py. Each returns a pandas frame indexed
by area code: a 'Name' column, then one column a published count, under the header NISRA gives it.

Held files (official, Open Government Licence v3.0):
  SOURCES/ks2001, SOURCES/ks2011  the Key Statistics workbooks as NISRA now publishes them (one sheet a geography)
  SOURCES/lookups                 the commissioned tables for the 2014 boundaries (EXT20170927A and B, CT0167NI, CT0168NI)
  SOURCES/ftb                     Census 2021 Flexible Table Builder, one variable a file
  MAIN_STATISTICS                 Census 2021 Main Statistics, the "all tables" zips of phases 1 to 3
  FETCHED                         the NISRA files fetched on 9-10 Dec 2026, under their nisra.gov.uk paths
                                  (R2 data/census/ni-2026-12-09/): the commissioned tables of LATER_TABLES
"""
import csv
import functools
import glob
import gzip
import hashlib
import io
import os
import re
import zipfile
from xml.etree import ElementTree

import openpyxl
import pandas as pd

SOURCES = os.environ.get('NI_STATS_SOURCES', '')
MAIN_STATISTICS = os.environ.get('NI_STATS_2021', '')
FETCHED = os.environ.get('NI_STATS_2026', '')
CACHE = os.environ.get('NI_STATS_CACHE', 'tmp/ni-stats-cache')

# The sheet that holds an area type, by census.
SHEETS = {
    2001: {'lgd1993': 'LGD', 'ward1993': 'Ward', 'soa': 'SOA', 'oa': 'OA', 'lgd': 'LGD2014', 'dea': 'DEA2014', 'ni': 'NI'},
    2011: {'lgd1993': 'LGD', 'ward1993': 'Ward', 'soa': 'SOA', 'sa': 'SA', 'lgd': 'LGD2014', 'dea': 'DEA2014', 'settlement': 'Settlement 2015', 'ni': 'NI'},
    2021: {'lgd': 'LGD', 'dea': 'DEA', 'ward': 'Ward', 'settlement': 'Settlement', 'sdz': 'SDZ', 'dz': 'DZ', 'ni': 'NI'},
}
FTB_GEOGRAPHY = {'lgd': 'LGD14', 'dea': 'DEA14', 'sdz': 'SDZ21', 'dz': 'DZ21'}
CODE = re.compile(r'^(N\d{8}|95[A-Z]{2}(\d{2}([CSW]\d|\d{4})?)?)$')

# The row for everywhere outside the settlements with figures, in the 2021 settlement sheets.
OUTSIDE_SETTLEMENTS = 'N11999999'


def words(value):
    return re.sub(r'\s+', ' ', re.sub(r'\[notes? [^]]*\]', '', str(value))).strip()


def cached(func):
    """Keep a parsed table on disk: the small-area sheets take minutes to read."""
    @functools.wraps(func)
    def wrapper(*args):
        os.makedirs(CACHE, exist_ok=True)
        path = os.path.join(CACHE, hashlib.sha1(repr((func.__name__, args)).encode()).hexdigest()[:16] + '.pkl')
        if os.path.exists(path):
            return pd.read_pickle(path)
        frame = func(*args)
        pd.to_pickle(frame, path)
        return frame
    return wrapper


def sheet_frame(rows, ni=False, percentages=False):
    """The counts of one worksheet: the first table, without its percentage columns; or those columns, by the heading of their count."""
    head = next(i for i, row in enumerate(rows) if sum(c is not None for c in row) >= 2 and not CODE.match(str(row[0]))
                and any(isinstance(v, (int, float)) for v in rows[i + 1]))
    header = [words(c) if c is not None else '' for c in rows[head]]
    coded = re.search(r'code', header[1], re.I) is not None
    first = 2 if coded else 1
    keep = [i for i in range(first, len(header)) if header[i] and '(%)' not in header[i] and not header[i].startswith(('%', 'Percentage', 'Access census'))]
    if percentages:
        keep = [i for i in range(first, len(header)) if '(%)' in header[i]]
        header = [h.replace('(%)', '').strip() for h in header]
    out = {}
    for row in rows[head + 1:]:
        if ni and row[0] == 'Northern Ireland':
            out['NI'] = ['Northern Ireland'] + [row[i] for i in keep]
            break
        code = str(row[1 if coded else 0]).strip() if row[0] is not None else ''
        if not CODE.match(code):
            if out:
                break  # the end of the table of counts: percentages or notes follow
            continue
        assert code not in out, code
        out[code] = [words(row[0])] + [row[i] for i in keep]
    frame = pd.DataFrame.from_dict(out, orient='index', columns=['Name'] + [header[i] for i in keep])
    frame = frame.drop(index=OUTSIDE_SETTLEMENTS, errors='ignore')
    for column in frame.columns[1:]:
        frame[column] = pd.to_numeric(frame[column], errors='coerce')
    assert frame.columns.is_unique, [c for c in frame.columns if list(frame.columns).count(c) > 1]
    return frame


def workbook_sheet(content, sheet):
    book = openpyxl.load_workbook(content, read_only=True)
    return list(book[sheet].iter_rows(values_only=True)) if sheet in book.sheetnames else None


@cached
def key_statistics(year, table, area):
    """A Key Statistics table (2001 or 2011) for an area type, or None if NISRA has no sheet for it."""
    rows = workbook_sheet(f'{SOURCES}/ks{year}/census-{year}-{table}.xlsx', SHEETS[year][area])
    if rows is None and table == 'uv056' and area == 'lgd1993':
        rows = workbook_sheet(f'{SOURCES}/ks{year}/census-{year}-{table}.xlsx', 'DC')
    return None if rows is None else sheet_frame(rows, area == 'ni')


@cached
def key_percentages(year, table, area):
    """The percentages a Key Statistics table prints beside its counts, under the headings of the counts."""
    return sheet_frame(workbook_sheet(f'{SOURCES}/ks{year}/census-{year}-{table}.xlsx', SHEETS[year][area]), percentages=True)


@functools.lru_cache(maxsize=None)
def main_statistics_member(table):
    for path in sorted(glob.glob(f'{MAIN_STATISTICS}/*main-statistics*phase-*all-tables*.zip')):
        with zipfile.ZipFile(path) as archive:
            for name in archive.namelist():
                if name.endswith(f'census-2021-ms-{table}.xlsx'):
                    return path, name
    raise FileNotFoundError(table)


@cached
def main_statistics(table, area):
    """A Census 2021 Main Statistics table for an area type, or None."""
    path, name = main_statistics_member(table)
    with zipfile.ZipFile(path) as archive:
        rows = workbook_sheet(io.BytesIO(archive.read(name)), SHEETS[2021][area])
    return None if rows is None else sheet_frame(rows, area == 'ni')


@cached
def flexible_table(dataset, variable, area):
    """A Flexible Table Builder count: one column a category code. "No code required" (-8) is left out."""
    with gzip.open(f'{SOURCES}/ftb/{dataset}__{FTB_GEOGRAPHY[area]}~{variable}.csv.gz', 'rt', encoding='utf-8-sig') as stream:
        rows = [row for row in list(csv.reader(stream))[1:] if row[2] != '-8']
    frame = pd.DataFrame([(row[0], row[2], int(row[4])) for row in rows], columns=['code', 'category', 'count'])
    out = frame.pivot(index='code', columns='category', values='count').fillna(0).astype(int)
    out.columns.name = None
    return out


def ods_rows(path):
    table = '{urn:oasis:names:tc:opendocument:xmlns:table:1.0}'
    office = '{urn:oasis:names:tc:opendocument:xmlns:office:1.0}'
    with zipfile.ZipFile(path) as archive:
        root = ElementTree.fromstring(archive.read('content.xml'))
    for sheet in root.iter(table + 'table'):
        for row in sheet.iter(table + 'table-row'):
            cells = []
            for cell in row:
                if cell.tag in (table + 'table-cell', table + 'covered-table-cell'):
                    number = cell.get(office + 'value')
                    cells += [float(number) if number else ''.join(cell.itertext()).strip()] * min(int(cell.get(table + 'number-columns-repeated', '1')), 30)
            yield sheet.get(table + 'name'), cells


COMMISSIONED = {
    2001: {'people': 'usually-resident-population-by-four-broad-age-bands-and-sex-ext20170927A.ods',
           'households': '2001-census-commissioned-table-occupied-households-and-average-household-size-ext20170927B.ods'},
    2011: {'people': 'census-2011-commissioned-table-ct0167ni.xlsx', 'households': 'census-2011-commissioned-table-ct0168ni.xlsx'},
}
COMMISSIONED_TABLES = {2001: {'people': 'EXT20170927A', 'households': 'EXT20170927B'}, 2011: {'people': 'CT0167NI', 'households': 'CT0168NI'}}


@cached
def commissioned(year, kind, area):
    """NISRA's count of people (with those aged 65 and over) or of households inside the 2014 boundaries,
    made from the address records, not from small areas. 2011 has no ward or district sheet: the
    districts are the sums of their District Electoral Areas, whose codes hold the district's number."""
    path = f'{SOURCES}/lookups/{COMMISSIONED[year][kind]}'
    columns = ['Name', 'People', 'People65'] if kind == 'people' else ['Name', 'Households', 'HouseholdSize']
    if year == 2001:
        sheet = {'lgd': 'LGD2014', 'dea': 'DEA2014', 'ward': 'Ward2014'}[area]
        rows = {c[1]: [c[0], c[2], c[6] if kind == 'people' else c[3]] for name, c in ods_rows(path) if name == sheet and len(c) > 3 and CODE.match(str(c[1]))}
        return pd.DataFrame.from_dict(rows, orient='index', columns=columns)
    if area == 'ward':
        return None
    frame = sheet_frame(workbook_sheet(path, 'DEA2014'))
    frame = frame.iloc[:, [0, 1, 5]].set_axis(columns, axis=1) if kind == 'people' else frame.iloc[:, [0, 1]].set_axis(columns[:2], axis=1)
    if area == 'lgd':
        frame = frame.drop(columns='Name').groupby(lambda code: f'N09{int(code[3:7]):06d}').sum()
    return frame


# Commissioned tables that count 2011 inside later boundaries (the 2021 Data Zones and Super Data Zones, and
# the 2014 wards), and CT0125, the exact 2021 ward counts beside 2011's: (path under FETCHED, publication).
LATER_TABLES = {
    'CT0609NI': ('system/files/statistics/2025-05/census-2011-commissioned-table-ct0609ni-v2.xlsx', 'ct0609ni-households'),
    'CT0610NI': ('system/files/statistics/2025-05/census-2011-commissioned-table-ct0610ni-v2.xlsx', 'ct0610ni-usual-resident-population'),
    'CT0125': ('system/files/statistics/census-2021-commissioned-table-ct0125.xlsx', 'ct0125-usual-resident-population-census-2021-census-2011'),
    'CT0616NI': ('system/files/statistics/2025-07/census-2011-commissioned-table-ct0616NI.xlsx', 'ct0616ni-usual-resident-population-religion'),
}


@cached
def later_table(table, sheet):
    """A commissioned table of LATER_TABLES, one sheet (named for its area type, or for the table)."""
    rows = workbook_sheet(f'{FETCHED}/{LATER_TABLES[table][0]}', sheet)
    return None if rows is None else sheet_frame(rows)


@functools.lru_cache(maxsize=None)
def later_title(table):
    """The table's own title: "CT0610NI: Usual resident population [note 1]" is "Usual resident population"."""
    book = openpyxl.load_workbook(f'{FETCHED}/{LATER_TABLES[table][0]}', read_only=True)
    sheet = next(name for name in book.sheetnames if name not in ('Cover_sheet', 'Notes'))
    first = next(row[0] for row in book[sheet].iter_rows(values_only=True) if row and row[0])
    return words(re.sub(r'^[A-Z]+\d+[A-Z]*: ', '', str(first)))


@cached
def table_title(year, table):
    """The table's own title: "KS402NI: Tenure and Landlord" is "Tenure and Landlord"."""
    if year == 2021:
        path, name = main_statistics_member(table)
        with zipfile.ZipFile(path) as archive:
            rows = workbook_sheet(io.BytesIO(archive.read(name)), 'LGD')
    else:
        rows = workbook_sheet(f'{SOURCES}/ks{year}/census-{year}-{table}.xlsx', 'NI')
    return re.sub(r'^(Table )?(MS-)?[A-Z]+\d+[A-Z]*( -|:) ?', '', words(next(row[0] for row in rows if row[0])))


@functools.lru_cache(maxsize=None)
def variable_title(variable):
    """A Flexible Table Builder variable's own name: HIGHEST_QUALIFICATION is "Qualifications (Highest Level)"."""
    path = next(iter(sorted(glob.glob(glob.escape(f'{SOURCES}/ftb/') + f'*__*~{variable}.csv.gz'))))
    with gzip.open(path, 'rt', encoding='utf-8-sig') as stream:
        return words(re.sub(' Label$', '', next(csv.reader(stream))[3]))
