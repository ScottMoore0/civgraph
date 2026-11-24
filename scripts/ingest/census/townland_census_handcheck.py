#!/usr/bin/env python3
"""Hand-check sheets for the townland census readings (stream w23-townland-census, pass 2):
for a random sample of townland rows of one volume, the printed row cut from the page image
with the values read printed under each column, fifteen rows to a sheet, so that a person (or the
agent, viewing the PNG) can compare them figure by figure. The verdicts go to
validation/handcheck-<County>-<year>.csv (row, field, read, printed, verdict).

Usage: python townland_census_handcheck.py --volume v2/volumes/Antrim-1851.json
           --grid E:/civgraph-stage4-cache/v2/Antrim-1851-1 --n 30 --out DIR [--seed 1]
"""
from __future__ import annotations

import argparse
import json
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

SHOW = 0.42


def row_strip(meta_cache, grid_dir, page, y, cols):
    """(image strip of the printed row, column centres in strip pixels, block xs)."""
    import cv2
    import numpy as np
    import townland_census_ocr as O
    if page not in meta_cache:
        with open(os.path.join(grid_dir, f'g{page:04d}.json'), encoding='utf-8') as f:
            meta = json.load(f)
        a, _ = O.render(meta['pdf'], page)
        a, _ = O.deskew(a)
        meta_cache[page] = (meta, a)
    meta, a = meta_cache[page]
    blk = next((b for b in meta['blocks'] if b['data_top'] - 50 <= y <= b['bottom'] + 50), meta['blocks'][0])
    u = meta['unit']
    y0, y1 = int(y - 1.5 * u), int(y + 0.5 * u)
    xs = blk['xs']
    sub = a[max(0, y0):y1, xs[0]:xs[-1]]
    sub = cv2.resize(sub, None, fx=SHOW, fy=SHOW, interpolation=cv2.INTER_AREA)
    centres = [int(((xs[i] + xs[i + 1]) / 2 - xs[0]) * SHOW) for i in range(len(xs) - 1)]
    return sub, centres


def sheet(recs, grid_dir, layout, out_png, start=0):
    import cv2
    import numpy as np
    cols = layout['cols']
    cache = {}
    parts = []
    W = 0
    for k, r in enumerate(recs):
        strip, centres = row_strip(cache, grid_dir, r['page'], r['y'], cols)
        h = 26
        band = np.full((h, strip.shape[1]), 255, np.uint8)
        cv2.putText(band, f"#{start + k + 1} p{r['page']}", (2, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, 0, 1)
        for i, c in enumerate(cols):
            if i == 0 or c in ('area', 'val') or i >= len(centres):
                continue
            v = r['values'].get(c)
            t = '.' if v == 0 else ('' if v is None else str(v))
            (tw, _), _ = cv2.getTextSize(t, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
            cv2.putText(band, t, (centres[i] - tw // 2, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, 0, 1)
        sep = np.full((6, strip.shape[1]), 180, np.uint8)
        parts.append((strip, band, sep))
        W = max(W, strip.shape[1])
    rows = []
    for strip, band, sep in parts:
        for im in (strip, band, sep):
            pad = np.full((im.shape[0], W), 255, np.uint8)
            pad[:, :im.shape[1]] = im
            rows.append(pad)
    cv2.imwrite(out_png, np.vstack(rows))


def sample(volume_json, n=30, seed=1):
    with open(volume_json, encoding='utf-8') as f:
        d = json.load(f)
    recs = [r for r in d['records'] if r['kind'] == 'townland']
    random.Random(seed).shuffle(recs)
    return recs[:n], d


def main():
    import townland_census_parse as P
    ap = argparse.ArgumentParser()
    ap.add_argument('--volume', required=True)
    ap.add_argument('--grid', required=True)
    ap.add_argument('--n', type=int, default=30)
    ap.add_argument('--out', required=True)
    ap.add_argument('--seed', type=int, default=1)
    a = ap.parse_args()
    recs, d = sample(a.volume, a.n, a.seed)
    lay = P.layouts()[d['layout']]
    os.makedirs(a.out, exist_ok=True)
    base = os.path.splitext(os.path.basename(a.volume))[0]
    for s in range(0, len(recs), 15):
        sheet(recs[s:s + 15], a.grid, lay, os.path.join(a.out, f'handcheck-{base}-{s // 15 + 1}.png'), s)
    with open(os.path.join(a.out, f'handcheck-{base}-sample.json'), 'w', encoding='utf-8') as f:
        json.dump([{'n': i + 1, 'page': r['page'], 'y': r['y'], 'label': r['label'], 'values': r['values']}
                   for i, r in enumerate(recs)], f, indent=0)


if __name__ == '__main__':
    main()
