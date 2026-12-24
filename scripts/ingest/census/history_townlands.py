"""Every townland in the printed census tables, 1841 to 1911: data/census/derived/townlands/<county>-<table>.csv,
table = people, houses, land or about (males and females, barony, and the
printed pages), one row a townland of the site's townland maps.

Read from the county books of 1851, 1891, 1901 and 1911 (CSO historical reports). The readings are not in git:
  TOWNLAND_SERIES   the townland series' folder (volumes/, crosswalk/): townland_census_pass2_county.py
  TOWNLAND_LAND     areas and valuations read from the same pages (<county>-<year>-<part>.json)
  TOWNLAND_AREAS    each map townland's area in acres (json: county file -> id -> acres)

What a figure must pass to be given as it stands:
  - the townlands of its parish or division add to the printed total it stands under, or
  - a later book prints the same figure for the same townland.
and the book's lines must cover the townland's ground (its printed acres near the map's, or near the other books').
Otherwise it is given and named in the row's Unclear column, and no map or change uses it.
Which townland a printed row is: its name within its parish (townland_census_match.py), and its printed area against
the map's. A row whose name was not found is also taken by its printed area: the same acres, roods and perches as one
townland in another book, with a like name. A townland printed in parts is their sum.
"""
import collections
import csv
import difflib
import json
import os
import re
import sys
from pathlib import Path

from history_deds_1911 import titled

HERE = Path(__file__).resolve().parent
YEARS = (1841, 1851, 1861, 1871, 1881, 1891, 1901, 1911)
BOOKS = ('1851', '1891', '1901', '1911')
# The book each year is taken from, then the later books that print it again.
BOOKS_OF = {1841: ('1851',), 1851: ('1851', '1891'), 1861: ('1891',), 1871: ('1891',), 1881: ('1891', '1901'),
            1891: ('1891', '1901', '1911'), 1901: ('1901', '1911'), 1911: ('1911',)}
SEXES = (1841, 1851, 1891, 1901, 1911)
COUNTIES = {"King_s": 'Offaly', "Queen_s": 'Laois'}
NI = {'Antrim', 'Armagh', 'Down', 'Fermanagh', 'Londonderry', 'Tyrone'}
# Limerick 1901 was read from page images 1 to 73 of a book whose copy online has them at 803 to 875.
PAGE_SHIFT = {('Limerick', '1901'): 802}


def written(name):
    """A name of the gazetteer, or '' where the map leaves it blank (which reads as nan)."""
    return '' if name is None or str(name).strip().lower() == 'nan' else titled(name)


SQ_KM_PER_ACRE = 0.0040468564


def letters(name):
    name = re.sub(r'\(.*?\)', '', name or '').upper()
    return re.sub(r'[^A-Z]', '', re.sub(r'\bTOWNLAND\b|\bT.?LAND\b', '', name))


def like(a, b):
    return difflib.SequenceMatcher(None, letters(a), letters(b)).ratio()


def acres(arp):
    return arp[0] + arp[1] / 4 + arp[2] / 160


def close(a, b):
    """The same extent, as near as two surveys come."""
    return abs(a - b) <= max(3, 0.05 * b)


class Row:
    """One printed line of a book: a townland, or a part of one."""

    def __init__(self, book, rec, cross, land, passed):
        self.book, self.page, self.label = book, rec['page'], rec['label'] or ''
        self.parish, self.ded = rec.get('parish') or '', rec.get('ded') or ''
        self.values, self.passed = rec['values'], passed
        self.town = rec['kind'] == 'town'
        self.adds = rec['arith'] != 'failed'
        self.weak = {c for f in rec.get('flags', []) if f.startswith('weak:') for c in f[5:].split(',')} if not passed else set()
        self.id = re.sub(r'\.0$', '', (cross or {}).get('townland_id', ''))
        self.match = (cross or {}).get('match', '')
        self.area, self.area_ok, self.val, self.val_ok = None, False, None, False
        if land:
            for name, key in (('area', 'area'), ('val', 'val')):
                e = land.get(key)
                if not e:
                    continue
                v = list(e['v'])
                for i, old, _ in e['reread']:
                    v[i] = old
                if any(v):
                    setattr(self, name, tuple(v))
                    setattr(self, name + '_ok', e['check'] == 'met' and not e['reread'])


def load(series, land_dir, slug):
    cross = {}
    with open(series / 'crosswalk' / f'{slug}-matches.csv', encoding='utf-8') as f:
        for r in csv.DictReader(f):
            cross[(r['barony'], r['parish'], r['ded'], r['census_name'])] = r
    books = {}
    for book in BOOKS:
        path = series / 'volumes' / f'{slug}-{book}.json'
        if not path.exists():
            continue
        d = json.loads(path.read_text(encoding='utf-8'))
        met = {(c.get('part', 1), *m) for c in d['checks'] if c['status'] in ('met', 'printing-error') for m in c['members']}
        land = {}
        for p in land_dir.glob(f'{slug}-{book}-*.json'):
            part = int(p.stem.rsplit('-', 1)[1])
            for r in json.loads(p.read_text(encoding='utf-8'))['rows']:
                land[(part, r['page'], r['y'])] = r
        rows = []
        for r in d['records']:
            k = (r.get('part', 1), r['page'], r['y'])
            x = cross.get((r.get('barony') or '', r.get('parish') or '', r.get('ded') or '', r['label'] or ''))
            rows.append(Row(book, r, x, land.get(k), k in met and r['arith'] != 'failed'))
        books[book] = rows
    return books


def settle_places(books, gaz, sizes):
    """Give each row the townland it is, by name and by area; returns how many were moved each way."""
    n = collections.Counter()
    for rows in books.values():
        for r in rows:
            # the loosest name matches stand only where the area agrees
            if r.match == 'parish-fuzzy' and not (r.area and r.id in sizes and close(acres(r.area), sizes[r.id])):
                r.id = ''
                n['loose name dropped'] += 1
    by_area = collections.defaultdict(set)
    for rows in books.values():
        for r in rows:
            if r.id and r.area and r.id in sizes and close(acres(r.area), sizes[r.id]):
                by_area[r.area].add(r.id)
    for rows in books.values():
        used = {r.id for r in rows if r.id}
        for r in rows:
            if r.id or not r.area or r.town:
                continue
            ids = [i for i in by_area.get(r.area, ()) if i not in used and like(r.label, gaz[i]['name']) >= .55]
            if len(ids) == 1:
                r.id, r.match = ids[0], 'area'
                n['found by area in another book'] += 1
                continue
            a = acres(r.area)
            near = [i for i, g in gaz.items() if i not in used and i in sizes and abs(sizes[i] - a) <= max(1, .01 * a)
                    and like(r.label, g['name']) >= .8]
            if len(near) == 1:
                r.id, r.match = near[0], 'area'
                n['found by area on the map'] += 1
    # a townland printed in two parts of which one was found: the other has its name and the acres still wanting
    for rows in books.values():
        mine = collections.defaultdict(list)
        for r in rows:
            if r.id and not r.town:
                mine[r.id].append(r)
        free = [r for r in rows if not r.id and r.area and not r.town]
        for i, found in mine.items():
            if i not in sizes or any(not r.area for r in found):
                continue
            wanting = sizes[i] - sum(acres(r.area) for r in found)
            if wanting <= max(3, .05 * sizes[i]):
                continue
            part = [r for r in free if not r.id and abs(acres(r.area) - wanting) <= max(3, .05 * sizes[i]) and like(r.label, gaz[i]['name']) >= .85]
            if len(part) == 1:
                part[0].id, part[0].match = i, 'area'
                n['second part found'] += 1
    return n


def townland_rows(rows, size):
    """The printed rows that make up one townland: all of them, unless one alone has its area (another townland of the name)."""
    if len(rows) > 1 and size and all(r.area for r in rows):
        whole = sum(acres(r.area) for r in rows)
        alone = [r for r in rows if close(acres(r.area), size)]
        if not close(whole, size) and len(alone) == 1:
            return alone
    return rows


def group_col(column):
    return {'p': 'p', 'm': 'p', 'f': 'p'}.get(column[0], 'h')


def total(rows, column):
    """(sum of a column over a townland's rows, whether every row passed), or None where a row lacks it."""
    if not rows or any(r.values.get(column) is None for r in rows):
        return None
    return sum(r.values[column] for r in rows), all(r.passed for r in rows)


def figure(own, year, kind, ground):
    """The figure of a year and whether it stands: from its own book, or as a later book has it."""
    seen = []
    for book in BOOKS_OF[year]:
        t = total(own.get(book), f'{kind}{year}')
        if t is not None:
            seen.append((book, t[0], t[1] and ground[book]))
    if not seen:
        return None, False
    first = seen[0]
    if first[2]:
        return first[1], True
    same = any(v == first[1] for _, v, _ in seen[1:])
    if same and first[1] > 0 and ground[first[0]]:
        return first[1], True
    sure = [s for s in seen[1:] if s[2]]
    return (sure[0][1], True) if sure else (first[1], False)


def pounds(v):
    return round(v[0] + v[1] / 20 + v[2] / 240, 2)


def land(own, book, name):
    rows = own.get(book)
    if not rows or any(getattr(r, name) is None for r in rows):
        return None, False
    parts = [getattr(r, name) for r in rows]
    return sum(acres(p) if name == 'area' else pounds(p) for p in parts), all(getattr(r, name + '_ok') for r in rows)


def county(slug, series, land_dir, sizes):
    with open(series.parent / 'gazetteer' / f'{slug.replace("_", chr(39))}.csv', encoding='utf-8') as f:
        gaz = {re.sub(r'\.0$', '', r['id']): r for r in csv.DictReader(f) if r['id'] not in ('', 'nan')}     # a few of the map's rows have no id to join by
    books = load(series, land_dir, slug)
    n = settle_places(books, gaz, sizes)
    own = collections.defaultdict(lambda: collections.defaultdict(list))
    for book, rows in books.items():
        for r in rows:
            if r.id and not r.town:
                own[r.id][book].append(r)
    tables = ([], [], [], [])
    tally = collections.Counter()
    for i, g in gaz.items():
        mine = {b: townland_rows(rs, sizes.get(i)) for b, rs in own.get(i, {}).items()}
        size = sizes.get(i)
        areas = {b: land(mine, b, 'area') for b in BOOKS}
        # an area stands when its total does, when another book prints the same one, or when the map agrees
        for b, (a, ok) in list(areas.items()):
            if a is not None and not ok:
                again = any(o[0] is not None and abs(o[0] - a) < .01 for k, o in areas.items() if k != b)
                areas[b] = (a, again or bool(size and close(a, size)))
        # Whether each book's lines cover the townland's ground: within 15% of the map, or of what the other books print.
        # If not, a part was missed or the boundary was another, and the book's figures are not this townland's to compare.
        printed = [a for a, _ in areas.values() if a]
        ground = {}
        for b, (a, _) in areas.items():
            others = sorted(x for x in printed if x is not a)
            usual = others[len(others) // 2] if len(others) > 1 else None
            ground[b] = a is None or any(t and abs(a - t) <= max(4, .15 * t) for t in (size, usual))
            tally[f'ground differs {b}'] += not ground[b]
        base = {'Id': i, 'Geography': written(g['name']), 'Parish': written(g['parish']), 'County': COUNTIES.get(slug, slug)}
        about = {'Id': i, 'Barony': written(g['barony'])}
        p, un = dict(base), []
        for y in YEARS:
            v, ok = figure(mine, y, 'p', ground)
            p[f'Population_{y}'] = '' if v is None else v
            if v is not None and not ok:
                un.append(str(y))
            tally[f'p{y}'] += v is not None
            tally[f'p{y} stands'] += v is not None and ok
        for y in SEXES:
            m, f = figure(mine, y, 'm', ground), figure(mine, y, 'f', ground)
            whole = m[0] is not None and f[0] is not None and p[f'Population_{y}'] == m[0] + f[0]
            about[f'Males_{y}'], about[f'Females_{y}'] = (m[0], f[0]) if whole else ('', '')
        p['Unclear'] = ' '.join(un)
        sure = {y: p[f'Population_{y}'] for y in YEARS if p[f'Population_{y}'] != '' and str(y) not in un}
        extent = lambda y: next((areas[b][0] for b in BOOKS_OF[y] if areas[b][0] is not None and areas[b][1]), size)
        for y in YEARS:
            a = extent(y)
            p[f'People_per_km2_{y}'] = round(sure[y] / (a * SQ_KM_PER_ACRE), 1) if y in sure and a and a >= 1 else ''
        for a, b in ((1841, 1851), (1841, 1911)):
            # the same ground at both dates, and enough people for a percentage to mean something
            alike = a == 1841 and b == 1851 or (extent(a) and extent(b) and abs(extent(a) - extent(b)) <= .1 * extent(b))
            p[f'Change_{a}_{b}_pct'] = round(100 * (sure[b] - sure[a]) / sure[a], 1) if alike and a in sure and b in sure and sure[a] >= 10 else ''
        h, un = dict(base), []
        for y in YEARS:
            v, ok = figure(mine, y, 'h', ground)
            h[f'Houses_{y}'] = '' if v is None else v
            if v is not None and not ok:
                un.append(str(y))
        for y in SEXES:
            v, _ = figure(mine, y, 'hi', ground)
            ok = all(r.adds for r in mine.get(BOOKS_OF[y][0], []))      # inhabited, empty and being built make the houses
            good = v is not None and h[f'Houses_{y}'] != '' and v <= h[f'Houses_{y}']
            h[f'Inhabited_{y}'] = v if good else ''
            h[f'People_per_house_{y}'] = round(sure[y] / v, 1) if good and ok and v and y in sure and str(y) not in un else ''
        h['Unclear'] = ' '.join(un)
        ld, un = dict(base), []
        for b in BOOKS:
            a, ok = areas[b]
            ld[f'Acres_{b}'] = '' if a is None else round(a, 2)
            if a is not None and not (ok and ground[b]):
                un.append(f'area {b}')
            v, vok = land(mine, b, 'val')
            ld[f'Valuation_{b}'] = '' if v is None else f'{v:.2f}'.rstrip('0').rstrip('.')
            if v is not None and not (vok and ground[b]):
                un.append(f'valuation {b}')
            ld[f'Pounds_per_acre_{b}'] = round(v / a, 2) if v is not None and vok and a and ok and ground[b] else ''
            tally[f'area {b}'] += a is not None; tally[f'area {b} stands'] += a is not None and ok
            tally[f'val {b}'] += v is not None; tally[f'val {b} stands'] += v is not None and vok
        ld['Unclear'] = ', '.join(un)
        about['Pages'] = ' '.join(f'{b}:{"+".join(sorted({str(r.page + PAGE_SHIFT.get((slug, b), 0)) for r in mine[b]}, key=int))}' for b in BOOKS if mine.get(b))
        for table, row in zip(tables, (p, h, ld, about)):
            table.append(row)
        tally['townlands'] += 1
        tally['with any figure'] += bool(mine)
    return tables, n, tally


def write(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='') as f:
        w = csv.DictWriter(f, list(rows[0]), lineterminator='\n')
        w.writeheader()
        w.writerows(rows)


def main(out, slugs):
    series, land_dir = Path(os.environ['TOWNLAND_SERIES']), Path(os.environ['TOWNLAND_LAND'])
    sizes = json.loads(Path(os.environ['TOWNLAND_AREAS']).read_text(encoding='utf-8'))
    every = collections.Counter()
    for slug in slugs or sorted(sizes):
        tables, n, tally = county(slug, series, land_dir, sizes[slug])
        name = COUNTIES.get(slug, slug).lower()
        order = {r['Id']: (r['Geography'], int(r['Id'])) for r in tables[0]}
        for table, rows in zip(('people', 'houses', 'land', 'about'), tables):
            rows.sort(key=lambda r: order[r['Id']])
            write(out / f'{name}-{table}.csv', rows)
        every.update(tally)
        print(name, dict(n), {k: v for k, v in tally.items() if k in ('townlands', 'with any figure')},
              ' '.join(f'{y}:{tally[f"p{y} stands"]}/{tally[f"p{y}"]}' for y in YEARS))
    return every


if __name__ == '__main__':
    every = main(Path(sys.argv[1]), sys.argv[2:])
    print(json.dumps(every))
