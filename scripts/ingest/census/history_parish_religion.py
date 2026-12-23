"""Religion by civil parish, 1891, 1901 and 1911: data/census/derived/ireland-<year>-parish-religion.csv.

Printed as Table XXVIII (1891) and Table XXIX (1901, 1911) of the county books. The readings are not in git:
  PARISH_READINGS   one line a county book, json (page, name and figures of every printed row)
Every printed row carries eight sums: males and females to persons in all and in each of the five groups, and the
groups to the parish's males and females. A row that does not add up is
in the table and named in its Unclear column, and no map uses it.

A parish on the map (civil-parishes-<province>, by its id) takes the row of its name in its county; one that lies in
two counties, or is printed in two parts, is their sum, and has no figure unless every part was read.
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

GROUPS = [('Catholic', 'catholic'), ('ChurchOfIreland', 'protestant_episcopalian'), ('Presbyterian', 'presbyterian'),
          ('Methodist', 'methodist'), ('OtherReligion', 'all_others')]
YEARS = ('1891', '1901', '1911')
PROVINCES = ('Connacht', 'Leinster', 'Munster', 'Ulster')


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
    """A row whose sums hold. A very small parish has too few figures for its sums to settle a cell read twice."""
    return r['ok'] and not (r['changed'] and r['v']['persons'] < 25)


def county_rows(d):
    """The parishes of one county book, its printed total, and whether they add to it."""
    # a line of the column heads read as figures: no name, and no sum that holds
    rows = [r for r in d['rows'] if r['v'].get('persons', 0) > 0 and not re.match(r'(?i)\W*parishes', r['name']) and (r['ok'] or re.search('[A-Za-z]{4}', r['name']))]
    named = [r for r in rows if re.search(r'(?i)t[o0]ta?l|of g?c?ount', r['name']) and r['ok']]
    whole = max(named, key=lambda r: r['v']['persons'], default=None)
    if whole is None and rows:
        top = max(rows, key=lambda r: r['v']['persons'])
        if top['ok'] and top['v']['persons'] >= .35 * sum(r['v']['persons'] for r in rows):
            whole = top
    at = lambda r: (r['page'], r['y'])
    if whole is not None:
        rows = [r for r in rows if r is not whole and ((at(r) < at(whole)) if d['year'] == '1891' else (at(r) > at(whole)))]
        run = 0
        for i, r in enumerate(rows):
            run += r['v']['persons']
            if run == whole['v']['persons']:
                rows = rows[:i + 1]
                break
    adds = whole is not None and all(sum(r['v'].get(k, 0) for r in rows) == v for k, v in whole['v'].items() if k != 'families')
    return rows, whole, adds


def the_map(maps):
    # the checkout may hold only the lighter copy of a province's file: the same parishes and ids, simpler lines
    held = lambda p: next(f for f in (maps / f'Parishes{p}.fgb', maps / f'Parishes{p}-lod1.fgb') if f.exists())
    parts = [gpd.read_file(held(p))[['id', 'name_en', 'geometry']].assign(province=p) for p in PROVINCES]
    parishes = gpd.GeoDataFrame(pd.concat(parts, ignore_index=True), crs=parts[0].crs).to_crs(29902)
    counties = gpd.read_file(maps / 'Counties_Ireland_1915_2026-11-21.fgb').to_crs(29902)
    baronies = gpd.read_file(maps / 'Baronies_AllIreland.fgb').to_crs(29902)
    return parishes, counties, baronies


def likeness(row, choice, expected):
    """How well a printed row fits a parish of the map: its name, its barony where printed, and whether it has the
    people the townland tables give that parish."""
    want, have = fold(row['name']), fold(choice['name'])
    named = difflib.SequenceMatcher(None, want, have).ratio() if want else 0
    if want and len(want) >= 4 and (have.endswith(want) or have.startswith(want)):
        named = max(named, .8)      # a name whose first or last letters were lost
    people = expected.get(choice['id'])
    peopled = bool(people) and not row['part'] and abs(people - row['persons']) <= max(6, .08 * people)
    if row['barony'] and named >= .85:
        named += .1 if difflib.SequenceMatcher(None, fold(row['barony']), fold(choice['barony'])).ratio() > .7 else -.2
    return named, peopled


def place(rows, choices, expected):
    """The parish of each printed row, or None. Both lists run in alphabetical order, so the best joint placing that
    keeps the order is taken, and a row is then kept only where its name is near enough, or its people settle it."""
    choices = sorted(choices, key=lambda c: (fold(c['name']), c['id']))
    n, m = len(rows), len(choices)
    fit = [[likeness(r, c, expected) for c in choices] for r in rows]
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
                    or (peopled and sum(f[1] for f in fit[i - 1][max(0, j - 4):j + 3]) == 1):
                out[i - 1] = choices[j - 1]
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
    out = []
    for r in parishes.itertuples():
        whole = sum(shares[r.n].values()) or 1
        out.append({'id': r.id, 'name': r.name_en or '', 'province': r.province, 'barony': inside.get(r.n) or '',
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
        with open(f, encoding='utf-8') as h:
            for r in csv.DictReader(h):
                same = key.get((county_key(r['County']), fold(r['Parish'])), [])
                if len(same) > 1:
                    same = [p for p in same if fold(p['barony']) == fold(r['Barony'])] or same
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
    for year in YEARS:
        got = collections.defaultdict(lambda: collections.defaultdict(list))     # parish id -> county -> rows
        lost = []
        for d in books[year]:
            rows, whole, adds = county_rows(d)
            county = county_key(d['county'])
            hit = 0
            printed = []
            for r in rows:
                name, barony, part = printed_name(r)
                printed.append({'name': name, 'barony': barony, 'part': part, 'persons': r['v']['persons'], 'row': r})
            spots = place(printed, by_county[county], {p['id']: people.get((p['id'], county, year)) for p in by_county[county]})
            for x, p in zip(printed, spots):
                if p is None:
                    lost.append((d['county'], x['name'], x['persons']))
                    continue
                hit += 1
                got[p['id']][county].append((x['row'], adds, x['name']))
            report.append({'county': d['county'], 'year': year, 'part': d['part'], 'parishes': len(rows), 'add up': sum(r['ok'] for r in rows),
                           'county total': whole['v']['persons'] if whole else '', 'sum': sum(r['v']['persons'] for r in rows), 'adds': adds, 'on the map': hit})
        table = []
        for p in parishes:
            mine = got.get(p['id'])
            if not mine:
                continue
            rows = [x for c in mine.values() for x in c]
            v = collections.Counter()
            for r, *_ in rows:
                v.update({k: r['v'].get(k, 0) for k in r['v']})
            missing = [c for c, a in p['counties'].items() if a >= .05 and c not in mine]
            why = [*(['row does not add up'] if not all(sure(r) for r, *_ in rows) else []), *(['part of the parish not read'] if missing else [])]
            e = {'id': p['id'], 'Geography': p['name'], 'Barony': p['barony'], 'County': ', '.join(sorted(c.title() for c in mine)), 'Province': p['province'],
                 'Persons': v['persons'], 'Males': v['males'], 'Females': v['females']}
            for column, key in GROUPS:
                e[column] = v[key]
            for column, key in GROUPS:
                e[f'{column}_pct'] = round(100 * v[key] / v['persons'], 2) if v['persons'] and not why else ''
            e['Unclear'] = '; '.join(why)
            e['Pages'] = ' '.join(f"{c.title()}:{'+'.join(sorted({str(r['page']) for r, *_ in x}, key=int))}" for c, x in mine.items())
            table.append(e)
        table.sort(key=lambda e: (e['County'], e['Geography'], e['id']))
        if table:
            with open(out / f'ireland-{year}-parish-religion.csv', 'w', encoding='utf-8', newline='') as f:
                w = csv.DictWriter(f, list(table[0]), lineterminator='\n')
                w.writeheader()
                w.writerows(table)
        say(year, 'parishes', len(table), 'clear', sum(not e['Unclear'] for e in table), 'persons', sum(e['Persons'] for e in table), 'not placed', len(lost), lost[:12])
    return report


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    result = main(os.environ['PARISH_READINGS'], Path(os.environ['CIVGRAPH_MAPS_DIR']) / 'baronies-parishes', Path(sys.argv[1]), Path(sys.argv[2]))
    for line in result:
        if not line['adds'] or line['on the map'] < line['parishes']:
            print(line)
