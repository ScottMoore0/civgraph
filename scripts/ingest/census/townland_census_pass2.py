#!/usr/bin/env python3
"""Second, more careful reading of one county volume of the townland census (stream
w23-townland-census, "Stage 4", pass 2).

  1. grid: every page cut into its printed rows and cells (townland_census_grid.py);
  2. digits: the volume's own digit reader (townland_census_digits.py), trained on the cells
     the first pass read surely, then again on the cells this pass confirms;
  3. structure: each row is a heading (barony, parish, union, district, DED, italic barony/
     parish line), a townland, a town, a printed sum or a total, from its label, the short
     rule printed over sums and the row's place;
  4. values: every row's figures chosen jointly so that its own arithmetic holds
     (males + females = persons; inhabited + uninhabited + building = houses), each value
     scored by the digit reader;
  5. totals: every run of rows checked against the total the volume prints for it; where it
     is off, the cheapest set of re-readings (at most three cells per column group, each a
     value the digit reader finds plausible) that meets it exactly is taken, and only when it
     is clearly cheaper than any other; every change goes to the corrections file;
  6. hand corrections (corrections/<County>-<year>-<part>.csv) override any cell.

The output has the first pass's record format (townland_census_series.py reads it).
"""
from __future__ import annotations

import csv
import glob
import json
import os
import re
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import townland_census_lib as L  # noqa: E402
import townland_census_parse as P  # noqa: E402

MAX_CELL_LOSS = 16.0      # nats: a re-reading less likely than this against the best is not taken
MAX_FIX_LOSS = 30.0
MARGIN = 2.5              # the chosen fix must beat the next by this much
CROSS_BONUS = 1.0         # nats: a value another volume prints for the same townland and year


# ---------------------------------------------------------------------------------------------
# Training labels from the first pass

def v1_rows(v1cache):
    """{page: [(block, y0, y1, cells)]} of the first pass's cached rows."""
    out = {}
    for js in glob.glob(os.path.join(v1cache, 'p[0-9][0-9][0-9][0-9].json')):
        with open(js, encoding='utf-8') as f:
            meta = json.load(f)
        lst = []
        for bi, blk in enumerate(meta.get('blocks', [])):
            for row in blk['rows']:
                lst.append((bi, row['y0'], row['y1'], row['cells']))
        out[meta['page']] = lst
    return out


def v1_records(v1vol):
    """{(page, y0): record} of the first pass's volume (parsed rows)."""
    if not v1vol or not os.path.exists(v1vol):
        return {}
    with open(v1vol, encoding='utf-8') as f:
        d = json.load(f)
    return {(r['page'], r['y']): r for r in d.get('records', [])}


def bootstrap_labels(grid, v1cache, v1vol, layout):
    """{cell index: digit string} for cells the first pass read surely: both Tesseract passes
    alike (and not contradicted by the first pass's chosen value), or the chosen value of a row
    whose arithmetic held in a run that met its printed total."""
    import townland_census_digits as D
    cols = layout['cols']
    rows1 = v1_rows(v1cache)
    recs = v1_records(v1vol)
    labels = {}
    for meta, _, _ in grid:
        page = meta['page']
        unit = meta['unit']
        for bi, blk in enumerate(meta['blocks']):
            for r in blk['rows']:
                if not r['cells']:
                    continue
                y = r['base'] - 0.45 * unit
                hit = [x for x in rows1.get(page, []) if x[0] == blk.get('bi', bi) and x[1] - 3 <= y <= x[2] + 3]
                if not hit:
                    continue
                _, y0, y1, cells1 = hit[0]
                rec = recs.get((page, y0))
                good = rec is not None and rec.get('row_ok') and rec.get('seg') == 'ok' and not any(
                    'fixed' in f for f in rec.get('flags', []))
                for c, cell in r['cells'].items():
                    c1 = cells1.get(c) or {}
                    h, f = D.label_text(c1.get('h')), D.label_text(c1.get('f'))
                    name = cols[int(c)] if int(c) < len(cols) else None
                    if name in (None, 'area', 'val'):
                        continue
                    val = (rec or {}).get('values', {}).get(name) if name else None
                    lab = None
                    if h is not None and h == f:
                        if val is None or D.value_str(val) == h or not good:
                            lab = h
                    elif good and val is not None and name in (rec.get('values') or {}):
                        lab = D.value_str(val)
                    if lab is not None and len(lab) <= 6:
                        labels[cell['i'] + meta['_off']] = lab
    return labels


# ---------------------------------------------------------------------------------------------
# Rows and their kinds

RE_HEADER = re.compile(r'PARISHES|TOWNLANDS|Townlands,|\bAREA\b|Males|Females|Inhabited|POPULATION|'
                       r'NUMBER OF|Valuation|VALUATION|Poor Law Unions|Baronies,|Electoral|Out-?offices|'
                       r'Persons|Towys|Registrars|\bA\.\s*R\.\s*P\b|Statute|^\W*(?:and\s+)?Town[s5]\W*$|'
                       r'Divisions,|Parishes,', re.I)
RE_YEARISH = re.compile(r'^(?:18[4-9]1|19[01]1)$')


def grid_newer(cache, path):
    """True when a page of the volume was gridded again after `path` (its logits) was saved."""
    t = os.path.getmtime(path)
    return any(os.path.getmtime(f) > t for f in glob.glob(os.path.join(cache, 'g[0-9][0-9][0-9][0-9].npz')))


def load_grid_volume(cache):
    """[(meta, imgs, keys)] with a running cell offset in meta['_off'], and all cell images."""
    import numpy as np
    import townland_census_grid as G
    pages = G.load_grid(cache)
    off = 0
    imgs = []
    for meta, img, key in pages:
        meta['_off'] = off
        off += len(img)
        imgs.append(img)
    allimg = np.concatenate(imgs) if imgs else np.zeros((0, 32, 128), np.uint8)
    return pages, allimg


def label_drift(fig, words, unit, slope, xm):
    """The name column's vertical drift against the figures (a page warped at the binding sets
    the names up to half a row lower than their figures at the top and level at the foot): the
    offset of each name word from the nearest row of figures, unwrapped by whole rows along the
    page from the steadiest stretch, smoothed (running median). Returns y -> offset; 0 where the
    names sit on their figures, as on most pages."""
    import statistics
    bases = sorted(r['base'] for r in fig)
    pts = []
    for w in words:
        if not re.search(r'[A-Za-z]{3}', w[4]):
            continue
        yc = (w[2] + w[3]) / 2 - slope * ((w[0] + w[1]) / 2 - xm)
        b = min(bases, key=lambda b: abs(b - 0.45 * unit - yc))
        pts.append((yc, yc - (b - 0.45 * unit)))
    if len(pts) < 12 or len(bases) < 6:
        return lambda y: 0.0
    pitch = statistics.median(b - a for a, b in zip(bases, bases[1:]) if b - a < 3 * unit)
    pts.sort()
    k = 7
    # the steadiest window: the smallest spread of offsets
    spreads = [(statistics.pstdev([d for _, d in pts[i:i + k]]), i) for i in range(0, len(pts) - k + 1)]
    _, i0 = min(spreads)
    est = statistics.median(d for _, d in pts[i0:i0 + k])
    un = {}
    for order in (range(i0, len(pts)), range(i0 - 1, -1, -1)):
        e = est
        recent = []
        for i in order:
            y, d = pts[i]
            d2 = min((d + m * pitch for m in (-1, 0, 1)), key=lambda v: abs(v - e))
            un[i] = d2
            recent = (recent + [d2])[-k:]
            e = statistics.median(recent)
    sm = []
    for i in range(len(pts)):
        win = [un[j] for j in range(max(0, i - k // 2), min(len(pts), i + k // 2 + 1))]
        d = statistics.median(win)
        if abs(d) > 0.8 * pitch:
            # a drift of most of a row is the unwrapping slipping a whole row
            # (two-line names and headings between the figures; Tyrone 1891 pp.16, 19): the
            # names belong to the nearest row of figures
            d -= pitch * round(d / pitch)
        sm.append((pts[i][0], d))
    if max(abs(d) for _, d in sm) < 0.3 * unit:
        return lambda y: 0.0

    def at(y):
        if y <= sm[0][0]:
            return sm[0][1]
        if y >= sm[-1][0]:
            return sm[-1][1]
        for (ya, da), (yb, db) in zip(sm, sm[1:]):
            if ya <= y <= yb:
                return da + (db - da) * (y - ya) / max(1e-6, yb - ya)
        return 0.0
    return at


def relabel(blk, unit, drift_ok=True):
    """The block's rows with their labels assigned word by word: a word belongs to the row of
    figures whose baseline its middle stands just above (dot leaders, ditto marks and
    footnote letters move a whole OCR line's box off its row); words beside no figures make
    text rows of their own (headings, the first line of a two-line name)."""
    import statistics
    slope, xm = blk.get('slope', 0.0), blk.get('xm', 0.0)
    fig = [r for r in blk['rows'] if r.get('cells')]
    words = [w for r in blk['rows'] for w in r.get('words', [])]
    if not words or not fig:
        return blk['rows']
    for r in fig:
        r['_w'] = []
    loose = []
    # (the 1901 and 1911 tables, with heading lines between most runs, are left as read)
    drift = label_drift(fig, words, unit, slope, xm) if drift_ok else (lambda y: 0.0)
    for w in words:
        x0, x1, top, bot, text = w[:5]
        yc = (top + bot) / 2 - slope * ((x0 + x1) / 2 - xm)
        yc -= drift(yc)
        best = min(fig, key=lambda r: abs(r['base'] - 0.45 * unit - yc))
        if abs(best['base'] - 0.45 * unit - yc) <= 0.6 * unit:
            best['_w'].append(w)
        else:
            loose.append((yc, w))
    out = []
    for r in fig:
        r2 = dict(r)
        ws = sorted(r2.pop('_w'), key=lambda w: w[0])
        r2['label'] = ' '.join(w[4] for w in ws)
        r2['label_x'] = ws[0][0] if ws else -1
        out.append(r2)
        del r['_w']
    loose.sort(key=lambda t: t[0])
    groups = []
    for yc, w in loose:
        if groups and yc - groups[-1][-1][0] <= 0.4 * unit:
            groups[-1].append((yc, w))
        else:
            groups.append([(yc, w)])
    for g in groups:
        ws = sorted((w for _, w in g), key=lambda w: w[0])
        base = int(statistics.median(yc for yc, _ in g) + 0.45 * unit)
        out.append({'base': base, 'y0': int(base - 1.2 * unit), 'y1': int(base + 0.3 * unit), 'n': 0, 'ruled': 0,
                    'cells': {}, 'label': ' '.join(w[4] for w in ws), 'label_x': ws[0][0], 'words': ws})
    # rows with neither words nor figures (rules) are kept as they were
    out += [r for r in blk['rows'] if not r.get('cells') and not r.get('words')]
    return sorted(out, key=lambda r: r['base'])


def label_clean(t):
    return L.clean_label(re.sub(r'[|_~�©®@]', ' ', t or ''))


def flatten(pages, layout, greedy):
    """Every printed row in reading order: {page, block, base, label, ruled, n, cells{field:
    cell index}, greedy{field: reading}}, header rows of each block left out."""
    cols = layout['cols']
    rows = []
    stopped = False
    for meta, _, _ in pages:
        unit = meta['unit']
        for bi, blk in enumerate(meta['blocks']):
            # the 1851 volumes end with summaries by baronies and a table of unions and
            # electoral divisions: not townlands
            head = blk.get('heading', '')
            if 'h1841' not in cols and re.search(r'ELECTORAL\s+DIVISIONS', head, re.I) and not re.search(r'TOWN\s*LA', head, re.I):
                continue          # the table of unions and divisions before Table VII
            if 'h1841' in cols and re.search(
                    r'SUMMARY|UNION OF|POOR LAW UNIONS|ELECTORAL DIVISIONS|BARONIES\.', blk.get('heading', ''), re.I):
                stopped = True
            if (re.search(r'(?:TABLE|T[a-zA-Z]{3,4})\s*VIII\b(?!\W{0,3}(?:AREA|Area|AnEA))', head)
                    or re.search(r'(?i)showing,?\s+by\s+c[a-z]{4,7}\b|of\s+accommodation', head)):
                stopped = True    # Table VIII (houses by class) follows the townlands in 1891-1911
                #                   (its heading misread: 'Taste VIII', 'by Ciasszs', 'CxLass of';
                #                   not Table VII's own heading misread 'Taste ViII.—Area')
            if stopped:
                continue
            ncols = len(blk['xs']) - 1
            if ncols not in (len(cols), len(cols) - 1):
                continue
            brows = []
            for r in relabel(blk, unit, layout.get('grouping') == 'parish'):
                cells = {}
                gr = {}
                for c, cell in r['cells'].items():
                    ci = int(c)
                    if ci >= len(cols):
                        continue
                    name = cols[ci]
                    cells[name] = cell['i'] + meta['_off']
                    gr[name] = greedy[cells[name]]
                lab = label_clean(r['label'])
                nfig = sum(1 for n, v in gr.items() if v and n not in ('area', 'val'))
                brows.append({'page': meta['page'], 'block': bi, 'base': r['base'], 'y0': r['y0'], 'y1': r['y1'],
                              'label': lab, 'label_raw': r['label'], 'label_x': r.get('label_x', -1),
                              'ruled': r['ruled'], 'n': r['n'], 'cells': cells, 'greedy': gr, 'nfig': nfig,
                              'unit': unit, 'xs0': blk['xs'][0]})
            # a full-width rule just above a row of figures marks a printed sum (the lighter rules
            # the grid's own test misses)
            fr = blk.get('full_rules') or []
            # the short rules over a sum read as a row of their own (a few marks, no figures, no
            # name) just above it: the sum takes them
            for a, b in zip(brows, brows[1:]):
                if (a['ruled'] >= 3 and a['nfig'] == 0 and not re.search(r'[A-Za-z]{2}', a['label'])
                        and b['nfig'] >= 2 and b['base'] - a['base'] < 1.5 * unit):
                    b['ruled'] = max(b['ruled'], a['ruled'])
            prev = None
            for r in brows:
                if r['n'] >= 3 or r['nfig'] >= 2:
                    lo = (prev if prev is not None else blk['top']) + 0.2 * unit
                    if any(lo < y < r['base'] - 0.75 * unit for y in fr) and prev is not None:
                        r['ruled'] = max(r['ruled'], 10)
                    prev = r['base']
                elif layout.get('grouping') == 'parish' and re.search(r'[A-Za-z]{4}', r['label']):
                    prev = r['base']      # a heading between: the rule under a total above it is not this row's
            # column headings the frame did not cut off: the rule at their foot, when one of the
            # block's full-width rules near its top has heading words and no townland names
            # above it; else the last heading words among the first rows
            skip = 0
            top = blk['top']
            for y in sorted(blk.get('full_rules') or [], reverse=True):
                if not (top + 1.5 * unit < y < top + 22 * unit):
                    continue
                above = [r for r in brows if r['base'] < y]
                heads = sum(1 for r in above if RE_HEADER.search(r['label_raw'] or ''))
                names = sum(1 for r in above if re.search(r'[A-Za-z]{4}', r['label'])
                            and not RE_HEADER.search(r['label_raw'] or '') and r['nfig'] > 0)
                if heads >= 1 and names <= 1:
                    skip = len(above)
                    break
            if skip:
                rows.extend(r for r in brows[skip:] if not yearish_row(r))
                continue
            for i, r in enumerate(brows[:16]):
                yearish = sum(1 for v in r['greedy'].values() if RE_YEARISH.match(v or ''))
                if RE_HEADER.search(r['label_raw'] or '') or yearish >= 2:
                    skip = i + 1
            if skip:
                while skip < len(brows) and not re.search(r'[A-Za-z]{3}', brows[skip]['label']):
                    skip += 1
            rows.extend(r for r in brows[skip:] if not yearish_row(r))
    return rows


def yearish_row(r):
    """A column-heading line inside a block ('1891.  1901.'): two or more census years read."""
    return sum(1 for v in r['greedy'].values() if RE_YEARISH.match(v or '')) >= 2


def join_labels(rows):
    """A label printed over two lines (the figures stand beside the second): a text row followed
    closely by a figures row whose own label is empty, a ditto or starts in lower case."""
    # a heading printed over two lines: 'TEMPLEPATRICK P., part' / 'of—con.'; '(Toome, Lower, B.;' /
    # 'Ahoghill P.)'
    merged = []
    for r in rows:
        p = merged[-1] if merged else None
        # (a row with no label of its own, stray marks, takes no 'Continued' line: Fermanagh 1911 p.29)
        if (p is not None and ((p['label'] or '').strip() or not re.search(r'[Cc]ontin|CONTIN', r['label']))
                and p['nfig'] <= 1 and p['n'] <= 2 and r['nfig'] <= 1 and r['n'] <= 2
                and p['page'] == r['page'] and p['block'] == r['block']
                and r['base'] - p['base'] < (2.1 if re.match(r'\W*(?:[—–-]\s*)?[Cc]ontin|\W*CONTIN', r['label']) else 1.7) * r['unit']
                and (re.search(r'(?:\bpart|\bpt\.?|,|-|\bof)\s*$', p['label']) or p['label'].count('(') > p['label'].count(')')
                     or re.match(r'\W*(?:of\b|[—–-]\s*con|con\b|[Cc]ontin|CONTIN|[a-z]|BARON|Barony)', r['label']))):
            p['label'] = (p['label'] + ' ' + r['label']).strip()
            p['label_raw'] = (p['label_raw'] + ' ' + r['label_raw']).strip()
            continue
        merged.append(r)
    rows = merged
    out = []
    i = 0
    while i < len(rows):
        r = rows[i]
        nx = rows[i + 1] if i + 1 < len(rows) else None
        nl = nx['label'] if nx is not None else ''
        bare = bool(nx is not None and (not re.search(r'[A-Za-z]{3}', nl)
                    or re.fullmatch(r'\W*(?:Town\s*land|T.?land|T\W*l\w*d|,,|„|")?\W*(?:\(\w{1,2}\))?\W*', nl)))
        cont = bool(nx is not None and (re.match(r'\W*[a-z(]', nl)) and not re.match(r'\W*\(\s*[A-Z][a-z]+.*\bB\s*\.', nl))
        ends = r['label'].rstrip().endswith(('-', 'of', 'or'))
        # 'Ballywindelland,' / 'Lower,': a name whose qualifier stands on the next line, beside
        # the figures (Antrim 1891 p.31; 'Ballyclogh, North,' / 'Centre,' Antrim 1851 p.17)
        qual = bool(nx is not None and re.search(r',[\s.,]*$', r.get('label_raw') or r['label']) and re.match(
            r'\W*(?:Lower|Upper|North|South|East|West|Middle|Mid|Centre|Central|Nth|Sth|Big|Little|More|Beg|Great)\b', nl))
        letters = [ch for ch in r['label'] if ch.isalpha()]
        lower = sum(ch.islower() for ch in letters) / max(1, len(letters))
        if (nx is not None and r['nfig'] == 0 and r['n'] <= 2 and nx['nfig'] > 0 and nx['page'] == r['page']
                and nx['block'] == r['block'] and nx['base'] - r['base'] < 1.2 * r['unit'] and bare
                and len(letters) >= 4 and lower > 0.5 and not re.search(r'\bPARISH\b|\bP\s*\.|Parish\b|\bB\s*\.|Barony|BARONY|Total', r['label'])):
            # a townland's name a little above its figures ('Ballyrobert, Grange of'), the row of
            # figures beneath it nameless: one row
            nx['label'] = (r['label'] + ' ' + nx['label']).strip()
            nx['label_raw'] = r['label_raw'] + ' ' + nx['label_raw']
            nx['joined'] = True
            i += 1
            continue
        if (nx is not None and r['nfig'] == 0 and r['n'] <= 2 and nx['nfig'] > 0 and nx['page'] == r['page']
                and nx['block'] == r['block'] and nx['base'] - r['base'] < 1.75 * r['unit']
                and re.search(r'[A-Za-z]{3}', r['label'])
                and not P.RE_BARONY.search(r['label']) and not re.search(r'D\.\s*E\.\s*D|Union\b|\bB\s*\.\s*;|\bD\s*\.\s*$|:\s*$', r['label']) and not RE_PARISH_MARK.search(r['label'])
                and not re.match(r'^\W*\d{1,3}\s*[.,]\s*[A-Z]', r['label'])
                and (bare or cont or ends or qual or re.match(r'\W*Towns?\b(?!\s*land)', nl))):   # 'Newtown Crommelin' / 'Town'
            nx['label'] = (r['label'].rstrip('-') + ('' if r['label'].rstrip().endswith('-') else ' ') + nx['label']).strip()
            nx['label_raw'] = r['label_raw'] + ' ' + nx['label_raw']
            nx['joined'] = True
            i += 1
            continue
        out.append(r)
        i += 1
    return out


RE_TOTAL = re.compile(r'(?:^|\W)(?:T\s*o\s*t\s*a\s*[l1I]|T\s*O\s*T\s*A\s*[L1I]|Tota|TOTA)|otal\s*of|otal\b|OTAL\b|\bof\s+Parish\b|\bof\s+Barony\b'
                      r"|\b[TR]\s*[oO0]\s*[rtTnR]\s*[aA]\s*[lLIt1nN]\b")   # 'TOTAL' in small capitals: ToraL, Torat, Toran
RE_PARISH_MARK = re.compile(r'P\s*[.,:;]\s*(?:pt|part|of|$|[—–-]|\()|\bP\s*[.,:;]|\sP\s*$|PARISH|PAR\.|\bPAR\b|GRANGE|\bGrange\s+of\b|\bPa[rkx]\s*[.,]|\bpt\.?\s*of\b')
RE_TOWN = re.compile(r'\sT\s*$|\bT\s*\.\s*[,(;:.]|\bT\s*\.\s*$|\bT\.,|\bTown\b|\bTOWN\b|\bTowns?\b(?!land)')
RE_DED_H = re.compile(r'D\s*\.?\s*E\s*\.?\s*D\b|\bE\s*\.\s*D\s*\.|\bD\.E\.|\bD\s*E\s*D\b')
RE_DIST_H = re.compile(r"^\W*[A-Z][A-Za-z'’ .-]{2,}\s+D\s*\.\s*(?:[—–-]\s*Con.*)?$")
RE_UNION_H = re.compile(r'\bUni[o0]n?\b|\bUNI[O0]N?\b')
# '—continued' as printed and as misread ('eantinuct', 'coutinued', '—con.')
RE_CONT = re.compile(r'con\b|con\.|contin|[—–-]\s*c|ntinu|tinue[dc]|ontinu', re.I)
RE_BP = re.compile(r'\bB\s*\.\s*;|\bP\s*\.\s*\)|\(\s*[A-Z][a-z]+.*\bB\s*\.')


def kind_of(r, grouping):
    lab = r['label']
    raw = r['label_raw'] or ''
    figs = r['nfig'] >= 2 or r['n'] >= 3     # figures (or an area only: a townland with no people)
    letters = re.sub(r'[^A-Za-z]', '', lab)
    if figs and r['nfig'] == 0 and re.search(r'[Cc]ontin|CONTIN|[Cc]on\.', lab):
        figs = False      # a '—Continued' line beside stray marks
    if figs and r['nfig'] == 0 and letters:
        # glyphs but no counts read: a heading beside stray marks ('A. R. P.', '£ s. d.'), or a
        # townland with an area and no people
        if grouping == 'ded' and (RE_UNION_H.search(lab) or RE_DED_H.search(lab) or RE_BP.search(raw)
                                  or RE_DIST_H.match(lab) or re.search(r'\bD\s*\.\s*$', lab)):
            figs = False
        if grouping == 'parish' and (P.RE_BARONY.search(lab) or RE_PARISH_MARK.search(lab)):
            figs = False
    if not figs:
        if not letters:
            return 'blank'
        if grouping == 'ded':
            if RE_UNION_H.search(lab):
                return 'union'
            if RE_DED_H.search(lab):
                return 'ded'
            if RE_BP.search(raw) or re.search(r'\bB\s*\.\s*;', raw):
                return 'bp'
            if RE_DIST_H.match(lab) or re.search(r'\bD\s*\.\s*$|\bD\.\s*[—–-]\s*Con', lab):
                return 'district'
            if any(P.barony_parish(raw)):
                return 'bp'
            return 'text'
        if P.RE_BARONY.search(lab):
            return 'barony'
        if re.search(r'\bTotal\b', lab):
            return 'text'
        return 'parish'
    if RE_TOTAL.search(lab):
        return 'total'
    if not re.search(r'[A-Za-z]{2}', lab):
        if r['nfig'] == 0:
            return 'blank'      # a rule or stray marks, no counts
        return 'sum'
    if RE_TOWN.search(lab) and not re.search(r'Town\s*land|T.land', lab):
        return 'town'
    return 'townland'


# ---------------------------------------------------------------------------------------------
# A row's values

def groups_of(layout):
    """Column groups solved and checked together: each constraint (parts + total), then every
    other count column on its own. Area and valuation are not read."""
    cons = [(tuple(p), t) for p, t in layout['constraints']]
    used = {c for p, t in cons for c in list(p) + [t]}
    gs = [list(p) + [t] for p, t in cons]
    for c in layout['cols'][1:]:
        if c in ('area', 'val') or c in used:
            continue
        gs.append([c])
    return gs, cons


def solve_group(cands, cols, cons_total, need_score, keep=8):
    """Solutions of one column group: [(logp, {col: value})] best first. cands: {col:
    [(value, logp)]}. A constrained group (parts..., total) holds sum(parts) == total; each
    member takes one of its candidates, or (one member) the value the others force, scored
    later (need_score collects (col, value) pairs not yet scored; scored as -inf meanwhile)."""
    import itertools
    if cons_total is None:
        c = cols[0]
        return [(lp, {c: v}) for v, lp in (cands.get(c) or [(0, 0.0)])[:keep]]
    parts, total = cols[:-1], cols[-1]
    found = []
    lists = {c: (cands.get(c) or [(0, -6.0)])[:5] for c in cols}
    for target in cols:
        others = [c for c in cols if c != target]
        for combo in itertools.product(*(lists[c] for c in others)):
            vals = {c: v for c, (v, _) in zip(others, combo)}
            sc = sum(lp for _, lp in combo)
            if target == total:
                dv = sum(vals[p] for p in parts)
            else:
                dv = vals[total] - sum(vals[p] for p in parts if p != target)
            if dv < 0 or dv > 999999:
                continue
            own = dict(cands.get(target) or [])
            if dv in own:
                tsc = own[dv]
            else:
                need_score.add((target, dv))
                tsc = None
            vals[target] = dv
            found.append((sc, tsc, target, dict(vals)))
    return found


def finish_group(found, cols, scored, keep=8):
    out = {}
    for sc, tsc, target, vals in found:
        t = tsc if tsc is not None else scored.get((target, vals[target]), -1e4)
        s = sc + t
        key = tuple(vals[c] for c in cols)
        if key not in out or out[key][0] < s:
            out[key] = (s, vals)
    return sorted(out.values(), key=lambda x: -x[0])[:keep]


# ---------------------------------------------------------------------------------------------
# Checks against printed totals

def fix_group(members, total_row, gcols, max_changes=3):
    """Make the members' sums equal the total row's figures for one column group, changing as
    few rows (or the total) as possible to other solutions of theirs. Returns (changes, loss,
    residual) where changes [(row, solution index)]; residual {} when met."""
    def vec(vals):
        return tuple(vals.get(c) or 0 for c in gcols)
    cur = [vec(m['sol'][g_key(gcols)][0][1]) for m in members]
    tot = vec(total_row['sol'][g_key(gcols)][0][1])
    r0 = tuple(t - sum(v[k] for v in cur) for k, t in enumerate(tot))
    if not any(r0):
        return [], 0.0, {}
    moves = defaultdict(list)     # delta -> [(loss, row ref, sol index)]
    for i, m in enumerate(members):
        sols = m['sol'][g_key(gcols)]
        for j, (lp, vals) in enumerate(sols[1:], 1):
            loss = sols[0][0] - lp
            if loss > MAX_CELL_LOSS * len(gcols) / 2 + 4:
                continue
            d = tuple(a - b for a, b in zip(vec(vals), cur[i]))
            if any(d):
                moves[d].append((loss, i, j))
    tsols = total_row['sol'][g_key(gcols)]
    for j, (lp, vals) in enumerate(tsols[1:], 1):
        loss = tsols[0][0] - lp
        if loss > MAX_CELL_LOSS * len(gcols) / 2 + 4:
            continue
        d = tuple(b - a for a, b in zip(vec(vals), tot))     # lowering the total = raising the members
        if any(d):
            moves[d].append((loss, -1, j))
    for v in moves.values():
        v.sort()
    found = []
    if r0 in moves:
        for m in moves[r0][:2]:
            found.append((m[0], [m]))
    if max_changes >= 2:
        keys = list(moves)
        for d1 in keys:
            need = tuple(a - b for a, b in zip(r0, d1))
            for m2 in moves.get(need, [])[:3]:
                for m1 in moves[d1][:3]:
                    if m1[1] != m2[1] and (d1 <= need or d1 == need):
                        found.append((m1[0] + m2[0], [m1, m2]))
    if max_changes >= 3 and not found and len(moves) <= 400:
        keys = list(moves)
        for a in range(len(keys)):
            for b in range(a, len(keys)):
                need = tuple(r - x - y for r, x, y in zip(r0, keys[a], keys[b]))
                if need not in moves:
                    continue
                for m1 in moves[keys[a]][:2]:
                    for m2 in moves[keys[b]][:2]:
                        for m3 in moves[need][:2]:
                            if len({m1[1], m2[1], m3[1]}) == 3:
                                found.append((m1[0] + m2[0] + m3[0], [m1, m2, m3]))
    # one solution per set of rows changed
    uniq = {}
    for loss, ms in found:
        k = tuple(sorted((m[1], m[2]) for m in ms))
        if k not in uniq or uniq[k] > loss:
            uniq[k] = loss
    ranked = sorted((l, k) for k, l in uniq.items())
    if not ranked:
        return None, None, {c: d for c, d in zip(gcols, r0) if d}
    best = ranked[0]
    if best[0] > MAX_FIX_LOSS or (len(ranked) > 1 and ranked[1][0] - best[0] < MARGIN):
        return None, best[0], {c: d for c, d in zip(gcols, r0) if d}
    return list(best[1]), best[0], {}


def targeted_fix(members, total, gcols, resid, scorer):
    """When no set of candidate readings meets a printed total, the one row (or the total)
    whose cells, changed by exactly what the total requires, the digit reader finds plausible:
    every member's cells scored again with value + residual (the total's with value - residual)
    against the cell images. Returns (row, new values, loss) when one row is clearly the
    cheapest and within the limits, else None. The row's own arithmetic is kept: the residual
    of a constrained group already satisfies it when the total row does."""
    gk = g_key(gcols)
    rv = [resid.get(c, 0) for c in gcols]
    tries = []
    for row, sign in [(m, 1) for m in members] + [(total, -1)]:
        sols = row.get('sol', {}).get(gk)
        if not sols:
            continue
        cur = sols[0][1]
        new = {c: (cur.get(c) or 0) + sign * d for c, d in zip(gcols, rv)}
        if any(v < 0 for v in new.values()) or any(c not in row['cells'] for c, d in zip(gcols, rv) if d):
            continue
        tries.append((row, cur, new))
    pairs = []
    for row, cur, new in tries:
        for c in gcols:
            if new[c] != (cur.get(c) or 0):
                pairs += [(row['cells'][c], cur.get(c) or 0), (row['cells'][c], new[c])]
    if not pairs:
        return None
    sc = dict(zip(pairs, scorer(pairs)))
    ranked = []
    for row, cur, new in tries:
        loss, worst = 0.0, 0.0
        for c in gcols:
            if new[c] != (cur.get(c) or 0):
                d = sc[(row['cells'][c], cur.get(c) or 0)] - sc[(row['cells'][c], new[c])]
                loss += d
                worst = max(worst, d)
        ranked.append((loss, worst, id(row), row, new))
    ranked.sort(key=lambda t: t[0])
    best = ranked[0]
    if best[1] > MAX_CELL_LOSS or best[0] > MAX_FIX_LOSS:
        return None
    if len(ranked) > 1 and ranked[1][0] - best[0] < MARGIN:
        return None
    return best[3], best[4], max(0.0, best[0])


def targeted_fix2(members, total, gcols, resid, scorer, n_uncertain=25):
    """Two misread rows in one run: one row takes another of its own readings (its solution
    list), and one of the run's least certain rows takes exactly what is then still missing,
    scored against its cell images. Returns [(row, new values)], loss, or None; the same
    limits and margin as targeted_fix apply."""
    gk = g_key(gcols)
    rv = tuple(resid.get(c, 0) for c in gcols)

    def vec(v):
        return tuple(v.get(c) or 0 for c in gcols)
    rows = [m for m in members if m.get('sol', {}).get(gk)]
    unc = sorted(rows, key=lambda m: (m['sol'][gk][0][0] - m['sol'][gk][1][0]) if len(m['sol'][gk]) > 1 else 99)
    unc = unc[:n_uncertain]
    trials = []
    for m in rows:
        sols = m['sol'][gk]
        cur = vec(sols[0][1])
        for lp, alt in sols[1:6]:
            li = sols[0][0] - lp
            if li > MAX_CELL_LOSS:
                continue
            d = tuple(a - b for a, b in zip(vec(alt), cur))
            rem = tuple(a - b for a, b in zip(rv, d))
            if not any(rem) or not any(d):
                continue
            for k in unc:
                if k is m:
                    continue
                ck = vec(k['sol'][gk][0][1])
                new = tuple(a + b for a, b in zip(ck, rem))
                if any(v < 0 for v in new) or any(c not in k['cells'] for c, x in zip(gcols, rem) if x):
                    continue
                trials.append((li, m, alt, k, ck, new))
    if not trials:
        return None
    pairs = set()
    for li, m, alt, k, ck, new in trials:
        for c, a, b in zip(gcols, ck, new):
            if a != b:
                pairs.add((k['cells'][c], a))
                pairs.add((k['cells'][c], b))
    pairs = sorted(pairs)
    sc = dict(zip(pairs, scorer(pairs)))
    ranked = []
    for li, m, alt, k, ck, new in trials:
        lk = 0.0
        worst = 0.0
        for c, a, b in zip(gcols, ck, new):
            if a != b:
                d = sc[(k['cells'][c], a)] - sc[(k['cells'][c], b)]
                lk += d
                worst = max(worst, d)
        if worst > MAX_CELL_LOSS:
            continue
        ranked.append((li + lk, id(m), id(k), m, alt, k, dict(zip(gcols, new))))
    if not ranked:
        return None
    ranked.sort(key=lambda t: t[0])
    best = ranked[0]
    rival = [t for t in ranked[1:] if {t[1], t[2]} != {best[1], best[2]}]
    if best[0] > MAX_FIX_LOSS or (rival and rival[0][0] - best[0] < MARGIN):
        return None
    return [(best[3], dict(best[4])), (best[5], best[6])], max(0.0, best[0])


def leading_one_fix(members, gcols, resid, scorer, max_changes=12):
    """Rows whose leading '1' the digit reader dropped ('13' read 3, '11' read 1 or nothing:
    a thin 1 on the shaded columns of some scans, Cavan 1891), several in one run so that no
    one or two re-readings meet the printed total: the set of members whose figures, each
    given a leading 1 (a blank cell 1 or 11; in a constrained group the part and the group's
    total alike, when both rise by the same amount), adds exactly what the total requires and
    that the digit reader finds clearly the most plausible such set. Returns
    [(row, new values)], loss, or None."""
    gk = g_key(gcols)
    rv = tuple(resid.get(c, 0) for c in gcols)
    if not any(rv) or any(v < 0 for v in rv):
        return None
    tot_c = gcols[-1] if len(gcols) > 1 else None

    def up(v):
        return [v + 10 ** len(str(v))] if v > 0 else [1, 11]
    opts = []      # (row, cur values, new values, increment vector)
    for m in members:
        sols = m.get('sol', {}).get(gk)
        if not sols:
            continue
        cur = {c: sols[0][1].get(c) or 0 for c in gcols}
        for i, c in enumerate(gcols):
            if not rv[i] or c == tot_c or c not in m['cells']:
                continue
            for nv in up(cur[c]):
                new = dict(cur)
                new[c] = nv
                inc = nv - cur[c]
                if tot_c is not None:
                    if tot_c not in m['cells'] or inc not in [x - cur[tot_c] for x in up(cur[tot_c])]:
                        continue
                    new[tot_c] = cur[tot_c] + inc
                vec = tuple(new[x] - cur[x] for x in gcols)
                if all(a <= b for a, b in zip(vec, rv)):
                    opts.append((m, cur, new, vec))
    if not opts:
        return None
    pairs = sorted({(o[0]['cells'][c], v) for o in opts for c in gcols if o[2][c] != o[1][c]
                    for v in (o[1][c], o[2][c])})
    sc = dict(zip(pairs, scorer(pairs)))
    costed = []
    for m, cur, new, vec in opts:
        ls = [sc[(m['cells'][c], cur[c])] - sc[(m['cells'][c], new[c])] for c in gcols if new[c] != cur[c]]
        if max(ls) <= MAX_CELL_LOSS:
            costed.append((max(0.0, sum(ls)), m, new, vec))
    # the cheapest sets reaching the residual exactly (one option per row), the best two kept
    states = {tuple(0 for _ in gcols): [(0.0, ())]}
    by_row = defaultdict(list)
    for k, o in enumerate(costed):
        by_row[id(o[1])].append(k)
    for ks in by_row.values():
        nxt = {st: list(v) for st, v in states.items()}
        for st, lst in states.items():
            for k in ks:
                ns = tuple(a + b for a, b in zip(st, costed[k][3]))
                if any(a > b for a, b in zip(ns, rv)):
                    continue
                for loss, ch in lst:
                    if len(ch) >= max_changes:
                        continue
                    nxt.setdefault(ns, []).append((loss + costed[k][0], ch + (k,)))
        states = {st: sorted(v, key=lambda t: t[0])[:2] for st, v in nxt.items()}
    got = states.get(rv)
    if not got:
        return None
    best = got[0]
    if best[0] > max(MAX_FIX_LOSS, 4.0 * len(best[1])) or (len(got) > 1 and got[1][0] - best[0] < MARGIN):
        return None
    return [(costed[k][1], costed[k][2]) for k in best[1]], best[0]


def g_key(gcols):
    return '|'.join(gcols)


# ---------------------------------------------------------------------------------------------
# The volume

MIN_TRAIN_CELLS = 500


def training_plan(n_labels, has_base):
    """How a volume's digit reader is made from n_labels confirmed cells: 'train' (fine-tune or
    train from scratch), 'base' (too few cells: the layout's base reader reads the volume as it
    is) or 'none' (no cells and no base reader: the volume cannot be read)."""
    if n_labels >= MIN_TRAIN_CELLS or (n_labels > 0 and not has_base):
        return 'train'
    return 'base' if has_base else 'none'


def read_volume(grid_cache, v1cache, v1vol, layout_name, county, corrections=None, log=print,
                retrain=True, model_dir=None, cross=None, gazetteer=None, base_model=None):
    """Read one volume part with pass 2. Returns (records, checks, corrections made, stats)."""
    import numpy as np
    import townland_census_digits as D
    lay = P.layouts()[layout_name]
    pages, imgs = load_grid_volume(grid_cache)
    parishes, _ = gazetteer_names(gazetteer)
    model_path = os.path.join(model_dir or grid_cache, 'digits.pt')
    lp_path = os.path.join(model_dir or grid_cache, 'logits.npy')
    if os.path.exists(lp_path) and os.path.exists(model_path):
        lp = np.load(lp_path)
        if len(lp) != len(imgs) or grid_newer(grid_cache, lp_path):
            # pages gridded again since (with or without a change in the number of cells): the
            # volume's own reader reads every cell afresh
            lp = D.logits(D.load(model_path), imgs)
            np.save(lp_path, lp)
        stats = json.load(open(os.path.join(model_dir or grid_cache, 'digits.json')))
    else:
        labels = bootstrap_labels(pages, v1cache, v1vol, lay) if v1cache and os.path.isdir(v1cache) else {}
        base = D.load(base_model) if base_model and os.path.exists(base_model) else None
        if base is not None:
            # the layout's base reader (trained on the test counties) reads the volume first;
            # the cells its readings confirm (row arithmetic and a printed total) teach it this
            # volume's scan
            lp0 = D.logits(base, imgs)
            _, _, _, ex0 = _structure_and_solve(pages, lp0, lay, county, corrections, cross, parishes)
            labels = {i: lab for i, lab in labels.items() if D.greedy(lp0[i]) == lab}
            labels.update(ex0['confirmed'])
        idx = np.array(sorted(labels), dtype=np.int64)
        log(f'  {county} {layout_name}: digit reader trained on {len(idx)} cells')
        plan = training_plan(len(idx), base is not None)
        if plan == 'none':
            raise ValueError(f'{county} {layout_name}: no confirmed cells to train a digit reader on and no base '
                             f'reader ({len(imgs)} cells cut; is the column template right?)')
        if plan == 'base':
            model, acc = base, float('nan')
            log(f'  {county} {layout_name}: too few confirmed cells ({len(idx)}): the layout\'s base reader reads the volume')
        else:
            model, acc = D.train(imgs[idx], [labels[i] for i in idx], init=base, epochs=6 if base is not None else 14)
        lp = D.logits(model, imgs)
        stats = {'train_cells': int(len(idx)), 'heldout_acc': acc}
        if retrain and plan == 'base':
            # the base reader confirmed too little of this volume to learn its scan from
            recs, checks, _, extra = _structure_and_solve(pages, lp, lay, county, corrections, cross, parishes)
            conf = extra['confirmed']
            if training_plan(len(conf), True) == 'base':
                log(f'  {county} {layout_name}: not retrained ({len(conf)} confirmed cells)')
                retrain = False
        if retrain:
            # second round: the first round's confident readings that the first pass agrees with
            # or that row arithmetic will confirm are added (self-training on this volume)
            recs, checks, _, extra = _structure_and_solve(pages, lp, lay, county, corrections, cross, parishes)
            conf = extra['confirmed']
            # a first-pass label the new reader contradicts and no printed total confirms is
            # dropped (Tesseract agreeing with itself on a misread)
            labels = {i: lab for i, lab in labels.items() if D.greedy(lp[i]) == lab}
            labels.update(conf)
            idx = np.array(sorted(labels), dtype=np.int64)
            model, acc2 = D.train(imgs[idx], [labels[i] for i in idx], init=model, epochs=6)
            lp = D.logits(model, imgs)
            stats.update({'train_cells_round2': int(len(idx)), 'heldout_acc_round2': acc2})
            log(f'  {county} {layout_name}: retrained on {len(idx)} cells (held-out {acc:.4f} -> {acc2:.4f})')
        D.save(model, model_path)
        np.save(lp_path, lp)
        with open(os.path.join(model_dir or grid_cache, 'labels.json'), 'w') as f:
            json.dump({str(i): lab for i, lab in labels.items()}, f)
        with open(os.path.join(model_dir or grid_cache, 'digits.json'), 'w') as f:
            json.dump(stats, f)
    recs, checks, corr_made, extra = _structure_and_solve(pages, lp, lay, county, corrections, cross, parishes)
    stats.update(extra.get('stats', {}))
    return recs, checks, corr_made, stats, extra


def _structure_and_solve(pages, lp, lay, county, corrections, cross, parishes=None):
    import townland_census_digits as D
    grouping = lay['grouping']
    greedy = [D.greedy(x) for x in lp]
    rows = join_labels(flatten(pages, lay, greedy))
    corr = load_corr(corrections)
    rows = hand_rows(rows, corr, lay)
    # each hand correction applies to one row: the nearest whose band holds its y
    by_page = defaultdict(list)
    for r in rows:
        by_page[r['page']].append(r)
    for pg, fxs in corr.items():
        for fx in fxs:
            near = [r for r in by_page.get(pg, []) if r['y0'] - 4 <= fx['y'] <= r['y1'] + 4]
            if near:
                tgt = min(near, key=lambda r: abs(r['base'] - fx['y']))
                tgt.setdefault('_fx', []).append(fx)
    for r in rows:
        r['kind'] = kind_of(r, grouping) if 'fixed' not in r else 'townland'
        for fx in r.get('_fx', []):
            if fx['field'] == 'kind':
                r['kind'] = fx['value']
                r.setdefault('flags', []).append('kind-by-hand')
    gs, cons = groups_of(lay)
    cons_by_total = {t: (p, t) for p, t in cons}
    # candidates of every figure cell
    fig_rows = [r for r in rows if r['kind'] in ('townland', 'town', 'sum', 'total')]
    want = [i for r in fig_rows for c, i in r['cells'].items() if c not in ('area', 'val')]
    cands = D.candidates(lp, want)
    # cross-volume and hand corrections as candidates
    for r in fig_rows:
        if 'fixed' in r:
            r['cand'] = {c: [(v, 50.0)] for c, v in r['fixed'].items()}
            continue
        r['cand'] = {c: list(cands.get(i, [(0, 0.0)])) for c, i in r['cells'].items() if c not in ('area', 'val')}
        for fx in r.get('_fx', []):
            if fx['field'] in r['cand']:
                r['cand'][fx['field']] = [(fx['value'], 50.0)]
                r.setdefault('hand', {})[fx['field']] = fx
        if cross:
            for c, vals in (cross.get((r['page'], r['base'])) or {}).items():
                if c in r['cand']:
                    have = {v for v, _ in r['cand'][c]}
                    for v in vals:
                        if v not in have:
                            r.setdefault('xneed', []).append((c, v))
    # score cross-volume proposals
    pairs = [(r['cells'][c], v) for r in fig_rows for c, v in r.get('xneed', [])]
    if pairs:
        sc = D.score(lp, pairs)
        k = 0
        for r in fig_rows:
            for c, v in r.get('xneed', []):
                if sc[k] > -40:
                    r['cand'][c].append((v, float(sc[k]) + CROSS_BONUS))
                    r['cand'][c].sort(key=lambda t: -t[1])
                k += 1
    # each group's solutions; forced values scored in one batch
    need = []
    pend = []
    for r in fig_rows:
        for g in gs:
            if not all(c in r['cand'] for c in g):
                if len(g) == 1:
                    continue
            ns = set()
            if len(g) == 1:
                found = None
            else:
                found = solve_group(r['cand'], g, g[-1], ns)
            ns = {(c, v) for c, v in ns if c in r['cells']}
            pend.append((r, g, found, ns))
            for c, v in ns:
                need.append((r['cells'][c], v))
    need = sorted(set(need))
    scored_raw = D.score(lp, need) if need else []
    scored = dict(zip(need, (float(x) for x in scored_raw)))
    for r, g, found, ns in pend:
        r.setdefault('sol', {})
        if found is None:
            c = g[0]
            r['sol'][g_key(g)] = [(lp_, {c: v}) for v, lp_ in (r['cand'].get(c) or [(0, 0.0)])[:8]]
        else:
            loc = {(c, v): scored[(r['cells'][c], v)] for c, v in ns}
            sols = finish_group(found, g, loc)
            r['sol'][g_key(g)] = sols or [(-1e4, {c: (r['cand'].get(c) or [(0, 0)])[0][0] for c in g})]
    # structure and checks
    checks, corr_made = [], []
    recs = structure(rows, lay, county, gs, checks, corr_made, parishes,
                     scorer=lambda pairs: [float(x) for x in D.score(lp, pairs)])
    # rows confirmed (for retraining): arithmetic holds with every cell within 1 nat of its best,
    # in a run that met its total
    confirmed = {}
    for r in fig_rows:
        # a constraint group whose best readings already add up, with some figure in it
        for p_, t_ in cons:
            cs = list(p_) + [t_]
            cc = r.get('cand') or {}
            if all(cc.get(c) for c in cs) and sum(cc[c][0][0] for c in p_) == cc[t_][0][0] and cc[t_][0][0] > 0:
                for c in cs:
                    if c in r['cells']:
                        confirmed[r['cells'][c]] = D.value_str(cc[c][0][0])
        if r.get('seg') != 'ok':
            continue
        for g in gs:
            sols = r['sol'].get(g_key(g))
            if not sols:
                continue
            for c, v in sols[0][1].items():
                if c in r['cells']:
                    confirmed[r['cells'][c]] = D.value_str(v)
    trace = [{'page': r['page'], 'y': r['base'], 'kind': r['kind'], 'label': r['label'], 'ruled': r['ruled'],
              'v': values_of(r) if 'sol' in r else None, 'seg': r.get('seg')} for r in rows]
    return recs, checks, corr_made, {'confirmed': confirmed, 'rows': trace}


def hand_rows(rows, corr, lay):
    """Hand corrections of the page structure, checked against the page image: 'label' gives a
    row its printed label; 'heading' inserts a heading line the label reader lost (value = its
    text); 'row' inserts a printed row the grid lost entirely (value = 'label|col=v;col=v', the
    columns not named are 0). Inserted rows stand at (page, y) in reading order."""
    out = list(rows)
    count_cols = [c for c in lay['cols'] if c not in ('name', 'area', 'val')]
    for page in sorted(corr):
        for fx in corr[page]:
            if fx['field'] == 'label':
                for r in out:
                    if r['page'] == page and r['y0'] - 4 <= fx['y'] <= r['y1'] + 4:
                        r['label'] = r['label_raw'] = fx['value'] or ''
                        r.setdefault('flags', []).append('label-by-hand')
                continue
            if fx['field'] not in ('heading', 'row'):
                continue
            at = next((i for i, r in enumerate(out) if (r['page'], r['base']) > (page, fx['y'])), len(out))
            nb = out[at] if at < len(out) else out[-1]
            lab, fixed = fx['value'] or '', None
            if fx['field'] == 'row':
                lab, _, spec = lab.partition('|')
                fixed = {c: 0 for c in count_cols}
                for kv in filter(None, spec.split(';')):
                    k, _, v = kv.partition('=')
                    fixed[k.strip()] = int(v)
            new = {'page': page, 'block': nb['block'] if nb['page'] == page else -1, 'base': fx['y'],
                   'y0': fx['y'] - 10, 'y1': fx['y'] + 10, 'label': lab.strip(), 'label_raw': lab.strip(),
                   'label_x': -1, 'ruled': 0, 'n': 0 if fixed is None else len(fixed), 'cells': {}, 'greedy': {},
                   'nfig': 0 if fixed is None else sum(1 for v in fixed.values() if v), 'unit': nb['unit'],
                   'xs0': nb.get('xs0'), 'flags': ['inserted-by-hand']}
            if fixed is not None:
                new['fixed'] = fixed
            out.insert(at, new)
    return out


RE_D_LINE = re.compile(r"^\W*[A-Z][A-Za-z'’ .,-]{2,}\s+D\s*[.,]?\s*$")


def district_totals(rows):
    """A registrar's district total of the 1901/1911 tables ('BELLARENA D.' over 'TOTAL'),
    its 'D.' or its 'Total' misread so neither line is taken for what it is: the heading line
    'BELLARENA D' read as text over a figures row labelled 'Tomr', or the figures row labelled
    'COLERAINE D' over a text line 'Torat'. The figures row becomes a total (rows in place)."""
    for a, b in zip(rows, rows[1:]):
        if a['page'] != b['page'] or b['base'] - a['base'] > 3.2 * a['unit']:
            continue
        la, lb = (a['label'] or '').strip(), (b['label'] or '').strip()
        figs = ('townland', 'town', 'sum')
        if (a['kind'] == 'text' and RE_D_LINE.match(la) and b['nfig'] >= 3 and b['kind'] in figs
                and len(lb) <= 10 and (not lb or lb[0] in 'Tt')):
            b['label'], b['kind'] = 'TOTAL', 'total'
            b.setdefault('flags', []).append('district-total')
        elif (a['nfig'] >= 3 and a['kind'] in figs and RE_D_LINE.match(la) and b['nfig'] == 0
              and len(lb) <= 12 and re.match(r'^\W*T[o0][A-Za-z]{2,4}\b', lb)):
            a['label'], a['kind'] = la + ' TOTAL', 'total'
            a.setdefault('flags', []).append('district-total')
            b['kind'] = 'blank'


def load_corr(path):
    out = defaultdict(list)
    for c in P.load_corrections(path):
        out[c['page']].append(c)
    return out


def gazetteer_names(gaz_csv):
    """(parishes, baronies) named in the county's gazetteer (gazetteer/<County>.csv)."""
    ps, bs = set(), set()
    if gaz_csv and os.path.exists(gaz_csv):
        with open(gaz_csv, encoding='utf-8', newline='') as f:
            for r in csv.DictReader(f):
                if r.get('parish'):
                    ps.add(r['parish'])
                if r.get('barony'):
                    bs.add(r['barony'])
    return sorted(ps), sorted(bs)


def snap(name, names, floor=0.0):
    """(closest known name, similarity) or (name, 0)."""
    if not name or not names:
        return name, 0.0
    best = max(names, key=lambda n: L.name_similarity(name, n))
    sim = L.name_similarity(name, best)
    return (best, sim) if sim >= floor else (name, sim)


def parish_core(lab):
    t = re.sub(r'(?i)[—–-]\s*con\w*\.?|\bcon\.?$|\bcon\b|\bpt\.?\s*of\b|\bpart\s+of\b|\bPARISH\b|\bPAR\.|\bP\s*[.,:;]+|\bP$|[:;]', ' ', lab)
    return P.tidy(t)


def values_of(r):
    v = {}
    for sols in (r.get('sol') or {}).values():
        if sols:
            v.update(sols[0][1])
    return v


def structure(rows, lay, county, gs, checks, corr_made, parishes=None, scorer=None):
    """Context (barony/parish or union/district/DED) for every row, and every printed total
    checked (and met where a clear re-reading allows). Returns the records."""
    grouping = lay['grouping']
    ctx = {'barony': None, 'parish': None, 'union': None, 'district': None, 'ded': None}
    kept = []
    count_groups = [g for g in gs if not any(c.startswith('out') for c in g)]
    runs = []

    def do_check(level, name, members, total):
        if not members or total is None or 'sol' not in total:
            return
        resid_all = {}
        nchg = 0
        # re-readings are kept only when the whole printed total is then met: a run that stays
        # off in any column (a row missing or extra) would only be bent towards the wrong total
        saved = [(r, {k: list(v) for k, v in r.get('sol', {}).items()}, list(r.get('flags', [])))
                 for r in members + [total]]
        n_corr0 = len(corr_made)
        not_printed = []
        for g in count_groups:
            gk = g_key(g)
            if any(gk not in m.get('sol', {}) for m in members) or gk not in total['sol']:
                continue
            if not any(total['sol'][gk][0][1].get(c) for c in g) and any(values_of(m).get(c) for m in members for c in g):
                # the total prints no figure for this year ('*': the division did not exist
                # then, or its figure is not comparable): nothing to check it against
                not_printed.extend(g)
                continue
            changes, loss, resid = fix_group(members, total, g)
            if changes:
                for i, j in changes:
                    row = total if i == -1 else members[i]
                    old = row['sol'][gk][0][1]
                    new = row['sol'][gk][j][1]
                    row['sol'][gk] = [row['sol'][gk][j]] + [s for k, s in enumerate(row['sol'][gk]) if k != j]
                    row.setdefault('flags', []).append('fixed-by-total:' + gk)
                    for c in g:
                        if old.get(c) != new.get(c):
                            corr_made.append({'page': row['page'], 'y': row['base'], 'field': c, 'old': old.get(c),
                                              'new': new.get(c), 'reason': f'{level} total {name or ""}: '
                                              f'the re-reading meets the printed total (cost {loss:.1f} nats)',
                                              'label': row['label']})
                    nchg += 1
            if resid and scorer is not None:
                got = targeted_fix(members, total, g, resid, scorer)
                if got:
                    row, new, loss = got
                    old = row['sol'][gk][0][1]
                    row['sol'][gk] = [(row['sol'][gk][0][0] - loss, new)] + row['sol'][gk]
                    row.setdefault('flags', []).append('fixed-by-total:' + gk)
                    for c in g:
                        if old.get(c) != new.get(c):
                            corr_made.append({'page': row['page'], 'y': row['base'], 'field': c, 'old': old.get(c),
                                              'new': new.get(c), 'reason': f'{level} total {name or ""}: '
                                              f'the value the total requires, read again in the cell image (cost {loss:.1f} nats)',
                                              'label': row['label']})
                    nchg += 1
                    resid = {}
                else:
                    got2 = targeted_fix2(members, total, g, resid, scorer)
                    if got2:
                        changes2, loss = got2
                        for row, new in changes2:
                            old = row['sol'][gk][0][1]
                            row['sol'][gk] = [(row['sol'][gk][0][0] - loss, new)] + row['sol'][gk]
                            row.setdefault('flags', []).append('fixed-by-total:' + gk)
                            for c in g:
                                if old.get(c) != new.get(c):
                                    corr_made.append({'page': row['page'], 'y': row['base'], 'field': c, 'old': old.get(c),
                                                      'new': new.get(c), 'reason': f'{level} total {name or ""}: two '
                                                      f're-readings together meet the printed total (cost {loss:.1f} nats)',
                                                      'label': row['label']})
                        nchg += 2
                        resid = {}
                    else:
                        got3 = leading_one_fix(members, g, resid, scorer)
                        if got3:
                            changes3, loss = got3
                            for row, new in changes3:
                                old = row['sol'][gk][0][1]
                                row['sol'][gk] = [(row['sol'][gk][0][0] - loss, new)] + row['sol'][gk]
                                row.setdefault('flags', []).append('fixed-by-total:' + gk)
                                for c in g:
                                    if old.get(c) != new.get(c):
                                        corr_made.append({'page': row['page'], 'y': row['base'], 'field': c, 'old': old.get(c),
                                                          'new': new.get(c), 'reason': f'{level} total {name or ""}: '
                                                          f'{len(changes3)} figures read again with the leading 1 the reader dropped '
                                                          f'meet the printed total (cost {loss:.1f} nats)', 'label': row['label']})
                            nchg += len(changes3)
                            resid = {}
            resid_all.update(resid)
        if resid_all and nchg:
            for r, sol, flags in saved:
                r['sol'], r['flags'] = sol, flags
            del corr_made[n_corr0:]
            nchg = 0
            # the residual as read, before any re-reading
            resid_all = {}
            for g in count_groups:
                gk = g_key(g)
                if any(gk not in m.get('sol', {}) for m in members) or gk not in total['sol']:
                    continue
                cur = [sum(values_of(m).get(c) or 0 for m in members) for c in g]
                for c, s in zip(g, cur):
                    d = (values_of(total).get(c) or 0) - s
                    if d:
                        resid_all[c] = d
        if not [c for g in count_groups for c in g if c not in not_printed and g_key(g) in total['sol']]:
            return            # the 'total' prints none of the figures: nothing was checked
        checks.append({'level': level, 'name': name, 'page': total['page'], 'y': total['base'], 'rows': len(members),
                       'ok': not resid_all, 'off': resid_all, 'swaps': nchg, 'not_printed': not_printed})
        runs.append((checks[-1], list(members), total))
        for m in members:
            if m['kind'] in ('townland', 'town'):
                if m.get('seg') != 'off':
                    m['seg'] = 'ok' if not resid_all else 'off'

    # each row's neighbours on its page (rows with figures or a name)
    nbr = {}
    solid = [r for r in rows if r['kind'] not in ('blank',)]
    for i, r in enumerate(solid):
        a = solid[i - 1] if i > 0 and solid[i - 1]['page'] == r['page'] else None
        b = solid[i + 1] if i + 1 < len(solid) and solid[i + 1]['page'] == r['page'] else None
        nbr[id(r)] = (a, b)
    if grouping == 'parish':
        members, towns, subtotal = [], [], None
        just_headed = False
        # 'LURG BARONY—continued' read as two lines ('BARONY—' / 'LURG continued'): the
        # barony line takes the 'continued' of the line under it
        for a, b in zip(rows, rows[1:]):
            if (a['kind'] == 'barony' and a['page'] == b['page'] and b['base'] - a['base'] < 2.2 * a['unit']
                    and RE_CONT.search(b['label']) and not RE_CONT.search(a['label'])):
                a['label'] += ' continued'

        def close(total=None):
            nonlocal members, towns, subtotal
            if total is not None:
                if subtotal is not None:
                    do_check('parish-total', ctx['parish'], [subtotal] + towns, total)
                elif members or towns:
                    do_check('parish-total', ctx['parish'], members + towns, total)
            members, towns, subtotal = [], [], None

        for r in rows:
            k = r['kind']
            lab = r['label']
            if k in ('blank', 'text'):
                continue
            if k == 'barony':
                if RE_CONT.search(lab):
                    continue          # the barony carried over a page: its parish's rows go on
                bn = P.barony_from(lab) or P.tidy(lab)
                last = (members or towns or [None])[-1]
                if last is not None and last['page'] != r['page'] and (
                        (ctx['barony'] and L.name_similarity(bn or '', ctx['barony']) >= 0.6)
                        or (len(members) + len(towns) >= 3 and subtotal is None)):
                    # the same barony at the head of the next page, 'continued' misread: a
                    # barony ends with its parish's total, so an open run goes on
                    continue
                close()
                ctx['barony'] = bn
                continue
            if k == 'parish':
                core = parish_core(lab)
                name, sim = snap(core, parishes or [])
                marked = RE_PARISH_MARK.search(lab)
                cont = RE_CONT.search(lab)
                if parishes and sim < 0.6 and not marked and not (subtotal is not None and not towns and not members
                                                                  and not re.search(r'Town|TOWN', lab)):
                    continue          # not a parish heading: a note or a stray label line (but a
                    #                   line just after a sum is the next parish's heading misread)
                if not marked and re.search(r'(?:,\s*or|\bor|-)\s*$', lab):
                    continue          # the first line of a townland's two names ('Magheraboy, or')
                if sim < 0.6:
                    name = core
                last = (members or towns or [None])[-1]
                if not cont and last is not None and last['page'] != r['page'] and (
                        (sim >= 0.6 and name == ctx['parish']) or (len(members) + len(towns) >= 3 and subtotal is None)):
                    # a parish heading at the head of the next page while the run of the page
                    # before is still open (no total yet): the same parish carried over, its
                    # 'continued' (or its name above) not read; its rows go on. (Parts printed
                    # without a total have one or two townlands.)
                    cont = True
                if cont:
                    ctx['parish'] = name     # the parish carried over a page: its rows go on
                    continue
                if just_headed:
                    continue
                lower = sum(ch.islower() for ch in lab) / max(1, sum(ch.isalpha() for ch in lab))
                if name == ctx['parish'] and (members or towns) and sim >= 0.6 and lower > 0.6:
                    continue          # a townland named after its parish ('Grange of X Mountain')
                close()
                ctx['parish'] = name
                just_headed = True
                continue
            just_headed = False
            if k == 'total' and re.search(r'baron|county', lab, re.I):
                close()
                continue
            by_hand = 'kind-by-hand' in r.get('flags', [])
            if k == 'sum' and not r.get('fixed') and not by_hand and phantom(r, lay, nbr.get(id(r))):
                continue          # stray marks under a total's rule or at the page foot, no printed sum
            if (k == 'townland' and not by_hand and not r.get('fixed') and junk_label(r['label'])
                    and looks_like_sum(r, members, ([subtotal] if subtotal is not None else []) + towns
                                       if not members else towns)):
                # a printed sum whose label line was read as a few stray letters ('oe Met 2',
                # 'ito': Cavan 1891 p.12): its rule or its figures make it the sum it is
                k = r['kind'] = 'sum'
                r.setdefault('flags', []).append('sum-by-figures')
            if k == 'sum' and not by_hand and not looks_like_sum(r, members, towns):
                k = r['kind'] = 'townland'
                r['label'] = r['label'] or '[name not read]'
                r.setdefault('flags', []).append('name-not-read')
            if k == 'townland':
                if subtotal is not None and r['ruled'] < 3:
                    if len(towns) < 10 and not re.search(r'Town\s*-?\s*land', r['label_raw'] or ''):
                        # figures after a subtotal with a name: a town whose 'T.' was not read
                        r['kind'] = k = 'town'
                        r.setdefault('flags', []).append('town-by-place')
                    else:
                        # townlands again: the run's total was not read; a new run starts
                        close()
            if (k == 'town' and subtotal is None and members and r['ruled'] < 3
                    and not re.search(r'\bT\s*[.,]|\sT\s*$', r['label'])):
                # 'Fort Town', 'Townparks': a townland among townlands, before the subtotal
                r['kind'] = k = 'townland'
            if k == 'townland':
                members.append(r)
            elif k == 'town':
                towns.append(r)
            elif k == 'sum':
                if members and subtotal is None:
                    do_check('parish-townlands', ctx['parish'], members, r)
                    subtotal, members = r, []
                elif towns or subtotal is not None:
                    close(r)
            elif k == 'total':
                close(r)
            if k in ('townland', 'town'):
                r['ctx'] = dict(ctx)
                kept.append(r)
        close()
    else:
        members = []
        pending = None            # the DED total, printed before its members
        dist_total, dist_deds = None, []
        union_total, union_dists = None, []
        expect = None             # the level whose heading was just read: its total comes next
        heading_name = {}

        def close_ded():
            nonlocal members, pending
            if pending is not None and members:
                do_check('ded', ctx['ded'], members, pending)
            if pending is not None:
                dist_deds.append(pending)
            members, pending = [], None

        def close_dist():
            nonlocal dist_total, dist_deds
            close_ded()
            if dist_total is not None and dist_deds:
                do_check('district', ctx['district'], dist_deds, dist_total)
            if dist_total is not None:
                union_dists.append(dist_total)
            dist_total, dist_deds = None, []

        def close_union():
            nonlocal union_total, union_dists
            close_dist()
            if union_total is not None and union_dists:
                do_check('union', ctx['union'], union_dists, union_total)
            union_total, union_dists = None, []

        def ded_name(lab):
            return P.tidy(re.sub(r'^\W*\d+\s*[.,]?', '', re.sub(r'D\s*\.?\s*E\s*\.?\s*D.*$|\bTOTAL.*$', '', lab)))

        # 'Lisnaskea Union' / '—Continued' read as two lines: the heading takes the 'Continued'
        # (also read with a space inside, 'C ontinued'), stray unlabelled marks between the two
        # lines passed over (Fermanagh 1911 p.29: 'ENNISKILLEN RURAL D.E.D.' / specks / '—Continued.')
        # The heading's first word(s) may be read with the 'Continued' line ('RURAL D.E.D.' over
        # 'ENNISKILLEN —Continued', 'Union' over 'Ballycastle —Continued'): they go back to it.
        solid = [r for r in rows if (r['label'] or '').strip() or (r['kind'] != 'blank' and r['n'] >= 3)]
        for a, b in zip(solid, solid[1:]):
            if not (a['kind'] in ('union', 'district', 'ded', 'text') and a['page'] == b['page']
                    and b['base'] - a['base'] < 3.2 * a['unit'] and b['nfig'] == 0):
                continue
            bl = re.sub(r'(?i)\(?\s*part\s+of\s*\)?', '', b['label'] or '')
            is_cont = lambda t: re.fullmatch(r'\W*(?:[—–-]\s*)?(?:[Cc][oa]n\w*|CONTIN\w*|\w{0,2}ontinu\w*)\W*', re.sub(r'\s+', '', t))
            pre = ''
            if not is_cont(bl):
                m = re.match(r"\W*((?:[A-Z0-9][A-Za-z'’.]{2,}\s+){1,2})(.*)$", bl)
                if not (m and b['kind'] == 'text' and a['kind'] != 'text' and is_cont(m.group(2))):
                    continue
                pre = m.group(1).strip()
            a['label'] = ((pre + ' ') if pre else '') + a['label'] + ' Continued'
            a['label_raw'] = ((pre + ' ') if pre else '') + (a['label_raw'] or '') + ' Continued'
            b['kind'] = 'blank'
        district_totals(rows)

        for r in rows:
            k = r['kind']
            lab = r['label']
            raw = r['label_raw'] or lab
            # '—Con.' also misread at the end of a heading ('D.E.D.—Cow', 'D.E.D.—Cor')
            cont = bool(re.search(r'con\b|con\.|contin|ntinu|tinue[dc]', raw, re.I)
                        or (k in ('union', 'district', 'ded') and re.search(r'[—–�-]\s*C[o0]\w{0,2}\.?\s*$', raw)))
            if k in ('blank', 'text') and re.match(r'^\W*\d{1,3}\s*[.,]\s*[A-Z]', lab):
                k = 'ded'
            if k in ('blank', 'text'):
                continue
            if k in ('union', 'district', 'ded'):
                if cont:
                    expect = None
                    continue
                if k == 'union':
                    heading_name['union'] = P.tidy(re.sub(r'(?i)union.*', '', lab))
                elif k == 'district':
                    heading_name['district'] = P.tidy(re.sub(r'\bD\s*\.?\s*(?:[—–-].*)?$', '', lab))
                else:
                    nm = ded_name(lab)
                    if len(re.sub(r'[^A-Za-z]', '', nm or '')) < 3 and expect is None and 'ded' not in heading_name:
                        continue      # 'D.E.D.' left over from the total's own label line
                    heading_name['ded'] = nm or heading_name.get('ded')
                expect = k
                continue
            if k == 'bp':
                b, pa = P.barony_parish(re.sub(r'(\w)-\s+(\w)', r'\1\2', raw))
                if b:
                    ctx['barony'] = b
                if pa:
                    sn, sim = snap(pa, parishes or [])
                    ctx['parish'] = sn if sim >= 0.6 else pa
                continue
            # a figures row: a total (of the level whose heading came just before, or named
            # in its own label) or a member
            lvl = None
            if RE_UNION_H.search(lab):
                lvl = 'union'
            elif RE_DED_H.search(lab):
                lvl = 'ded'
            elif expect is not None:
                lvl = expect
            elif k == 'total' or re.search(r'TOTAL|OTAL', lab):
                lvl = 'ded' if not re.search(r'\bD\s*\.\s*(?:TOTAL|Total)', lab) else 'district'
            if lvl is not None:
                if lvl == 'union':
                    close_union()
                    ctx.update({'union': heading_name.pop('union', None) or P.tidy(re.sub(r'(?i)union.*', '', lab)),
                                'district': None, 'ded': None})
                    union_total = r
                elif lvl == 'district':
                    close_dist()
                    ctx.update({'district': heading_name.pop('district', None) or P.tidy(re.sub(r'\bD\s*\..*$', '', lab)),
                                'ded': None})
                    dist_total = r
                else:
                    close_ded()
                    nm = heading_name.pop('ded', None)
                    own = ded_name(lab)
                    ctx['ded'] = (nm + ' ' + own).strip() if nm and own and not nm.endswith(own) and len(own) > 2 and not re.fullmatch(r'(?i)d\s*e\s*d|total', own) else (nm or own or None)
                    pending = r
                r['kind'] = lvl + '-total'
                expect = None
                continue
            if k == 'sum':
                k = r['kind'] = 'townland'
                r['label'] = r['label'] or '[name not read]'
                r.setdefault('flags', []).append('name-not-read')
            members.append(r)
            r['ctx'] = dict(ctx)
            kept.append(r)
        close_union()
    rebalance(runs, count_groups, kept)
    recs = []
    for r in kept:
        vals = values_of(r)
        weak = []
        for gk, sols in r.get('sol', {}).items():
            if len(sols) > 1 and sols[0][0] - sols[1][0] < 1.0:
                weak.append(gk)
        flags = list(r.get('flags', []))
        if weak:
            flags.append('weak:' + ','.join(weak))
        if r.get('hand'):
            flags.append('corrected:' + ','.join(r['hand']))
        # row arithmetic: 'read' when the reader's own best readings already add up, 'resolved'
        # when they add up with plausible second readings, 'failed' otherwise
        arith = 'read'
        for parts, total in lay['constraints']:
            cc = r.get('cand') or {}
            if not all(cc.get(c) for c in list(parts) + [total]):
                continue
            if sum(cc[p][0][0] for p in parts) != cc[total][0][0]:
                sols = r['sol'].get(g_key(list(parts) + [total])) or []
                tops = sum(cc[c][0][1] for c in list(parts) + [total])
                arith = 'resolved' if sols and tops - sols[0][0] <= MAX_CELL_LOSS and arith != 'failed' else 'failed'
        if r.get('hand'):
            arith = 'hand' if arith != 'read' else arith
        rec = {'county': county, 'page': r['page'], 'y': r['base'], 'kind': r['kind'], 'label': r['label'],
               'label_alt': '', 'values': vals, 'flags': flags,
               'row_ok': arith != 'failed', 'arith': arith,
               'seg': r.get('seg', 'none'), 'area_raw': None}
        rec.update(r['ctx'])
        recs.append(rec)
    return recs


def run_residual(members, total, cols, skip=()):
    tv = values_of(total)
    out = {}
    for c in cols:
        if c in skip:
            continue
        d = (tv.get(c) or 0) - sum(values_of(m).get(c) or 0 for m in members)
        if d:
            out[c] = d
    return out


def rebalance(runs, count_groups, kept):
    """Runs of rows cut at the wrong place: where two runs of the same level that follow each
    other both miss their printed totals, and moving one to three rows across the boundary
    makes both meet exactly (every column), the rows move (and take the other run's context).
    A member whose figures are exactly what its run has too much, and which is itself a printed
    sum (a rule over it, or no name), is dropped as a sum read as a townland."""
    cols = [c for g in count_groups for c in g]
    by_level = {}
    for i, (chk, mem, tot) in enumerate(runs):
        by_level.setdefault(chk['level'], []).append(i)
    for level, idx in by_level.items():
        for a, b in zip(idx, idx[1:]):
            ca, ma, ta = runs[a]
            cb, mb, tb = runs[b]
            if ca['ok'] and cb['ok']:
                continue
            sa, sb = ca.get('not_printed') or [], cb.get('not_printed') or []
            done = False
            for k in (1, 2, 3):
                for na, nb, moved in ((ma[:-k], ma[-k:] + mb, ma[-k:]), (ma + mb[:k], mb[k:], mb[:k])):
                    if not na or not nb or any(m['kind'] not in ('townland', 'town') for m in moved):
                        continue
                    if not run_residual(na, ta, cols, sa) and not run_residual(nb, tb, cols, sb):
                        dest = nb if moved[0] in nb else na
                        ctx_from = next((m for m in dest if m not in moved and m.get('ctx')), None)
                        for m in moved:
                            if ctx_from is not None:
                                m['ctx'] = dict(ctx_from['ctx'])
                            m.setdefault('flags', []).append('run-boundary-moved')
                        ma[:], mb[:] = na, nb
                        for chk, mem in ((ca, na), (cb, nb)):
                            chk.update({'ok': True, 'off': {}, 'rows': len(mem), 'fix': 'run boundary moved'})
                            for m in mem:
                                if m['kind'] in ('townland', 'town'):
                                    m['seg'] = 'ok'
                        done = True
                        break
                if done:
                    break
    for chk, mem, tot in runs:
        if chk['ok']:
            continue
        res = run_residual(mem, tot, cols, chk.get('not_printed') or [])
        if len([c for c in res if res[c]]) < 3:
            continue
        for m in mem:
            v = values_of(m)
            if all((v.get(c) or 0) == -d for c, d in res.items()) and (
                    m.get('ruled', 0) >= 3 or not re.search(r'[A-Za-z]{3}', m.get('label') or '')
                    or 'name-not-read' in m.get('flags', []) or RE_TOTAL.search(m.get('label') or '')):
                mem.remove(m)
                if m in kept:
                    kept.remove(m)
                chk.update({'ok': True, 'off': {}, 'rows': len(mem), 'fix': 'a printed sum read as a townland left out'})
                for x in mem:
                    if x['kind'] in ('townland', 'town'):
                        x['seg'] = 'ok'
                break


def phantom(r, lay, around=None):
    """An unlabelled figures row that is no printed row at all (stray marks under a total's
    rule, at the page foot or head): two figures or fewer, none of them a total its own parts
    make up (an uninhabited house of a nameless townland: 1 = 0 + 1 + 0, is kept), and it
    stands under a sum or total or at the page's edge (a townland's row split in two by the
    grid, 'White Park  1 . . .', is kept). around: (row before, row after) on the page."""
    if r['nfig'] <= 2 and r['n'] <= 4:
        return True
    prev, nxt = around or (None, None)
    edge = prev is None or nxt is None or prev['kind'] in ('sum', 'total') or prev['kind'].endswith('-total')
    if not edge:
        return False
    v = values_of(r)
    if sum(1 for c, x in v.items() if x and not c.startswith('out')) > 2:
        return False
    return not any(v.get(t) and v.get(t) == sum(v.get(c) or 0 for c in parts) for parts, t in lay['constraints'])


def junk_label(lab):
    """A figures row's label that is no name: no word of four letters or more ('oe Met 2',
    'ito', stray marks read beside a printed sum)."""
    return not re.search(r'[A-Za-z]{4,}', lab or '')


def looks_like_sum(r, members, towns):
    """An unlabelled figures row is a printed sum when it has a rule over it (the volumes rule
    every sum), or, the rule not seen, when two or more of its persons and houses columns equal
    the sums of the rows above it; otherwise a townland whose name was not read."""
    if r['ruled'] >= 3:
        return True
    rows = members or towns
    if not rows:
        return False
    v = values_of(r)
    hit = near = 0
    for k, x in v.items():
        if k[:1] in 'ph' and k[1:].isdigit() and x:
            s = sum(values_of(m).get(k) or 0 for m in rows)
            # small figures (a townland of four houses beside one of five) prove nothing
            hit += s == x and x >= 5
            near += abs(s - x) <= max(2, 0.02 * x) and max(s, x) >= 20
    if len(rows) == 1:
        return hit >= 4      # a sum of one row repeats it exactly
    return hit >= 2 or (near >= 5 and len(rows) >= 3)
