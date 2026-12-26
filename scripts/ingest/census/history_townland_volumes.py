"""The lines of the 1861 and 1871 townland volumes, by townland: the folder history_townlands.py reads as TOWNLAND_VOLUMES.

The volumes' copies are compressed until 3, 5 and 8 look alike, so a machine reader trained on figures the county books had
already confirmed read them, each page by a net that had not seen it; the copies' own hidden text, where it has a clean
number, is a second reading. This finds whose line each is, and keeps of each cell what a reader was sure of. Whether a
figure counts is not decided here: see history_townlands.borne_out().

A line is a townland's where three or more of its figures are ones the tables already stand by and no other townland comes
near; or by its name, under the parish of the lines around it, where its acres are the townland's too or two of its figures
are, and nothing sure in it says otherwise. One line, one townland.

Usage: python history_townland_volumes.py <tables> <areas.json> <out> <rows.json>...
  tables   the folder an earlier build of history_townlands.py wrote, made without the volumes
  rows     one file a volume, 1861...json or 1871...json: [{page, y, n, label, v: {measure: [figure, how sure]}, text:
           {measure: figure}, acres: [figure, how sure]}], in the order printed
"""
import collections
import csv
import json
import re
import sys
from pathlib import Path

import townland_census_lib as lib

YEARS = {'1861': ('1841', '1851', '1861'), '1871': ('1841', '1851', '1861', '1871')}
SEXES = {'1861': ('p1861', 'm1861', 'f1861'), '1871': ('p1871', 'm1871', 'f1871')}
SURE = .9
FILES = {'offaly': 'King_s', 'laois': 'Queen_s'}
NOT_A_TOWNLAND = r'(?i)\bto[tl][ae]l|parish|barony|\bpart of\b|\bpt\.? of\b|\bT\.|\bworkhouse\b'


def known(folder, county):
    """{townland id: name, parish, the figures the tables stand by, the acres the county books print}"""
    rows = lambda table: csv.DictReader(open(Path(folder) / f'{county}-{table}.csv', encoding='utf-8'))
    houses, land = ({r['Id']: r for r in rows(t)} for t in ('houses', 'land'))
    out = {}
    for r in rows('people'):
        h, a, t = houses[r['Id']], land[r['Id']], {}
        for y in YEARS['1871']:
            for m, row, column in ((f'p{y}', r, f'Population_{y}'), (f'h{y}', h, f'Houses_{y}')):
                if row[column] != '' and y not in row['Unclear'].split():
                    t[m] = int(row[column])
        printed = [float(a[f'Acres_{y}']) for y in ('1851', '1891', '1901') if a[f'Acres_{y}'] and f'area {y}' not in a['Unclear']]
        out[r['Id']] = {'id': r['Id'], 'name': r['Geography'], 'parish': r['Parish'], 'figures': t, 'acres': printed, 'map': 0}
    return out


def plain(label):
    return re.sub(r'(?i)\b(townland|t.?land)\b', '', re.sub(r"[^A-Za-z() ,.'&-]", ' ', label or '')).strip(" ,.'-")


def by_figures(rows, places, least=3):
    """{index of a row: townland id} by the figures already known."""
    having = collections.defaultdict(list)
    for g in places.values():
        for m, v in g['figures'].items():
            if v > 0:
                having[m, v].append(g['id'])
    found = []
    for i, r in enumerate(rows):
        if r['n'] < 3 or not r['v'] or re.search(NOT_A_TOWNLAND, r['label'] or ''):
            continue
        alike = collections.Counter(g for m, (v, _) in r['v'].items() if v > 0 for g in having.get((m, v), ()))
        best = []
        for g, k in alike.items():
            if k < least:
                continue
            t = places[g]['figures']
            other = sum(m in t and t[m] != v and q > SURE for m, (v, q) in r['v'].items())
            big = sum(t.get(m) == v >= 10 for m, (v, _) in r['v'].items())
            name = lib.name_similarity(plain(r['label']), places[g]['name']) if r['label'] else 0
            if (name >= .55 or k >= 5 and big >= 3) and k + big > other:
                best.append((k + big - other + 2 * name, g))
        best.sort(reverse=True)
        if best and (len(best) == 1 or best[0][0] - best[1][0] >= 1.5):
            found.append((best[0][0], i, best[0][1]))
    out, taken = {}, set()
    for _, i, g in sorted(found, reverse=True):
        if g not in taken:
            taken.add(g)
            out[i] = g
    return out


def parishes_around(rows, whose, places, reach=25):
    """{index of a row: the parishes of the nearest known lines above and below it, no total between}"""
    out = collections.defaultdict(set)
    for order in (range(len(rows)), range(len(rows) - 1, -1, -1)):
        parish, age = None, 0
        for i in order:
            if re.search(r'(?i)\bto[tl][ae]l', rows[i]['label'] or ''):
                parish = None
            if parish and age < reach:
                out[i].add(parish)
            age += 1
            if i in whose:
                parish, age = places[whose[i]]['parish'], 0
    return out


def acres_agree(read, sure, place):
    """True, False, or None where it cannot be told."""
    if not read:
        return None
    if place['acres']:
        if any(abs(int(x) - read) <= 1 for x in place['acres']):
            return True
        return False if sure >= SURE and min(abs(x - read) / max(x, read) for x in place['acres']) > .05 else None
    size = place['map']
    if size > 1:
        if abs(read - size) <= max(1.5, .03 * size):
            return True
        return False if sure >= SURE and abs(read - size) > max(4, .15 * size) else None
    return None


def by_name(rows, whose, places, blind=False):
    """{index of a row: townland id} for the townlands no row has yet. blind: every row already found is placed again as if
    none of its figures were known, to see how often name, parish and acres go wrong."""
    around, taken, free = parishes_around(rows, whose, places), set(whose.values()), collections.defaultdict(list)
    for g in places.values():
        if blind or g['id'] not in taken:
            free[g['parish']].append(g)
    found = []
    for i, r in enumerate(rows):
        name = plain(r['label'])
        if r['n'] < 3 or len(name) < 3 or not r['v'] or (i in whose) != blind or re.search(NOT_A_TOWNLAND, r['label']):
            continue
        read, sure = r.get('acres') or (None, 0)
        for parish in around[i]:
            for g in free[parish]:
                score = max(lib.name_similarity(name, x) for x in {g['name'], *g['name'].split(' or ')})
                if score < .68:
                    continue
                agree, t = acres_agree(read if sure >= .6 else None, sure, g), {} if blind else g['figures']
                same = [v for m, (v, _) in r['v'].items() if t.get(m) == v > 0]
                other = sum(m in t and t[m] != v and q >= SURE for m, (v, q) in r['v'].items())
                if agree is False or other > len(same):
                    continue
                if score >= .85 and (agree or len(same) >= 2 and max(same) >= 5) or agree and (blind or len(same) >= 2 or not t):
                    found.append((score + bool(agree) + .2 * len(same) - .2 * other, i, g['id']))
    rows_of, places_of = collections.defaultdict(list), collections.defaultdict(list)
    for x in sorted(found, reverse=True):
        rows_of[x[1]].append(x)
        places_of[x[2]].append(x)
    alone = lambda x, among: among[0] is x and (len(among) == 1 or x[0] - among[1][0] >= .15)
    return {x[1]: x[2] for x in found if alone(x, rows_of[x[1]]) and alone(x, places_of[x[2]])}


def line(book, row):
    """What the readers made out: the machine reader's figures where it was sure, or another reading or the men and women
    bear it out (first), and that other reading (second)."""
    first, second, text = {}, {}, row.get('text') or {}
    whole, men, women = SEXES[book]
    for m in [k + y for y in YEARS[book] for k in 'ph']:
        if m not in row['v']:
            continue
        v, q = row['v'][m]
        again = text.get(m)
        if m == whole and men in row['v'] and women in row['v']:
            both = row['v'][men][0] + row['v'][women][0]
            if both != v and again != v:
                continue
            again = both if again is None and q >= SURE else again
        if v > 0 and (q >= SURE or again == v):
            first[m] = v
            if again is not None:
                second[m] = again
    return {'page': row['page'], 'label': row['label'], 'first': first, 'second': second}


def main(tables, areas, out, files):
    areas = json.loads(Path(areas).read_text(encoding='utf-8'))
    counties = sorted(f.name[:-len('-people.csv')] for f in Path(tables).glob('*-people.csv'))
    places = {c: known(tables, c) for c in counties}
    for c in counties:
        for i, a in areas.get(FILES.get(c, c.title()), {}).items():
            if i in places[c]:
                places[c][i]['map'] = a or 0
    lines, tally = collections.defaultdict(dict), collections.Counter()
    for f in files:
        book, rows = Path(f).name[:4], json.loads(Path(f).read_text(encoding='utf-8'))
        # each page is the county's most of whose figures are on it
        votes = collections.defaultdict(collections.Counter)
        for c in counties:
            for i in by_figures(rows, places[c], 4):
                votes[rows[i]['page']][c] += 1
        for c in sorted({v.most_common(1)[0][0] for v in votes.values()}):
            pages = {p for p, v in votes.items() if v.most_common(1)[0][0] == c and v[c] >= 3}
            mine = [r for r in rows if r['page'] in pages]
            whose = by_figures(mine, places[c])
            blind = by_name(mine, whose, places[c], blind=True)
            named = by_name(mine, whose, places[c])
            tally[book, 'by figures'] += len(whose)
            tally[book, 'by name'] += len(named)
            tally[book, 'placed blind'] += len(blind)
            tally[book, 'placed blind, wrong'] += sum(whose[i] != g for i, g in blind.items())
            print(book, c, 'pages', len(pages), 'by figures', len(whose), 'by name', len(named), 'of', len(places[c]), flush=True)
            for i, g in {**whose, **named}.items():
                lines[c].setdefault(book, {})[g] = line(book, mine[i])
    Path(out).mkdir(parents=True, exist_ok=True)
    for c, books in lines.items():
        (Path(out) / f'{FILES.get(c, c.title())}.json').write_text(json.dumps(books, ensure_ascii=False, separators=(',', ':')), encoding='utf-8', newline='\n')
    print(dict(tally))


if __name__ == '__main__':
    main(*sys.argv[1:4], sys.argv[4:])
