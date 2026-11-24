#!/usr/bin/env python3
"""Identify the townlands of the 1841-1911 census tables against Civgraph's townland layers
(stream w23-townland-census): OSNI townlands (TOWNLAND_ID) for the six northern counties,
Tailte Éireann townlands (OBJECTID and GUID) for the rest.

A county gazetteer is built once from the layer, each townland given the civil parish and
barony its representative point falls in (data/maps/baronies-parishes), and cached as CSV.
A census row is matched by name within its county, preferring the townland in the printed
parish, then barony; the match kind is 'exact', 'fuzzy' (OCR or spelling, similarity >= 0.8),
'parish-fuzzy' (lower similarity but the only close name in the parish) or none. A crosswalk
file of hand decisions (census county, parish, census name -> townland id or 'none', with a
note) overrides the automatic match: renamed, split and merged townlands go there.

Usage: python townland_census_match.py --county Antrim --gazetteer-dir DIR (builds the cache)
"""
from __future__ import annotations

import argparse
import csv
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import townland_census_lib as L  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
# data/maps is not tracked: a worktree reads the mirror named by CIVGRAPH_MAPS_DIR
MAPS = os.environ.get('CIVGRAPH_MAPS_DIR') or os.path.join(REPO, 'data', 'maps')
TL_DIR = os.path.join(MAPS, 'townlands')
BP_DIR = os.path.join(MAPS, 'baronies-parishes')

NI = {'Antrim', 'Armagh', 'Down', 'Fermanagh', 'Londonderry', 'Tyrone'}
# census county -> (layer file, layer id in data/database/maps.json)
LAYER_NAME = {"King's": 'Offaly', "Queen's": 'Laois', 'Kings': 'Offaly', 'Queens': 'Laois'}


def layer_for(county):
    c = LAYER_NAME.get(county, county)
    if county in NI:
        return os.path.join(TL_DIR, f'{c}Townlands.fgb'), f'{c.lower()}-townlands'
    return os.path.join(TL_DIR, f'Townlands_{c}.fgb'), f'{c.lower()}-townlands'


def build_gazetteer(county, out_csv):
    """Write the county gazetteer CSV: id, guid, name, parish, barony, layer, x, y."""
    import geopandas as gpd
    path, layer_id = layer_for(county)
    g = gpd.read_file(path)
    if county in NI:
        g['tid'] = g['TOWNLAND_ID'].astype(str)
        g['guid'] = ''
        g['tname'] = g['TownlandName']
    else:
        g['tid'] = g['OBJECTID'].astype(str)
        g['guid'] = g['GUID'] if 'GUID' in g else ''
        g['tname'] = g['ENG_NAME_VALUE']
    g = g.to_crs(2157)
    pts = g[['tid', 'guid', 'tname']].copy()
    pts = gpd.GeoDataFrame(pts, geometry=g.geometry.representative_point(), crs=2157)
    par = gpd.read_file(os.path.join(BP_DIR, 'Civil_Parishes_Ireland_v2-lod2.fgb'))[['name_en', 'geometry']].to_crs(2157)
    bar = gpd.read_file(os.path.join(BP_DIR, 'Baronies_AllIreland.fgb'))[['Name', 'geometry']].to_crs(2157)
    j = gpd.sjoin(pts, par, how='left', predicate='within').drop(columns=['index_right'])
    j = j[~j.index.duplicated()]
    j = gpd.sjoin(j, bar, how='left', predicate='within').drop(columns=['index_right'])
    j = j[~j.index.duplicated()]
    ll = j.to_crs(4326)
    os.makedirs(os.path.dirname(out_csv), exist_ok=True)
    with open(out_csv, 'w', encoding='utf-8', newline='') as f:
        w = csv.writer(f)
        w.writerow(['id', 'guid', 'name', 'parish', 'barony', 'layer', 'lon', 'lat'])
        for (_, r), pt in zip(j.iterrows(), ll.geometry):
            w.writerow([r['tid'], r['guid'] or '', r['tname'] or '', r.get('name_en') or '', r.get('Name') or '',
                        layer_id, round(pt.x, 6), round(pt.y, 6)])
    return out_csv


def load_gazetteer(county, gdir):
    path = os.path.join(gdir, f'{county}.csv')
    if not os.path.exists(path):
        build_gazetteer(county, path)
    with open(path, encoding='utf-8', newline='') as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        r['key'] = L.norm_name(r['name'])
        r['core'] = r['key'].split('|')[0]
    return rows


def load_crosswalk(path):
    """{(county, parish key, name key): (id or 'none', note)} of hand decisions."""
    out = {}
    if not path or not os.path.exists(path):
        return out
    with open(path, encoding='utf-8', newline='') as f:
        for r in csv.DictReader(f):
            out[(r['county'], L.norm_name(r.get('parish', '')), L.norm_name(r['census_name']))] = (r['townland_id'], r.get('note', ''))
    return out


class Matcher:
    def __init__(self, county, gaz, crosswalk=None, careful=False):
        self.county = county
        self.gaz = gaz
        self.cw = crosswalk or {}
        self.careful = careful
        self._cache = {}
        self.by_core = {}
        for r in gaz:
            self.by_core.setdefault(r['core'][:3], []).append(r)

    def candidates(self, name):
        k = L.norm_name(name)
        core = k.split('|')[0]
        if not core:
            return []
        pool = self.by_core.get(core[:3], [])
        if len(pool) < 3 or True:
            pool = self.gaz
        out = []
        bg = {core[i:i + 2] for i in range(len(core) - 1)}
        for r in pool:
            if abs(len(r['core']) - len(core)) > max(3, len(core) // 3):
                continue
            if self.careful and bg:   # a cheap bigram filter before the edit distance
                rb = r.get('_bg')
                if rb is None:
                    rb = r['_bg'] = {r['core'][i:i + 2] for i in range(len(r['core']) - 1)}
                if rb and 2 * len(bg & rb) / (len(bg) + len(rb)) < 0.3:
                    continue
            s = L.name_similarity(name, r['name'])
            if s >= 0.55:
                out.append((s, r))
        return out

    def match(self, name, parish=None, barony=None, near=None):
        """(townland row or None, kind, score). near: (lon, lat) of the townlands matched just
        before in the same printed group, which settles two townlands of one name."""
        cw = None
        for v in ([name] + label_variants(name)) if self.careful else [name]:
            cw = self.cw.get((self.county, L.norm_name(parish or ''), L.norm_name(v))) or \
                self.cw.get((self.county, '', L.norm_name(v)))
            if cw:
                break
        if cw:
            tid = cw[0]
            if tid == 'none':
                return None, 'crosswalk-none', 1.0
            row = next((r for r in self.gaz if r['id'] == tid), None)
            return row, 'crosswalk', 1.0
        if self.careful:
            return self.match_careful(name, parish, barony, near)
        cands = self.candidates(name)
        if not cands:
            return None, 'none', 0.0
        scored = []
        for s, r in cands:
            ps = L.name_similarity(parish, r['parish']) if parish and r['parish'] else 0
            bs = L.name_similarity(barony, r['barony']) if barony and r['barony'] else 0
            scored.append((s + (0.3 if ps >= 0.75 else 0) + (0.1 if bs >= 0.75 else 0), s, ps, r))
        scored.sort(key=lambda t: -t[0])
        top, s, ps, r = scored[0]
        tied = [t for t in scored[1:] if abs(t[0] - top) < 1e-9 and t[3]['id'] != r['id']]
        if tied:
            return r, 'ambiguous', s
        if s >= 0.999:
            return r, 'exact', s
        if s >= 0.8:
            return r, 'fuzzy', s
        if ps >= 0.75 and s >= 0.6:
            # only accept if it is clearly the closest name within the parish
            inpar = [t for t in scored if t[2] >= 0.75]
            if len(inpar) == 1 or inpar[0][1] - inpar[1][1] >= 0.15:
                return r, 'parish-fuzzy', s
        return None, 'none', s

    # -- pass 2: label variants, the printed parish first, no guess between equals ------------

    def _nearest(self, rows, near):
        """The one of equally named townlands clearly nearest (half the distance of the next)
        to the townlands matched beside it, or None."""
        if not near:
            return None
        d = sorted(((_dist(r, near), i) for i, r in enumerate(rows)), key=lambda t: (t[0] is None, t[0]))
        if d[0][0] is None or len(d) < 2 or d[1][0] is None or d[0][0] * 4 > d[1][0]:
            return None
        return rows[d[0][1]]

    def _cands(self, name):
        if name not in self._cache:
            self._cache[name] = self.candidates(name)
        return self._cache[name]

    def match_careful(self, name, parish=None, barony=None, near=None):
        """(townland row or None, kind, score). The label is cleaned of the words and marks
        the tables print beside names ('Townland', ditto marks, footnote letters) and of
        trailing OCR specks; each variant is matched first among the townlands of the
        printed parish (similarity >= 0.6, clearly the closest there), then in the county
        (similarity >= 0.8). Two equally close townlands give no match ('ambiguous')."""
        best = None
        for v in label_variants(name):
            got = self._match_variant(v, parish, barony, near)
            if got[0] is not None and (best is None or best[0] is None or got[2] > best[2]):
                best = got
            elif best is None:
                best = got
        return best or (None, 'none', 0.0)

    def _match_variant(self, name, parish, barony, near=None):
        cands = self._cands(name)
        if not cands:
            return None, 'none', 0.0
        if parish:
            inpar = sorted(((s, r) for s, r in cands if r['parish'] and
                            (r['parish'] == parish or L.name_similarity(parish, r['parish']) >= 0.85)),
                           key=lambda t: -t[0])
            if inpar and inpar[0][0] >= 0.6:
                s, r = inpar[0]
                rival = [t for t in inpar[1:] if t[1]['id'] != r['id'] and s - t[0] < (0.001 if s >= 0.999 else 0.1)]
                if rival:
                    pick = self._nearest([r] + [t[1] for t in rival], near)
                    if pick is not None:
                        return pick, 'near', s
                    return None, 'ambiguous', s
                return r, 'exact' if s >= 0.999 else ('fuzzy' if s >= 0.8 else 'parish-fuzzy'), s
        scored = sorted(((s + (0.05 if barony and r['barony'] and L.name_similarity(barony, r['barony']) >= 0.75 else 0), s, r)
                         for s, r in cands if s >= 0.8), key=lambda t: -t[0])
        if not scored:
            return None, 'none', max(s for s, _ in cands)
        top, s, r = scored[0]
        rival = [t[2] for t in scored[1:] if t[2]['id'] != r['id'] and top - t[0] < 0.03]
        if rival:
            pick = self._nearest([r] + rival, near)
            if pick is not None:
                return pick, 'near', s
            return None, 'ambiguous', s
        return r, 'exact' if s >= 0.999 else 'fuzzy', s


def _dist(r, near):
    try:
        return ((float(r['lon']) - near[0]) * 0.6) ** 2 + (float(r['lat']) - near[1]) ** 2
    except (KeyError, TypeError, ValueError):
        return None


JUNK = re.compile(r"\b(?:Town\s*-?\s*land|T['’`.]?\s*land|Tland|Td)\b\.?|„|,,|\"|“|”|\((?:[a-z]\d?|\d)\)|[|\[\]{}<>=+~_©®@�]")


def label_variants(name):
    """The cleaned label, and the label without one or two trailing OCR specks; for 'A or B'
    names also A and B."""
    t = L.clean_label(JUNK.sub(' ', name or ''))
    out = [t] if t else []
    toks = t.split()
    for k in (1, 2):
        if len(toks) > k and sum(ch.isalpha() for ch in ' '.join(toks[:-k])) >= 4:
            tail = toks[-k:]
            if all(len(re.sub(r'[^A-Za-z]', '', x)) <= 3 or not x[:1].isupper() for x in tail):
                out.append(L.clean_label(' '.join(toks[:-k])))
    if re.search(r'\bor\b', t):
        a, b = re.split(r'\bor\b', t, 1)
        out += [L.clean_label(a), L.clean_label(b)]
    seen = []
    for v in out:
        if v and v not in seen:
            seen.append(v)
    return seen


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--county', required=True)
    ap.add_argument('--gazetteer-dir', required=True)
    a = ap.parse_args()
    p = build_gazetteer(a.county, os.path.join(a.gazetteer_dir, f'{a.county}.csv'))
    print(p, file=sys.stderr)


if __name__ == '__main__':
    main()
