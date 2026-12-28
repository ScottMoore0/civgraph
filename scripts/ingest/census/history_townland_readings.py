"""The second and third readings of the townland books, made by eye in December 2026, put beside the program's reading of
the same printed line.

A new figure stands when two readings made apart from each other agree on it. No reading is ever chosen because a total
comes out. Folder (TOWNLAND_READINGS): key/ (the lines asked for: page, y, the program's figures, the townland), read/ and
read2/ (what was read, line by line: `n|A R P|people of each census|L s d`, `!` where the named line was next to the one
asked for, `}` where one figure is printed for several lines), keyD/, readD/ and readD2/ (single lines read once more, some twice), keyM/, readM/
and readM2/ (whole blocks read with their names, some twice), second/ (<county>-<book>.json: the cells as a second machine reader
made them out, trained on other counties only; it bears out the program's figure,
or withholds it where it plainly has another), lines/ (<county>-<book>.json: the lines left over, read once more by eye with their houses)."""
import collections
import difflib
import functools
import json
import re

PEOPLE = {'1851': (1841, 1851), '1891': (1851, 1861, 1871, 1881, 1891), '1901': (1881, 1891, 1901), '1911': (1891, 1901, 1911)}
# A county's figures in the second of its two files (Dublin: the city is the first), where a key does not say so.
PART = {('Dublin', '1901'): 2, ('Dublin', '1911'): 2}
# Three lines only the second reader has whole, on sheets with a mark too many or too few: seen in the books.
SEEN_ON = {('Dublin-1891-009', 'Stormanstown Townland'): (1, 25), ('Dublin-1891-001', 'Blakestown'): (1, 19), ('Galway-1891-045', '?reaghaun'): (1, 85)}
BY_LINE = (('read', 'key'), ('read2', 'key'), ('readD', 'keyD'), ('readD2', 'keyD'))


def acres_read(text):
    a = text.split()
    if len(a) == 3 and all(x.isdigit() for x in a) and int(a[1]) < 4 and int(a[2]) < 40:
        return tuple(map(int, a))
    return None


def pounds_read(text):
    a = text.split()
    half = 0
    if len(a) == 3 and re.search('[½h]$', a[2]):
        half, a[2] = .5, a[2][:-1] or '0'
    if len(a) == 3 and all(x.isdigit() for x in a) and int(a[1]) < 20 and int(a[2]) < 12:
        return int(a[0]), int(a[1]), int(a[2]) + half
    return None


def cells(book, area, people, value):
    """{measure: (figure, whether it is one figure for several lines)} of a line as read; what was not made out is left out."""
    out = {}
    for m, text, read in (('area', area, acres_read), ('val', value, pounds_read)):
        v = read(text.replace('}', ' ').replace(',', ''))
        if v is not None or '}' in text:
            out[m] = (v, '}' in text)       # a bracket and no figure: it stands on another line
    ys, words = PEOPLE[book], people.replace(',', '').split()
    if len(words) > len(ys):
        words = re.sub(r'\}\s+', '}', ' '.join(words)).split()
    for y, x in zip(ys, words):
        if x.strip('}').isdigit():
            out[f'p{y}'] = (int(x.strip('}')), '}' in x)
        elif '}' in x or x == '*':
            out[f'p{y}'] = (None, True)     # counted with another line, or in a note
    return out


def lines_read(path):
    """{line number: (cells as text, whether the named line was next to the one asked for)}; 'T' where it is a total."""
    out = {}
    for line in path.read_text(encoding='utf-8').splitlines():
        moved = line.strip().endswith('!')
        p = line.strip().rstrip('!').strip().split('|')
        if p and p[0].strip().isdigit():
            out[int(p[0])] = 'T' if len(p) > 1 and p[1].strip() == 'T' else (p[1:], moved) if len(p) >= 4 else None
    return out


def ran_together(value, usual, size):
    """Pounds, shillings and pence the program read as one number (186 15 0 as 18615 or 186150), taken apart: the one way
    to do it that comes near the usual value of an acre of this townland. None where there is no such way, or two."""
    if not usual or not size or value[1] or value[2] or value[0] / size < 4 * usual:
        return None
    digits, ways = str(value[0]), set()
    for pence in ('', *(d for d in ('0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11') if digits.endswith(d))):
        rest = digits[:len(digits) - len(pence)] if pence else digits
        for n in (1, 2):
            s = rest[len(rest) - n:]
            if s and rest[:-n] and int(s) < 20 and not (n == 2 and s[0] == '0'):
                ways.add((int(rest[:-n]), int(s), int(pence or 0)))
    near = [w for w in ways if 1 / 2.2 <= (w[0] + w[1] / 20) / size / usual <= 2.2]
    # shillings are nearly always 0, 5, 10 or 15 and pence 0
    common = [w for w in near if w[1] % 5 == 0 and w[2] == 0]
    return common[0] if len(common) == 1 else near[0] if len(near) == 1 else None


def blocks_of(keys, stem):
    """[(part, page)] of the blocks a sheet of names was pasted from, top to bottom, as it was cut: a block goes on while the
    lines asked for are of one page and near each other (sheets 900 and after were cut a little otherwise)."""
    apart, most = (220, 28) if stem[-3] == '9' else (150, 30)
    alone = PART.get(tuple(stem.split('-')[:2]), 1)
    out, last, size = [], None, 0
    for k in keys:
        here = (k.get('part') or alone, int(k['page']))
        if last and here == out[-1] and 0 <= k['y'] - last['y'] < apart and size < most:
            size += 1
        else:
            out.append(here)
            size = 1
        last = k
    return out


def pages_of_lines(text, keys, stem, book):
    """{line of a sheet's text: (part, page)}: the reader wrote `---` between two blocks. Where the marks are not as many as the
    blocks, a line is on the page of the known lines above and below it, if both are on one; the others are left out."""
    parts, at, block = {}, {}, 0
    lines = [x.strip() for x in text.splitlines()]
    for n, x in enumerate(lines):
        if x.startswith('---'):
            block += 1
        elif x:
            parts[n] = block
    blocks = blocks_of(keys, stem)
    if len({*blocks}) == 1:
        return {n: blocks[0] for n in parts}
    known = collections.defaultdict(set)
    for k in keys:
        people = tuple(str(k['v'].get(f'persons{y}')) for y in PEOPLE[book])
        if sum(x not in ('None', '', '0') for x in people) > 1:
            known[people].add((k.get('part') or PART.get(tuple(stem.split('-')[:2]), 1), int(k['page'])))
    for n in parts:
        p = lines[n].split('|')
        if len(p) >= 4 and p[0] not in ('P', 'H', 'T', 'N'):
            c = cells(book, *p[1:4])
            found = known.get(tuple(str(c.get(f'p{y}', (None,))[0]) for y in PEOPLE[book]), ())
            if len(found) == 1:
                at[n] = next(iter(found))
    # a last mark may stand for a block with no line of a townland, or only end the text
    last = max(parts.values(), default=0)
    if len(blocks) in (block + 1, last + 1):
        wrong = sum(blocks[parts[n]] != b for n, b in at.items())
        if wrong <= 1 and wrong * 5 <= len(at):
            return {n: blocks[b] for n, b in parts.items()}
    order = {b: i for i, b in reversed([*enumerate(blocks)])}
    # a figure alike by chance is out of the order of the sheet
    at = {n: b for n, b in at.items() if all(order[b] >= order[c] for m, c in at.items() if n - 6 <= m < n) or
          all(order[b] <= order[c] for m, c in at.items() if n < m <= n + 6)}
    out = {}
    for n in parts:
        above, below = max((m for m in at if m <= n), default=None), min((m for m in at if m >= n), default=None)
        if above is not None and below is not None and at[above] == at[below]:
            out[n] = at[above]
        elif above is not None and parts[above] == parts[n]:
            out[n] = at[above]
        elif below is not None and parts[below] == parts[n]:
            out[n] = at[below]
        elif above is None and below is not None and at[below] == blocks[0]:
            out[n] = blocks[0]
        elif below is None and above is not None and at[above] == blocks[-1]:
            out[n] = blocks[-1]
    return out


def page_in_first(line, c, first):
    """The (part, page) the first reader of a sheet has the same line on, or None: `first` is [(name, cells, (part, page))]."""
    found = {where for name, other, where in first if like(name, line) >= .6 and any(m in other and other[m] == v for m, v in c.items() if v[0])}
    return found.pop() if len(found) == 1 else None


def attach(books, folder, slug):
    """Puts each reading on its printed line (row.reads[name of the reading][measure] = (figure, joint)). A line read beside
    the one asked for is looked for among its neighbours. Returns the lines the program does not have, and the counts."""
    n, new = collections.Counter(), collections.defaultdict(list)
    # the sheets of the two readers who settled a blurred total from its males and females
    added = set()
    for f in ('s1.txt', 's5.txt'):
        if (folder / 'batchN' / f).exists():
            added |= {x.split()[0].removesuffix('.png') for x in (folder / 'batchN' / f).read_text(encoding='utf-8').splitlines() if x.strip()}
    for book, rows in books.items():
        at, page = collections.defaultdict(list), collections.defaultdict(list)
        for r in rows:
            at[(r.page, r.y)].append(r)
            page[r.page].append(r)
        second = folder / 'second' / f'{slug}-{book}.json'
        if second.exists():
            made_out = json.loads(second.read_text(encoding='utf-8'))
            for r in rows:
                r.second = made_out.get(f'{r.part}:{r.page}:{r.y}', {}) if r.y else {}
        moves = []
        for source, keys in BY_LINE:
            for f in sorted((folder / source).glob(f'{slug}-{book}-*.txt')):
                key = folder / keys / f'{f.stem}.json'
                if not key.exists():
                    continue
                got = lines_read(f)
                for k in json.loads(key.read_text(encoding='utf-8')):
                    q = got.get(k['n'])
                    here = at.get((int(k['page']), int(k['y'])), [])
                    here = [r for r in here if len(here) == 1 or like(r.label, k['name']) > .8][:1]
                    if q == 'T':
                        n['totals'] += 1
                        for r in here:
                            r.total = True
                        continue
                    if q is None:
                        n['not read'] += 1
                        continue
                    text, moved = q
                    c = cells(book, *text[:3])
                    if not moved:
                        for r in here:
                            r.reads[source], r.sheets[source], r.lines[source] = c, f.stem, k['n']
                            n[source] += 1
                        n['line not found'] += not here
                        continue
                    # the named line is above or below: the one whose people are those read
                    around = [r for r in page[int(k['page'])] if 0 < abs(r.y - int(k['y'])) <= 190]
                    found = [r for r in around if same_people(book, r, c)]
                    k['sheet'] = f.stem
                    moves.append((source, here[0] if here else None, found[0] if len(found) == 1 else None, k, c))
        for source, here, found, k, c in moves:
            n['read beside the line asked for'] += 1
            if here is not None and not here.named:
                here.id, here.match = '', ''        # its name is another line's
            if found is not None:
                found.reads[source], found.sheets[source] = c, k['sheet']
                if k['id']:
                    found.id, found.match, found.named, found.label = k['id'], 'eye', True, k['name']
            elif k['id']:
                new[book].append((source, k['id'], k['name'], '', int(k['page']), {**c, 'printed_on': (k.get('part') or PART.get((slug, book), 1), int(k['page']))}))
        first = collections.defaultdict(list)
        for source in ('readM', 'readM2'):
            for f in sorted((folder / source).glob(f'{slug}-{book}-*.txt')):
                key = folder / 'keyM' / f'{f.stem}.json'
                if not key.exists():
                    continue
                keys, text = json.loads(key.read_text(encoding='utf-8')), f.read_text(encoding='utf-8')
                on = {int(k['page']) for k in keys}
                where = pages_of_lines(text, keys, f.stem, book)
                around = [r for p in on for r in page[p]]
                parish = ''
                for at_line, line in enumerate(text.splitlines()):
                    line = line.strip()
                    if line.startswith('P|'):
                        parish = line[2:]
                    p = line.split('|')
                    if len(p) < 4 or p[0] in ('P', 'H', 'T', 'N'):
                        continue
                    c = cells(book, *p[1:4])
                    n[source] += 1
                    where_it_is = where.get(at_line) or page_in_first(p[0], c, first[f.stem]) or SEEN_ON.get((f.stem, p[0]))
                    if source == 'readM' and where_it_is:
                        first[f.stem].append((p[0], dict(c), where_it_is))
                    own = c.pop(f'p{book}', None) if source == 'readM2' and f.stem in added else None
                    found = [r for r in around if same_people(book, r, c)]
                    if len(found) > 1:
                        found = [r for r in found if like(r.label, p[0]) >= .7] or found
                    if len(found) == 1:
                        r = found[0]
                        r.reads[source], r.sheets[source] = c, f.stem
                        if own and not own[1]:
                            r.added_up[f'p{book}'] = own[0]
                        r.eye_name, r.eye_parish = r.eye_name or p[0], r.eye_parish or parish or r.parish
                    elif on:
                        if not where_it_is:
                            raise ValueError(f'{source}/{f.stem}: the page of this line is not known: {line}')
                        # the lowest page of the sheet is what the lines are compared by, as they always were; the true one is cited
                        new[book].append((source, '', p[0], parish, min(on), {**c, 'sheet': f.stem, 'printed_on': where_it_is}))
    return new, n


def read_again(books, folder, slug):
    """Puts the last readings by eye (lines/) on their lines: the people as readings of their own, the houses only where two
    readers have the same inhabited, empty, being built and all, which add up. Returns how many lines were found."""
    n = collections.Counter()
    for book, rows in books.items():
        path = folder / 'lines' / f'{slug}-{book}.json'
        if not path.exists():
            continue
        for x in json.loads(path.read_text(encoding='utf-8')):
            here = [r for r in rows if r.page == x['page'] and (r.part == x['part'] and r.y == x['y'] and x['label'] in (r.label, r.eye_name) if x['y']
                                                                else not r.y and r.eye_name == x['label'])]
            if len(here) != 1:
                n['lines read again, not found'] += 1
                continue
            r, houses = here[0], [{m: v for m, v in c.items() if m[0] == 'h'} for c in x['readings']]
            n['lines read again'] += 1
            for i, c in enumerate(x['readings']):
                r.reads[f'again{i + 1}'] = {m: (v, m in x['joint']) for m, v in c.items() if m[0] == 'p' or m[0] == 'h' and m in x['joint']}
            houses_that_add_up(r, houses)
    return n


def houses_that_add_up(r, houses):
    """Puts on a line the houses two readings have alike for a year, where inhabited, empty and being built make them all."""
    for year in {m[-4:] for m in houses[0] if m[0] == 'h'} if len(houses) == 2 else ():
        a, b = ({k: h.get(f'{k}{year}') for k in ('hi', 'hu', 'hb', 'h')} for h in houses)
        if a == b and None not in a.values() and a['hi'] + a['hu'] + a['hb'] == a['h']:
            r.houses_by_eye.add(year)
            r.values = {**r.values, **{f'{k}{year}': v for k, v in a.items()}}


def same_people(book, r, c):
    """Whether a printed line is the one read: its people the same but for one census at most, and not all nought."""
    ys = [f'p{y}' for y in PEOPLE[book] if f'p{y}' in c and r.values.get(f'p{y}') is not None]
    same = sum(c[y][0] == r.values[y] for y in ys)
    if len(ys) < 2 or not any(c[y][0] for y in ys):
        return False
    alike = 'area' in c and r.area and c['area'][0] == tuple(r.area)
    return same == len(ys) or same >= len(ys) - 1 and (len(ys) > 3 or bool(alike))


@functools.lru_cache(maxsize=None)
def plain(name):
    name = re.sub(r'\(.*?\)', ' ', (name or '').lower())
    name = re.sub(r"\b(townland|townld|twnld|t.land|part of|pt\.? of|pt|parish|par|p)\b\.?", ' ', name)
    for short, whole in (('lr', 'lower'), ('upr', 'upper'), ('up', 'upper'), ('nth', 'north'), ('sth', 'south')):
        name = re.sub(rf'\b{short}\b\.?', whole, name)
    return ' '.join(sorted(re.findall(r'[a-z]+', name)))


@functools.lru_cache(maxsize=None)
def like(a, b):
    a, b = plain(a), plain(b)
    if not a or not b:
        return 0
    return max(difflib.SequenceMatcher(None, a, b).ratio(), float(a.replace(' ', '') == b.replace(' ', '')))
