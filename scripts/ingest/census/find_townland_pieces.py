"""Finds the townlands the maps draw in pieces and the census prints in one line: a shape named "Part of X" that no book gives a
line, in X's own parish, where the acres printed for X are those of X's shape and all its pieces together.
Writes townland-pieces.json, {county: {id of the piece: key of the townland}}. A townland whose acres do not fit is left out.

python find_townland_pieces.py <tables> <areas.json> [<list.csv>]      <list.csv>: every piece looked at, taken or not, and why"""
import collections
import csv
import json
import re
import sys
from pathlib import Path

from history_townlands import COUNTIES, HERE, SECOND, close

PIECES = HERE / 'townland-pieces.json'
# Drawn in two parishes, and printed in one line in the first: Beggarsbush (Dublin), 116 acres 2 roods 21 perches in 1851, before the
# parish of St. Bartholomew was made.
BY_HAND = {'dublin': {'50617': '50631'}}
PART = re.compile(r'\bpart of\b', re.I)
BOOKS = ('1891', '1851', '1901', '1911')
FIGURES = re.compile(r'^(Population|Houses|Inhabited|Acres|Valuation|Males|Females)_\d')


def plain(name):
    return re.sub(r'\W', '', re.sub(r'\[.*?\]|\bpart of\b|\(detached.*?\)', '', name.lower()))


def printed(row):
    """The acres the books print: a book's that stand, or two books' that agree."""
    unclear = row['Unclear'].split(', ')
    a = {b: float(row[f'Acres_{b}']) for b in BOOKS if row[f'Acres_{b}']}
    return next((v for b, v in a.items() if f'area {b}' not in unclear or any(k != b and abs(o - v) <= .02 * v for k, o in a.items())), None)


def pieces_of(rows, land, sizes, by_hand):
    """(piece, townland or None, printed acres, acres drawn together, what was found) of one county's rows."""
    blank = lambda i: not any(v for t in (rows, land) for k, v in t[i].items() if FIGURES.match(k))
    places = collections.defaultdict(lambda: ([], []))
    for i, r in rows.items():
        if not r['Same_ground_as']:
            part = PART.search(r['Geography'])
            if part and blank(i):
                places[r['Parish'], plain(r['Geography'])][0].append(i)
            elif not blank(i):
                places[r['Parish'], plain(r['Geography'])][1].append(i)
    of = collections.defaultdict(list)
    for pieces, wholes in places.values():
        for i in pieces:
            if len(wholes) == 1:
                of[wholes[0]].append(i)
            else:
                yield i, None, None, None, 'no townland of the name has figures' if not wholes else 'more than one of the name'
    for i, whole in by_hand.items():
        of[whole].append(i)
    for whole, pieces in of.items():
        a, drawn = printed(land[whole]), round(sum(sizes.get(i) or 0 for i in (whole, *pieces)), 2)
        found = 'no acres printed' if a is None else 'fits' if close(a, drawn) else 'acres do not fit'
        for i in pieces:
            yield i, whole, a, drawn, found


def main(tables, areas, listed=None):
    sizes, out, lines = json.loads(Path(areas).read_text(encoding='utf-8')), {}, []
    for slug in sorted(sizes):
        name = COUNTIES.get(slug, slug).lower()
        people, houses, land = ({r['Id']: r for r in csv.DictReader(open(Path(tables) / f'{name}-{t}.csv', encoding='utf-8'))} for t in ('people', 'houses', 'land'))
        both = {i: {**houses[i], **people[i]} for i in people if i not in SECOND.get(name, {})}
        for i, whole, a, drawn, found in pieces_of(both, land, sizes[slug], BY_HAND.get(name, {})):
            lines.append([name, i, people[i]['Geography'], people[i]['Parish'], sizes[slug].get(i), whole, whole and people[whole]['Geography'], whole and sizes[slug].get(whole), a, drawn, found])
            if found == 'fits':
                out.setdefault(name, {})[i] = f'tl-{name}-{whole}'
    PIECES.write_text('{\n' + ',\n'.join(f' {json.dumps(k)}: {json.dumps(dict(sorted(v.items(), key=lambda x: int(x[0]))))}' for k, v in out.items()) + '\n}\n', encoding='utf-8', newline='\n')
    if listed:
        with open(listed, 'w', encoding='utf-8', newline='') as f:
            w = csv.writer(f, lineterminator='\n')
            w.writerow(['County', 'Piece', 'Piece_name', 'Parish', 'Piece_acres', 'Townland', 'Townland_name', 'Townland_acres_drawn', 'Acres_printed', 'Acres_drawn_together', 'Found'])
            w.writerows(lines)
    return collections.Counter(x[-1] for x in lines)


if __name__ == '__main__':
    print(dict(main(*sys.argv[1:])))
