#!/usr/bin/env python3
"""Find the townland table pages of a county volume (stream w23-townland-census): every page's
table blocks are measured (townland_census_ocr.page_frame) and the pages whose main block has
the layout's column count (within one) are listed, with the text of their heading.

Usage: python townland_census_pages.py PDF --ncols 19 [--jobs 28]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def _frame(args):
    import townland_census_ocr as O
    pdf, p = args
    try:
        fr = O.page_frame(pdf, p)
    except Exception as e:  # a page with no image
        return p, [], str(e)
    return p, [(len(b['rules']) - 1, b['bottom'] - b['top']) for b in fr['blocks']], fr['height']


def table_pages(pdf, ncols, jobs=28):
    """[(page, [(columns, block height)], page height)] for every page; and the pages whose
    tallest block has ncols - 2 .. ncols + 1 ruled columns and fills a fifth of the page."""
    import pymupdf
    n = pymupdf.open(pdf).page_count
    with ProcessPoolExecutor(jobs) as ex:
        res = list(ex.map(_frame, [(pdf, p) for p in range(1, n + 1)]))
    hits = []
    for p, blocks, H in res:
        if not blocks or not isinstance(H, int):
            continue
        tall = max(blocks, key=lambda b: b[1])
        if ncols - 2 <= tall[0] <= ncols + 1 and tall[1] > H * 0.2:
            hits.append(p)
    return res, hits


def word_pages(pdf, pattern, at_least=2):
    """Pages whose own text layer has the pattern at least `at_least` times."""
    import re
    import pymupdf
    doc = pymupdf.open(pdf)
    rx = re.compile(pattern)
    return [i + 1 for i in range(doc.page_count) if len(rx.findall(doc[i].get_text())) >= at_least]


def runs(pages):
    out = []
    for p in pages:
        if out and p - out[-1][-1] <= 2:
            out[-1].append(p)
        else:
            out.append([p])
    return [(r[0], r[-1]) for r in out]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('pdf')
    ap.add_argument('--ncols', type=int, required=True)
    ap.add_argument('--jobs', type=int, default=28)
    a = ap.parse_args()
    res, hits = table_pages(a.pdf, a.ncols, a.jobs)
    print(json.dumps({'runs': runs(hits), 'pages': hits}))


if __name__ == '__main__':
    main()
