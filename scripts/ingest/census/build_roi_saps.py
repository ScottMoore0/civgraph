#!/usr/bin/env python3
"""Census of Ireland 2011, 2016 and 2022 statistics by county, Local Electoral Area, Electoral
Division and Small Area: the CSV files and the part file data/database/data-entries/roi.json.

Figures: the CSO's Small Area Population Statistics (SAPS), CC BY 4.0, held in
the --reports folder (the file names are in SAPS below). The topics, with the columns each one
adds up, are in roi-saps-topics.json. Area names, and the checks, come from the CSO PxStat mirror.

A percentage is of the people or households who answered; "not stated" is left out of it and
given in its own column. Nothing is estimated: a figure is the CSO's, or a sum of the CSO's.

Boundaries (DRAWN below; every code was matched to the property the map's tiles carry):
- 2022: the councils of 2019, the CSO's own LEAs (build_roi_lea_cso_2022.py), EDs and Small Areas of 2022.
- 2016: the councils and LEAs of 2014. The 3,409 EDs are those of 2011. The CSO only split and joined
  Small Areas between 2011 and 2016, so 2016 is drawn on the 2011 map (small_area_units).
- 2011: the councils and LEAs of 2008, the EDs and Small Areas of 2011.
A change map compares only areas that are the same in both censuses (change_bases); the rest are blank.

Run:  python scripts/ingest/census/build_roi_saps.py
Writes: <out>/data/census/derived/roi/*.csv (R2 serves them: data/census/ is not in git),
        data/database/data-entries/roi.json, scripts/ingest/census/roi-saps-report.json
"""
import argparse
import hashlib
import json
import math
import os
import re
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from hist_census_paths import MAPS

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
YEARS = ['2011', '2016', '2022']
CSV_DIR = 'data/census/derived/roi'
SAPS = {
    ('2022', 'county'): 'SAPS_2022_county_270923-db6151c698.csv',
    ('2022', 'lea'): 'SAPS_2022_CSOLEA270923-0f75e1991d.csv',
    ('2022', 'ed'): 'SAPS_2022_CSOED3270923-6b5aaecc8e.csv',
    ('2022', 'sa'): 'SAPS_2022_Small_Area_UR_171024-a225c7ac1a.csv',
    ('2016', 'county'): 'SAPS2016_CTY31-7331cf9114.csv',
    ('2016', 'lea'): 'SAPS2016_LEA2014-8c83028765.csv',
    ('2016', 'lea2019'): 'SAPS2016_LEA_2019-c308d41650.csv',
    ('2016', 'ed'): 'SAPS2016_ED3409-4d13c51f54.csv',
    ('2016', 'sa'): 'SAPS2016_SA2017-9b1e464819.csv',
    ('2011', 'county'): 'AllThemesTablesCTY-60993ec77d.csv',
    ('2011', 'lea'): 'AllThemesTablesLEA-2b5904c180.csv',
    ('2011', 'ed'): 'AllThemesTablesED-e557c2c083.csv',
    ('2011', 'sa'): 'AllThemesTablesSA-5a16cfa97b.csv',
}
PUBLISHED_POPULATION = {'2011': 4588252, '2016': 4761865, '2022': 5149139}
# What each table is drawn on: the boundary map, its tile property and the area type shown.
ED_PARTS = [{'geography': f'eds-{p}-2022'} for p in ('connacht', 'leinster', 'munster', 'ulster')]
DRAWN = {
    ('2022', 'county'): ('local-authorities-2024', 'BDY_ID', 'County or city 2019', 'county or city'),
    ('2022', 'lea'): ('roi-lea-cso-2022', 'LEA_GUID', 'CSO Local Electoral Area 2022', 'Local Electoral Area'),
    ('2022', 'ed'): ('eds-2022', 'ED_GUID', 'CSO Electoral Division 2022', 'Electoral Division'),
    ('2022', 'sa'): ('roi-small-areas-2022', 'SA_GUID_2022', 'CSO Small Area 2022', 'Small Area'),
    ('2016', 'county'): ('local-authorities-2014', 'GUID', 'County or city 2014', 'county or city'),
    ('2016', 'lea'): ('roi-lea-2014', 'GUID', 'Local Electoral Area 2014', 'Local Electoral Area'),
    ('2016', 'ed'): ('eds-census-2011', 'CSOED', 'Electoral Division 2011', 'Electoral Division'),
    ('2016', 'sa'): ('roi-small-areas-2011', 'SMALL_AREA', 'CSO Small Area 2011', 'Small Area'),
    ('2011', 'county'): ('local-authorities-2008', 'GEOGID', 'County or city 2008', 'county or city'),
    ('2011', 'lea'): ('roi-lea-2008', 'LEA_ID_CHA', 'Local Electoral Area 2008', 'Local Electoral Area'),
    ('2011', 'ed'): ('eds-census-2011', 'CSOED', 'Electoral Division 2011', 'Electoral Division'),
    ('2011', 'sa'): ('roi-small-areas-2011', 'SMALL_AREA', 'CSO Small Area 2011', 'Small Area'),
}
# The two Roscommon EDs named Creeve: the 2016 tables give 30034 and 30084 the other way round from
# the 2011 map (the Small Areas inside them, 197047001 and 197046001, and the 2022 map show it).
CREEVE = {'30034': '30084', '30084': '30034'}
# 2011 Small Area 267106017 (Malahide) was cut in two between its neighbours before 2016.
NO_2016_AREA = {'267106017'}
MERGED_2014 = {'limerick': ['Limerick City', 'Limerick County'], 'waterford': ['Waterford City', 'Waterford County'],
               'tipperary': ['North Tipperary', 'South Tipperary']}
CC_BY = {'name': 'Creative Commons Attribution 4.0 International', 'short': 'CC BY 4.0',
         'url': 'https://creativecommons.org/licenses/by/4.0/'}
URLS = {'2011': 'https://www.cso.ie/en/census/census2011smallareapopulationstatisticssaps/',
        '2016': 'https://www.cso.ie/en/census/census2016reports/census2016smallareapopulationstatistics/',
        '2022': 'https://www.cso.ie/en/census/census2022/census2022smallareapopulationstatistics/'}


# ---------------------------------------------------------------- pure helpers
def small_area_units(labels_2011, labels_2016):
    """The smallest areas made of whole Small Areas in both years. The CSO's labels say what it did:
    "A/B" joins A and B, "A/01" and "A/02" split A. Returns [(2011 labels, 2016 labels)]."""
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def codes(label):
        return sorted(t for t in label.split('/') if len(t) > 3)

    for label in [*labels_2011, *labels_2016]:
        first, *rest = codes(label)
        for code in rest:
            parent[find(code)] = find(first)
    units = {}
    for side, labels in enumerate((labels_2011, labels_2016)):
        for label in labels:
            units.setdefault(find(codes(label)[0]), ([], []))[side].append(label)
    return list(units.values())


def nice_step(x):
    power = 10 ** math.floor(math.log10(x))
    return next(m * power for m in (1, 2, 5, 10) if x <= m * power * 1.0001)


def change_limits(values):
    """Up to five evenly spaced round limits over the middle of the figures, one of them zero."""
    v = np.asarray(values, dtype=float)
    v = v[np.isfinite(v)]
    low, high = np.quantile(v, [0.08, 0.92])
    for step in (0.2, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100):
        limits = {tidy(k * step) for k in range(math.ceil(low / step), math.floor(high / step) + 1)} | {0}
        limits = sorted(x for x in limits if v.min() < x <= v.max())
        if len(limits) <= 5:
            return limits
    raise ValueError('changes too large to class')


def class_limits(values, skewed=False):
    """Up to five limits (six classes) that split the areas roughly evenly, at round numbers. Where
    many areas have none, they get a class of their own (under 0.1)."""
    v = np.sort(np.asarray(values, dtype=float))
    v = v[np.isfinite(v)]
    if not skewed and (v < 0.1).mean() > 1 / 6:
        some = v[v >= 0.1]
        return sorted({0.1, *(tidy(round_sig(float(np.quantile(some, q)))) for q in (0.25, 0.5, 0.75, 0.92))})
    marks = [float(np.quantile(v, q)) for q in (1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6)]
    if skewed or (marks[0] > 0 and marks[-1] / marks[0] > 12):
        limits = [round_sig(m) for m in marks if m > 0]
    else:
        step = nice_step(max((marks[-1] - marks[0]) / 14, 0.01))
        limits = [round(m / step) * step for m in marks]
    return sorted({tidy(x) for x in limits if x > v[0]})


def round_sig(x):
    power = 10 ** math.floor(math.log10(x))
    return min((1, 1.5, 2, 3, 4, 5, 6, 8, 10), key=lambda m: abs(m - x / power)) * power


def tidy(x):
    x = float(f'{x:.10g}')
    return int(x) if x == int(x) else x


# ---------------------------------------------------------------- reading
class Inputs:
    def __init__(self, args):
        self.reports, self.pxstat = Path(args.reports), Path(args.pxstat)
        self.maps, self.extra = Path(args.maps), Path(args.boundaries)

    def saps(self, year, area):
        frame = pd.read_csv(self.reports / SAPS[(year, area)], dtype=str, encoding='utf-8-sig' if year == '2011' else 'latin-1')
        key = 'GEOGID' if year == '2011' else 'GUID'
        frame = frame[frame[key] != 'IE0']
        data = {c: pd.to_numeric(frame[c].str.replace(',', '').str.strip()) for c in frame if re.match(r'T\d', c)}
        # By LEA of 2019 the CSO gives only the population of 30 LEAs, all of Cork among them.
        blank = any(s.isna().any() for s in data.values())
        assert blank == (area == 'lea2019'), (year, area, 'a blank figure')
        out = pd.DataFrame(data)
        out.index = frame[key]
        out['GEOGID'], out['GEOGDESC'] = frame.GEOGID.values, frame.GEOGDESC.values
        if '2011' != year and 'T1_1AGETF' not in out:
            raise KeyError('T1_1AGETF')
        return out

    def cube(self, code):
        return json.loads((self.pxstat / code[:3] / f'{code}.json').read_text(encoding='utf-8'))

    def names(self, code):
        cube = self.cube(code)
        dim = max(cube['id'], key=lambda k: len(cube['dimension'][k]['category']['index']))
        cat = cube['dimension'][dim]['category']
        return {i: cat['label'][i] for i in cat['index']}

    def layer(self, name, geometry=True):
        path = self.maps / name if (self.maps / name).exists() else self.extra / Path(name).name
        if not geometry:
            return gpd.read_file(path, ignore_geometry=True)
        frame = gpd.read_file(path).to_crs(2157)
        frame['geometry'] = shapely.make_valid(frame.geometry.values)
        frame['km2'] = frame.area / 1e6
        return frame


def load(inputs, report):
    """{(year, area): DataFrame of SAPS columns, indexed by the map's key, with Name and km2}"""
    out = {}
    sa22 = inputs.layer('local-government/ROI_Small_Areas_2022.fgb')
    sa11 = inputs.layer('local-government/ROI_Small_Areas_2011.fgb')
    ed11 = inputs.layer('electoral-divisions/ROI_EDs_Census_2011.fgb')
    la14 = inputs.layer('local-government/ROI_Local_Authorities_2014.fgb')
    la08 = inputs.layer('local-government/ROI_Local_Authorities_2008.fgb', False)

    # 2022: every area is made of whole Small Areas.
    s = inputs.saps('2022', 'sa')
    s['km2'] = sa22.set_index('SA_GUID_2022').km2
    s['Name'] = s.GEOGDESC
    s['ED'] = sa22.set_index('SA_GUID_2022').ED_GUID
    ed_names = inputs.names('SAP2022T12T1ED')
    s['ElectoralDivision'] = s.ED.map(ed_names)
    out[('2022', 'sa')] = s
    e = inputs.saps('2022', 'ed')
    e['km2'], e['Name'] = s.groupby('ED').km2.sum(), e.index.map(ed_names)
    assert agree(s.groupby('ED').T1_1AGETT.sum(), e.T1_1AGETT)
    out[('2022', 'ed')] = e
    lea = inputs.saps('2022', 'lea')
    lea['Name'] = lea.index.map(inputs.names('SAP2022T12T1LEA22'))
    lookup = lea_guids(sa22, s, lea)
    s['LEA'] = lookup
    lea['km2'] = s.groupby('LEA').km2.sum()
    out[('2022', 'lea')] = lea
    c = inputs.saps('2022', 'county')
    c['Name'] = c.index.map(inputs.names('SAP2016T12T1CTY'))  # the same codes, shorter names
    short = {council_key(n): g for g, n in c.Name.items()}
    lea['County'] = [short[council_key(n.rsplit(', ', 1)[1])] for n in lea.Name]
    assert agree(lea.groupby('County').T1_1AGETT.sum(), c.T1_1AGETT), 'LEAs of 2022 do not add up to their counties'
    c['km2'] = lea.groupby('County').km2.sum()
    bdy = la14.set_index('GUID').CC_ID.astype(str)
    c['GUID'] = c.index
    out[('2022', 'county')] = c.set_index(c.index.map(bdy))

    # 2016: the 31 counties and cities, the LEAs of 2014, and the EDs and Small Areas of 2011.
    c = inputs.saps('2016', 'county')
    names = inputs.names('SAP2016T12T1CTY')
    by_name = {council_key(n): g for g, n in names.items()}
    c.index = [by_name[council_key(n)] for n in c.GEOGDESC]
    c['Name'], c['km2'] = c.index.map(names), la14.set_index('GUID').km2
    out[('2016', 'county')] = c
    lea = inputs.saps('2016', 'lea')
    lea['km2'] = inputs.layer('local-government/ROI_LEA_2014.fgb').set_index('GUID').km2
    lea['Name'] = lea.index.map(inputs.names('SAP2016T12T1LEA14'))
    out[('2016', 'lea')] = lea
    lea19 = inputs.saps('2016', 'lea2019')
    lea19['Name'] = lea19.index.map(inputs.names('SAP2016T12T1LEA19'))
    out[('2016', 'lea2019')] = lea19
    names = inputs.names('SAP2016T12T1ED')
    ed_names11 = {n.rsplit(', ', 1)[1]: n.rsplit(', ', 1)[0].replace('Co.', 'Co. ') for n in names.values()}
    e = inputs.saps('2016', 'ed')
    e['GUID'] = [hyphens(g) for g in e.index]
    e.index = [CREEVE.get(g, g) for g in e.GEOGID.str.removeprefix('ED3409_')]
    e['Name'], e['km2'] = e.index.map(ed_names11), ed11.set_index('CSOED').km2
    out[('2016', 'ed')] = e

    # 2011
    c = inputs.saps('2011', 'county')
    c['Name'], c['km2'] = c.index.map(inputs.names('SAP2011T12T1CTY')), la08.set_index('GEOGID').LAND_AREA
    out[('2011', 'county')] = c
    lea = inputs.saps('2011', 'lea')
    lea.index = lea.index.str[1:]
    lea['Name'] = lea.index.map({k[-3:]: v for k, v in inputs.names('SAP2011T12T1LEA08').items()})
    lea['km2'] = inputs.layer('local-government/ROI_LEA_2008-lod1.fgb', False).set_index('LEA_ID_CHA').AREA_SQ_KM
    out[('2011', 'lea')] = lea
    e = inputs.saps('2011', 'ed')
    e.index = e.index.str[1:]
    e['Name'], e['km2'] = e.index.map(ed_names11), ed11.set_index('CSOED').km2
    out[('2011', 'ed')] = e
    s = inputs.saps('2011', 'sa')
    s.index = pd.Index(s.GEOGDESC)
    s['Name'], s['km2'] = s.index, sa11.set_index('SMALL_AREA').km2
    s['ElectoralDivision'] = sa11.set_index('SMALL_AREA').CSOED.map(ed_names11)
    out[('2011', 'sa')] = s

    # The Small Areas of 2016 on the 2011 map: each 2011 area takes the figure of the smallest area
    # made of whole Small Areas in both years. `both` holds the 2011 figures of the same areas.
    s16 = inputs.saps('2016', 'sa')
    s16.index = s16.GEOGID.str.removeprefix('SA2017_')
    figures = [k for k in s16 if re.match(r'T\d', k)]
    units = [u for u in small_area_units(list(s.index), list(s16.index)) if u[0] and u[1]]
    rows, before = {}, {}
    figures11 = [k for k in s if re.match(r'T\d', k)]
    unit_of = {a: i for i, u in enumerate(units) for a in u[0]}
    code16 = {a: i for i, u in enumerate(units) for a in u[1]}
    sum16 = s16[figures].groupby(s16.index.map(code16)).sum()
    sum11 = s[figures11].groupby(s.index.map(unit_of)).sum()
    km2 = s.km2.groupby(s.index.map(unit_of)).sum()
    index = [a for a in s.index if a in unit_of]
    at = [unit_of[a] for a in index]
    rows = sum16.loc[at].set_axis(index)
    before = sum11.loc[at].set_axis(index)
    rows['km2'], rows['Name'] = km2.loc[at].values, index
    rows['ElectoralDivision'] = s.ElectoralDivision
    rows['Areas2016'] = [' + '.join(units[i][1]) for i in at]
    joined = sum(len(units[i][0]) > 1 for i in at)
    rows['Joined'] = [len(units[i][0]) > 1 for i in at]
    out[('2016', 'sa')], out[('2011', 'sa-units')] = rows, before
    lost = [a for a in s.index if a not in unit_of]
    assert set(lost) == NO_2016_AREA, lost
    missing16 = [a for a in s16.index if a not in code16]
    report['smallAreas2016'] = {'published': len(s16), 'map2011': len(s), 'sameInBoth': sum(len(u[0]) == len(u[1]) == 1 for u in units),
                                'mapAreasSharingAFigure': joined, 'mapAreasWithNoFigure': lost, 'publishedNotDrawn': missing16,
                                'peopleNotDrawn': int(s16.loc[missing16, 'T1_1AGETT'].sum())}
    s16['km2'] = np.nan
    out[('2016', 'sa-published')] = s16
    return out


def agree(a, b):
    return sorted(a.index) == sorted(b.index) and bool((a.reindex(b.index) == b).all())


def hyphens(guid):
    g = guid.lower()
    return g if '-' in g else '-'.join((g[:8], g[8:12], g[12:16], g[16:20], g[20:]))


def council_key(name):
    """One key a council: "Cork County Council", "Cork County" and "Cork" -> cork; "Cork City" -> corkcity."""
    n = re.sub(r'city (and|&) county|county|council', '', name.lower().replace('ú', 'u'))
    return re.sub('[^a-z]', '', n)


def lea_guids(sa22, figures, lea):
    """{Small Area: CSO LEA of 2022}. The Small Area map names each area's LEA; Athlone is the name of
    two, told apart by county. Proved by population: every LEA's Small Areas add up to its figure."""
    m = sa22.set_index('SA_GUID_2022')
    flat = lambda t: re.sub('[^A-Z]', '', t.upper())  # noqa: E731
    key = pd.Series([flat(a) + ('|' + c if flat(a) == 'ATHLONE' else '') for a, c in zip(m.CSO_LEA, m.COUNTY_ENGLISH)], m.index)
    names = {flat(d) + ('|' + n.rsplit(', ', 1)[1].upper() if flat(d) == 'ATHLONE' else ''): g for g, d, n in zip(lea.index, lea.GEOGDESC, lea.Name)}
    out = key.map(names)
    assert out.notna().all() and out.nunique() == 166
    assert agree(figures.T1_1AGETT.groupby(out).sum(), lea.T1_1AGETT)
    return out


# ---------------------------------------------------------------- figures
def topic_frame(topic, year, frame):
    """The topic's columns for a census: count, denominator, not stated and shaded value."""
    col = topic['column']
    total = frame[topic['num'][year]].sum(axis=1, skipna=False)
    if topic['den'] is None:
        return pd.DataFrame({col: whole(total)}), col
    if topic['den'] == 'area':
        return pd.DataFrame({col: (total / frame.km2).round(1), 'AreaSqKm': frame.km2.astype(float).round(3)}), col
    den = topic['den'][year]
    missed = whole(frame[den.get('notStated', [])].sum(axis=1))
    base = whole(frame[den['of']].sum(axis=1, skipna=False) - missed)
    assert not (total > base).any() or topic['unit'] == 'ratio', (topic['key'], year)
    ratio = total / base.where(base > 0)
    out = pd.DataFrame(index=frame.index)
    if topic['unit'] == 'ratio':
        out['PeopleInHouseholds'], out[base_name(topic)], out[col] = whole(total), base, ratio.round(2)
        return out, col
    out[col], out[base_name(topic)] = whole(total), base
    if den.get('notStated'):
        out[base_name(topic).replace('Answered', 'NotStated')] = missed
    out[f'{col}_pct'] = (ratio * 100).round(1)
    return out, f'{col}_pct'


def whole(values):
    """Whole numbers; a blank stays blank."""
    return values.astype('Int64') if values.isna().any() else values.astype(int)


def base_name(topic):
    """One denominator column for the topics of one table; "...Answered" where blanks are left out."""
    table = topic['table'] if isinstance(topic['table'], str) else 'T15_3'
    return {'T1_1': 'People', 'T5_2': 'Households', 'T4_3': 'FamiliesWithChildren', 'T15_3': 'InternetAnswered', 'T6_3': 'TenureAnswered',
            'T6_1': 'HomeTypeAnswered', 'T6_2': 'YearBuiltAnswered', 'T6_8': 'Dwellings',
            'T2_1': 'CitizenshipAnswered' if topic['theme'] == 'identity' else 'UsualResidents', 'T2_5': 'UsualResidents',
            'T2_2': 'EthnicityAnswered', 'T2_4': 'ReligionAnswered', 'T3_1': 'IrishAnswered', 'T3_2': 'IrishAnswered',
            'T12_3': 'HealthAnswered', 'T12_1': 'People', 'T12_2': 'People', 'T10_4': 'EducationAnswered',
            'T8_1': 'LabourForce' if topic['key'] == 'unemployed' else 'PeopleAged15AndOver', 'T14_1': 'PeopleAtWork',
            'T11_1': 'TravelToWorkAnswered', 'T11_3': 'JourneyTimeAnswered', 'T15_1': 'CarsAnswered'}[table]


def leaves_out_blanks(topic, year):
    return bool(isinstance(topic['den'], dict) and (topic['den'][year].get('notStated') or topic.get('answered')))


# ---------------------------------------------------------------- change between censuses
def change_bases(data, inputs, report):
    """{(period, area): (earlier census, its frame, later census, its frame)}: the same areas in both."""
    out = {}
    # 2011 to 2016. Counties: Limerick, Waterford and Tipperary are the sums of the pairs joined in 2014.
    old, new = data[('2011', 'county')], data[('2016', 'county')]
    figures = [k for k in old if re.match(r'T\d', k)]
    by = {council_key(n): g for g, n in old.Name.items()}
    rows = {}
    for guid, name in new.Name.items():
        codes = [by[council_key(n)] for n in MERGED_2014.get(council_key(name), [name])]
        rows[guid] = old.loc[codes, figures].sum()
    frame = pd.DataFrame(rows).T.astype(int)
    assert frame.T1_1AGETT.sum() == PUBLISHED_POPULATION['2011'] and len(frame) == 31
    out[('2011–2016', 'county')] = ('2011', frame, '2016', new)
    out[('2011–2016', 'ed')] = ('2011', data[('2011', 'ed')], '2016', data[('2016', 'ed')])
    out[('2011–2016', 'sa')] = ('2011', data[('2011', 'sa-units')], '2016', data[('2016', 'sa')])

    # 2016 to 2022. Counties: the 2016 tables by LEA of 2019 add up to the councils of 2019, so Cork
    # City is the enlarged city in both years.
    lea19, now = data[('2016', 'lea2019')], data[('2022', 'county')]
    figures = [k for k in lea19 if re.match(r'T\d', k)]
    short = {council_key(n): g for g, n in now.Name.items()}
    councils = [short[council_key(n.rsplit(', ', 1)[1])] for n in lea19.Name]
    frame = pd.DataFrame({c: lea19.loc[rows.index, figures].sum(skipna=False) for c, rows in lea19.groupby(councils)}).T.astype(float)
    published = {council_key(n): v for n, v in zip(data[('2016', 'county')].Name, data[('2016', 'county')].T1_1AGETT)}
    moved = {now.Name[g]: int(v - published[council_key(now.Name[g])]) for g, v in frame.T1_1AGETT.items() if v != published[council_key(now.Name[g])]}
    # The other 29 kept their boundaries, so their own 2016 tables serve every topic.
    by = {council_key(n): g for g, n in data[('2016', 'county')].Name.items()}
    for g in frame.index:
        if now.Name[g] not in moved:
            frame.loc[g] = data[('2016', 'county')].loc[by[council_key(now.Name[g])], figures].astype(float)
    report['county2016On2019Boundaries'] = {'peopleMoved': moved, 'total': int(frame.T1_1AGETT.sum()),
                                            'populationOnly': sorted(now.Name[g] for g in frame.index[frame.T1_2T.isna()])}
    out[('2016–2022', 'county')] = ('2016', frame, '2022', now)

    # EDs: the same CSO area in both, the outlines agree, and the CSO's preliminary 2022 count on
    # the old EDs (FP009) agrees with the final count on the new ones.
    eds16, eds22 = data[('2016', 'ed')], data[('2022', 'ed')]
    ed11 = inputs.layer('electoral-divisions/ROI_EDs_Census_2011.fgb').set_index('CSOED').geometry
    ed22 = pd.concat([inputs.layer(f'electoral-divisions/2022_CSO_EDs_{p}.fgb') for p in ('Connacht', 'Leinster', 'Munster', 'Ulster')]).set_index('ED_GUID').geometry
    cube = inputs.cube('FP009')
    n = cube['size'][2]
    codes = list(cube['dimension'][cube['id'][2]]['category']['index'])
    stat = list(cube['dimension']['STATISTIC']['category']['label'].values()).index('Population - 2022')
    prelim = {hyphens(g): v for g, v in zip(codes, cube['value'][stat * n:(stat + 1) * n])}
    same = {}
    tally = {'published2016': len(eds16), 'published2022': len(eds22), 'sameCsoArea': 0, 'outlineDiffers': 0, 'countDiffers': 0}
    for code, guid in eds16.GUID.items():
        if guid not in eds22.index:
            continue
        tally['sameCsoArea'] += 1
        a, b = ed11[code], ed22[guid]
        overlap = a.intersection(b).area
        final = int(eds22.T1_1AGETT[guid])
        if overlap / (a.area + b.area - overlap) < 0.95:
            tally['outlineDiffers'] += 1
        elif abs(final - prelim[guid]) > max(10, 0.03 * final):
            tally['countDiffers'] += 1
        else:
            same[guid] = code
    figures = [k for k in eds16 if re.match(r'T\d', k)]
    frame = eds16.loc[list(same.values()), figures].set_axis(list(same))
    tally['compared'] = len(same)
    tally['shareOfPeople2022'] = round(float(eds22.T1_1AGETT[list(same)].sum() / eds22.T1_1AGETT.sum()), 4)
    report['ed2016To2022'] = tally
    out[('2016–2022', 'ed')] = ('2016', frame, '2022', eds22)

    # LEAs: the 139 the CSO left as they were in 2019, and any other made only of unchanged EDs.
    lea22 = data[('2022', 'lea')]
    ed_lea = data[('2022', 'sa')].drop_duplicates('ED').set_index('ED').LEA
    rows = {g: lea19.loc[g, figures] for g in lea22.index if g in lea19.index}
    kept, differ, summed, agreed = len(rows), [], [], 0
    for g in lea22.index:
        eds = list(ed_lea.index[ed_lea == g])
        if not all(x in same for x in eds):
            continue
        total = frame.loc[eds].sum()
        agreed += g in rows and total.T1_1AGETT == rows[g].T1_1AGETT
        if g in rows and total.T1_1AGETT != rows[g].T1_1AGETT:
            differ.append([lea22.Name[g], int(total.T1_1AGETT), int(rows[g].T1_1AGETT)])
        elif g not in rows or rows[g].isna().any():
            rows[g] = total
            summed.append(g)
    report['lea2016To2022'] = {'published2022': len(lea22), 'sameAs2019': kept, 'addedUpFromEds': len(summed), 'edSumEqualsPublished': int(agreed), 'edSumDiffersFromPublished': differ,
                               'populationOnly': sorted(lea22.Name[g] for g, row in rows.items() if row.isna().any()),
                               'noFigure': sorted(lea22.Name[g] for g in lea22.index if g not in rows)}
    out[('2016–2022', 'lea')] = ('2016', pd.DataFrame(rows).T.astype(float), '2022', lea22)
    return out


def change_frame(topic, base):
    before_year, before, after_year, after = base
    a, value_a = topic_frame(topic, before_year, before)
    b, value_b = topic_frame(topic, after_year, after)
    a = a.reindex(b.index)
    col = topic['column']
    out = pd.DataFrame(index=b.index)
    out[f'{col}_{before_year}'] = a[value_a].astype('Int64') if topic['unit'] == 'count' else a[value_a]
    out[f'{col}_{after_year}'] = b[value_b]
    if topic['unit'] == 'count':
        out[f'{col}Change_pct'] = ((b[value_b] / a[value_a].where(a[value_a] > 0) - 1) * 100).round(1)
        return out, f'{col}Change_pct'
    # From the counts, not the rounded percentages.
    share = lambda f: f[col] / f[base_name(topic)].where(f[base_name(topic)] > 0) * 100  # noqa: E731
    out[f'{col}_ChangeInPoints'] = (share(b) - share(a)).round(1)
    return out, f'{col}_ChangeInPoints'


# ---------------------------------------------------------------- the part file
def entry_for(topic, year, area, value, columns, csv, limits, domain, names_column):
    geography, key, area_type, words = DRAWN[(year, area)]
    changed = year == '2022' and topic.get('changed2022')
    label = changed['label'] if changed else topic['label']
    notes = []
    if leaves_out_blanks(topic, year):
        notes.append('Of those who answered: “not stated” is left out.')
    note = changed['note'] if changed else topic.get('note')
    if note:
        notes.append(note)
    if topic['key'] == 'catholic' and year == '2022':
        notes.append('The CSO’s 69% for the State counts “not stated” in the total.')
    if (year, area) == ('2016', 'sa'):
        notes.append('Drawn on the 2011 map. Areas the CSO joined after 2011 share one figure.')
    if (year, area) == ('2022', 'lea'):
        notes.append('The CSO’s areas for 2022, made of whole Electoral Divisions: 27 differ from the legal ones.')
    table = topic['table'] if isinstance(topic['table'], str) else topic['table'][year]
    entry = {
        'id': f"roi-{year}-{topic['key']}-{area}", 'type': 'data-entry', 'name': f'{label} (Census {year}, by {words})',
        'slug': f"roi-{year}-{topic['key']}-{area}", 'category': 'data-population', 'description': '', 'geography': geography,
    }
    if geography == 'eds-2022':
        entry['parts'] = ED_PARTS
    entry.update({'csv': csv, 'joinKey': key, 'csvKeyColumn': 'Code', 'valueColumn': value, 'areaNameColumn': names_column,
                  'ramp': 'viridis', 'domain': domain, 'logarithmic': False, 'breaks': limits, 'tableColumns': columns,
                  'keywords': ['census', year, 'cso', 'republic of ireland', label.lower(), words.lower()],
                  'source': {'title': f'CSO, Census {year}, Small Area Population Statistics, table {table}', 'url': URLS[year], 'licence': CC_BY}})
    if isinstance(topic['den'], dict):
        entry['denominator'] = {'column': base_name(topic), 'label': topic['denLabel']}
    if notes:
        entry['legendNote'] = ' '.join(notes)
    if (year, area) == ('2016', 'sa'):
        entry['noFigureNote'] = 'One area was divided between its neighbours before 2016.'
    own = f"roi-{topic['key']}" + ('-2022' if changed else '')
    entry.update({'topic': topic.get('topic', own), 'topicLabel': label, 'theme': topic['theme'], 'year': int(year), 'areaType': area_type,
                  'jurisdiction': 'roi', 'provider': 'CSO', 'table': table, 'unit': topic['unit']})
    if topic['unit'] == 'density':
        entry['valueLabel'] = 'People per km²'
    if topic['unit'] == 'ratio':
        entry['valueLabel'] = 'People per household'
    return entry


def change_entry(topic, period, area, value, columns, csv, limits, domain):
    before, after = period.split('–')
    geography, key, area_type, words = DRAWN[(after, area)]
    points = topic['unit'] != 'count'
    label = topic.get('changeLabel') or f"Change: {topic['label'][0].lower() + topic['label'][1:] if not topic['label'].startswith(('Catholic', 'Irish')) else topic['label']}"
    notes = ['Percentage points.' if points else 'Per cent.']
    if points and leaves_out_blanks(topic, after):
        notes.append('Of those who answered: “not stated” is left out.')
    entry = {'id': f"roi-{before}-{after}-{topic['key']}-change-{area}", 'type': 'data-entry', 'name': f'{label} (Census {before} to {after}, by {words})'}
    entry.update({'slug': entry['id'], 'category': 'data-population', 'description': '', 'geography': geography})
    if geography == 'eds-2022':
        entry['parts'] = ED_PARTS
    missing = {('2016–2022', 'ed'): 'The CSO changed this Electoral Division after 2016, or its 2022 counts on the old and new areas differ.',
               ('2016–2022', 'lea'): 'The CSO gives no 2016 figure for this area as it was in 2022.',
               ('2016–2022', 'county'): 'The CSO gives only the 2016 population for Cork City and County as they are since 2019.' if points else None,
               ('2011–2016', 'sa'): 'The area changed between 2011 and 2016, or had nobody in 2011.'}.get((period, area))
    if (period, area) == ('2016–2022', 'county'):
        notes.append('2016 figures are for the councils as they have been since Cork City grew in 2019.')
    if (period, area) == ('2011–2016', 'county'):
        notes.append('Limerick, Waterford and Tipperary: 2011 figures of the two councils joined in 2014, added together.')
    if (period, area) == ('2011–2016', 'sa'):
        notes.append('Areas the CSO joined after 2011 share one figure.')
    table = topic['table']
    entry.update({'csv': csv, 'joinKey': key, 'csvKeyColumn': 'Code', 'valueColumn': value, 'areaNameColumn': 'Name',
                  'valueLabel': 'Change in percentage points' if points else 'Change (%)', 'ramp': 'change', 'domain': domain, 'logarithmic': False,
                  'breaks': limits, 'tableColumns': columns, 'keywords': ['census', before, after, 'cso', 'republic of ireland', 'change', topic['label'].lower()],
                  'source': {'title': f'CSO, Census {before} and Census {after}, Small Area Population Statistics, table {table}', 'url': URLS[after], 'licence': CC_BY},
                  'legendNote': ' '.join(notes)})
    if missing:
        entry['noFigureNote'] = missing
    entry.update({'topic': topic.get('changeTopic', f"roi-{topic['key']}-change"), 'topicLabel': label, 'theme': topic['theme'], 'period': period,
                  'areaType': area_type, 'jurisdiction': 'roi', 'provider': 'CSO', 'table': table, 'unit': 'change'})
    return entry


def spread(values, change=False):
    v = np.asarray(values, dtype=float)
    v = v[np.isfinite(v)]
    lo, hi = np.quantile(v, [0.02, 0.98])
    if change:
        top = tidy(round_sig(max(abs(lo), abs(hi))))
        return [-top, top]
    return [tidy(float(f'{lo:.2g}')), tidy(float(f'{hi:.2g}')) if hi > lo else tidy(lo + 1)]


def published_density(inputs):
    """{ED: people per km²} of PxStat table F1011."""
    cube = inputs.cube('F1011')
    areas = list(cube['dimension'][cube['id'][2]]['category']['label'].values())
    at = list(cube['dimension']['STATISTIC']['category']['label'].values()).index('Population density (persons per sq km)')
    return pd.Series(cube['value'][at * len(areas):(at + 1) * len(areas)], areas, dtype=float)


def add_inputs(ap):
    ap.add_argument('--reports', required=True, help='the CSO SAPS files')
    ap.add_argument('--pxstat', default=os.environ.get('CSO_PXSTAT_DIR'), required='CSO_PXSTAT_DIR' not in os.environ, help='the CSO PxStat mirror')
    ap.add_argument('--maps', default=str(MAPS))
    ap.add_argument('--boundaries', required=True, help='map files that are only on R2')
    ap.add_argument('--out', required=True, help='the folder for the CSVs, outside the repository')


def main():
    ap = argparse.ArgumentParser()
    add_inputs(ap)
    args = ap.parse_args()
    inputs, report = Inputs(args), {'tables': {}, 'state': {}}
    topics = json.loads((HERE / 'roi-saps-topics.json').read_text(encoding='utf-8'))
    data = load(inputs, report)
    out = Path(args.out) / CSV_DIR
    out.mkdir(parents=True, exist_ok=True)

    state = {}
    for (year, area), frame in data.items():
        source = data[('2016', 'sa-published')] if (year, area) == ('2016', 'sa') else frame
        if area in ('sa-units', 'sa-published'):
            continue
        people = int(source.T1_1AGETT.sum())
        assert people == PUBLISHED_POPULATION[year], (year, area, people)
        differs = []
        for topic in topics:
            if year not in topic['num']:
                continue
            total = source[topic['num'][year]].to_numpy().sum()
            if area == 'county':
                state[(topic['key'], year)] = total
                den = topic['den'][year] if isinstance(topic['den'], dict) else None
                base = source[den['of']].to_numpy().sum() - source[den.get('notStated', [])].to_numpy().sum() if den else None
                value = total if base is None else round(float(total / base), 4)
                report['state'].setdefault(topic['key'], {})[year] = [int(total), *([int(base), value] if den else [])]
        for topic in topics:
            if year in topic['num'] and (year, area) in DRAWN:
                gap = int(source[topic['num'][year]].to_numpy().sum() - data[(year, 'county')][topic['num'][year]].to_numpy().sum())
                if gap:
                    differs.append([topic['key'], gap])
        if (year, area) in DRAWN:
            report['tables'][f'{year} {area}'] = {'areas': len(source), 'people': people, 'drawnOn': DRAWN[(year, area)][0], 'differsFromCountyTable': differs}

    figures = json.loads((HERE / 'roi-saps-published.json').read_text(encoding='utf-8'))['figures']
    by_key = {t['key']: t for t in topics}
    for key, year, place, count, table in figures:
        frame = data[(year, 'county')]
        rows = frame if place == 'State' else frame[[council_key(n) == council_key(place) for n in frame.Name]]
        got = int(rows[by_key[key]['num'][year]].to_numpy().sum())
        assert got == count, (key, year, place, got, table, count)
    eds = data[('2022', 'ed')].set_index('Name')
    apart = ((eds.T1_1AGETT / eds.km2).round(1) - published_density(inputs)).dropna().abs()
    assert len(apart) == 3420 and apart.max() < 0.11, 'ED densities differ from PxStat F1011'
    report['publishedFiguresMatched'] = len(figures)

    files, entries, made = {}, [], {}
    for year in reversed(YEARS):
        for area in ('county', 'lea', 'ed', 'sa'):
            for topic in topics:
                if year not in topic['num']:
                    continue
                made[(year, area, topic['key'])] = topic_frame(topic, year, data[(year, area)])
    changes, bases = {}, change_bases(data, inputs, report)
    for (period, area), base in bases.items():
        for topic in topics:
            if period in topic.get('change', []) and (area != 'sa' or topic['unit'] == 'count'):
                changes[(period, area, topic['key'])] = change_frame(topic, base)

    for area in ('county', 'lea', 'ed', 'sa'):
        for topic in topics:
            pooled = {y: made[(y, area, topic['key'])] for y in YEARS if (y, area, topic['key']) in made}
            groups = [list(pooled)]
            if topic.get('changed2022'):
                groups = [[y for y in pooled if y != '2022'], ['2022']]
            for group in groups:
                values = np.concatenate([pooled[y][0][pooled[y][1]].astype(float).to_numpy() for y in group])
                limits, domain = class_limits(values, topic['unit'] in ('count', 'density')), spread(values)
                for year in group:
                    frame, value = pooled[year]
                    csv = f"{CSV_DIR}/census-{year}-{area}-{topic['theme']}.csv"
                    store(files, csv, data[(year, area)], frame)
                    columns = (['ElectoralDivision'] if area == 'sa' else []) + (['Areas2016'] if (year, area) == ('2016', 'sa') else []) + list(frame)
                    entries.append(entry_for(topic, year, area, value, columns, csv, limits, domain, 'Name'))
            group = [k for k in changes if k[1] == area and k[2] == topic['key']]
            if group:
                values = np.concatenate([changes[k][0][changes[k][1]].astype(float).to_numpy() for k in group])
                limits, domain = change_limits(values), spread(values, change=True)
                for k in group:
                    frame, value = changes[k]
                    csv = f"{CSV_DIR}/census-{k[0].replace('–', '-')}-{area}-change.csv"
                    store(files, csv, data[(k[0].split('–')[1], area)], frame)
                    entries.append(change_entry(topic, k[0], area, value, list(frame), csv, limits, domain))

    order = {t['key']: i for i, t in enumerate(topics)}
    areas = {'county': 0, 'lea': 1, 'ed': 2, 'sa': 3}
    entries.sort(key=lambda e: ('period' in e, -int(e.get('year') or e['period'][-4:]), areas[e['id'].rsplit('-', 1)[1]],
                                order[re.sub(r'^roi-(\d{4}-)+|(-change)?-(county|lea|ed|sa)$', '', e['id'])]))
    report['files'] = {}
    for old in out.glob('*.csv'):
        old.unlink()
    for csv, frame in sorted(files.items()):
        path = Path(args.out) / csv
        frame.sort_index().to_csv(path, index_label='Code', lineterminator='\n', encoding='utf-8')
        report['files'][csv] = {'rows': len(frame), 'bytes': path.stat().st_size, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}
    part = ROOT / 'data/database/data-entries/roi.json'
    part.parent.mkdir(exist_ok=True)
    part.write_text('{"dataEntries":[\n' + ',\n'.join(json.dumps(e, ensure_ascii=False) for e in entries) + '\n]}\n', encoding='utf-8', newline='\n')
    (HERE / 'roi-saps-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
    print(len(entries), 'entries,', len(files), 'CSV files,', round(sum(f['bytes'] for f in report['files'].values()) / 1e6, 1), 'MB; part file', round(part.stat().st_size / 1e3), 'kB')


def store(files, csv, source, frame):
    """Add a topic's columns to its theme's CSV."""
    if csv not in files:
        files[csv] = source[[c for c in ('Name', 'ElectoralDivision', 'Areas2016') if c in source]].copy()
    for c in frame:
        if c in files[csv]:
            assert files[csv][c].equals(frame[c]), (csv, c)
        else:
            files[csv][c] = frame[c]


if __name__ == '__main__':
    main()
