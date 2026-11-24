#!/usr/bin/env python3
"""Extract one county volume end to end (stream w23-townland-census): read the pages
(townland_census_ocr.py), parse and check them (townland_census_parse.py), read the weak rows
again cell by cell, parse again, and write the volume's rows and checks.

Usage: python townland_census_volume.py --pdf PDF --pages 3-36 --layout 1851 --county Antrim
           --cache DIR --out FILE.json [--corrections FILE.csv] [--jobs 28] [--rounds 1]
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def weak_targets(entries):
    """{page: [row y0]} of the rows whose arithmetic is weak or failed."""
    tg = {}
    for e in entries:
        if e.get('kind') in ('townland', 'town', 'sum', 'total') and (e.get('weak') or not e.get('row_ok', True)):
            tg.setdefault(e['page'], []).append(e['y'])
    return tg


def failing_segment_targets(entries, checks):
    """{page: [row y0]} of every row in a run of townlands whose printed total is not met."""
    bad = {(c['page'], c['y']) for c in checks if not c['ok']}
    tg = {}
    run = []
    for e in entries:
        if e.get('kind') in ('townland', 'town'):
            run.append(e)
        elif e.get('kind') in ('sum', 'total'):
            if (e['page'], e['y']) in bad:
                for r in run + [e]:
                    tg.setdefault(r['page'], []).append(r['y'])
            run = [] if e.get('kind') == 'total' else run
            if e.get('kind') == 'sum':
                run = []
        elif e.get('kind') in ('parish', 'barony', 'ded', 'district', 'union'):
            run = []
    return tg


def run_volume(pdf, pages, layout_name, county, cache, out, corrections=None, jobs=28, rounds=1, log=print):
    import townland_census_ocr as O
    import townland_census_parse as P
    lay = P.layouts()[layout_name]
    ncols = len(lay['cols'])
    O.read_pages(pdf, pages, cache, ncols=ncols, jobs=jobs)
    corr = P.load_corrections(corrections)
    done_marker = os.path.join(cache, 'reread.done')
    if not os.path.exists(done_marker):
        for f in glob.glob(os.path.join(cache, '*.reread.json')):
            os.remove(f)
        for r in range(rounds):
            entries = P.parse_volume(P.load_pages(cache), lay, corr)
            records, checks = P.structure(entries, lay, county)
            tg = weak_targets(entries)
            for p, ys in failing_segment_targets(entries, checks).items():
                tg.setdefault(p, []).extend(ys)
            tg = {p: sorted(set(ys)) for p, ys in tg.items()}
            n = O.reread_pages(cache, tg, jobs=jobs)
            log(f'  {county} {layout_name}: round {r + 1}, {sum(len(v) for v in tg.values())} rows read again ({sum(n.values())} cells)')
        with open(done_marker, 'w') as f:
            f.write('done')
    entries = P.parse_volume(P.load_pages(cache), lay, corr)
    records, checks = P.structure(entries, lay, county)
    for r in records:
        r['volume'] = layout_name
        r['pdf'] = os.path.basename(pdf)
    with open(out, 'w', encoding='utf-8') as f:
        json.dump({'county': county, 'layout': layout_name, 'pdf': pdf, 'records': records,
                   'checks': checks}, f)
    rows_ok = sum(1 for r in records if r['row_ok'])
    n_ok = sum(1 for c in checks if c['ok'])
    log(f'  {county} {layout_name}: {len(records)} rows, {rows_ok} clean; totals {n_ok}/{len(checks)} met')
    return records, checks


def main():
    import townland_census_ocr as O
    ap = argparse.ArgumentParser()
    ap.add_argument('--pdf', required=True)
    ap.add_argument('--pages', required=True)
    ap.add_argument('--layout', required=True)
    ap.add_argument('--county', required=True)
    ap.add_argument('--cache', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--corrections')
    ap.add_argument('--jobs', type=int, default=28)
    ap.add_argument('--rounds', type=int, default=1)
    a = ap.parse_args()
    run_volume(a.pdf, O.parse_pages(a.pages), a.layout, a.county, a.cache, a.out, a.corrections, a.jobs, a.rounds,
               log=lambda m: print(m, file=sys.stderr))


if __name__ == '__main__':
    main()
