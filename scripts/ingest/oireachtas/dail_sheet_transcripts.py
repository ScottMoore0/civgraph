"""Count sheets of the Dail result volumes transcribed by eye, for the pages OCR could not close.

One text file per volume in data/elections/oireachtas-dail-sheet-transcripts/ (28th.txt = the
28th Dail volume). A sheet is a block:

  ## 28th 13 1997-06-06/clare          volume, PDF page (from 1), contest file
  E 71491 V 46889 S 4 Q 9378           printed electorate, valid poll, seats, quota ('?' illegible, '-' not printed)
  ELECTED: KILLEEN; CAREY              the printed list, in its order (surname, enough to tell rows apart)
  *CAREY, Donal (F.G.): 7781 +76=7857 =7857 ...
  NT: . +12=12 =12x2 ...               non-transferable papers not effective

Row figures, one per count: the first preferences, then transfer=result as printed. '=7857' has no
transfer printed; '=7857x3' is the same printed result three counts running; '-499=' is an excluded
candidate (result printed as a dash; later counts left off); '.' is a printed dash. '*' before a
name is the sheet's mark for an outgoing member. A line '# ...' is a note; a line 'LEFT OUT: reason'
keeps the block on file but out of the import (a misprint in the volume, say). 'HELD ELECTED WRONG: reason'
accepts a sheet whose members are not the source file's, where the source file is known to be wrong.

Nothing is corrected here: every printed figure is checked against the others, and a sheet that
does not close fails.
"""
from __future__ import annotations

import difflib
import re
import unicodedata
from pathlib import Path

HEAD = re.compile(r'^## (\S+) (\d+) (\d{4}-\d\d-\d\d)/(\S+)$')
FIGURES = re.compile(r'^E (\S+) V (\d+) S (\d+) Q (\d+)$')
TOKEN = re.compile(r'^(?:([+-]\d+))?=(\d+)?(?:x(\d+))?$')


def norm(s: str) -> str:
    s = unicodedata.normalize('NFD', s)
    return re.sub(r'[^a-z]', '', ''.join(ch for ch in s if not unicodedata.combining(ch)).lower())


def cells(text: str):
    """[(transfer or None, result or None, dash)] per count."""
    out = []
    for i, t in enumerate(text.split()):
        if t == '.' or re.fullmatch(r'\.x\d+', t):
            out += [(None, None)] * (int(t[2:]) if 'x' in t else 1)
        elif i == 0 and t.isdigit():
            out.append((None, int(t)))
        else:
            m = TOKEN.match(t)
            if not m or not (m.group(1) or m.group(2)):
                raise ValueError(f'figure {t!r}')
            cell = (int(m.group(1)) if m.group(1) else None, int(m.group(2)) if m.group(2) else None)
            out += [cell] * int(m.group(3) or 1)
    return out


def parse(text: str):
    sheets, cur = [], None
    for n, line in enumerate(text.splitlines(), 1):
        line = line.strip()
        m = HEAD.match(line)
        if m:
            cur = {'vol': m[1], 'pdfPage': int(m[2]), 'date': m[3], 'file': m[4] + '.json', 'rows': [], 'nt': None,
                   'elected': [], 'leftOut': None, 'heldWrong': None, 'line': n}
            sheets.append(cur)
        elif not line or line.startswith('#'):
            continue
        elif cur is None:
            raise ValueError(f'line {n}: outside a sheet')
        elif FIGURES.match(line):
            e, v, s, q = FIGURES.match(line).groups()
            cur.update(electorate=int(e) if e.isdigit() else None, validPoll=int(v), seats=int(s), quota=int(q))
        elif line.startswith('ELECTED:'):
            cur['elected'] = [x.strip() for x in line[8:].split(';')]
        elif line.startswith('HELD ELECTED WRONG:'):
            cur['heldWrong'] = line[19:].strip()
        elif line.startswith('LEFT OUT:'):
            cur['leftOut'] = line[9:].strip()
        else:
            name, _, figs = line.rpartition(':')
            try:
                row = {'name': name.lstrip('*').strip(), 'outgoing': name.startswith('*'), 'cells': cells(figs)}
            except ValueError as err:
                raise ValueError(f'line {n}: {err}') from err
            if name == 'NT':
                cur['nt'] = row
            else:
                cur['rows'].append(row)
    return sheets


def close(sheet):
    """Check every printed figure against the others; returns (per-row results, transfers, fails)."""
    fails = []
    if 'validPoll' not in sheet or not sheet['rows']:
        return None, ['no figures']
    V, Q, S = sheet['validPoll'], sheet['quota'], sheet['seats']
    K = max(len(r['cells']) for r in sheet['rows'])
    nt = sheet['nt'] or {'name': 'NT', 'cells': [(None, None)] * K}
    if len(nt['cells']) != K:
        fails.append(f"NT: {len(nt['cells'])} counts, sheet has {K}")
    hist, trans = [], []
    for r in [*sheet['rows'], nt]:
        is_nt = r is nt
        h, t, out = [], [], False
        for k in range(K):
            cell = r['cells'][k] if k < len(r['cells']) else None
            prev = (h[-1] or 0) if h else 0
            if cell is None or cell == (None, None):
                if not (out or is_nt):
                    fails.append(f"{r['name']}: count {k + 1} missing")
                if is_nt and prev:
                    fails.append(f'NT: count {k + 1} dash after {prev}')
                h.append(0 if is_nt else None)
                t.append(None)
                continue
            tr, res = cell
            if out:
                fails.append(f"{r['name']}: figure after exclusion, count {k + 1}")
            if res is None:
                if tr is None or -tr != prev:
                    fails.append(f"{r['name']}: count {k + 1} gives away {tr}, had {prev}")
                out = True
            elif k and prev + (tr or 0) != res:
                fails.append(f"{r['name']}: count {k + 1} {prev} {tr or 0:+d} = {prev + (tr or 0)}, printed {res}")
            h.append(res)
            t.append(tr if k else None)
        hist.append(h)
        trans.append(t)
    for k in range(K):
        total = sum(h[k] or 0 for h in hist)
        if total != V:
            fails.append(f'count {k + 1}: results sum to {total}, valid poll {V} ({total - V:+d})')
        moved = sum(t[k] or 0 for t in trans)
        if k and moved:
            fails.append(f'count {k + 1}: transfers sum to {moved:+d}')
    if Q != V // (S + 1) + 1:
        fails.append(f'quota {Q}, valid poll gives {V // (S + 1) + 1}')
    names = [r['name'] for r in sheet['rows']]
    elected_at = {}
    for i in range(len(names)):
        k = next((k for k in range(K) if (hist[i][k] or 0) >= Q), None)
        if k is not None:
            elected_at[i] = k + 1
    printed = []
    for e in sheet['elected']:
        hit = [i for i, n in enumerate(names) if norm(n).startswith(norm(e))]
        if len(hit) != 1:
            fails.append(f'elected {e}: {len(hit)} rows')
        else:
            printed.append(hit[0])
    for i in printed:
        if hist[i][K - 1] is None:
            fails.append(f'{names[i]} printed elected but excluded')
        elected_at.setdefault(i, K)
    if set(elected_at) != set(printed) or len(printed) != S:
        fails.append(f'elected list {sheet["elected"]} does not match the counts ({[names[i] for i in elected_at]}, {S} seats)')
    return {'K': K, 'hist': hist, 'trans': trans, 'electedAt': elected_at, 'printedOrder': printed}, fails


def pair(rows, cands):
    """Row index -> candidate index: surname first, the first preferences telling namesakes apart."""
    def alike(r, c):
        sur = norm(r['name'].split(',')[0])
        full = norm(c['name'])
        if sur and sur in full:
            return 1.0
        return max(difflib.SequenceMatcher(None, sur, norm(' '.join(c['name'].split()[-n:]))).ratio() for n in (1, 2, 3))
    scored = sorted(((alike(r, c) + (1 if r['cells'][0][1] == c.get('first_pref') else 0), i, j)
                     for i, r in enumerate(rows) for j, c in enumerate(cands)), reverse=True)
    got, used, weak = {}, set(), []
    for s, i, j in scored:
        if i in got or j in used or s < 0.7:
            continue
        got[i] = j
        used.add(j)
        if s < 1.7:
            weak.append(f"{rows[i]['name']} ~ {cands[j]['name']}")
    return got, weak


def solve(sheet, cands, meta):
    """The same result shape as dail_sheets_solve.solve, plus the differences from the held file."""
    res, fails = close(sheet)
    if res is None:
        return {'fails': fails, 'notes': []}
    notes = []
    cc = [c for c in cands if c.get('first_pref') in (0, None) and re.search(r'ceann', str(c.get('party')), re.I)]
    cands = [c for c in cands if c not in cc]
    pairs, weak = pair(sheet['rows'], cands)
    notes += [f'paired on name or figure alone: {w}' for w in weak]
    if len(pairs) != len(sheet['rows']) or len(pairs) != len(cands):
        fails.append('not on the source file: ' + str([r['name'] for i, r in enumerate(sheet['rows']) if i not in pairs])
                     + '; not on the sheet: ' + str([c['name'] for j, c in enumerate(cands) if j not in pairs.values()]))
        return {'fails': fails, 'notes': notes}
    for i, j in pairs.items():
        if sheet['rows'][i]['cells'][0][1] != cands[j]['first_pref']:
            notes.append(f"first preference of {cands[j]['name']}: sheet {sheet['rows'][i]['cells'][0][1]}, source file {cands[j]['first_pref']}")
    ei = sum(c['first_pref'] or 0 for c in cands)
    if ei != sheet['validPoll']:
        notes.append(f"valid poll {sheet['validPoll']} (printed) vs source first preferences {ei}")
    for key in ('quota', 'electorate'):
        if meta.get(key) and sheet[key] and meta[key] != sheet[key]:
            notes.append(f'{key}: sheet {sheet[key]}, source file {meta[key]}')
    held = sorted((c for c in cands if c['elected']), key=lambda c: c.get('order') or 0)
    ours = [cands[pairs[i]]['name'] for i in res['printedOrder'] if i in pairs]
    if {c['name'] for c in held} != set(ours):
        (notes if sheet['heldWrong'] else fails).append(
            f"elected: sheet {ours}, source file {[c['name'] for c in held]}" + (f" ({sheet['heldWrong']})" if sheet['heldWrong'] else ''))
    elif [c['name'] for c in held] != ours and all(c.get('order') for c in held):
        notes.append(f"order of election: sheet {ours}, source file {[c['name'] for c in held]}")
    n = len(sheet['rows'])
    return {
        'fails': fails, 'notes': notes, 'K': res['K'], 'validPoll': sheet['validPoll'], 'quota': sheet['quota'], 'seats': sheet['seats'],
        'candidates': [{'cand': cands[pairs[i]]['name'], 'printedExact': sheet['rows'][i]['name'], 'outgoing': sheet['rows'][i]['outgoing'],
                        'counts': res['hist'][i], 'transfers': res['trans'][i], 'electedAt': res['electedAt'].get(i)} for i in range(n)],
        'nonTransferable': res['hist'][n], 'nonTransferableTransfers': res['trans'][n],
    }


def load(folder: Path):
    return [s for f in sorted(folder.glob('*.txt')) for s in parse(f.read_text(encoding='utf-8'))]
