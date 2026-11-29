"""Read one OCR'd count-sheet page of the Dail result volumes into rows of cell readings.

Nothing is repaired here (dail_sheets_solve.py does that): each row is a printed candidate (or
the non-transferable papers, or the total), and each cell keeps what the OCR read there, with
the page pass's reading as an alternative where the refined pass read the word differently.
"""
from __future__ import annotations

import csv
import os
import re

SIGN_CHARS = '+-—–~�='
NUM_RE = re.compile(r'^\d{1,3}([,.]\d{3})+$|^\d{1,6}$')


def load(path: str):
    """(width, height, words) of one OCR TSV."""
    words = []
    with open(path, encoding='utf-8') as fh:
        first = fh.readline()
        width, height = map(int, first.split()[2:4])
        for r in csv.DictReader(fh, delimiter='\t', quoting=csv.QUOTE_NONE):
            t = (r.get('text') or '').strip()
            if r['level'] != '5' or not t:
                continue
            words.append({'t': t, 'x': int(r['left']), 'y': int(r['top']), 'w': int(r['width']), 'h': int(r['height']),
                          'line': (int(r['block_num']), int(r['par_num']), int(r['line_num'])), 'conf': float(r['conf'])})
    return width, height, words


def text_lines(words):
    """The page pass's own text lines, top to bottom."""
    groups = {}
    for w in words:
        groups.setdefault(w['line'], []).append(w)
    out = [sorted(v, key=lambda w: w['x']) for v in groups.values()]
    out.sort(key=lambda l: sum(w['y'] for w in l) / len(l))
    return out


def lines_by_y(words, tol=14):
    """Sparse OCR gives no text lines: group words whose vertical centres agree."""
    out = []
    for w in sorted(words, key=lambda w: w['y'] + w['h'] / 2):
        c = w['y'] + w['h'] / 2
        if out and abs(c - out[-1][1]) <= tol:
            out[-1][0].append(w)
            n = len(out[-1][0])
            out[-1][1] = (out[-1][1] * (n - 1) + c) / n
        else:
            out.append([[w], c])
    return [sorted(l, key=lambda w: w['x']) for l, _ in out]


def clean_num(t):
    """(sign, digits) for a word that reads as a figure, else None."""
    s = t.strip().strip('|[](){}:;\'"`!*').replace('O', '0').replace('o', '0')
    sign = ''
    while s and s[0] in SIGN_CHARS:
        sign = '+' if s[0] == '+' else '-'
        s = s[1:]
    s = s.strip('|[](){}:;\'"`!_*~')
    if not s or not NUM_RE.match(s):
        return None
    return sign, s.replace(',', '').replace('.', '')


def is_dash(t):
    s = t.strip()
    return bool(s) and all(c in '_-—–~�=.|' for c in s) and any(c in '_-—–~�=' for c in s)


def _overlaps(a, b):
    ix = min(a['x'] + a['w'], b['x'] + b['w']) - max(a['x'], b['x'])
    iy = min(a['y'] + a['h'], b['y'] + b['h']) - max(a['y'], b['y'])
    return ix > 0 and iy > 0 and ix * iy > 0.4 * min(a['w'] * a['h'], b['w'] * b['h'])


def page_words(cache: str, vol: str, pno: int, layout: str):
    """The words of a page: the refined pass (landscape volumes) or the page pass, each word
    carrying the page pass's reading as `alt` where they differ, plus the words only the sparse
    pass found (marked `sparse`)."""
    name = f'p{pno:03d}.tsv'
    page = os.path.join(cache, 'page', vol, name)
    refined = os.path.join(cache, 'refined', vol, name)
    sparse = os.path.join(cache, 'sparse', vol, name)
    main = refined if layout == 'A' and os.path.exists(refined) else page
    width, height, words = load(main)
    if main == refined:
        _, _, base = load(page)
        first = {(w['x'], w['y'], w['w'], w['h']): w['t'] for w in base}
        for w in words:
            o = first.get((w['x'], w['y'], w['w'], w['h']))
            if o and o != w['t']:
                w['alt'] = o
    extra = []
    if os.path.exists(sparse):
        _, _, extra = load(sparse)
        extra = [{**e, 'sparse': True} for e in extra if not any(_overlaps(e, w) for w in words)]
        if layout == 'A':
            extra = [e for e in extra if e['h'] < 80]
    return width, height, words, extra


def parse_page(cache: str, vol: str, pno: int, layout: str) -> dict:
    W, H, words, extra = page_words(cache, vol, pno, layout)
    if layout == 'A':
        # whole rows the page pass dropped come from the sparse pass, as lines of their own
        lines = text_lines(words) + lines_by_y(extra)
        lines.sort(key=lambda l: sum(w['y'] for w in l) / len(l))
    else:
        lines = lines_by_y(words + extra)
    words = words + extra
    text = lambda l: ' '.join(w['t'] for w in l)  # noqa: E731
    out = {'page': pno, 'W': W, 'H': H}
    hdr = {}
    for i, l in enumerate(lines[:14]):
        t = text(l)
        u = t.upper()
        if 'CONSTITUENCY' in u and 'cons' not in hdr:
            after = u.split('CONSTITUENCY', 1)[1].replace('OF', '', 1).strip(' :;|.')
            nxt = text(lines[i + 1]) if i + 1 < len(lines) else ''
            hdr['cons'] = after if len(after) > 3 and not re.search(r'GENERAL|ELECTION', after) else nxt
            hdr['headline'] = t
        for key, pat in (('electorate', 'ELECTORATE'), ('validPoll', 'VALID POLL'), ('seats', 'SEATS'), ('quota', 'QUOTA'), ('pollingDay', 'POLLING DAY')):
            if pat in u and key not in hdr:
                if key == 'pollingDay':
                    hdr[key] = t
                else:
                    nums = [n for n in (clean_num(w['t']) for w in l if w['x'] > W * 0.3) if n]
                    if nums:
                        hdr[key] = nums[-1][1]
    out['header'] = hdr
    out['headline'] = text(lines[0]) if lines else ''
    left = W * 0.16
    rows = []
    nt = total = None
    elected_names = []
    in_elected = False
    for li, l in enumerate(lines):
        l = [w for w in l if re.search(r'[A-Za-z0-9]', w['t'])] or l
        t = text(l)
        u = t.upper().replace(' ', '')
        first = l[0]
        if 'ELECTED' in u and ('CANDIDATE' in u or 'CANPIDATE' in u or 'NAMES' in u or 'ELECREP' in u):
            in_elected = True
            elected_names.append(' '.join(w['t'] for w in l if w['x'] > W * 0.3))
            continue
        if in_elected and first['x'] > W * 0.3:
            elected_names.append(t)
            continue
        if first['x'] > left:
            continue
        if 'NON-TRAN' in u or 'NON.TRAN' in u or 'NONTRAN' in u or u.startswith('NON-'):
            nt = {'y': first['y'], 'name': 'NON-TRANSFERABLE', 'li': li}
            rows.append(nt)
            continue
        if nt is not None and not re.match(r'^TOTAL', u):
            continue
        if re.match(r'^TOTAL', u) and rows:
            total = {'y': first['y'], 'name': 'TOTAL', 'li': li}
            rows.append(total)
            continue
        pre = t.split(',', 1)[0] if ',' in t else ''
        if pre and len(pre.split()) <= 4 and not re.search(r'\d', pre) and re.search(r"[A-Z][A-Z'’]{1,}", pre) \
                and len(re.sub(r'[^A-Za-z]', '', pre)) >= 2 \
                and not re.match(r'^(NAMES|TOTAL|NUMBER|QUOTA|VALID|GENERAL|BYE|CONSTITUENCY|POLLING|\W*BYE)', u) \
                and 'ELECTION' not in pre.upper():
            rows.append({'y': first['y'], 'name': t, 'outgoing': bool(re.match(r"^[*\"�'`]", first['t'])), 'li': li})
        elif layout == 'A' and rows and first['x'] < W * 0.1 \
                and sum(1 for w in l if w['x'] > W * 0.25 and clean_num(w['t'])) >= 3 \
                and re.search(r'[A-Z]{4,}', ' '.join(w['t'] for w in l if w['x'] < W * 0.25)) \
                and not re.match(r'^\W*(Non|N\.P|F\.[FG]|Lab|S\.F|Ind|Party)', t, re.I):
            # a candidate's row whose name the OCR garbled (no surname and comma): its figures place it
            rows.append({'y': first['y'], 'name': t, 'outgoing': False, 'li': li, 'garbled': True})
    if total is None:
        # the 1973-89 volumes print TOTAL mid-page, not at the left margin
        for li, l in enumerate(lines):
            if any(w['t'].upper().startswith('TOTAL') and w['x'] < W * 0.4 for w in l) and rows and l[0]['y'] > rows[-1]['y']:
                total = {'y': min(w['y'] for w in l), 'name': 'TOTAL', 'li': li}
                rows.append(total)
                break
    out['electedNames'] = elected_names
    if not rows:
        out['error'] = 'no rows'
        return out
    # the figures start where "First Count" begins
    numx0 = W * (0.17 if layout == 'A' else 0.2)
    firsts = [w for w in words if w['t'].lower().startswith('first') and w['y'] < rows[0]['y'] and w['x'] > W * 0.12]
    if firsts:
        numx0 = max(W * 0.12, min(w['x'] for w in firsts) - W * 0.025)

    def prep(ws):
        toks = []
        for w in ws:
            if w['x'] < numx0:
                continue
            n = clean_num(w['t'])
            if n is None and w.get('alt') and clean_num(w['alt']):
                w = {**w, 't': w['alt'], 'alt': None}
                n = clean_num(w['t'])
            toks.append({**w, 'num': n, 'dash': n is None and is_dash(w['t']), 'r': w['x'] + w['w'], 'cy': w['y'] + w['h'] / 2})
        toks.sort(key=lambda w: (round(w['cy'] / 20), w['x']) if layout == 'B' else w['x'])
        merged = []
        for w in toks:
            # a lone sign joins the figure right after it
            if merged and merged[-1]['t'] in ('+', '-', '—', '–', '~', '~~', '�', '=') and w['num'] and not w['num'][0] \
                    and 0 <= w['x'] - merged[-1]['r'] < 90 and abs(w['cy'] - merged[-1]['cy']) < 25:
                merged[-1] = {**w, 'num': ('+' if merged[-1]['t'] == '+' else '-', w['num'][1]), 'x': merged[-1]['x']}
                continue
            merged.append(w)
        return [w for w in merged if w['num'] or w['dash']]

    if layout == 'A':
        # a row's figures are on its own text line, or on the lines after it (a name that wraps)
        starts = [r['li'] for r in rows]
        for i, r in enumerate(rows):
            end = starts[i + 1] if i + 1 < len(rows) else r['li'] + 2
            r['tokens'] = prep([w for li in range(r['li'], min(end, len(lines))) for w in lines[li]])
    else:
        ys = [r['y'] for r in rows]
        gaps = [b - a for a, b in zip(ys, ys[1:])]
        pitch = sorted(gaps)[len(gaps) // 2] if gaps else 120
        merged = prep([w for w in words if w['y'] > ys[0] - pitch])
        # a row's transfers stand just above its results: its band starts above its name line,
        # never above the previous row's results
        y0s = [max(r['y'] - int(pitch * 0.62), (rows[i - 1]['y'] + max(20, (r['y'] - rows[i - 1]['y']) // 2)) if i else 0)
               for i, r in enumerate(rows)]
        for i, r in enumerate(rows):
            y1 = y0s[i + 1] if i + 1 < len(rows) else r['y'] + int(pitch * 1.2)
            r['tokens'] = [w for w in merged if y0s[i] <= w['cy'] < y1]
    # columns: clusters of the figures' right edges
    edges = sorted(w['r'] for r in rows for w in r['tokens'] if w['num'])
    clusters = []
    for e in edges:
        if clusters and e - clusters[-1][-1] < 38:
            clusters[-1].append(e)
        else:
            clusters.append([e])
    cols = [sum(c) / len(c) for c in clusters if len(c) >= 2]
    # stray digits read in the dotted leaders make thin columns at the left; the first count's
    # column has a figure on most rows
    nrows = sum(1 for r in rows if r['name'] not in ('TOTAL', 'NON-TRANSFERABLE'))
    sizes = [sum(1 for e in edges if abs(e - c) < 38) for c in cols]
    while len(cols) > 1 and sizes[0] < 0.5 * nrows:
        cols, sizes = cols[1:], sizes[1:]
    out['columns'] = [round(c) for c in cols]
    for r in rows:
        cells = {}
        for w in r['tokens']:
            if not w['num']:
                continue
            j = min(range(len(cols)), key=lambda j: abs(cols[j] - w['r'])) if cols else None
            if j is None or abs(cols[j] - w['r']) > 45:
                continue
            alt = clean_num(w['alt']) if w.get('alt') else None
            cells.setdefault(j, []).append({
                'sign': w['num'][0] or (alt[0] if alt else ''), 'digits': w['num'][1], 'cy': round(w['cy']),
                'sparse': bool(w.get('sparse')), **({'alt': alt[1]} if alt and alt[1] != w['num'][1] else {})})
        r['cells'] = {j: sorted(v, key=lambda c: (c['sparse'] and layout == 'A', c['cy'])) for j, v in cells.items()}
        del r['tokens']
    # the outgoing Ceann Comhairle is listed with no figures
    out['rows'] = [r for r in rows if r['cells'] or r['name'] in ('NON-TRANSFERABLE', 'TOTAL')]
    return out
