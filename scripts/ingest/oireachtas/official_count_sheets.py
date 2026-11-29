"""Read the count sheets of the Houses of the Oireachtas Dail results volumes.

The volumes ("Results and Transfer of Votes", one per general election and one per by-election,
data.oireachtas.ie/ie/oireachtas/electoralProcess/electionResults/dail/) print each constituency's
count as a sheet: a column per count, and per candidate a line of transfers (+n / -n) above a line
of running totals ("-" once the candidate is out of the count), then the non-transferable papers
and the total. Since 2016 the same figures are also published as CSV files (count details,
candidate details, constituency details), which read_csv_volume takes instead.

read_pdf_volume reads a sheet by the position of every word on the page (PyMuPDF), not by its
text order: the column a figure belongs to is the nearest count heading, and the lines are taken
top to bottom, a candidate's totals line being the one that carries their first preferences. A
sheet is returned only when it adds up: every count's totals and non-transferable papers make the
valid poll, and every printed transfer is the difference of the totals beside it. Anything else is
returned as a failure with the reason, never guessed at.

Facts only: names, figures and the page they are printed on.
"""
import csv
import re
from pathlib import Path

ORDINALS = {
    'first': 1, 'second': 2, 'third': 3, 'fourth': 4, 'fifth': 5, 'sixth': 6, 'seventh': 7, 'eighth': 8,
    'ninth': 9, 'tenth': 10, 'eleventh': 11, 'twelfth': 12, 'thirteenth': 13, 'fourteenth': 14,
    'fifteenth': 15, 'sixteenth': 16, 'seventeenth': 17, 'eighteenth': 18, 'nineteenth': 19,
    'twentieth': 20, 'twenty-first': 21, 'twenty-second': 22, 'twenty-third': 23, 'twenty-fourth': 24,
    'twenty-fifth': 25, 'twenty-sixth': 26, 'twenty-seventh': 27, 'twenty-eighth': 28, 'twenty-ninth': 29,
    'thirtieth': 30,
    'eight': 8,  # the 2024 volume's Dublin North West sheet prints "Eight Count"
}
NUMBER = re.compile(r'^\d{1,3}(?:,\d{3})*$|^\d+$')
MINUS = '-–−'  # hyphen, en dash, minus sign
SIGNED = re.compile(r'^([+\-–−])(\d{1,3}(?:,\d{3})*|\d+)$')
DASHES = set(MINUS) | {'—'}  # and the em dash


def to_int(text):
    return int(text.replace(',', ''))


def _lines(words, tolerance=2.5):
    """Words grouped into lines by their top, in reading order."""
    lines = []
    for w in sorted(words, key=lambda w: (w['top'], w['x0'])):
        if lines and abs(lines[-1]['top'] - w['top']) <= tolerance:
            lines[-1]['words'].append(w)
        else:
            lines.append({'top': w['top'], 'words': [w]})
    for line in lines:
        line['words'].sort(key=lambda w: w['x0'])
    return lines


def _columns(words):
    """The count headings of a page: {count number: x centre}, from the ordinal above each 'Count'."""
    counts = [w for w in words if w['text'].lower() == 'count']
    ords = [w for w in words if w['text'].lower().strip('.') in ORDINALS]
    cols = {}
    for c in counts:
        cx = (c['x0'] + c['x1']) / 2
        above = [o for o in ords if 0 < c['top'] - o['top'] < 16 and abs((o['x0'] + o['x1']) / 2 - cx) < 30]
        beside = [o for o in ords if abs(c['top'] - o['top']) < 3 and 0 <= c['x0'] - o['x1'] < 15]
        if above:
            o = min(above, key=lambda o: abs((o['x0'] + o['x1']) / 2 - cx))
        elif beside:
            # "First Count" on one line: the heading's centre.
            o = beside[0]
            cx = (o['x0'] + c['x1']) / 2
        else:
            continue
        cols[ORDINALS[o['text'].lower().strip('.')]] = cx
    return dict(sorted(cols.items()))


def _tokens(line, cols, name_edge):
    """A line's figures, each {'col', 'kind' (total|transfer|dash), 'value'}; words left of name_edge
    (the names, the gender column) are returned as text."""
    out, text = [], []
    words = line['words']
    i = 0
    while i < len(words):
        w = words[i]
        t = w['text']
        cx = (w['x0'] + w['x1']) / 2
        if w['x1'] < name_edge:
            text.append(t)
            i += 1
            continue
        kind = value = None
        x0, x1 = w['x0'], w['x1']
        m = SIGNED.match(t)
        if m:
            kind, value = 'transfer', to_int(m.group(2)) * (1 if m.group(1) == '+' else -1)
        elif t in DASHES or t == '+':
            nxt = words[i + 1] if i + 1 < len(words) else None
            if nxt and NUMBER.match(nxt['text']) and nxt['x0'] - w['x1'] < 9:
                kind, value = 'transfer', to_int(nxt['text']) * (1 if t == '+' else -1)
                x1 = nxt['x1']
                i += 1
            elif t != '+':
                kind = 'dash'
        elif NUMBER.match(t):
            kind, value = 'total', to_int(t)
        i += 1
        if kind is None:
            continue
        cx = (x0 + x1) / 2
        col = min(cols, key=lambda k: abs(cols[k] - cx))
        if abs(cols[col] - cx) > 32:
            continue
        out.append({'col': col, 'kind': kind, 'value': value})
    return out, ' '.join(text)


def page_words(page):
    """A page's words as {'text', 'x0', 'x1', 'top'} in reading position (PyMuPDF). Some volumes
    print a sheet turned on its side (the text runs up the page); its words are turned back."""
    import pymupdf
    height = page.rect.height
    upward = 0
    for block in page.get_text('dict')['blocks']:
        for line in block.get('lines', []):
            if round(line['dir'][1]) == -1:
                upward += len(line['spans'])
            elif round(line['dir'][0]) == 1:
                upward -= len(line['spans'])
    out = []
    for x0, y0, x1, y1, text, *_ in page.get_text('words'):
        if upward > 0:
            out.append({'text': text, 'x0': height - y1, 'x1': height - y0, 'top': x0})
        else:
            out.append({'text': text, 'x0': x0, 'x1': x1, 'top': y0})
    return out


def _page_rows(page):
    """One page's table: (cols, rows), rows as {'transfers': {col: v}, 'totals': {col: v|None},
    'text': the words left of the first count} top to bottom, or None for a page with no count headings."""
    words = page_words(page)
    cols = _columns(words)
    if not cols:
        return None
    head = max(w['top'] for w in words if w['text'].lower() == 'count')
    top_of_table = min(w['top'] for w in words if w['text'].lower() == 'count')
    heading = ' '.join(' '.join(w['text'] for w in ln['words'])
                       for ln in _lines([w for w in words if w['top'] < top_of_table - 8]))
    name_edge = min(cols.values()) - 28 if 1 in cols else 0
    lines = []
    for line in _lines([w for w in words if w['top'] > head + 4]):
        toks, text = _tokens(line, cols, name_edge)
        lines.append((line['top'], toks, text))
    # The gap between a row's transfer line and its totals line: a row whose candidate is out of
    # the count may print one line of dashes or two, and only the gap tells which.
    gaps = sorted(b[0] - a[0] for a, b in zip(lines, lines[1:])
                  if any(t['kind'] == 'transfer' for t in a[1]) and any(t['kind'] == 'total' for t in b[1]))
    half_row = gaps[len(gaps) // 2] if gaps else 10.0
    rows = []

    def fresh():
        return {'transfers': {}, 'totals': {}, 'text': [], 'dashLine': None}
    pending = fresh()

    def emit(totals):
        merged = {**pending['totals'], **totals}
        rows.append({'transfers': pending['transfers'], 'totals': {c: merged.get(c) for c in cols},
                     'text': ' '.join(pending['text']).strip()})

    for idx, (top, toks, text) in enumerate(lines):
        if not toks:
            if text:
                pending['text'].append(text)
            continue
        totals = {t['col']: t['value'] for t in toks if t['kind'] == 'total'}
        transfers = {t['col']: t['value'] for t in toks if t['kind'] == 'transfer'}
        later = {c: v for c, v in totals.items() if c != 1}
        dash_only = not totals and not transfers
        waiting = pending['dashLine'] is not None and not pending['transfers'] and not pending['totals']
        if waiting and (transfers and not later or dash_only and top - pending['dashLine'] > 1.4 * half_row):
            # The line of dashes waiting was a whole row: a candidate out of the count.
            emit({})
            pending = fresh()
        if text:
            pending['text'].append(text)
        if transfers and not later:
            # A transfer line; the first count may be printed on it, between the row's two lines.
            pending['transfers'].update(transfers)
            pending['totals'].update(totals)
            pending['dashLine'] = top
            continue
        nxt = next((ln for ln in lines[idx + 1:] if ln[1]), None)
        nxt_later = (nxt is not None and nxt[0] - top < 1.5 * half_row
                     and any(t['kind'] == 'total' and t['col'] != 1 for t in nxt[1]))
        alone = set(totals) == {1} and not transfers and len(toks) == 1 and len(cols) > 1
        if alone and (not pending['transfers'] or nxt_later):
            # The first count alone on its own line, between the row's transfer and totals lines.
            pending['totals'].update(totals)
            continue
        labelled = re.search(r'non.?transferable', text, re.I)
        if dash_only and pending['dashLine'] is None and not pending['totals'] and not labelled:
            # A line of dashes: this row's transfer line, or the whole row (decided by the next line).
            pending['dashLine'] = top
            continue
        pending['transfers'].update(transfers)
        emit(totals)
        pending = fresh()
    return cols, rows, heading


def read_pdf_volume(path):
    """Every count sheet in a volume: [{'pages', 'validPoll', 'counts', 'candidates': [{'text',
    'totals'}], 'nonTransferable'} | {'pages', 'error'}]. A sheet starts on a page with a first count
    and runs over the pages that carry its later counts."""
    import pymupdf
    sheets = []
    with pymupdf.open(str(path)) as pdf:
        current = None
        for page in pdf:
            got = _page_rows(page)
            if not got:
                continue
            cols, rows, heading = got
            if 1 in cols:
                if current:
                    sheets.append(current)
                current = {'pages': [page.number + 1], 'parts': [(cols, rows)], 'heading': heading}
            elif current:
                current['pages'].append(page.number + 1)
                current['parts'].append((cols, rows))
        if current:
            sheets.append(current)
    return [x for x in (_sheet(s) for s in sheets) if not x.get('notSheet')]


def _by_candidates_in(part, table, n):
    """A later page's rows where the lines of dashes of candidates out of the count cannot be told
    apart: the rows with figures, in order, are the candidates still in at the last count read; the
    others are out. None when the numbers differ."""
    last = table[max(table)]
    still_in = [i for i in range(n) if last[i] is not None]
    figures = [r for r in part if r['transfers'] or any(v is not None for v in r['totals'].values())]
    if len(figures) not in (len(still_in), len(still_in) + 1):
        return None
    blank = {'transfers': {}, 'totals': {c: None for c in part[0]['totals']}, 'text': ''}
    rows = [blank] * n
    for i, r in zip(still_in, figures):
        rows[i] = r
    return rows


def _total_of(row):
    """The value a total row prints in every column (the first may be blank), else None."""
    vals = [v for v in row['totals'].values() if v is not None]
    if not vals or len(set(vals)) != 1 or len(vals) < max(1, len(row['totals']) - 1):
        return None
    return vals[0]


def _sheet(s):
    out = {'pages': s['pages'], 'heading': s.get('heading', '')}
    cols, rows = s['parts'][0]
    # The total row: the valid poll at every count (some sheets leave the first count's blank),
    # equal to the sum of the first counts above it.
    ends = [i for i, r in enumerate(rows) if i > 1 and _total_of(r) is not None
            and _total_of(r) == sum(x['totals'][1] or 0 for x in rows[:i])]
    if not ends:
        if len([r for r in rows if r['totals'].get(1) is not None]) < 3:
            return {**out, 'notSheet': True}
        return {**out, 'error': 'no total row on the first page'}
    body = rows[:ends[0]]
    valid = _total_of(rows[ends[0]])
    # Rows above the candidates (a box of statistics) have no first count figure.
    while body and body[0]['totals'].get(1) is None:
        body = body[1:]
    nt_label = re.compile(r'non.?transferable|total', re.I)
    # A member returned without a contest (the Ceann Comhairle) has a line of dashes and no figures.
    returned = [i for i, r in enumerate(body) if all(v is None for v in r['totals'].values())
                and not r['transfers'] and not nt_label.search(r['text'])]
    m = len([r for r in body if r['totals'].get(1) is not None and not nt_label.search(r['text'])])
    n = m + len(returned)
    if m < 2:
        return {**out, 'error': 'fewer than two candidates found'}
    if any(i not in returned and (r['totals'].get(1) is None or nt_label.search(r['text'])) for i, r in enumerate(body[:n])):
        return {**out, 'error': "the candidates' rows are not together at the head of the sheet"}
    table, transfers = {}, {}
    for cols, rows in s['parts']:
        ends = [i for i, r in enumerate(rows) if _total_of(r) == valid]
        if not ends:
            return {**out, 'error': f'a page of counts {sorted(cols)} has no total row of {valid:,}'}
        part = rows[:ends[0]]
        if 1 in cols:
            part = body
        # The candidates, then (where its lines are not printed as transfers) the non-transferable row.
        if len(part) not in (n, n + 1) and 1 not in cols and table:
            part = _by_candidates_in(part, table, n - len(returned))
            if part is None:
                return {**out, 'error': f'counts {sorted(cols)}: the rows do not match the candidates still in the count'}
        elif len(part) not in (n, n + 1):
            return {**out, 'error': f'counts {sorted(cols)}: {len(part)} rows for {n} candidates and the non-transferable papers'}
        else:
            part = [r for i, r in enumerate(part[:n]) if i not in returned]
        for c in cols:
            table[c] = [r['totals'][c] for r in part]
            transfers[c] = [r['transfers'].get(c) for r in part]
    texts = [r['text'] for i, r in enumerate(body[:n]) if i not in returned]
    n = m
    counts = sorted(table)
    if counts != list(range(1, len(counts) + 1)):
        return {**out, 'error': f'counts {counts} are not consecutive'}
    problems, misprints = [], []
    # Every candidate's line must agree with itself: each total is the one before plus the
    # transfer. A total that disagrees is a misprint only when the next count's figures agree
    # with the corrected value (two printed figures against one); it is corrected and listed.
    for c in counts[1:]:
        for i in range(n):
            t, v, prev = transfers[c][i], table[c][i], table[c - 1][i]
            if t is not None and (prev or 0) + t != (v or 0):
                fixed = (prev or 0) + t
                nxt = table.get(c + 1, [None] * n)[i] if c + 1 in table else None
                tn = transfers.get(c + 1, [None] * n)[i] if c + 1 in table else None
                if c + 1 in table and fixed > 0 and tn is not None and fixed + tn == (nxt or 0):
                    misprints.append({'row': i + 1, 'count': c, 'printed': v, 'read': fixed})
                    table[c][i] = fixed
                else:
                    problems.append(f'count {c} row {i + 1}: {prev} {t:+} != {v}')
            if t is None and v is not None and prev is not None and v != prev:
                problems.append(f'count {c} row {i + 1}: {prev} -> {v} with no transfer printed')
    if len(misprints) > 2:
        problems.append(f'{len(misprints)} totals disagree with their transfers')
    if problems:
        return {**out, 'error': '; '.join(problems[:5])}
    # The papers not transferred: the valid poll less the candidates' totals (the printed line is
    # not always a line of totals). They never fall.
    derived_nt = [valid - sum(v for v in table[c] if v is not None) for c in counts]
    if any(x < 0 for x in derived_nt) or any(b < a for a, b in zip(derived_nt, derived_nt[1:])):
        return {**out, 'error': f'papers not transferred do not add up: {derived_nt}'}
    result = {**out, 'validPoll': valid, 'counts': len(counts),
              'candidates': [{'text': texts[i], 'totals': [table[c][i] for c in counts]} for i in range(n)],
              'nonTransferable': derived_nt}
    if misprints:
        result['misprints'] = misprints
    return result


def read_csv_volume(directory, stem):
    """The 2016 and 2020 CSV files: {constituency name: {...}} with candidates' totals per count."""
    d = Path(directory)
    def rows(kind):
        f = next(d.glob(f'{stem}*{kind}*.csv'))
        raw = f.read_bytes()
        text = raw.decode('utf-8') if raw[:3] == b'\xef\xbb\xbf' or _utf8(raw) else raw.decode('cp1252')
        return list(csv.DictReader(text.lstrip('﻿').splitlines())), f.name
    consts, cf = rows('constituency-details')
    counts, nf = rows('count-details')
    cands, kf = rows('candidate-details')
    out = {}
    for c in consts:
        name = c['Constituency Name'].strip()
        out[name] = {
            'constituency': name, 'number': c.get('Constituency Number'),
            'electorate': to_int(c['Total Electorate']), 'totalPoll': to_int(c['Total Poll']),
            'spoiled': to_int(c['Spoiled']), 'validPoll': to_int(c['Valid Poll']), 'quota': to_int(c['Quota']),
            'seats': int(c['Number of Seats']), 'counts': int(c['Count Number']), 'files': [cf, nf, kf],
            'candidates': {}, 'nonTransferable': {},
        }
    by_number = {v['number']: v for v in out.values()}
    for r in counts:
        k = by_number.get(r['Constituency Number'])
        if not k:
            continue
        cid = r['Candidate Id']
        cand = k['candidates'].setdefault(cid, {'surname': r['Candidate surname'].strip(), 'first': r['Candidate First Name'].strip(), 'totals': {}})
        n = int(r['Count Number'])
        cand['totals'][n] = to_int(r['Total Votes'])
        cand.setdefault('transfers', {})[n] = int(r['Transfers'] or 0)
    for r in cands:
        k = by_number.get(r['Constituency Number'])
        if not k or r['Candidate Id'] not in k['candidates']:
            continue
        k['candidates'][r['Candidate Id']].update({'party': r.get('Party') or r.get('Party Id') or '', 'result': r.get('Result') or ''})
    for k in out.values():
        # The files' own arithmetic: each total is the one before plus the transfer, and the papers
        # not transferred (the valid poll less the candidates' totals) never fall.
        problems, nt = [], []
        for n in range(1, k['counts'] + 1):
            live = 0
            for c in k['candidates'].values():
                v, prev = c['totals'].get(n), c['totals'].get(n - 1)
                if n > 1 and v is not None and prev is not None and prev + c['transfers'].get(n, 0) != v:
                    problems.append(f'count {n}: {c["surname"]} {prev} {c["transfers"].get(n, 0):+} != {v}')
                live += v or 0
            nt.append(k['validPoll'] - live)
        if any(x < 0 for x in nt) or any(b < a for a, b in zip(nt, nt[1:])):
            problems.append(f'papers not transferred do not add up: {nt}')
        k['nonTransferable'] = nt
        if problems:
            k['error'] = '; '.join(problems[:4])
    return out


def _utf8(raw):
    try:
        raw.decode('utf-8')
        return True
    except UnicodeDecodeError:
        return False
