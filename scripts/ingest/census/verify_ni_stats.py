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
import functools
import io
import os
import re
import string
import sys
import zipfile

import openpyxl
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_ni_stats import AREAS, MISALIGNED, from_tables  # noqa: E402
from ni_stats_commissioned import TABLES  # noqa: E402
from ni_stats_sources import FETCHED, SOURCES, flexible_table, key_statistics, later_table, main_statistics  # noqa: E402
from ni_stats_topics import TOPICS  # noqa: E402

BULK = os.environ.get('NI_STATS_BULK', '')
MAPS = os.environ.get('NI_STATS_MAPS', 'data/maps')
BOUNDARIES = {'lgd': 'local-government/LGD_2012', 'dea': 'local-government/DEAs_2012', 'ward': 'local-government/Wards_2012', 'settlement': 'physical/Settlements_2015',
              'sdz': 'census-areas/SDZ2021', 'dz': 'census-areas/DZ2021', 'lgd1993': 'local-government/LGD_1993', 'ward1993': 'local-government/Wards_1993',
              'nra': 'census-areas/NRA',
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
    ('2011-identity-2026-12-16-dz', 'CT0620NI', 'MinorityEthnic', 'E:P', 'ResidentsByEthnicGroup', 'C'),
    ('2011-deprivation-2026-12-16-dz', 'CT0624NI', 'DeprivedInAny', 'E:H', 'HouseholdsByDeprivation', 'C'),
    ('2011-deprivation-2026-12-16-dz', 'CT0625NI', 'DeprivedInEducation', 'E', 'HouseholdsByEducationDimension', 'C'),
    ('2011-deprivation-2026-12-16-dz', 'CT0626NI', 'DeprivedInEmployment', 'E', 'HouseholdsByEmploymentDimension', 'C'),
    ('2011-deprivation-2026-12-16-dz', 'CT0627NI', 'DeprivedInHealth', 'E', 'HouseholdsByHealthDimension', 'C'),
    ('2011-deprivation-2026-12-16-dz', 'CT0628NI', 'DeprivedInHousing', 'E', 'HouseholdsByHousingDimension', 'C'),
    # The Neighbourhood Renewal Areas: ranges are first:last, the base every category.
    ('2021-population-2026-12-16-nra', 'CT0066', 'Population', 'B', None, None),
    ('2021-population-2026-12-16-nra', 'CT0068', 'Female', 'B', 'ResidentsBySex', 'B:C'),
    ('2021-population-2026-12-16-nra', 'CT0067', 'Aged0To14', 'B:P', 'ResidentsByAge', 'B:CX'),
    ('2021-population-2026-12-16-nra', 'CT0067', 'Aged65AndOver', 'BO:CX', 'ResidentsByAge', 'B:CX'),
    ('2021-population-2026-12-16-nra', 'CT0069', 'Married', 'CD', 'Aged16AndOverByMaritalStatus', 'B:G'),
    ('2021-population-2026-12-16-nra', 'CT0069', 'NeverMarried', 'B', 'Aged16AndOverByMaritalStatus', 'B:G'),
    ('2021-identity-2026-12-16-nra', 'CT0070', 'MinorityEthnic', 'C:F', 'ResidentsByEthnicGroup', 'B:F'),
    ('2021-identity-2026-12-16-nra', 'CT0071', 'BritishOnly', 'B', 'ResidentsByIdentity', 'B:I'),
    ('2021-identity-2026-12-16-nra', 'CT0071', 'IrishOnly', 'C', 'ResidentsByIdentity', 'B:I'),
    ('2021-identity-2026-12-16-nra', 'CT0071', 'NorthernIrishOnly', 'D', 'ResidentsByIdentity', 'B:I'),
    ('2021-identity-2026-12-16-nra', 'CT0072', 'MainLanguageNotEnglish', 'C:K', 'Aged3AndOverByLanguage', 'B:K'),
    ('2021-identity-2026-12-16-nra', 'CT0073', 'Catholic', 'B', 'ResidentsByReligion', 'B:I'),
    ('2021-identity-2026-12-16-nra', 'CT0073', 'Presbyterian', 'C', 'ResidentsByReligion', 'B:I'),
    ('2021-identity-2026-12-16-nra', 'CT0073', 'ChurchOfIreland', 'D', 'ResidentsByReligion', 'B:I'),
    ('2021-identity-2026-12-16-nra', 'CT0073', 'NoReligion', 'H', 'ResidentsByReligion', 'B:I'),
    ('2021-health-2026-12-16-nra', 'CT0074', 'GoodHealth', 'BC', 'ResidentsByHealth', 'B:F'),
    ('2021-health-2026-12-16-nra', 'CT0075', 'LongTermCondition', 'C', 'ResidentsByConditions', 'B:C'),
    ('2021-work-2026-12-16-nra', 'CT0076', 'NoQualifications', 'B', 'Aged16AndOverByQualification', 'B:H'),
    ('2021-work-2026-12-16-nra', 'CT0076', 'Level4Plus', 'G', 'Aged16AndOverByQualification', 'B:H'),
    ('2021-work-2026-12-16-nra', 'CT0077', 'InEmployment', 'BCDFGH', 'Aged16AndOverByEmployment', 'B:N'),
    ('2021-work-2026-12-16-nra', 'CT0077', 'Unemployed', 'E', 'Aged16AndOverByActivity', 'B:N'),
    ('2021-households-2026-12-16-nra', 'CT0078', 'Households', 'B', None, None),
    ('2021-households-2026-12-16-nra', 'CT0079', 'OnePerson', 'B', 'HouseholdsBySize', 'B:G'),
    ('2021-households-2026-12-16-nra', 'CT0081', 'OwnerOccupied', 'BC', 'HouseholdsByTenure', 'B:L'),
    ('2021-households-2026-12-16-nra', 'CT0081', 'SocialRented', 'EF', 'HouseholdsByTenure', 'B:L'),
    ('2021-households-2026-12-16-nra', 'CT0081', 'PrivateRented', 'G:K', 'HouseholdsByTenure', 'B:L'),
    ('2021-households-2026-12-16-nra', 'CT0082', 'OilOnly', 'B', 'HouseholdsByHeating', 'B:Y'),
    ('2021-households-2026-12-16-nra', 'CT0083', 'NoCar', 'B', 'HouseholdsByCars', 'B:C'),
    ('2021-households-2026-12-16-nra', 'CT0084', 'CoupleFamily', 'C', 'HouseholdsByFamilyType', 'B:F'),
    ('2021-households-2026-12-16-nra', 'CT0084', 'LoneParentFamily', 'D', 'HouseholdsByFamilyType', 'B:F'),
    ('2021-households-2026-12-16-nra', 'CT0085', 'WithChildren', 'DHIJ', 'HouseholdsByAdultsAndChildren', 'B:K'),
    ('2021-households-2026-12-16-nra', 'CT0086', 'OverOnePerRoom', 'DE', 'HouseholdsByPersonsPerRoom', 'B:E'),
    ('2021-households-2026-12-16-nra', 'CT0087', 'TooFewRooms', 'EF', 'HouseholdsByOccupancyRating', 'B:F'),
    ('2021-households-2026-12-16-nra', 'CT0088', 'TwoOrMoreFamilies', 'D', 'HouseholdsByFamilies', 'B:D'),
    ('2021-deprivation-2026-12-16-nra', 'CT0089', 'DeprivedInAny', 'C:F', 'HouseholdsByDeprivation', 'B:F'),
    ('2021-deprivation-2026-12-16-nra', 'CT0090', 'DeprivedInEducation', 'C', 'HouseholdsByEducationDimension', 'B:C'),
    ('2021-deprivation-2026-12-16-nra', 'CT0091', 'DeprivedInEmployment', 'C', 'HouseholdsByEmploymentDimension', 'B:C'),
    ('2021-deprivation-2026-12-16-nra', 'CT0092', 'DeprivedInHealth', 'C', 'HouseholdsByHealthDimension', 'B:C'),
    ('2021-deprivation-2026-12-16-nra', 'CT0093', 'DeprivedInHousing', 'C', 'HouseholdsByHousingDimension', 'B:C'),
    ('2021-deprivation-2026-12-16-ward', 'CT0171', 'DeprivedInEmployment', 'D', 'HouseholdsByEmploymentDimension', 'C'),
    ('2021-deprivation-2026-12-16-ward', 'CT0172', 'InHouseholdDeprivedInEmployment', 'D', 'Aged25To64InHouseholds', 'C'),
    ('2021-work-2026-12-16-ward', 'CT0174', 'BelowLevel2Aged25To64', 'D', 'Aged25To64ByQualification', 'DE'),
]


@functools.lru_cache(maxsize=None)
def sheet_rows(path, sheet):
    return list(openpyxl.load_workbook(path, read_only=True)[sheet].iter_rows(values_only=True))


@functools.lru_cache(maxsize=None)
def cells(table, sheet):
    """{area: its row} of a commissioned table, as the workbook has them."""
    out = {}
    for row in sheet_rows(f'{FETCHED}/{TABLES[table][0]}', sheet):
        area = next((str(cell).strip() for cell in row[:2] if re.match(r'N\d{8}$', str(cell).strip())), None)
        if area:
            out[area] = row
    return out


def named_rows(table):
    """{area: its row} of a Neighbourhood Renewal Area table."""
    rows = sheet_rows(f'{FETCHED}/{TABLES[table][0]}', table)
    return {row[0]: row for row in rows[next(i for i, row in enumerate(rows) if row[0] == 'Geography') + 1:] if row[0]}


def derived(name, key='GeographyCode'):
    return pd.read_csv(f'data/census/derived/ni-{name}.csv', dtype={'GeographyCode': str}).set_index(key)


def same(frame, rows, table, column, letters, base, base_letters):
    """Every count of a map is the sum of the workbook's cells at those column letters."""
    place = {letter: i for i, letter in enumerate([*string.ascii_uppercase, *(f'{a}{b}' for a in 'ABCD' for b in string.ascii_uppercase)])}
    assert set(frame.index) == set(rows) - {'ELSEWHERE IN NI'}, (table, set(frame.index) ^ set(rows))
    for area in frame.index:
        for name, wanted in ((column, letters), (base, base_letters)):
            if not name:
                continue
            ends = [place[letter] for letter in wanted.split(':')] if ':' in wanted else None
            values = rows[area][ends[0]:ends[1] + 1] if ends else [rows[area][place[letter]] for letter in wanted]
            if '*' in values:
                assert pd.isna(frame.at[area, name]), (table, area, name)
            else:
                assert frame.at[area, name] == sum(values), (table, area, name, frame.at[area, name], values)
    return len(frame) * (2 if base else 1)


def check_commissioned():
    compared = 0
    for csv_name, table, column, letters, base, base_letters in COMMISSIONED:
        nra = csv_name.endswith('-nra')
        compared += same(derived(csv_name, 'Geography' if nra else 'GeographyCode'), named_rows(table) if nra else cells(table, table), table, column, letters, base, base_letters)
    print(f"commissioned tables: {compared} counts on the maps are the workbooks' own")
    # The 2011 Data Zone tables against NISRA's 2011 counts of households and people by Data Zone.
    for table, other, column in [(t, 'CT0609NI', 'All households') for t in ('CT0624NI', 'CT0625NI', 'CT0626NI', 'CT0627NI', 'CT0628NI')] + [('CT0620NI', 'CT0610NI', 'All usual residents')]:
        known, mine = later_table(other, 'DZ')[column], {a: row[2] for a, row in cells(table, table).items()}
        given = [a for a, v in mine.items() if v != '*']
        wrong = [a for a in given if mine[a] != known[a]]
        assert not wrong, (table, wrong[:5])
        print(f'{table}: {len(given)} Data Zones have the total {other} gives; {len(mine) - len(given)} suppressed')
        if table == 'CT0620NI':
            few = later_table('CT0610NI', 'DZ')['All usual residents']
            assert set(mine) - set(given) == set(few[few < 200].index), 'suppressed: exactly the Data Zones under 200 residents'
    check_areas_add_up()
    check_settlements()
    check_low_paying()
    check_irish()


def check_areas_add_up():
    """Each Neighbourhood Renewal Area table, its last row (the rest of the country) included, against the Main Statistics."""
    totals = {'residents': main_statistics('a01', 'ni').iloc[0, 1], 'households': main_statistics('e02', 'ni').iloc[0, 1],
              'aged 3 and over': main_statistics('b12', 'ni').iloc[0, 1], 'aged 16 and over': main_statistics('g01', 'ni').iloc[0, 1]}
    for table in [t for t in TABLES if 'CT0066' <= t <= 'CT0093']:
        whole = sum(sum(v for v in row[1:] if v is not None) for row in named_rows(table).values())
        what, known = min(totals.items(), key=lambda item: abs(item[1] - whole))
        assert abs(whole - known) <= 60, (table, whole, what, known)
        print(f'{table}: {whole} {what}, Main Statistics {known}')
    by_age = named_rows('CT0067')
    ages = sheet_rows(f"{FETCHED}/{TABLES['CT0111'][0]}", 'CT0111')
    by_sex = {}
    for row in ages:
        if row[0] in by_age:
            by_sex.setdefault(row[0], []).append(row[2] + row[3])
    off = [abs(a - b) for area, row in by_age.items() for a, b in zip(by_sex[area][:85], row[1:86])]
    print(f'CT0111 and CT0067: {len(off)} counts by single year of age differ by at most {max(off)} (NISRA perturbs each table)')
    path = f'{FETCHED}/system/files/statistics/census-2021-commissioned-table-ct0080.xlsx'
    homes = sum(sum(row[1:]) for row in sheet_rows(path, 'CT0080') if isinstance(row[1], int))
    spaces = main_statistics('e04', 'ni').iloc[0, 1]
    assert abs(homes - spaces) <= 60, (homes, spaces)
    print(f"CT0080: headed \"All households\", but adds up to {homes}: the {spaces} household spaces, not the {totals['households']} households. Not mapped")


def check_settlements():
    """The exact settlement counts on the maps of each census and on the change maps: the workbooks' own cells, the
    country's totals, the same counts elsewhere at NISRA, and how far the approximated ones were from them."""
    import pyogrio
    change = derived('2011-2021-change-2026-12-16-settlement')
    for year, table, whole in ((2011, 'CT0611NI', key_statistics(2011, 'ks101ni', 'ni').iloc[0, 1]), (2021, 'CT0126', main_statistics('a01', 'ni').iloc[0, 1])):
        rows = cells(table, table)
        people, homes = (derived(f'{year}-{file}-2026-12-17-settlement') for file in ('population', 'households'))
        for frame in (people, homes):
            assert list(frame.index) == list(change.index), (table, 'one row for each settlement on the map')
        blank = 0
        for area in people.index:
            row = rows[area]
            blank += row[2] == '*'
            for frame, column, place in ((people, 'Population', 2), (homes, 'Households', 5)):
                for shown in (frame.at[area, column], change.at[area, f'{column}_{year}']):
                    assert pd.isna(shown) if row[place] == '*' else shown == row[place] and shown > 0, (table, area, column)
            for shown in (homes.at[area, 'AverageHouseholdSize'], change.at[area, f'AverageHouseholdSize_{year}']):
                assert pd.isna(shown) if row[5] == '*' else abs(shown - row[3] / row[5]) <= 0.0051 and abs(shown - row[6]) <= 0.0051, (table, area)
        print(f'{table}: {len(people)} settlements on the maps have the workbook\'s people, households and size; {blank} withheld and blank')
        # With the row for the rest of the country, all but the withheld settlements: each of those has under 100 residents.
        withheld = sum(row[2] == '*' for row in rows.values())
        short = whole - sum(row[2] for row in rows.values() if row[2] != '*')
        assert 0 < short < 100 * withheld, (table, short, withheld)
        print(f'{table}: {len(rows) - 1} settlements and the rest of the country add up to {short} fewer than the {whole} residents: the {withheld} withheld')
    # 2011 again, in NISRA's headcounts of 2015 (the boundary map has them too); 2021 again, in NISRA's comparison of
    # its exact and approximated counts. CT0611NI (2025) gives three settlements other people than the edition of 2015.
    drawn = pyogrio.read_dataframe(f"{MAPS}/{BOUNDARIES['settlement']}.fgb", read_geometry=False).set_index('Code')
    path = f'{SOURCES}/lookups/census-2011-headcount-and-household-estimates-for-settlements.xlsx'
    first = {row[1]: row for row in sheet_rows(path, 'Settlement 2015') if re.match(r'N11\d{6}$', str(row[1]))}
    people, homes = (derived(f'2011-{file}-2026-12-17-settlement') for file in ('population', 'households'))
    assert set(first) == set(drawn.index) == set(people.index)
    assert all((drawn.at[a, 'UR_ex'], drawn.at[a, 'OccHH_ex']) == first[a][2:4] for a in first)
    other = {row[0]: (row[2], int(people.at[a, 'Population'])) for a, row in first.items() if row[2] != people.at[a, 'Population'] or row[3] != homes.at[a, 'Households']}
    assert other == {'POYNTZPASS': (614, 556), 'METROPOLITAN CASTLEREAGH': (55783, 55784), 'NEWCASTLE': (7743, 7742)}, other
    path = f'{FETCHED}/system/files/statistics/settlements-exact-count-vs-approximated-count-of-usual-residents-for-census-2021.xlsx'
    compared = [row for row in sheet_rows(path, openpyxl.load_workbook(path, read_only=True).sheetnames[-1]) if re.match(r'N11\d{6}$', str(row[1]))]
    people, before = derived('2021-population-2026-12-17-settlement')['Population'], derived('2021-population-settlement')['Population']
    off = [abs(people[row[1]] - row[2]) for row in compared]
    assert len(compared) == len(before) and max(off) <= 3 and all(before[row[1]] == row[3] for row in compared)  # NISRA perturbs each 2021 table
    print(f'2011: {len(first) - len(other)} of {len(first)} settlements have the count of 2015 too; the others (2015, 2025): {other}')
    print(f'2021: NISRA\'s comparison has the same {len(compared)} approximated counts, and the same exact count for {off.count(0)}, the rest within {max(off):.0f}')
    for year in (2011, 2021):
        for file, column in (('population', 'Population'), ('households', 'Households'), ('households', 'AverageHouseholdSize')):
            old, new = derived(f'{year}-{file}-settlement')[column].dropna(), derived(f'{year}-{file}-2026-12-17-settlement')[column]
            off = (100 * (new[old.index] / old - 1)).abs()
            print(f'{year} {column}: {len(old)} settlements before, {new.notna().sum()} now; the {len(old)} change by a median of {off.median():.2f}%, at most {off.max():.1f}%')


def check_low_paying():
    """CT0128 to CT0135 each split the same people another way, so their totals must agree."""
    for sheet, csv_name in (('NI', None), ('LGD', 'lgd'), ('DEA', 'dea'), ('SDZ', 'sdz'), ('DZ', 'dz')):
        known = None if csv_name is None else derived(f'2021-work-2026-12-16-{csv_name}')
        for number in range(128, 136):
            path = f'{FETCHED}/system/files/statistics/census-2021-commissioned-table-ct0{number}.xlsx'
            if sheet not in openpyxl.load_workbook(path, read_only=True).sheetnames:
                continue
            counts = {}
            for row in sheet_rows(path, sheet):
                if len(row) > 3 and row[2] in ('Low-paying occupations', 'Other occupations'):
                    counts.setdefault(row[1].strip(), {})[row[2]] = sum(v for v in row[3:] if isinstance(v, int))
            if known is None:
                known = pd.DataFrame({'LowPaying': {a: c['Low-paying occupations'] for a, c in counts.items()}, 'WorkersByOccupation': {a: sum(c.values()) for a, c in counts.items()}})
            off = max(abs(c['Low-paying occupations'] - known.at[a, 'LowPaying']) for a, c in counts.items())
            total = max(abs(sum(c.values()) - known.at[a, 'WorkersByOccupation']) for a, c in counts.items())
            assert len(counts) == len(known), (number, sheet)
            assert max(off, total) <= (0 if number == 129 else 10) or number == 130, (number, sheet, off, total)  # CT0130 is of people in households only
            print(f'CT0{number} {sheet}: {len(counts)} areas, low-paying within {off} and all workers within {total} of the maps')


def check_irish():
    """CT0206 (2 Dec 2026) against the Irish maps, which use the Flexible Table Builder. No map is made from it."""
    path = f'{FETCHED}/system/files/statistics/2026-12/census-2021-commissioned-table-ct0206.xlsx'
    for sheet in ('SDZ', 'DZ'):
        ours = derived(f'2021-identity-{sheet.lower()}')
        rows = {next(str(c) for c in row[:2] if re.match(r'N\d{8}$', str(c))): row for row in sheet_rows(path, sheet) if any(re.match(r'N\d{8}$', str(c)) for c in row[:2])}
        assert set(rows) == set(ours.index)
        off = [abs(row[2] - ours.at[a, 'IrishKnowledge']) for a, row in rows.items()]
        print(f'CT0206 {sheet}: {sum(o == 0 for o in off)} of {len(off)} areas have the mapped count; the rest differ by at most {max(off)}')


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
