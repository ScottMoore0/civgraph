#!/usr/bin/env python3
"""Cross-reading of the townland census volumes (stream w23-townland-census, pass 2): every
figure is printed at least twice, in its own year's volume and as the 'previous census'
column of the next (1851 in the 1851 and 1891 volumes; 1881 in 1891 and 1901; 1891 in 1891,
1901 and 1911; 1901 in 1901 and 1911).

Given each volume's records with their townland ids (townland_census_series.py), this
module lists, for every printed cell whose townland is read once in its volume, the values
the other volumes print for the same townland and year (agreeing or not). The volume reader
(townland_census_pass2.py) scores those values against the cell image and may take one when it
is plausible there and a printed total needs it; agreement is reported per year.
"""
from __future__ import annotations

from collections import defaultdict

# (volume, field) pairs that print the same figure
SAME = {
    1851: [('1851', 'p1851'), ('1891', 'p1851')],
    1881: [('1891', 'p1881'), ('1901', 'p1881')],
    1891: [('1891', 'p1891'), ('1901', 'p1891'), ('1911', 'p1891')],
    1901: [('1901', 'p1901'), ('1911', 'p1901')],
}


def fields_for(year):
    out = []
    for vol, f in SAME[year]:
        out.append((vol, f, 'h' + f[1:]))
    return out


def by_townland(rows):
    """{(volume, townland id): [records]} of townland rows with an id."""
    out = defaultdict(list)
    for r in rows:
        if r.get('kind') == 'townland' and r.get('townland_id'):
            out[(r['_volume'], r['townland_id'])].append(r)
    return out


def compare(vol_records):
    """vol_records {volume: [records with townland_id]} -> (proposals, agreement).
    proposals {volume: {(part, page, y): {field: {values}}}}; agreement {year: {field kind: [agree, compared]}}."""
    rows = []
    for v, recs in vol_records.items():
        for r in recs:
            r['_volume'] = v
            rows.append(r)
    idx = by_townland(rows)
    props = defaultdict(lambda: defaultdict(lambda: defaultdict(set)))
    agree = {}
    for year in SAME:
        pairs = fields_for(year)
        for kind, fi in (('persons', 1), ('houses', 2)):
            a = n = 0
            ids = {tid for (v, tid) in idx if any(v == p[0] for p in pairs)}
            for tid in ids:
                vals = {}
                for vol, pf, hf in pairs:
                    recs = idx.get((vol, tid))
                    if not recs:
                        continue
                    f = pf if fi == 1 else hf
                    got = [r['values'].get(f) for r in recs]
                    if any(x is None for x in got):
                        continue
                    vals[vol] = (sum(got), recs, f)
                vs = list(vals.items())
                for i in range(len(vs)):
                    for j in range(i + 1, len(vs)):
                        n += 1
                        a += vs[i][1][0] == vs[j][1][0]
                for vol, (tot, recs, f) in vals.items():
                    if len(recs) != 1:
                        continue
                    for vol2, (tot2, _, _) in vals.items():
                        # every other volume's figure, agreeing or not: the reader takes a
                        # differing one as a candidate, and checks its re-readings against all
                        if vol2 != vol:
                            props[vol][(recs[0].get('part', 1), recs[0]['page'], recs[0]['y'])][f].add(tot2)
            agree.setdefault(year, {})[kind] = [a, n]
    return props, agree
