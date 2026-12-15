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
NO_FIGURE_SETTLEMENT = 'Outlined: fewer than 50 usual residents and fewer than 20 households in either census, so NISRA gives no figure.'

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
}

HOUSEHOLDS = '^All households$'
DEPRIVED = {
    'deprived-any': ('CT0624NI', ['deprived in 1 dimension$', 'deprived in 2 dimensions$', 'deprived in 3 dimensions$', 'deprived in 4 dimensions$']),
    'deprived-education': ('CT0625NI', ['^Deprived in the education dimension$']),
    'deprived-employment': ('CT0626NI', ['^Deprived in the employment dimension$']),
    'deprived-health': ('CT0627NI', ['^Deprived in the health and disability dimension$']),
    'deprived-housing': ('CT0628NI', ['^Deprived in the housing dimension$']),
}

# (topic, census, area type): {'t': table, 's': sheet (else the table's own name), 'n': columns, 'd': column or None}
MAPS = {
    ('minority-ethnic', 2011, 'dz'): {'t': 'CT0620NI', 'n': ['!^White$'], 'd': '^All usual residents$'},
    **{(topic, 2011, 'dz'): {'t': table, 'n': columns, 'd': HOUSEHOLDS} for topic, (table, columns) in DEPRIVED.items()},
}
# Counts used only for the change between two censuses: the maps of each census keep the figures they were published with.
CHANGES = {}
NOTES = {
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
    swapped = bool(CODE.match(str(first[0])))
    coded = swapped or re.search('code', header[1], re.I) is not None
    keep = [i for i in range(2 if coded else 1, len(header)) if header[i]]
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
        assert code not in out, (table, code)
        out[code] = [name] + [row[i] for i in keep]
    frame = pd.DataFrame.from_dict(out, orient='index', columns=['Name'] + [header[i] for i in keep])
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
    total = None
    if spec.get('d'):
        named = [c for c in frame.columns[1:] if re.search(spec['d'], c)]
        assert len(named) == 1, (spec, named)
        total = named[0]
    numerator = frame[columns_of(frame, spec['n'], total)].sum(axis=1, skipna=False)
    return numerator, frame[total] if total else frame[list(frame.columns[1:])].sum(axis=1, skipna=False)


def commissioned_map(topic, year, area, maps=None):
    """What build_ni_stats.figures() gives for a map of MAPS (its outside row apart), or None."""
    spec = (MAPS if maps is None else maps).get((topic['slug'], year, area))
    if spec is None:
        return None
    numerator, denominator = counts(spec)
    outside = None
    if ELSEWHERE in numerator.index:
        outside = {'n': numerator[ELSEWHERE], 'd': denominator[ELSEWHERE]}
    inside = [code for code in numerator.index if code != ELSEWHERE]
    return {'n': numerator[inside], 'd': denominator[inside] if topic['unit'] == 'percent' else None, 'table': spec['t'], 'kind': 'commissioned',
            'outside': outside}


@functools.lru_cache(maxsize=None)
def commissioned_title(table):
    """The table's own title: "CT0620NI: Ethnic group [notes 1, 2]" is "Ethnic group"."""
    book = openpyxl.load_workbook(f'{FETCHED}/{TABLES[table][0]}', read_only=True)
    sheet = next(name for name in book.sheetnames if name not in ('Cover_sheet', 'Notes'))
    first = next(row[0] for row in book[sheet].iter_rows(values_only=True) if row and row[0])
    return words(re.sub(r'^CT\d+(NI)?:? ', '', str(first)))
