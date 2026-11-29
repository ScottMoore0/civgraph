#!/usr/bin/env python3
"""Second reading pass of the townland census 1841-1911 for whole counties (stream
w23-townland-census, "Stage 4", pass 2), resumable.

For each county: every held volume (1851, 1891, 1901, 1911; a county printed in parts is read
part by part) is cut into its grid (townland_census_grid.py) and read with the volume's own
digit reader and checked against its printed totals (townland_census_pass2.py); the volumes
are then joined and identified (townland_census_series.py), every figure is compared with the
other volumes that print it (townland_census_cross.py), and each volume is read once more with
those values as candidates. Outputs (private, not in git) under --out:

  volumes/<County>-<year>.json            rows and checks of each volume
  counties/<County>.csv                   one row per printed townland or town and census year
  crosswalk/<County>-matches.csv          every printed name with its townland id (or none)
  corrections/<County>-<year>-<part>-auto.csv   every value a printed total or another volume chose
  validation/<County>-checks.csv          every printed total checked
  validation/<County>-summary.json        totals met, row arithmetic, cross agreement, corrections
  PROGRESS.txt
Hand corrections are read from corrections/<County>-<year>-<part>.csv (page, y, field, value,
old, note). The page images, grids and digit readers are cached under --cache/v2.

The page lists and column templates of the first pass (--v1-out, --cache) are reused when
present, and so are its Tesseract readings as the first training labels; a county the first
pass has not read starts from the layout's base reader (--base-models) instead.

Usage: python townland_census_pass2_county.py --counties Antrim,Fermanagh|all|rest --out DIR
           --v1-out DIR --cache DIR [--base-models DIR] [--jobs 6] [--skip Antrim,Fermanagh]
"""
from __future__ import annotations

import argparse
import csv
import datetime
import json
import os
import shutil
import sys
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

NCOLS = {'1851': 17, '1891': 19, '1901': 15, '1911': 15}
YEARS = ['1851', '1891', '1901', '1911']


def progress(out, msg):
    line = f'{datetime.datetime.now():%Y-%m-%d %H:%M} {msg}'
    print(line, file=sys.stderr, flush=True)
    with open(os.path.join(out, 'PROGRESS.txt'), 'a', encoding='utf-8') as f:
        f.write(line + '\n')


def slug(s):
    return ''.join(ch if ch.isalnum() else '_' for ch in s).strip('_')


def volume_pages(pdf, year, county, part, out, v1out, jobs):
    """The table pages of a volume: a list checked by hand against the page images (pages/ of
    --out: pages the first pass's finder missed), else the first pass's list, else found afresh."""
    import townland_census_county as C
    for base in (out, v1out):
        path = os.path.join(base, 'pages', f'{slug(county)}-{year}-{part}.json')
        if os.path.exists(path):
            with open(path, encoding='utf-8') as f:
                return json.load(f)['pages']
    return C.find_pages(pdf, year, out, county, part, jobs)


def read_part(county, year, part, pdf, args, cross=None):
    import townland_census_grid as G
    import townland_census_pass2 as P2
    key = f'{slug(county)}-{year}-{part}'
    v1cache = os.path.join(args.cache, key)
    v2cache = os.path.join(args.cache, 'v2', key)
    os.makedirs(v2cache, exist_ok=True)
    pages = volume_pages(pdf, year, county, part, args.out, args.v1_out, args.jobs)
    if not pages:
        return None
    note = lambda m: progress(args.out, f'  {county} {year} part {part}: {m}')
    missing = [p for p in pages if not os.path.exists(os.path.join(v2cache, f'g{p:04d}.json'))]
    if missing and os.path.exists(os.path.join(v2cache, 'grid.done')):
        # pages added to the volume's list since it was cut: those pages are cut now and every
        # cell is read afresh by the volume's own reader
        os.remove(os.path.join(v2cache, 'grid.done'))
        note(f'pages added to the list, cut now: {missing}')
    if without_template(v2cache) and G.layout_templates(v2cache, pdf, NCOLS[year]):
        # gridded without a column template (no page showed every column ruled) while the
        # layout's other volumes now give one to borrow: cut again, the old grid kept aside
        set_aside_grid(v2cache)
        note('cut again with a column template borrowed from the layout (old grid in old-grid/)')
    if not os.path.exists(os.path.join(v2cache, 'grid.done')):
        if os.path.exists(os.path.join(v1cache, 'template.json')) and not os.path.exists(os.path.join(v2cache, 'template.json')):
            shutil.copy(os.path.join(v1cache, 'template.json'), os.path.join(v2cache, 'template.json'))
        res = G.grid_pages(pdf, pages, v2cache, NCOLS[year], args.jobs, note=note)
        bad = {k: v for k, v in res.items() if isinstance(v, str) and v.startswith('error')}
        if bad:   # one more try, fewer at a time (memory)
            res = G.grid_pages(pdf, sorted(bad), v2cache, NCOLS[year], max(2, args.jobs // 3))
            bad = {k: v for k, v in res.items() if isinstance(v, str) and v.startswith('error')}
        if bad:
            progress(args.out, f'  {county} {year} part {part}: pages not cut: {sorted(bad)}')
        with open(os.path.join(v2cache, 'grid.done'), 'w') as f:
            f.write('done')
    corr = os.path.join(args.out, 'corrections', f'{key}.csv')
    v1vol = os.path.join(args.v1_out, 'volumes', f'{slug(county)}-{year}.json')
    base = os.path.join(args.base_models, f'digits-{year}.pt') if args.base_models else None
    recs, checks, made, stats, extra = P2.read_volume(
        v2cache, v1cache, v1vol, year, county, corr if os.path.exists(corr) else None,
        log=lambda m: progress(args.out, m), cross=cross, printing_errors=printing_errors(args.out).get(key, []),
        gazetteer=os.path.join(args.v1_out, 'gazetteer', f'{slug(county)}.csv'), base_model=base)
    for r in recs:
        r['part'] = part
        r['volume'] = year
        r['pdf'] = os.path.basename(pdf)
    perr = printing_errors(args.out).get(key, [])
    for c in checks:
        c['part'] = part
        if not c['ok'] and any(e['page'] == c['page'] and abs(e['y'] - c['y']) <= 6 and e['off'] == c['off'] for e in perr):
            c['printing_error'] = True
    for m in made:
        m['part'] = part
    return recs, checks, made, stats


def without_template(cache):
    """True when the volume was gridded and its saved column template is empty."""
    tp = os.path.join(cache, 'template.json')
    if not (os.path.exists(os.path.join(cache, 'grid.done')) and os.path.exists(tp)):
        return False
    with open(tp, encoding='utf-8') as f:
        return not json.load(f).get('template')


def set_aside_grid(cache):
    """Move a volume's grid, template and reader into <cache>/old-grid/ so it is cut and read
    afresh."""
    import glob
    bk = os.path.join(cache, 'old-grid')
    os.makedirs(bk, exist_ok=True)
    names = ['grid.done', 'template.json', 'logits.npy', 'digits.pt', 'digits.json', 'labels.json']
    for f in glob.glob(os.path.join(cache, 'g[0-9][0-9][0-9][0-9].*')) + [os.path.join(cache, n) for n in names]:
        if os.path.exists(f):
            shutil.move(f, os.path.join(bk, os.path.basename(f)))


def printing_errors(out):
    """{volume key: [{page, y, off}]}: printed totals that disagree with the volume's own
    printed rows, checked against the page image (printing-errors.csv: volume, page, y, run,
    columns_off as JSON, evidence). A check whose residual is exactly the documented one counts
    as met for the gate (validation writes 'printing-error')."""
    path = os.path.join(out, 'printing-errors.csv')
    got = {}
    if os.path.exists(path):
        with open(path, encoding='utf-8', newline='') as f:
            for r in csv.DictReader(f):
                got.setdefault(r['volume'], []).append({'page': int(r['page']), 'y': int(r['y']),
                                                         'off': json.loads(r['columns_off'])})
    return got


def write_auto_corrections(out, county, year, part, made):
    path = os.path.join(out, 'corrections', f'{slug(county)}-{year}-{part}-auto.csv')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='') as f:
        w = csv.writer(f)
        w.writerow(['page', 'y', 'label', 'field', 'old', 'new', 'reason', 'ocr_nats', 'edit_nats', 'series_nats', 'cross'])
        for m in made:
            info = m.get('info') or {}
            w.writerow([m['page'], m['y'], m.get('label', ''), m['field'], m['old'], m['new'], m['reason'],
                        info.get('ocr', ''), info.get('edit', ''), info.get('series', ''), info.get('cross', '')])


def write_rereadings(vols, path):
    """Every re-reading by which a printed total was met, one line each, for review against
    the page images: the check, the cell, the values, and why it was thought plausible (digit
    edit, the row's other years, another volume's figure)."""
    with open(path, 'w', encoding='utf-8', newline='') as f:
        w = csv.writer(f)
        w.writerow(['volume', 'part', 'check', 'check_page', 'check_y', 'page', 'y', 'label', 'field', 'old', 'new',
                    'ocr_nats', 'edit_nats', 'series_nats', 'cross', 'verified'])
        for y, v in sorted(vols.items()):
            for c in v['checks']:
                if not c.get('ok'):
                    continue
                for r in c.get('rereadings') or []:
                    info = r.get('info') or {}
                    w.writerow([y, c.get('part', 1), f"{c['level']} {c['name'] or ''}", c['page'], c['y'], r['page'], r['y'],
                                r.get('label') or '', r['field'], r['old'], r['new'], info.get('ocr', ''), info.get('edit', ''),
                                info.get('series', ''), info.get('cross', ''), ''])


def run_county(county, args):
    import townland_census_county as C
    import townland_census_cross as X
    import townland_census_series as S
    cfg = C.volumes_config()[county]
    for d in ('volumes', 'counties', 'crosswalk', 'validation', 'corrections'):
        os.makedirs(os.path.join(args.out, d), exist_ok=True)
    vols = {}
    for year in YEARS:
        vpath = os.path.join(args.out, 'volumes', f'{slug(county)}-{year}.json')
        pdfs = cfg.get(year) or []
        if not pdfs:
            continue
        if os.path.exists(vpath) and not args.force:
            with open(vpath, encoding='utf-8') as f:
                vols[year] = json.load(f)
            continue
        recs, checks, made, st = [], [], [], {}
        for part, pdf in enumerate(pdfs, 1):
            got = read_part(county, year, part, pdf, args)
            if got is None:
                progress(args.out, f'{county} {year} part {part}: no table pages found in {os.path.basename(pdf)}')
                continue
            recs += got[0]
            checks += got[1]
            made += got[2]
            st[str(part)] = got[3]
        vols[year] = {'county': county, 'layout': year, 'records': recs, 'checks': checks, 'made': made,
                      'stats': st, 'cross': False}
        ok = sum(1 for c in checks if c['ok'])
        rr = sum(1 for c in checks if c['ok'] and c.get('status') == 'met-by-rereading')
        progress(args.out, f'{county} {year}: {len(recs)} rows; totals met {ok}/{len(checks)}, {rr} of them by re-reading (before cross-reading)')
    if not vols:
        return None
    gdir = os.path.join(args.v1_out, 'gazetteer')
    cw = os.path.join(args.out, 'crosswalk', 'crosswalk-decisions.csv')
    # cross-reading: identify, compare, read again with the other volumes' values as candidates
    if any(not v.get('cross') for v in vols.values()):
        S.build(county, vols, gdir, cw, careful=True)
        for v in vols.values():
            for r in v['records']:
                m = r.pop('_match', (None,))[0]
                r['townland_id'] = m['id'] if m else ''
        props, _ = X.compare({y: v['records'] for y, v in vols.items()})
        for year, v in vols.items():
            if v.get('cross'):
                continue
            recs, checks, made, st = [], [], [], {}
            for part, pdf in enumerate(cfg.get(year) or [], 1):
                pc = {(pg, y): {f: sorted(vals) for f, vals in d.items()}
                      for (pt, pg, y), d in props.get(year, {}).items() if pt == part}
                got = read_part(county, year, part, pdf, args, cross=pc)
                if got is None:
                    continue
                recs += got[0]
                checks += got[1]
                made += got[2]
                st[str(part)] = got[3]
            vols[year] = {'county': county, 'layout': year, 'records': recs, 'checks': checks, 'made': made,
                          'stats': st, 'cross': True}
            for part in range(1, len(cfg.get(year) or []) + 1):
                write_auto_corrections(args.out, county, year, part, [m for m in made if m.get('part') == part])
            with open(os.path.join(args.out, 'volumes', f'{slug(county)}-{year}.json'), 'w', encoding='utf-8') as f:
                json.dump(vols[year], f)
            ok = sum(1 for c in checks if c['ok'])
            rr = sum(1 for c in checks if c['ok'] and c.get('status') == 'met-by-rereading')
            progress(args.out, f'{county} {year}: {len(recs)} rows; totals met {ok}/{len(checks)}, {rr} of them by re-reading')
    rows = S.build(county, vols, gdir, cw, careful=True)
    for v in vols.values():
        for r in v['records']:
            m = r.pop('_match', (None,))[0]
            r['townland_id'] = m['id'] if m else ''
    _, agree = X.compare({y: v['records'] for y, v in vols.items()})
    S.write_csv(rows, os.path.join(args.out, 'counties', f'{slug(county)}.csv'))
    C.write_matches(rows, os.path.join(args.out, 'crosswalk', f'{slug(county)}-matches.csv'))
    C.write_checks(vols, os.path.join(args.out, 'validation', f'{slug(county)}-checks.csv'))
    write_rereadings(vols, os.path.join(args.out, 'validation', f'{slug(county)}-rereadings.csv'))
    summ = summarise(county, vols, rows, agree)
    with open(os.path.join(args.out, 'validation', f'{slug(county)}-summary.json'), 'w', encoding='utf-8') as f:
        json.dump(summ, f, indent=1)
    progress(args.out, f'{county}: series written ({len(rows)} rows)')
    return summ


def train_base(year, keys, cache, out_path, epochs=10, log=print):
    """A layout's base digit reader: trained on the confirmed cells (labels.json) of the given
    volumes (e.g. the test counties' volumes of that year), which share a printer's typeface.
    Each volume is then fine-tuned from it."""
    import numpy as np
    import townland_census_digits as D
    import townland_census_pass2 as P2
    import townland_census_parse as P
    X, y = [], []
    for k in keys:
        d = os.path.join(cache, 'v2', k)
        if not os.path.exists(os.path.join(d, 'logits.npy')):
            continue
        with open(os.path.join(d, 'digits.json'), encoding='utf-8') as f:
            st = json.load(f)
        if st.get('heldout_acc_round2', st.get('heldout_acc', 0)) < 0.99:
            log(f'base reader {year}: {k} left out (its own reader is not sure enough)')
            continue
        pages, imgs = P2.load_grid_volume(d)
        imgs, _ = D.strip_marks_all(imgs)
        lp = np.load(os.path.join(d, 'logits.npy'))
        county = k.rsplit('-', 2)[0]
        # the cells this volume's own reading confirms: row arithmetic, printed totals
        _, _, _, ex = P2._structure_and_solve(pages, lp, P.layouts()[year], county, None, None)
        lab = ex['confirmed']
        idx = np.array(sorted(i for i in lab if i < len(imgs)), dtype=np.int64)
        X.append(imgs[idx])
        y += [lab[i] for i in idx]
    if not X:
        log(f'base reader {year}: no volume sure enough to learn from')
        return None
    imgs = np.concatenate(X)
    model, acc = D.train(imgs, y, epochs=epochs)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    D.save(model, out_path)
    log(f'base reader {year}: {len(y)} cells from {len(X)} volumes, held-out {acc:.4f}')
    return acc


def summarise(county, vols, rows, agree):
    import townland_census_series as S
    out = {'county': county, 'volumes': {}, 'cross_agreement': agree, 'years': S.summary(rows)}
    for y, v in vols.items():
        checks = v['checks']
        lv = {}
        for c in checks:
            d = lv.setdefault(c['level'], [0, 0])
            d[0] += bool(c['ok'])
            d[1] += 1
        fig = [r for r in v['records'] if r['kind'] in ('townland', 'town')]
        ar = {}
        for r in fig:
            ar[r.get('arith', '?')] = ar.get(r.get('arith', '?'), 0) + 1
        tl = [r for r in v['records'] if r['kind'] == 'townland']
        out['volumes'][y] = {
            'rows': len(fig), 'totals_checked': len(checks), 'totals_met': sum(1 for c in checks if c['ok']),
            'totals_met_by_rereading': sum(1 for c in checks if c['ok'] and c.get('status') == 'met-by-rereading'),
            'totals_met_by_rereading_cross_confirmed': sum(1 for c in checks if c['ok'] and c.get('status') == 'met-by-rereading'
                                                           and c.get('cross_confirmed')),
            'totals_printing_error': sum(1 for c in checks if c.get('printing_error')),
            'by_level': lv, 'arith': ar,
            'corrections_auto': len(v.get('made', [])),
            'corrections_hand': sum(1 for r in fig for f in r.get('flags', []) if f.startswith('corrected:')),
            'townland_rows': len(tl), 'townland_rows_matched': sum(1 for r in tl if r.get('townland_id')),
            'reader': v.get('stats', {}),
        }
    return out


def main():
    import townland_census_county as C
    ap = argparse.ArgumentParser()
    ap.add_argument('--counties', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--v1-out', required=True)
    ap.add_argument('--cache', required=True)
    ap.add_argument('--base-models')
    ap.add_argument('--jobs', type=int, default=6)
    ap.add_argument('--skip', default='')
    ap.add_argument('--force', action='store_true')
    ap.add_argument('--train-base', help='train the base readers from these counties (e.g. Antrim,Fermanagh) into --base-models and stop')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    if a.train_base:
        cfg = C.volumes_config()
        for year in YEARS:
            keys = [f'{slug(c)}-{year}-{p}' for c in a.train_base.split(',') for p in range(1, len(cfg[c].get(year) or []) + 1)]
            if os.path.exists(os.path.join(a.base_models, f'digits-{year}.pt')) and not a.force:
                continue
            train_base(year, keys, a.cache, os.path.join(a.base_models, f'digits-{year}.pt'),
                       log=lambda m: progress(a.out, m))
        return
    allc = list(C.volumes_config())
    names = allc if a.counties in ('all', 'rest') else a.counties.split(',')
    skip = set(filter(None, a.skip.split(',')))
    for c in names:
        if c in skip:
            continue
        if os.path.exists(os.path.join(a.out, 'validation', f'{slug(c)}-summary.json')) and not a.force:
            continue
        try:
            run_county(c, a)
        except Exception as e:  # keep going county by county; the log says what failed
            progress(a.out, f'{c}: FAILED {type(e).__name__}: {e}')
            with open(os.path.join(a.out, 'errors.log'), 'a', encoding='utf-8') as f:
                f.write(f'--- {c}\n{traceback.format_exc()}\n')
    progress(a.out, 'run finished')


if __name__ == '__main__':
    main()
