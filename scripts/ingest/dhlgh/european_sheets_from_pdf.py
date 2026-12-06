"""Count sheets of the 2014 and 2019 European Parliament elections, from the text layer of the
Department's results PDFs, as blocks of data/elections/european-count-sheets.txt (printed to stdout).

Each sheet is a ruled table: PyMuPDF's find_tables gives its cells exactly, where pdftotext mixes the
rows. A cell holds the transfer and, under it, the result ("+ 1,025" / "84,289"); a sheet running over
several pages repeats the rows in the same order. Figures are copied as printed, never worked out;
european_count_sheets.py checks the arithmetic.

  python scripts/ingest/dhlgh/european_sheets_from_pdf.py SOURCES_DIR

SOURCES_DIR: the folder with 2014/ and 2019/ (E:/civgraph-sources/ie-european; its MANIFEST.tsv has
each file's address and sha256).
"""
import json
import os
import re
import sys
import unicodedata

import pymupdf

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
HELD = os.path.join(REPO, 'data', 'elections-source', 'data', 'elections', 'ireland-european')
# date, contest file, PDF, PDF pages, page label, seats, total poll (printed in the summary, 2014 p. 5, 2019 p. 12)
SHEETS = [
    ('2014-05-23', 'dublin', '2014/european-parliament-election-results-2014.pdf', [2], 'PDF p. 2', 3, 358943),
    ('2014-05-23', 'midlands-north-west', '2014/european-parliament-election-results-2014.pdf', [3], 'PDF p. 3', 4, 663703),
    ('2014-05-23', 'south', '2014/european-parliament-election-results-2014.pdf', [4], 'PDF p. 4', 4, 679296),
    ('2019-05-24', 'dublin', '2019/european-parliament-election-results-2019.pdf', [2, 3, 4], 'PDF pp. 2-4', 4, 379292),
    ('2019-05-24', 'midlands-north-west', '2019/european-parliament-election-results-2019.pdf', [6, 7], 'PDF pp. 6-7', 4, 616555),
    ('2019-05-24', 'south', '2019/european-parliament-election-results-2019.pdf', [8, 9, 10, 11], 'PDF pp. 8-11', 5, 756026),
]
# Printed surnames that differ from the name on file.
PRINTED_AS = {'FLANAGHAN': 'Flanagan'}
CELL = re.compile(r'^(?:[+-]?\s?[\d,]+|-)(?:/(?:[\d,]+|-))?$')


def key(text):
    return re.sub('[^a-z]', '', unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode().lower())


def rows_of(page):
    """The main table's rows, each a list of its cells with line breaks as '/'."""
    table = max(page.find_tables().tables, key=lambda t: t.row_count)
    return [[re.sub(r'\s*\n\s*', '/', c).strip() for c in row if c is not None] for row in table.extract()]


def token(cell):
    """A printed cell as a transcription token: '+T=R', '-T' (excluded), '=R' or '.'."""
    cell = cell.replace(',', '').replace(' ', '')
    if cell in ('', '-'):
        return '.'
    first, _, second = cell.partition('/')
    if second == '-':
        return first
    if second:
        return f'={second}' if first == '-' else f'{first}={second}'
    return f'={first}'


def headings(page):
    """The transfer headings of a page, left to right ('Smith, B's Votes'), from the words between
    'Transfer of' and 'and Result': a heading naming several candidates is split over table rows."""
    words = page.get_text('words')
    tops = [w for w in words if w[4] == 'Transfer']
    foot = [w for w in words if w[4] == 'Result']
    columns = sorted({round(w[0]): w for w in tops + [w for w in words if w[4] == 'Number']}.values())
    lines = {id(c): [] for c in columns}
    for w in words:
        column = min(columns, key=lambda c: abs((c[0] + c[2]) / 2 + 6 - (w[0] + w[2]) / 2))
        end = min((f[1] for f in foot if abs(f[0] - column[0]) < 40), default=0)
        if column[1] + 4 < w[1] < end - 4 and -25 < w[0] - column[0] < 65 and w[4] != 'Gender':
            lines[id(column)].append((round(w[1] / 3), w[0], w[4]))
    return [' '.join(x[2] for x in sorted(lines[id(c)])) for c in columns if c[4] == 'Transfer']


def meta_of(doc, pages):
    """Electorate, invalid papers, valid poll and quota from the sheet's heading box."""
    for n in pages:
        for table in doc[n - 1].find_tables().tables:
            text = ' '.join(c or '' for row in table.extract() for c in row)
            numbers = [int(x.replace(',', '')) for x in re.findall(r'\b\d[\d,]*\b', text)]
            if 'TOTAL ELECTORATE' in text and len(numbers) >= 5:
                return numbers[:5]
        words = doc[n - 1].get_text('words')
        labels = {}
        for x0, y0, x1, y1, word, *_ in words:
            if word in ('ELECTORATE', 'PAPERS', 'POLL', 'SEATS', 'QUOTA') and word not in labels:
                right = [(w[0], w[4]) for w in words if abs(w[1] - y0) < 4 and w[0] > x1 and re.fullmatch(r'\d[\d,]*', w[4])]
                if right:
                    labels[word] = int(min(right)[1].replace(',', ''))
        if len(labels) == 5:
            return [labels[w] for w in ('ELECTORATE', 'PAPERS', 'POLL', 'SEATS', 'QUOTA')]
    raise SystemExit(f'no heading figures on pages {pages}')


def main():
    root = sys.argv[1]
    sys.stdout.reconfigure(encoding='utf-8', newline='\n')
    for date, name, pdf, pages, label, seats, total_poll in SHEETS:
        doc = pymupdf.open(os.path.join(root, pdf))
        with open(os.path.join(HELD, date, f'{name}.json'), encoding='utf-8') as fh:
            held = [c['name'] for c in json.load(fh)['candidates']]
        names, grid, heads = [], [], []
        for n in pages:
            page_rows = []
            for row in rows_of(doc[n - 1]):
                named = bool(row) and not CELL.match(row[0]) and row[0] not in ('', 'TOTAL')
                cells = [c for c in (row[1:] if named else row) if c not in ('M', 'F', '')]
                if row and 'TOTAL' in row or not cells or not all(CELL.match(c) for c in cells):
                    continue
                page_rows.append((row[0] if named else None, cells))
            # The last row of a page without names is its totals row.
            if page_rows and page_rows[-1][0] is None and len(page_rows) == len(names) + 1:
                page_rows.pop()
            if not names:
                names = [r[0] for r in page_rows]
                grid = [[] for _ in names]
            if len(page_rows) != len(names):
                raise SystemExit(f'{date} {name} page {n}: {len(page_rows)} rows for {len(names)} names')
            for k, (_, cells) in enumerate(page_rows):
                grid[k] += cells
            heads += headings(doc[n - 1])
        electorate, spoiled, valid, printed_seats, quota = meta_of(doc, pages)
        if printed_seats != seats:
            raise SystemExit(f'{date} {name}: {printed_seats} seats printed, {seats} expected')
        print(f'@ {date} {name} | {label} | electorate={electorate} total_poll={total_poll} spoiled={spoiled} valid_poll={valid} quota={quota} seats={seats}')
        print('> ' + ' ; '.join(heads))
        for printed, cells in zip(names, grid):
            tokens = [token(c) for c in cells]
            if printed.startswith('Non-transferable'):
                print('NT : ' + ' '.join(t.split('=')[0] or '.' for t in tokens[1:]))
                print('NT= : ' + ' '.join(t.split('=')[1] if '=' in t else '.' for t in tokens[1:]))
                continue
            clean = re.sub(r'\s*\([^)]*\)$', '', printed.replace('*', '').replace('/', ' ')).strip()
            surname, _, first = clean.partition(',')
            hits = [h for h in held if key(h).endswith(key(PRINTED_AS.get(surname, surname)))]
            if len(hits) > 1:
                hits = [h for h in hits if key(h)[:3] == key(first)[:3]]
            elected = '*' if surname.upper() == surname else ''
            print(f"{elected}{printed.replace('*', '').replace('/', ' ').strip()} = {hits[0] if len(hits) == 1 else '??'} : {tokens[0].lstrip('=')} {' '.join(tokens[1:])}")
        print()


if __name__ == '__main__':
    main()
