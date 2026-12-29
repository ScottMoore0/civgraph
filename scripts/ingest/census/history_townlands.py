"""Every townland in the printed census tables, 1841 to 1911: data/census/derived/townland-tables-8/<county>-<table>.csv,
table = people, houses, land or about (males and females, barony, and the
printed pages), one row a townland of the site's townland maps.

Read from the county books of 1851, 1891, 1901 and 1911 (CSO historical reports). The readings are not in git:
  TOWNLAND_SERIES   the townland series' folder (volumes/, crosswalk/): townland_census_pass2_county.py
  TOWNLAND_LAND     areas and valuations read from the same pages (<county>-<year>-<part>.json)
  TOWNLAND_AREAS    each map townland's area in acres (json: county file -> id -> acres)

  TOWNLAND_READINGS second and third readings by eye (history_townland_readings.py); may be left out
  TOWNLAND_GAPS     readings made to fill gaps, and the townlands of lines nobody had (history_townland_gaps.py); may be left out
  TOWNLAND_1881     figures of the 1881 book by townland id, read by eye (<county>.csv); may be left out
  TOWNLAND_VOLUMES  the lines of the 1861, 1871 and 1881 volumes by townland id, read by a machine reader (<county>.json:
                    history_townland_volumes.py); may be left out. They bear a figure out (borne_out()), and show where
                    a line is another townland's or its houses were cut a line out (put_right_by_volumes(), houses_a_line_out())
  TOWNLAND_STRICT   1: a printed total confirms nothing (to count what rests on totals alone)
  TOWNLAND_SHOW     1: prints the lines the volumes moved, and those whose houses they left out

What a figure must pass to be given as it stands:
  - two readings made apart agree on it (the program's, those by eye, a second machine reader's, or two books that print it), or
  - the program read it, no other reading differs, and the townlands of its parish or division then added to the printed
    total. No reading is ever chosen because a total comes out.
and the book's lines must cover the townland's ground (its printed acres near the map's, or near the other books'). Where two
books print the same acres for the one line under its very name and parish, the bounds or the map are what differ, and the
line is the townland's (same_ground_twice). The second machine reader never learned from the county it reads: of 369,658
figures already confirmed by eye on which it agreed with the first, 115 were wrong, 1 in 3,200 (25 December 2026). The PDFs
held of the 1861 and 1871 volumes store one digit's shape for another's in places, so those two books settle nothing by
themselves, nor both together: a figure of theirs stands only with a county book or the page images of the 1881 book beside
it. The 1881 book is read from page images, twice; its figure stands unless two other books agree on another (26 December
2026; borne_out).
Otherwise it is given and named in the row's Unclear column, and no map or change uses it. Where two books print different
figures, the earlier book's is given and both are named in the about table's Books_differ.

Which townland a printed line is: its name within its parish (townland_census_match.py), and its printed area against
the map's or another book's. The parish or the area must agree, or the line is no townland's. Two lines are added
together only where the book splits one townland: their names say "part of", or their acres together are the townland's.
Otherwise each goes to the townland of its own parish and acres, and where neither settles it, none of them is used.
A figure printed once for several lines (a bracket) is no single townland's, and is left out: those the readings marked, and
those of townland-joint-figures.json, seen on the page afterwards (printed_for_several).
"""
import collections
import copy
import csv
import difflib
import itertools
import json
import os
import re
import sys
from pathlib import Path

from history_deds_1911 import titled
import history_townland_gaps as gaps
import history_townland_readings as readings

HERE = Path(__file__).resolve().parent
YEARS = (1841, 1851, 1861, 1871, 1881, 1891, 1901, 1911)
BOOKS = ('1851', '1891', '1901', '1911')
IMAGES = '1881 images'       # the 1881 book as read by machine from its page images; '1881' is the same book read by eye (Donegal)
VOLUMES = {'1861': (1841, 1851, 1861), '1871': (1841, 1851, 1861, 1871)}      # the townland volumes of these censuses, and the years whose people each prints
TOWNLAND_VOLUMES = {**VOLUMES, IMAGES: (1841, 1851, 1861, 1871, 1881)}
# The book each year is taken from, then the later books that print it again.
BOOKS_OF = {1841: ('1851', '1881'), 1851: ('1851', '1891', '1881'), 1861: ('1891', '1881'), 1871: ('1891', '1881'), 1881: ('1881', '1891', '1901'),
            1891: ('1891', '1901', '1911'), 1901: ('1901', '1911'), 1911: ('1911',)}
SEXES = (1841, 1851, 1891, 1901, 1911)
COUNTIES = {"King_s": 'Offaly', "Queen_s": 'Laois'}
NI = {'Antrim', 'Armagh', 'Down', 'Fermanagh', 'Londonderry', 'Tyrone'}
# Limerick 1901 was read from page images 1 to 73 of a book whose copy online has them at 803 to 875.
PAGE_SHIFT = {('Limerick', '1901'): 802}
# Counties whose book is two files, a riding each: a page of the second is cited as 1851b (history_townland_entries.py, RIDINGS).
TWO_FILES = {('Cork', '1851'), ('Tipperary', '1851')}
# Books whose scans cut the pence off: a valuation there is given only where two readings made it out.
PENCE_CUT_OFF = {('Queen_s', '1911'), ('Clare', '1901')}
# Cells left out by hand: (county, book, page, y, column). Kilross's 1891 people in the 1901 book read 173, a broken 8: the books
# of 1891 and 1911 have 178.
LEFT_OUT = {('Tipperary', '1901', 97, 1707, 'p1891'), ('Tipperary', '1891', 39, 1478, 'p1861')}      # the second: Killeisk, a blotted digit
STRICT = os.environ.get('TOWNLAND_STRICT') == '1'
# Townlands whose people and houses the books print once, under a bracket, for all of them together: county, the townlands (id and
# name), the years, and where it was seen. The tables have no form for a shared figure, so those cells are left blank.
JOINT = HERE / 'townland-joint-figures.json'
# The shapes that draw a place the maps have already drawn: the same record twice in a county's file or in two counties'
# files, or the piece a map keeps of a townland beside the whole of it. {county: {id: key of the place's own shape}}, from
# laying the 32 county files over one another (28 Dec 2026): at least nine tenths of the shape under the other, one name.
SECOND = json.loads((HERE / 'townland-second-shapes.json').read_text(encoding='utf-8'))
# The townlands drawn in pieces and printed in one line: {county: {id of a piece: key of the townland}} (find_townland_pieces.py).
# A piece's row has no figures of its own, only whose piece it is (Part_of) and whom it shares its line with (Shared_with).
PIECES = json.loads((HERE / 'townland-pieces.json').read_text(encoding='utf-8'))
# The shapes with no line of their own that some of the books print in one line with another shape of the townland, most of them
# across a county boundary moved in 1898: {county: {id: {of: key of the townland, books}}}. Taken from the acres (29 Dec 2026): the
# line's are those of the shapes together, and in the other books those of the townland's own shape alone.
BY_BOOK = json.loads((HERE / 'townland-parts-by-book.json').read_text(encoding='utf-8'))
TABLES = ('people', 'houses', 'land', 'about')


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
        self.y, self.part = rec.get('y', 0), rec.get('part', 1)
        self.book, self.page, self.label = book, rec['page'], rec['label'] or ''
        self.parish, self.ded = rec.get('parish') or '', rec.get('ded') or ''
        self.values, self.passed = rec['values'], passed
        self.town = rec['kind'] == 'town'
        self.adds = rec['arith'] != 'failed'
        self.weak = {c for f in rec.get('flags', []) if f.startswith('weak:') for c in f[5:].split(',')} if not passed else set()
        self.reads, self.named, self.total, self.eye_name, self.eye_parish = {}, False, False, '', ''
        self.second = {}        # the second machine reader's figures
        self.houses_by_eye = set()        # the years whose houses two readers made out alike
        self.acres_with_another, self.book_of_1881, self.paired = False, {}, False
        self.printed_in, self.partial, self.sound = '', False, False
        self.printed_on = None  # (file of the book, page) of a line read from a sheet of several pages: `page` is then the sheet's first
        self.copy_page = 0      # its page in the second copy of the book, where the line was read there
        self.nil = set()        # the years whose dot was read by eye as nobody
        self.misprint = set()   # the measures the book itself misprints (history_townland_gaps.py): shown, never sure
        self.beside_name = set()    # acres or valuation read by eye beside the townland's own printed name (history_townland_gaps.py)
        self.whole = False      # an island printed by its name: all of it, whatever its shore was measured as (history_townland_gaps.py)
        self.two_lines = False  # one of the two lines of a townland printed in two parishes, both read on their pages (history_townland_gaps.py, `second`)
        self.proved = set()     # the columns of a volume's line that the page itself proves (history_townland_gaps.py)
        self.doubt, self.added_up, self.sheets, self.lines = False, {}, {}, {}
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


    @classmethod
    def by_eye(cls, book, source, i, name, parish, page, cells, sheet=None):
        """A line the program does not have, as read by eye. cells may hold its true place, printed_on: (file of the book, page)."""
        printed_on = cells.pop('printed_on', None)
        r = cls(book, {'page': page, 'label': name, 'parish': parish, 'values': {}, 'kind': 'townland', 'arith': 'read', 'y': 0}, None, None, False)
        r.sheets, r.printed_on = {source: sheet}, printed_on
        r.id, r.match, r.named, r.eye_name, r.eye_parish, r.reads = i, 'eye' if i else '', bool(i), name, parish, {source: cells}
        return r

    def program(self, m):
        return self.area if m == 'area' else self.val if m == 'val' else self.values.get(m)

    def read_otherwise(self, m):
        """Whether the second machine reader plainly made out another figure in the cell: a printed total does not settle it."""
        return self.values.get(m) is not None and m[-4:] not in self.houses_by_eye and self.second.get(m, self.values[m]) != self.values[m]

    def read_twice(self, m):
        """Whether the second machine reader made out the same count of houses, and the same inhabited, empty and being built,
        which add to it."""
        if m[0] != 'h' or self.doubt:
            return False
        if m[-4:] in self.houses_by_eye:
            return True
        if not self.adds:
            return False
        cells = [c for c in (f'{k}{m[-4:]}' for k in ('h', 'hi', 'hu', 'hb')) if self.values.get(c) is not None]
        return m in cells and all(self.second.get(c) == self.values[c] for c in cells)

    def settle(self, m):
        """(figure, whether it stands, what it stands on) of one measure: 'two readings', 'total' or ''."""
        v, good, on = self.reading(m)
        doubt = self.doubt and (self.partial or m not in self.beside_name)      # its people may be a neighbour's: not these
        return v, good and not doubt and m not in self.misprint, on

    def reading(self, m):
        eye = [c[m] for c in self.reads.values() if m in c]
        if any(joint for _, joint in eye):
            return None, False, 'joint'
        mine = self.program(m)
        seen = [v for v, _ in eye]
        if m in self.added_up and (mine is not None and same_figure(m, self.added_up[m], mine) or not seen):
            seen.append(self.added_up[m])     # a reader's sum of males and females: it bears out the program's reading only
        if not seen:
            if mine is not None and self.second.get(m) == mine:
                return mine, True, 'two readings'
            by_total = {'area': self.area_ok, 'val': self.val_ok}.get(m, self.passed) and not self.read_otherwise(m)
            return mine, bool(mine is not None and by_total and not STRICT), 'total' if by_total else ''
        votes = collections.Counter()
        for v in seen:
            votes[v] += sum(same_figure(m, v, w) for w in seen) + (mine is not None and same_figure(m, v, mine))
        best = votes.most_common()
        v = best[0][0]
        agreeing = sum(same_figure(m, v, w) for w in seen) + (mine is not None and same_figure(m, v, mine))
        rival = any(sum(same_figure(m, u, w) for w in seen) + (mine is not None and same_figure(m, u, mine)) >= agreeing
                    for u in {*seen} if not same_figure(m, u, v))
        good = agreeing >= 2 and not rival
        if good and mine is not None and not same_figure(m, v, mine):
            # Eyes are not independent of each other on broken type: against a reading its total confirmed, another book bore
            # them out in 86 cases of 114 only. Such a figure stands when another book prints it (see figure()).
            by_total = {'area': self.area_ok, 'val': self.val_ok}.get(m, self.passed)
            good = not by_total and not broken_type(m, mine, v)
        good = good or self.book_of_1881.get(m, (None,))[0] == v
        return v, good, 'two readings' if good else ''


def broken_type(m, program, eye):
    """Whether the readings differ by a digit that is broken in print: an 8 the eye takes for a 3, a 4 it takes for a 1."""
    a, b = (str(x[0] if isinstance(x, tuple) else x) for x in (program, eye))
    if isinstance(program, tuple) and len(a) == len(b) + 1:
        a = a[:-1]
    off = [(x, y) for x, y in zip(a, b) if x != y]
    return len(a) == len(b) and len(off) == 1 and off[0] in (('8', '3'), ('4', '1'))


def same_figure(m, a, b):
    """Two readings of one cell: the same, or (a valuation) the program's digits without their spaces or a halfpenny."""
    if a == b:
        return True
    if m != 'val':
        return False
    if a[:2] == b[:2] and abs(a[2] - b[2]) < 1:
        return True
    for x, y in ((a, b), (b, a)):
        run = f'{x[0]}{x[1]}{int(x[2])}'
        if y[1] == y[2] == 0 and x[1] + x[2] > 0 and str(y[0]) in (run, run[:-1] if x[2] == 0 else run):
            return True
    return False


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


def printed_acres(r):
    v = r.settle('area')[0]
    return acres(v) if v else None


PARISHES = {}


def parish_read(printed, county_parishes):
    """The parish of the county a printed heading is, or None where it was read too badly to tell."""
    if printed not in PARISHES:
        ranked = sorted(((readings.like(printed, p), p) for p in county_parishes), reverse=True)[:2]
        PARISHES[printed] = ranked[0][1] if ranked and ranked[0][0] >= .75 and (len(ranked) == 1 or ranked[0][0] - ranked[1][0] >= .04) else None
    return PARISHES[printed]


def parish_fits(r, g):
    """Whether the line stands under the townland's parish; None where the book's heading was not read well enough to tell."""
    printed = r.eye_parish or r.parish
    if not printed or not written(g['parish']):
        return None
    if readings.like(printed, g['parish']) >= .75 or readings.plain(g['parish']) in readings.plain(printed):
        return True
    return False if parish_read(printed, g['county_parishes']) else None


def area_fits(r, i, sizes, elsewhere):
    """Whether the line's acres are the townland's: near the map's, or printed the same for it in another book."""
    a = printed_acres(r)
    if a is None:
        return None
    return bool(i in sizes and close(a, sizes[i])) or any(b != r.book and abs(a - x) < .05 for b, x in elsewhere.get(i, ()))


def other_halves(books, gaz, sizes, by_name, n):
    """A townland of which a book's one line is a part: the line of its name that makes up the rest of its acres, or of the
    people another book prints for it, is added; a part whose rest is not found is left out."""
    def placed():
        own = collections.defaultdict(lambda: collections.defaultdict(list))
        for book, rows in books.items():
            for r in rows:
                if r.id and not r.town and not r.total:
                    own[r.id][book].append(r)
        return own

    alone_of_name = collections.Counter(readings.plain(g['name']) for g in gaz.values())
    # twice round: what one book is found to have helps with the others
    for book, rows in [*books.items(), *books.items()]:
        own = placed()
        rest = collections.defaultdict(list)
        for r in rows:
            if not r.id and not r.town and not r.total:
                for i in sorted({i for word in readings.plain(r.eye_name or r.label).split() for i in by_name.get(word[:3], ())}, key=int):
                    if name_score(r, gaz[i]) >= .75:
                        rest[i].append(r)
        for i, lines in rest.items():
            have, size = own[i].get(book, []), sizes.get(i)
            free = once_each([*have, *lines])[len(once_each(have)):][:6]
            if not free or any(r.id for r in free) or any(r.paired for r in have):
                continue
            a = [printed_acres(r) for r in have]
            whole = sum(a) if None not in a else None
            elsewhere = [rs for b, rs in own[i].items() if b != book]
            by_acres, by_people = [], []
            for pick in ways_to_take(free):
                if len(pick) > 3:
                    continue
                more = [printed_acres(r) for r in pick]
                if have and size and whole is not None and whole < .85 * size and None not in more and close(whole + sum(more), size) \
                        and min(name_score(r, gaz[i]) for r in pick) >= .88:
                    by_acres.append(pick)
                named = min(name_score(r, gaz[i]) for r in pick) >= .88
                # a line of the townland not yet placed, by itself, must have its acres too
                alone = not have and len(pick) == 1
                if (named and size and more[0] and close(more[0], size) if alone else True) and (many := the_whole_of_another([*have, *pick], elsewhere)):
                    by_people.append((many, pick))
            most = max((many for many, _ in by_people), default=0)
            by_people = [pick for many, pick in by_people if many == most]
            pick = by_people[0] if len(by_people) == 1 else by_acres[0] if len(by_acres) == 1 else None
            free = [r for r in free if name_score(r, gaz[i]) >= .88]
            if pick is None and free and have and size and whole is not None and whole < .85 * size:
                more = [printed_acres(r) for r in free]
                if alone_of_name[readings.plain(gaz[i]['name'])] == 1 and None not in more and whole + sum(more) <= 1.05 * size:
                    pick = tuple(free)          # the county has one townland of the name: every line of it is that one's
                else:
                    for r in have:
                        r.doubt = r.partial = True          # under the map's acres, and other lines of its name are nobody's: given, not confirmed
            if pick is None and have and size and whole is not None and .85 * size <= whole < .97 * size and any(
                    name_score(r, gaz[i]) >= .97 and (b := printed_acres(r)) and abs(whole + b - size) < .5 * abs(whole - size) for r in free):
                for r in have:
                    r.doubt = r.partial = True      # a few acres short, and a line of the very name has about those acres: given, not confirmed
                n['a few acres short, with a line of its name to spare'] += 1
            for r in pick or ():
                r.id, r.match = i, 'the rest of a townland'
                if printed_acres(r) is None or size and whole and close(whole, size):
                    r.acres_with_another = have != [] or r is not pick[0]
            n['the rest of a townland found'] += bool(pick)
    # Grannaghbeg is not Grannagh: lines joined under a name with a word more written on to it are given, not confirmed
    for i, by_book in placed().items():
        name = letters(gaz[i]['name'])
        for rs in by_book.values():
            if len(rs) > 1 and any(re.fullmatch(re.escape(name) + r'(BEG|MORE|OUGHTER|EIGHTER|OGE|COMMONS?)', re.sub(r'TOWNLAND$', '', letters(r.eye_name or r.label))) for r in rs):
                for r in rs:
                    r.doubt = r.partial = True
                n['a longer name among the lines joined'] += 1
    # the same people in another book are the same part of the townland again: no confirmation
    for i, by_book in placed().items():
        doubtful = [b for b, rs in by_book.items() if any(r.partial for r in rs)]
        while doubtful:
            people = shared_people(by_book[doubtful.pop()])
            for b, rs in by_book.items():
                theirs = shared_people(rs)
                if not any(r.partial for r in rs) and any(people[c] == theirs.get(c) for c in people if people[c]):
                    for r in rs:
                        r.doubt = r.partial = True
                    doubtful.append(b)
    # what is still a part: its acres well under the map's, or its people one part of those another book prints in parts
    own = placed()
    for i, by_book in own.items():
        parts = [[shared_people([r]) for r in rs] for rs in by_book.values() if len(rs) > 1]
        for book, rs in by_book.items():
            if len(rs) != 1:
                continue
            mine = shared_people(rs)
            part = any(mine.get(c) and mine[c] == q.get(c) and mine[c] != sum(x.get(c, 0) for x in p) for p in parts for q in p for c in mine)
            if part and not rs[0].paired:
                rs[0].id = ''
                n['one part of a townland, the other not found'] += 1
            elif i in sizes and (a := printed_acres(rs[0])) and a < .85 * sizes[i] and any(
                    (b := printed_acres(o)) and close(b, sizes[i]) for k, os_ in by_book.items() if k != book for o in os_):
                rs[0].doubt = True      # another book has the townland's whole ground, this one part of it


BY_PEOPLE = 'the people other books print'


def placed_by_people(books, gaz, sizes):
    """Gives a line that is nobody's to the townland of its name which its book lacks, where every other book that has the
    townland prints the same people for every year both have: ten or more in one year, or some in two. Under another
    parish its acres must be another book's too, or its people alike in two years. Returns how many."""
    own, near = collections.defaultdict(lambda: collections.defaultdict(list)), collections.defaultdict(set)
    for book, rows in books.items():
        for r in rows:
            if r.id and not r.town and not r.total:
                own[r.id][book].append(r)
    for i in own:
        for word in readings.plain(gaz[i]['name']).split() if i in gaz else ():
            near[word[:3]].add(i)
    n = 0
    for book in BOOKS:
        claims = []
        for r in once_each([r for r in books.get(book, ()) if not r.id and not r.town and not r.total and not is_part(r)]):
            mine = shared_people([r])
            if not any(mine.values()):
                continue
            for i in sorted({i for word in readings.plain(r.eye_name or r.label).split() for i in near.get(word[:3], ())}, key=int):
                score = name_score(r, gaz[i])
                if own[i].get(book) or score < .6 or i not in sizes:
                    continue
                others = {b: once_each(rows) for b, rows in own[i].items() if not any(q.doubt or q.partial for q in rows)}
                theirs = {b: shared_people(rows) for b, rows in others.items()}
                pairs = {(c, mine[c], t[c]) for t in theirs.values() for c in mine if c in t}
                alike = {c for c, v, w in pairs if v == w > 0}
                if any(v != w for _, v, w in pairs) or not alike or max(mine[c] for c in alike) < 10 and len(alike) < 2:
                    continue
                if far_off(r, sizes[i]) and not ((printed_acres(r) or 0) < sizes[i] and len(alike) > 1 and max(mine[c] for c in alike) >= 10 and score >= .88 and parish_fits(r, gaz[i])):
                    continue        # acres that lost a digit do not count where name, parish and two years' people all say it is the place
                a = printed_acres(r)
                acreage = a is not None and any(None not in (x := [printed_acres(q) for q in rows]) and abs(sum(x) - a) <= max(.3, .01 * a) for rows in others.values())
                if (acreage or len(alike) > 1 or score >= .88 and parish_fits(r, gaz[i]) is not False) and (score >= .88 or acreage and len(alike) > 1):
                    claims.append((r, i))
        lines, places = collections.Counter(id(r) for r, _ in claims), collections.Counter(i for _, i in claims)
        for r, i in claims:
            if lines[id(r)] == places[i] == 1:
                r.id, r.match = i, BY_PEOPLE
                own[i][book].append(r)
                n += 1
    return n


def placed_by_acres_and_people(books, gaz):
    """Gives a line that is nobody's, whatever is left of its name, to the townland its book lacks where another book prints
    both the same acres and the same people: five or more in one of two years, or twenty in the one year both have, and no
    year different in any book. Only where one line and one townland answer. Returns how many."""
    own, n = collections.defaultdict(lambda: collections.defaultdict(list)), 0
    for book, rows in books.items():
        for r in rows:
            if r.id in gaz and not r.town and not r.total:
                own[r.id][book].append(r)
    whole = {i: {b: once_each(rows) for b, rows in by.items() if not any(q.doubt or q.partial for q in rows)} for i, by in own.items()}
    people = {i: [t for rows in by.values() if (t := shared_people(rows))] for i, by in whole.items()}
    by_acre = collections.defaultdict(set)
    for i, by in whole.items():
        for rows in by.values():
            if None not in (x := [printed_acres(q) for q in rows]) and sum(x) >= 1:
                by_acre[int(sum(x))].add((i, sum(x)))
    for book in BOOKS:
        claims = []
        for r in once_each([r for r in books.get(book, ()) if not r.id and not r.town and not r.total]):
            a, mine = printed_acres(r), shared_people([r])
            if not a or not any(mine.values()):
                continue
            for i in {i for k in (int(a) - 1, int(a), int(a) + 1) for i, x in by_acre.get(k, ()) if abs(x - a) <= .3}:
                pairs = {(c, mine[c], t[c]) for t in people[i] for c in mine if c in t}
                alike = {c for c, v, w in pairs if v == w > 0}
                if own[i].get(book) or any(v != w for _, v, w in pairs) or not alike:
                    continue
                if max(mine[c] for c in alike) >= (5 if len({c for c, _, _ in pairs}) > 1 else 20):
                    claims.append((r, i))
        lines, places = collections.Counter(id(r) for r, _ in claims), collections.Counter(i for _, i in claims)
        for r, i in claims:
            if lines[id(r)] == places[i] == 1:
                r.id, r.match = i, BY_PEOPLE
                own[i][book].append(r)
                n += 1
    return n


def plainly_its(r, g, alone):
    """Whether a line has the townland's very name, under its parish (or a heading not read, where the county has one of the name)."""
    fits = parish_fits(r, g)
    return r.match == BY_PEOPLE or name_score(r, g) >= .95 and not is_part(r) and (bool(fits) or fits is None and alone)


def rest_may_be(line, lines, g, size):
    """Whether a line of the townland's name that is nobody's may be the rest of its ground: its acres were not read, or
    are no more than the map has left."""
    a = printed_acres(line)
    return any((x := printed_acres(r)) is None or a + x <= 1.08 * size for r in lines if name_score(r, g) >= .88)


def same_place(r, o):
    """Whether two books' lines print the same people for every year both have, ten or more in one of them."""
    mine, theirs = shared_people([r]), shared_people([o])
    both = [c for c in mine if c in theirs]
    return all(mine[c] == theirs[c] for c in both) and max((mine[c] for c in both), default=0) >= 10


def slipped(r, others):
    """Whether a line's people are none of those the other books print for the place in the years they share: its figures are
    a neighbour's, the row read one line up or down (Ballard and Bahana in the 1901 book). One year is enough where the line
    was already in doubt."""
    mine, same = shared_people([r]), []
    for o in others:
        theirs = shared_people([o])
        same += [mine[c] == theirs[c] for c in mine.keys() & theirs.keys()]
    return bool(same) and not any(same) and (len(same) > 1 or r.doubt)


def odd_one_out(books):
    """Puts in doubt the one line of a townland that has a neighbour's people, where two other books print the same people as
    each other for it (Dernamanagh: nobody in three books, 8 on the 1901 book's line). Returns how many."""
    own, n = collections.defaultdict(lambda: collections.defaultdict(list)), 0
    for book, rows in books.items():
        for r in rows:
            if r.id and not r.town and not r.total:
                own[r.id][book].append(r)
    for by_book in own.values():
        lines = {b: rows[0] for b, rows in ((b, once_each(rows)) for b, rows in by_book.items()) if len(rows) == 1 and not rows[0].partial}
        for book, r in lines.items():
            others = [o for b, o in lines.items() if b != book]
            if not r.doubt and slipped(r, others) and any(same_place(a, b) or nobody(a, b) for a in others for b in others if a is not b):
                for q in by_book[book]:
                    q.doubt, q.sound = True, False
                n += 1
    return n


def nobody(a, b):
    """Whether two books both print nobody for every year they share."""
    mine, theirs = shared_people([a]), shared_people([b])
    both = mine.keys() & theirs.keys()
    return bool(both) and not any(mine[c] or theirs[c] for c in both)


def same_ground_twice(books, gaz, sizes):
    """Marks as sound the one line of a townland whose acres are not the map's but are printed the same in another book, both
    under its very name and parish, with no line left over in either book that may be the rest of it: the bounds, or the
    map, are what changed. Its people are the townland's, on the acres printed with them. Returns how many townlands."""
    alone_of_name = collections.Counter(readings.plain(g['name']) for g in gaz.values())
    own, spare = collections.defaultdict(lambda: collections.defaultdict(list)), {}
    for book, rows in books.items():
        spare[book] = collections.defaultdict(list)
        for r in rows:
            if r.town or r.total:
                continue
            if r.id:
                own[r.id][book].append(r)
            else:
                for word in {w[:3] for w in readings.plain(r.eye_name or r.label).split()}:
                    spare[book][word].append(r)
    n = 0
    for i, by_book in own.items():
        if i not in gaz or i not in sizes:
            continue
        g, size, lines = gaz[i], sizes[i], {}
        alone = alone_of_name[readings.plain(g['name'])] == 1
        for book, rows in by_book.items():
            once = once_each(rows)
            if book not in BOOKS or len(once) != 1 or not printed_acres(once[0]) or not plainly_its(once[0], g, alone):
                continue
            left = {id(r): r for w in readings.plain(g['name']).split() for r in spare[book][w[:3]]}.values()
            if not rest_may_be(once[0], once_each([once[0], *left])[1:], g, size):
                lines[book] = once[0]
        lines = {b: r for b, r in lines.items() if not slipped(r, [o for c, o in lines.items() if c != b])}
        sound = set()
        for book, r in lines.items():
            a = printed_acres(r)
            if any(b != book and abs(printed_acres(o) - a) <= max(.3, .01 * a) for b, o in lines.items()):
                sound.add(book)
        # the people of a line that is the townland's whole ground, printed again: the same place, whatever its acres were read as
        whole = {b for b, r in lines.items() if not r.doubt and not r.partial and close(printed_acres(r), size)}
        while more := {b for b in lines if b not in sound | whole and any(same_place(lines[b], lines[o]) for o in sound | whole)}:
            sound |= more
        for q in (q for b in sound for q in by_book[b]):
            q.sound, q.doubt, q.partial = True, False, False
        n += any(r.sound for r in lines.values())
    return n


def own_lines(books, gaz, sizes):
    """Leaves each line with the townland it is, by parish and by acres, and none added to another townland's of the same
    name. Returns how many were moved each way."""
    n = collections.Counter()
    # an urban district's line is a town's, whatever townland has its name and ground
    for rows in books.values():
        for r in rows:
            if re.search(r'(?i)\burban\s+dist', f'{r.eye_name} {r.label}'):
                r.total = True
                n["an urban district's line"] += 1
    PARISHES.clear()
    county_parishes = sorted({written(g['parish']) for g in gaz.values()} - {''})
    for g in gaz.values():
        g['county_parishes'] = county_parishes
    # the acres each book gives the whole of a townland: of its line, or of its lines together where that is the map's
    elsewhere = collections.defaultdict(set)
    for book, rows in books.items():
        lines = collections.defaultdict(list)
        for r in rows:
            if r.id in gaz and not r.total and not r.town and parish_fits(r, gaz[r.id]) is not False:
                lines[r.id].append(printed_acres(r))
        for i, found in lines.items():
            if None not in found and (len(found) == 1 or i in sizes and close(sum(found), sizes[i])):
                elsewhere[i].add((book, sum(found)))
    # an empty line without acres only points to where the townland is printed
    peopled = {(r.id, c) for rows in books.values() for r in rows if r.id for c, v in r.values.items() if c[0] == 'p' and v}
    for rows in books.values():
        for r in rows:
            if r.id and not r.town and printed_acres(r) is None and not r.reads and not any(r.values.values()) and any((r.id, c) in peopled for c in r.values):
                r.id = ''
                n['empty line without acres'] += 1
    # a line whose acres are not its townland's but are those of another of the same name
    named_alike = collections.defaultdict(list)
    for i, g in gaz.items():
        named_alike[letters(g['name'])].append(i)
    moves = []
    for rows in books.values():
        for r in rows:
            a = printed_acres(r)
            if not r.id or r.town or r.paired or a is None or r.id not in sizes or abs(a - sizes[r.id]) <= max(3, .15 * sizes[r.id]):
                continue
            fits = [i for i in named_alike[letters(gaz[r.id]['name'])] if i != r.id and i in sizes and abs(a - sizes[i]) <= max(1, .03 * sizes[i])]
            if len(fits) == 1 and parish_fits(r, gaz[fits[0]]) is False:
                # its heading is another parish: only where the other's line is as plainly this one's
                holds = [printed_acres(o) for o in rows if o.id == fits[0] and not o.town]
                fits = fits if len(holds) == 1 and holds[0] is not None and close(holds[0], sizes[r.id]) and not close(holds[0], sizes[fits[0]]) else []
            if len(fits) == 1:
                moves.append((r, fits[0]))
    for r, i in moves:
        r.id, r.match = i, 'acres, of the same name'
        n['given to the other townland of the name, by acres'] += 1
    in_parts = printed_in_parts(books, sizes, gaz)
    lines_of = collections.defaultdict(lambda: collections.defaultdict(list))
    for book, rows in books.items():
        for r in rows:
            if r.id and not r.town and not r.total:
                lines_of[r.id][book].append(r)
    alone_of_name = collections.Counter(readings.plain(g['name']) for g in gaz.values())
    by_name = collections.defaultdict(list)
    for i, g in gaz.items():
        for word in readings.plain(g['name']).split():
            by_name[word[:3]].append(i)
    for book, rows in books.items():
        free = []
        for r in rows:
            if r.total:
                r.id = ''
            if r.town or r.total:
                continue
            if r.id and r.id not in gaz:
                r.id = ''
            if r.id and not r.paired and not r.named:
                name = readings.plain(r.eye_name or r.label)
                if not name and not area_fits(r, r.id, sizes, elsewhere):
                    r.id = ''
                    n['no name'] += 1
                elif r.eye_name and name_score(r, gaz[r.id]) < .6 or name != readings.plain(gaz[r.id]['name']) and alone_of_name[name] and not area_fits(r, r.id, sizes, elsewhere):
                    r.id = ''
                    n["another townland's name"] += 1
            if r.id and far_off(r, sizes.get(r.id)) and (printed_acres(r) is None or printed_acres(r) > sizes[r.id]):
                # acres that cannot be the townland's: misread, if its people are those another book prints for it; else not its line
                others = [[o] for b, rs in lines_of[r.id].items() if b != book for o in rs if not far_off(o, sizes.get(r.id)) and printed_acres(o) is not None]
                if agrees_with_another(shared_people([r]), others):
                    r.area, r.area_ok = None, False
                    for c in r.reads.values():
                        c.pop('area', None)
                    n['acres misread'] += 1
                else:
                    r.id = ''
                    n["acres three times off the map's"] += 1
            if not r.id:
                free.append(r)
        mine = collections.defaultdict(list)
        for r in rows:
            if r.id and not r.town:
                mine[r.id].append(r)
        split = set()
        for i, found in mine.items():
            if len(found) < 2:
                continue
            keep = found if any(r.two_lines for r in found) else whole_townland(found, i, gaz[i], sizes, elsewhere, in_parts, [rs for b, rs in lines_of[i].items() if b != book])
            split.update(map(id, keep if len(keep) > 1 else ()))
            for r in found:
                if r not in keep:
                    r.id = ''
                    free.append(r)
            n['two lines of one name: parts of a townland' if len(keep) > 1 else 'two lines of one name: one kept' if keep else 'two lines of one name: neither kept'] += 1
        # a line by itself: its parish or its acres must be the townland's, and it must not be one part of it
        for r in rows:
            if not r.id or r.town or id(r) in split:
                continue
            if r.id in in_parts and only_a_part(r, in_parts[r.id]) or is_part(r) and not r.whole and not (r.id in sizes and printed_acres(r) and close(printed_acres(r), sizes[r.id])):
                r.id = ''
                n['one part of a townland, the other not found'] += 1
            elif far_off(r, sizes.get(r.id)):
                r.id = ''
                n["acres three times off the map's"] += 1
            elif not (r.paired or r.named or name_score(r, gaz[r.id]) >= .75 or agrees_with_another(
                    shared_people([r]), [rs for b, rs in lines_of[r.id].items() if b != book])):
                r.id = ''       # Mokeeran is not Moy Etra, though its parish and acres are the same
                n['a name too unlike, and no other book has its people'] += 1
            elif not (r.paired or r.named or name_score(r, gaz[r.id]) or area_fits(r, r.id, sizes, elsewhere)):
                r.id = ''       # Hazelwood is not Hazelwood Demesne
                n["another townland's name"] += 1
            elif not (r.paired or area_fits(r, r.id, sizes, elsewhere) or parish_fits(r, gaz[r.id]) or by_name_alone(r, gaz[r.id], sizes.get(r.id), alone_of_name)):
                r.id = ''
                free.append(r)
                n['neither parish nor acres'] += 1
        # a line let go, or read by eye with its name, goes to the townland of that name, parish and acres, where one is left
        taken = {r.id for r in rows if r.id and not r.town}
        for r in free:
            name = r.eye_name or r.label
            near = sorted({i for word in readings.plain(name).split() for i in by_name.get(word[:3], ())} - taken, key=int)
            fits = [i for i in near if area_fits(r, i, sizes, elsewhere) and readings.like(name, gaz[i]['name']) >= .8
                    and not (i in in_parts and only_a_part(r, in_parts[i])) and (not is_part(r) or i in sizes and close(printed_acres(r), sizes[i]))]
            exact = [i for i in fits if any(b != book and abs(printed_acres(r) - x) < .05 for b, x in elsewhere.get(i, ()))]
            right = [i for i in fits if parish_fits(r, gaz[i])] or [i for i in fits if parish_fits(r, gaz[i]) is None and name_score(r, gaz[i]) >= .88] \
                or [i for i in exact if name_score(r, gaz[i]) >= .88]
            if len(right) == 1:
                r.id, r.match = right[0], 'own parish and acres'
                taken.add(right[0])
                n['taken to its own townland'] += 1
        # two lines not placed, of one name, whose acres together are those of a townland still wanting
        loose = collections.defaultdict(list)
        for r in free:
            if not r.id and printed_acres(r):
                for i in sorted({i for word in readings.plain(r.eye_name or r.label).split() for i in by_name.get(word[:3], ())} - taken, key=int):
                    if i in sizes and name_score(r, gaz[i]) >= .88:
                        loose[i].append(r)
        for i, found in loose.items():
            found = [r for r in once_each(found) if not r.id]
            pairs = [(q, r) for q, r in itertools.combinations(found, 2) if abs(printed_acres(q) + printed_acres(r) - sizes[i]) <= max(2, .02 * sizes[i])
                     and (parish_fits(q, gaz[i]) or parish_fits(r, gaz[i]) or alone_of_name[readings.plain(gaz[i]['name'])] == 1)]
            if len(pairs) == 1:
                for r in pairs[0]:
                    r.id, r.match = i, 'two parts'
                n['two lines that together are a townland'] += 1
    n["another place's lines, by the years other books print"] += another_places_lines(books, gaz, sizes)
    other_halves(books, gaz, sizes, by_name, n)
    other_halves(books, gaz, sizes, by_name, n)      # again, with the lines the first round let go
    same_ground_twice(books, gaz, sizes)
    n['placed by the people other books print'] = placed_by_people(books, gaz, sizes)
    n['placed by the acres and the people another book prints'] = placed_by_acres_and_people(books, gaz)
    n['ground another book prints the same'] = same_ground_twice(books, gaz, sizes)      # with the lines just placed
    n["a neighbour's people, by two other books"] = odd_one_out(books)
    n['islands printed by their names'] = whole_islands(books)
    return n


def whole_islands(books):
    """Marks as sound the lines read to be all of an island (gaps: whole), and another book's line of it with the same acres:
    no line left over can be the rest of an island. Returns how many islands."""
    own = collections.defaultdict(list)
    for rows in books.values():
        for r in rows:
            if r.id and not r.town:
                own[r.id].append(r)
    islands = [rows for rows in own.values() if any(r.whole for r in rows)]
    for rows in islands:
        known = {printed_acres(r) for r in rows if r.whole} - {None}
        for r in rows:
            if r.whole or any(abs((printed_acres(r) or 0) - a) < .02 for a in known):
                r.whole = r.sound = True
                r.doubt = r.partial = False
    return len(islands)


def by_name_alone(r, g, size, alone_of_name):
    """The only townland of that name in the county, and the line's acres within 15% of the map's; or, where neither the
    acres nor the parish heading were read, its name alone."""
    if alone_of_name[readings.plain(g['name'])] > 1 or readings.like(r.eye_name or r.label, g['name']) < .8:
        return False
    a = printed_acres(r)
    return abs(a - size) <= .15 * size if a is not None and size else parish_fits(r, g) is not False


def once_each(rows):
    """The lines without a second framing of the same one."""
    once = []
    for r in rows:
        if not any((o.part, o.page) == (r.part, r.page) and (abs(o.y - r.y) <= 25 if o.y and r.y else any(shared_people([r]).values())
                                         and shared_people([o]) == shared_people([r]) and printed_acres(o) == printed_acres(r)) for o in once):
            once.append(r)
    return once


def printed_in_parts(books, sizes, gaz):
    """{townland: {column: (its parts' people, by book)}} of townlands a book prints as several lines whose acres together
    are the townland's: those that lie in two parishes or divisions."""
    out = {}
    for book, rows in books.items():
        mine = collections.defaultdict(list)
        for r in rows:
            if r.id and not r.town and not r.total:
                mine[r.id].append(r)
        for i, found in mine.items():
            found = once_each(found)
            a = [printed_acres(r) for r in found]
            if len(found) < 2 or None in a or i not in sizes or not close(sum(a), sizes[i]) or any(close(x, sizes[i]) for x in a) \
                    or min(name_score(r, gaz[i]) for r in found) < .88:
                continue
            for y in readings.PEOPLE[book]:
                parts = [r.settle(f'p{y}')[0] for r in found]
                if None not in parts:
                    out.setdefault(i, {}).setdefault(f'p{y}', []).append(parts)
            out.setdefault(i, {})
    return out


QUALIFIERS = {'north', 'south', 'east', 'west', 'upper', 'lower', 'middle', 'great', 'little', 'big', 'more', 'beg', 'glebe', 'demesne'}


def name_score(r, g):
    """How like the townland's name the printed one is, whatever the page left after it; 0 where one is a North or a Little
    and the other is not."""
    said, named = readings.plain(r.eye_name or r.label).split(), readings.plain(g['name']).split()
    if QUALIFIERS & set(said) != QUALIFIERS & set(named):
        return 0
    a, b = letters(r.eye_name or r.label), letters(g['name'])
    return max(difflib.SequenceMatcher(None, a, b).ratio(), difflib.SequenceMatcher(None, a[:len(b)], b).ratio()) if a and b else 0


def is_part(r):
    return bool(re.search(r'(?i)\b(?:part|p[til])[.,]{0,2}\s?o[ft]\b|\bpt\b|\(part|\(rural|\(urban', f'{r.eye_name} {r.label}'))


def shared_people(lines):
    """{column: people} of lines taken together, for the columns every one of them has."""
    out = {}
    for y in readings.PEOPLE.get(lines[0].book) or TOWNLAND_VOLUMES.get(lines[0].book, ()):
        got = [r.settle(f'p{y}')[0] for r in lines]
        if None not in got:
            out[f'p{y}'] = sum(got)
    return out


def ways_to_take(lines):
    lines = lines[:5]
    return [pick for n in range(1, len(lines) + 1) for pick in itertools.combinations(lines, n)]


def agrees_with_another(people, others):
    """Whether these people are, in every year both print (at least one of them not nought), those of some way of taking
    another book's lines for the townland."""
    for lines in others:
        for pick in ways_to_take(lines):
            theirs = shared_people(pick)
            both = [c for c in people if c in theirs]
            if both and any(people[c] for c in both) and all(people[c] == theirs[c] for c in both):
                return True
    return False


def the_whole_of_another(lines, others):
    """How many other books have, in every year both print, the people of these lines together; 0 if as many do with one of
    the lines left out (an empty line of a like name proves nothing)."""
    whole = [t for rows in others if (t := shared_people(rows))]

    def books(some):
        people = shared_people(some)
        return sum(any(people[c] for c in people if c in t) and all(people[c] == t[c] for c in people if c in t) for t in whole)

    alike = books(lines)
    return alike if alike > 0 and all(alike > books(fewer) for r in lines if (fewer := [x for x in lines if x is not r])) else 0


def another_places_lines(books, gaz, sizes):
    """Drops a book's lines from a townland where the years it shares with other books are all different, and two of those
    others print the same as each other, or its name is only like the townland's: they are the lines of another place. Where name, parish and acres are all the
    townland's they are kept but do not stand. Returns how many townlands."""
    n = 0
    own = collections.defaultdict(lambda: collections.defaultdict(list))
    for book, rows in books.items():
        for r in rows:
            if r.id and not r.town:
                own[r.id][book].append(r)
    for i, by_book in own.items():
        whole = {b: shared_people(rows) for b, rows in by_book.items()}
        for b, mine in whole.items():
            if any(r.two_lines for r in by_book[b]):
                continue        # both read on their pages; the other books may have only one of the two as yet
            compared = [(c, o) for c in mine for o in whole if o != b and c in whole[o]]
            if len({c for c, _ in compared}) < 2 or any(mine[c] == whole[o][c] for c, o in compared):
                continue
            if all(max(mine[c], whole[o][c]) >= 200 and max(mine[c], whole[o][c]) >= 5 * min(mine[c], whole[o][c]) for c, o in compared):
                for r in by_book[b]:
                    r.doubt = True      # a town's people beside the townland's: given, not confirmed
            witness = any(whole[o][c] == whole[k][c] > 0 for c, o in compared for k in whole if k not in (o, b) and c in whole[k])
            unsure = min(name_score(r, gaz[i]) for r in by_book[b]) < .9 if i in gaz else False     # a name only like the townland's
            if (witness or unsure) and not agrees_with_another(mine, [rows for o, rows in by_book.items() if o != b]):
                a = [printed_acres(r) for r in by_book[b]]
                if None not in a and i in sizes and close(sum(a), sizes[i]) and all(parish_fits(r, gaz[i]) and name_score(r, gaz[i]) >= .88 for r in by_book[b]):
                    for r in by_book[b]:
                        r.doubt = True      # its name, parish and acres are the townland's: given, not confirmed
                    continue
                for r in by_book[b]:
                    r.id = ''
                n += 1
    return n


def far_off(r, size):
    """Whether the printed acres are over three times the map's, or under a third of them, and it is not a scrap of land."""
    if r.whole:
        return False
    a = printed_acres(r)
    if a is None:       # under a bracket: the acres of several lines, and its people may be theirs together
        under = [c['area'][0] for c in r.reads.values() if 'area' in c and c['area'][0]] or ([r.area] if r.area else [])
        a = acres(under[0]) if under else None
    return a is not None and size is not None and abs(a - size) > 3 and not size / 3 <= a <= 3 * size


def only_a_part(r, parts):
    """Whether a line by itself has one part's people and not the whole townland's, for a townland printed in parts."""
    for column, ways in parts.items():
        v = r.settle(column)[0]
        for w in ways:
            if v is not None and v != sum(w) and v in w:
                return True
    return False


def whole_townland(rows, i, g, sizes, elsewhere, parts_known, others=()):
    """Which of several lines given one townland are that townland: all, where the book splits it; one; or none."""
    once = once_each(rows)
    if len(once) == 1 or all(r.match == gaps.BY_HAND for r in once):
        return once
    # the lines that together have the people most other books print for the townland, with its acres or near
    ways = [(the_whole_of_another(pick, others), len(pick), pick) for pick in ways_to_take(once) if min(name_score(r, g) for r in pick) >= .6]
    most = max(((many, n) for many, n, _ in ways if many), default=None)
    if most and most[1] > 1:
        best = [pick for many, n, pick in ways if (many, n) == most]
        if len(best) == 1 and sizes.get(i):
            empty = [r for r in once if r not in best[0] and not any(shared_people([r]).values()) and name_score(r, g) >= .97 and printed_acres(r)]
            sums = [(abs(sum(acreage) - sizes[i]), pick) for pick in ([*best[0], *empty], list(best[0])) if None not in (acreage := [printed_acres(r) for r in pick])]
            if sums and min(d for d, _ in sums) <= .15 * sizes[i]:
                # an empty line of the very name is its too, unless the acres are plainly better without it
                return sums[0][1] if sums[0][0] <= sums[-1][0] + .02 * sizes[i] else sums[-1][1]
    # lines of the townland's own name whose acres are its acres only together: a townland in parts
    size, a = sizes.get(i), [printed_acres(r) for r in once]
    if size and None not in a and close(sum(a), size) and not any(close(x, size) for x in a) and (
            min(name_score(r, g) for r in once) >= .88 or min(name_score(r, g) for r in once) >= .6 and the_whole_of_another(once, others)):
        return once
    # the years other books print again say whose the lines are
    said = [pick for pick in ways_to_take(once) if agrees_with_another(shared_people(pick), others)]
    if said and len(said[-1]) < len(once):
        largest = [pick for pick in said if len(pick) == len(said[-1])]
        if len(largest) != 1:
            return []
        once = list(largest[0])
        if len(once) == 1:
            return once
    size, a = sizes.get(i), [printed_acres(r) for r in once]
    parts = all(re.search(r'(?i)\bpart\b|\bpt\b', r.eye_name or r.label) for r in once)
    # The books of 1901 and 1911 go by electoral division. A townland in two parishes has a line for each there, one after
    # the other, and its acres are often printed once, for both.
    together = once[0].book in ('1901', '1911') and once[0].ded and len({r.ded for r in once}) == 1 and \
        max(r.page for r in once) - min(r.page for r in once) <= 1 and all(
            readings.like(once[0].eye_name or once[0].label, r.eye_name or r.label) >= .75 for r in once)
    if together and size:
        known = [(r, x) for r, x in zip(once, a) if x is not None and x > .02 * size]
        if len(known) < len(once) and known and close(sum(x for _, x in known), size):
            for r in once:
                r.acres_with_another = r not in [k for k, _ in known]
            return once
    if all(x is not None for x in a):
        if together and size and close(sum(a), size):
            return once
        if size:
            # the lines, one or several, whose acres are the townland's: the nearest to the map's, if no other comes as near
            ways = sorted((abs(sum(x for x, on in zip(a, pick) if on) - size), sum(pick), pick)
                          for pick in itertools.product((0, 1), repeat=min(len(once), 6)) if any(pick))
            names = [name_score(r, g) for r in once]
            worst = {w[2]: min(x for x, on in zip(names, w[2]) if on) for w in ways}
            # lines are only added together under the townland's own name
            near = [w for w in ways if w[0] <= max(3, .05 * size) and (w[1] == 1 or worst[w[2]] >= .88
                                                                  or worst[w[2]] >= .6 and the_whole_of_another([r for r, on in zip(once, w[2]) if on], others))]
            top = max((worst[w[2]] for w in near), default=0)
            near = [w for w in near if worst[w[2]] >= top - .08]
            if i in parts_known and near and near[0][1] == 1 and len(once) == 2 and min(names) >= .88:
                near = []               # its two parts, the acres of both printed with one
                for r, x in zip(once, a):
                    r.acres_with_another = not close(x, size)
                return once
            if near:
                best = [w for w in near if w[0] <= near[0][0] + .005 * size + .3]
                # as near with the line of another parish as without it: the parish settles it
                best = [w for w in best if all(parish_fits(r, g) is not False for r, on in zip(once, w[2]) if on)] or best
                if len(best) == 1 or best[0][1] < best[1][1] and best[0][0] <= best[1][0]:
                    return [r for r, on in zip(once, best[0][2]) if on]
                return []
            # nothing comes near: a townland all of whose lines together are nearest, and not far off, is their sum
            if min(names) >= .88 and (parts or together or len({r.eye_parish or r.parish for r in once}) > 1) and abs(sum(a) - size) <= .15 * size and ways[0][1] == len(once):
                return once
            own = [r for r, x, m in zip(once, a, names) if m >= .88 and abs(x - size) <= .15 * size]
            if len(own) == 1 and max(m for r, m in zip(once, names) if r is not own[0]) < .88:
                return own          # the only line of the townland's own name
        fits = [r for r, x in zip(once, a) if any(b != r.book and abs(x - y) < .05 for b, y in elsewhere.get(i, ()))]
        fits = [r for r in fits if parish_fits(r, g)] or fits
        return fits if len(fits) == 1 else once if parts and not size else []
    if parts or i in parts_known and len(once) == max((len(w) for ws in parts_known[i].values() for w in ws), default=2):
        return once
    here = [r for r in once if parish_fits(r, g) and area_fits(r, i, sizes, elsewhere) is not False]
    sure = [r for r in here if area_fits(r, i, sizes, elsewhere)]
    if len(sure) == 1:
        return sure
    return here if len(here) == 1 and i not in parts_known and all(parish_fits(r, g) is False for r in once if r is not here[0]) else []


def take_apart(own, sizes, n):
    """Valuations the program read as one number are taken apart, by what the other books value an acre at."""
    for i, books in own.items():
        size = sizes.get(i)
        each = {b: [(v[0] + v[1] / 20) / size for r in rows if (v := r.settle('val')[0])] for b, rows in books.items()} if size else {}
        for b, rows in books.items():
            for r in rows:
                if not r.val or r.val[1] or r.val[2] or r.val_ok or any('val' in c for c in r.reads.values()):
                    continue
                other = sorted(x for k, xs in each.items() if k != b for x in xs)
                usual = other[len(other) // 2] if other else None
                a = printed_acres(r) or size
                if usual and a and r.val[0] / a >= 4 * usual:
                    apart = readings.ran_together(r.val, usual, a)
                    n['valuation taken apart' if apart else 'valuation left out: digits run together'] += 1
                    r.val = apart


def group_col(column):
    return {'p': 'p', 'm': 'p', 'f': 'p'}.get(column[0], 'h')


def shared(r, column):
    """Whether a line prints the figure once for several lines, as any reader of it saw. A bracket on a year's people is on its
    houses too: so on the page wherever one was looked at (December 2026)."""
    columns = {column, f'p{column[-4:]}'} if column[0] == 'h' else {column}
    return any(joint for c in r.reads.values() for m, (_, joint) in c.items() if m in columns)


def total(rows, column):
    """(sum of a column over a townland's lines, whether every line's stands, on what), or None where a line lacks it."""
    if not rows:
        return None
    if any(shared(r, column) for r in rows):
        return None
    if column[0] == 'p':
        got = [r.settle(column) for r in rows]
    else:
        got = [(r.values.get(column), r.passed and not STRICT and not r.read_otherwise(column) or r.read_twice(column), 'total') for r in rows]
    if any(v is None for v, _, _ in got):
        return None
    return sum(v for v, _, _ in got), all(ok for _, ok, _ in got), 'two readings' if all(h == 'two readings' for _, _, h in got) else 'total'


def printed_for_several(own, slug, brackets):
    """Marks the people of townland-joint-figures.json's years as printed for several lines, on every line of its townlands: no
    table then gives them, or the houses (shared), as one townland's own. Returns the townlands of the list with no line."""
    idle = []
    for b in brackets:
        for i in b['townlands'] if b['county'] == COUNTIES.get(slug, slug) else ():
            rows = [r for lines in own.get(i, {}).values() for r in lines]
            for r in rows:
                r.reads['printed for several'] = {f'p{y}': (None, True) for y in b['years']}
            if not rows:
                idle.append(i)
    return idle


def figure(own, year, kind, ground, differ=None):
    """The figure of a year and whether it stands: as the county books have it or, where they do not settle it, as the
    townland volumes of 1861, 1871 and 1881 bear it out."""
    v, ok = figure_in_books(own, year, kind, ground, differ)
    if ok:
        return v, ok
    if (sure := proved(own, year, kind)) is not None:
        return sure, True
    again = borne_out(own, year, kind)
    return (again, True) if again else (v, ok)


def proved(own, year, kind):
    """The figure of a line of the 1861 or 1871 volume read twice by eye and proved on the page (gaps.lines_of_volumes), if no
    book has another."""
    column = f'{kind}{year}'
    found = {r.values[column] for b in TOWNLAND_VOLUMES for r in own.get(b, ()) if column in r.proved}
    seen = votes(own, year, kind) if found else None
    return min(found) if seen and {v for v, _ in seen.values()} == found else None


def votes(own, year, kind):
    """{book: (figure, whether two readings of it agree)} for the county books, the 1861 and 1871 volumes and the 1881 book;
    None where a book prints the figure once for several lines: the others may do the same."""
    column = f'{kind}{year}'
    if any(shared(r, column) for rows in own.values() for r in rows):
        return None
    out = {b: t[:2] for b in (*BOOKS_OF[year], *TOWNLAND_VOLUMES) if (t := total(own.get(b), column))}
    for b in {*TOWNLAND_VOLUMES} & {*out}:
        again = {r.second.get(column) for r in own[b]}
        out[b] = (out[b][0], None if any(r.second.get(column, r.values[column]) != r.values[column] for r in own[b]) else None not in again)
    if IMAGES in out and '1881' in out:         # one book: the line read by eye is a second reading of it
        v, sure = out[IMAGES]
        out[IMAGES] = (v, None if out['1881'][0] != v and not sure else sure or out['1881'][0] == v)
        del out['1881']
    return out


def borne_out(own, year, kind):
    """The figure the volumes settle, or None. The copies of the 1861 and 1871 volumes were stored by a method that can put one
    digit's shape in place of another's, so no figure of theirs counts by itself, nor in both of them. The 1881 book, read
    from images stored without it, prints the same years:
      - where the 1881 book's two readings agree, its figure stands if no other book has another, or if a second book has it
        and no two others agree against it; against it, the figure two other books agree on;
      - without it, a volume and a county book must have the same, and no reading of any book another.
    A nought settles nothing: a dot and a blot look alike."""
    seen = votes(own, year, kind)
    if not seen or not {*TOWNLAND_VOLUMES} & {*seen}:
        return None
    counts = collections.Counter(v for v, _ in seen.values())
    if seen.get(IMAGES, (0, False))[1]:
        best = [v for v, n in counts.items() if n == max(counts.values())]
        return best[0] if len(best) == 1 and (counts[best[0]] > 1 or len(seen) == 1) else None
    if len(counts) > 1 or any(sure is None for _, sure in seen.values()) or not {*seen} - {*TOWNLAND_VOLUMES}:
        return None
    return next(iter(counts))


def figure_in_books(own, year, kind, ground, differ=None):
    """The figure of a year in the county books and whether it stands: from its own book, or as a later book has it. Two
    books that both stand and print different figures are named in differ."""
    seen = []
    for book in BOOKS_OF[year]:
        t = total(own.get(book), f'{kind}{year}')
        if t is not None:
            seen.append((book, t[0], t[1] and ground.get(book, True)))
    if not seen:
        return None, False
    sure = [s for s in seen if s[2]]
    if differ is not None and len({v for _, v, _ in sure}) > 1:
        differ[year] = ', '.join(f'{v} in the {b} book' for b, v, _ in sure)
    if seen[0][2]:
        return seen[0][1], True
    # two books print the same, each read by itself
    counts = collections.Counter(v for b, v, _ in seen if ground.get(b, True))
    by_eye = any(f'{kind}{year}' in c for rows in own.values() for r in rows for c in r.reads.values())
    for b, v, _ in seen:
        if counts[v] > 1 and (v > 0 or by_eye):
            return v, True
    if sure:
        return sure[0][1], True
    eye = [v for b, v, _ in seen if any(f'{kind}{year}' in c for r in own[b] for c in r.reads.values())]
    return (eye[0] if eye else seen[0][1]), False


def covers(book, areas, size):
    """Whether a book's lines cover the townland's ground: their acres within a tenth of the map's, or the map or the bounds
    are what differ: another book prints the same acres, and every book has either those or the map's."""
    a = areas[book][0]
    if a is None or size is None or abs(a - size) <= max(3, .1 * size):
        return True
    others = [o for k, (o, _) in areas.items() if k != book and o is not None]
    same = lambda o: abs(o - a) <= max(1, .02 * a)
    return any(map(same, others)) and all(same(o) or abs(o - size) <= max(3, .1 * size) for o in others)


def whole_people(mine):
    return {b: shared_people(rows) for b, rows in mine.items() if rows and (b in readings.PEOPLE or b in TOWNLAND_VOLUMES)}


def books_disagree(mine, differ, areas):
    """The years two books print differently with nothing to show that both lines are this townland's: no other year alike
    in both, and not the same acres. Where the lines are the same place's, both figures stand as printed and are named."""
    out, people = [], whole_people(mine)
    for y in differ:
        having = [b for b in people if b in areas and f'p{y}' in people[b]]
        for b, c in itertools.combinations(having, 2):
            if people[b][f'p{y}'] == people[c][f'p{y}']:
                continue
            alike = any(people[b][k] == people[c][k] > 0 for k in people[b] if k in people[c])
            ab, ac = areas[b][0], areas[c][0]
            if not alike and not (ab and ac and abs(ab - ac) <= max(1, .01 * ab)):
                out.append(y)
                break
    return out


def unlikely_houses(people, inhabited):
    """More than 15 people to an inhabited house, or fewer than 1.5 in three houses or more."""
    return people > 15 * inhabited or inhabited >= 3 and people < 1.5 * inhabited


def lost_a_ten(people, houses, inhabited):
    """Whether the inhabited houses look to have lost their leading 1 (12 read as 2), which only one book prints: more than
    15 people to each of them but not to each house, or ten or more short of 11 to 19 houses. people: None where not known."""
    return people is not None and 15 * inhabited < people <= 15 * houses or 11 <= houses <= 19 and houses - inhabited >= 10


def two_books_alike(mine, y, houses, people):
    """Whether two books each print these houses and these people for the year."""
    found = 0
    for b, rows in mine.items():
        h = total(rows, f'h{y}')
        found += h is not None and h[0] == houses and shared_people(rows).get(f'p{y}') == people
    return found >= 2


def neighbours(p, un):
    known = [(y, p[f'Population_{y}']) for y in YEARS if p[f'Population_{y}'] != '' and str(y) not in un]
    for (a, v), (b, w) in zip(known, known[1:]):
        if max(v, w) >= 20 and max(v, w) > 3 * min(v, w):
            yield a, v, b, w


def sudden(mine, p, un, one_place=lambda a, b: False, late=()):
    """The years beside a change of more than three times that no book shows on its own lines: two books' lines may not be
    one place's. A figure two books print alike stays, and so does one whose lines are plainly one place's, unless another
    book prints another figure for the year (Doon Lower and Doon Upper, 1851: 154 and 6 in one book, 6 and 154 in the next).
    late: the years only the townland volumes or a line read to fill a gap settle. Beside one of them the county books' own figure stays."""
    out, people = set(), whole_people(mine)
    books = {b: q for b, q in people.items() if b not in TOWNLAND_VOLUMES}
    if mine.get('1881'):        # the 1881 book read by eye has the years side by side too
        people['1881'] = {f'p{y}': sum(got) for y in TOWNLAND_VOLUMES[IMAGES]
                          if None not in (got := [r.settle(f'p{y}')[0] for r in mine['1881']])}
    for a, v, b, w in neighbours(p, un):
        if any(q.get(f'p{a}') == v and q.get(f'p{b}') == w for q in people.values()):
            continue
        from_ = [[k for k in (*BOOKS_OF[y], *TOWNLAND_VOLUMES) if people.get(k, {}).get(f'p{y}') == x] for y, x in ((a, v), (b, w))]
        if any(one_place(j, k) for j in from_[0] for k in from_[1]):
            out |= {y for y, x in ((a, v), (b, w)) if any(q.get(f'p{y}', x) != x for q in books.values())}
            continue
        for y, x in ((a, v), (b, w)):
            if sum(q.get(f'p{y}') == x for q in people.values()) < 2 and (y in late or not {a, b} & set(late)):
                out.add(y)
    return out


def jumps_in_one_book(mine, p, un, tally):
    """Counts the changes of more than three times printed side by side on a book's own lines, and those only one book has."""
    people = whole_people(mine)
    for a, v, b, w in neighbours(p, un):
        tally['jump within a book'] += 1
        twice = all(sum(q.get(f'p{y}') == x for q in people.values()) >= 2 for y, x in ((a, v), (b, w)))
        tally['jump within a book, not all of it in a second book'] += not twice
        tally[f'jump within a book, not all of it in a second book {a}-{b}'] += not twice


def no_count(p, mine):
    """The years whose nought may only mean the people were counted elsewhere: a dot in the book, where the townland had
    20 people or more at the census before or after, or its line is in a town or urban district or under a bracket. But a dot
    read by eye in the 1881 book, on a line with its own acres and no letter to a note, is nobody, unless 20 people or more
    stand both before and after it: a townland that emptied and stayed empty, or was empty until it was settled. So is a dot
    proved in the 1861 or 1871 volume."""
    known = [(y, p[f'Population_{y}']) for y in YEARS if p[f'Population_{y}'] != '']
    out = []
    for k, (y, v) in enumerate(known):
        if v != 0:
            continue
        lines = [r for b in BOOKS_OF[y] for r in mine.get(b, ())]
        beside = [n for _, n in known[max(0, k - 1):k] + known[k + 1:k + 2]]
        # a run of noughts: what stands before and after the run
        before = next((n for _, n in reversed(known[:k]) if n), 0)
        after = next((n for _, n in known[k + 1:] if n), 0)
        town = any(re.search(r'(?i)urban|\bu\.? ?d\b|\btown\b(?!land)', f'{r.label} {r.eye_name} {r.ded}') for r in lines)
        nil = any(y in r.nil for r in mine.get('1881', ())) or any(f'p{y}' in r.proved for b in TOWNLAND_VOLUMES for r in mine.get(b, ()))
        nil = nil and min(before, after) < 20 and not town
        if nil and not any(c.get(f'p{y}', (None, False))[1] for r in lines for c in r.reads.values()):
            continue
        # what the book of the census itself gives with another place, where it prints the townland at all; an island's valuation
        # may be given with another's, but nobody lives on another's ground
        home = [r for r in lines if r.book == ('1851' if y == 1841 else str(y))] or lines
        under = any(joint for r in home for c in r.reads.values() for m, (_, joint) in c.items()
                    if m == f'p{y}' or m in ('area', 'val') and not r.whole or m[0] != 'p' and m not in ('area', 'val'))
        if max([*beside, before, after], default=0) >= 20 or town or under:
            out.append(y)
    return out


def onto_the_whole(own, name):
    """A line put on the piece a map keeps of a townland (townland-second-shapes.json) is the whole townland's: moved there,
    unless the whole has that book's line already. Where both hold one printed line, the fuller reading of it is kept.
    Returns how many."""
    n = 0
    for i, key in SECOND.get(name, {}).items():
        other, whole = key[3:].rsplit('-', 1)
        if other == name:
            fuller = lambda b: own[i][b][0].page == own[whole][b][0].page and len(shared_people(own[i][b])) > len(shared_people(own[whole][b]))
            for book in [b for b in own.get(i, ()) if own[i][b] and (not own[whole].get(b) or fuller(b))]:
                own[whole][book] = own[i][book]
                n += 1
    return n


def second_shapes(out, names):
    """The rows of the shapes that draw a place again: the place's own row, marked with its key, so that the shape answers a
    click with the place's figures while the map's key counts the place once (packages/map/src/census-overlay.mjs). A build of
    some counties only needs the tables of the others whose places they draw in the same folder."""
    def rows(name, table):
        with open(out / f'{name}-{table}.csv', encoding='utf-8') as f:
            return list(csv.DictReader(f))
    # read first: a county may hold second shapes of another county's places, and that county of its
    held = {(name, table): rows(name, table) for name in {*names, *(k[3:].rsplit('-', 1)[0] for n in names for k in SECOND.get(n, {}).values())} for table in TABLES}
    for name in names:
        for table in TABLES:
            mine = held[name, table]
            for i, key in SECOND.get(name, {}).items():
                other, whole = key[3:].rsplit('-', 1)
                row = next(r for r in held[other, table] if r['Id'] == whole)
                row = {**row, 'Id': i, 'Same_ground_as': key}
                if table == 'about' and other != name:
                    row['Pages'] = ' '.join(p if '@' in p else p.replace(':', f'@{other}:', 1) for p in row['Pages'].split())
                mine.append(row)
            by_name = {r['Id']: r['Geography'] for r in held[name, 'people']}       # the first of the tables: the last has no names
            write(out / f'{name}-{table}.csv', sorted(mine, key=lambda r: (by_name[r['Id']], int(r['Id']))))


def ground_by_book(sizes):
    """{county: {id: {book: acres}}}: the ground a book's line of a townland is for beside the townland's own shape (BY_BOOK)."""
    slugs, out = {COUNTIES.get(slug, slug).lower(): slug for slug in sizes}, {}
    for name, parts in BY_BOOK.items():
        for i, part in parts.items():
            other, whole = part['of'][3:].rsplit('-', 1)
            more = out.setdefault(slugs.get(other), {}).setdefault(whole, collections.Counter())
            more.update({book: sizes.get(slugs.get(name), {}).get(i) or 0 for book in part['books']})
    return out


def keep_to_their_ground(mine, ground_of):
    """The books of 1901 and 1911 print 1881 and 1891 again for the ground they have themselves. Where a townland had lost a part
    by then, those are not the figures of the whole that the book of 1891 prints, and are left out of the lines."""
    for b in ('1901', '1911'):
        if mine.get(b) and mine.get('1891') and ground_of[b] and ground_of['1891'] > ground_of[b]:
            of_the_whole = lambda figures: {m: v for m, v in figures.items() if not re.search(r'18[89]1$', m)}
            mine[b] = [copy.copy(r) for r in mine[b]]
            for r in mine[b]:
                r.values, r.reads = of_the_whole(r.values), {k: of_the_whole(v) for k, v in r.reads.items()}
    return mine


def years_of(books, land_row):
    """The years whose figures come from these books' lines of a townland."""
    years = {'1851': (1841, 1851), '1891': (1861, 1871, 1881, 1891), '1901': (1901,), '1911': (1911,)}
    return {y for b in books for y in years[b]} | ({1851} if '1891' in books and not land_row['Acres_1851'] else set())


def parts_by_book(out, names):
    """The row of a shape that some books print in one line with its townland's own: the townland's figures of those books, whose
    piece it is (Part_of), and on both rows which years the two share (Shared_with)."""
    def rows(name, table):
        with open(out / f'{name}-{table}.csv', encoding='utf-8') as f:
            return list(csv.DictReader(f))
    mine = {name: BY_BOOK.get(name, {}) for name in BY_BOOK}
    pairs = [(name, i, *part['of'][3:].rsplit('-', 1), part['books']) for name, parts in mine.items() for i, part in parts.items()]
    pairs = [p for p in pairs if p[0] in names or p[2] in names]
    held = {(name, table): rows(name, table) for name in sorted({n for p in pairs for n in (p[0], p[2])}) for table in TABLES}
    find = lambda name, table, i: next(r for r in held[name, table] if r['Id'] == i)
    for name, i, other, whole, books in pairs:
        years = years_of(books, find(other, 'land', whole))
        kept = {f'area {b}' for b in books} | {f'valuation {b}' for b in books} | set(map(str, years))
        a, b = find(name, 'people', i), find(other, 'people', whole)
        shown = '' if len(years) == len(YEARS) else f"; {min(years)} to {max(years)} only" if len(years) > 1 else f'; {min(years)} only'
        text = lambda r, o: f"{r['Geography']} ({r['County'] if a['County'] != b['County'] else r['Parish']}{shown})" if r['Geography'] == o['Geography'] else r['Geography'] + (f' ({shown[2:]})' if shown else '')
        for table in TABLES:
            row, of = find(name, table, i), find(other, table, whole)
            for column, value in of.items():
                dated = re.findall(r'_(1[89]\d\d)', column)
                if dated and all((y in books) if table == 'land' else int(y) in years for y in dated):
                    row[column] = value
            if table == 'about':
                row['Pages'] = ' '.join(p if '@' in p or other == name else p.replace(':', f'@{other}:', 1) for p in of['Pages'].split() if p[:4] in books)
            else:
                split = ', ' if table == 'land' else ' '
                row['Unclear'] = split.join(x for x in of['Unclear'].split(split) if x in kept)
            row['Part_of'] = f'tl-{other}-{whole}'
            row['Shared_with'], of['Shared_with'] = (', '.join(filter(None, [r['Shared_with'], t])) if t not in r['Shared_with'] else r['Shared_with'] for r, t in ((row, text(b, a)), (of, text(a, b))))
    for (name, table), lines in held.items():
        write(out / f'{name}-{table}.csv', lines)


def pounds(v):
    return round(v[0] + v[1] / 20 + v[2] / 240, 2)


def land(own, book, name):
    rows = own.get(book)
    # The book of 1911 prints the acres and the value of a townland in two parishes once, on one line, with an asterisk on the
    # other ("Included with portion of townland in adjoining parish").
    got = [r.settle(name) for r in rows or () if not (r.acres_with_another and (name == 'area' or book == '1911' and r.settle(name)[0] is None))]
    if not got or any(v is None for v, _, _ in got):
        return None, False
    return sum(acres(v) if name == 'area' else pounds(v) for v, _, _ in got), all(ok for _, ok, _ in got)


ANOTHER_COUNTY = {}


def other_books(series, land_dir, folder, slug):
    """Another county's books with their readings: where the county boundary moved, a townland stands in its old county's."""
    if slug not in ANOTHER_COUNTY:
        books = load(series, land_dir, slug)
        new, _ = readings.attach(books, folder, slug)
        for book, lines in new.items():
            books[book].extend(Row.by_eye(book, source, '', name, parish, page, cells, cells.pop('sheet', None)) for source, _, name, parish, page, cells in lines)
        ANOTHER_COUNTY[slug] = books
    return ANOTHER_COUNTY[slug]


def take_pairs(path, books, gaz, n, slug, elsewhere):
    """Lines a person placed (TOWNLAND_READINGS/left/<county>.pairs.csv): only whose they are. The figures are the readings'."""
    if not path.exists():
        return
    with open(path, encoding='utf-8') as f:
        for x in csv.DictReader(f):
            i, book = x['townland_id'], x['book']
            printed_in = x['sheet'].rsplit('-', 2)[0]
            abroad = printed_in and printed_in != slug
            if i not in gaz or book not in books or abroad and not re.fullmatch(r"[A-Z][a-z]+(_s)?", printed_in):
                n['pairs whose line was not found'] += 1
                continue
            cells = readings.cells(book, x['acres_ARP'], x['populations'], x['LSD'])
            people = {m: v for m, v in cells.items() if m[0] == 'p'}
            found = [r for r in (elsewhere(printed_in).get(book, []) if abroad else books[book]) if any(all(c.get(m) == v for m, v in people.items()) and c.get('area') == cells.get('area') for c in r.reads.values())]
            if len(found) > 1:
                found = [r for r in found if r.eye_name == x['printed_name']]
            if len(found) != 1 or not people:
                n['pairs whose line was not found'] += 1
                continue
            for r in books[book]:
                if r.id == i and r is not found[0]:
                    r.id = ''
            if abroad:
                found = [copy.copy(found[0])]
                found[0].printed_in = printed_in
                books[book].append(found[0])
                n["pairs in another county's book"] += 1
            found[0].id, found[0].match, found[0].named, found[0].paired = i, 'by hand', True, True
            n['pairs'] += 1


def book_of_1881(folder, slug, gaz):
    """The 1881 book's figures, one reading by eye of every line, matched to townlands by parish and name."""
    path = Path(folder) / f'{slug}.csv'
    out = []
    if not path.exists():
        return out
    with open(path, encoding='utf-8') as f:
        for x in csv.DictReader(f):
            cells = {f'p{y}': (int(x[f'{y}_1881_book']), False) for y in (1841, 1851, 1861, 1871, 1881)
                     if x[f'{y}_1881_book'] != '' and x[f'{y}_doubtful'] != '1'}
            if x['Id'] in gaz and cells:
                out.append(Row.by_eye('1881', 'book of 1881', x['Id'], x['Name_1881_book'], x['Parish'], int(x['Page_1881_book']), cells))
    return out


def lines_of_the_volumes(folder, slug, gaz, in_parts):
    """The lines of the 1861 and 1871 volumes the machine reader made out, by the townland each was found to be, but not
    those the county books print in parts: a line of theirs may be one part."""
    path = Path(folder) / f'{slug}.json'
    out = {b: [] for b in TOWNLAND_VOLUMES}
    if not path.exists():
        return out
    for book, lines in json.loads(path.read_text(encoding='utf-8')).items():
        book = IMAGES if book == '1881' else book
        for i, x in lines.items():
            if i in gaz and i not in in_parts:
                r = Row.by_eye(book, 'volume', i, x['label'], gaz[i]['parish'], x['page'], {})
                r.reads, r.sheets = {}, {}
                r.values, r.second = {m: v for m, v in x['first'].items() if v}, x['second']
                out[book].append(r)
    return out


def settled_by_volumes(volumes):
    """{townland id: {column: figure}} as the volumes alone settle them: alike in both, or in two readings of one, none different."""
    seen, sure = collections.defaultdict(lambda: collections.defaultdict(set)), collections.Counter()
    for rows in volumes.values():
        for r in rows:
            for m, v in r.values.items():
                if v:
                    again = r.second.get(m)
                    seen[r.id][m] |= {v, again} - {None}
                    sure[r.id, m] += 1 if again is None else 2
    return {i: {m: min(v) for m, v in cells.items() if len(v) == 1 and sure[i, m] > 1} for i, cells in seen.items()}


def let_go(books, settled, printed, gaz, least=2):
    """Takes a county book's line from a townland where what is settled of the townland has other people for every year both
    have, and another townland has the line's own for every year, least or more (the 1891 line of Lambeg North stood as
    Lambeg South's) and a name that fits what is printed no worse. The other townland gets it, where it is the only one
    and lacks a line in that book. settled: {townland id: {column: people}}; printed: {townland id: [the same, a line
    each]}. Returns the lines."""
    own, having = collections.defaultdict(list), collections.defaultdict(set)
    for b, rows in books.items():
        for r in rows:
            if r.id and not r.town and not r.total:
                own[r.id, b].append(r)
    for i, those in printed.items():
        for cells in those:
            for m, v in cells.items():
                having[m, v].add(i)
    gone = []
    for (i, b), rows in list(own.items()):
        mine = {m: v for m, v in shared_people(rows).items() if v} if i in settled else {}
        here = [mine[m] == v for m, v in settled.get(i, {}).items() if m in mine]
        if not here or any(here):
            continue
        years = {}
        for j in {j for m, v in mine.items() for j in having.get((m, v), ())} - {i}:
            there = [(m, v) for cells in printed[j] for m, v in cells.items() if m in mine]
            if all(mine[m] == v for m, v in there) and len({m for m, _ in there}) >= least and j in gaz and all(
                    name_score(r, gaz[j]) >= max(.6, name_score(r, gaz[i]) if i in gaz else 0) for r in rows):
                years[j] = len({m for m, _ in there})
        if years:
            gone.append((i, b, rows, [j for j, n in years.items() if n == max(years.values())]))
    for i, b, rows, _ in gone:
        del own[i, b]
        for r in rows:
            r.id, r.match, r.named = '', '', False
    claims = collections.Counter((b, j) for _, b, _, whose in gone for j in whose)
    for _, b, rows, whose in gone:
        j = whose[0]
        if len(whose) == len(rows) == claims[b, j] == 1 and (j, b) not in own:
            rows[0].id, rows[0].match = j, BY_PEOPLE
    return [r for _, _, rows, _ in gone for r in rows]


def put_right_by_volumes(books, volumes, gaz):
    """Moves the lines the volumes show to be another townland's, then the later books' lines that hang on those. Returns
    the lines."""
    def cells(r, columns):
        return {m: v for m, v in columns.items() if m[0] == 'p' and v}
    printed = collections.defaultdict(list)
    for rows in volumes.values():
        for r in rows:
            printed[r.id].append(cells(r, r.values))
    settled = {i: {m: v for m, v in c.items() if m[0] == 'p'} for i, c in settled_by_volumes(volumes).items()}
    out = gone = let_go(books, settled, printed, gaz)
    while gone:
        settled, printed, found = {}, collections.defaultdict(list), {id(r) for r in out}
        for r in out:
            if r.id:
                c = cells(r, shared_people([r]))
                settled[r.id] = {**c, **settled.get(r.id, {})}
                printed[r.id].append(c)
        # these are known to have been taken for each other, so one year will do
        gone = let_go({b: [r for r in rows if id(r) not in found] for b, rows in books.items()}, settled, printed, gaz, 1)
        out = out + gone
    return out


def houses_a_line_out(books, volumes):
    """Leaves out the houses of a county book's line where a count is not what the volumes settle for the townland but is what
    they settle for the line above or below: the page lay askew and the column was cut a line out. On a page with three such
    lines, every line the volumes contradict goes. Returns the lines."""
    settled, gone = settled_by_volumes(volumes), []
    for b, rows in books.items():
        pages = collections.defaultdict(list)
        for r in rows:
            if r.y and not r.town:
                pages[r.page, r.part].append(r)
        for lines in pages.values():
            lines.sort(key=lambda r: r.y)
            out, other = [], []
            for k, r in enumerate(lines):
                near = [settled.get(q.id, {}) for q in lines[max(0, k - 1):k] + lines[k + 1:k + 2]]
                differ = [m for m, v in settled.get(r.id, {}).items() if m[0] == 'h' and r.values.get(m) is not None and r.values[m] != v]
                if any(q.get(m) == r.values[m] for m in differ for q in near):
                    out.append(r)
                elif differ:
                    other.append(r)
            gone += out + (other if len(out) > 2 else [])
    for r in gone:
        r.values = {m: None if m[0] == 'h' else v for m, v in r.values.items()}
        r.second = {m: v for m, v in r.second.items() if m[0] != 'h'}
        for cells in r.reads.values():
            for m in [m for m in cells if m[0] == 'h']:
                del cells[m]
    return gone


def ground_moved(areas):
    """Whether the acres the books of 1851 and 1891 print for a townland, both sure, differ by more than a tenth: which ground
    the people of 1861 to 1881 were counted on is then not known, and they have no rate, as the maps of change have none."""
    then, now = (areas[b][0] if b in areas and areas[b][1] else None for b in ('1851', '1891'))
    return then is not None and now is not None and abs(then - now) > .1 * now


def county(slug, series, land_dir, sizes, by_book=None):
    with open(series.parent / 'gazetteer' / f'{slug.replace("_", chr(39))}.csv', encoding='utf-8') as f:
        gaz = {re.sub(r'\.0$', '', r['id']): r for r in csv.DictReader(f) if r['id'] not in ('', 'nan')}     # a few of the map's rows have no id to join by
    books = load(series, land_dir, slug)
    n = collections.Counter()
    if folder := os.environ.get('TOWNLAND_READINGS'):
        new, n = readings.attach(books, Path(folder), slug)
        for book, lines in new.items():
            joined = []
            on_page = collections.defaultdict(list)
            for source, i, name, parish, page, cells in lines:
                sheet, printed_on = cells.pop('sheet', None), cells.pop('printed_on', None)
                same = [r for r in on_page[page] if source not in r.reads and one_line_read_twice(r, i, name, cells)]
                if len(same) == 1:
                    same[0].reads[source], same[0].sheets[source] = cells, sheet
                elif not any(source in r.reads and r.reads[source] == cells and r.id == i for r in on_page[page]):
                    joined.append(Row.by_eye(book, source, i, name, parish, page, cells, sheet))
                    joined[-1].printed_on = printed_on
                    on_page[page].append(joined[-1])
            books[book].extend(joined)
            n['lines the program does not have'] += len(joined)
        n.update(readings.read_again(books, Path(folder), slug))
    for county_, book, page, y, column in LEFT_OUT:
        for r in books.get(book, ()) if county_ == slug else ():
            if (r.page, r.y) == (page, y):
                r.values = {**r.values, column: None}
                for cells in r.reads.values():
                    cells.pop(column, None)
    n.update(settle_places(books, gaz, sizes))
    if folder:
        take_pairs(Path(folder) / 'left' / f'{COUNTIES.get(slug, slug).lower()}.pairs.csv', books, gaz, n, slug, lambda other: other_books(series, land_dir, Path(folder), other))
    if os.environ.get('TOWNLAND_GAPS'):
        gaps.take(os.environ['TOWNLAND_GAPS'], slug, books, gaz, n, Row.by_eye)
    n.update(own_lines(books, gaz, sizes))
    n['one printed line held twice'] += one_line_held_twice(books)
    lines = collections.defaultdict(list)
    for rows in books.values():
        for r in rows:
            if r.id and not r.town:
                lines[r.id, r.book].append(r)
    in_parts = {i for (i, _), rows in lines.items() if len(rows) > 1}
    volumes = lines_of_the_volumes(os.environ['TOWNLAND_VOLUMES'], slug, gaz, in_parts) if os.environ.get('TOWNLAND_VOLUMES') else {}
    if volumes:
        images = volumes.pop(IMAGES)        # it settles figures only: the other two have shown whose the lines are
        moved = put_right_by_volumes(books, volumes, gaz)
        # a line of a county book nobody has claimed may be the townland a volume prints the same people for
        placed = placed_by_people({**books, **volumes}, gaz, sizes)
        out = houses_a_line_out(books, volumes)
        n['moved: the volumes show them to be another townland\'s'], n['placed by the people the 1861 and 1871 volumes print'] = len(moved), placed
        n['houses left out: cut a line out'] = len(out)
        volumes = {**volumes, IMAGES: images}
        if os.environ.get('TOWNLAND_SHOW'):
            for kind, rows in (('moved', moved), ('houses', out)):
                for r in rows:
                    print('SHOW', slug, kind, r.book, r.page, r.y, r.label, r.id, shared_people([r]), sep='|')
    if folder := os.environ.get('TOWNLAND_1881'):
        books['1881'] = []
        for e in book_of_1881(folder, slug, gaz):
            # one line of the 1881 book is all of a townland only where no other book prints it in parts
            if e.id not in in_parts:
                books['1881'].append(e)
            else:
                for book in BOOKS:
                    for r in lines.get((e.id, book), ()):
                        r.book_of_1881 = e.reads['book of 1881']
    if os.environ.get('TOWNLAND_GAPS'):
        gaps.lines_of_volumes(os.environ['TOWNLAND_GAPS'], slug, volumes, Row.by_eye, in_parts, n)
        gaps.lines_of_1881(os.environ['TOWNLAND_GAPS'], slug, books.setdefault('1881', []), Row.by_eye, in_parts, n)
    n['one printed line held twice'] += one_line_held_twice(books)
    n['acres cut a row out, given back'] = acres_a_line_out(books, sizes)
    own = collections.defaultdict(lambda: collections.defaultdict(list))
    for book, rows in books.items():
        for r in rows:
            if r.id and not r.town:
                own[r.id][book].append(r)
    take_apart(own, sizes, n)
    for book, rows in volumes.items():
        for r in rows:
            own[r.id][book].append(r)
        n[f'lines of the {book} volume'] = len(rows)
    n['townlands of a bracket with no line'] = len(printed_for_several(own, slug, json.loads(JOINT.read_text(encoding='utf-8'))))
    second = SECOND.get(COUNTIES.get(slug, slug).lower(), {})
    n['lines moved from a piece to its townland'] = onto_the_whole(own, COUNTIES.get(slug, slug).lower())
    tables = ([], [], [], [])
    tally = collections.Counter()
    piece_of = PIECES.get(COUNTIES.get(slug, slug).lower(), {})
    pieces = collections.defaultdict(list)
    for piece, key in piece_of.items():
        pieces[key.rsplit('-', 1)[1]].append(piece)
    for i, g in gaz.items():
        if i in second:
            continue        # its row is the other shape's: second_shapes()
        mine, differ = own.get(i, {}), {}
        size = sizes.get(i)
        if size and i in pieces:        # the ground its printed line is for
            size += sum(sizes.get(piece) or 0 for piece in pieces[i])
        ground_of = {b: size and size + (by_book or {}).get(i, {}).get(b, 0) for b in BOOKS}
        mine = keep_to_their_ground(dict(mine), ground_of)
        areas = {b: land(mine, b, 'area') for b in BOOKS}
        # an area stands when its total does, when another book prints the same one, or when the map agrees
        for b, (a, ok) in list(areas.items()):
            if a is not None and not ok:
                again = any(o[0] is not None and abs(o[0] - a) < .01 for k, o in areas.items() if k != b)
                areas[b] = (a, again or bool(size and close(a, ground_of[b])))
        sound = {b for b in areas if mine.get(b) and all(r.sound for r in mine[b])}
        for b in sound:
            a = areas[b][0]
            areas[b] = (a, areas[b][1] or any(k in sound and abs(areas[k][0] - a) <= max(.3, .01 * a) for k in areas if k != b))
        ground = {b: b in sound or covers(b, areas, ground_of[b]) and not any(r.partial for r in mine.get(b, ())) for b in areas}
        loosely = {b: a is None or size is None or abs(a - ground_of[b]) <= max(4, .15 * ground_of[b]) or any(o and k != b and abs(a - o) <= max(4, .15 * o) for k, (o, _) in areas.items())
                   for b, (a, _) in areas.items()}
        for b in BOOKS:
            tally[f'ground differs {b}'] += not ground[b]
        base = {'Id': i, 'Geography': written(g['name']), 'Parish': written(g['parish']), 'County': COUNTIES.get(slug, slug)}
        about = {'Id': i, 'Barony': written(g['barony'])}
        p, un, nought, screened = dict(base), [], set(), collections.defaultdict(set)
        for y in YEARS:
            v, ok = figure(mine, y, 'p', ground, differ)
            p[f'Population_{y}'] = '' if v is None else v
            if v is not None and not ok:
                un.append(str(y))
            if v is not None and not ok and figure(mine, y, 'p', loosely)[1]:
                screened['acres'].add(y)
        for y in SEXES:
            m, f = figure(mine, y, 'm', ground), figure(mine, y, 'f', ground)
            whole = m[0] is not None and f[0] is not None and p[f'Population_{y}'] == m[0] + f[0]
            about[f'Males_{y}'], about[f'Females_{y}'] = (m[0], f[0]) if whole else ('', '')
        for y in no_count(p, mine):
            p[f'Population_{y}'] = ''
            un = [x for x in un if x != str(y)]
            nought.add(y)
            tally['noughts withheld'] += 1
        # a volume's line is the place's where it prints the same people as a book's sound line
        known = sound | {b for b in TOWNLAND_VOLUMES if mine.get(b) and any(same_place(r, o) for r in mine[b] for k in sound if len(mine[k]) == 1 for o in mine[k])}
        # the years only a townland volume, or a line read to fill a gap, settles
        first = {b: rows for b, rows in mine.items() if b != '1881' or any(r.match != gaps.BY_HAND for r in rows)}
        late = {y for y in YEARS if p[f'Population_{y}'] != '' and str(y) not in un and not figure_in_books(first, y, 'p', ground)[1]}
        for screen, years in (('books', books_disagree(mine, differ, areas)), ('jump', sudden(mine, p, un, lambda a, b: {a, b} <= known, late))):
            for y in years:
                if str(y) not in un and p[f'Population_{y}'] != '':
                    un.append(str(y))
                    screened[screen].add(y)
        jumps_in_one_book(mine, p, un, tally)
        for screen, years in screened.items():
            tally[f'screen {screen}: figures'] += len(years)
            tally[f'screen {screen}: townlands'] += 1
        for y in YEARS:
            tally[f'p{y}'] += p[f'Population_{y}'] != ''
            tally[f'p{y} stands'] += p[f'Population_{y}'] != '' and str(y) not in un
        un.sort()
        p['Unclear'] = ' '.join(un)
        sure = {y: p[f'Population_{y}'] for y in YEARS if p[f'Population_{y}'] != '' and str(y) not in un}
        extent = lambda y: next((areas[b][0] for b in BOOKS_OF[y] if b in areas and areas[b][0] is not None and areas[b][1]), size)
        moved = ground_moved(areas)
        for y in YEARS:
            a = None if moved and 1851 < y < 1891 else extent(y)
            p[f'People_per_km2_{y}'] = round(sure[y] / (a * SQ_KM_PER_ACRE), 1) if y in sure and a and a >= 1 else ''
        tally['no rate 1861 to 1881, the ground moved'] += moved and any(y in sure for y in (1861, 1871, 1881))
        for a, b in ((1841, 1851), (1841, 1911)):
            # the same ground at both dates, and enough people for a percentage to mean something
            alike = a == 1841 and b == 1851 or (extent(a) and extent(b) and abs(extent(a) - extent(b)) <= .1 * extent(b))
            p[f'Change_{a}_{b}_pct'] = round(100 * (sure[b] - sure[a]) / sure[a], 1) if alike and a in sure and b in sure and sure[a] >= 10 else ''
        h, un = dict(base), []
        for y in YEARS:
            v, ok = figure(mine, y, 'h', ground) if y not in nought else (None, False)
            h[f'Houses_{y}'] = '' if v is None else v
            if v is not None and not ok:
                un.append(str(y))
        for y in SEXES:
            v, _ = figure(mine, y, 'hi', ground)
            ok = all(r.adds or str(y) in r.houses_by_eye for r in mine.get(next(b for b in BOOKS_OF[y] if b in BOOKS), []))      # inhabited, empty and being built make the houses
            good = v is not None and h[f'Houses_{y}'] != '' and v <= h[f'Houses_{y}']
            h[f'Inhabited_{y}'] = v if good else ''
            shown = good and ok and v and y in sure and str(y) not in un
            if shown and unlikely_houses(sure[y], v) and not two_books_alike(mine, y, h[f'Houses_{y}'], sure[y]):
                # nobody read the houses a second time: a count that gives such a household is a misread one, as far as we can tell
                un.append(str(y))
                shown = False
                tally[f'houses unlikely {y}: {"over 15" if sure[y] / v > 15 else "under 1.5"}'] += 1
            elif shown and lost_a_ten(sure[y], h[f'Houses_{y}'], v):
                un.append(str(y))
                shown = False
                h[f'Inhabited_{y}'] = ''
                tally[f'inhabited houses unlikely {y}'] += 1
            elif good and not shown and str(y) not in un and lost_a_ten(None, h[f'Houses_{y}'], v):
                h[f'Inhabited_{y}'] = ''
                tally[f'inhabited houses unlikely, no ratio {y}'] += 1
            h[f'People_per_house_{y}'] = round(sure[y] / v, 1) if shown else ''
        un.sort()
        h['Unclear'] = ' '.join(un)
        ld, un = dict(base), []
        for b in BOOKS:
            a, ok = areas[b]
            ld[f'Acres_{b}'] = '' if a is None else round(a, 2)
            if a is not None and not (ok and ground[b]):
                un.append(f'area {b}')
            v, vok = land(mine, b, 'val')
            if (slug, b) in PENCE_CUT_OFF and not vok:
                v = None
            ld[f'Valuation_{b}'] = '' if v is None else f'{v:.2f}'.rstrip('0').rstrip('.')
            if v is not None and not (vok and ground[b]):
                un.append(f'valuation {b}')
            ld[f'Pounds_per_acre_{b}'] = round(v / a, 2) if v is not None and vok and a and ok and ground[b] else ''
            tally[f'area {b}'] += a is not None; tally[f'area {b} stands'] += a is not None and ok
            tally[f'val {b}'] += v is not None; tally[f'val {b} stands'] += v is not None and vok
        ld['Unclear'] = ', '.join(un)
        about['Pages'] = ' '.join(pages_of(slug, b, mine[b]) for b in (*BOOKS, '1881')
                                  if mine.get(b) and (b in BOOKS or mine[b][0].match != gaps.BY_HAND))
        about['Books_differ'] = '; '.join(f'{y}: {v}' for y, v in sorted(differ.items()))
        # by themselves: the townland page cites every book in Pages, and has no wording yet for the volumes
        if volumes:
            to_fill = [r for r in mine.get('1881', ()) if r.match == gaps.BY_HAND]
            about['Volume_pages'] = ' '.join(pages_of(slug, b, lines) for b in TOWNLAND_VOLUMES
                                             if (lines := [*mine.get(b, ()), *(to_fill if b == IMAGES else ())])).replace(IMAGES, '1881')
        tally['books differ'] += bool(differ)
        others = [gaz[o] for o in ([piece_of[i].rsplit('-', 1)[1]] if i in piece_of else pieces.get(i, ()))]
        shared_with = ', '.join(sorted({written(o['name']) + (f" ({written(o['parish'])})" if o['name'] == g['name'] else '') for o in others}))
        for table, row in zip(tables, (p, h, ld, about)):
            table.append({**row, 'Same_ground_as': '', 'Part_of': piece_of.get(i, ''), 'Shared_with': shared_with})
        tally['townlands'] += 1
        tally['with any figure'] += bool(mine)
    return (*tables, unsettled(slug, own, tables)), n, tally


def one_line_held_twice(books):
    """Takes off a line read by eye that is a line already there, read again under another page number: one townland, one book,
    the same acres, roods and perches, and no people that differ. Its readings go to the line that stays. Two parts of a
    townland do not have the same extent to the perch. Returns how many."""
    n = 0
    for rows in books.values():
        placed = collections.defaultdict(list)
        for r in sorted(rows, key=lambda r: not r.y):
            if not r.id or r.town:
                continue
            area = r.settle('area')[0]
            people = shared_people([r])
            for o in placed[r.id] if area and not r.y else ():
                theirs = shared_people([o])
                if o.settle('area')[0] == area and all(theirs.get(k, v) == v for k, v in people.items()):
                    o.reads.update({f'{k} again': cells for k, cells in r.reads.items()})
                    r.id = ''
                    n += 1
                    break
            else:
                placed[r.id].append(r)
    return n


def like_acres(area, known):
    return sum(abs(acres(area) - a) <= max(1, .15 * a) for a in known)


def acres_a_line_out(books, sizes):
    """Gives a line the acres of its own row where the page lay askew and the program cut the columns up to three rows out:
    the acres it has are near no other book's for its townland, and those of a row beside it are another book's, to the perch,
    not that row's own townland's, and like those of more of the other books and the map. Its people must be those of another
    book: if they differ the whole line is another townland's. Returns how many."""
    peopled = collections.defaultdict(list)
    for book, rows in books.items():
        for r in rows:
            if r.id and not r.town and book in readings.PEOPLE:
                peopled[r.id].append((book, shared_people([r])))
    printed = collections.defaultdict(lambda: collections.defaultdict(list))
    for book, rows in books.items():
        for r in rows:
            if r.id and not r.town:
                printed[r.id][book].append(r.settle('area')[0])

    def others(i, book):
        return {v[0] for b, v in printed[i].items() if b != book and len(v) == 1} - {None} if i else set()

    out = []
    for book, rows in books.items():
        pages = collections.defaultdict(list)
        for r in rows:
            if r.y:
                pages[r.page, r.part].append(r)
        for lines in pages.values():
            lines.sort(key=lambda r: r.y)
            has = [r.settle('area')[0] for r in lines]
            for k, r in enumerate(lines):
                if not r.id or r.town or len(printed[r.id][book]) > 1 or not has[k]:
                    continue
                theirs = others(r.id, book)
                if any(close(acres(has[k]), acres(a)) for a in theirs):
                    continue
                beside = {has[m] for m in range(max(0, k - 3), min(len(lines), k + 4)) if m != k and has[m] in theirs - others(lines[m].id, book)}
                known = [acres(v[0]) for b, v in printed[r.id].items() if b != book and len(v) == 1 and v[0]] + [sizes[r.id]] * (r.id in sizes)
                people = dict(peopled[r.id]).get(book, {})
                same = [v == q[c] for b, q in peopled[r.id] if b != book for c, v in people.items() if c in q]
                if same and all(same) and len(beside) == 1 and like_acres(min(beside), known) > like_acres(has[k], known):
                    out.append((r, beside.pop()))
    for r, area in out:
        for cells in r.reads.values():
            cells.pop('area', None)
        r.area, r.area_ok = area, True
    return len(out)


def one_line_read_twice(r, i, name, cells):
    """Whether a line read by eye is one already read: like names, and all of its figures the same but one."""
    if i and r.id and i != r.id or readings.like(r.eye_name, name) < .8:
        return False
    first = next(iter(r.reads.values()))
    both = [m for m in cells if m in first]
    unlike = sum(cells[m] != first[m] for m in both)
    return len(both) >= 3 and (unlike <= 1 or unlike == 2 and len(both) >= 6 and 'area' in both and cells['area'] == first['area'])


def pages_of(slug, book, lines):
    """'1891:12+13', '1891@galway:12' where the lines are in another county's book, '1891b:266' where they were read in the
    second copy of the book or are in the second of its two files (history_townland_entries.py, SECOND_COPY and RIDINGS)."""
    out = collections.defaultdict(set)
    for r in lines:
        county = r.printed_in or slug
        part, page = r.printed_on or (r.part, r.page)
        out[county, 'b' if r.copy_page or part == 2 and (county, book) in TWO_FILES else ''].add(r.copy_page or page + PAGE_SHIFT.get((county, book), 0))
    return ' '.join(f'{book}{copy}{"" if c == slug else "@" + COUNTIES.get(c, c).lower()}:{"+".join(map(str, sorted(pages)))}' for (c, copy), pages in out.items())


def unsettled(slug, own, tables):
    """The cells of placed lines that do not stand, and whose figure does not stand in the tables either: what to read again."""
    people, land_of = ({r['Id']: r for r in t} for t in (tables[0], tables[2]))
    out = []
    for i, books in own.items():
        if i not in people:
            continue
        open_years = {y for y in YEARS if people[i][f'Population_{y}'] == '' or str(y) in people[i]['Unclear'].split()}
        for book in BOOKS:
            for r in books.get(book, ()):
                wanted = [(f'p{y}', f'persons{y}') for y in readings.PEOPLE[book] if y in open_years]
                wanted += [(m, f'{w}{book}') for m, w in (('area', 'area'), ('val', 'valuation'))
                           if land_of[i][f"{'Acres' if m == 'area' else 'Valuation'}_{book}"] == '' or f'{w} {book}' in land_of[i]['Unclear'].split(', ')]
                for m, measure in wanted:
                    v, ok, on = r.settle(m)
                    if ok or on == 'joint':
                        continue
                    votes = {k: c[m][0] for k, c in r.reads.items() if m in c}
                    if r.program(m) is not None:
                        votes['program'] = r.program(m)
                    out.append({'county': slug, 'book': book, 'townland_id': i, 'name': people[i]['Geography'], 'page': r.page, 'row_y': r.y or None,
                                'sheet': next(iter(r.sheets.values()), None), 'line': next(iter(r.lines.values()), None), 'printed_name': r.eye_name or r.label, 'measure': measure, 'votes': votes})
    return out


def write(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='') as f:
        w = csv.DictWriter(f, list(rows[0]), lineterminator='\n')
        w.writeheader()
        w.writerows(rows)


def main(out, slugs):
    series, land_dir = Path(os.environ['TOWNLAND_SERIES']), Path(os.environ['TOWNLAND_LAND'])
    sizes = json.loads(Path(os.environ['TOWNLAND_AREAS']).read_text(encoding='utf-8'))
    every, again, by_book = collections.Counter(), [], ground_by_book(sizes)
    for slug in slugs or sorted(sizes):
        tables, n, tally = county(slug, series, land_dir, sizes[slug], by_book.get(slug))
        again.extend(tables[4])
        tables = tables[:4]
        name = COUNTIES.get(slug, slug).lower()
        order = {r['Id']: (r['Geography'], int(r['Id'])) for r in tables[0]}
        for table, rows in zip(TABLES, tables):
            rows.sort(key=lambda r: order[r['Id']])
            write(out / f'{name}-{table}.csv', rows)
        every.update(tally)
        print(name, dict(n), {k: v for k, v in tally.items() if k in ('townlands', 'with any figure')},
              ' '.join(f'{y}:{tally[f"p{y} stands"]}/{tally[f"p{y}"]}' for y in YEARS))
    names = [COUNTIES.get(slug, slug).lower() for slug in slugs or sorted(sizes)]
    parts_by_book(out, names)
    second_shapes(out, names)
    if path := os.environ.get('TOWNLAND_UNSETTLED'):
        Path(path).write_text(json.dumps(again, ensure_ascii=False), encoding='utf-8')
    return every


if __name__ == '__main__':
    every = main(Path(sys.argv[1]), sys.argv[2:])
    print(json.dumps(every))
