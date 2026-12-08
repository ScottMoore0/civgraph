"""Join the CSO's district electoral divisions (DEDs) of 1911 and 1926 to the boundary maps:
ded-1911-map-join.csv and ded-1926-map-join.csv, beside this script.

  python scripts/ingest/census/history_ded_join.py 1911
  python scripts/ingest/census/history_ded_join.py 1926     (needs the 1911 file)

Both lists are matched within a county. A DED is joined only by one of these, named in `evidence`:
  name        the same name, the only one of it in the county on both sides. Spacing, word order and
              punctuation are ignored ("Durrus, East" is DURRUS EAST); a city ward goes by its ward name.
  district    the same name more than once in the county: the pairing that puts each DED beside others of its
              rural district, then by acreage.
  population  a different spelling, with the county, the district and the 1911 population all agreeing.
              1911: the population and district are the Ulster map's own, or those of the printed Table VI as
              transcribed for the Poor Law Union maps (ed-to-union-1911.csv), which names the map's DED.
              1926: they are those of the 1911 DED that the same ground was.
  stated      by hand, with the reason in STATED below.
Every joined DED is then checked: it must touch another DED of its district, or be listed in ALONE.

The maps are the files behind eds-1911 and eds-1926. fid is the feature's row in its file, which is civ_fid in
its tiles; cso_id is CSO_ID.
"""
import csv
import difflib
import itertools
import math
import os
import re
import sys
import unicodedata
from pathlib import Path

import geopandas
import pandas

from hist_census_paths import MAPS as ALL_MAPS
from history_lib import by_area, whole

HERE = Path(__file__).parent
MAPS = ALL_MAPS / 'electoral-divisions'
TABLE_VI = Path(os.environ.get('CENSUS_TABLE_VI', 'ed-to-union-1911.csv'))
ACRE = 4046.8564224
LAYERS = {
    1911: {'connacht': ('ConnachtElectoralDivisions1911.fgb', 'ED_NAME'),
           'leinster': ('Wards_DEDs_Leinster_1910_April_29_2026-11-23.fgb', 'ENGLISH'),
           'munster': ('MunsterElectoralDivisions1911.fgb', 'ED_NAME'),
           'ulster': ('Wards_DEDs_Ulster_1911_census_v3.fgb', 'name')},
    1926: {'connacht': ('Connacht1926EDs.fgb', 'ED_NAME'), 'leinster': ('Leinster1926EDs.fgb', 'ED_NAME'),
           'munster': ('Munster1926EDs.fgb', 'ED_NAME'), 'ulster': ('Ulster1926EDs.fgb', 'ED_NAME')}}
TABLE = {1911: 'HCA04', 1926: 'HCA25'}
COUNTY = {"KING'S": 'OFFALY', 'KINGS COUNTY': 'OFFALY', "KING'S COUNTY": 'OFFALY', "QUEEN'S": 'LAOIS', 'QUEENS COUNTY': 'LAOIS',
          "QUEEN'S COUNTY": 'LAOIS', 'LAOIGHISE': 'LAOIS', 'TIPPERARY NORTH': 'TIPPERARY', 'TIPPERARY SOUTH': 'TIPPERARY',
          'TIPPERARY NR': 'TIPPERARY', 'TIPPERARY SR': 'TIPPERARY', 'COUNTY BOROUGH OF BELFAST': 'BELFAST',
          'COUNTY BOROUGH OF LONDONDERRY': 'LONDONDERRY', 'DERRY': 'LONDONDERRY', 'DUBLIN CITY': 'DUBLIN'}
CITIES = {'BE01', 'DA01', 'LK01', 'WD01', 'CK01'}

WARDS = enumerate(['CENTRE', 'NORTH CENTRE', 'NORTH EAST', 'NORTH WEST', 'SOUTH', 'SOUTH CENTRE', 'WEST'], 1)
CORK_WARD = 'The 1907 Munster map names its wards "CORK No. 1 URBAN (CENTRE WARD)" to "No. 7 URBAN (WEST WARD)"; the acreages agree.'
CORK_WARDS = {('CORK', name): (f'CK0100{i}', CORK_WARD) for i, name in WARDS}
KINGS = "The King's County volume of 1911 (Table VI) uses both spellings for this DED, with the same acreage and population."
STATED = {1911: {
    **CORK_WARDS,
    ('CORK', 'QUEENSTOWN RURAL'): ('CK16026', 'HCA04 misspells it "Queestown Rural"; HCA25 has Cobh Rural, Cork Rural District, with the same 1911 population, 3,395.'),
    ('CORK', 'KINGWILLIAMSTOWN'): ('CK19033', 'Printed as Williamstown, Kanturk Rural District, as on the 1907 Munster map; 5,074 acres, the map DED 5,070.'),
    ('MAYO', 'CASTLEBAR URBAN'): ('MO02001', 'HCA04 cuts it to "Castle Urban"; the volume has Castlebar Urban District with the same population, 3,698.'),
    ('MAYO', 'MEELICK'): ('MO10015', 'HCA04 misspells it "Meeliek"; HCA25 has Meelick, Swineford Rural District, with the same 1911 population, 1,887.'),
    ('OFFALY', 'LUMCLOON'): ('KC03024', KINGS), ('OFFALY', 'DERRYCOOLY'): ('KC07005', KINGS),
    **{('SLIGO', f'SLIGO {way} URBAN'): (f'SO0100{i}', 'The three DEDs of Sligo Urban District, printed without "Urban"; the 1911 acreages agree.')
       for i, way in enumerate(['EAST', 'NORTH', 'WEST'], 1)},
}, 1926: {
    **CORK_WARDS,
    **{('DUBLIN', f'DUN LAOGHAIRE NO {i} {ward}'): (f'DB0400{i}', 'The same number and ward name; printed as "Dun Laoghaire No 1 (Monkstown Ward)".')
       for i, ward in enumerate(['MONKSTOWN', 'EAST', 'WEST', 'GLASTHULE'], 1)},
    **{('WICKLOW', f'WICKLOW URBAN {ward}'): ('WW03001', 'HCA25 has the town as one DED of 765 acres; the map has three wards, 784 acres, with one CSO_ID.')
       for ward in ('CASTLE', 'KILMANTIN', 'ABBEY')},
    ('DONEGAL', 'BUNDORAN URBAN'): ('DL02001', 'The one DED of Bundoran Urban District, printed as Bundoran.'),
    ('CAVAN', 'ESKEY'): ('CN08005', 'Printed as Esky. Its boundary had changed since 1911, so no 1911 population to match; every other Cavan DED is joined on both sides.'),
}}
# Printed as two DEDs that the map names alike: Bealanagarry (Dunmanway) and Bealanageary (Macroom), both BEALANAGEARY.
NAMED_ALIKE = {('CORK', 'BEALANAGARRY'): 'BEALANAGEARY'}
# Islands, and Donnybrook, which the city and Pembroke surrounded.
ALONE = {'Clare Island', 'Inishbofin', 'Inishmore', 'Gorumna', 'Donnybrook', 'Valencia', 'Whiddy', 'Bear', 'Rathlin', 'Aran'}


def plain(text):
    """Upper case, no accents or punctuation, St for Saint."""
    text = ''.join(c for c in unicodedata.normalize('NFKD', text or '') if not unicodedata.combining(c)).upper()
    text = re.sub(r"['’`]", '', re.sub(r'\bSAINT\b', 'ST', text))
    return ' '.join(re.sub(r'[^A-Z0-9]+', ' ', text).split())


def key(text):
    """The words of a name in alphabetical order, run together."""
    return ''.join(sorted(plain(text).split()))


def solid(text):
    """The name with no spaces, so that "Stream Hill" is STREAMHILL."""
    return plain(text).replace(' ', '')


def district_key(text):
    text = plain(re.sub(r'\(.*?\)', '', text if isinstance(text, str) else ''))
    return solid(re.sub(r'\b(RURAL|URBAN|DISTRICT|DISTRCT|COUNTY|CO|BOROUGH|CITY|OR|OF|NO)\b', '', text))


def alike(a, b):
    return difflib.SequenceMatcher(None, a, b).ratio()


def county_of(text):
    text = re.sub(r'^CO ', '', re.sub(r"\s*\(.*\)", '', text.upper())).split(',')[0].strip()
    return COUNTY.get(text, text)


def table_rows(year):
    """The CSO table's DEDs."""
    areas, labels = by_area(TABLE[year])
    rows = []
    for code, figures in areas.items():
        name, rest = re.match(r'^(.*?)[\s,]*\bDED\b[\s,]*(.*)$', labels[code]).groups()
        # "Ennis Urban District, Clare"; "... District, Co Tipperary, North Riding" (1926).
        rest = re.sub(r'(Tipperary), (North|South) Riding', r'\1', rest)
        district, county = rest.rsplit(', ', 1)
        name = re.sub(r'\s+', ' ', name).strip()
        county = county_of(county)
        ward = re.search(r'\((.+) Ward\)', name) if code[:4] in CITIES else None
        called = NAMED_ALIKE.get((county, plain(name))) or (ward[1] if ward else re.sub(r'\(.*?\)', '', name))
        rows.append({'code': code, 'name': name, 'called': called, 'district': district, 'county': county, 'rd': code[:4],
                     'acres': figures.get('Area, rounded Acres') or figures.get('Area, Acres'), 'pop': whole(figures['Population in 1911'])})
    return pandas.DataFrame(rows)


def map_rows(year):
    """The maps' DEDs, with their shapes in Irish Grid."""
    frames = []
    for province, (file, name) in LAYERS[year].items():
        shapes = geopandas.read_file(MAPS / file)
        county = shapes['county' if 'county' in shapes else 'COUNTY']
        # A name in brackets or after "or" is an alternative: ROCKFIELD or KILLADEAS.
        blank = pandas.Series([None] * len(shapes))
        frames.append(geopandas.GeoDataFrame({
            'province': province, 'fid': range(len(shapes)), 'cso_id': shapes.get('CSO_ID', blank), 'name': shapes[name],
            'county': [county_of(c) for c in county], 'pop': shapes.get('census_population', blank),
            'district': shapes.get('district', blank), 'printed': shapes.get('name_printed_1911', blank)},
            geometry=shapes.geometry, crs=shapes.crs).to_crs(29902))
    rows = geopandas.GeoDataFrame(pandas.concat(frames, ignore_index=True), crs=29902)
    rows['acres'] = rows.area / ACRE
    return rows


def neighbours(rows):
    """{row: the rows within 30 m of it}."""
    near = geopandas.GeoDataFrame(geometry=rows.buffer(15), crs=rows.crs)
    pairs = geopandas.sjoin(near, near, predicate='intersects')
    out = {i: set() for i in rows.index}
    for a, b in zip(pairs.index, pairs.index_right):
        if a != b:
            out[a].add(b)
    return out


def evidence_1911(shapes):
    """{map row: [(district key, 1911 population, printed name)]}: the Ulster map's own, or Table VI's."""
    table = pandas.read_csv(TABLE_VI, dtype=str).dropna(subset=['population'])
    by_name = {}
    for r in table.itertuples():
        province = re.match(r'eds-(\w+)-', r.map_edition_file)[1]
        by_name.setdefault((province, county_of(r.map_ed_county), key(r.map_ed_name)), []).append(
            (district_key(r.county_district), int(r.population), r.ded_name_printed))
    return {i: [(district_key(r.district), int(r.pop), r.printed)] if r.pop and r.pop == r.pop
            else by_name.get((r.province, r.county, key(r.name)), []) for i, r in zip(shapes.index, shapes.itertuples())}


def evidence_1926(shapes):
    """{map row: ...}: the 1911 DED that covers the same ground (nine tenths of both)."""
    before = map_rows(1911)
    table = table_rows(1911).set_index('code')
    codes = {(r['province'], int(r['fid'])): r['code'] for r in csv.DictReader(open(HERE / 'ded-1911-map-join.csv', encoding='utf8'))}
    before['geometry'], clean = before.buffer(0), shapes.copy()
    clean['geometry'] = clean.buffer(0)
    out = {i: [] for i in shapes.index}
    pairs = geopandas.sjoin(clean, before, predicate='intersects')
    for i, j in zip(pairs.index, pairs.index_right):
        shared = clean.geometry[i].intersection(before.geometry[j]).area
        if shared > 0.9 * max(clean.geometry[i].area, before.geometry[j].area):
            r = table.loc[codes[before.province[j], before.fid[j]]]
            out[i].append((district_key(r.district), r['pop'], r['name']))
    return out


def join(year):
    table, shapes = table_rows(year), map_rows(year)
    beside = neighbours(shapes)
    found = {}   # map row -> (code, evidence)

    def unused():
        codes = {code for code, _ in found.values()}
        return table[~table.code.isin(codes)], shapes[~shapes.index.isin(found)]

    for (county, name), (code, _) in STATED[year].items():
        rows = shapes[(shapes.county == county) & (shapes.name.map(plain) == name)]
        assert len(rows) == 1, (county, name, len(rows))
        found[rows.index[0]] = (code, 'stated')
    repeated = []
    for form in (key, solid):
        rest, left = unused()
        groups = rest.groupby([rest.county, rest.called.map(form)]).code.agg(list)
        for at, rows in left.groupby([left.county, left.name.map(form)]).groups.items():
            codes = groups.get(at, [])
            if len(rows) == len(codes) == 1:
                found[rows[0]] = (codes[0], 'name')
            elif len(rows) == len(codes) and form is key:
                repeated.append((list(rows), codes))
    facts = table.set_index('code')
    evidence = {1911: evidence_1911, 1926: evidence_1926}[year](shapes)
    waiting = {i for rows, _ in repeated for i in rows}
    rest, left = unused()
    for i in left.index.difference(waiting):
        hits = {code for code, name, district, county, population in zip(rest.code, rest.name, rest.district, rest.county, rest['pop'])
                for d, p, printed in evidence[i]
                if county == left.county[i] and population == p and alike(district_key(district), d) > 0.8
                and max(alike(solid(name), solid(printed)), alike(solid(name), solid(left.name[i]))) > 0.55}
        if len(hits) == 1:
            found[i] = (hits.pop(), 'population')
    taken = [code for code, how in found.values() if code != 'WW03001']
    assert len(taken) == len(set(taken)), [c for c in set(taken) if taken.count(c) > 1]
    # The same name twice or three times in a county.
    for rows, codes in repeated:
        def fit(order):
            in_district = sum(any(n in found and found[n][0][:4] == code[:4] for n in beside[i]) for i, code in zip(rows, order))
            return in_district, -sum(abs(math.log(shapes.acres[i] / facts.acres[code])) for i, code in zip(rows, order))
        for i, code in zip(rows, max(itertools.permutations(codes), key=fit)):
            found[i] = (code, 'district')
    alone = [facts.name[code] for i, (code, _) in found.items() if (facts.rd == code[:4]).sum() > 1
             and not any(n in found and found[n][0][:4] == code[:4] for n in beside[i])]
    return table, shapes, found, alone


def main(year):
    table, shapes, found, alone = join(year)
    facts = table.set_index('code')
    out = HERE / f'ded-{year}-map-join.csv'
    with open(out, 'w', encoding='utf8', newline='') as f:
        rows = csv.writer(f, lineterminator='\n')
        rows.writerow(['code', 'province', 'fid', 'cso_id', 'map_name', 'map_county', 'map_acres', 'evidence'])
        for i, (code, how) in sorted(found.items(), key=lambda item: item[1][0]):
            r = shapes.loc[i]
            rows.writerow([code, r.province, r.fid, r.cso_id or '', r['name'], r.county, round(r.acres), how])
    counts = pandas.Series([how for _, how in found.values()]).value_counts().to_dict()
    print(f'{out.name}: {len(found)} joined of {len(table)} in {TABLE[year]} and {len(shapes)} on the maps; {counts}')
    for code in table.code[~table.code.isin([c for c, _ in found.values()])]:
        print('  not on a map:', code, facts.name[code], '|', facts.district[code], facts.county[code], facts['pop'][code], facts.acres[code])
    for i in shapes.index.difference(found):
        print('  no figures:', shapes.province[i], shapes.county[i], shapes.name[i], round(shapes.acres[i]))
    for i, (code, how) in found.items():
        if how == 'population':
            print('  population:', shapes.county[i], shapes.name[i], '=', facts.name[code], '|', facts.district[code], facts['pop'][code])
    print('  touching no DED of its district:', sorted(alone))
    assert set(alone) <= ALONE, set(alone) - ALONE


if __name__ == '__main__':
    main(int(sys.argv[1]))
