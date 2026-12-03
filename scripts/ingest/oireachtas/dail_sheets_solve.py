"""Repair one count sheet read by dail_sheets_read.py by its own arithmetic.

Every result is the previous result plus the transfer; an excluded candidate gives away all
their votes, an elected one the surplus over the quota; each count's transfers (with the
non-transferable papers) sum to what was given away, and the first count sums to the valid
poll. A printed figure is read as another figure only where the scan's digit confusions allow
it, and the cheapest reading that closes the count's arithmetic is kept; a count that two
readings close equally well, or none closes, fails the sheet, which is then checked by eye."""
import difflib
import itertools
import json
import re
import unicodedata

CONF = {
    '0': '06893', '1': '174', '2': '237', '3': '3895260', '4': '41', '5': '5638',
    '6': '65803', '7': '712', '8': '836905', '9': '9830',
}
PAIR = {frozenset(p): c for p, c in {
    ('3', '8'): 0.4, ('3', '9'): 0.6, ('8', '9'): 0.6, ('6', '8'): 0.5, ('5', '6'): 0.6, ('0', '8'): 0.6,
    ('0', '6'): 0.7, ('3', '5'): 0.7, ('5', '8'): 0.7, ('1', '7'): 0.7}.items()}


def dcost(a, b):
    return 0 if a == b else PAIR.get(frozenset((a, b)), 1.0)


def compat(digits, value):
    s = str(value)
    if digits is None or len(s) != len(digits): return None
    cost = 0
    for a, b in zip(digits, s):
        if a == b: continue
        if b not in CONF.get(a, a): return None
        cost += dcost(a, b)
    return cost


def cell_compat(c, value):
    """Cheapest agreement of a cell (its readings) with a value, or None."""
    if c is None: return None
    if c.get('fixed'): return 0 if int(c['digits']) == value else None
    best = None
    for d, extra in ((c['digits'], 0), (c.get('alt'), 0.0)):
        k = compat(d, value)
        if k is not None and (best is None or k + extra < best): best = k + extra
    return best


def expansions(digits, limit=4000):
    out = {}
    variants = [(digits, 0)]
    if len(digits) > 1:
        variants += [(digits[:-1], 2), (digits[1:], 2)]
    if len(digits) <= 3:
        # a digit the OCR dropped ("31" for 311)
        variants += [(digits + c, 2) for c in '0123456789'] + [(c + digits, 2) for c in '123456789']
    for d, base in variants:
        opts = [CONF.get(c, c) for c in d]
        n = 1
        for o in opts: n *= len(o)
        if n > limit:
            opts = [o[:3] for o in opts]
        for combo in itertools.product(*opts):
            v = int(''.join(combo))
            c = base + sum(dcost(a, b) for a, b in zip(d, combo))
            if v not in out or out[v] > c: out[v] = c
    return out


def cell_values(c):
    """{value: cost} for every reading of a cell."""
    if c is None: return {}
    if c.get('fixed'): return {int(c['digits']): 0}
    out = dict(expansions(c['digits']))
    if c.get('alt'):
        for v, k in expansions(c['alt']).items():
            if v not in out or out[v] > k: out[v] = k
    return out


TIE = 0.25
# A count that closes only by changing many readings is more likely closed wrongly than read
# badly (two rows shifted by the same amount close as well): such a sheet goes to the eye.
MAX_COUNT_COST = 10.0


def fold(s):
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z ]+', '', s.replace("'", '').replace('’', ''))


def surname_of_printed(name):
    head = re.sub(r'^[^A-Za-z]+', '', name).split(',')[0]
    return fold(head).replace(' ', '')


def match_rows(rows, cands):
    """Pair printed rows with source candidates by surname, given name and first preference."""
    scores = []
    for i, r in enumerate(rows):
        ps = surname_of_printed(r['name'])
        given = fold(r['name'].split(',', 1)[1] if ',' in r['name'] else '')
        fp_cell = (r['cells'].get(0) or [None])[0]
        for j, c in enumerate(cands):
            parts = fold(c['name']).split()
            s = max([difflib.SequenceMatcher(None, ps, ''.join(parts[k:])).ratio() for k in range(len(parts))] or [0])
            if parts and given and parts[0][:3] in given: s += 0.15
            fc = cell_compat(fp_cell, c['first_pref']) if c.get('first_pref') is not None else None
            if fc is not None: s += 0.6 - 0.05 * fc
            scores.append((s, i, j))
    scores.sort(reverse=True)
    used_r, used_c, pairs = set(), set(), {}
    for s, i, j in scores:
        if i in used_r or j in used_c or s < 0.75: continue
        used_r.add(i); used_c.add(j); pairs[i] = j
    return pairs


def choose(options, target, cap=14.0, free=None):
    """options: list of (key, [(value, cost)]); pick one value per key summing to target.
    Returns (cost, {key: value}, runner_up_cost) or None."""
    dp = {0: (0.0, (), 1e9)}
    for key, opts in options:
        nd = {}
        for s0, (c, ch, sec) in dp.items():
            for v, vc in opts:
                s2 = s0 + v
                if s2 > target: continue
                c2, ch2, sec2 = c + vc, ch + ((key, v),), sec + vc
                if c2 > cap: continue
                cur = nd.get(s2)
                if cur is None:
                    nd[s2] = (c2, ch2, sec2)
                elif c2 < cur[0] - 1e-9:
                    nd[s2] = (c2, ch2, min(cur[0], sec2))
                else:
                    nd[s2] = (cur[0], cur[1], min(cur[2], c2))
        dp = nd
        if len(dp) > 400000:
            return None
    if free is not None:
        # one row with no reading at all takes whatever the count leaves (never below 0)
        best = None
        for s0, (c, ch, sec) in dp.items():
            if s0 > target: continue
            c2, ch2 = c + 3.0, ch + ((free, target - s0),)
            if best is None or c2 < best[0] - 1e-9:
                best = (c2, ch2, min(best[0], sec + 3.0) if best else sec + 3.0)
            else:
                best = (best[0], best[1], min(best[2], c2))
        if not best: return None
        return best[0], dict(best[1]), best[2]
    best = dp.get(target)
    if not best: return None
    return best[0], dict(best[1]), best[2]


def consensus(readings, extra=()):
    """The value most readings agree with (digit confusions allowed)."""
    cands = set(extra)
    for c in readings: cands |= {int(c['digits'])} | ({int(c['alt'])} if c.get('alt') else set())
    best = None
    for v in cands:
        votes = sum(1 for c in readings if cell_compat(c, v) is not None)
        exact = sum(1 for c in readings if c['digits'] == str(v))
        key = (votes, exact, v in extra)
        if best is None or key > best[0]: best = (key, v)
    return best[1] if best else None


def apply_checks(page, checks, layout='A'):
    """Figures read by eye from the page image replace the OCR readings of those cells.
    checks: [{row: printed surname, count: k, cell: 'first'|'transfer'|'result', value: int | None}]
    (None: the cell is printed empty)."""
    for ch in checks:
        row = next((r for r in page['rows'] if surname_of_printed(r['name']).startswith(fold(ch['row']).replace(' ', ''))
                    or (ch['row'] in ('NON-TRANSFERABLE', 'TOTAL') and r['name'] == ch['row'])), None)
        if row is None:
            raise ValueError(f"check names no row: {ch['row']}")
        k = ch['count']
        if layout == 'A':
            col = 0 if ch['cell'] == 'first' else (2 * k - 3 if ch['cell'] == 'transfer' else 2 * k - 2)
            v = ch['value']
            row['cells'][col] = [] if v is None else [{'sign': '-' if v < 0 else ('+' if ch['cell'] == 'transfer' else ''), 'digits': str(abs(v)), 'fixed': True}]
        else:
            cur = row['cells'].get(k - 1) or []
            x = next((c for c in cur if c['sign']), None) if len(cur) < 2 else cur[0]
            y = next((c for c in cur if not c['sign']), None) if len(cur) < 2 else cur[-1]
            v = ch['value']
            new = None if v is None else {'sign': '-' if v < 0 else ('+' if ch['cell'] == 'transfer' else ''), 'digits': str(abs(v)), 'fixed': True}
            if ch['cell'] == 'transfer': x = new
            else: y = new
            row['cells'][k - 1] = [c for c in (x, y) if c is not None]
    return page


def solve(page, cands, quota=None, layout='A'):
    fails, notes = [], []
    rows = [r for r in page['rows'] if r['name'] not in ('NON-TRANSFERABLE', 'TOTAL')]
    nt = next((r for r in page['rows'] if r['name'] == 'NON-TRANSFERABLE'), None)
    tot = next((r for r in page['rows'] if r['name'] == 'TOTAL'), None)
    ncols = len(page.get('columns') or [])
    if layout == 'A':
        if ncols % 2 == 0:
            return {'fails': [f'even column count {ncols}'], 'notes': notes}
        K = (ncols + 1) // 2
        tcol = lambda k: 2 * k - 3
        rcol = lambda k: 2 * k - 2
    else:
        K = ncols
    # The outgoing Ceann Comhairle is returned without a contest and is not on the sheet
    cc = [c for c in cands if c.get('first_pref') in (0, None) and re.search(r'ceann', str(c.get('party')), re.I)]
    cands = [c for c in cands if c not in cc]
    for c in cc:
        sur = fold(c['name']).split()[-1] if c.get('name') else ''
        rows = [r for r in rows if not (sur and surname_of_printed(r['name']).endswith(sur))]
    pairs = match_rows(rows, cands)
    if len(pairs) != len(rows) or len(rows) != len(cands):
        return {'fails': [f'rows {len(rows)} matched {len(pairs)} candidates {len(cands)}'], 'notes': notes}
    seats = sum(1 for c in cands if c.get('elected'))
    hs = page['header'].get('seats')
    if hs and hs != str(seats):
        notes.append(f'printed seats read {hs}, source file elects {seats}')
    if not seats:
        # a source file that marks no winner: the printed number of seats, read as a small figure
        if hs and hs.isdigit() and 1 <= int(hs) <= 5:
            seats = int(hs)
        else:
            return {'fails': ['number of seats unknown'], 'notes': notes}
    n = len(rows)
    allrows = rows + [nt or {'cells': {}}]

    def cell(i, col):
        v = allrows[i]['cells'].get(col) or []
        return v[0] if v else None

    def cells_B(i, k):
        v = allrows[i]['cells'].get(k - 1) or []
        x = y = None
        if len(v) >= 2: x, y = v[0], v[-1]
        elif len(v) == 1:
            if v[0]['sign']: x = v[0]
            else: y = v[0]
        return x, y

    # Valid poll: what the TOTAL row and the header agree on (the source's sum is one candidate)
    ei_sum = sum(c['first_pref'] for c in cands)
    readings = [c for j, v in ((tot or {}).get('cells') or {}).items() for c in v]
    if page['header'].get('validPoll'):
        readings.append({'digits': page['header']['validPoll']})
    # Valid poll candidates: the source's sum, and what the printed TOTAL row and header agree on.
    # Each is tried through the whole sheet; the arithmetic of the later counts decides.
    Vs = [ei_sum]
    if readings:
        cv = consensus(readings)
        if cv not in Vs and sum(1 for c in readings if cell_compat(c, cv) is not None) >= max(1, len(readings) // 2): Vs.append(cv)

    def run_with(V, notes, fixed=None):
        fails = []
        if V != ei_sum:
            notes.append(f'valid poll {V} (printed) vs source first preferences {ei_sum}')
        # First count: one reading per row, summing to the valid poll; the source figure costs nothing
        opts = []
        for i, r in enumerate(rows):
            c = cands[pairs[i]]
            fp = c['first_pref']
            pc = (r['cells'].get(0) or [None])[0]
            o = {v: k + 0.5 for v, k in cell_values(pc).items()}
            agree = cell_compat(pc, fp) if pc else 0
            if agree is not None:
                o[fp] = 0.0
            else:
                o[fp] = 1.5
            opts.append((i, [kv for kv in sorted(o.items(), key=lambda kv: kv[1]) if kv[1] <= 2.2][:10]))
        pick = choose(opts, V) if fixed is None else (sum(dict(o).get(fixed[i], 1.5) for i, o in opts), dict(enumerate(fixed)), 1e9)
        if not pick:
            return {'fails': [f'first count does not sum to {V}'], 'notes': notes}
        cost0, fps, second = pick
        if second <= cost0 + TIE:
            fails.append('first count: two equally good readings')
        if cost0 > MAX_COUNT_COST:
            fails.append(f'first count: closes only with many readings changed ({cost0:.1f})')
        Q = V // (seats + 1) + 1
        if quota and quota != Q:
            notes.append(f'source quota {quota} vs computed {Q}')
        hq = page['header'].get('quota')
        if hq and compat(hq, Q) is None:
            notes.append(f'printed quota read {hq} vs computed {Q}')
        R = [fps[i] for i in range(n)] + [0]
        hist = [[None] * K for _ in range(n + 1)]
        trans = [[None] * K for _ in range(n + 1)]
        for i in range(n):
            hist[i][0] = R[i]
            if R[i] != cands[pairs[i]]['first_pref']:
                notes.append(f"first preference of {cands[pairs[i]]['name']}: sheet {R[i]}, source file {cands[pairs[i]]['first_pref']}")
        corrections = cost0
        elected_at = {i: 1 for i in range(n) if R[i] >= Q}
        for k in range(2, K + 1):
            idx = k - 1
            donors, receivers = {}, []
            unread = []
            for i in range(n + 1):
                x, y = (cell(i, tcol(k)), cell(i, rcol(k))) if layout == 'A' else cells_B(i, k)
                prev = R[i]
                if prev is None:
                    continue
                if i < n and prev >= Q:
                    if prev > Q and x is not None and (x['sign'] == '-' or y is None or cell_compat(y, Q) is not None):
                        donors[i] = prev - Q
                    continue
                if i < n and prev > 0 and ((y is None and (x is None or x['sign'] == '-' or cell_compat(x, prev) is not None))
                                           or (x is not None and x['sign'] == '-' and cell_compat(x, prev) is not None)):
                    donors[i] = prev
                    continue
                o = {}
                if x is None and y is None:
                    # nothing read for this row: its transfer is unknown, not nought
                    unread.append(i)
                    continue
                if x is None:
                    if True:
                        c0 = cell_compat(y, prev)
                        if c0 is not None: o[0] = c0
                        for v, c in cell_values(y).items():
                            if v > prev: o.setdefault(v - prev, c + 1)
                else:
                    for t, c in cell_values(x).items():
                        if y is None:
                            o[t] = min(o.get(t, 99), c + 1)
                        else:
                            cy = cell_compat(y, prev + t)
                            if cy is not None: o[t] = min(o.get(t, 99), c + cy)
                    if y is not None:
                        for v, c in cell_values(y).items():
                            if v >= prev and (v - prev) not in o: o[v - prev] = c + 3
                receivers.append((i, [kv for kv in sorted(o.items(), key=lambda kv: kv[1]) if kv[1] <= 5.0][:48] or [(0, 3.0)]))
            D = sum(donors.values())
            if not donors:
                fails.append(f'count {k}: no donor found')
                break
            if len(unread) > 1:
                fails.append(f'count {k}: nothing read on {len(unread)} rows')
                break
            pick = choose(receivers, D, free=unread[0] if unread else None)
            if not pick:
                fails.append(f'count {k}: transfers do not close (given {D})')
                break
            cost, choice, second = pick
            if second <= cost + TIE:
                fails.append(f'count {k}: two equally good readings')
            if cost > MAX_COUNT_COST:
                fails.append(f'count {k}: closes only with many readings changed ({cost:.1f})')
            corrections += cost
            for i, t in choice.items():
                trans[i][idx] = t
                R[i] = R[i] + t
                hist[i][idx] = R[i]
            for i, g in donors.items():
                trans[i][idx] = -g
                R[i] = R[i] - g
                hist[i][idx] = R[i] if R[i] > 0 else None
                if R[i] == 0: R[i] = None
            for i in range(n):
                if i not in donors and i not in choice and R[i] is not None:
                    hist[i][idx] = R[i]
                    trans[i][idx] = 0
                if R[i] is not None and R[i] >= Q and i not in elected_at:
                    elected_at[i] = k
            # the printed TOTAL of the count
            tc = (tot or {}).get('cells', {}).get(rcol(k)) if layout == 'A' and tot else None
            if tc and cell_compat(tc[0], V) is None:
                notes.append(f'count {k}: printed total read {tc[0]["digits"]}')
        if not fails and len(elected_at) < seats:
            active = [i for i in range(n) if R[i] is not None and i not in elected_at]
            need = seats - len(elected_at)
            for i in sorted(active, key=lambda i: -R[i])[:need]: elected_at[i] = K
        ei_elected = {j for j, c in enumerate(cands) if c.get('elected')}
        ours = {pairs[i] for i in elected_at}
        if not fails and ei_elected and ours != ei_elected:
            fails.append('elected set differs from the source file')
        return {
            'fails': fails, 'notes': notes, 'K': K, 'validPoll': V, 'quota': Q, 'seats': seats, 'corrections': round(corrections, 2),
            'candidates': [{
                'cand': cands[pairs[i]]['name'], 'printedName': rows[i]['name'], 'outgoing': rows[i].get('outgoing', False),
                'garbled': bool(rows[i].get('garbled')),
                'counts': hist[i], 'transfers': trans[i], 'electedAt': elected_at.get(i),
            } for i in range(n)],
            'nonTransferable': hist[n], 'nonTransferableTransfers': trans[n],
        }

    # Every valid-poll reading through the whole sheet, and the source's own first preferences as
    # one more reading of the first count: a first count chosen alone can make the later counts
    # dearer than they need be.
    results = [run_with(V, list(notes)) for V in Vs]
    ei_fps = [cands[pairs[i]]['first_pref'] for i in range(len(rows))]
    if sum(ei_fps) in Vs:
        results.append(run_with(sum(ei_fps), list(notes), fixed=ei_fps))
    good, seen = [], set()
    for r in sorted((r for r in results if not r['fails']), key=lambda r: r['corrections']):
        sig = json.dumps([c['counts'] for c in r['candidates']] + [r['nonTransferable']])
        if sig not in seen:
            seen.add(sig); good.append(r)
    if len(good) == 1:
        return good[0]
    if len(good) > 1:
        if good[1]['corrections'] - good[0]['corrections'] > TIE:
            return good[0]
        r = good[0]; r['fails'] = ['two readings of the sheet close every count']; return r
    return results[0]
