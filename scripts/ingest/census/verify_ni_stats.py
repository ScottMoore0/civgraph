"""Check the figures behind the Northern Ireland census maps against other NISRA files (run by hand
after build_ni_stats.py; needs the held bulk downloads):

  2001  every Key Statistics count used, by ward and district, against the 2003 bulk download
  2011  the same by ward, Super Output Area and Small Area, against the 2012 bulk download
  2021  every topic by district, Main Statistics against the Flexible Table Builder
  all   every area code against the boundary files (data/maps)
  commissioned tables  every count on a map, read again from the workbook's own cells by column position, and
                 each table's total against other NISRA tables of the same people or households
  2001 and 2011  the DEA sheets used: do a district's DEAs add up to the district?
"""
import csv
import glob
import io
import functools
import os
import re
import sys
import zipfile

import openpyxl
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_ni_stats import AREAS, MISALIGNED, from_tables  # noqa: E402
from ni_stats_commissioned import TABLES  # noqa: E402
from ni_stats_sources import FETCHED, flexible_table, key_statistics, later_table, main_statistics  # noqa: E402
from ni_stats_topics import TOPICS  # noqa: E402

BULK = os.environ.get('NI_STATS_BULK', '')
MAPS = os.environ.get('NI_STATS_MAPS', 'data/maps')
BOUNDARIES = {'lgd': 'local-government/LGD_2012', 'dea': 'local-government/DEAs_2012', 'ward': 'local-government/Wards_2012', 'settlement': 'physical/Settlements_2015',
              'sdz': 'census-areas/SDZ2021', 'dz': 'census-areas/DZ2021', 'lgd1993': 'local-government/LGD_1993', 'ward1993': 'local-government/Wards_1993',
              'soa': 'census-areas/SOA2011', 'sa': 'census-areas/SA2011', 'oa': 'census-areas/OA2001'}
OLD = {'ward1993': 'Ward', 'lgd1993': 'District Council'}
NEW = {'ward1993': ('administrative-geographies (2)', 'ELECTORAL WARDS'), 'soa': ('statistical-geographies (1)', 'SUPER OUTPUT AREAS'),
       'sa': ('statistical-geographies (1)', 'SMALL AREAS')}


def tables(year):
    used = set()
    for topic in TOPICS:
        source = topic['sources'].get(year)
        if source:
            used |= {source['t'], *(part[0] for part in (source.get('d'), source.get('less')) if isinstance(part, tuple))}
    return sorted(used)


def number(text):
    text = text.replace(',', '').strip()
    if text == '-':  # how the 2001 files write nought
        return 0.0
    return float(text) if re.match(r'^-?[\d.]+$', text) else None


def bulk(year, table, area):
    """{area code: [counts in the table's order]}."""
    if year == 2001:
        with zipfile.ZipFile(f'{BULK}/2001 bulk downloads/Key Statistics - Numerical - {OLD[area]}.zip') as archive:
            name = next((n for n in archive.namelist() if re.match(rf'TABLE {table} ', n, re.I)), None)
            rows = [] if name is None else list(csv.reader(io.StringIO(archive.read(name).decode('cp1252'))))
        coded = [(re.match(r' *(95[A-Z]{2}(?:\d\d)?) ', row[0]), row) for row in rows if len(row) > 3]
        return {code[1]: [number(cell) for cell in row[1:]] for code, row in coded if code}
    where, folder = NEW[area]
    with zipfile.ZipFile(f'{BULK}/Census 2011 Complete/census-2011-key-statistics-tables-{where}.zip') as archive:
        name = f'{folder}/{table.upper()}DATA0.CSV'
        rows = list(csv.reader(io.StringIO(archive.read(name).decode('cp1252')))) if name in archive.namelist() else []
    return {row[0]: [number(cell) for cell in row[1:]] for row in rows[1:]}


def same(a, b):
    return a is not None and abs(a - b) < 0.006


def check_key_statistics(year, area):
    agree = differ = 0
    absent = []
    for table in tables(year):
        ours, theirs = key_statistics(year, table, area), bulk(year, table, area)
        if ours is None or not theirs:
            absent.append(table)
            continue
        rows = ours.drop(columns='Name')
        assert not set(rows.index) - set(theirs), table
        found = [all(same(b, a) for a, b in zip(row, theirs[code])) for code, row in zip(rows.index, rows.itertuples(index=False))]
        agree += sum(found)
        differ += len(found) - sum(found)
        if sum(found) < len(found):
            print(f'  {table}: {len(found) - sum(found)} of {len(found)} rows differ')
    print(f'{year} {area}: {agree} rows the same, {differ} different; no bulk table or sheet for {", ".join(absent) or "none"}')


def check_2021():
    worst = compared = 0
    for topic in TOPICS:
        source = topic['sources'].get(2021, {})
        if 'ftb' not in source:
            continue
        n, d = from_tables(lambda table: main_statistics(table, 'lgd'), source['ms'])
        dataset, variable, codes = source['ftb']
        frame = flexible_table(dataset, variable, 'lgd')
        gap = (100 * n / d - 100 * frame[codes.split()].sum(axis=1) / frame.sum(axis=1)).abs().max()
        compared += 1
        worst = max(worst, gap)
        assert gap < 0.05, (topic['slug'], gap)
    print(f'2021 districts: {compared} topics agree between the Main Statistics and the Flexible Table Builder, to {worst:.3f} percentage points')


# Each map's table again, by the workbook's own column letters (a second reading, apart from the builder's
# patterns): CSV, numerator column, its letters, denominator column, its letters.
COMMISSIONED = [
    ('2011-identity-2026-12-16-dz', 'CT0620NI', 'MinorityEthnic', 'EFGHIJKLMNOP', 'ResidentsByEthnicGroup', 'C'),
    ('2011-deprivation-2026-12-16-dz', 'CT0624NI', 'DeprivedInAny', 'EFGH', 'HouseholdsByDeprivation', 'C'),
    ('2011-deprivation-2026-12-16-dz', 'CT0625NI', 'DeprivedInEducation', 'E', 'HouseholdsByEducationDimension', 'C'),
    ('2011-deprivation-2026-12-16-dz', 'CT0626NI', 'DeprivedInEmployment', 'E', 'HouseholdsByEmploymentDimension', 'C'),
    ('2011-deprivation-2026-12-16-dz', 'CT0627NI', 'DeprivedInHealth', 'E', 'HouseholdsByHealthDimension', 'C'),
    ('2011-deprivation-2026-12-16-dz', 'CT0628NI', 'DeprivedInHousing', 'E', 'HouseholdsByHousingDimension', 'C'),
]


@functools.lru_cache(maxsize=None)
def cells(table, sheet):
    """{area: its row} of a commissioned table, as the workbook has them."""
    rows = openpyxl.load_workbook(f'{FETCHED}/{TABLES[table][0]}', read_only=True)[sheet].iter_rows(values_only=True)
    out = {}
    for row in rows:
        area = next((str(cell).strip() for cell in row[:2] if re.match(r'N\d{8}$', str(cell).strip())), None)
        if area:
            out[area] = row
    return out


def check_commissioned():
    compared = 0
    for csv_name, table, column, letters, base, base_letters in COMMISSIONED:
        ours = pd.read_csv(f'data/census/derived/ni-{csv_name}.csv', dtype={'GeographyCode': str}).set_index('GeographyCode')
        theirs = cells(table, table)
        assert set(ours.index) == set(theirs), (table, set(ours.index) ^ set(theirs))
        for area, row in theirs.items():
            for name, wanted in ((column, letters), (base, base_letters)):
                values = [row[ord(letter) - 65] for letter in wanted]
                if '*' in values:
                    assert pd.isna(ours.at[area, name]), (table, area, name)
                else:
                    assert ours.at[area, name] == sum(values), (table, area, name, ours.at[area, name], values)
                compared += 1
    print(f'commissioned tables: {compared} counts on the maps are the workbooks\' own')
    # The 2011 Data Zone tables against NISRA's 2011 counts of households and people by Data Zone.
    for table, other, column, letter in [(t, 'CT0609NI', 'All households', 'C') for t in ('CT0624NI', 'CT0625NI', 'CT0626NI', 'CT0627NI', 'CT0628NI')] + [('CT0620NI', 'CT0610NI', 'All usual residents', 'C')]:
        known, mine = later_table(other, 'DZ')[column], {a: row[ord(letter) - 65] for a, row in cells(table, table).items()}
        given = [a for a, v in mine.items() if v != '*']
        wrong = [a for a in given if mine[a] != known[a]]
        assert not wrong, (table, wrong[:5])
        print(f'{table}: {len(given)} Data Zones have the total {other} gives; {len(mine) - len(given)} suppressed')
        if table == 'CT0620NI':
            few = later_table('CT0610NI', 'DZ')['All usual residents']
            assert set(mine) - set(given) == set(few[few < 200].index), 'suppressed: exactly the Data Zones under 200 residents'
            shown = sum(sum(cells(table, table)[a][4:16]) for a in given)
            whole = key_statistics(2011, 'ks201ni', 'ni')
            print(f'  minority ethnic groups: {shown} in those Data Zones, {int(whole.iloc[0, 2:].sum() - whole.filter(regex=": White$").iloc[0, 0])} in Northern Ireland (KS201NI)')


def check_deas(year):
    bad = set()
    for table in tables(year):
        deas, districts = key_statistics(year, table, 'dea'), key_statistics(year, table, 'lgd')
        if deas is None or districts is None:
            continue
        counts = [c for c in deas.columns[1:] if not re.search('average|mean|median|density', c, re.I)]
        gap = (deas[counts].groupby(lambda code: f'N09{int(code[3:7]):06d}').sum() - districts[counts]).abs()
        if (gap > 0.01 * districts[counts] + 25).any(axis=None):
            bad.add(table)
    assert bad == (MISALIGNED if year == 2001 else set()), bad
    print(f'{year}: DEA sheets that do not add up to their districts (not used): {", ".join(sorted(bad)) or "none"}')


def check_joins():
    """Every map's CSV against its boundary file: each area with figures is on the map, and the other way round."""
    import pyogrio
    for area, (_, area_type, _, join, key, _, _) in AREAS.items():
        shapes = pyogrio.read_dataframe(f'{MAPS}/{BOUNDARIES[area]}.fgb', columns=[join], read_geometry=False)[join]
        drawn = set(shapes.astype(str))
        for path in sorted(glob.glob(f'data/census/derived/ni-*-{area}.csv')):
            codes = set(pd.read_csv(path, usecols=[key], dtype=str)[key])
            assert not codes - drawn, (path, sorted(codes - drawn)[:5])
            assert area == 'settlement' or codes == drawn, (path, sorted(drawn - codes)[:5])
        if area == 'ward1993':
            spelt = lambda name: re.sub(r'\W', '', re.sub(r'\(.* LGD\)', '', name).upper())  # noqa: E731
            named = pyogrio.read_dataframe(f'{MAPS}/{BOUNDARIES[area]}.fgb', columns=[join, 'NAME'], read_geometry=False)
            on_map = {str(code): spelt(name) for code, name in zip(named[join], named['NAME'])}
            wards = pd.read_csv('data/census/derived/ni-2011-population-ward1993.csv', dtype=str)
            assert all(spelt(name) == on_map[code] for name, code in zip(wards['Geography'], wards[key]))
        print(f'{area_type}: {len(codes)} areas with figures, {len(drawn)} on the map, none left over')


if __name__ == '__main__':
    check_joins()
    check_deas(2001)
    check_deas(2011)
    for place in OLD:
        check_key_statistics(2001, place)
    for place in NEW:
        check_key_statistics(2011, place)
    check_2021()
    check_commissioned()
