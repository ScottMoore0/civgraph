#!/usr/bin/env python3
"""Pure helpers for the townland census series 1841-1911 (stream w23-townland-census, "Stage 4"):
reading printed counts from OCR text, choosing each row's values so that its own arithmetic
holds (males + females = persons; inhabited + uninhabited + building = houses), checking a run
of townlands against the printed parish or district total, and normalising townland names for
matching.

Nothing here reads or writes files. Unit tests: tests/unit/townland-census.test.mjs.
"""
from __future__ import annotations

import itertools
import re
import unicodedata

# ---------------------------------------------------------------------------------------------
# Counts as printed

# Digit pairs this typeface confuses under OCR (each way).
CONFUSABLE = {
    '0': '869', '1': '47', '2': '973', '3': '852', '4': '19', '5': '6389', '6': '5089',
    '7': '12', '8': '3069', '9': '2086',
}


def parse_count(text):
    """A printed count from one OCR reading: '1,529' -> 1529, '.' -> 0 (the volumes print a dot
    for none), '' or None -> None. Stray marks are dropped; a reading with no digits is None
    unless it is only dots."""
    if text is None:
        return None
    s = str(text).strip()
    if not s:
        return None
    if re.fullmatch(r'[.\s·,]+', s) and '.' in s:
        return 0
    digits = re.sub(r'[^0-9]', '', s)
    if not digits:
        return None
    if len(digits) > 6:
        return None   # no townland, town or parish prints a seven-figure count
    if len(digits) >= 5 and len(set(digits)) == 1:
        return None   # a rule or a brace read as a run of one digit
    return int(digits)


def single_token(text):
    """The reading of a cell expected to hold one count: the longest digit run, or None when the
    reading holds two separate numbers (a merged or misplaced row)."""
    if text is None:
        return None
    toks = [t for t in re.split(r'\s+', str(text).strip()) if t]
    nums = [t for t in toks if re.search(r'\d', t)]
    if len(nums) > 1:
        return None
    if not nums:
        return '.' if any('.' in t for t in toks) else None
    return nums[0]


def digit_variants(value, max_edits=1):
    """Values reachable from `value` by changing up to max_edits digits to a confusable one,
    with the number of edits: [(value, edits)]."""
    s = str(value)
    out = {value: 0}
    frontier = {s: 0}
    for e in range(1, max_edits + 1):
        nxt = {}
        for t in frontier:
            for i, ch in enumerate(t):
                for alt in CONFUSABLE.get(ch, ''):
                    u = t[:i] + alt + t[i + 1:]
                    if u[0] == '0' and len(u) > 1:
                        continue
                    v = int(u)
                    if v not in out:
                        out[v] = e
                        nxt[u] = e
        frontier = nxt
    return sorted(out.items(), key=lambda kv: (kv[1], kv[0]))


PASS_WEIGHT = {'h': 1.0, 'f': 1.0, 'g': 0.8}


def cell_candidates(readings, max_edits=1, nglyph=None, weights=None):
    """Candidate values of one cell from its readings {pass: text}: {value: support}.
    A value scores the summed weight of the passes reading it (Tesseract half and full
    resolution 1 each, the glyph reader 0.8 or as given in weights), plus 0.5 when its digit
    count equals the cell's glyph count (nglyph); confusable one-digit variants of a read value
    score -1 per edit (-0.5 with the glyph count). A cell no pass reads, with no glyphs, is 0."""
    w = dict(PASS_WEIGHT)
    if weights:
        w.update(weights)
    votes = {}
    for p, text in readings.items():
        v = parse_count(single_token(text))
        if v is None:
            continue
        votes[v] = votes.get(v, 0) + w.get(p[0], 1.0)
    if not nglyph and all(v == 0 for v in votes):
        return {0: 1.5}   # blank or a printed dot: none
    cands = {}
    for v, n in votes.items():
        if nglyph is not None and len(str(v)) == max(nglyph, 1) and (v or nglyph):
            n += 0.5
        elif nglyph and len(str(v)) != nglyph:
            n -= 0.75   # a digit dropped or doubled: the cell shows another number of glyphs
        cands[v] = n
    for v in list(votes):
        for alt, e in digit_variants(v, max_edits):
            if e and alt not in cands:
                cands[alt] = -e + (0.5 if nglyph is not None and len(str(alt)) == nglyph else 0)
    return cands


# ---------------------------------------------------------------------------------------------
# A row's own arithmetic

def check_row(values, constraints):
    """Each constraint (parts, total) holds: sum of parts == total. Missing values count as 0
    for parts; a missing total fails only when the parts sum to more than 0."""
    for parts, total in constraints:
        s = sum((values.get(p) or 0) for p in parts)
        t = values.get(total)
        if t is None:
            if s:
                return False
        elif s != t:
            return False
    return True


DERIVED = -3.0


def _top(cc, n):
    return sorted(cc.items(), key=lambda kv: (-kv[1], kv[0]))[:n] if cc else []


def solve_constraint(cands, parts, total, keep=4, width=6):
    """Solutions of one constraint: [(score, {col: value}, derived cols)], best first. Every
    member takes a candidate value, or one member is derived from the others (scored by its
    own support for that value if any, else DERIVED)."""
    cols = list(parts) + [total]
    opts = {c: _top(cands.get(c) or {}, width) for c in cols}
    found = {}

    def add(score, vals, der):
        key = tuple(vals[c] for c in cols)
        if key not in found or found[key][0] < score:
            found[key] = (score, vals, der)

    for target in cols:
        others = [c for c in cols if c != target]
        if any(not opts[c] for c in others):
            continue
        for combo in itertools.product(*(opts[c] for c in others)):
            vals = {c: v for c, (v, _) in zip(others, combo)}
            sc = sum(s for _, s in combo)
            if target == total:
                dv = sum(vals[p] for p in parts)
            else:
                dv = vals[total] - sum(vals[p] for p in parts if p != target)
            if dv < 0:
                continue
            sup = (cands.get(target) or {}).get(dv)
            vals[target] = dv
            add(sc + (sup if sup is not None else DERIVED), vals,
                () if sup is not None and sup >= 1 else (target,))
    return sorted(found.values(), key=lambda t: -t[0])[:keep]


def solve_row(cands, constraints, keep=4):
    """Choose a value for every constrained column of a row from its candidates
    {col: {value: score}} so that each constraint holds, maximising the summed score.
    Constraints must not share columns. Returns up to `keep` (score, {col: value}, derived)
    solutions: the best, then the best with one constraint taking its next solution."""
    per = []
    for parts, total in constraints:
        sols = solve_constraint(cands, parts, total, keep)
        if not sols:
            return []
        per.append(sols)
    best_score = sum(s[0][0] for s in per)
    best_vals, best_der = {}, ()
    for s in per:
        best_vals.update(s[0][1])
        best_der += s[0][2]
    out = [(best_score, best_vals, best_der)]
    for i, s in enumerate(per):
        for alt in s[1:]:
            v = dict(best_vals)
            v.update(alt[1])
            der = tuple(d for k, x in enumerate(per) if k != i for d in x[0][2]) + alt[2]
            out.append((best_score - s[0][0] + alt[0], v, der))
    out.sort(key=lambda t: -t[0])
    return out[:max(keep, len(constraints) * 3 + 1)]


def plausibility(vals):
    """A penalty (<= 0) for row values unlikely in a townland: one sex over three times the
    other in a population of 20 or more."""
    pen = 0.0
    for k, v in vals.items():
        if k.startswith('p') and k[1:].isdigit() and v and v >= 20:
            m, f = vals.get('m' + k[1:]), vals.get('f' + k[1:])
            if m is not None and f is not None and (m > 3 * f + 10 or f > 3 * m + 10):
                pen -= 2.0
    return pen


def best_value(cands):
    """The top candidate of an unconstrained cell, or None."""
    if not cands:
        return None
    return max(cands.items(), key=lambda kv: (kv[1], -kv[0]))[0]


# ---------------------------------------------------------------------------------------------
# Runs of townlands against printed totals

def fix_column(values, alts, diff, max_rows=3):
    """Make one column of a run add up: values, the chosen value per row; alts, per row, the
    other values its readings allow; diff, printed total minus the sum. Returns
    {row index: new value} changing as few rows as possible (at most max_rows), or None when
    no combination fits or more than one smallest combination does."""
    moves = []
    for i, al in enumerate(alts):
        for a in al:
            d = a - (values[i] or 0)
            if d:
                moves.append((i, a, d))
    for k in range(1, max_rows + 1):
        found = []
        for combo in itertools.combinations(moves, k):
            if len({m[0] for m in combo}) < k:
                continue
            if sum(m[2] for m in combo) == diff:
                found.append(combo)
                if len(found) > 1:
                    break
        if len(found) == 1:
            return {i: a for i, a, _ in found[0]}
        if len(found) > 1:
            return None
        if len(moves) > 60 and k >= 2:
            break
    return None


def sum_segment(rows, cols):
    """Column sums of rows (dicts col -> value), missing as 0."""
    return {c: sum((r.get(c) or 0) for r in rows) for c in cols}


def fix_segment(rows, alts, total, cols, max_swaps=2):
    """Make a run of rows add up to a printed total by swapping in alternative row solutions.
    rows: chosen {col: value} per row; alts: per row, a list of (score, {col: value}) other
    solutions, best first; total: {col: value}. Returns (rows, swaps, residual) where swaps is a
    list of (row index, alternative index) and residual the columns still off {col: diff}."""
    s = sum_segment(rows, cols)
    use = [c for c in cols if total.get(c) is not None]
    r0 = tuple(total[c] - s[c] for c in use)
    if not any(r0):
        return rows, [], {}
    moves = {}
    for i, al in enumerate(alts):
        for j, (_, v) in enumerate(al):
            d = tuple((v.get(c) if c in v else rows[i].get(c) or 0) - (rows[i].get(c) or 0) for c in use)
            if any(d):
                moves.setdefault(d, []).append((i, j))
    hit = None
    if r0 in moves:
        hit = [moves[r0][0]]
    elif max_swaps >= 2:
        for d1, ms in moves.items():
            need = tuple(a - b for a, b in zip(r0, d1))
            for m2 in moves.get(need, []):
                m1 = next((m for m in ms if m[0] != m2[0]), None)
                if m1:
                    hit = [m1, m2]
                    break
            if hit:
                break
    if hit:
        new = list(rows)
        for i, j in hit:
            new[i] = {**rows[i], **alts[i][j][1]}
        return new, hit, {}
    return rows, [], {c: d for c, d in zip(use, r0) if d}


# ---------------------------------------------------------------------------------------------
# Names

_DITTO = re.compile(r'^[\s,."\'”“`]+$')


def clean_label(text):
    """A row label as printed, without dot leaders, footnote marks and OCR specks."""
    if not text:
        return ''
    s = str(text)
    s = re.sub(r'\((?:[a-z]\d?|[a-z]\'|\d|[^)]{0,2})\)', ' ', s)     # (a) (b1) () notes
    s = re.sub(r'[|_~�*†‡§¶]', ' ', s)
    s = re.sub(r'(?:\s*[.,:;\-=]\s*){2,}$', '', s)                    # trailing leaders
    s = re.sub(r'\s+[.,:;\'"]+(?=\s|$)', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip(' .,:;-=\'"')
    return s


def norm_name(text):
    """A matching key for a townland name: lower case, no accents, no punctuation or spaces,
    'Upper'/'Lower'/'Middle'/'North'... kept as words at the end."""
    if not text:
        return ''
    s = unicodedata.normalize('NFKD', str(text))
    s = ''.join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = s.replace('&', ' and ')
    s = re.sub(r'\b(townland|td|tl)\b\.?', ' ', s)
    s = re.sub(r"[’'`]", '', s)
    s = re.sub(r'[^a-z0-9]+', ' ', s).strip()
    words = s.split()
    QUAL = {'upper', 'lower', 'middle', 'north', 'south', 'east', 'west', 'great', 'little',
            'big', 'beg', 'more', 'demesne', 'glebe', 'and', 'or', 'island', 'isle'}
    ABBR = {'upr': 'upper', 'lr': 'lower', 'lwr': 'lower', 'mid': 'middle', 'n': 'north',
            's': 'south', 'e': 'east', 'w': 'west', 'gt': 'great', 'lt': 'little', 'lit': 'little',
            'dem': 'demesne', 'isl': 'island', 'st': 'saint'}
    words = [ABBR.get(w, w) for w in words]
    core = [w for w in words if w not in QUAL]
    qual = sorted(w for w in words if w in QUAL and w not in ('and', 'or'))
    return ''.join(core) + ('|' + '|'.join(qual) if qual else '')


def name_similarity(a, b):
    """0..1 similarity of two names (normalised keys), by edit distance on the core."""
    ka, kb = norm_name(a), norm_name(b)
    if not ka or not kb:
        return 0.0
    if ka == kb:
        return 1.0
    ca, qa = (ka.split('|', 1) + [''])[:2]
    cb, qb = (kb.split('|', 1) + [''])[:2]
    d = levenshtein(ca, cb)
    sim = 1 - d / max(len(ca), len(cb), 1)
    if qa != qb:
        sim -= 0.15
    return max(0.0, sim)


def levenshtein(a, b):
    if a == b:
        return 0
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def acres(a, r=0, p=0):
    """Statute acres from acres, roods and perches."""
    if a is None:
        return None
    return round(a + (r or 0) / 4 + (p or 0) / 160, 4)


def parse_area(text):
    """'1,529 2 34' -> (1529, 2, 34); a reading run together ('315118') is split when the
    roods (0-3) and perches (0-39) can be read off the end. None if it cannot be read."""
    if not text:
        return None
    s = re.sub(r'[^0-9, ]', ' ', str(text))
    toks = [t.replace(',', '') for t in s.split() if t.replace(',', '')]
    if len(toks) >= 3:
        a, r, p = toks[-3], toks[-2], toks[-1]
        if a.isdigit() and r.isdigit() and p.isdigit() and int(r) < 4 and int(p) < 40:
            return int(a), int(r), int(p)
    joined = ''.join(toks)
    if len(joined) >= 3 and joined.isdigit():
        for plen in (2, 1):
            if len(joined) < plen + 2:
                continue
            p = joined[-plen:]
            r = joined[-plen - 1]
            a = joined[:-plen - 1]
            if int(r) < 4 and int(p) < 40 and (plen == 1 or p[0] != '0' or True):
                return int(a), int(r), int(p)
    return None
