#!/usr/bin/env python3
"""Join a county's volumes into the townland series 1841-1911 (stream w23-townland-census):
one row per printed townland (or town) and census year, identified against the townland layer,
each figure from the volume that prints it in full and cross-checked against the later volume
that reprints it.

Primary source per year: 1841 and 1851 the 1851 volume (persons by sex, houses by state);
1861 and 1871 the 1891 volume (persons, houses); 1881 the 1891 volume (checked in 1901);
1891 the 1891 volume (checked in 1901 and 1911); 1901 the 1901 volume (checked in 1911);
1911 the 1911 volume. Cross-checks compare townland totals (parts summed) by townland id.

Usage: python townland_census_series.py --county Antrim --volumes DIR --gazetteer-dir DIR
           --out-dir DIR [--crosswalk FILE.csv]
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import townland_census_lib as L  # noqa: E402
import townland_census_match as M  # noqa: E402

PRIMARY = {1841: '1851', 1851: '1851', 1861: '1891', 1871: '1891', 1881: '1891', 1891: '1891',
           1901: '1901', 1911: '1911'}
CHECKS = {1851: ['1891'], 1881: ['1901'], 1891: ['1901', '1911'], 1901: ['1911']}
TITLES = {
    '1851': 'Census of Ireland for the year 1851, Part I, area, population and number of houses by townlands and electoral divisions',
    '1891': 'Census of Ireland 1891, Area, houses and population, Table VII (townlands)',
    '1901': 'Census of Ireland 1901, Area, houses and population, Table VII (DEDs and townlands)',
    '1911': 'Census of Ireland 1911, Area, houses and population, Table VII (DEDs and townlands)',
}
FIELDS = ['county', 'year', 'kind', 'census_name', 'barony', 'parish', 'poor_law_union', 'dispensary_district',
          'ded', 'townland_id', 'townland_guid', 'townland_layer', 'townland_name', 'match', 'match_score',
          'persons', 'males', 'females', 'houses', 'inhabited', 'uninhabited', 'building',
          'source_volume', 'source_table', 'source_file', 'source_page', 'row_check', 'total_check',
          'cross_check', 'flags']


def year_values(values, year):
    y = str(year)
    return {'persons': values.get('p' + y), 'males': values.get('m' + y), 'females': values.get('f' + y),
            'houses': values.get('h' + y), 'inhabited': values.get('hi' + y),
            'uninhabited': values.get('hu' + y), 'building': values.get('hb' + y)}


def row_status(rec, year):
    """'clean' when the row's own arithmetic held with every figure read; 'weak' when a
    figure of that year was derived or uncertain; 'fixed' when a printed total chose it."""
    y = str(year)
    weak = [f for f in rec.get('flags', []) if f.startswith(('weak:', 'readings-differ:', 'derived:'))]
    hit = any(y in f for f in weak)
    if any(f.startswith('fixed-by-total') for f in rec.get('flags', [])):
        return 'fixed-by-total'
    if 'row-arithmetic-failed' in rec.get('flags', []):
        return 'failed'
    return 'weak' if hit else 'clean'


def build(county, volumes, gdir, crosswalk=None, careful=False):
    gaz = M.load_gazetteer(county, gdir)
    matcher = M.Matcher(county, gaz, M.load_crosswalk(crosswalk), careful=careful)
    by_vol = {}
    for lay, vol in volumes.items():
        recs = vol['records']
        group, pts = None, []
        for r in recs:
            g = (r.get('ded') or '', r.get('parish') or '')
            if g != group:
                group, pts = g, []
            near = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)) if careful and pts else None
            if r['kind'] == 'townland':
                row, kind, score = matcher.match(r['label'], r.get('parish'), r.get('barony'), near=near) if careful                     else matcher.match(r['label'], r.get('parish'), r.get('barony'))
                if row is not None and careful:
                    try:
                        pts.append((float(row['lon']), float(row['lat'])))
                    except (KeyError, TypeError, ValueError):
                        pass
                if row is None and r.get('label_alt'):
                    row2, kind2, score2 = matcher.match(r['label_alt'], r.get('parish'), r.get('barony'))
                    if row2 is not None:
                        row, kind, score = row2, kind2 + '(alt)', score2
            else:
                row, kind, score = None, 'town', 0.0
            r['_match'] = (row, kind, score)
        by_vol[lay] = recs
    # townland totals per volume, for cross-checks
    totals = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))
    for lay, recs in by_vol.items():
        for r in recs:
            row = r['_match'][0]
            if row is None:
                continue
            for k, v in r['values'].items():
                if v is not None and k[0] in 'ph' and k[1:].isdigit():
                    totals[lay][row['id']][k] += v
    out = []
    for year, lay in PRIMARY.items():
        for r in by_vol.get(lay, []):
            yv = year_values(r['values'], year)
            if yv['persons'] is None and yv['houses'] is None:
                continue
            row, kind, score = r['_match']
            cross = []
            if row is not None:
                for other in CHECKS.get(year, []):
                    if other not in totals:
                        continue
                    t = totals[other].get(row['id'])
                    mine = totals[lay].get(row['id'], {})
                    if not t:
                        cross.append(f'{other}:absent')
                        continue
                    ok = all(t.get(k + str(year)) == mine.get(k + str(year)) for k in ('p', 'h')
                             if t.get(k + str(year)) is not None)
                    cross.append(f'{other}:{"agree" if ok else "differ"}')
            out.append({
                'county': county, 'year': year, 'kind': r['kind'], 'census_name': r['label'],
                'barony': r.get('barony') or '', 'parish': r.get('parish') or '',
                'poor_law_union': r.get('union') or '', 'dispensary_district': r.get('district') or '',
                'ded': r.get('ded') or '',
                'townland_id': row['id'] if row else '', 'townland_guid': row.get('guid', '') if row else '',
                'townland_layer': row['layer'] if row else '', 'townland_name': row['name'] if row else '',
                'match': kind, 'match_score': round(score, 3),
                **{k: ('' if v is None else v) for k, v in yv.items()},
                'source_volume': TITLES[lay], 'source_table': 'townland table' if lay == '1851' else 'Table VII',
                'source_file': r.get('pdf', ''), 'source_page': r['page'],
                'row_check': row_status(r, year), 'total_check': r.get('seg', 'none'),
                'cross_check': ';'.join(cross), 'flags': ';'.join(r.get('flags', [])),
            })
    return out


def write_csv(rows, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        for r in rows:
            w.writerow(r)


def summary(rows):
    """Per year: rows, matched share, clean/weak counts, total-check and cross-check results."""
    s = {}
    for r in rows:
        d = s.setdefault(r['year'], defaultdict(int))
        d['rows'] += 1
        d['townland_rows'] += r['kind'] == 'townland'
        d['matched'] += bool(r['townland_id'])
        d['row_' + r['row_check']] += 1
        d['total_' + r['total_check']] += 1
        for c in filter(None, r['cross_check'].split(';')):
            d['cross_' + c.split(':')[1]] += 1
    return {y: dict(v) for y, v in sorted(s.items())}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--county', required=True)
    ap.add_argument('--volumes', required=True, help='directory of <county>-<layout>.json')
    ap.add_argument('--gazetteer-dir', required=True)
    ap.add_argument('--out-dir', required=True)
    ap.add_argument('--crosswalk')
    a = ap.parse_args()
    vols = {}
    for lay in ('1851', '1891', '1901', '1911'):
        p = os.path.join(a.volumes, f'{a.county}-{lay}.json')
        if os.path.exists(p):
            with open(p, encoding='utf-8') as f:
                vols[lay] = json.load(f)
    rows = build(a.county, vols, a.gazetteer_dir, a.crosswalk)
    write_csv(rows, os.path.join(a.out_dir, f'{a.county}.csv'))
    print(json.dumps(summary(rows), indent=1))


if __name__ == '__main__':
    main()
