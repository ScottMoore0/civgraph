"""The readings made to fill gaps (26 December 2026), put on their printed lines: TOWNLAND_GAPS/<county>.json, a list of

  {book, page, y, label, id, townland, sheet, parts, readings: [{measure: figure}], in_note: [measure], new: true, parish}

`nil` (the 1881 book only): the years for which every reading made out the dot the book prints for nobody, on a line with
its own acres and no letter to a note on its name or in its cells.
`proved` (the 1861 and 1871 volumes only): the columns whose figure the page itself proves: men and women add up to it, or both
volumes print it. For an island, a dot in every column: it cannot be counted with a town.

page and y say which line of the program's; a line read by eye has no y, and is found by its sheet and name. `id` is given
where the line was found to be that townland's by its printed name with its parish or the acres another book prints for the
townland, never by its name alone; `parts` where the townland is printed in several lines. `readings` are further readings by eye, each made without sight of any other. `in_note`: the
book prints a letter for the cell and gives one figure with another place's in a note. `new`: the program has no such line;
`printed_in` names the county in whose book it stands, where that is another; `copy_page` is its page in the second copy of
the book, where the first lacks the page or has it damaged.
`misprint`: the measures read rightly but misprinted, as the other books and the map show: the figure is marked unclear.
So is one figure printed for the townland's parts in two parishes, which the map draws apart. `why` says which.
`unsettled`: measures looked at again whose print cannot be made out for certain: marked unclear too.
`anew`: measures looked at again on a larger picture of the line: these readings take the place of every earlier one.
`beside_name`: acres or valuation read beside the townland's own printed name, on acres that another book prints or the map
has: they stand although the program put the line's people in doubt."""
import json
from pathlib import Path

import history_townland_readings as readings

FIGURES = ('area', 'val')
BY_HAND = 'by hand'
VOLUMES = ('1861', '1871')


def cell(measure, figure):
    return (tuple(figure) if measure in FIGURES else figure, False)


def entries(folder, slug, of):
    path = Path(folder) / f'{slug}.json'
    return [x for x in json.loads(path.read_text(encoding='utf-8')) if of(x['book'])] if path.exists() else []


def lines_of_1881(folder, slug, rows, by_eye, in_parts, n):
    """Adds the lines of the 1881 book read to fill gaps to those already read of it: that book prints 1841 to 1881 side by
    side. Not for a townland another book prints in parts: a line here may be one part."""
    have = {r.id: r for r in rows}
    for x in entries(folder, slug, lambda book: book == '1881'):
        if x['id'] in in_parts:
            n['gaps: lines of the 1881 book left, printed in parts elsewhere'] += 1
            continue
        r = have.get(x['id'])
        if r is None:
            r = have[x['id']] = by_eye('1881', 'gap1', x['id'], x['label'], x.get('parish', ''), x['page'], {}, x['sheet'])
            r.reads, r.match = {}, BY_HAND
            rows.append(r)
        for k, cells in enumerate(x['readings'], 1):
            r.reads.setdefault(f'gap{k}', {}).update({m: cell(m, v) for m, v in cells.items()})
        for m in x.get('in_note', ()):
            r.reads.setdefault('gap1', {})[m] = (None, True)
        r.nil = {*x.get('nil', ())}
        n['gaps: lines of the 1881 book'] += 1


def lines_of_volumes(folder, slug, volumes, by_eye, in_parts, n):
    """Puts the lines of the 1861 and 1871 volumes read twice by eye to fill gaps in place of the machine's readings of them."""
    for x in entries(folder, slug, lambda book: book in VOLUMES):
        if x['id'] in in_parts:
            n['gaps: lines of the 1861 and 1871 volumes left, printed in parts elsewhere'] += 1
            continue
        rows = volumes.setdefault(x['book'], [])
        r = next((r for r in rows if r.id == x['id']), None)
        if r is None:
            r = by_eye(x['book'], 'volume', x['id'], x['label'], x['parish'], x['page'], {})
            r.reads, r.sheets = {}, {}
            rows.append(r)
        first, second = x['readings']
        r.page, r.proved = x['page'], {*x['proved']}
        r.values, r.second = {m: v for m, v in first.items() if second.get(m) == v}, dict(second)
        n['gaps: lines of the 1861 and 1871 volumes'] += 1


def take(folder, slug, books, gaz, n, by_eye):
    """Puts the readings of a county on its lines, and the lines on their townlands. by_eye makes a line the program lacks."""
    placed = {}
    for x in entries(folder, slug, lambda book: book not in ('1881', *VOLUMES)):
        book, i = x['book'], x.get('id') or ''
        rows = books.get(book, [])
        if x.get('instead'):        # the program's line there has another row's figures: the page lay askew
            out = [r for r in rows if r.page == x['page'] and r.y in x['instead']]
            rows[:] = [r for r in rows if r not in out]
            n['gaps: lines of the program taken off, cut a row out'] += len(out)
        if x.get('new'):
            r = by_eye(book, 'gap1', i, x['label'], x.get('parish', ''), x['page'], {}, x.get('sheet'))
            r.reads, r.printed_in, r.copy_page = {}, x.get('printed_in', ''), x.get('copy_page', 0)
            rows.append(r)
            n['gaps: lines the program does not have'] += 1
        else:
            found = [r for r in rows if r.page == x['page'] and r.y == x['y'] and r.label == x['label']] if x['y'] else \
                    [r for r in rows if not r.y and r.eye_name == x['label'] and x['sheet'] in r.sheets.values() and (r.id == i or not r.id)]
            if len(found) != 1:
                n['gaps: line not found'] += 1
                continue
            r = found[0]
        wrong = x.get('misread', ())        # looked at again: the program's own reading of the cell is wrong
        for m in wrong if wrong != 'where unlike' else [m for m, v in x['readings'][0].items() if r.program(m) not in (None, cell(m, v)[0])]:
            if m in ('area', 'val'):
                setattr(r, m, None)
            else:
                r.values.pop(m, None)
        r.misprint |= {*x.get('misprint', ()), *x.get('unsettled', ())}
        for m in x.get('anew', ()):
            for cells in r.reads.values():
                cells.pop(m, None)
        r.beside_name |= {*x.get('beside_name', ())}
        for k, cells in enumerate(x['readings'], 1):
            r.reads.setdefault(f'gap{k}', {}).update({m: cell(m, v) for m, v in cells.items()})
            n['gaps: readings'] += len(cells)
        readings.houses_that_add_up(r, x['readings'])
        for m in x.get('in_note', ()):
            if m == 'area' and any(o.id == r.id != '' and o is not r for o in rows):
                continue        # its acres are in the townland's other line: the two together are the townland
            r.reads.setdefault('gap1', {})[m] = (None, True)
            n['gaps: given in a note with another place'] += 1
        if x.get('place') and i in gaz:
            placed.setdefault((i, book), []).append(r)
    for (i, book), rows in placed.items():
        for r in books[book]:
            if r.id == i and r not in rows:
                r.id = ''
        for r in rows:
            r.id, r.match, r.named, r.paired, r.town = i, BY_HAND, True, True, False
            n['gaps: lines put with their townland'] += 1
