#!/usr/bin/env python3
"""A volume's own digit reader (stream w23-townland-census): a nearest-neighbour classifier over
the 18 x 24 glyph bitmaps that townland_census_ocr.py keeps for every number cell.

It is trained on the cells both Tesseract passes read alike and whose glyph count equals the
number of digits read (each glyph then carries its digit), at most 600 glyphs per digit, and it
reads every cell's glyphs into a string with a confidence per digit. The typeface is the same
throughout a volume, so these readings fail differently from Tesseract's; the parser treats
them as a third pass ('g').

Usage (debug): python townland_census_glyphs.py --cache DIR
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import re
import sys

PER_CLASS = 600
K = 7


def load_cache(cache):
    """[(meta, glyph array)] for every cached page, in page order."""
    import numpy as np
    out = []
    for js in sorted(glob.glob(os.path.join(cache, 'p*.json'))):
        if not re.fullmatch(r'p\d{4}\.json', os.path.basename(js)):
            continue
        with open(js, encoding='utf-8') as f:
            meta = json.load(f)
        npz = js[:-5] + '.npz'
        arr = np.load(npz)['g'] if os.path.exists(npz) else np.zeros((0, 24, 18), np.uint8)
        out.append((meta, arr))
    return out


def digit_glyphs(cell):
    return [g for g in cell.get('g', []) if g[0] == 'd']


def training_set(pages, name_cols=1, extra=None):
    """Labelled glyphs: (features, labels). `extra` adds {(page, glyph index): digit} labels
    (from rows the parser has validated)."""
    import numpy as np
    X, y = [], []
    for meta, arr in pages:
        for blk in meta.get('blocks', []):
            for row in blk['rows']:
                for c, cell in row['cells'].items():
                    if int(c) < name_cols:
                        continue
                    h, f = cell.get('h'), cell.get('f')
                    if not h or h != f or not re.fullmatch(r'\d{1,3}(?:,\d{3})*|\d+', h):
                        continue
                    digits = h.replace(',', '')
                    gl = digit_glyphs(cell)
                    if len(gl) != len(digits):
                        continue
                    for g, d in zip(gl, digits):
                        X.append(arr[g[3]])
                        y.append(int(d))
        if extra:
            for (pg, gi), d in extra.items():
                if pg == meta['page'] and gi < len(arr):
                    X.append(arr[gi])
                    y.append(int(d))
    if not X:
        return None, None
    X = np.stack(X).astype(np.float32).reshape(len(X), -1)
    y = np.array(y)
    rng = np.random.default_rng(7)
    keep = []
    for d in range(10):
        idx = np.where(y == d)[0]
        if len(idx) > PER_CLASS:
            idx = rng.choice(idx, PER_CLASS, replace=False)
        keep.extend(idx.tolist())
    keep = np.array(sorted(keep))
    return normalise(X[keep]), y[keep]


def normalise(X):
    import numpy as np
    X = X - X.mean(axis=1, keepdims=True)
    n = np.linalg.norm(X, axis=1, keepdims=True)
    n[n == 0] = 1
    return X / n


def classify(Xtr, ytr, glyphs):
    """(digit, confidence 0..1, second digit) for each glyph bitmap."""
    import numpy as np
    if Xtr is None or len(glyphs) == 0:
        return np.zeros(len(glyphs), int), np.zeros(len(glyphs)), np.zeros(len(glyphs), int)
    Xq = normalise(glyphs.astype(np.float32).reshape(len(glyphs), -1))
    digits = np.zeros(len(Xq), int)
    conf = np.zeros(len(Xq))
    second = np.zeros(len(Xq), int)
    for s in range(0, len(Xq), 4096):
        S = Xq[s:s + 4096] @ Xtr.T
        nn = np.argpartition(-S, K, axis=1)[:, :K]
        for i in range(len(S)):
            score = np.zeros(10)
            for j in nn[i]:
                score[ytr[j]] += max(S[i, j], 0) ** 4
            order = np.argsort(-score)
            tot = score.sum() or 1
            digits[s + i] = order[0]
            second[s + i] = order[1]
            conf[s + i] = (score[order[0]] - score[order[1]]) / tot
    return digits, conf, second


def read_cells(pages, Xtr, ytr, name_cols=1):
    """Adds a 'gr' reading (digit string) and 'gc' (lowest digit confidence) to every number
    cell with glyphs, in place. Returns the count of cells read."""
    n = 0
    for meta, arr in pages:
        d, conf, sec = classify(Xtr, ytr, arr)
        for blk in meta.get('blocks', []):
            for row in blk['rows']:
                for c, cell in row['cells'].items():
                    if int(c) < name_cols or 'g' not in cell:
                        continue
                    seq = cell['g']
                    if any(g[0] == '?' for g in seq):
                        cell['gq'] = 'unsure'
                    gl = digit_glyphs(cell)
                    if not gl:
                        cell['gr'] = '.' if any(g[0] == '.' for g in seq) else ''
                        cell['gc'] = 1.0
                        continue
                    s = ''.join(str(d[g[3]]) for g in gl)
                    cell['gr'] = s
                    cell['gc'] = round(float(min(conf[g[3]] for g in gl)), 3)
                    weak = [i for i, g in enumerate(gl) if conf[g[3]] < 0.5]
                    if weak:
                        cell['g2'] = [[i, int(sec[gl[i][3]])] for i in weak[:2]]
                    n += 1
    return n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', required=True)
    a = ap.parse_args()
    pages = load_cache(a.cache)
    X, y = training_set(pages)
    print('training glyphs', 0 if y is None else len(y), file=sys.stderr)
    n = read_cells(pages, X, y)
    agree = tot = 0
    for meta, _ in pages:
        for blk in meta['blocks']:
            for row in blk['rows']:
                for c, cell in row['cells'].items():
                    if c != '0' and cell.get('h') and cell.get('h') == cell.get('f') and 'gr' in cell:
                        tot += 1
                        agree += cell['gr'] == cell['h'].replace(',', '')
    print(f'cells read {n}; agree with matching Tesseract passes {agree}/{tot}', file=sys.stderr)


if __name__ == '__main__':
    main()
