#!/usr/bin/env python3
"""Validation report of the second reading pass (stream w23-townland-census): per county and
volume, the printed totals met before (first pass) and after, row arithmetic, cross-volume
agreement, corrections and the hand check; per county and year, the townland match rate.

Usage: python townland_census_pass2_report.py --v1 DIR --v2 DIR --counties Antrim,Fermanagh [--out FILE]
"""
from __future__ import annotations

import argparse
import csv
import json
import os
from collections import defaultdict


def v1_totals(v1, county):
    out = defaultdict(lambda: [0, 0])
    path = os.path.join(v1, 'validation', f'{county}-checks.csv')
    if os.path.exists(path):
        with open(path, encoding='utf-8') as f:
            for r in csv.DictReader(f):
                out[r['volume']][0] += r['met'] == 'yes'
                out[r['volume']][1] += 1
    return out


def load(path):
    if not os.path.exists(path):
        return None
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def handcheck(v2, county, year):
    """(rows exact, rows checked, figures wrong, figures checked) from validation/handcheck-<County>-<year>.csv."""
    path = os.path.join(v2, 'validation', f'handcheck-{county}-{year}.csv')
    if not os.path.exists(path):
        return None
    rows = defaultdict(bool)
    nf = bad = 0
    with open(path, encoding='utf-8') as f:
        for r in csv.DictReader(f):
            rows[r['n']] |= r['verdict'] != 'ok'
            if r['field'] != '*':
                nf += 1
                bad += r['verdict'] != 'ok'
    return sum(1 for v in rows.values() if not v), len(rows), bad, nf


def pct(a, b):
    return f'{100 * a / b:.1f}%' if b else '-'


def cross_rate(years, y):
    d = years.get(str(y)) or years.get(y) or {}
    a, b = d.get('cross_agree', 0), d.get('cross_agree', 0) + d.get('cross_differ', 0)
    return a, b


def render(v1, v2, counties):
    L = []
    for county in counties:
        s2 = load(os.path.join(v2, 'validation', f'{county}-summary.json'))
        s1 = load(os.path.join(v1, 'validation', f'{county}-summary.json')) or {}
        if not s2:
            L.append(f'== {county}: pass 2 not run')
            continue
        t1 = v1_totals(v1, county)
        L.append(f'== {county}')
        L.append('  volume  totals met: before        after                 row arithmetic (townland/town rows)       corrections  hand check (30 rows)')
        for y, v in sorted(s2['volumes'].items()):
            a, b = t1.get(y, [0, 0])
            ar = v['arith']
            n = sum(ar.values())
            hc = handcheck(v2, county, y)
            hct = f'{hc[0]}/{hc[1]} rows exact, {hc[2]}/{hc[3]} figures wrong' if hc else 'not done'
            pe = v.get('totals_printing_error', 0)
            L.append(f'  {y}    {a:>3}/{b:<3} {pct(a, b):>6}    {v["totals_met"]:>3}/{v["totals_checked"]:<3} {pct(v["totals_met"], v["totals_checked"]):>6}'
                     + (f' (+{pe} printing error{"s" if pe > 1 else ""}: {pct(v["totals_met"] + pe, v["totals_checked"])})' if pe else '')
                     + f'      read {pct(ar.get("read", 0), n):>6}, resolved {pct(ar.get("resolved", 0) + ar.get("hand", 0), n):>6}, failed {pct(ar.get("failed", 0), n):>6}'
                     f'     {v["corrections_auto"]:>4} + {v["corrections_hand"]:<3}  {hct}')
            lv = ', '.join(f'{k} {m}/{c}' for k, (m, c) in sorted(v['by_level'].items()))
            L.append(f'          by level: {lv}')
        L.append('  year  cross-volume agreement (same townland id, persons / houses)   matched townland rows: before  after')
        ys1 = s1.get('years', {})
        ys2 = s2.get('years', {})
        ag = s2.get('cross_agreement', {})
        for y in sorted({int(k) for k in ys2}):
            d1, d2 = ys1.get(str(y), {}), ys2.get(str(y), {})
            g = ag.get(str(y)) or {}
            gp, gh = g.get('persons', [0, 0]), g.get('houses', [0, 0])
            ct = f'{pct(gp[0], gp[1])} of {gp[1]} / {pct(gh[0], gh[1])} of {gh[1]}' if g else '-'
            L.append(f'  {y}  {ct:<62} {pct(d1.get("matched", 0), d1.get("townland_rows", 0)):>8}  {pct(d2.get("matched", 0), d2.get("townland_rows", 0)):>8}')
        L.append('')
    return '\n'.join(L)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--v1', required=True)
    ap.add_argument('--v2', required=True)
    ap.add_argument('--counties', required=True)
    ap.add_argument('--out')
    a = ap.parse_args()
    txt = render(a.v1, a.v2, a.counties.split(','))
    if a.out:
        with open(a.out, 'w', encoding='utf-8') as f:
            f.write(txt + '\n')
    print(txt)


if __name__ == '__main__':
    main()
