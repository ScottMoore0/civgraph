#!/usr/bin/env python3
"""Run the townland census series for whole counties (stream w23-townland-census, "Stage 4"),
resumably: for each county, each held volume (1851, 1891, 1901, 1911; a county printed in
parts, such as Cork's ridings, is read part by part) is found, read, checked and re-read
(townland_census_volume.py), then the volumes are joined and identified
(townland_census_series.py). Progress is appended to PROGRESS.txt; a county or volume already
written is skipped unless --force.

Output (private, not in git), under --out:
  volumes/<County>-<year>.json        rows and checks of each volume
  counties/<County>.csv               one row per printed townland or town and census year
  crosswalk/<County>-matches.csv      every printed name with its townland id (or none)
  validation/<County>-checks.csv      every printed total checked, met or not
  validation/<County>-summary.json    counts per year
  pages/<County>-<year>-<part>.json   the table pages found in each volume
The page readings are cached under --cache (large; kept off the output drive).

Usage: python townland_census_county.py --counties Antrim,Fermanagh --out DIR --cache DIR
           [--years 1851,1891,1901,1911] [--jobs 20] [--force]
"""
from __future__ import annotations

import argparse
import csv
import datetime
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

NCOLS = {'1851': 17, '1891': 19, '1901': 15, '1911': 15}


def volumes_config():
    """County -> year -> [volume PDF paths]. The config names each PDF by its path under
    CENSUS_PDF_DIR, the folder that holds the downloaded reports (an absolute entry is used as it
    is)."""
    with open(os.path.join(HERE, 'townland-census-volumes.json'), encoding='utf-8') as f:
        cfg = json.load(f)
    root = os.environ.get('CENSUS_PDF_DIR', '')

    def where(name):
        if os.path.isabs(name) or not root:
            return name
        return root.rstrip('/\\') + '/' + name
    return {c: {y: [where(p) for p in ps] for y, ps in years.items()} for c, years in cfg.items()}


def progress(out, msg):
    line = f'{datetime.datetime.now():%Y-%m-%d %H:%M} {msg}'
    print(line, file=sys.stderr)
    with open(os.path.join(out, 'PROGRESS.txt'), 'a', encoding='utf-8') as f:
        f.write(line + '\n')


def slug(s):
    return ''.join(ch if ch.isalnum() else '_' for ch in s).strip('_')


def find_pages(pdf, year, out, county, part, jobs):
    import townland_census_pages as TP
    path = os.path.join(out, 'pages', f'{slug(county)}-{year}-{part}.json')
    if os.path.exists(path):
        with open(path, encoding='utf-8') as f:
            return json.load(f)['pages']
    if year == '1851':
        res, hits = TP.table_pages(pdf, NCOLS[year], jobs)
    else:   # Table VII prints 'Townland' on most pages; the tables before it are ruled alike
        res, hits = [], TP.word_pages(pdf, r'Town\s*l|Townd|Towul', 2)
    # the townland table is the longest run of table pages; keep runs within 3 pages of it
    runs = TP.runs(hits)
    pages = []
    if runs:
        best = max(runs, key=lambda r: r[1] - r[0])
        lo, hi = best
        for a, b in runs:
            if b >= lo - 5 and a <= hi + 5:
                lo, hi = min(lo, a), max(hi, b)
        pages = list(range(lo, hi + 1))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump({'pdf': pdf, 'year': year, 'runs': runs, 'pages': pages,
                   'frames': [[p, b] for p, b, _ in res]}, f)
    return pages


def run_county(county, out, cache, years, jobs, force=False):
    import townland_census_volume as V
    import townland_census_series as S
    cfg = volumes_config()[county]
    os.makedirs(os.path.join(out, 'volumes'), exist_ok=True)
    vols = {}
    for year in years:
        pdfs = cfg.get(year) or []
        vpath = os.path.join(out, 'volumes', f'{slug(county)}-{year}.json')
        if not pdfs:
            progress(out, f'{county} {year}: no volume held')
            continue
        if os.path.exists(vpath) and not force:
            with open(vpath, encoding='utf-8') as f:
                vols[year] = json.load(f)
            continue
        recs, checks = [], []
        for part, pdf in enumerate(pdfs, 1):
            pages = find_pages(pdf, year, out, county, part, jobs)
            if not pages:
                progress(out, f'{county} {year} part {part}: no table pages found in {os.path.basename(pdf)}')
                continue
            corr = os.path.join(out, 'corrections', f'{slug(county)}-{year}-{part}.csv')
            tmp = os.path.join(out, 'volumes', f'{slug(county)}-{year}-{part}.part.json')
            r, c = V.run_volume(pdf, pages, year, county, os.path.join(cache, f'{slug(county)}-{year}-{part}'),
                                tmp, corr if os.path.exists(corr) else None, jobs,
                                log=lambda m: progress(out, m))
            for x in r:
                x['part'] = part
            recs += r
            checks += [{**x, 'part': part} for x in c]
            os.remove(tmp)
        vols[year] = {'county': county, 'layout': year, 'records': recs, 'checks': checks}
        with open(vpath, 'w', encoding='utf-8') as f:
            json.dump(vols[year], f)
        ok = sum(1 for c in checks if c['ok'])
        progress(out, f'{county} {year}: {len(recs)} rows; totals met {ok}/{len(checks)}')
    if not vols:
        return None
    rows = S.build(county, vols, os.path.join(out, 'gazetteer'),
                   os.path.join(out, 'crosswalk', 'crosswalk-decisions.csv'))
    S.write_csv(rows, os.path.join(out, 'counties', f'{slug(county)}.csv'))
    write_matches(rows, os.path.join(out, 'crosswalk', f'{slug(county)}-matches.csv'))
    write_checks(vols, os.path.join(out, 'validation', f'{slug(county)}-checks.csv'))
    summ = S.summary(rows)
    with open(os.path.join(out, 'validation', f'{slug(county)}-summary.json'), 'w', encoding='utf-8') as f:
        json.dump({'county': county, 'years': summ,
                   'totals': {y: {'checked': len(v['checks']), 'met': sum(1 for c in v['checks'] if c['ok'])}
                              for y, v in vols.items()}}, f, indent=1)
    progress(out, f'{county}: series written ({len(rows)} rows)')
    return summ


def write_matches(rows, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    seen = {}
    for r in rows:
        if r['kind'] != 'townland':
            continue
        k = (r['parish'], r['census_name'], r['ded'])
        if k not in seen:
            seen[k] = r
    with open(path, 'w', encoding='utf-8', newline='') as f:
        w = csv.writer(f)
        w.writerow(['county', 'barony', 'parish', 'ded', 'census_name', 'townland_id', 'townland_guid',
                    'townland_layer', 'townland_name', 'match', 'match_score', 'first_seen'])
        for (_, _, _), r in sorted(seen.items(), key=lambda kv: (kv[0][0], kv[0][1])):
            w.writerow([r['county'], r['barony'], r['parish'], r['ded'], r['census_name'], r['townland_id'],
                        r['townland_guid'], r['townland_layer'], r['townland_name'], r['match'], r['match_score'],
                        f"{r['year']} p.{r['source_page']}"])


def write_checks(vols, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='') as f:
        w = csv.writer(f)
        w.writerow(['volume', 'part', 'level', 'name', 'page', 'y', 'rows', 'met', 'status', 'off', 'rows_swapped',
                    'rereadings'])
        for y, v in sorted(vols.items()):
            for c in v['checks']:
                st = c.get('status') or ('met' if c['ok'] else 'off')
                if not c['ok'] and c.get('printing_error'):
                    st = 'printing-error'
                if st == 'met-by-rereading' and c.get('cross_confirmed'):
                    st = 'met-by-rereading (all confirmed by another volume)'
                rr = '; '.join(f"p.{r['page']} y{r['y']} {r.get('label') or ''} {r['field']} {r['old']}->{r['new']}"
                               for r in c.get('rereadings') or [])
                w.writerow([y, c.get('part', 1), c['level'], c['name'], c['page'], c['y'], c['rows'],
                            'yes' if c['ok'] else ('printing-error' if c.get('printing_error') else 'no'), st,
                            json.dumps(c['off']) if c['off'] else '', c['swaps'], rr])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--counties', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--cache', required=True)
    ap.add_argument('--years', default='1851,1891,1901,1911')
    ap.add_argument('--jobs', type=int, default=20)
    ap.add_argument('--force', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    names = list(volumes_config()) if a.counties == 'all' else a.counties.split(',')
    for c in names:
        try:
            run_county(c, a.out, a.cache, a.years.split(','), a.jobs, a.force)
        except Exception as e:  # keep going county by county; the log says what failed
            progress(a.out, f'{c}: FAILED {type(e).__name__}: {e}')


if __name__ == '__main__':
    main()
