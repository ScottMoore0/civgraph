"""Religion by civil parish, 1891, 1901 and 1911: data/census/derived/ireland-<year>-parish-religion-<MADE>.csv.

Printed as Table XXVIII (1891) and Table XXIX (1901, 1911) of the county books. The readings are not in git:
  PARISH_READINGS   one line a county book, json (page, name and figures of every printed row)
Every printed row carries eight sums: males and females to persons in all and in each of the five groups, and the
groups to the parish's males and females. A row that does not add up is
in the table and named in its Unclear column, and no map uses it.

A parish on the map (civil-parishes-<province>, by its area_id) takes the row of its name in its county; one that lies in
two counties, or is printed in two parts, is their sum, and has no figure unless every part was read.

The map's own id is not enough: four ids each name two parishes (19 is Clonduff and Comber), and the files made
before 26 Dec 2026 gave both the sum of the two.
"""
import collections
import csv
import difflib
import json
import os
import re
import sys
import unicodedata
from pathlib import Path

import geopandas as gpd
import pandas as pd

# Limerick 1901 was read from page images: its two pages of religion are 860 pages further on in the archive's PDF.
PAGE_SHIFT = {('LIMERICK', '1901'): 860}
# Counties whose book has a second table, of the parishes of their city.
CITIES = {'CORK', 'LIMERICK', 'WATERFORD', 'DUBLIN', 'LONDONDERRY', 'KILKENNY', 'GALWAY', 'ANTRIM'}
GROUPS = [('Catholic', 'catholic'), ('ChurchOfIreland', 'protestant_episcopalian'), ('Presbyterian', 'presbyterian'),
          ('Methodist', 'methodist'), ('OtherReligion', 'all_others')]
YEARS = ('1891', '1901', '1911')
PROVINCES = ('Connacht', 'Leinster', 'Munster', 'Ulster')
# A file on the CDN is never overwritten: a table made again has a new date in its name.
MADE = '2026-12-26'


def fold(name):
    s = unicodedata.normalize('NFKD', name or '')
    s = ''.join(c for c in s if not unicodedata.combining(c)).upper().replace('&', ' AND ')
    s = re.sub(r'\bSAINT\b|\bST\b\.?', 'ST', s)
    return re.sub(r'[^A-Z]', '', re.sub(r'\(.*?(\)|$)|\bPART OF\b|\bPT\b\.?', ' ', s))


def printed_name(row):
    """The parish's name as printed, its barony where the book gives one, and whether it is a part of a parish."""
    text = row['name'] if re.search('[A-Za-z]{3}', row['name']) else row['above']
    if re.match(r'(?i)\W*(barony|and )|^[^(]*\)\W*$', text) and '(' in row['above']:
        text = f"{row['above']} {text}"
    barony = re.search(r'(?i)barony\s+o[fr]\s+([^)]*)', text)
    part = bool(re.search(r'(?i)part\s*o[fr]|\bpt\b', text))
    name = re.sub(r'\(.*?(\)|$)', ' ', text)
    name = re.sub(r"(?i)(\s*[|.,;:_\-~*“”\"'«»¢=]+|\s+(?:[a-z0-9]{1,2}|ee|oe|we|ke|eee?|rs|tee|see|ae|ooo?|vee))+\s*$", '', name)
    return re.sub(r'\s+', ' ', re.sub(r'^[\W_]+', '', name)).strip(), (barony.group(1).strip() if barony else ''), part


def sure(r):
    """A row whose sums hold as first read. Where a cell was read a second time to make them hold, the sums cannot say
    which of two groups a person belongs to: one such row in 21 checked by eye had it wrong (24 Dec 2026)."""
    return r['ok'] and not r['changed']


TOTAL = re.compile(r'(?i)t[o0]ta?l|\bof (the )?(g?c?ounty|ci[tl]y|borough)|^\W*(county|city) (and|of)')


def tables(d):
    """The tables of a county book in order, each (its parishes, its total): the county's, and in some books the
    city's after it. The total is printed first in 1901 and 1911, last in 1891. What follows them there (parliamentary
    divisions, towns) has no parishes, and place() finds few of its rows on the map."""
    # a line of the column heads read as figures: no name, and no sum that holds
    rows = [r for r in d['rows'] if r['v'].get('persons', 0) > 0 and not re.match(r'(?i)\W*parishes', r['name']) and (r['ok'] or re.search('[A-Za-z]{4}', r['name']))]
    rows.sort(key=lambda r: (r['page'], r['y']))
    unique = []
    for r in rows:      # a line of a page framed twice
        if not any(o['page'] == r['page'] and abs(o['y'] - r['y']) <= 6 for o in unique[-4:]):
            unique.append(r)
    out, part = [], []
    is_total = lambda i, r: (TOTAL.search(r['name']) and r['ok']) or (r['ok'] and r['v']['persons'] > 20000 and r['v']['persons'] >= .8 * max(x['v']['persons'] for x in unique if x['ok']))
    first = d['year'] != '1891'
    whole = None
    for i, r in enumerate(unique):
        if not is_total(i, r):
            part.append(r)
            continue
        if first:
            if part or whole:
                out.append((part, whole))
            part, whole = [], r
        else:
            out.append((part, r))
            part = []
    if part:
        out.append((part, whole if first else None))
    # a line or two before the first total: the end of the page's heads
    while out and out[0][1] is None and len(out[0][0]) < 4 and len(out) > 1:
        out.pop(0)
    return [(p, w) for p, w in out if p]


def area_ids(ids, names):
    """An id of its own for every parish, as the tiles carry it (areaIds, packages/maps-pipeline/src/area-ids.mjs): the
    map's id, or "<id>-<name>" where two parishes of different names share it. One parish drawn on two provinces' maps
    keeps its one id."""
    key = lambda name: re.sub(r'[^a-z0-9]+', '-', ''.join(c for c in unicodedata.normalize('NFD', name if isinstance(name, str) else '') if not unicodedata.combining(c)).lower()).strip('-')
    named = collections.defaultdict(set)
    for i, name in zip(ids, names):
        named[i].update([key(name)] if key(name) else [])
    return [f'{i}-{key(name)}' if len(named[i]) > 1 else str(i) for i, name in zip(ids, names)]


def the_map(maps):
    # the checkout may hold only the lighter copy of a province's file: the same parishes and ids, simpler lines
    held = lambda p: next(f for f in (maps / f'Parishes{p}.fgb', maps / f'Parishes{p}-lod1.fgb') if f.exists())
    parts = [gpd.read_file(held(p))[['id', 'name_en', 'geometry']].assign(province=p) for p in PROVINCES]
    parishes = gpd.GeoDataFrame(pd.concat(parts, ignore_index=True), crs=parts[0].crs).to_crs(29902)
    parishes['id'] = area_ids(parishes['id'], parishes['name_en'])
    counties = gpd.read_file(maps / 'Counties_Ireland_1915_2026-11-21.fgb').to_crs(29902)
    baronies = gpd.read_file(maps / 'Baronies_AllIreland.fgb').to_crs(29902)
    return parishes, counties, baronies


# A printed name that is one parish's only: all three books print Castletownkindalen, and the next parish on the map, Castletowndelvin,
# has about its people.
ONLY = {'CASTLETOWNKINDALEN': 'Castletownkindalen'}


def likeness(row, choice, expected):
    """How well a printed row fits a parish of the map: its name, its barony where printed, and whether it has
    about the people the townland tables give that parish, or the parish had in the census ten years away."""
    want, have = fold(row['name']), fold(choice['name'])
    if ONLY.get(want, choice['name']) != choice['name']:
        return 0, False
    named = difflib.SequenceMatcher(None, want, have).ratio() if want else 0
    if want and len(want) >= 4 and (have.endswith(want) or have.startswith(want)):
        named = max(named, .8)      # a name whose first or last letters were lost
    people, then = expected.get(choice['id']) or (None, None)
    peopled = bool(people) and not row['part'] and abs(people - row['persons']) <= max(6, .08 * people)
    peopled = peopled or (bool(then) and abs(then - row['persons']) <= max(6, .15 * then))
    if row['barony'] and named >= .85:
        named += .1 if difflib.SequenceMatcher(None, fold(row['barony']), fold(choice['barony'])).ratio() > .7 else -.2
    return named, peopled


def place(rows, choices, expected, by_name=False):
    """The parish of each printed row, or None. Both lists run in alphabetical order, so the best joint placing that
    keeps the order is taken, and a row is then kept only where its name is near enough, or its people settle it."""
    choices = sorted(choices, key=lambda c: (fold(c['name']), int(c['id'].split('-')[0])))
    n, m = len(rows), len(choices)
    fit = [[likeness(r, c, expected) for c in choices] for r in rows]
    if by_name:
        fit = [[(f[0], False) for f in row] for row in fit]
    worth = lambda f: (f[0] if f[0] >= .45 else 0) + (.55 if f[1] else 0)
    best = [[0.0] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            best[i][j] = max(best[i - 1][j], best[i][j - 1], best[i - 1][j - 1] + worth(fit[i - 1][j - 1]))
    out, i, j = [None] * n, n, m
    while i and j:
        if best[i][j] == best[i - 1][j]:
            i -= 1
        elif best[i][j] == best[i][j - 1]:
            j -= 1
        else:
            named, peopled = fit[i - 1][j - 1]
            if named >= .86 or (named >= .5 and peopled) or (named >= .72 and named > .1 + max((f[0] for k, f in enumerate(fit[i - 1]) if k != j - 1), default=0)) \
                    or (peopled and (named >= .4 or len(fold(rows[i - 1]['name'])) < 4) and sum(f[1] for f in fit[i - 1][max(0, j - 4):j + 3]) == 1):
                out[i - 1] = {**choices[j - 1], 'named': named}
            i, j = i - 1, j - 1
    return out


def features(maps):
    """Every parish of the map: its counties (each with its share of the parish's ground) and its barony."""
    parishes, counties, baronies = the_map(maps)
    name_of = next(c for c in ('COUNTY', 'County', 'NAME', 'Name', 'name') if c in counties.columns)
    counties = counties[[name_of, 'geometry']].rename(columns={name_of: 'county'})
    parishes['geometry'] = parishes.geometry.buffer(0)
    parishes['n'] = range(len(parishes))
    cut = gpd.overlay(parishes[['n', 'geometry']], counties, how='intersection', keep_geom_type=True)
    cut['a'] = cut.geometry.area
    shares = collections.defaultdict(lambda: collections.Counter())
    for n, county, a in zip(cut['n'], cut['county'], cut['a']):
        shares[n][county_key(county)] += a
    middle = parishes[['n', 'geometry']].copy()
    middle['geometry'] = middle.geometry.representative_point()
    inside = gpd.sjoin(middle, baronies[['Name', 'geometry']], how='left', predicate='within').drop_duplicates('n').set_index('n')['Name']
    written = lambda x: x if isinstance(x, str) else ''      # a blank of the map reads as nan
    out = []
    for r in parishes.itertuples():
        whole = sum(shares[r.n].values()) or 1
        out.append({'id': r.id, 'name': written(r.name_en), 'province': r.province, 'barony': written(inside.get(r.n)),
                    'counties': {c: a / whole for c, a in shares[r.n].items() if a / whole >= .03 or a > 400000}})
    return out


def county_key(name):
    k = re.sub(r'[^A-Z]', '', str(name).upper().replace('COUNTY', '').replace(' CO.', '').replace('CO. ', ''))
    return {'KINGS': 'OFFALY', 'QUEENS': 'LAOIS', 'LEIX': 'LAOIS', 'LAOIGHIS': 'LAOIS', 'DERRY': 'LONDONDERRY',
            'TIPPERARYNORTH': 'TIPPERARY', 'TIPPERARYSOUTH': 'TIPPERARY'}.get(k, k)


def expected_people(folder, parishes):
    """{(parish id, year): the people of its townlands}, from the townland tables (history_townlands.py)."""
    key = collections.defaultdict(list)
    for p in parishes:
        for c in p['counties']:
            key[(c, fold(p['name']))].append(p)
    out = collections.Counter()
    for f in sorted(folder.glob('*-people.csv')):
        with open(f.with_name(f.name.replace('-people', '-about')), encoding='utf-8') as h:
            barony = {r['Id']: r['Barony'] for r in csv.DictReader(h)}
        with open(f, encoding='utf-8') as h:
            for r in csv.DictReader(h):
                same = key.get((county_key(r['County']), fold(r['Parish'])), [])
                if len(same) > 1:
                    same = [p for p in same if fold(p['barony']) == fold(barony[r['Id']])] or same
                if len(same) == 1:
                    for y in YEARS:
                        out[(same[0]['id'], county_key(r['County']), y)] += int(r[f'Population_{y}'] or 0)
    return out


def main(readings, maps, townlands, out, say=print):
    parishes = features(maps)
    people = expected_people(townlands, parishes)
    by_county = collections.defaultdict(list)
    for p in parishes:
        for c in p['counties']:
            by_county[c].append(p)
    books = collections.defaultdict(list)
    with open(readings, encoding='utf-8') as f:
        for line in f:
            d = json.loads(line)
            books[d['year']].append(d)
    report = []
    # Three times over: a parish placed in one census helps to place it in the next, and the last round, which is the
    # one written, judges each year against years placed in full.
    counted, parts, catholic = {}, {}, {}
    rounds = ['1901', '1911', '1891'] * 2 + list(YEARS)
    for turn, year in enumerate(rounds):
        last = turn >= len(rounds) - len(YEARS)
        if turn == len(rounds) - len(YEARS):
            report = []
        got = collections.defaultdict(lambda: collections.defaultdict(list))     # parish id -> county -> rows
        lost = []
        for d in books[year]:
            county = county_key(d['county'])
            taken = set()
            for n, (rows, whole) in enumerate(tables(d)):
                # a city's parishes are placed by name alone: some are not on the map
                city = n > 0 or (county == 'DUBLIN' and d['year'] != '1891' and d['part'] == 1)
                printed = []
                for r in rows:
                    name, barony, part = printed_name(r)
                    printed.append({'name': name, 'barony': barony, 'part': part, 'persons': r['v']['persons'], 'row': r})
                choices = [p for p in by_county[county] if (n == 0) or p['id'] not in taken or len(p['counties']) == 1]
                beside = {'1891': ('1901',), '1901': ('1911', '1891'), '1911': ('1901',)}[year]
                spots = place(printed, choices, {p['id']: (people.get((p['id'], county, year)), next((counted[k] for k in ((p['id'], county, y) for y in beside) if k in counted), None)) for p in choices}, by_name=city)
                hit = sum(p is not None for p in spots)
                adds = whole is not None and all(sum(r['v'].get(k, 0) for r in rows) == v for k, v in whole['v'].items() if k != 'families')
                used = hit >= .6 * len(rows) and (len(rows) >= 10 if n == 0 else adds and county in CITIES)
                report.append({'county': d['county'], 'year': year, 'part': d['part'], 'table': n + 1, 'parishes': len(rows), 'add up': sum(r['ok'] for r in rows),
                               'county total': whole['v']['persons'] if whole else '', 'sum': sum(r['v']['persons'] for r in rows), 'adds': adds, 'on the map': hit, 'used': used})
                if not used:
                    continue
                for x, p in zip(printed, spots):
                    if p is None:
                        lost.append((d['county'], x['name'], x['persons']))
                        continue
                    taken.add(p['id'])
                    got[p['id']][county].append((x['row'], adds, p['named'], x['part']))
                    counted[(p['id'], county, year)] = sum(r['v']['persons'] for r, *_ in got[p['id']][county])
        for i, m in got.items():
            parts[(i, year)] = sum(len(x) for x in m.values())
            catholic[(i, year)] = sum(r['v'].get('catholic', 0) for x in m.values() for r, *_ in x)
        if not last:
            continue
        table, provinces = [], collections.defaultdict(list)
        for p in parishes:
            provinces[p['id']].append(p['province'])
        for p in parishes:
            # one row an area: a parish drawn on two provinces' maps names both
            mine = got.get(p['id']) if p['province'] == provinces[p['id']][0] else None
            if not mine:
                continue
            rows = [x for c in mine.values() for x in c]
            v = collections.Counter()
            for r, *_ in rows:
                v.update({k: r['v'].get(k, 0) for k in r['v']})
            missing = [c for c, a in p['counties'].items() if a >= .05 and c not in mine]
            # printed as a part of a parish, and no other part read
            missing = missing or (len(rows) == 1 and rows[0][3])
            # printed in more parts in another census than were read in this one, unless the whole parish is plainly here
            # (Dublin took in parts of parishes in 1900)
            for y in YEARS:
                n = sum(counted.get((p['id'], c, y), 0) for c in mine)
                if parts.get((p['id'], y), 0) > len(rows) and (any(x[3] for x in rows) or not n or not .62 <= v['persons'] / n <= 1.6):
                    missing = True
            # a very different parish ten years away: one of the two rows is not this parish's
            doubtful = False
            for y in YEARS:
                n = sum(counted.get((p['id'], c, y), 0) for c in mine)
                if abs(int(y) - int(year)) != 10 or not n or max(n, v['persons']) <= 80 or parts.get((p['id'], y), 0) != len(rows):
                    continue
                ratio = v['persons'] / n
                sure_name = min(x[2] for x in rows) >= .86
                shares = abs(100 * v['catholic'] / max(1, v['persons']) - 100 * catholic.get((p['id'], y), 0) / n)
                doubtful = doubtful or not (.5 if sure_name else .62) <= ratio <= (2 if sure_name else 1.6) or shares > 25
            why = [*(['row does not add up'] if not all(sure(r) for r, *_ in rows) else []), *(['part of the parish not read'] if missing else []), *(['very different in the next census'] if doubtful else [])]
            e = {'area_id': p['id'], 'Geography': p['name'], 'Barony': p['barony'], 'County': ', '.join(sorted(c.title() for c in mine)), 'Province': ', '.join(provinces[p['id']]),
                 'Persons': v['persons'], 'Males': v['males'], 'Females': v['females']}
            for column, key in GROUPS:
                e[column] = v[key]
            for column, key in GROUPS:
                e[f'{column}_pct'] = round(100 * v[key] / v['persons'], 2) if v['persons'] and not why else ''
            e['Unclear'] = '; '.join(why)
            e['Pages'] = ' '.join(f"{c.title()}:{'+'.join(sorted({str(r['page'] + PAGE_SHIFT.get((c, year), 0)) for r, *_ in x}, key=int))}" for c, x in mine.items())
            table.append(e)
        table.sort(key=lambda e: (e['County'], e['Geography'], int(e['area_id'].split('-')[0])))
        assert len({e['area_id'] for e in table}) == len(table), 'a parish twice'
        if table:
            with open(out / f'ireland-{year}-parish-religion-{MADE}.csv', 'w', encoding='utf-8', newline='') as f:
                w = csv.DictWriter(f, list(table[0]), lineterminator='\n')
                w.writeheader()
                w.writerows(table)
        say(year, 'parishes', len(table), 'clear', sum(not e['Unclear'] for e in table), 'persons', sum(e['Persons'] for e in table), 'not placed', len(lost), lost[:12])
    return report


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    result = main(os.environ['PARISH_READINGS'], Path(os.environ['CIVGRAPH_MAPS_DIR']) / 'baronies-parishes', Path(sys.argv[1]), Path(sys.argv[2]))
    for line in result:
        print(line)
