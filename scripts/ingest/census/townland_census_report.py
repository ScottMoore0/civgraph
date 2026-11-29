#!/usr/bin/env python3
"""Accuracy figures for the townland census series (stream w23-townland-census): per county and
year, rows, rows whose own arithmetic held with every figure read ('clean'), rows in a run that
met its printed total, agreement with the later volume that reprints the year, and the share
identified against the townland layer. Reads <out>/counties/*.csv and validation/*.

Usage: python townland_census_report.py --out DIR [--counties Antrim,Fermanagh] [--write FILE]
"""
from __future__ import annotations

import argparse
import csv
import glob
import json
import os
from collections import defaultdict


def county_stats(path):
    st = defaultdict(lambda: defaultdict(int))
    with open(path, encoding='utf-8', newline='') as f:
        for r in csv.DictReader(f):
            y = int(r['year'])
            d = st[y]
            d['rows'] += 1
            if r['kind'] == 'townland':
                d['townland_rows'] += 1
                d['matched'] += bool(r['townland_id'])
                d['exact'] += r['match'] == 'exact'
            d['clean'] += r['row_check'] == 'clean'
            d['fixed'] += r['row_check'] == 'fixed-by-total'
            d['total_ok'] += r['total_check'] == 'ok'
            d['total_off'] += r['total_check'] == 'off'
            for c in filter(None, r['cross_check'].split(';')):
                d['cross_' + c.split(':')[1]] += 1
            if r['persons'] not in ('', None):
                d['persons'] += int(r['persons'])
    return st


def pct(a, b):
    return f'{100 * a / b:.1f}%' if b else '-'


def render(out, counties):
    lines = []
    for c in counties:
        path = os.path.join(out, 'counties', f'{c}.csv')
        if not os.path.exists(path):
            lines.append(f'{c}: no series yet')
            continue
        st = county_stats(path)
        sp = os.path.join(out, 'validation', f'{c}-summary.json')
        tot = json.load(open(sp, encoding='utf-8'))['totals'] if os.path.exists(sp) else {}
        lines.append(f'== {c}')
        for v, t in sorted(tot.items()):
            lines.append(f'  volume {v}: printed totals met {t["met"]}/{t["checked"]} ({pct(t["met"], t["checked"])})')
        lines.append('  year  rows  persons   clean   in-run-met  cross-agree        matched(townland rows)')
        for y, d in sorted(st.items()):
            cross = d.get('cross_agree', 0) + d.get('cross_differ', 0)
            lines.append(f'  {y}  {d["rows"]:5d} {d["persons"]:8d}  {pct(d["clean"], d["rows"]):>6}  '
                         f'{pct(d["total_ok"], d["total_ok"] + d["total_off"]):>8}    '
                         f'{d.get("cross_agree", 0):5d}/{cross:<5d} {pct(d.get("cross_agree", 0), cross):>6}   '
                         f'{d["matched"]}/{d["townland_rows"]} {pct(d["matched"], d["townland_rows"])}')
    return '\n'.join(lines)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--counties')
    ap.add_argument('--write')
    a = ap.parse_args()
    cs = a.counties.split(',') if a.counties else sorted(os.path.basename(p)[:-4] for p in glob.glob(os.path.join(a.out, 'counties', '*.csv')))
    txt = render(a.out, cs)
    print(txt)
    if a.write:
        with open(a.write, 'w', encoding='utf-8') as f:
            f.write(txt + '\n')


if __name__ == '__main__':
    main()
