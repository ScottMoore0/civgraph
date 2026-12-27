"""Northern Ireland census maps, 2001, 2011 and 2021: the CSVs, the part file and the checks.

  python -P scripts/ingest/census/build_ni_stats.py            (from the repository root)
      data/census/derived/ni-<census>-<file>-<area>.csv        counts, totals and percentages (not in git; served from R2)
      data/census/derived/ni-<period>-change-<area>.csv        changes between censuses
      (the maps added on 15 Dec 2026 are in files of their own, -2026-12-16- before the area, and the exact
      settlement counts in -2026-12-17-; the approximated counts stay in the files they were published in)
      data/database/data-entries/ni.json                       one entry a map
      scripts/ingest/census/ni-stats-checks.json               each CSV's rows, hash, sums and NISRA's own totals
  python -P scripts/ingest/census/build_ni_stats.py --values FILE
      every map's figures, pooled by topic and size of area: ni-stats-breaks.mjs fits the class limits to them
  python -P scripts/ingest/census/build_ni_stats.py --existing-breaks FILE
      also writes the class limits that the statistics in existing.json need, so that their years can be compared

The official files are named in ni_stats_sources.py, the topics in ni_stats_topics.py. Census 2021
counts are perturbed by NISRA (cell key perturbation), so tables differ by a few people and areas do
not sum exactly; 2001 small counts are adjusted too. Nothing here corrects that.
"""
import hashlib
import json
import math
import os
import re
import sys

import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ni_stats_sources import (COMMISSIONED_TABLES, LATER_TABLES, commissioned, flexible_table, key_statistics,  # noqa: E402
                              later_table, later_title, main_statistics, table_title, variable_title)
from ni_stats_commissioned import (NOTES, NO_FIGURE_DZ, NO_FIGURE_SETTLEMENT, TABLES, commissioned_map, commissioned_names,  # noqa: E402
                                   commissioned_title, settlements_drawn)
from ni_stats_topics import AWAITING_PLACE, TOPICS  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
DERIVED = 'data/census/derived'
PART = 'data/database/data-entries/ni.json'
EXISTING = 'data/database/data-entries/existing.json'
CHECKS = f'{HERE}/ni-stats-checks.json'
BREAKS = f'{HERE}/ni-stats-breaks.json'
LICENCE = {'name': 'Open Government Licence v3.0', 'short': 'OGL v3.0', 'url': 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/'}
SITE = 'https://www.nisra.gov.uk/'

# area: (boundary map, areaType, words in names, tile property, CSV column, areas, the size its class limits are shared at)
AREAS = {
    'lgd': ('lgd-2012', 'LGD 2014', 'LGD', 'LGDCode', 'GeographyCode', 11, 'district'),
    'dea': ('deas-2012', 'DEA 2014', 'DEA', 'FinalR_DEA', 'Geography', 80, 'dea'),
    'ward': ('wards-2012', 'Ward 2014', 'Ward 2014', 'WardCode', 'GeographyCode', 462, 'ward'),
    'settlement': ('settlements-2015', 'Settlement 2015', 'Settlement', 'Code', 'GeographyCode', None, 'settlement'),
    'sdz': ('sdz-2021', 'Super Data Zone 2021', 'Super Data Zone', 'SDZ2021_cd', 'GeographyCode', 850, 'middle'),
    'dz': ('dz-2021', 'Data Zone 2021', 'Data Zone', 'DZ2021_cd', 'GeographyCode', 3780, 'small'),
    'nra': ('nra', 'Neighbourhood Renewal Area', 'Neighbourhood Renewal Area', 'NRA', 'Geography', 36, 'nra'),
    'lgd1993': ('lgd-1993', 'LGD 1993', 'LGD 1993', 'LGD_CODE', 'GeographyCode', 26, 'district'),
    'ward1993': ('wards-1993', 'Ward 1993', 'Ward 1993', 'WARD93_ID', 'WARD93_ID', 582, 'ward'),
    'soa': ('soa-2011', 'Super Output Area 2011', 'Super Output Area', 'SOA_CODE', 'GeographyCode', 890, 'middle'),
    'sa': ('sa-2011', 'Small Area 2011', 'Small Area', 'SA2011', 'GeographyCode', 4537, 'small'),
    'oa': ('oa-2001', 'Output Area 2001', 'Output Area', 'OA_CODE', 'GeographyCode', 5022, 'small'),
}
YEAR_AREAS = {2021: ['lgd', 'dea', 'ward', 'settlement', 'sdz', 'dz', 'nra'],
              2011: ['lgd', 'dea', 'lgd1993', 'ward1993', 'settlement', 'soa', 'sa', 'ward', 'sdz', 'dz'],
              2001: ['lgd', 'dea', 'ward', 'lgd1993', 'ward1993', 'soa', 'oa']}
CHANGE_AREAS = {'2001–2011': ['ward1993'], '2011–2021': ['lgd', 'dea', 'ward', 'sdz', 'dz', 'settlement'], '2001–2021': ['lgd', 'dea', 'ward']}
# 2011 inside later boundaries, from NISRA's commissioned tables of 2024-25 (fetched 9-10 Dec 2026): the 2021
# Super Data Zones and Data Zones (CT0609NI, CT0610NI) and the 2014 wards (CT0125, CT0616NI). Only these.
LATER_AREAS = ('ward', 'sdz', 'dz')
LATER = {
    ('population', 'sdz'): ('CT0610NI', 'SDZ', '^All usual residents$'),
    ('population', 'dz'): ('CT0610NI', 'DZ', '^All usual residents$'),
    ('households', 'sdz'): ('CT0609NI', 'SDZ', '^All households$'),
    ('households', 'dz'): ('CT0609NI', 'DZ', '^All households$'),
    ('population', 'ward'): ('CT0125', 'CT0125', '^Census 2011$'),
}
LATER_RELIGION = {'religion-catholic': '^Catholic$', 'religion-presbyterian': '^Presbyterian Church in Ireland$',
                  'religion-church-of-ireland': '^Church of Ireland$', 'no-religion': '^No religion$'}
LATER_NOTES = {'sdz': 'NISRA’s 2011 count inside the 2021 Super Data Zones.', 'dz': 'NISRA’s 2011 count inside the 2021 Data Zones.',
               'ward': 'NISRA’s 2011 count inside the 2014 wards.'}
# Counts NISRA made for the boundaries themselves, not fitted to them: never marked as estimates.
EXACT_KINDS = ('exact', 'ct', 'commissioned')
# A CSV on R2 is never overwritten, so the maps added later go in files with the date of their batch.
BATCH = '2026-12-16'
BATCH_FILES = ('deprivation',)
EXACT_SETTLEMENTS = '2026-12-17'
ESTIMATES = {
    (2001, 'lgd'): 'Estimate: NISRA’s 2001 figures fitted to the 2014 boundaries.',
    (2001, 'dea'): 'Estimate: NISRA’s 2001 figures fitted to the 2014 boundaries.',
    (2011, 'lgd'): 'Estimate: NISRA’s 2011 figures for whole Small Areas, fitted to the 2014 boundaries.',
    (2011, 'dea'): 'Estimate: NISRA’s 2011 figures for whole Small Areas, fitted to the 2014 boundaries.',
    (2011, 'settlement'): 'Estimate: NISRA built the settlement figures from 100 m grid squares.',
    (2021, 'ward'): 'Estimate: NISRA built the ward figures from grid squares.',
    (2021, 'nra'): 'Estimate: NISRA built the figures for Neighbourhood Renewal Areas from grid squares.',
    (2021, 'settlement'): 'Estimate: NISRA built the settlement figures from Data Zones and grid squares.',
}
# Drawn on the two-sided ramp, in classes of ten.
CATHOLIC = ('religion-catholic', 'catholic-background')
# The 2001 DEA sheets NISRA has misaligned: their DEAs do not add up to their districts.
MISALIGNED = {'ks17', 'ks18', 'ks24'}
# The 1993 wards' key on the map (WARD93_ID) by census code. The map numbers the wards of a district in
# its own order, so the two were matched on the ground: the ward each 2001 Output Area lies in. All 582
# then have the same name in both (verify_ni_stats.py checks it).
with open(f'{HERE}/ni-stats-ward1993.json', encoding='utf-8') as ids:
    WARD93_IDS = json.load(ids)
KS_PAGES = {
    2001: {'demography': '1 2 4', 'ethnicity-identity-language-and-religion': '5 6 7 24', 'health': '8', 'labour-market': '9 11 14', 'travel-work': '15', 'qualifications': '13', 'housing': '16 17 18 19 20'},
    2011: {'demography': '10', 'ethnicity-identity-language-and-religion': '20 21', 'health': '30', 'housing-and-accommodation': '40', 'qualifications': '50', 'labour-market': '60 61', 'travel-work-or-study': '70'},
}
PHASES = {'a': 1, 'b': 1, 'd': 2, 'e': 2, 'g': 3, 'h': 3, 'i': 3, 'a24': 3, 'a26': 3, 'e01': 1, 'e02': 1}
QUESTIONNAIRE = ('nisra.gov.uk — Census 2021 Household Questionnaire (specimen)', f'{SITE}files/nisra/publications/2021-census-household-questionnaire.pdf')


def pick(frame, pattern):
    """The columns a pattern names: one, or for "!X" every category but X (never the total)."""
    columns = list(frame.columns[1:])
    found = [c for c in columns if re.search(pattern.lstrip('!'), c)]
    assert len(found) == 1, (pattern, found, columns)
    return [c for c in columns[1:] if c != found[0]] if pattern.startswith('!') else found


def add(frame, patterns):
    columns = [c for pattern in patterns for c in pick(frame, pattern)]
    assert len(set(columns)) == len(columns), columns
    return frame[columns].sum(axis=1, skipna=False)


def names_of(year, area):
    if area == 'nra':
        return commissioned_names('CT0066')
    if year == 2021 or (year == 2011 and area in LATER_AREAS):
        return main_statistics('a01', area)['Name']
    if year == 2001 and area == 'ward':
        return commissioned(2001, 'people', 'ward')['Name']
    if area in ('lgd', 'dea'):  # spelt as the map and the 2021 tables spell them
        return main_statistics('a01', area)['Name']
    return key_statistics(year, 'ks101ni' if year == 2011 else 'ks01', area)['Name']


def from_tables(read, spec):
    """(numerator, denominator) of a Key Statistics or Main Statistics source, or None."""
    frame = read(spec['t'])
    if frame is None:
        return None
    wanted = spec.get('d')
    if isinstance(wanted, tuple):
        other = read(wanted[0])
        if other is None:
            return None
        base = other[pick_first(other, wanted[1])]
    else:
        base = frame[pick(frame, wanted)[0] if wanted else frame.columns[1]]
    if 'less' in spec:
        other = read(spec['less'][0])
        if other is None:
            return None
        base = base - other[pick(other, spec['less'][1])[0]]
    return add(frame, spec['n']), base


def pick_first(frame, pattern):
    assert re.search(pattern, frame.columns[1]), (pattern, frame.columns[1])
    return frame.columns[1]


def median_age(table, area):
    """The age by which half the residents are counted, from the counts by single year of age."""
    frame = main_statistics(table, area)
    ages = [c for c in frame.columns if re.match(r'All usual residents: \d+\+? years?$', c)]
    assert len(ages) == 101, len(ages)
    running = frame[ages].cumsum(axis=1)
    return running.ge(running[ages[-1]] / 2, axis=0).to_numpy().argmax(axis=1), frame.index


def exact(topic, year, area):
    """NISRA's counts inside the 2014 boundaries, from the address records (commissioned tables)."""
    if year == 2021 or area not in ('lgd', 'dea', 'ward'):
        return None
    if topic['slug'] in ('population', 'age-65-plus'):
        frame = commissioned(year, 'people', area)
        return None if frame is None else (frame['People65' if topic['base'] else 'People'], frame['People'], COMMISSIONED_TABLES[year]['people'])
    if topic['slug'] in ('households', 'household-size'):
        frame = commissioned(year, 'households', area)
        column = 'Households' if topic['slug'] == 'households' else 'HouseholdSize'
        return None if frame is None or column not in frame else (frame[column], None, COMMISSIONED_TABLES[year]['households'])
    return None


def later(topic, year, area):
    """NISRA's 2011 counts inside the later boundaries (LATER), or None."""
    if year != 2011 or area not in LATER_AREAS:
        return None
    if (topic['slug'], area) in LATER:
        table, sheet, column = LATER[(topic['slug'], area)]
        frame = later_table(table, sheet)
        return {'n': frame[pick(frame, column)[0]], 'd': None, 'table': table, 'kind': 'ct'}
    if area == 'ward' and topic['slug'] in LATER_RELIGION:
        frame = later_table('CT0616NI', 'CT0616NI')
        return {'n': frame[pick(frame, LATER_RELIGION[topic['slug']])[0]], 'd': frame[list(frame.columns[1:])].sum(axis=1),
                'table': 'CT0616NI', 'kind': 'ct'}
    return None


def exact_wards_2021():
    """NISRA's exact 2021 ward counts (CT0125), beside the approximated ones of the Main Statistics."""
    frame = later_table('CT0125', 'CT0125')
    return {'n': frame[pick(frame, '^Census 2021$')[0]], 'd': None, 'table': 'CT0125', 'kind': 'ct'}


def figures(topic, year, area):
    """{'n', 'd', 'table', 'kind'} for a topic in a census at an area type ('ni' too), or None if NISRA has none."""
    return commissioned_map(topic, year, area) or published_figures(topic, year, area)


def published_figures(topic, year, area):
    """The same from everything but the commissioned tables of ni_stats_commissioned.py."""
    source = topic['sources'].get(year)
    if source is None or area == 'nra':
        return None
    known = exact(topic, year, area)
    if known:
        return {'n': known[0], 'd': known[1], 'table': known[2], 'kind': 'exact'}
    found = later(topic, year, area)
    if found:
        return found
    if year < 2021:
        if area in LATER_AREAS or (year == 2001 and area == 'dea' and source['t'] in MISALIGNED):
            return None
        found = from_tables(lambda table: key_statistics(year, table, area), source)
        return found and {'n': found[0], 'd': found[1], 'table': source['t'].upper(), 'kind': 'ks'}
    if 'median' in source:
        ages, index = median_age(source['median'], area)
        return {'n': pd.Series(ages, index=index), 'd': None, 'table': f"MS-{source['median'].upper()}", 'kind': 'ms'}
    if area in ('dea', 'sdz', 'dz') and not source.get('every'):
        wanted = source.get('dz', source.get('ftb')) if area == 'dz' else source.get('ftb')
        if wanted is None:
            return None
        dataset, variable, codes = wanted
        frame = flexible_table(dataset, variable, area)
        return {'n': frame[codes.split()].sum(axis=1), 'd': frame.sum(axis=1), 'table': f'Flexible Table Builder, {variable}', 'kind': 'ftb'}
    if 'ms' not in source:
        return None
    found = from_tables(lambda table: main_statistics(table, area), source['ms'])
    return {'n': found[0], 'd': found[1], 'table': f"MS-{source['ms']['t'].upper()}", 'kind': 'ms'}


def whole(series):
    assert ((series.dropna() % 1) == 0).all()
    return series.astype('Int64')


def percent(found):
    return (100 * found['n'] / found['d'].where(found['d'] > 0)).round(2)


def base_column(topic, found):
    return 'Population' if found['kind'] == 'exact' and topic['base'] else topic['base']


def batch(topic, *found, date=BATCH):
    """'-2026-12-16' where a map belongs in the files of that batch, else ''."""
    return f'-{date}' if topic['file'] in BATCH_FILES or any(f['kind'] == 'commissioned' for f in found) else ''


def start(year, area, names=None):
    names = names_of(year, area) if names is None else names
    frame = pd.DataFrame({'Geography': names, 'GeographyCode': names.index}, index=names.index)
    if area == 'nra':
        del frame['GeographyCode']  # NISRA gives these areas no code
    if area == 'ward1993':
        frame['WARD93_ID'] = [WARD93_IDS[code] for code in frame.index]
    expected = AREAS[area][5]
    assert expected is None or len(frame) == expected, (year, area, len(frame))
    return frame


def put(frame, column, series):
    """Add a column; areas must match one for one, and a column two topics share must hold the same figures."""
    missing = frame.index.symmetric_difference(series.index)
    assert not len(missing) or (len(frame) < 300 and not set(series.index) - set(frame.index)), (column, list(missing)[:5])
    series = series.reindex(frame.index)
    if column in frame:
        assert frame[column].equals(series), column
    else:
        frame[column] = series


def write(frame, name):
    os.makedirs(DERIVED, exist_ok=True)
    path = f'{DERIVED}/{name}.csv'
    frame.to_csv(path, index=False, lineterminator='\n', encoding='utf-8')
    with open(path, 'rb') as stream:
        content = stream.read()
    return path, {'rows': len(frame), 'bytes': len(content), 'sha256': hashlib.sha256(content).hexdigest()}


def national(topic, year, part):
    """NISRA's own Northern Ireland figure for a count (None if it has published none here)."""
    found = figures(topic, year, 'ni')
    if found is None:  # a table of the Neighbourhood Renewal Areas has the rest of the country in its last row
        found = commissioned_map(topic, year, 'nra')
        return None if found is None or found['outside'] is None else int(found[part].sum() + found['outside'][part])
    value = found[part].iloc[0]
    return None if pd.isna(value) else int(value)


def ks_url(year, table):
    number = re.match(r'ks(\d+)', table.lower())
    if number:
        for page, starts in KS_PAGES[year].items():
            if str(int(number[1]))[:2 if year == 2011 else 9] in starts.split():
                return f'{SITE}publications/{year}-census-key-statistics-tables-{page}'
        raise KeyError(table)
    return f'{SITE}system/files/statistics/census-{year}-{table.lower()}.xlsx'


def source_of(topic, year, found):
    table = found['table']
    if found['kind'] == 'ftb':
        return {'title': f"NISRA Census 2021, Flexible Table Builder ({variable_title(table.split(', ')[1])})", 'url': 'https://build.nisra.gov.uk/en/', 'licence': LICENCE}
    if found['kind'] == 'ms':
        number = table[3:].lower()
        phase = PHASES.get(number) or PHASES[number[0]]
        return {'title': f'NISRA Census 2021, Main Statistics Phase {phase}, {table} ({table_title(2021, number)})',
                'url': f'{SITE}publications/census-2021-main-statistics-for-northern-ireland-phase-{phase}', 'licence': LICENCE}
    if found['kind'] == 'commissioned':
        return {'title': f'NISRA Census {year}, commissioned table {table} ({commissioned_title(table)})',
                'url': f'{SITE}publications/{TABLES[table][1]}', 'licence': LICENCE}
    if found['kind'] == 'ct':
        return {'title': f'NISRA Census {year}, commissioned table {table} ({later_title(table)})',
                'url': f'{SITE}publications/{LATER_TABLES[table][1]}', 'licence': LICENCE}
    if found['kind'] == 'exact':
        page = '2001-census-headcount-and-household-estimates' if year == 2001 else '2011-census-population-and-household-estimates-district-electoral-areas-northern'
        what = 'households' if table in ('EXT20170927B', 'CT0168NI') else 'usual residents by broad age band and sex'
        return {'title': f'NISRA Census {year}, commissioned table {table} ({what}, 2014 boundaries)', 'url': f'{SITE}publications/{page}', 'licence': LICENCE}
    series = 'Key Statistics' if table.startswith('KS') else 'Univariate Statistics' if table.startswith('UV') else 'Quick Statistics'
    return {'title': f'NISRA Census {year}, {series}, {table} ({table_title(year, table.lower())})', 'url': ks_url(year, table), 'licence': LICENCE}


def bounds(values):
    low, high = float(values.min()), float(values.max())
    if low == high:
        high = low + 1
    digits = 0 if high - low > 20 else 1 if high - low > 2 else 2
    scale = 10 ** digits
    return [round(math.floor(low * scale) / scale, digits), round(math.ceil(high * scale) / scale, digits)]


def entry(topic, when, area, csv, value, columns, values, found_source, table, limits, estimate, notes, denominator=None):
    geography, area_type, words, join, key, _, _ = AREAS[area]
    change = isinstance(when, str)
    label = topic['label'] if not change else change_label(topic)
    slug = f"ni-{when.replace('–', '-') if change else when}-{topic['slug']}{'-change' if change else ''}-{area}"
    out = {
        'id': slug, 'type': 'data-entry', 'name': f"{label} ({'' if change else 'Census '}{when}, by {words})", 'slug': slug, 'category': 'data-population',
        'description': '', 'geography': geography, 'csv': csv, 'joinKey': join, 'csvKeyColumn': key, 'valueColumn': value,
        'ramp': 'change' if change else 'viridis', 'domain': bounds(values), 'logarithmic': False, 'tableColumns': columns,
        'keywords': ['census', *when.split('–')] if change else ['census', str(when)],
        'source': found_source,
    }
    out['keywords'] += ['nisra', 'data', topic['label'].lower(), words.lower()]
    if denominator:
        out['denominator'] = denominator
    if topic['slug'] in CATHOLIC and not change:
        out.update(ramp='protestant-catholic', domain=[0, 100])
        notes = [*notes, 'Blue towards 0%, green towards 100% Catholic; grey near half.']
    elif limits:
        out['breaks'] = limits
    if notes:
        out['legendNote'] = ' '.join(notes)
    if area == 'settlement' and not table.startswith('CT'):
        out['noFigureNote'] = f'Settlements with no figure in the {when} tables are outlined, not shaded.'
    elif area == 'settlement' and values.isna().any():
        out['noFigureNote'] = NO_FIGURE_SETTLEMENT
    if change:
        out['valueLabel'] = CHANGE_UNITS.get(topic['unit'], 'Change') if topic['unit'] != 'ratio' else 'People per household'
    elif when == 2021 and topic['question']:
        out['references'] = [{'label': QUESTIONNAIRE[0], 'url': QUESTIONNAIRE[1], 'note': topic['question']}]
    out.update({'topic': topic['slug'] + ('-change' if change else ''), 'topicLabel': label, 'theme': topic['theme']})
    out['period' if change else 'year'] = when
    out.update({'areaType': area_type, 'jurisdiction': 'ni', 'provider': 'NISRA', 'table': table, 'unit': 'change' if change else topic['unit']})
    if estimate:
        out['estimate'] = True
    if topic['slug'] in AWAITING_PLACE:
        out['hidden'] = True
    return out


CHANGE_UNITS = {'percent': 'Percentage points', 'count': 'Change (%)'}


def change_label(topic):
    """"Change: households with no car or van", "Change, religion: Catholic"."""
    label = topic['label']
    text = label if re.match('(Catholic|Protestant|Irish|British)', label) else label[0].lower() + label[1:]
    return f"Change{',' if ': ' in text else ':'} {text}"


def change_figures(topic, period, area):
    """(value, columns to write, value column) for a change map, or None."""
    before, after = (int(year) for year in period.split('–'))
    # Settlements: only where both censuses have exact counts.
    a, b = ((commissioned_map if area == 'settlement' else figures)(topic, year, area) for year in (before, after))
    if a is None or b is None:
        return None
    if (period, area, topic['slug']) == ('2011–2021', 'ward', 'population'):
        b = exact_wards_2021()  # 2011 is CT0125's too; 2001–2021 keeps the Main Statistics figure it was published with
    column = topic['column']
    if topic['unit'] == 'percent':
        first, second = percent(a), percent(b)
        value = (100 * b['n'] / b['d'] - 100 * a['n'] / a['d']).round(2)
        columns = {f'{column}_{before}_pct': first, f'{column}_{after}_pct': second, f'{column}_change': value}
    elif topic['unit'] == 'count':
        value = (100 * (b['n'] / a['n'].where(a['n'] > 0) - 1)).round(2)  # no rate of change from nobody
        columns = {f'{column}_{before}': whole(a['n']), f'{column}_{after}': whole(b['n']), f'{column}_change_pct': value}
    else:
        value = (b['n'] - a['n']).round(2)
        columns = {f'{column}_{before}': a['n'].round(2), f'{column}_{after}': b['n'].round(2), f'{column}_change': value}
    return value, columns, list(columns)[-1], (a, b)


def keep(frames, sums, topic, year, area):
    """The approximated counts that exact ones replace on the map: still in the file they were published in, which
    is never overwritten on R2 and has the other maps' columns."""
    found, column = published_figures(topic, year, area), topic['column']
    csv = f"ni-{year}-{topic['file']}-{area}"
    counted = topic['unit'] == 'count'
    put(frames.setdefault(csv, start(year, area)), column, whole(found['n']) if counted else found['n'].round(2))
    if counted:
        sums.setdefault(csv, {})[column] = [int(found['n'].sum()), national(topic, year, 'n')]


def build(limits):
    """Every CSV, entry, check and pool of values (a pool shares one set of class limits)."""
    entries, checks, pools = [], {}, {}
    with open(EXISTING, encoding='utf-8') as stream:
        existing = json.load(stream)['dataEntries']
    published = {(e['topic'], e.get('year'), e['areaType']) for e in existing}
    # A topic has one set of class limits at an area type, so a statistic that existing.json already has
    # there decides: ours are given there only once existing.json holds them (wanted lists them, by id).
    settled = {(e['topic'], e['areaType']): e.get('breaks') for e in existing}
    wanted = {}

    def pool(topic, area, values, change=False):
        # A count is compared only within one area type; a share also with the other areas of that size.
        # Changes by district are fitted with those by DEA: 11 figures are too few.
        size = AREAS['dea' if area == 'lgd' else area][1] if change else AREAS[area][1] if topic['unit'] == 'count' else AREAS[area][6]
        key = f"{topic['slug']}{'-change' if change else ''}|{size}"
        kind = 'change' if change else topic['unit']
        pools.setdefault(key, {'unit': kind, 'values': []})['values'] += [float(v) for v in values.dropna()]
        ours, pair = limits.get(key), (topic['slug'], AREAS[area][1])
        if change or pair not in settled:
            return ours
        if topic['slug'] not in CATHOLIC:
            wanted.update({e['id']: ours for e in existing if (e['topic'], e['areaType']) == pair})
        return settled[pair]

    for year, areas in YEAR_AREAS.items():
        for area in areas:
            frames, sums = {}, {}
            for topic in TOPICS:
                found = figures(topic, year, area)
                if found is None:
                    continue
                file, column = topic['file'], topic['column']
                if area == 'settlement' and found['kind'] == 'commissioned':
                    keep(frames, sums, topic, year, area)
                csv = f"ni-{year}-{file}{batch(topic, found, date=EXACT_SETTLEMENTS if area == 'settlement' else BATCH)}-{area}"
                frame = frames.setdefault(csv, start(year, area, settlements_drawn() if area == 'settlement' and found['kind'] == 'commissioned' else None))
                total = sums.setdefault(csv, {})
                if topic['unit'] == 'percent':
                    base = base_column(topic, found)
                    put(frame, base, whole(found['d']))
                    put(frame, column, whole(found['n']))
                    values = percent(found)
                    value = f'{column}_pct'
                    put(frame, value, values)
                    columns, denominator = ['Geography', base, column, value], {'column': base, 'label': topic['of']}
                    outside = found.get('outside') or {'n': 0, 'd': 0}
                    total.setdefault(base, [int(found['d'].sum() + outside['d']), national(topic, year, 'd')])
                    total[column] = [int(found['n'].sum() + outside['n']), national(topic, year, 'n')]
                else:
                    values = found['n'] if topic['unit'] in ('count', 'years') else found['n'].round(2)
                    put(frame, column, whole(values) if topic['unit'] in ('count', 'years') else values)
                    value, columns, denominator = column, ['Geography', column], None
                    if topic['unit'] == 'count':
                        total[column] = [int(found['n'].sum() + (found.get('outside') or {'n': 0})['n']), national(topic, year, 'n')]
                shared = pool(topic, area, values)
                if (topic['slug'], year, AREAS[area][1]) in published:
                    continue
                estimate = ESTIMATES.get((year, area)) if found['kind'] not in EXACT_KINDS or area == 'nra' else None
                inside = LATER_NOTES.get(area) if found['kind'] in ('ct', 'commissioned') and year == 2011 else None
                notes = [note for note in (topic['notes'].get((year, area), topic['notes'].get(year)), NOTES.get((topic['slug'], year, area)), inside, estimate) if note]
                entries.append(entry(topic, year, area, f'{DERIVED}/{csv}.csv', value, columns, values, source_of(topic, year, found),
                                     found['table'], shared, bool(estimate), notes, denominator))
                if found['kind'] == 'commissioned' and area == 'dz' and values.isna().any():
                    entries[-1]['noFigureNote'] = NO_FIGURE_DZ
            for csv, frame in frames.items():
                path, facts = write(frame, csv)
                checks[path] = {**facts, 'sums': sums[csv]}

    for period, areas in CHANGE_AREAS.items():
        before = int(period[:4])
        for area in areas:
            frames = {}
            for topic in TOPICS:
                found = change_figures(topic, period, area) if period in topic['match'] else None
                if found is None:
                    continue
                values, columns, value, pair = found
                csv = f"ni-{period.replace('–', '-')}-change{batch(topic, *pair)}-{area}"
                frame = frames.setdefault(csv, start(before if area == 'ward1993' else 2021, area, settlements_drawn() if area == 'settlement' else None))
                for name, series in columns.items():
                    put(frame, name, series)
                shared = pool(topic, area, values, True)
                ends = [ESTIMATES.get((int(year), area)) for year, part in zip((period[:4], period[-4:]), pair) if part['kind'] not in EXACT_KINDS]
                ends = [note for note in ends if note] if area != 'ward1993' else []
                estimate = bool(ends)
                notes = ['Percentage points.'] if topic['unit'] == 'percent' else []
                notes += [topic['notes'][year] for year in (before,) if topic['notes'].get(year)]
                notes += [NOTES[(topic['slug'], before, area)]] if (topic['slug'], before, area) in NOTES else []
                notes += ends
                tables = ' and '.join(dict.fromkeys(f['table'] for f in pair))
                title = f"NISRA Census {period[:4]}, {pair[0]['table']}, and Census {period[-4:]}, {pair[1]['table']}"
                source = {'title': title, 'url': source_of(topic, int(period[-4:]), pair[1])['url'], 'licence': LICENCE}
                entries.append(entry(topic, period, area, f'{DERIVED}/{csv}.csv', value, ['Geography', *columns], values, source, tables, shared, estimate, notes))
                if topic['unit'] == 'count' and area != 'settlement' and values.isna().any():
                    entries[-1]['noFigureNote'] = f'No rate of change where the {before} count is 0.'
                if pair[0]['kind'] == 'commissioned' and area == 'dz' and values.isna().any():
                    entries[-1]['noFigureNote'] = NO_FIGURE_DZ
            for csv, frame in frames.items():
                path, facts = write(frame, csv)
                checks[path] = {**facts, 'sums': {}}
    return entries, checks, pools, wanted


def dump(path, value):
    with open(path, 'w', encoding='utf-8', newline='\n') as stream:
        stream.write(value)


def main():
    if '--values' in sys.argv:
        _, _, pools, _ = build({})
        dump(sys.argv[sys.argv.index('--values') + 1], json.dumps(pools))
        return
    with open(BREAKS, encoding='utf-8') as stream:
        limits = json.load(stream)
    entries, checks, pools, wanted = build(limits)
    assert set(pools) == set(limits), set(pools) ^ set(limits)
    if '--existing-breaks' in sys.argv:
        dump(sys.argv[sys.argv.index('--existing-breaks') + 1], json.dumps(wanted, indent=1) + '\n')
    os.makedirs(os.path.dirname(PART), exist_ok=True)
    dump(PART, json.dumps({'dataEntries': entries}, ensure_ascii=False, indent=1) + '\n')
    dump(CHECKS, '{\n' + ',\n'.join(f'{json.dumps(k)}: {json.dumps(v)}' for k, v in checks.items()) + '\n}\n')
    print(f"{len(entries)} maps of {len({e['topic'] for e in entries})} topics; {len(checks)} CSVs, {sum(c['bytes'] for c in checks.values()) / 1e6:.1f} MB")


if __name__ == '__main__':
    main()
