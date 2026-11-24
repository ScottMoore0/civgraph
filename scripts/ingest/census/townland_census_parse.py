#!/usr/bin/env python3
"""Turn the cached page readings of one county volume (townland_census_ocr.py) into rows with
their place in the table (barony, parish; union, dispensary district and DED from 1901) and
chosen counts, and check them against the totals the volume prints.

Every row's counts are chosen so that its own arithmetic holds (townland_census_lib.solve_row).
Each run of townlands is then checked against its printed total; where it is off, alternative
row solutions are tried (at most two rows changed) and the fix is recorded. A corrections file
(CSV: page, y, field, value, note), read from the page images, overrides any cell.

Usage: python townland_census_parse.py --cache DIR --layout 1851 --county Antrim --out FILE.json
       [--corrections FILE.csv]
"""
from __future__ import annotations

import argparse
import csv
import glob
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import townland_census_lib as L  # noqa: E402


def layouts():
    with open(os.path.join(HERE, 'townland-census-layouts.json'), encoding='utf-8') as f:
        return json.load(f)


# ---------------------------------------------------------------------------------------------
# Row kinds

RE_BARONY = re.compile(r'\bBARONY\b|\bBARONY\s*[—-]', re.I)
RE_PARISH = re.compile(r'(?:\bP\s*\.\s*[,:;—-]|\bP\.?\s*(?:pt|part)\b|\bPARISH\b|\bP\.\s*$|\bPar\.,?\s*(?:pt|:))', re.I)
RE_TOTAL = re.compile(r'(?:^|\W)(?:Tota[l1]|TOTA[L1])')
RE_TOWN = re.compile(r'T\s*\.\s*[,(]|\bT\.\s*$|[a-z]T\s*$|\bTown\b|\bTOWN\b')
RE_UNION = re.compile(r'\bUnion\b', re.I)
RE_DED = re.compile(r'\bD\s*\.?\s*E\s*\.?\s*D\b|\bE\.\s*D\.\s*$')
RE_DISP = re.compile(r'^[A-Z][A-Z\s\'.,-]+\bD\s*\.?\s*(?:[—-]\s*Con.*)?$')
RE_ITALIC_BP = re.compile(r'\(([^()]*\bB\s*\.[^()]*)\)|\(([^()]*\bP\s*\.)\s*\)')


def label_of(cell):
    """The row label: the full-resolution reading, else the half one, cleaned."""
    if not cell:
        return '', ''
    f, h = cell.get('f', ''), cell.get('h', '')
    lf, lh = L.clean_label(f), L.clean_label(h)
    best = lf if len(re.sub(r'[^A-Za-z]', '', lf)) >= len(re.sub(r'[^A-Za-z]', '', lh)) else lh
    other = lh if best is lf else lf
    return best, other


def row_kind(label, has_numbers, grouping, raw=''):
    t = label.strip()
    if raw and has_numbers and (RE_TOWN.search(raw) or re.search(r'\bT\s*$', t)) and not RE_TOTAL.search(t):
        return 'town'
    letters = re.sub(r'[^A-Za-z]', '', t)
    if RE_TOTAL.search(t):
        return 'total'
    if not letters:
        return 'sum' if has_numbers else 'blank'
    if grouping == 'ded':
        if RE_DED.search(t):
            return 'ded'
        if RE_UNION.search(t) and not has_numbers:
            return 'union'
        if not has_numbers and any(barony_parish(raw or t)):
            return 'bp'
        if not has_numbers and RE_DISP.match(t.upper() if t.isupper() else t):
            return 'district'
    if RE_BARONY.search(t) and not has_numbers:
        return 'barony'
    if not has_numbers and (RE_PARISH.search(t) or re.search(r'\bP\s*[.,]?\s*(?:[,:;]|$|[—-]\s*con)', t)):
        return 'parish'
    if RE_TOWN.search(t) and has_numbers:
        return 'town'
    if has_numbers:
        return 'townland'
    if grouping == 'parish' and not t.endswith('-'):
        return 'parish'   # a heading row with no counts: a parish (small capitals read loosely)
    return 'text'


def barony_from(text):
    """'BARONY OF LOWER ANTRIM' / 'KILCONWAY BARONY—continued' -> 'Lower Antrim' / 'Kilconway'."""
    if not text:
        return None
    m = re.search(r'BARONY\s+OF\s+([A-Za-z ,\'.-]+?)(?:[.,]\s*(?:$|\d)|\s{2,}|$|\s+\d)', text, re.I)
    if m:
        return tidy(m.group(1))
    m = re.search(r'([A-Za-z ,\'.-]+?)\s*,?\s*BARONY', text, re.I)
    if m:
        return tidy(m.group(1))
    return None


def barony_parish(text):
    """Barony and parish from an italic line of the 1901 and 1911 tables, '(Toome, Lower, B.;
    Ahoghill P.)', which may be split over two lines. Either may be None."""
    t = re.sub(r'[()]', ' ', text or '')
    b = p = None
    m = re.search(r"([A-Za-z][A-Za-z ,'.-]*?)\s*,?\s*\bB\s*\.", t)
    if m:
        b = tidy(m.group(1))
    m = re.search(r"(?:;|^|\bB\s*\.\s*;?)\s*([A-Za-z][A-Za-z '.-]*?)\s*\bP\s*\.", t)
    if m:
        p = tidy(m.group(1))
    return b, p


def parish_from(label):
    m = re.match(r'\s*([A-Za-z\'][A-Za-z \'.-]*?)\s*(?:P\s*\.|PARISH|Par\.)', label, re.I)
    if m:
        return tidy(m.group(1))
    return tidy(label)


def tidy(s):
    s = re.sub(r'[^A-Za-z \'-]', ' ', s or '')
    s = re.sub(r'\s+', ' ', s).strip(' -\'')
    return ' '.join(w.capitalize() if w.isupper() or w.islower() else w for w in s.split())


# ---------------------------------------------------------------------------------------------
# Reading the cache

def load_pages(cache, name_cols=1):
    """Cached pages with the glyph reader's readings and any re-reads merged into the cells."""
    import townland_census_glyphs as G
    pages = G.load_cache(cache)
    X, y = G.training_set(pages, name_cols)
    G.read_cells(pages, X, y, name_cols)
    for meta, _ in pages:
        rp = os.path.join(cache, f"p{meta['page']:04d}.reread.json")
        if os.path.exists(rp):
            with open(rp, encoding='utf-8') as f:
                rr = json.load(f)
            for blk in meta['blocks']:
                for row in blk['rows']:
                    for c, cell in row['cells'].items():
                        got = rr.get(f"{row['y0']}:{c}")
                        if got:
                            cell['rr'] = got
    return pages


RE_HEADER = re.compile(r'PARISHES|TOWNLANDS|\bAREA\b|Males|Females|Inhabited|POPULATION|NUMBER OF|'
                       r'Valuation|VALUATION|Poor Law Unions|Baronies,|Electoral|Out-?offices|Persons', re.I)


def header_rows(blk):
    """How many leading rows of a block are column headings the frame did not cut off: up to
    the last heading word in the first rows, and the unlabelled rows right after it (the
    'A. R. P.' and '£ s. d.' line)."""
    skip = 0
    rows = blk['rows']
    for i, row in enumerate(rows[:12]):
        cell = row['cells'].get('0') or {}
        t = ' '.join(cell.get(k, '') for k in ('f', 'h'))
        if RE_HEADER.search(t) or re.search(r'\bTOWNS\b|\bTowns\b|Towys|\bA\.?\s*R\.?\s*P\b', t):
            skip = i + 1
    if skip:
        while skip < len(rows) and not re.search(r'[A-Za-z]{3}', ' '.join((rows[skip]['cells'].get('0') or {}).values())):
            skip += 1
    return skip


def iter_rows(pages):
    """(page, block index, block, row) in reading order; row None marks a block's start."""
    for meta, _ in pages:
        for bi, blk in enumerate(meta.get('blocks', [])):
            yield meta['page'], bi, blk, None
            for row in merge_fragments(blk['rows'][header_rows(blk):], meta.get('unit') or 30.0):
                yield meta['page'], bi, blk, row


def merge_fragments(rows, unit):
    """A printed row read as two (its words a little above and below each other) is one row:
    rows closer than 0.8 glyph heights are merged, cell by cell; where both have a reading of
    a cell, the row holding more of the cell's digits keeps it."""
    out = []
    for row in rows:
        if out:
            p = out[-1]
            if ((row['y0'] + row['y1']) - (p['y0'] + p['y1'])) / 2 < unit * 0.8:
                cells = {k: dict(v) for k, v in p['cells'].items()}
                for c, cell in row['cells'].items():
                    have = cells.get(c)
                    if not have:
                        cells[c] = dict(cell)
                        continue
                    nd = lambda x: sum(ch.isdigit() for ch in ' '.join(str(x.get(k, '')) for k in ('h', 'f', 'gr')))
                    if nd(cell) > nd(have):
                        cells[c] = dict(cell)
                    elif c == '0':
                        for k in ('h', 'f'):
                            if cell.get(k):
                                have[k] = (have.get(k, '') + ' ' + cell[k]).strip()
                out[-1] = {'y0': p['y0'], 'y1': row['y1'], 'cells': cells}
                continue
        out.append(row)
    return out


def cell_readings(cell):
    """The readings of one number cell {pass: text}, the pass weights and its glyph count."""
    rd = {k: v for k, v in cell.items() if k in ('h', 'f')}
    weights = {}
    if 'gr' in cell and cell.get('gq') != 'unsure':
        rd['g'] = cell['gr']
        weights['g'] = 0.8 if cell.get('gc', 0) >= 0.3 else 0.4
    for i, t in enumerate(cell.get('rr', [])):
        rd[f'r{i}'] = t
        weights[f'r{i}'] = 0.6
    nglyph = None
    if 'g' in cell and cell.get('gq') != 'unsure':
        nglyph = sum(1 for g in cell['g'] if g[0] == 'd')
    return rd, weights, nglyph


def load_corrections(path):
    """{(page, y-band key, field): (value, note)}; y is any y inside the printed row."""
    out = []
    if not path or not os.path.exists(path):
        return out
    with open(path, encoding='utf-8', newline='') as f:
        for r in csv.DictReader(f):
            if not r.get('page'):
                continue
            v = r.get('value', '').strip()
            out.append({'page': int(r['page']), 'y': int(r['y']), 'field': r['field'].strip(),
                        'value': None if v in ('', 'None') else (v if r['field'].strip() in ('label', 'kind', 'heading', 'row') else int(v)),
                        'note': r.get('note', '')})
    return out


# Largest plausible (persons, houses) of one printed row: a townland, or a town (Belfast and
# Dublin are printed in their own volumes, not as county rows).
CAPS = {'townland': (20000, 4000), 'town': (120000, 20000)}


def townland_pages(pages):
    """Pages of a 1891-1911 volume that hold Table VII: at least three labels on the page say
    'Townland' or carry the ditto marks that stand for it (the tables before it list unions,
    districts and divisions, ruled alike)."""
    out = set()
    for meta, _ in pages:
        n = u = 0
        for blk in meta.get('blocks', []):
            for row in blk['rows']:
                t = ' '.join((row['cells'].get('0') or {}).get(k, '') for k in ('f', 'h'))
                n += bool(re.search(r'Town\s*l|Towntu|Townd', t))
                u += bool(re.search(r'District|Union|UNION|D\.\s*E\.\s*D|Division', t))
        if n >= 3 or (n >= 1 and u < 3):
            out.add(meta['page'])
    return out


def parse_volume(pages, layout, corrections=()):
    cols = layout['cols']
    cons = [(tuple(p), t) for p, t in layout['constraints']]
    grouping = layout['grouping']
    cfields = sorted({c for p, t in cons for c in list(p) + [t]})
    nfields = [c for c in cols[1:] if c not in ('area', 'val')]
    corr = {}
    for c in corrections:
        corr.setdefault(c['page'], []).append(c)
    entries = []
    stopped = False
    # 1891-1911: only Table VII (the tables before it share its ruling); 1851: all but the last
    started = 'h1841' in cols
    tl_pages = townland_pages(pages) if not started else set()
    for page, bi, blk, row in iter_rows(pages):
        if row is None:
            head = blk.get('heading', '')
            if not started and page in tl_pages:
                started = True
            if started and 'h1841' not in cols and page not in tl_pages and page > max(tl_pages or [0]):
                stopped = True
            # the 1851 volumes end with a table of unions and electoral divisions: not townlands
            if grouping == 'parish' and 'h1841' in cols and re.search(r'UNION OF|POOR LAW UNIONS|ELECTORAL DIVISIONS', head, re.I):
                stopped = True
            entries.append({'kind': 'block', 'page': page, 'block': bi, 'heading': blk.get('heading', ''),
                            'header': blk.get('header', ''), 'ncols': len(blk['xs']) - 1})
            continue
        if stopped or not started:
            continue
        if len(blk['xs']) - 1 not in (len(cols), len(cols) - 1):
            entries.append({'kind': 'badblock', 'page': page, 'y': row['y0'], 'ncols': len(blk['xs']) - 1})
            continue
        cells = row['cells']
        label, alt = label_of(cells.get('0'))
        cands = {}
        raw = {}
        for i, name in enumerate(cols):
            if i == 0 or name not in nfields:
                continue
            cell = cells.get(str(i), {})
            rd, wts, ng = cell_readings(cell)
            raw[name] = rd
            cands[name] = L.cell_candidates(rd, nglyph=ng, weights=wts)
        has_numbers = sum(1 for n in nfields if any(re.search(r'\d', t or '') for t in raw.get(n, {}).values())) >= 2
        e = {'page': page, 'block': bi, 'y': row['y0'], 'y1': row['y1'], 'label': label, 'label_alt': alt,
             'raw': raw, 'area_raw': cells.get('1', {}).get('f') or cells.get('1', {}).get('h')}
        # corrections that fall on this row
        fixes = {}
        for c in corr.get(page, []):
            if row['y0'] - 4 <= c['y'] <= row['y1'] + 4:
                fixes[c['field']] = c
        if 'label' in fixes:
            e['label'] = fixes['label']['value'] or ''
            label = e['label']
        for fld, c in fixes.items():
            if fld in cands:
                cands[fld] = {} if c['value'] is None else {c['value']: 50}
        rawlab = (cells.get('0') or {}).get('f') or (cells.get('0') or {}).get('h') or ''
        e['label_raw'] = rawlab
        e['kind'] = fixes['kind']['value'] if 'kind' in fixes else row_kind(label, has_numbers, grouping, rawlab)
        if e['kind'] in ('townland', 'town'):
            cap = CAPS[e['kind']]   # no townland or town prints more: larger readings are noise
            for k in list(cands):
                lim = cap[0] if k[0] in 'pmf' else cap[1]
                cands[k] = {v: s for v, s in cands[k].items() if v <= lim}
        if e['kind'] in ('townland', 'town', 'sum', 'total'):
            sols = L.solve_row({k: cands.get(k, {}) for k in cfields}, cons)
            sols = sorted(((sc + L.plausibility(v), v, d) for sc, v, d in sols), key=lambda t: -t[0])
            vals = {}
            flags = []
            if sols:
                vals = dict(sols[0][1])
                if sols[0][2]:
                    flags.append('derived:' + ','.join(sols[0][2]))
                e['alts'] = [(s, v) for s, v, _ in sols[1:]]
                sup = {k: (cands.get(k) or {}).get(vals.get(k), -3) for k in cfields}
                weak = sorted(k for k, v in sup.items() if v < 1)
                e['row_ok'] = not weak
                e['weak'] = weak
                if weak:
                    flags.append('weak:' + ','.join(weak))
            else:
                e['row_ok'] = False
                for k in cfields:
                    vals[k] = L.best_value(cands.get(k))
                flags.append('row-arithmetic-failed')
                e['alts'] = []
            for k in nfields:
                if k in cfields:
                    continue
                cc = cands.get(k) or {}
                vals[k] = L.best_value(cc)
                rd = raw.get(k, {})
                rv = {L.parse_count(L.single_token(t)) for t in rd.values()}
                rv.discard(None)
                top = sorted(((sc, v) for v, sc in cc.items() if sc > 0), reverse=True)
                if len(rv) > 1 or (top and top[0][0] < 1.5):
                    flags.append('readings-differ:' + k)
                    e.setdefault('weak', []).append(k)
                    e.setdefault('alts_free', {})[k] = sorted(x for x in cc if cc[x] > 0)
                else:   # an agreed reading may still be wrong: its confusable variants
                    e.setdefault('alts_free', {})[k] = sorted(x for x in cc if cc[x] >= -0.5)
            for fld, c in fixes.items():
                if fld in nfields:
                    vals[fld] = c['value']
                    flags.append('corrected:' + fld)
            e['values'] = vals
            e['flags'] = flags
        entries.append(e)
    return join_split_labels(entries, grouping)


def join_split_labels(entries, grouping):
    """A label read on a line of its own beside a row of counts with no label (the words and
    the numbers fell into neighbouring rows) is joined to that row. Headings are left alone:
    a parish (with 'P.' or 'PARISH'), barony, union, district, DED or italic line."""
    def is_heading(e):
        raw = e.get('label_raw') or e.get('label') or ''
        return bool(RE_PARISH.search(raw) or re.search(r'\bP\s*[.,]\s*[,:;)]|\bP\.?\s*$|BARONY|Union|D\.\s*E|\bB\s*\.', raw))
    out = []
    i = 0
    while i < len(entries):
        e = entries[i]
        nxt = entries[i + 1] if i + 1 < len(entries) else None
        bare = nxt is not None and (nxt.get('kind') == 'sum' or (
            nxt.get('kind') in ('townland', 'town') and re.fullmatch(r'\W*(?:Town\s*land|Townland|,,|„)?\W*', nxt.get('label', '') or '')))
        if (e.get('kind') in ('parish', 'text') and not is_heading(e) and nxt is not None
                and bare and nxt.get('page') == e.get('page')
                and 0 < nxt.get('y', 0) - e.get('y', 0) < 90 and re.search(r'[A-Za-z]{3}', e.get('label', ''))):
            nxt['label'], nxt['label_alt'], nxt['label_raw'] = e['label'], e.get('label_alt', ''), e.get('label_raw', '')
            nxt['kind'] = row_kind(e['label'], True, grouping, e.get('label_raw', ''))
            nxt.setdefault('flags', []).append('label-joined')
            i += 1
            continue
        out.append(e)
        i += 1
    return out


# ---------------------------------------------------------------------------------------------
# Structure and checks

def looks_like_sum(e, members):
    """An unlabelled row is a printed subtotal when one of its persons columns is within 5%
    of the sum of the townlands above it; otherwise it is a townland whose name was not read."""
    if not members:
        return True
    v = e.get('values') or {}
    for k, x in v.items():
        if k.startswith('p') and k[1:].isdigit() and x:
            s = sum((m.get('values') or {}).get(k) or 0 for m in members)
            if abs(s - x) <= max(3, 0.05 * x):
                return True
    return False


def structure(entries, layout, county):
    """Assign barony/parish (or union/district/DED) context to every row and check runs of
    townlands against printed totals. Returns (records, checks)."""
    grouping = layout['grouping']
    # the series' counts only: area, valuation and out-offices are not extracted
    cols = [c for c in layout['cols'][1:] if c not in ('area', 'val') and not c.startswith('out')]
    cfields = sorted({c for p, t in layout['constraints'] for c in list(p) + [t]})
    ctx = {'barony': None, 'parish': None, 'union': None, 'district': None, 'ded': None}
    records, checks, kept = [], [], []
    just_headed = False
    expect_total = False
    members, towns, subtotal = [], [], None
    pending_total = None          # ded grouping: (level, entry) printed before its members
    district_total, district_deds = None, []
    seg_name = None

    def check(level, name, rows, total, where):
        alts = [[(s, v) for s, v in (r.get('alts') or [])] for r in rows]
        vals = [r['values'] for r in rows]
        tv = total['values']
        fixed, swaps, resid = L.fix_segment(vals, alts, tv, cols)
        if swaps:
            for i, j in swaps:
                rows[i]['values'] = fixed[i]
                rows[i]['flags'] = rows[i].get('flags', []) + ['fixed-by-total']
        free_resid = {}
        if resid:
            # the total row itself may be the misread one: its alternatives
            for s, v in (total.get('alts') or []):
                tv2 = {**tv, **v}
                f2, sw2, r2 = L.fix_segment(vals, alts, tv2, cols)
                if not r2 or len(r2) < len(resid):
                    total['values'] = tv2
                    total['flags'] = total.get('flags', []) + ['total-fixed-by-members']
                    fixed, swaps, resid = f2, sw2, r2
                    for i, j in swaps:
                        rows[i]['values'] = fixed[i]
                        rows[i]['flags'] = rows[i].get('flags', []) + ['fixed-by-total']
                    if not r2:
                        break
        if resid:
            # single unconstrained column off: try each row's other reading of that column
            for c, diff in list(resid.items()):
                if c in cfields:
                    continue
                vals_c = [r['values'].get(c) for r in rows]
                alts_c = [(r.get('alts_free') or {}).get(c, []) for r in rows]
                fix = L.fix_column(vals_c, alts_c, diff)
                if fix:
                    for i, v in fix.items():
                        rows[i]['values'][c] = v
                        rows[i]['flags'] = rows[i].get('flags', []) + ['fixed-by-total:' + c]
                    resid.pop(c)
        checks.append({'level': level, 'name': name, 'page': where['page'], 'y': where['y'],
                       'rows': len(rows), 'ok': not resid, 'off': resid,
                       'swaps': len(swaps)})
        for r in rows:
            if r.get('kind') in ('townland', 'town') and r.get('seg') != 'off':
                r['seg'] = 'ok' if not resid else 'off'
        return not resid

    def close_parish_segment(total_entry=None):
        nonlocal members, towns, subtotal
        if total_entry is not None:
            if subtotal is not None:
                check('parish-total', ctx['parish'], [subtotal] + towns, total_entry, total_entry)
            elif members or towns:
                check('parish-total', ctx['parish'], members + towns, total_entry, total_entry)
        members, towns, subtotal = [], [], None

    def close_ded():
        nonlocal members, pending_total
        if pending_total is not None and members:
            check('ded', ctx['ded'], members, pending_total, pending_total)
        members = []
        pending_total = None

    for e in entries:
        k = e['kind']
        if k == 'block':
            b = barony_from(e.get('heading', ''))
            if b and grouping == 'parish':
                ctx['barony'] = b
            continue
        if k in ('badblock', 'blank'):
            continue
        lab = e.get('label', '')
        if grouping == 'parish':
            if k == 'barony':
                close_parish_segment()
                ctx['barony'] = barony_from(lab) or tidy(lab)
                continue
            if k == 'parish':
                name = parish_from(lab)
                cont = re.search(r'con\b|con\.|contin|[—-]\s*c', lab, re.I)
                if cont and ctx['parish'] and L.name_similarity(name, ctx['parish']) > 0.6:
                    continue   # the same parish carried over a page
                if just_headed and not cont:
                    continue   # a second reading of the heading line, not a new parish
                close_parish_segment()
                ctx['parish'] = name
                just_headed = True
                continue
            just_headed = False
            if k == 'sum' and not looks_like_sum(e, members):
                k = e['kind'] = 'townland'   # a townland whose name was not read
                e['label'] = e['label'] or '[name not read]'
                e.setdefault('flags', []).append('name-not-read')
            if k == 'townland':
                members.append(e)
            elif k == 'town':
                towns.append(e)
            elif k == 'sum':
                if members:
                    check('parish-townlands', ctx['parish'], members, e, e)
                    subtotal, members = e, []
                elif towns or subtotal is not None:
                    close_parish_segment(e)
            elif k == 'total':
                if 'barony' in lab.lower():
                    close_parish_segment()
                    continue
                if 'county' in lab.lower():
                    continue
                close_parish_segment(e)
        else:
            cont = bool(re.search(r'con\b|con\.|contin', e.get('label_raw') or lab, re.I))
            if k == 'union':
                name = tidy(re.sub(r'(?i)union.*', '', lab))
                if ctx['union'] and (cont or L.name_similarity(name, ctx['union']) >= 0.7):
                    continue   # the union carried over a page
                close_ded()
                ctx['union'] = name
                continue
            if k == 'district':
                name = tidy(re.sub(r'\bD\s*\.?.*$', '', lab))
                if ctx['district'] and (cont or L.name_similarity(name, ctx['district']) >= 0.9):
                    continue
                close_ded()
                ctx['district'] = name
                pending_total = None
                seg_name = 'district'
                expect_total = True
                continue
            if k == 'ded':
                name = tidy(re.sub(r'^\W*\d+\s*\.?', '', re.sub(r'D\s*\.?\s*E\s*\.?\s*D.*$', '', lab)))
                serial = re.match(r'\W*\d', e.get('label_raw') or lab)   # a new DED is numbered
                if ctx['ded'] and (cont or (not serial and L.name_similarity(name, ctx['ded']) >= 0.6)):
                    continue   # the same DED carried over a page ('—Continued' on its own line)
                close_ded()
                ctx['ded'] = name
                seg_name = 'ded'
                expect_total = True
                if e.get('values') and any(e['values'].values()):
                    pending_total = e
                    expect_total = False
                continue
            if expect_total and k in ('townland', 'town', 'sum', 'total'):
                # the row printed under a district or DED heading is its total ('TOTAL' in
                # small capitals reads badly)
                expect_total = False
                if seg_name == 'ded':
                    pending_total = e
                continue
            if k == 'bp':
                b, pa = barony_parish(e.get('label_raw') or lab)
                if b:
                    ctx['barony'] = b
                if pa:
                    ctx['parish'] = pa
                continue
            if k == 'total':
                if seg_name == 'ded':
                    pending_total = e
                continue
            if k in ('townland', 'town'):
                members.append(e)
        if k in ('townland', 'town'):
            e['ctx'] = dict(ctx)
            kept.append(e)
    if grouping == 'ded':
        close_ded()
    else:
        close_parish_segment()
    for e in kept:   # built last: a fix by a total replaces a row's values
        rec = {'county': county, 'page': e['page'], 'y': e['y'], 'kind': e['kind'], 'label': e.get('label', ''),
               'label_alt': e.get('label_alt', ''), 'values': e['values'], 'flags': e.get('flags', []),
               'row_ok': e.get('row_ok'), 'seg': e.get('seg', 'none'), 'area_raw': e.get('area_raw')}
        rec.update(e['ctx'])
        records.append(rec)
    return records, checks


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', required=True)
    ap.add_argument('--layout', required=True)
    ap.add_argument('--county', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--corrections')
    a = ap.parse_args()
    lay = layouts()[a.layout]
    entries = parse_volume(load_pages(a.cache), lay, load_corrections(a.corrections))
    records, checks = structure(entries, lay, a.county)
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump({'records': records, 'checks': checks}, f)
    n_ok = sum(1 for c in checks if c['ok'])
    rows_ok = sum(1 for r in records if r['row_ok'])
    print(f'{a.county} {a.layout}: {len(records)} rows ({rows_ok} row-arithmetic ok), '
          f'{len(checks)} totals checked, {n_ok} ok', file=sys.stderr)


if __name__ == '__main__':
    main()
