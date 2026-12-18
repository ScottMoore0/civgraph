"""NISRA's commissioned census tables mapped on 15 Dec 2026 (w56-nisra), and the columns each map adds up.

TABLES names each table's file (under NI_STATS_2026, the files fetched on 9-10 Dec 2026, on R2 under
data/census/ni-2026-12-09/) and its publication. MAPS gives, for a topic (ni_stats_topics.py), a census and an
area type, the table, the numerator's columns and the denominator's column (None: the sum of every category).
As in ni_stats_topics.py a column is a regular expression that must match one column, and "!X" is every
category but the one X matches.

The tables come in four layouts: area, code and counts; code, area and counts (the 2011 Data Zone tables, whose
two headings are swapped); area and counts with no code (the Neighbourhood Renewal Areas, joined by name); and
one row an area and category (CT0111 by age; the low-paying occupations). A suppressed count ("*") is blank.
"""
import functools
import os
import re

import openpyxl
import pandas as pd

from ni_stats_sources import CODE, FETCHED, OUTSIDE_SETTLEMENTS, cached, words

# Everything outside the Neighbourhood Renewal Areas or the settlements: with it, a table adds up to the country.
ELSEWHERE = 'ELSEWHERE IN NI'
NO_FIGURE_DZ = 'Outlined: fewer than 200 usual residents in 2011, so NISRA gives no figure.'
# NISRA's note says it gives settlements of 50 residents "or" 20 households; every settlement it gives has both.
NO_FIGURE_SETTLEMENT = 'Outlined: fewer than 50 usual residents or fewer than 20 households in 2021, so NISRA withholds the counts.'

STATISTICS = 'system/files/statistics/'


def file_2021(number, folder=''):
    return f'{STATISTICS}{folder}census-2021-commissioned-table-ct{number}.xlsx'


TABLES = {
    'CT0620NI': (f'{STATISTICS}2026-04/census-2011-commissioned-table-ct0620ni.xlsx', 'ct0620ni-ethnic-group'),
    'CT0624NI': (f'{STATISTICS}2026-05/census-2011-commissioned-table-ct0624ni.xlsx', 'ct0624ni-household-deprivation'),
    'CT0625NI': (f'{STATISTICS}2026-05/census-2011-commissioned-table-ct0625ni.xlsx', 'ct0625ni-household-deprivation-education-dimension'),
    'CT0626NI': (f'{STATISTICS}2026-05/census-2011-commissioned-table-ct0626ni.xlsx', 'ct0626ni-household-deprivation-employment-dimension'),
    'CT0627NI': (f'{STATISTICS}2026-05/census-2011-commissioned-table-ct0627ni.xlsx', 'ct0627ni-household-deprivation-health-and-disability-dimension'),
    'CT0628NI': (f'{STATISTICS}2026-05/census-2011-commissioned-table-ct0628ni.xlsx', 'ct0628ni-household-deprivation-housing-dimension'),
    'CT0066': (file_2021('0066'), 'ct0066-usual-resident-population'),
    'CT0067': (file_2021('0067'), 'ct0067-age-single-year'),
    'CT0068': (file_2021('0068'), 'ct0068-sex'),
    'CT0069': (file_2021('0069'), 'ct0069-marital-and-civil-partnership-status'),
    'CT0070': (file_2021('0070'), 'ct0070-ethnic-group-5-categories'),
    'CT0071': (file_2021('0071'), 'ct0071-national-identity-8-categories'),
    'CT0072': (file_2021('0072'), 'ct0072-main-language-10-categories'),
    'CT0073': (file_2021('0073'), 'ct0073-religion-8-categories'),
    'CT0074': (file_2021('0074'), 'ct0074-general-health'),
    'CT0075': (file_2021('0075'), 'ct0075-long-term-health-condition-indicator'),
    'CT0076': (file_2021('0076'), 'ct0076-highest-level-qualifications'),
    'CT0077': (file_2021('0077'), 'ct0077-economic-activity'),
    'CT0078': (file_2021('0078'), 'ct0078-households'),
    'CT0079': (file_2021('0079'), 'ct0079-household-size'),
    'CT0081': (file_2021('0081'), 'ct0081-tenure-households'),
    'CT0082': (file_2021('0082'), 'ct0082-central-heating'),
    'CT0083': (file_2021('0083'), 'ct0083-car-or-van-availability-indicator'),
    'CT0084': (file_2021('0084'), 'ct0084-household-composition-5-categories'),
    'CT0085': (file_2021('0085'), 'ct0085-adults-and-children-household'),
    'CT0086': (file_2021('0086'), 'ct0086-persons-room'),
    'CT0087': (file_2021('0087'), 'ct0087-occupancy-rating-rooms'),
    'CT0088': (file_2021('0088'), 'ct0088-number-families-household'),
    'CT0089': (file_2021('0089'), 'ct0089-household-deprivation-5-categories'),
    'CT0090': (file_2021('0090'), 'ct0090-household-deprivation-education-dimension'),
    'CT0091': (file_2021('0091'), 'ct0091-household-deprivation-employment-dimension'),
    'CT0092': (file_2021('0092'), 'ct0092-household-deprivation-health-dimension'),
    'CT0093': (file_2021('0093'), 'ct0093-household-deprivation-housing-dimension'),
    'CT0111': (file_2021('0111', '2025-06/'), 'ct0111-single-year-age-and-sex'),
    'CT0126': (file_2021('0126'), 'ct0126-usual-resident-population-residence-type-households-and-average-household-size'),
    'CT0129': (file_2021('0129'), 'ct0129-low-paying-occupations-sex'),
    'CT0171': (file_2021('0171', '2026-06/'), 'ct0171-household-deprivation-employment-dimension'),
    'CT0172': (file_2021('0172', '2026-06/'), 'ct0172-household-deprivation-employment-dimension-usual-residents-aged-25-64'),
    'CT0174': (file_2021('0174', '2026-06/'), 'ct0174-highest-level-qualifications-below-level-2'),
    'CT0611NI': (f'{STATISTICS}2025-05/census-2011-commissioned-table-ct0611ni-v2.xlsx', 'ct0611ni-usual-resident-population-residence-type-households-and-average-household'),
}

HOUSEHOLDS = '^All households$'
DEPRIVED = {
    'deprived-any': ('CT0624NI', ['deprived in 1 dimension$', 'deprived in 2 dimensions$', 'deprived in 3 dimensions$', 'deprived in 4 dimensions$']),
    'deprived-education': ('CT0625NI', ['^Deprived in the education dimension$']),
    'deprived-employment': ('CT0626NI', ['^Deprived in the employment dimension$']),
    'deprived-health': ('CT0627NI', ['^Deprived in the health and disability dimension$']),
    'deprived-housing': ('CT0628NI', ['^Deprived in the housing dimension$']),
}


def ages(first, last, prefix='^', suffix=' years?$'):
    return [f'{prefix}{age}{suffix}' for age in range(first, last + 1)]


# The Neighbourhood Renewal Areas in 2021: topic: (table, columns). The rest of each table's columns are its other
# categories, so the share is of them all. CT0080 (accommodation type) is left out: it is headed "All households" but
# counts every household space, empty homes included (verify_ni_stats.py), where the other maps count households.
NRA = {
    'population': ('CT0066', ['^Usual residents$']),
    'female-share': ('CT0068', ['^Female$']),
    'age-0-14': ('CT0067', ages(0, 14)),
    'age-65-plus': ('CT0067', [*ages(65, 99), r'^100\+ years$']),
    'married': ('CT0069', ['^Married$', '^In a civil partnership$']),
    'never-married': ('CT0069', ['^Single ']),
    'minority-ethnic': ('CT0070', ['!^White$']),
    'british-only': ('CT0071', ['^British only$']),
    'irish-only': ('CT0071', ['^Irish only$']),
    'northern-irish-only': ('CT0071', ['^Northern Irish only$']),
    'main-language-not-english': ('CT0072', ['!^English$']),
    'religion-catholic': ('CT0073', ['^Catholic']),
    'religion-presbyterian': ('CT0073', ['^Presbyterian Church in Ireland$']),
    'religion-church-of-ireland': ('CT0073', ['^Church of Ireland$']),
    'no-religion': ('CT0073', ['^No religion$']),
    'good-health': ('CT0074', ['^Very good health$', '^Good health$']),
    'long-term-condition': ('CT0075', ['^One or more long-term health conditions$']),
    'no-quals': ('CT0076', ['^No qualifications']),
    'level-4-plus': ('CT0076', ['^Level 4 qualifications and above']),
    'in-employment': ('CT0077', [f'{who}: In employment: {kind}$' for who in (r'\(excluding full-time students\)', '^Economically active full-time students')
                                for kind in ('Employee', 'Self-employed with employees', 'Self-employed without employees')]),
    'unemployed': ('CT0077', [r'^Economically active \(excluding full-time students\): Unemployed$']),
    'households': ('CT0078', ['^Households$']),
    'one-person-households': ('CT0079', ['^Households: 1 person$']),
    'owner-occupied': ('CT0081', ['Owns outright$', 'Owns with a mortgage or loan$']),
    'social-rented': ('CT0081', ['Northern Ireland Housing Executive$', 'Housing association or charitable trust$']),
    'private-rented': ('CT0081', ['Private landlord$', 'Letting agency$', 'Employer of a household member$', 'Relative or friend of household member$', 'Private rented: Other$']),
    'oil-heating': ('CT0082', ['^One type of central heating: Oil$']),
    'no-car': ('CT0083', ['^No cars or vans available$']),
    'couple-family-households': ('CT0084', [': Couple family household$']),
    'lone-parent-family-households': ('CT0084', [': Lone parent family$']),
    'households-with-children': ('CT0085', ['^One adult of any age and one or more children$', '^Two adults of any age and one or two children$',
                                            '^Two adults of any age and three or more children$', '^Three or more adults of any age and one or more children$']),
    'crowded-persons-per-room': ('CT0086', [r'^Over 1\.0 and up to 1\.5 persons per room$', r'^Over 1\.5 persons per room$']),
    'crowded-occupancy-rating': ('CT0087', [': -1$', ': -2 or less$']),
    'multi-family-households': ('CT0088', ['^2 or more families in household$']),
    'deprived-any': ('CT0089', [f'is deprived in {number} dimensions?$' for number in (1, 2, 3, 4)]),
    'deprived-education': ('CT0090', ['is deprived in the education dimension$']),
    'deprived-employment': ('CT0091', ['is deprived in the employment dimension$']),
    'deprived-health': ('CT0092', ['is deprived in the health and disability dimension$']),
    'deprived-housing': ('CT0093', ['is deprived in the housing dimension$']),
}

# (topic, census, area type): {'t': table, 's': sheet (else the table's own name), 'n': columns, and
# 'd': the denominator's column, 'other': the rest of the denominator's columns, or neither: every category}.
# 'where': a count that must be there too (NISRA gives the average size of settlements whose counts it suppresses).
# 'median' instead: the prefix of the counts by single year of age.
MAPS = {
    ('minority-ethnic', 2011, 'dz'): {'t': 'CT0620NI', 'n': ['!^White$'], 'd': '^All usual residents$'},
    **{(topic, 2011, 'dz'): {'t': table, 'n': columns, 'd': HOUSEHOLDS} for topic, (table, columns) in DEPRIVED.items()},
    **{(topic, 2021, 'nra'): {'t': table, 'n': columns} for topic, (table, columns) in NRA.items()},
    ('median-age', 2021, 'nra'): {'t': 'CT0067', 'median': '^'},
    ('median-age-female', 2021, 'nra'): {'t': 'CT0111', 'median': '^Female: '},
    ('median-age-male', 2021, 'nra'): {'t': 'CT0111', 'median': '^Male: '},
    ('deprived-employment', 2021, 'ward'): {'t': 'CT0171', 'n': ['^Deprived in the employment dimension$'], 'd': HOUSEHOLDS},
    ('deprived-employment-25-64', 2021, 'ward'): {'t': 'CT0172', 'n': ['^Living in household deprived in the employment dimension$'],
                                                  'd': '^All usual residents aged 25 to 64 living in households$'},
    ('below-level-2', 2021, 'ward'): {'t': 'CT0174', 'n': ['^Aged 25 to 64: Holds below level 2'], 'other': ['^Aged 25 to 64: Does not hold below level 2']},
}
# Any one of the eight tables of low-paying occupations (CT0128-CT0135) gives the share; CT0129 has every area type.
# verify_ni_stats.py compares the other seven with it.
LOW_PAYING = ['^Female: Low-paying occupations$', '^Male: Low-paying occupations$']
MAPS.update({('low-paying', 2021, area): {'t': 'CT0129', 's': area.upper(), 'n': LOW_PAYING} for area in ('lgd', 'dea', 'sdz', 'dz', 'ni')})

# The exact settlement counts (owner, 16 Dec 2026), in place of the approximated ones of the Key and Main Statistics.
MAPS.update({(topic, year, 'settlement'): {'t': table, 'n': [column], 'where': '^All households$'}
             for topic, column in (('population', '^All persons$'), ('households', '^All households$'), ('household-size', '^Average household size$'))
             for year, table in ((2011, 'CT0611NI'), (2021, 'CT0126'))})
NOTES = {
    **{(topic, year, 'settlement'): 'NISRA’s exact counts for the settlements.' for topic in ('population', 'households', 'household-size') for year in (2011, 2021)},
    ('minority-ethnic', 2011, 'dz'): 'NISRA matched the 2011 answers to the groups of 2021; the match may not be exact.',
}


@cached
def commissioned_table(table, sheet):
    """One sheet: a 'Name' column, then one column a count, indexed by area code (by name where the table has
    none). The outside row keeps its place, under ELSEWHERE."""
    book = openpyxl.load_workbook(f'{FETCHED}/{TABLES[table][0]}', read_only=True)
    rows = list(book[sheet].iter_rows(values_only=True))
    head = next(i for i, row in enumerate(rows) if words(row[0]) == 'Geography')
    header = [words(c) if c is not None else '' for c in rows[head]]
    first = rows[head + 1]
    category = next((i for i, name in enumerate(header) if name in ('Age', 'Occupation')), None)
    swapped = bool(CODE.match(str(first[0])))
    coded = swapped or re.search('code', header[1], re.I) is not None
    keep = [i for i in range(2 if coded else 1, len(header)) if header[i] and i != category]
    out = {}
    for row in rows[head + 1:]:
        if row[0] is None:
            break
        name, code = (words(row[0]), str(row[1]).strip()) if not swapped else (words(row[1]), str(row[0]).strip())
        if not coded:
            code = name
        if name == ELSEWHERE or code == OUTSIDE_SETTLEMENTS:
            code = ELSEWHERE
        assert code == ELSEWHERE or not coded or CODE.match(code), (table, sheet, row[:3])
        assert category is not None or code not in out, (table, code)
        counts_of = out.setdefault(code, {'Name': name})
        for i in keep:
            counts_of[header[i] if category is None else f'{header[i]}: {words(row[category])}'] = row[i]
    labels = list(next(iter(out.values())))
    assert all(list(row) == labels for row in out.values()), (table, sheet)
    frame = pd.DataFrame.from_dict(out, orient='index', columns=labels)
    for column in frame.columns[1:]:
        assert frame[column].map(lambda v: v == '*' or isinstance(v, (int, float))).all(), (table, column)
        frame[column] = pd.to_numeric(frame[column], errors='coerce')
    assert frame.columns.is_unique, (table, list(frame.columns))
    return frame


def columns_of(frame, patterns, total):
    """The columns the patterns name; `total` (or None) is never a category."""
    categories = [c for c in frame.columns[1:] if c != total]
    found = []
    for pattern in patterns:
        named = [c for c in categories if re.search(pattern.lstrip('!'), c)]
        assert len(named) == 1, (pattern, named, categories)
        found += [c for c in categories if c != named[0]] if pattern.startswith('!') else named
    assert len(set(found)) == len(found), found
    return found


def counts(spec):
    """(numerator, denominator) of a map's specification, the outside row included."""
    frame = commissioned_table(spec['t'], spec.get('s', spec['t']))
    if 'median' in spec:
        single = [c for c in frame.columns[1:] if re.match(spec['median'] + r'\d+\+? years?$', c)]
        assert len(single) > 80 and re.search(r'\d\+ years$', single[-1]), (spec, single)
        running = frame[single].cumsum(axis=1)
        return pd.Series(running.ge(running[single[-1]] / 2, axis=0).to_numpy().argmax(axis=1), index=frame.index), None
    total = None
    if spec.get('d'):
        named = [c for c in frame.columns[1:] if re.search(spec['d'], c)]
        assert len(named) == 1, (spec, named)
        total = named[0]
    numerator = frame[columns_of(frame, spec['n'], total)].sum(axis=1, skipna=False)
    if 'where' in spec:
        numerator = numerator.where(frame[columns_of(frame, [spec['where']], None)[0]].notna())
    if 'other' in spec:
        return numerator, numerator + frame[columns_of(frame, spec['other'], total)].sum(axis=1, skipna=False)
    return numerator, frame[total] if total else frame[list(frame.columns[1:])].sum(axis=1, skipna=False)


def commissioned_map(topic, year, area):
    """What build_ni_stats.figures() gives for a map of MAPS (its outside row apart), or None."""
    spec = MAPS.get((topic['slug'], year, area))
    if spec is None:
        return None
    numerator, denominator = counts(spec)
    outside = None
    if ELSEWHERE in numerator.index and 'median' not in spec and area != 'settlement':
        outside = {'n': numerator[ELSEWHERE], 'd': denominator[ELSEWHERE]}
    inside = settlements_drawn().index if area == 'settlement' else [code for code in numerator.index if code != ELSEWHERE]
    return {'n': numerator[inside], 'd': denominator[inside] if topic['unit'] == 'percent' else None, 'table': spec['t'], 'kind': 'commissioned',
            'outside': outside}


def commissioned_names(table, where=None):
    """Its areas' names; `where`, a column's name, keeps only those with a count in it."""
    frame = commissioned_table(table, table)
    return frame['Name'][(frame.index != ELSEWHERE) & (frame[where].notna() if where else True)]


def settlements_drawn():
    """The 527 settlements on the boundary map: those with 2011 counts. Another 25 have 2021 counts only."""
    return commissioned_names('CT0611NI', 'All persons')


@functools.lru_cache(maxsize=None)
def commissioned_title(table):
    """The table's own title: "CT0620NI: Ethnic group [notes 1, 2]" is "Ethnic group"."""
    book = openpyxl.load_workbook(f'{FETCHED}/{TABLES[table][0]}', read_only=True)
    sheet = next(name for name in book.sheetnames if name not in ('Cover_sheet', 'Notes'))
    first = next(row[0] for row in book[sheet].iter_rows(values_only=True) if row and row[0])
    return words(re.sub(r'^CT\d+(NI)?:? ', '', str(first)))
