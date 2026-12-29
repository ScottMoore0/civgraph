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
# Shapes not named "Part of": a detached portion, or a second shape of the townland's name in its parish or beside it. Each was read
# on the page: the books print one line, of the acres of all the shapes together, or lines that add up to them. Where the earlier
# books print the main shape alone (Island More, Drumard Jones, Killester Demesne and nine more) the shape is not in this list.
# Beggarsbush (Dublin, 50617) is drawn in two parishes, and printed in one line in the first: 116 acres 2 roods 21 perches in 1851,
# before the parish of St. Bartholomew was made.
BY_HAND = {
    'antrim': {'876': '965', '920': '965', '1664': '1597'},
    'armagh': {'6446': '6329', '9198': '9190', '9216': '9224', '9264': '9280'},
    'carlow': {'12': '44613', '32715': '39247', '32716': '47939'},
    'clare': {'5461': '7131'},
    'cork': {'1959': '24968', '1960': '24968', '1961': '24968', '2111': '24968', '40418': '25539', '40419': '25539'},
    'donegal': {'4753': '22138', '5579': '46495'},
    'down': {'3348': '3220', '5262': '5083', '5643': '5636', '7095': '7182', '7646': '7602', '7877': '7810', '7977': '8009', '9561': '9549', '9562': '9549', '9565': '9559'},
    'dublin': {'1874': '16696', '1905': '16696', '39148': '4890', '39454': '4890', '39503': '4890', '50376': '32993', '50538': '50540', '50569': '50568', '50617': '50631', '50778': '50776', '50782': '50784', '5771': '27538'},
    'galway': {'18955': '22167', '31017': '31118'},
    'kildare': {'42659': '43513'},
    'laois': {'36096': '37061'},
    'londonderry': {'770': '724', '2209': '2248'},
    'longford': {'4986': '11695'},
    'mayo': {'21279': '40263'},
    'tipperary': {'40135': '40136'},
    'tyrone': {'2734': '2544', '3611': '3617', '3624': '3662', '3898': '3919', '4313': '4370', '5041': '4745', '5888': '5763', '6036': '5935'},
    'waterford': {'39441': '22888', '39629': '7766', '42875': '43792', '43041': '43792'},
}
PART = re.compile(r'\bpart of\b', re.I)
BOOKS = ('1891', '1851', '1901', '1911')
FIGURES = re.compile(r'^(Population|Houses|Inhabited|Acres|Valuation|Males|Females)_\d')


def plain(name):
    return re.sub(r'\W', '', re.sub(r'\[.*?\]|\bpart of\b|\(detached.*?\)', '', name.lower()))


def printed(row, drawn):
    """The acres the books print, a book's that stand or two books' that agree: of several, those nearest the acres drawn, as
    the map has the bounds of one time (Kilkeeran in Mayo is drawn as the books of 1901 and 1911 have it)."""
    unclear = row['Unclear'].split(', ')
    a = {b: float(row[f'Acres_{b}']) for b in BOOKS if row[f'Acres_{b}']}
    stand = [v for b, v in a.items() if f'area {b}' not in unclear or any(k != b and abs(o - v) <= .02 * v for k, o in a.items())]
    return min(stand, key=lambda v: abs(v - drawn), default=None)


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
        if i not in of[whole]:
            of[whole].append(i)
    for whole, pieces in of.items():
        drawn = round(sum(sizes.get(i) or 0 for i in (whole, *pieces)), 2)
        a = printed(land[whole], drawn)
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
