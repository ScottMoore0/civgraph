#!/usr/bin/env python3
"""Read one printed townland table page (Census of Ireland county volumes, 1851-1911) into rows
and cells, caching the result (stream w23-townland-census, "Stage 4").

The page image is the scan embedded in the PDF, rendered at its own resolution (doubled for the
1,200-pixel Southampton scans). It is deskewed on its vertical rules; the rules then give the
columns and the white gaps between printed lines give the rows. Each cell is read two ways:

- Tesseract on each column strip (whitelisted to digits for the number columns), at half and at
  full resolution;
- its glyphs: the connected components of the cell, kept as 18 x 24 bitmaps, which the volume's
  own digit classifier (townland_census_glyphs.py) reads once it has been trained on the cells
  whose rows add up.

Output: <cache>/<key>/p<NNN>.json (rows, cells, readings) and p<NNN>.npz (glyph bitmaps).
Usage: python townland_census_ocr.py PDF PAGE[-PAGE] --cache DIR [--jobs N] [--force]
Tesseract: TESSERACT env var, else Tesseract-OCR/tesseract.exe under %ProgramFiles%, else on PATH.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from concurrent.futures import ProcessPoolExecutor

GLYPH_W, GLYPH_H = 18, 24
DIGITS = '-c tessedit_char_whitelist=0123456789,.'


def tesseract_cmd():
    pf = os.environ.get('ProgramFiles')
    for c in (os.environ.get('TESSERACT'), pf and os.path.join(pf, 'Tesseract-OCR', 'tesseract.exe'),
              shutil.which('tesseract')):
        if c and os.path.exists(c):
            return c
    raise SystemExit('tesseract not found (set TESSERACT)')


def page_scale(page):
    """Pixels per PDF point at which a page is rendered: the scan's own resolution (x2 below
    2,000 px wide)."""
    widths = [im[2] for im in page.get_images()] or [int(page.rect.width * 400 / 72)]
    scale = max(widths) / page.rect.width
    if max(widths) < 2000:
        scale *= 2
    return scale


def render(pdf, page_no):
    """Grey page image at the scan's own resolution (x2 below 2,000 px wide), and the scale."""
    import numpy as np
    import pymupdf
    doc = pymupdf.open(pdf)
    page = doc[page_no - 1]
    scale = page_scale(page)
    pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), colorspace=pymupdf.csGRAY)
    a = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.stride)[:, :pix.width].copy()
    return a, scale


def _groups(idx, gap):
    out = []
    for x in idx:
        x = int(x)
        if out and x - out[-1][-1] <= gap:
            out[-1].append(x)
        else:
            out.append([x])
    return out


def vertical_mask(bw, length):
    import cv2
    return cv2.morphologyEx(bw, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, length)))


def deskew(a):
    """Rotate so the long vertical rules stand upright; returns (image, degrees)."""
    import cv2
    import numpy as np
    H, W = a.shape
    bw = (a < 160).astype(np.uint8)
    vert = vertical_mask(bw, max(40, H // 80))
    n, lab, st, _ = cv2.connectedComponentsWithStats(vert)
    slopes = []
    for i in range(1, n):
        x, y, w, h, _ = st[i]
        if h > H / 8:
            ys, xs = np.where(lab[y:y + h, x:x + w] == i)
            if len(ys) > 50:
                slopes.append((h, float(np.polyfit(ys, xs, 1)[0])))
    if not slopes:
        return a, 0.0
    slopes.sort(reverse=True)
    m = float(np.median([s for _, s in slopes[:12]]))
    ang = float(np.degrees(np.arctan(m)))
    if abs(ang) < 0.02:
        return a, 0.0
    best = None
    for sign in (1, -1):
        M = cv2.getRotationMatrix2D((W / 2, H / 2), sign * ang, 1.0)
        r = cv2.warpAffine(a, M, (W, H), flags=cv2.INTER_LINEAR, borderValue=255)
        prof = vertical_mask((r < 160).astype(np.uint8), max(40, H // 80)).sum(axis=0)
        score = float(np.sort(prof)[-20:].sum())
        if best is None or score > best[0]:
            best = (score, r, sign * ang)
    return best[1], best[2]


def find_rules(a):
    """Vertical rule segments [(x, y0, y1)] and long horizontal rules [(y, x0, x1)] of a
    deskewed page."""
    import cv2
    import numpy as np
    H, W = a.shape
    bw = (a < 160).astype(np.uint8)
    vert = vertical_mask(bw, max(40, H // 80))
    prof = vert.sum(axis=0)
    vr = []
    for g in _groups(np.where(prof > H * 0.02)[0], max(4, W // 600)):
        cols = vert[:, g[0]:g[-1] + 1].max(axis=1)
        x = int(round(sum(prof[x] * x for x in g) / max(1, sum(prof[x] for x in g))))
        for run in _groups(np.where(cols > 0)[0], max(30, H // 60)):   # one rule per table block
            if run[-1] - run[0] > H * 0.04:
                vr.append((x, int(run[0]), int(run[-1])))
    hor = cv2.morphologyEx(bw, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(60, W // 25), 1)))
    hp = hor.sum(axis=1)
    hr = []
    for g in _groups(np.where(hp > W * 0.08)[0], 4):
        rows = hor[g[0]:g[-1] + 1].max(axis=0)
        xs = np.where(rows > 0)[0]
        hr.append((int(np.mean(g)), int(xs.min()), int(xs.max())))
    return vr, hr


def table_blocks(vr, hr, H):
    """Table blocks on the page: runs of height where at least five vertical rules stand. Each
    block: {'top', 'bottom', 'rules': [x...], 'data_top'}."""
    import numpy as np
    if not vr:
        return []
    dens = np.zeros(H + 1, np.int32)
    for x, y0, y1 in vr:
        dens[y0:y1 + 1] += 1
    blocks = []
    for g in _groups(np.where(dens >= 5)[0], 40):
        top, bottom = g[0], g[-1]
        if bottom - top < H * 0.06:
            continue
        rules = sorted({x for x, y0, y1 in vr if min(y1, bottom) - max(y0, top) > (bottom - top) * 0.5})
        merged = []
        for x in rules:
            if merged and x - merged[-1] < 25:
                continue
            merged.append(x)
        if len(merged) < 4:
            continue
        left, right = merged[0], merged[-1]
        full = [h[0] for h in hr if h[2] - h[1] > (right - left) * 0.5 and top - 20 <= h[0] <= bottom + 20]
        head = [y for y in full if top + 40 < y < top + (bottom - top) * 0.45 and y < top + 900]
        blocks.append({'top': int(top), 'bottom': int(bottom), 'rules': [int(x) for x in merged],
                       'data_top': int(max(head) + 6) if head else int(top), 'hrules': [int(y) for y in full]})
    return blocks


def fit_columns(rules, template, tol=14):
    """Fit a volume's column template (boundary offsets from the left border) to a block's
    detected rules: the best shift and scale; a boundary takes its detected rule where one lies
    within tol pixels, else the template's position. Returns (boundaries, matched count)."""
    if not template or not rules:
        return list(rules), 0
    best = None
    for d in rules:
        for t in template:
            sft = d - t
            m = [(t, min(rules, key=lambda r: abs(r - (t + sft)))) for t in template]
            pairs = [(t, r) for t, r in m if abs(r - (t + sft)) <= tol]
            if len(pairs) < 2:
                continue
            # least squares r = a*t + b on the matched pairs
            n = len(pairs)
            st = sum(t for t, _ in pairs); sr = sum(r for _, r in pairs)
            stt = sum(t * t for t, _ in pairs); str_ = sum(t * r for t, r in pairs)
            den = n * stt - st * st
            a_ = (n * str_ - st * sr) / den if den else 1.0
            if not 0.97 < a_ < 1.03:
                a_ = 1.0
            b_ = (sr - a_ * st) / n
            got = _fit_score(rules, template, a_, b_, tol)
            if best is None or got[0] > best[0]:
                best = got
    if len(rules) >= 2 and template[-1] > template[0]:
        # the block's outer rules on the template's: where only the borders and a few faint
        # column rules were found, the shift-first search can lock onto a wrong offset
        a_ = (rules[-1] - rules[0]) / (template[-1] - template[0])
        if 0.97 < a_ < 1.03:
            got = _fit_score(rules, template, a_, rules[0] - a_ * template[0], tol)
            if best is None or got[0] > best[0]:
                best = got
    if len(rules) == len(template) and all(b > a for a, b in zip(template, template[1:])):
        # every column ruled, the page printed or scanned a few per cent smaller or larger than
        # the template allows (Antrim 1911 p.44, 0.96): the rules themselves, when each column's
        # width keeps the template's proportion
        ratios = [(rules[i + 1] - rules[i]) / (template[i + 1] - template[i]) for i in range(len(template) - 1)]
        if min(ratios) > 0 and max(ratios) / min(ratios) < 1.15 and 0.9 < sum(ratios) / len(ratios) < 1.1:
            got = ((len(template), 0), [int(r) for r in rules])
            if best is None or got[0] > best[0]:
                best = got
    if best is None:
        return list(rules), 0
    return best[1], best[0][0]


def _fit_score(rules, template, a_, b_, tol):
    """((matched, -error), boundaries) of the template at scale a_ and shift b_."""
    pred = [a_ * t + b_ for t in template]
    if pred[0] < rules[0] - 3 * tol or pred[-1] > rules[-1] + 3 * tol:
        # the table reaching past the outermost rule found: a fit a whole column off (column
        # widths alike, Tyrone 1891 p.46), not the table
        return (0, float('-inf')), [int(round(p)) for p in pred]
    match = [min(rules, key=lambda r: abs(r - p)) for p in pred]
    ok = [abs(r - p) <= tol for r, p in zip(match, pred)]
    err = sum(abs(r - p) for r, p, o in zip(match, pred, ok) if o)
    return (sum(ok), -err), [int(r) if o else int(round(p)) for r, p, o in zip(match, pred, ok)]


def column_template(blocks_by_page, ncols):
    """Boundary offsets of the blocks that show exactly ncols columns (median widths)."""
    import numpy as np
    widths = []
    for blocks in blocks_by_page:
        for b in blocks:
            r = b['rules']
            if len(r) == ncols + 1:
                widths.append([r[i + 1] - r[i] for i in range(ncols)])
    if not widths:
        return None
    med = np.median(np.array(widths), axis=0)
    out = [0]
    for w in med:
        out.append(int(round(out[-1] + w)))
    return out


def clean(a, frame):
    """Binary ink without the rules (1 = ink)."""
    import cv2
    import numpy as np
    H, W = a.shape
    bw = (a < 160).astype(np.uint8)
    vert = cv2.dilate(vertical_mask(bw, max(40, H // 80)), np.ones((3, 5), np.uint8))
    hor = cv2.morphologyEx(bw, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(60, W // 30), 1)))
    hor = cv2.dilate(hor, np.ones((5, 3), np.uint8))
    out = bw.copy()
    out[vert > 0] = 0
    out[hor > 0] = 0
    return out


def row_bands(ink, frame, unit):
    """Printed lines as (y0, y1) bands between the first data row and the table's foot."""
    import numpy as np
    xs = frame['xs']
    y0, y1 = frame['data_top'], frame['bottom']
    pad = max(4, int(unit * 0.25))
    prof = np.zeros(y1 - y0, np.int64)
    for c in range(len(xs) - 1):   # column interiors only: no rule residue
        if xs[c + 1] - xs[c] > 2 * pad + 4:
            prof += ink[y0:y1, xs[c] + pad:xs[c + 1] - pad].sum(axis=1).astype(np.int64)
    thr = max(3.0, 0.06 * float(np.percentile(prof, 90)))
    on = np.where(prof > thr)[0]
    bands = [(g[0] + y0, g[-1] + y0 + 1) for g in _groups(on, 1)]
    bands = [b for b in bands if b[1] - b[0] >= unit * 0.35]
    if not bands:
        return []
    med = float(np.median([b[1] - b[0] for b in bands]))
    out = []
    for b in bands:
        h = b[1] - b[0]
        if h > med * 1.75:
            seg = prof[b[0] - y0:b[1] - y0]
            k = int(round(h / med))
            cuts = [b[0]]
            for i in range(1, k):
                c = int(b[0] + h * i / k)
                lo, hi = c - int(med * 0.3) - b[0], c + int(med * 0.3) - b[0]
                lo, hi = max(1, lo), min(len(seg) - 1, hi)
                cuts.append(b[0] + lo + int(np.argmin(seg[lo:hi])) if hi > lo else c)
            cuts.append(b[1])
            out.extend((cuts[i], cuts[i + 1]) for i in range(k))
        else:
            out.append(b)
    return out


def cell_glyphs(ink, y0, y1, x0, x1, unit):
    """Glyphs of one cell, left to right: (kind, x0, x1, y0, y1, bitmap or None).
    kind: 'd' digit-sized, '.' or ',' small marks, '-' dash, '?' other."""
    import cv2
    import numpy as np
    sub = cv2.morphologyEx(ink[y0:y1, x0:x1], cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(sub, connectivity=8)
    comps = []
    for i in range(1, n):
        x, y, w, h, area = st[i]
        if area < max(6, unit * unit * 0.004):
            continue
        if w < unit * 0.16 and h > unit * 0.5:   # rule residue, not a glyph
            continue
        comps.append([x, x + w, y, y + h, [i]])
    comps.sort()
    merged = []
    for c in comps:   # a broken glyph: two parts over the same x range
        if merged:
            p = merged[-1]
            ov = min(p[1], c[1]) - max(p[0], c[0])
            yov = min(p[3], c[3]) - max(p[2], c[2])
            stacked = yov < 0.3 * min(p[3] - p[2], c[3] - c[2]) and ov > -0.25 * unit
            if ov > 0.4 * min(p[1] - p[0], c[1] - c[0]) or stacked:
                p[0], p[1], p[2], p[3] = min(p[0], c[0]), max(p[1], c[1]), min(p[2], c[2]), max(p[3], c[3])
                p[4] += c[4]
                continue
        merged.append(c)
    out = []
    for x0c, x1c, y0c, y1c, ids in merged:
        w, h = x1c - x0c, y1c - y0c
        if h >= unit * 0.55:
            mask = np.isin(lab[y0c:y1c, x0c:x1c], ids).astype(np.uint8)
            k = max(1, int(round(w / (unit * 0.62)))) if w > unit * 0.95 else 1
            for j in range(k):   # touching digits: equal slices
                a_, b_ = int(w * j / k), int(w * (j + 1) / k)
                piece = mask[:, a_:b_]
                out.append(('d', x0 + x0c + a_, x0 + x0c + b_, y0 + y0c, y0 + y1c, glyph_bitmap(piece)))
        elif w > unit * 0.35 and h < unit * 0.3:
            out.append(('-', x0 + x0c, x0 + x1c, y0 + y0c, y0 + y1c, None))
        elif h < unit * 0.45 and w < unit * 0.45:
            kind = ',' if h > w * 1.4 else '.'
            out.append((kind, x0 + x0c, x0 + x1c, y0 + y0c, y0 + y1c, None))
        else:
            out.append(('?', x0 + x0c, x0 + x1c, y0 + y0c, y0 + y1c, None))
    return out


def glyph_bitmap(mask):
    """A glyph as an 18 x 24 grey bitmap, its height filling the box and its width centred."""
    import cv2
    import numpy as np
    h, w = mask.shape
    side = max(h, int(w * GLYPH_H / GLYPH_W) + 1)
    box = np.zeros((side, int(side * GLYPH_W / GLYPH_H) + 1), np.uint8)
    ox = (box.shape[1] - w) // 2
    oy = (side - h) // 2
    box[oy:oy + h, max(0, ox):max(0, ox) + w] = mask[:, :box.shape[1] - max(0, ox)] * 255
    return cv2.resize(box, (GLYPH_W, GLYPH_H), interpolation=cv2.INTER_AREA)


def ocr_strip(img, cfg, y_off, x_off, fx):
    """Tesseract words of an image strip: (x0, x1, yc, text, conf) in page coordinates."""
    import cv2
    import pytesseract
    pytesseract.pytesseract.tesseract_cmd = tesseract_cmd()
    im = cv2.resize(img, None, fx=fx, fy=fx, interpolation=cv2.INTER_AREA) if fx != 1 else img
    im = cv2.copyMakeBorder(im, 16, 16, 16, 16, cv2.BORDER_CONSTANT, value=255)
    d = pytesseract.image_to_data(im, config=cfg, output_type=pytesseract.Output.DICT)
    out = []
    for j, t in enumerate(d['text']):
        t = t.strip()
        if not t:
            continue
        x0 = (d['left'][j] - 16) / fx + x_off
        x1 = x0 + d['width'][j] / fx
        yc = (d['top'][j] - 16 + d['height'][j] / 2) / fx + y_off
        top = (d['top'][j] - 16) / fx + y_off
        out.append((round(x0), round(x1), round(yc), t, float(d['conf'][j]), round(top)))
    return out


def page_frame(pdf, page_no):
    """Phase A: the page's table blocks and their detected rules (cheap; no OCR)."""
    a, scale = render(pdf, page_no)
    a, skew = deskew(a)
    vr, hr = find_rules(a)
    H, W = a.shape
    return {'page': page_no, 'skew': round(skew, 3), 'width': W, 'height': H,
            'blocks': table_blocks(vr, hr, H)}


def read_page(pdf, page_no, template=None, name_cols=1, passes=('h', 'f')):
    """Phase B: the page as table blocks of rows of cells, each block with the text printed
    above it (a page or barony heading). Columns 0 .. name_cols-1 are text, the rest numbers."""
    import cv2
    import numpy as np
    a, scale = render(pdf, page_no)
    a, skew = deskew(a)
    vr, hr = find_rules(a)
    H, W = a.shape
    blocks = table_blocks(vr, hr, H)
    ink = clean(a, None)
    grey = (255 - ink * 255).astype(np.uint8)
    glyphs = []
    out_blocks = []
    prev = 0
    unit = None
    for blk in blocks:
        xs, matched = fit_columns(blk['rules'], template) if template else (blk['rules'], 0)
        frame = {'xs': xs, 'data_top': blk['data_top'], 'bottom': blk['bottom']}
        if unit is None:
            sub = ink[blk['data_top']:blk['bottom'], xs[min(name_cols, len(xs) - 1)]:xs[-1]]
            n, _, st, _ = cv2.connectedComponentsWithStats(sub)
            hs = sorted(int(st[i][3]) for i in range(1, n) if st[i][3] > 8 and st[i][4] > 30)
            unit = float(np.median(hs[len(hs) // 3:])) if hs else 30.0
        heading = ''
        if blk['top'] - prev > unit * 0.8:
            words = ocr_strip(grey[prev:blk['top'], :], '--psm 6', prev, 0, 0.5)
            heading = ' '.join(w[3] for w in words)
        head_rows = ''
        if blk['data_top'] - blk['top'] > unit:
            region = grey[blk['top']:blk['data_top'], xs[0]:xs[min(1, len(xs) - 1)]]
            head_rows = ' '.join(w[3] for w in ocr_strip(region, '--psm 6', blk['top'], xs[0], 0.5))
        rows = read_rows(ink, grey, frame, unit, name_cols, passes, glyphs)
        out_blocks.append({'heading': heading, 'header': head_rows, 'xs': [int(x) for x in xs],
                           'rules': blk['rules'], 'matched': matched, 'top': blk['top'],
                           'bottom': blk['bottom'], 'data_top': blk['data_top'], 'rows': rows})
        prev = blk['bottom']
    meta = {'page': page_no, 'skew': round(skew, 3), 'scale': round(scale, 3), 'unit': unit,
            'width': W, 'height': H, 'blocks': out_blocks}
    arr = np.stack(glyphs) if glyphs else np.zeros((0, GLYPH_H, GLYPH_W), np.uint8)
    return meta, arr


def read_rows(ink, grey, frame, unit, name_cols, passes, glyphs):
    """Rows of one table block: each band's cells with their Tesseract readings ('h' at half
    resolution, 'f' at full) and, for number columns, the glyph sequence ('g')."""
    xs = frame['xs']
    bands = row_bands(ink, frame, unit)
    words = {}
    y0, y1 = frame['data_top'], frame['bottom']
    for c in range(len(xs) - 1):
        x0, x1 = xs[c] + 4, xs[c + 1] - 3
        if x1 - x0 < unit * 0.6:
            continue
        strip = grey[y0:y1, x0:x1]
        cfg = '--psm 6' if c < name_cols else '--psm 6 ' + DIGITS
        for p in passes:
            ws = ocr_strip(strip, cfg, y0, x0, 0.5 if p == 'h' else 1.0)
            words.setdefault(c, {})[p] = ws
    bands = word_bands(words, bands, unit, name_cols)
    rows = []
    for (b0, b1) in bands:
        row = {'y0': int(b0), 'y1': int(b1), 'cells': {}}
        for c in range(len(xs) - 1):
            cell = {}
            for p, ws in words.get(c, {}).items():
                t = ' '.join(w[3] for w in ws if b0 - 2 <= w[2] <= b1 + 2)
                if t:
                    cell[p] = t
            if c >= name_cols:
                gl = cell_glyphs(ink, b0, b1, xs[c] + 3, xs[c + 1] - 2, unit)
                if gl:
                    seq = []
                    for g in gl:
                        if g[0] == 'd':
                            seq.append(['d', int(g[1]), int(g[2]), len(glyphs)])
                            glyphs.append(g[5])
                        else:
                            seq.append([g[0], int(g[1]), int(g[2]), -1])
                    cell['g'] = seq
            if cell:
                row['cells'][str(c)] = cell
        if row['cells']:
            rows.append(row)
    return rows


def _clusters(ys, gap, span):
    """1-D clusters of sorted heights: a gap over `gap` starts a new one, and a cluster taller
    than `span` is split at its widest gap (two rows chained by stray words)."""
    out = []
    for y in sorted(ys):
        if out and y - out[-1][-1] <= gap:
            out[-1].append(y)
        else:
            out.append([y])

    def split(c):
        if len(c) < 3 or c[-1] - c[0] <= span:
            return [c]
        gaps = [(c[i + 1] - c[i], i) for i in range(len(c) - 1)]
        _, i = max(gaps)
        return split(c[:i + 1]) + split(c[i + 1:])
    return [p for c in out for p in split(c)]


def word_bands(words, ink_bands, unit, name_cols=1):
    """Printed rows from the heights of the words read. Numbers in a printed row stand on one
    line, so the rows are first the clusters of the number words (both passes, every number
    column); label words then join the row they stand beside, and labels with no number
    beside them (headings) make rows of their own. A row's band runs halfway to its
    neighbours (at most 0.75 glyph heights either side). Ink bands no word falls in are kept."""
    num, lab = [], []
    for c, ps in words.items():
        for ws in ps.values():
            for w in ws:
                if c >= name_cols and sum(ch.isdigit() for ch in w[3]) >= 1:
                    num.append(w[2])
                elif c < name_cols and sum(ch.isalpha() for ch in w[3]) >= 2:
                    lab.append(w[2])
    cl = [c for c in _clusters(num, unit * 0.35, unit * 1.1) if len(c) >= 2]
    cents = [sorted(c)[len(c) // 2] for c in cl]
    lone = [y for y in lab if not any(abs(y - c) <= unit * 0.8 for c in cents)]
    cents += [sorted(c)[len(c) // 2] for c in _clusters(lone, unit * 0.35, unit * 0.8) if len(c) >= 2]
    cents.sort()
    bands = []
    for i, c in enumerate(cents):
        lo = c - unit * 0.75 if i == 0 else max(c - unit * 0.75, (cents[i - 1] + c) / 2)
        hi = c + unit * 0.75 if i == len(cents) - 1 else min(c + unit * 0.75, (cents[i + 1] + c) / 2)
        bands.append((int(lo), int(hi)))
    for b0, b1 in ink_bands:
        if not any(min(b1, x1) - max(b0, x0) > 0 for x0, x1 in bands):
            bands.append((b0, b1))
    return sorted(bands)


def split_bands(bands, words, name_cols, unit):
    """Split a band holding two printed rows (set closer than usual) where the number words
    read in it stand at two heights."""
    out = []
    for b0, b1 in bands:
        ys = sorted(w[2] for c, ps in words.items() if c >= name_cols
                    for ws in ps.values() for w in ws if b0 - 2 <= w[2] <= b1 + 2 and any(ch.isdigit() for ch in w[3]))
        groups = []
        for y in ys:
            if groups and y - groups[-1][-1] <= unit * 0.45:
                groups[-1].append(y)
            else:
                groups.append([y])
        groups = [g for g in groups if len(g) >= 2]
        if len(groups) >= 2 and (b1 - b0) > unit * 1.4:
            cents = [sum(g) / len(g) for g in groups]
            cuts = [b0] + [int((cents[i] + cents[i + 1]) / 2) for i in range(len(cents) - 1)] + [b1]
            out.extend((cuts[i], cuts[i + 1]) for i in range(len(cuts) - 1))
        else:
            out.append((b0, b1))
    return out


def page_paths(cache, page_no):
    return os.path.join(cache, f'p{page_no:04d}.json'), os.path.join(cache, f'p{page_no:04d}.npz')


def _frame_work(args):
    pdf, page_no = args
    return page_no, page_frame(pdf, page_no)


def _work(args):
    pdf, page_no, cache, template, name_cols, force = args
    import numpy as np
    js, npz = page_paths(cache, page_no)
    if os.path.exists(js) and os.path.exists(npz) and not force:
        return page_no, 'cached'
    meta, arr = read_page(pdf, page_no, template, name_cols)
    meta['pdf'] = pdf
    np.savez_compressed(npz, g=arr)
    with open(js, 'w', encoding='utf-8') as f:
        json.dump(meta, f)
    return page_no, sum(len(b['rows']) for b in meta['blocks'])


def read_pages(pdf, pages, cache, ncols=None, name_cols=1, jobs=8, force=False, log=None):
    """Read pages into the cache: frames first (to fit one column template for the volume),
    then the rows. Returns {page: rows or 'cached'}."""
    os.makedirs(cache, exist_ok=True)
    tpath = os.path.join(cache, 'template.json')
    if os.path.exists(tpath) and not force:
        with open(tpath, encoding='utf-8') as f:
            tinfo = json.load(f)
    else:
        got = pool_run(_frame_work, [(pdf, p) for p in pages], jobs)
        frames = [v for k, v in sorted(got.items()) if isinstance(v, dict)]
        template = column_template([fr['blocks'] for fr in frames], ncols) if ncols else None
        tinfo = {'pdf': pdf, 'ncols': ncols, 'template': template,
                 'frames': {fr['page']: [len(b['rules']) - 1 for b in fr['blocks']] for fr in frames}}
        with open(tpath, 'w', encoding='utf-8') as f:
            json.dump(tinfo, f)
    todo = [(pdf, p, cache, tinfo['template'], name_cols, force) for p in pages]
    return pool_run(_work, todo, jobs, log)


def pool_run(fn, todo, jobs, log=None, attempts=3):
    """Run fn over todo in worker processes; a worker that dies takes only its own item down
    (the rest are retried in a fresh pool). Returns {key: value} of fn's (key, value)."""
    from concurrent.futures import as_completed
    from concurrent.futures.process import BrokenProcessPool
    done = {}
    left = list(todo)
    for _ in range(attempts):
        if not left:
            break
        failed = []
        try:
            with ProcessPoolExecutor(jobs) as ex:
                futs = {ex.submit(fn, t): t for t in left}
                for fu in as_completed(futs):
                    try:
                        k, v = fu.result()
                        done[k] = v
                        if log:
                            log(f'  {k}: {v}')
                    except BrokenProcessPool:
                        failed.append(futs[fu])
                    except Exception as e:  # one bad page
                        done[futs[fu][1]] = f'error: {e}'
        except BrokenProcessPool:
            pass
        left = [t for t in left if t[1] not in done]
        jobs = max(2, jobs // 2)
    for t in left:
        done[t[1]] = 'error: worker died'
    return done


REREAD_VARIANTS = (('s10', 1.0, 0), ('s06', 0.6, 0), ('t08', 0.8, 1), ('s14', 1.4, 0))


def reread_page(cache, page_no, rows_y0, name_cols=1):
    """Read again, cell by cell, the number cells of the given rows (by their y0): each cell is
    cropped, the crops stacked with white space between them, and the stack read with
    Tesseract at four settings (scales 1.0, 0.6, 1.4 and 0.8 with thickened strokes). Writes
    p<NNN>.reread.json {"y0:col": [readings]} beside the page cache, merged with any earlier."""
    import cv2
    import numpy as np
    import pytesseract
    pytesseract.pytesseract.tesseract_cmd = tesseract_cmd()
    js, _ = page_paths(cache, page_no)
    with open(js, encoding='utf-8') as f:
        meta = json.load(f)
    a, _ = render(meta['pdf'], page_no)
    a, _ = deskew(a)
    ink = clean(a, None)
    unit = meta.get('unit') or 30.0
    want = set(rows_y0)
    crops, keys = [], []
    for blk in meta['blocks']:
        xs = blk['xs']
        for row in blk['rows']:
            if row['y0'] not in want:
                continue
            for c in range(name_cols, len(xs) - 1):
                x0, x1 = xs[c] + 4, xs[c + 1] - 3
                if x1 - x0 < unit * 0.6:
                    continue
                y0, y1 = max(0, row['y0'] - 3), row['y1'] + 3
                cell = ink[y0:y1, x0:x1]
                if cell.sum() < 15:
                    continue
                crops.append(cell)
                keys.append(f"{row['y0']}:{c}")
    out = {}
    rp = js[:-5] + '.reread.json'
    if os.path.exists(rp):
        with open(rp, encoding='utf-8') as f:
            out = json.load(f)
    if not crops:
        return 0
    W = max(c.shape[1] for c in crops) + 40
    gap = int(unit * 1.2)
    for name, scale, thick in REREAD_VARIANTS:
      for c0 in range(0, len(crops), 40):
        chunk, ckeys = crops[c0:c0 + 40], keys[c0:c0 + 40]
        parts, spans, y = [], [], 0
        for cell in chunk:
            im = cell.copy()
            if thick:
                im = cv2.dilate(im, np.ones((2, 2), np.uint8))
            pad = np.zeros((im.shape[0], W), np.uint8)
            pad[:, W - 20 - im.shape[1]:W - 20] = im
            parts.append(pad)
            parts.append(np.zeros((gap, W), np.uint8))
            spans.append((y, y + im.shape[0]))
            y += im.shape[0] + gap
        stack = (255 - np.vstack(parts) * 255).astype(np.uint8)
        words = ocr_strip(stack, '--psm 6 ' + DIGITS, 0, 0, scale)
        texts = [[] for _ in chunk]
        for w in words:
            for i, (s0, s1) in enumerate(spans):
                if s0 - gap * 0.4 <= w[2] <= s1 + gap * 0.4:
                    texts[i].append(w[3])
                    break
        for k, t in zip(ckeys, texts):
            lst = out.setdefault(k, [])
            if len(lst) < 8:
                lst.append(' '.join(t))
    with open(rp, 'w', encoding='utf-8') as f:
        json.dump(out, f)
    return len(crops)


def _reread_work(args):
    cache, page_no, ys, name_cols = args
    return page_no, reread_page(cache, page_no, ys, name_cols)


def reread_pages(cache, targets, name_cols=1, jobs=8):
    """targets {page: [row y0, ...]} -> cells read per page."""
    todo = [(cache, p, ys, name_cols) for p, ys in sorted(targets.items()) if ys]
    res = pool_run(_reread_work, todo, jobs)
    return {k: v for k, v in res.items() if isinstance(v, int)}


def parse_pages(spec):
    out = []
    for part in str(spec).split(','):
        if '-' in part:
            a, b = part.split('-')
            out.extend(range(int(a), int(b) + 1))
        elif part:
            out.append(int(part))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('pdf')
    ap.add_argument('pages')
    ap.add_argument('--cache', required=True)
    ap.add_argument('--name-cols', type=int, default=1)
    ap.add_argument('--ncols', type=int, help='columns of the layout (fits the template)')
    ap.add_argument('--jobs', type=int, default=8)
    ap.add_argument('--force', action='store_true')
    a = ap.parse_args()
    r = read_pages(a.pdf, parse_pages(a.pages), a.cache, a.ncols, a.name_cols, a.jobs, a.force)
    print(json.dumps(r), file=sys.stderr)


if __name__ == '__main__':
    main()
