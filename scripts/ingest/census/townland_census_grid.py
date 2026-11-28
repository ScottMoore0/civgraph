#!/usr/bin/env python3
"""Second reading pass of the townland census tables (stream w23-townland-census, "Stage 4",
pass 2): the page's ruled grid cut into one box per printed cell.

Per page (rendered and deskewed exactly as townland_census_ocr.py does, so coordinates agree
with the first pass's cache):

- columns: the table block's vertical rules fitted to the volume's column template;
- rows: the baselines of the printed figures. Figures are lining numerals set on one line, so
  the bottoms of the digit-sized ink components in the number columns cluster tightly; every
  cluster is a printed row, whatever its label does. A row's box runs from 1.2 digit heights
  above its baseline to 0.3 below (ink of the rows above and below whited out);
- labels: the name column read by Tesseract as lines; a line beside a row's baseline is that
  row's label, a line with no figures beside it is a heading (barony, parish, union, DED,
  italic barony/parish line) and is kept as a row of its own;
- short rules: a rule printed over three or more number columns just above a row marks a
  printed sum (the 1851 and 1891 parish subtotals and totals);
- cells: each number cell cut out (rules whited out), scaled to 32 pixels high and right-
  aligned in a 128-pixel box, for the volume's digit reader (townland_census_digits.py).

Output per volume (cache dir): grid.json {pages: [{page, unit, blocks: [{xs, rows: [...]}]}]}
and cells.npz {img: N x 32 x 128 uint8, key: N x 4 int32 (page, block, row, col)}.

Usage: python townland_census_grid.py --pdf PDF --pages 3-40 --cache DIR [--jobs 10]
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

CELL_H, CELL_W = 32, 128
TOP_U, BOT_U = 1.2, 0.3         # cell box above / below the baseline, in digit heights


def _groups(vals, gap):
    out = []
    for v in sorted(vals):
        if out and v - out[-1][-1] <= gap:
            out[-1].append(v)
        else:
            out.append([v])
    return out


def rule_masks(a):
    """(binary ink, vertical rule mask, horizontal rule mask) of a deskewed page."""
    import cv2
    import numpy as np
    import townland_census_ocr as O
    H, W = a.shape
    bw = (a < 160).astype(np.uint8)
    vert = cv2.dilate(O.vertical_mask(bw, max(40, H // 80)), np.ones((3, 5), np.uint8))
    hor = cv2.morphologyEx(bw, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(60, W // 30), 1)))
    hor = cv2.dilate(hor, np.ones((5, 3), np.uint8))
    return bw, vert, hor


DITHERED = 8000      # specks (ink components of at most 4 px) per megapixel of a dithered scan


def speck_density(bw):
    """Specks per megapixel in the middle of a page's binary ink: some hundreds on a clean
    scan, over 9,000 on one whose paper tone was dithered into dots (Armagh 1891)."""
    import cv2
    import numpy as np
    H, W = bw.shape
    c = np.ascontiguousarray(bw[H // 5:4 * H // 5, W // 5:4 * W // 5])
    if not c.size:
        return 0.0
    _, _, st, _ = cv2.connectedComponentsWithStats(c, connectivity=8)
    return float((st[1:, 4] <= 4).sum()) / (c.size / 1e6)


def despeckle(a):
    """A dithered page with its specks cleared: a 3x3 median keeps strokes of three pixels
    and more (figures, letters, rules) and drops the isolated dots of the paper tone."""
    import cv2
    return cv2.medianBlur(a, 3)


def smooth_names(a):
    """A dithered page for reading its names: blurred and thresholded, so the faint letters
    stand out of the dotted tone as whole strokes (Tesseract reads them; a median leaves them
    broken)."""
    import cv2
    return cv2.threshold(cv2.GaussianBlur(a, (7, 7), 0), 110, 255, cv2.THRESH_BINARY)[1]


def short_rules(bw, xs, first_num, y0, y1):
    """{column: [y, ...]} of horizontal rules drawn inside a number column (a rule over a sum),
    at least 55% of the column's width."""
    import cv2
    import numpy as np
    out = {}
    for c in range(first_num, len(xs) - 1):
        a, b = xs[c] + 6, xs[c + 1] - 6
        if b - a < 30:
            continue
        sub = bw[y0:y1, max(0, a):b]
        if sub.size == 0 or y1 <= y0:
            continue
        k = max(20, int((b - a) * 0.55))
        hor = cv2.morphologyEx(sub, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (k, 1)))
        ys = np.where(hor.sum(axis=1) >= k)[0]
        out[c] = [int(np.mean(g)) + y0 for g in _groups(ys.tolist(), 3)]
    return out


def full_rules(a, xs, first_num, top, bottom, slope, xm):
    """Rules drawn across (nearly) every number column of a block: the foot of the column
    headings, and the rules over printed sums. Thin rules are read at a lighter threshold and
    column by column, as the paper's warp tilts them against the deskewed vertical rules.
    Returns their heights (as at x = xm)."""
    import numpy as np
    bw = (a < 200).astype(np.uint8)
    sr = short_rules(bw, xs, first_num, max(0, top - 10), bottom)
    ncol = max(1, len(sr))
    ys = []
    for c, lst in sr.items():
        xc = (xs[c] + xs[c + 1]) / 2
        ys += [(y - slope * (xc - xm), c) for y in lst]
    out = []
    for g in _groups([y for y, _ in ys], 5):
        cols = {c for y, c in ys if g[0] <= y <= g[-1]}
        if len(cols) >= 0.7 * ncol:
            out.append(int(round(float(np.median(g)))))
    return out


def annotate_rules(cache):
    """Add 'full_rules' to the blocks of gridded pages cut before it was recorded."""
    import townland_census_ocr as O
    import glob
    for js in sorted(glob.glob(os.path.join(cache, 'g[0-9][0-9][0-9][0-9].json'))):
        with open(js, encoding='utf-8') as f:
            meta = json.load(f)
        if all('full_rules' in b for b in meta['blocks']):
            continue
        a, _ = O.render(meta['pdf'], meta['page'])
        a, _ = O.deskew(a)
        for b in meta['blocks']:
            b['full_rules'] = full_rules(a, b['xs'], 1, b['top'], b['bottom'], b.get('slope', 0.0),
                                         b.get('xm', (b['xs'][0] + b['xs'][-1]) / 2))
        with open(js + '.tmp', 'w', encoding='utf-8') as f:
            json.dump(meta, f)
        os.replace(js + '.tmp', js)


def digit_components(ink, x0, x1, y0, y1, unit):
    """(x, y, w, h) of digit-sized ink components in a region."""
    import cv2
    n, _, st, _ = cv2.connectedComponentsWithStats(ink[y0:y1, x0:x1], connectivity=8)
    out = []
    for i in range(1, n):
        x, y, w, h, area = st[i]
        if 0.62 * unit <= h <= 1.3 * unit and w <= 2.6 * unit and area >= unit * unit * 0.06:
            out.append((int(x + x0), int(y + y0), int(w), int(h)))
    return out


def estimate_unit(ink, x0, x1, y0, y1, default=30.0):
    import cv2
    import numpy as np
    sub = ink[max(0, y0):y1, max(0, x0):x1]
    if sub.size == 0 or min(sub.shape) < 2:
        return default
    n, _, st, _ = cv2.connectedComponentsWithStats(sub, connectivity=8)
    hs = sorted(int(st[i][3]) for i in range(1, n) if st[i][3] > 12 and st[i][4] > 40 and st[i][2] < st[i][3] * 1.5)
    if len(hs) < 20:
        return default
    hs = hs[len(hs) // 4:]
    return float(np.median(hs))


def residual_slope(comps, xm, unit):
    """The slope of the printed lines against the deskewed rules (paper warp): the slope that
    makes the components' bottoms cluster most tightly."""
    import numpy as np
    if len(comps) < 10:
        return 0.0
    x = np.array([c[0] + c[2] / 2 - xm for c in comps], float)
    b = np.array([c[1] + c[3] for c in comps], float)
    best = (-1, 0.0)
    for s in np.arange(-0.02, 0.02001, 0.0005):
        k = np.round((b - s * x) / max(2.0, unit * 0.1)).astype(int)
        _, cnt = np.unique(k, return_counts=True)
        sc = float((cnt.astype(float) ** 2).sum())
        if sc > best[0]:
            best = (sc, float(s))
    return best[1]


def baselines(comps, unit, slope=0.0, xm=0.0):
    """Printed rows: clusters of the components' bottoms (corrected by the slope, as at x = xm)
    -> [(baseline, n components)]."""
    import numpy as np
    out = []
    # full-height glyphs only: the halves of a broken figure would make rows of their own
    full = [c for c in comps if c[3] >= 0.8 * unit]
    for g in _groups([y + h - slope * (x + w / 2 - xm) for x, y, w, h in full], max(3, unit * 0.28)):
        out.append((int(np.median(g)), len(g)))
    # two clusters closer than 0.6 digit heights are one row read with a dropped glyph
    merged = []
    for b, n in out:
        if merged and b - merged[-1][0] < unit * 0.6:
            pb, pn = merged[-1]
            merged[-1] = (pb if pn >= n else b, pn + n)
        else:
            merged.append((b, n))
    # a cluster of one to three glyphs within 0.8 digit heights of a fuller row belongs to it
    changed = True
    while changed:
        changed = False
        for i, (b, n) in enumerate(merged):
            if n > 3:
                continue
            nb = [j for j in (i - 1, i + 1) if 0 <= j < len(merged) and abs(merged[j][0] - b) < 0.8 * unit
                  and merged[j][1] > n]
            if nb:
                j = max(nb, key=lambda k: merged[k][1])
                merged[j] = (merged[j][0], merged[j][1] + n)
                del merged[i]
                changed = True
                break
    return merged


def ocr_lines(img, x_off, y_off, psm=6):
    """Tesseract text lines of an image: [(y top, y bottom, x0, text, mean conf, [(x0, x1, word)])]
    in page coordinates."""
    import cv2
    import pytesseract
    import townland_census_ocr as O
    pytesseract.pytesseract.tesseract_cmd = O.tesseract_cmd()
    im = cv2.copyMakeBorder(img, 16, 16, 16, 16, cv2.BORDER_CONSTANT, value=255)
    d = pytesseract.image_to_data(im, config=f'--psm {psm}', output_type=pytesseract.Output.DICT)
    lines = {}
    for j, t in enumerate(d['text']):
        t = (t or '').strip()
        if not t:
            continue
        key = (d['block_num'][j], d['par_num'][j], d['line_num'][j])
        x0 = d['left'][j] - 16 + x_off
        top = d['top'][j] - 16 + y_off
        lines.setdefault(key, []).append((x0, x0 + d['width'][j], top, top + d['height'][j], t, float(d['conf'][j])))
    out = []
    for ws in lines.values():
        ws.sort()
        hs = sorted(w[3] - w[2] for w in ws)
        out.append((min(w[2] for w in ws), max(w[3] for w in ws), ws[0][0], ' '.join(w[4] for w in ws),
                    sum(w[5] for w in ws) / len(ws), [(w[0], w[1], w[2], w[3], w[4]) for w in ws], hs[len(hs) // 2]))
    return sorted(out)


def line_baseline(line, unit):
    """Baseline of a text line: the bottom of its words, less descenders (median word bottom)."""
    import numpy as np
    bots = [w[3] for w in line[5]]
    return float(np.median(bots)) - (0.18 * unit if line[6] > 1.25 * unit else 0)


def cell_image(grey, x0, x1, y0, y1, keep0=None, keep1=None):
    """One cell scaled to CELL_H high, right-aligned in CELL_W (white elsewhere). Ink above
    keep0 or below keep1 (the neighbouring rows' figures) is whited out."""
    import cv2
    import numpy as np
    sub = grey[max(0, y0):max(0, y1), max(0, x0):max(0, x1)].copy()
    if sub.size == 0:
        return np.full((CELL_H, CELL_W), 255, np.uint8)
    y0 = max(0, y0)
    if keep0 is not None and keep0 > y0:
        sub[:keep0 - y0] = 255
    if keep1 is not None and keep1 < y1:
        sub[keep1 - y0:] = 255
    f = CELL_H / max(1, sub.shape[0])
    w = max(1, int(round(sub.shape[1] * f)))
    im = cv2.resize(sub, (w, CELL_H), interpolation=cv2.INTER_AREA)
    out = np.full((CELL_H, CELL_W), 255, np.uint8)
    if w >= CELL_W:
        out[:, :] = im[:, w - CELL_W:]
    else:
        out[:, CELL_W - w:] = im
    return out


def profile_rules(a, x0, x1, top, bottom, frac=0.5, contrast=0.3):
    """Column rules seen as dark columns of the page image between top and bottom: x where at
    least frac of the rows are ink and the darkness stands contrast above its neighbourhood
    (a broken or faint printed rule that the rule finder's long-fragment test misses, Armagh
    1891 p.16, whose right-hand rules the template then set 20-60 px off)."""
    import numpy as np
    top, bottom = max(0, int(top)), min(a.shape[0], int(bottom))
    x0, x1 = max(0, int(x0)), min(a.shape[1], int(x1))
    if bottom - top < 200 or x1 - x0 < 100:
        return []
    prof = (a[top:bottom, x0:x1] < 128).mean(axis=0)
    out = []
    for i in range(2, len(prof) - 2):
        v = prof[i]
        if v < frac or v < prof[i - 1] or v < prof[i + 1]:
            continue
        lo, hi = max(0, i - 20), min(len(prof), i + 21)
        if v - float(np.median(prof[lo:hi])) < contrast:
            continue
        x = x0 + i
        if out and x - out[-1][1] <= 6:
            if v > out[-1][0]:
                out[-1] = (v, x)
            continue
        out.append((v, x))
    return [x for _, x in out]


def snap_to_rules(xs, vr, top, bottom, reach=45, seen=None):
    """A column boundary the template placed where no rule was found, moved to the printed rule
    beside it (a page printed or scanned a little wider on one side puts the last columns'
    rules 20-40 px from where the template's single scale sets them, and cells cut there lose
    their right-hand digits): the nearest long rule (fragments over 40% of the block's height,
    clustered; or seen, rules found as dark image columns by profile_rules) within reach that
    is nearer this boundary than any other."""
    span = max(1, bottom - top)
    tot = {}
    for x, y0, y1 in vr:
        ov = min(y1, bottom) - max(y0, top)
        if ov > 0:
            k = next((c for c in tot if abs(c - x) <= 8), int(x))
            tot[k] = tot.get(k, 0) + ov
    rules = sorted(x for x, l in tot.items() if l >= 0.4 * span)
    for x in seen or []:
        if not any(abs(x - r) <= 8 for r in rules):
            rules.append(int(x))
    rules.sort()
    out = list(xs)
    for i, x in enumerate(xs):
        if not rules or min(abs(r - x) for r in rules) <= 6:
            continue
        r = min(rules, key=lambda r: abs(r - x))
        if abs(r - x) > reach or min(abs(r - y) for j, y in enumerate(xs) if j != i) < abs(r - x):
            continue
        lo = out[i - 1] if i > 0 else -1e9
        hi = xs[i + 1] if i + 1 < len(xs) else 1e9
        if lo + 20 < r < hi - 20:
            out[i] = int(r)
    return out


def loose_blocks(blocks, vr, template, H, min_matched=8):
    """Pages whose faint column rules print (or scan) broken: the frame finder sees too few long
    rules, so the template fits a wrong offset or covers a slice of the table. Every rule
    fragment counts here: fragments clustered by x, the template fitted to the clusters, and
    the table taken as the height of the fragments that fit. Used only when the blocks found
    cover less than half of that height, or fit the template at another offset."""
    import townland_census_ocr as O
    if not template or not vr:
        return blocks
    frags = sorted((int(x), int(y0), int(y1)) for x, y0, y1 in vr if y1 - y0 >= 0.03 * H)
    clusters = []
    for x, y0, y1 in frags:
        if clusters and x - clusters[-1]['x'] <= 8:
            c = clusters[-1]
            c['len'] += y1 - y0
            c['y0'], c['y1'] = min(c['y0'], y0), max(c['y1'], y1)
        else:
            clusters.append({'x': x, 'len': y1 - y0, 'y0': y0, 'y1': y1})
    clusters = [c for c in clusters if c['len'] >= 0.06 * H]
    if len(clusters) < min_matched:
        return blocks
    xs, matched = O.fit_columns([c['x'] for c in clusters], template)
    if matched < min_matched:
        return blocks
    used = [c for c in clusters if any(abs(c['x'] - x) <= 14 for x in xs)]
    top, bottom = min(c['y0'] for c in used), max(c['y1'] for c in used)
    if bottom - top < 0.3 * H:
        return blocks
    cover = sum(b['bottom'] - b['top'] for b in blocks)
    # one block (several are a summary or another table above the townlands) fitted elsewhere
    shifted = len(blocks) == 1 and abs(O.fit_columns(blocks[0]['rules'], template)[0][0] - xs[0]) > 40
    # the blocks found start well below the column rules that fit the template: the head of
    # the table lost (Londonderry 1891 p.19: Bovevagh's end and all of Carrick parish)
    head_lost = bool(blocks) and min(b['top'] for b in blocks) - top > 0.15 * (bottom - top)
    if cover >= 0.5 * (bottom - top) and not shifted and not head_lost:
        return blocks
    return [{'top': int(top), 'bottom': int(bottom), 'rules': [c['x'] for c in used], 'data_top': int(top),
             'hrules': [], 'loose': True}]


def page_grid(pdf, page_no, template, name_cols=1):
    """The page's blocks, rows (with labels and short rules) and number cell images."""
    import numpy as np
    import townland_census_ocr as O
    a, scale = O.render(pdf, page_no)
    a, skew = O.deskew(a)
    vr, hr = O.find_rules(a)
    H, W = a.shape
    bw, vert, hor = rule_masks(a)
    if speck_density(bw) > DITHERED:
        # a scan dithered grey all over (Armagh 1891): the specks cleared from the figures and
        # names (the rules are found on the page as scanned)
        grey = despeckle(a)
        ink = (grey < 160).astype(np.uint8)
        lab_grey = smooth_names(a)
    else:
        grey, ink = a.copy(), bw.copy()
        lab_grey = grey
    ink[vert > 0] = 0
    ink[hor > 0] = 0
    grey[(vert > 0) | (hor > 0)] = 255
    lab_grey[(vert > 0) | (hor > 0)] = 255
    blocks = loose_blocks(O.table_blocks(vr, hr, H), vr, template, H)
    out_blocks, cells, keys = [], [], []
    unit = None
    prev_bottom = 0
    for bi, blk in enumerate(blocks):
        seen = profile_rules(a, min(blk['rules']) - 60, max(blk['rules']) + 60,
                             blk['top'] + (blk['bottom'] - blk['top']) * 0.2, blk['bottom'] - 20)             if len(blk['rules']) >= 2 else []
        rules = sorted(set(blk['rules']) | {x for x in seen if not any(abs(x - r) <= 8 for r in blk['rules'])})
        xs, matched = O.fit_columns(rules, template) if template else (blk['rules'], 0)
        xs = snap_to_rules([int(x) for x in xs], vr, blk['top'], blk['bottom'], seen=seen)
        if xs[0] < 0 or xs[-1] > W or any(b <= a for a, b in zip(xs, xs[1:])):
            continue          # the template does not fit this block: not the townland table
        top, bottom = blk['top'], blk['bottom']
        first_num = min(name_cols, len(xs) - 1)
        if unit is None:
            unit = estimate_unit(ink, xs[first_num], xs[-1], top, bottom)
        # the column headings end at the lowest full-width rule in the block's upper part
        full = [h[0] for h in hr if h[2] - h[1] > (xs[-1] - xs[0]) * 0.5 and top - 20 <= h[0] <= bottom + 20]
        head = [y for y in full if top + 2 * unit < y < top + (bottom - top) * 0.45 and y < top + 32 * unit]
        data_top = int(max(head) + 4) if head else int(top)
        comps = digit_components(ink, xs[first_num] + 3, xs[-1] - 2, data_top, bottom, unit)
        xm = (xs[0] + xs[-1]) / 2
        slope = residual_slope(comps, xm, unit)
        bl = baselines(comps, unit, slope, xm)
        srules = short_rules(bw, xs, first_num, data_top, bottom)
        heading = ''
        if top - prev_bottom > unit * 0.8:
            heading = ' '.join(l[3] for l in ocr_lines(lab_grey[prev_bottom:top, :], 0, prev_bottom, 6))
        prev_bottom = bottom
        # labels: the name column(s) as text lines
        lx0, lx1 = xs[0] + 3, xs[first_num] - 2
        lines = ocr_lines(lab_grey[data_top:bottom, lx0:lx1], lx0, data_top, 6) if lx1 - lx0 > unit else []
        rows = []
        for b, n in bl:
            rows.append({'base': b, 'n': n, 'label': '', 'lines': [], 'kind_hint': 'figures'})
        for ln in lines:
            lb = line_baseline(ln, unit) - slope * ((ln[2] + lx1) / 2 - xm)
            best = min(rows, key=lambda r: abs(r['base'] - lb)) if rows else None
            if best is not None and abs(best['base'] - lb) <= unit * 0.55:
                best['lines'].append(ln)
            else:
                rows.append({'base': int(round(lb)), 'n': 0, 'label': '', 'lines': [ln], 'kind_hint': 'text'})
        rows.sort(key=lambda r: r['base'])
        prev_base = data_top
        fig = [r['base'] for r in rows if r['n'] >= 3]
        for ri, r in enumerate(rows):
            r['label'] = ' '.join(l[3] for l in sorted(r['lines'], key=lambda l: l[2]))
            r['label_conf'] = round(min([l[4] for l in r['lines']] or [-1]), 1)
            r['label_x'] = min([l[2] for l in r['lines']] or [-1])
            r['label_h'] = max([l[6] for l in r['lines']] or [0])
            r['words'] = [w for l in r['lines'] for w in l[5]]
            del r['lines']
            r['y0'], r['y1'] = int(r['base'] - TOP_U * unit), int(r['base'] + BOT_U * unit)
            # a short rule just above the row's figures (between the previous row and this one)
            def at(c, y):
                return y + slope * ((xs[c] + xs[c + 1]) / 2 - xm)
            lo = max(prev_base + 0.15 * unit, r['base'] - 2.6 * unit)
            hi = r['base'] - 0.9 * unit
            r['ruled'] = sum(1 for c, ys in srules.items() if any(at(c, lo) <= y <= at(c, hi) for y in ys))
            r['cells'] = {}
            if r['n']:
                for c in range(first_num, len(xs) - 1):
                    x0, x1 = xs[c] + 2, xs[c + 1] - 1
                    if x1 - x0 < unit * 0.6:
                        continue
                    y0, y1 = int(at(c, r['y0'])), int(at(c, r['y1']))
                    sub = ink[max(0, y0):y1, x0:x1]
                    nink = int(sub.sum())
                    r['cells'][str(c)] = {'ink': nink, 'i': len(cells)}
                    above = [b for b in fig if b < r['base'] - 0.5 * unit]
                    below = [b for b in fig if b > r['base'] + 0.5 * unit]
                    k0 = int(at(c, above[-1] + 0.12 * unit)) if above else None
                    k1 = int(at(c, below[0] - 1.05 * unit)) if below else None
                    cells.append(cell_image(grey, x0, x1, max(0, y0), min(H, y1), k0, k1))
                    keys.append((page_no, bi, ri, c))
                if r['n'] >= 3:
                    prev_base = r['base']
        out_blocks.append({'full_rules': full_rules(a, xs, first_num, top, bottom, slope, xm),
                           'bi': bi, 'xs': xs, 'matched': matched, 'slope': round(slope, 5), 'xm': xm, 'top': int(top), 'bottom': int(bottom),
                           'data_top': data_top, 'heading': heading, 'rows': rows})
    meta = {'page': page_no, 'pdf': pdf, 'skew': round(skew, 3), 'scale': round(scale, 3),
            'unit': unit or 30.0, 'width': W, 'height': H, 'blocks': out_blocks}
    arr = np.stack(cells) if cells else np.zeros((0, CELL_H, CELL_W), np.uint8)
    karr = np.array(keys, np.int32).reshape(-1, 4)
    return meta, arr, karr


def _work(args):
    pdf, page_no, template, name_cols, cache = args
    import numpy as np
    pj = os.path.join(cache, f'g{page_no:04d}.json')
    pn = os.path.join(cache, f'g{page_no:04d}.npz')
    if os.path.exists(pj) and os.path.exists(pn):
        return page_no, 'cached'
    meta, arr, keys = page_grid(pdf, page_no, template, name_cols)
    np.savez_compressed(pn, img=arr, key=keys)
    with open(pj, 'w', encoding='utf-8') as f:
        json.dump(meta, f)
    return page_no, sum(len(b['rows']) for b in meta['blocks'])


def borrowed_template(others, scale, ncols):
    """A column template for a volume whose own pages show no block with all ncols columns
    ruled (faint column rules on the scan, e.g. Wicklow 1911): the median boundary offsets, in
    PDF points, of other volumes of the same layout ([(template px, render scale)]), at this
    volume's render scale. None when there is none to borrow."""
    pts = [[x / s for x in t] for t, s in others if t and s and len(t) == ncols + 1]
    if not pts:
        return None
    out = []
    for i in range(ncols + 1):
        col = sorted(p[i] for p in pts)
        n = len(col)
        med = col[n // 2] if n % 2 else (col[n // 2 - 1] + col[n // 2]) / 2
        out.append(int(round(med * scale)))
    return out


def book_of(pdf):
    """The printed book a county volume was cut from: the leading catalogue number of the file
    name ('455' for the 1911 Leinster book), '' when there is none."""
    m = re.match(r'(\d+)[_-]', os.path.basename(pdf or ''))
    return m.group(1) if m else ''


def layout_templates(cache, pdf, ncols):
    """[(template px, render scale)] of the other volumes of this volume's layout year in the
    cache's parent folder (keys <County>-<year>-<part>), those cut from the same printed book
    when there are any."""
    import glob
    year = os.path.basename(cache.rstrip('/\\')).rsplit('-', 2)[-2]
    same, other = [], []
    for tp in glob.glob(os.path.join(os.path.dirname(cache.rstrip('/\\')), f'*-{year}-*', 'template.json')):
        d = os.path.dirname(tp)
        if os.path.normcase(os.path.abspath(d)) == os.path.normcase(os.path.abspath(cache)):
            continue
        with open(tp, encoding='utf-8') as f:
            t = json.load(f)
        g = sorted(glob.glob(os.path.join(d, 'g[0-9][0-9][0-9][0-9].json')))
        if not t.get('template') or t.get('ncols') != ncols or t.get('borrowed_from') or not g:
            continue
        with open(g[0], encoding='utf-8') as f:
            s = json.load(f).get('scale')
        (same if book_of(t.get('pdf')) == book_of(pdf) and book_of(pdf) else other).append((t['template'], s))
    return same or other


def grid_pages(pdf, pages, cache, ncols, jobs=10, log=None, note=None):
    """Cut every page into its grid (cached per page as g<NNNN>.json/.npz). The column template
    is the first pass's (template.json), fitted afresh when missing, and borrowed from the same
    layout's other volumes (borrowed_template) when the volume's own pages give none."""
    import pymupdf
    import townland_census_ocr as O
    os.makedirs(cache, exist_ok=True)
    tpath = os.path.join(cache, 'template.json')
    if os.path.exists(tpath):
        with open(tpath, encoding='utf-8') as f:
            meta = json.load(f)
        template = meta['template']
        if template is None and pages:
            # an empty template (the first pass's, copied in) borrows the layout's and keeps
            # it, so the volume is not cut again on every run (Carlow, Kilkenny, Dublin 1911)
            others = layout_templates(cache, pdf, ncols)
            template = borrowed_template(others, O.page_scale(pymupdf.open(pdf)[pages[0] - 1]), ncols)
            if template:
                meta.update({'template': template, 'borrowed_from': len(others)})
                with open(tpath, 'w', encoding='utf-8') as f:
                    json.dump(meta, f)
                if note:
                    note(f'empty column template: borrowed from {len(others)} volumes of the layout')
    else:
        got = O.pool_run(O._frame_work, [(pdf, p) for p in pages], jobs)
        frames = [v for k, v in sorted(got.items()) if isinstance(v, dict)]
        template = O.column_template([fr['blocks'] for fr in frames], ncols)
        meta = {'pdf': pdf, 'ncols': ncols, 'template': template,
                'frames': {fr['page']: [len(b['rules']) - 1 for b in fr['blocks']] for fr in frames}}
        if template is None and pages:
            others = layout_templates(cache, pdf, ncols)
            template = borrowed_template(others, O.page_scale(pymupdf.open(pdf)[pages[0] - 1]), ncols)
            meta.update({'template': template, 'borrowed_from': len(others)})
            if note:
                note(f'no block shows all {ncols} columns ruled: column template borrowed from {len(others)} volumes of the layout'
                    if template else f'no block shows all {ncols} columns ruled and no template to borrow')
        with open(tpath, 'w', encoding='utf-8') as f:
            json.dump(meta, f)
    return O.pool_run(_work, [(pdf, p, template, 1, cache) for p in pages], jobs, log)


def load_grid(cache):
    """[(meta, img array, key array)] of the gridded pages, in page order."""
    import glob
    import numpy as np
    out = []
    for js in sorted(glob.glob(os.path.join(cache, 'g[0-9][0-9][0-9][0-9].json'))):
        with open(js, encoding='utf-8') as f:
            meta = json.load(f)
        z = np.load(js[:-5] + '.npz')
        out.append((meta, z['img'], z['key']))
    return out


def main():
    import townland_census_ocr as O
    ap = argparse.ArgumentParser()
    ap.add_argument('--pdf', required=True)
    ap.add_argument('--pages', required=True)
    ap.add_argument('--cache', required=True)
    ap.add_argument('--ncols', type=int)
    ap.add_argument('--jobs', type=int, default=10)
    a = ap.parse_args()
    r = grid_pages(a.pdf, O.parse_pages(a.pages), a.cache, a.ncols, a.jobs)
    print(json.dumps(r), file=sys.stderr)


if __name__ == '__main__':
    main()
