"""The place lookup of the Civgraph Elections app (owner decision O-B, 29 Nov 2026).

A visitor types a Northern Ireland postcode district or sector (BT9, BT9 5) or a Republic townland
or electoral division name, and sees every constituency, ward or division that place was in and
who won each time. Nothing a visitor types leaves Civgraph: this build resolves every place
against the boundary layers ahead of time, by area, and the site looks the answer up.

For each place and each boundary layer that elections are matched to (the election manifest's
layerId and councilLayerId), the share of the place's area in each feature of the layer, in Irish
Transverse Mercator (EPSG:2157). A place wholly inside one feature has share 1; a place that spans
boundaries lists each part of at least 2 per cent, or of at least 1 km2 and 0.2 per cent (smaller
parts are where two maps drawn at different scales disagree about a shared line).

Places (all held and licensed; no address data of any kind):
  NI postcode districts and sectors   --postcodes DIR: the area maps (districts and sectors,
                                      Irish Grid FlatGeobuf), compiled by Civgraph from open lines
  Republic townlands                  data/maps/townlands/Townlands_<County>.fgb (Tailte Eireann, CC BY 4.0)
  Republic electoral divisions        data/maps/electoral-divisions/2022_CSO_EDs_<Province>.fgb (Tailte Eireann / CSO, CC BY 4.0)

Written to --out-dir (default tmp/open-data/lookup, gitignored), the R2 layout under
data/elections-lookup/v1/ (packages/config ELECTION_DATA.lookup), uploaded only with the owner's
approval:
  index.json            the layers (each with the election layer ids that share its file), counts, credits
  names/<xx>.json       the names index, by the first two letters of the folded name:
                        [id, name, kind, county, ed, district]
  places/<nnn>.json     id -> {name, kind, county, ed, district, parts: [[layer index, feature id,
                        share in thousandths], ...]}; the file of an id is place-lookup.mjs shardOf

The folding of names is the twin of packages/core/src/place-lookup.mjs foldPlaceName (held equal by
tests/unit/place-lookup.test.mjs over tests/fixtures/place-lookup/fold-cases.json).

  python scripts/build/elections-app/place_lookup.py --repo <a full checkout> --postcodes DIR
      [--manifest tmp/records/elections-test2.json] [--out-dir DIR] [--kinds townland,ed,postcode]
      [--counties Carlow,Laois] (a part, for a quick run)
"""
import argparse
import glob
import json
import os
import re
import sys
import unicodedata

import geopandas as gpd
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
WORKTREE = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
ITM = 2157
MIN_SHARE = 0.02
MIN_AREA_M2 = 1_000_000
MIN_AREA_SHARE = 0.002
SHARDS = 256
FOLD_CASES = os.path.join(WORKTREE, 'tests', 'fixtures', 'place-lookup', 'fold-cases.json')


def fold_place_name(value):
    """Accents dropped, lowercase, "&" as "and", "St." as "saint", every run of other characters one space."""
    s = unicodedata.normalize('NFKD', str(value or ''))
    s = ''.join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = s.replace('&', ' and ')
    s = re.sub(r"['\u2019]", '', s)
    s = re.sub(r'[^a-z0-9]+', ' ', s).strip()
    s = re.sub(r'^st (?=\S)', 'saint ', s)
    s = re.sub(r' st (?=\S)', ' saint ', s)
    return s


def name_key(folded):
    """The names shard of a folded name: its first two letters or digits."""
    compact = folded.replace(' ', '')
    return (compact[:2] or '__').ljust(2, '_')


def townland_key(row):
    """A townland's id within its county: OBJECTID; a few Tailte rows lack it, and take the boundary id
    (b<BDY_ID>) or, lacking that too, the GUID (g<GUID>). Every row with an OBJECTID keeps the id it had."""
    if row.OBJECTID == row.OBJECTID and row.OBJECTID is not None:
        return str(int(row.OBJECTID))
    if row.BDY_ID == row.BDY_ID and row.BDY_ID is not None:
        return 'b' + str(int(row.BDY_ID))
    return 'g' + str(row.GUID)


def shard_of(place_id):
    """FNV-1a (32 bits) of the id, modulo SHARDS: the twin of place-lookup.mjs shardOf (ids are ASCII)."""
    h = 0x811c9dc5
    for ch in place_id:
        h ^= ord(ch)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h % SHARDS


def display_case(name):
    """An all-capitals name in title case: each word's first letter, and the letter after O' or Mac-less hyphens."""
    s = str(name or '').strip()
    if not s or s != s.upper():
        return s
    out = s.lower()
    out = re.sub(r"(^|[\s\-(/])([a-z])", lambda m: m.group(1) + m.group(2).upper(), out)
    out = re.sub(r"\b([OD])'([a-z])", lambda m: m.group(1).upper() + "'" + m.group(2).upper(), out, flags=re.I)
    return out


def feature_id(value):
    """A feature's id as the records store it (contest_features.feature_id, text): 64.0 is "64"."""
    if value is None:
        return None
    if isinstance(value, float):
        if value != value:
            return None
        if value.is_integer():
            return str(int(value))
    return str(value)


def read(path):
    g = gpd.read_file(path)
    # civ_fid: a feature's place in its file, 0 first (the tiles' promoteId where the source has no id).
    g['_row'] = range(len(g))
    if g.crs is None:
        g = g.set_crs(4326)
    g = g.to_crs(ITM)
    g = g[g.geometry.notna() & ~g.geometry.is_empty].copy()
    g['geometry'] = g.geometry.make_valid()
    return g


def maps_by_id(repo):
    """Every map of data/database/maps.json (composite children too), by id."""
    with open(os.path.join(repo, 'data', 'database', 'maps.json'), encoding='utf-8') as fh:
        data = json.load(fh)
    out = {}

    def walk(o):
        if isinstance(o, list):
            for x in o:
                walk(x)
        elif isinstance(o, dict):
            if isinstance(o.get('id'), str) and isinstance(o.get('files'), dict):
                out.setdefault(o['id'], o)
            for v in o.values():
                if isinstance(v, (list, dict)):
                    walk(v)
    walk(data)
    return out


def election_layers(manifest_path, repo):
    """The boundary files elections are matched to: {file: {layerIds, promoteId}}, from the manifest's
    layerId and councilLayerId (elections only, not referendums) and render/metadata/maps-test.json."""
    with open(manifest_path, encoding='utf-8') as fh:
        manifest = json.load(fh)
    wanted = set()
    for e in manifest.get('elections', []):
        if e.get('contestType') not in (None, 'election'):
            continue
        if e.get('layerId'):
            wanted.add(e['layerId'])
        council = e.get('councilLayerId')
        for v in (council.values() if isinstance(council, dict) else [council]):
            if v:
                wanted.add(v)
    with open(os.path.join(WORKTREE, 'render', 'metadata', 'maps-test.json'), encoding='utf-8') as fh:
        layers = {l['id']: l for l in json.load(fh)['layers']}
    maps = maps_by_id(repo)
    files = {}
    missing = []
    for lid in sorted(wanted):
        layer = layers.get(lid)
        if not layer:
            missing.append(lid)
            continue
        path = os.path.join(repo, layer['sourceFile']) if layer.get('sourceFile') else None
        if not path or not os.path.exists(path):
            m = maps.get(layer.get('sourceMapId')) or maps.get(layer.get('aliasOf'))
            url = (m or {}).get('files', {}).get('fgb') or ''
            hit = re.search(r'/data/maps/(.+\.fgb)$', url)
            path = os.path.join(repo, 'data', 'maps', *hit.group(1).split('/')) if hit else None
        if not path or not os.path.exists(path):
            missing.append(lid)
            continue
        entry = files.setdefault(os.path.normpath(path), {'layerIds': [], 'promoteId': layer.get('promoteId') or 'id'})
        entry['layerIds'].append(lid)
    return files, missing


def read_places(args):
    """Every place, as one GeoDataFrame: id, name, alt (the Irish name), kind, county, district, geometry."""
    parts = []
    kinds = set(args.kinds.split(','))
    if 'postcode' in kinds:
        if not args.postcodes:
            sys.exit('--postcodes DIR is needed for the postcode areas (or leave postcode out of --kinds)')
        d = read(glob.glob(os.path.join(args.postcodes, '*districts*irishgrid*.fgb'))[0])
        parts.append(gpd.GeoDataFrame({'id': 'pc-' + d['district'], 'name': d['district'], 'alt': '', 'kind': 'postcode-district',
                                       'county': '', 'district': '', 'geometry': d.geometry}, crs=ITM))
        s = read(glob.glob(os.path.join(args.postcodes, '*sectors*irishgrid*.fgb'))[0])
        parts.append(gpd.GeoDataFrame({'id': 'pc-' + s['sector'].str.replace(' ', '-'), 'name': s['sector'], 'alt': '', 'kind': 'postcode-sector',
                                       'county': '', 'district': s['district'], 'geometry': s.geometry}, crs=ITM))
    counties = set(c.lower() for c in args.counties.split(',')) if args.counties else None
    if 'townland' in kinds:
        for path in sorted(glob.glob(os.path.join(args.repo, 'data', 'maps', 'townlands', 'Townlands_*.fgb'))):
            county = os.path.basename(path)[len('Townlands_'):-len('.fgb')]
            if '-lod' in county or county in ('AllIreland',) or county.startswith('Cities') or (counties and county.lower() not in counties):
                continue
            t = read(path)
            t['geometry'] = t.geometry.simplify(2)
            parts.append(gpd.GeoDataFrame({
                'id': ['tl-' + county.lower() + '-' + townland_key(r) for r in t[['OBJECTID', 'BDY_ID', 'GUID']].itertuples()],
                'name': t['ENG_NAME_VALUE'].map(display_case), 'alt': t['GLE_NAME_VALUE'].fillna(''),
                'kind': 'townland', 'county': county, 'district': '', 'geometry': t.geometry}, crs=ITM))
    eds = None
    if 'ed' in kinds or 'townland' in kinds:
        frames = [read(p) for p in sorted(glob.glob(os.path.join(args.repo, 'data', 'maps', 'electoral-divisions', '2022_CSO_EDs_*.fgb'))) if '-lod' not in p]
        eds = gpd.GeoDataFrame(pd.concat(frames, ignore_index=True), crs=ITM)
        eds['county'] = eds['COUNTY_ENGLISH'].map(display_case)
        if counties:
            eds = eds[eds['county'].str.lower().isin(counties)]
        eds = eds.dissolve(by='ED_ID_STR', as_index=False, aggfunc='first')
        eds['geometry'] = eds.geometry.simplify(2)
        if 'ed' in kinds:
            parts.append(gpd.GeoDataFrame({'id': 'ed-' + eds['ED_ID_STR'], 'name': eds['ED_ENGLISH'].map(display_case), 'alt': eds['ED_GAEILGE'].fillna('').map(display_case),
                                           'kind': 'ed', 'county': eds['county'], 'district': '', 'geometry': eds.geometry}, crs=ITM))
    places = gpd.GeoDataFrame(pd.concat(parts, ignore_index=True), crs=ITM)
    places['area'] = places.geometry.area
    places = places[places['area'] > 0].reset_index(drop=True)
    return places, eds


def with_fallback_ids(layer, key, layer_ids):
    """The layer with an id for each feature that has none in its id property: "<layer id>-test-<row>",
    the id the election features are matched under (contest_features.feature_id). Northern
    Ireland's 25 constituencies of 1885 have no OBJECTID, so a BT postcode found no Westminster
    contest before 1922 (Elections benchmark of 6 Dec 2026, bug 5). One copy a layer id where
    several layers share the file."""
    blank = layer[key].isna()
    if not blank.any():
        return layer
    known = layer[~blank].assign(**{key: layer.loc[~blank, key].map(feature_id)})
    rows = [known] + [layer[blank].assign(**{key: [f'{lid}-test-{i}' for i in layer.index[blank]]}) for lid in sorted(layer_ids)]
    return gpd.GeoDataFrame(pd.concat(rows), crs=layer.crs)


def shares(places, layer, key):
    """[(place id, feature id, share)] for every place and the features it falls in."""
    lay = layer[[key, 'geometry']].rename(columns={key: 'fid'})
    lay = lay[lay['fid'].notna()]
    out = []
    inside = gpd.sjoin(places[['id', 'geometry']], lay, predicate='within', how='inner')
    done = set()
    for r in inside.itertuples():
        if r.id in done:
            continue
        done.add(r.id)
        out.append((r.id, feature_id(r.fid), 1.0))
    rest = places[~places['id'].isin(done)]
    if len(rest):
        inter = gpd.overlay(rest[['id', 'area', 'geometry']], lay, how='intersection', keep_geom_type=True)
        inter['a'] = inter.geometry.area
        grouped = inter.groupby(['id', 'fid'], as_index=False).agg({'a': 'sum', 'area': 'first'})
        for r in grouped.itertuples():
            share = r.a / r.area if r.area else 0
            if share >= MIN_SHARE or (r.a >= MIN_AREA_M2 and share >= MIN_AREA_SHARE):
                out.append((r.id, feature_id(r.fid), min(share, 1.0)))
    return out


def townland_eds(places, eds):
    """Townland id -> the name of the electoral division holding most of it."""
    tl = places[places['kind'] == 'townland']
    if eds is None or not len(tl):
        return {}
    pairs = shares(tl, eds.assign(edname=eds['ED_ENGLISH'].map(display_case)), 'edname')
    best = {}
    for pid, name, share in pairs:
        if share > best.get(pid, (None, -1))[1]:
            best[pid] = (name, share)
    return {k: v[0] for k, v in best.items()}


def check_fold_cases():
    if not os.path.exists(FOLD_CASES):
        return
    with open(FOLD_CASES, encoding='utf-8') as fh:
        for case in json.load(fh)['cases']:
            got = fold_place_name(case['input'])
            if got != case['folded']:
                sys.exit(f'fold_place_name({case["input"]!r}) = {got!r}, the JavaScript twin says {case["folded"]!r}')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--repo', default=os.environ.get('CIVGRAPH_DATA_ROOT', WORKTREE), help='the checkout holding the gitignored boundary files')
    ap.add_argument('--manifest', default=os.path.join(WORKTREE, 'tmp', 'records', 'elections-test2.json'))
    ap.add_argument('--postcodes', default=os.environ.get('CIVGRAPH_POSTCODE_AREAS', ''))
    ap.add_argument('--out-dir', default=os.path.join(WORKTREE, 'tmp', 'open-data', 'lookup'))
    ap.add_argument('--kinds', default='postcode,townland,ed')
    ap.add_argument('--counties', default='')
    args = ap.parse_args()
    check_fold_cases()

    files, missing = election_layers(args.manifest, args.repo)
    if missing:
        print(f'no boundary file for {len(missing)} layer(s): {", ".join(missing)}', file=sys.stderr)
    places, eds = read_places(args)
    print(f'{len(places)} places, {len(files)} boundary files', file=sys.stderr)
    tl_ed = townland_eds(places, eds)

    layer_index = []
    by_place = {}
    for i, (path, spec) in enumerate(sorted(files.items(), key=lambda kv: kv[1]['layerIds'][0])):
        layer = read(path)
        key = spec['promoteId'] if spec['promoteId'] in layer.columns else '_row' if spec['promoteId'] == 'civ_fid' else None
        if key is None:
            print(f'{spec["layerIds"]}: no {spec["promoteId"]} property; skipped', file=sys.stderr)
            continue
        idx = len(layer_index)
        layer_index.append({'layerIds': sorted(spec['layerIds'])})
        n = 0
        for pid, fid, share in shares(places, with_fallback_ids(layer, key, spec['layerIds']), key):
            if fid is None:
                continue
            by_place.setdefault(pid, []).append([idx, fid, int(round(share * 1000))])
            n += 1
        print(f'  {",".join(spec["layerIds"])}: {n} place parts', file=sys.stderr)

    os.makedirs(os.path.join(args.out_dir, 'names'), exist_ok=True)
    os.makedirs(os.path.join(args.out_dir, 'places'), exist_ok=True)
    for d in ('names', 'places'):
        for f in glob.glob(os.path.join(args.out_dir, d, '*.json')):
            os.remove(f)
    names = {}
    shards = {}
    for r in places.itertuples():
        sh = shard_of(r.id)
        ed = tl_ed.get(r.id, '')
        shards.setdefault(sh, {})[r.id] = {'name': r.name, 'kind': r.kind, 'county': r.county or '', 'ed': ed,
                                           'district': r.district or '', 'parts': sorted(by_place.get(r.id, []))}
        for label in [r.name] + ([r.alt] if r.alt and fold_place_name(r.alt) != fold_place_name(r.name) else []):
            folded = fold_place_name(label)
            if not folded:
                continue
            names.setdefault(name_key(folded), []).append([r.id, label, r.kind, r.county or '', ed, r.district or ''])
    for k, rows in names.items():
        rows.sort(key=lambda x: (fold_place_name(x[1]), x[3], x[4], x[0]))
        with open(os.path.join(args.out_dir, 'names', f'{k}.json'), 'w', encoding='utf-8') as fh:
            json.dump({'schemaVersion': 1, 'entries': rows}, fh, ensure_ascii=False, separators=(',', ':'))
    for sh, rows in shards.items():
        with open(os.path.join(args.out_dir, 'places', f'{sh:03d}.json'), 'w', encoding='utf-8') as fh:
            json.dump({'schemaVersion': 1, 'places': dict(sorted(rows.items()))}, fh, separators=(',', ':'))
    counts = places['kind'].value_counts().to_dict()
    index = {
        'schemaVersion': 1,
        'layers': layer_index,
        'shards': SHARDS,
        'minShare': MIN_SHARE,
        'counts': {k: int(v) for k, v in sorted(counts.items())},
        'credits': {
            'townland': 'Townland boundaries: Tailte Éireann, CC BY 4.0',
            'ed': 'Electoral division boundaries: Tailte Éireann and the Central Statistics Office, CC BY 4.0',
            'postcode-district': 'Postcode areas: compiled by Civgraph',
            'postcode-sector': 'Postcode areas: compiled by Civgraph',
        },
    }
    with open(os.path.join(args.out_dir, 'index.json'), 'w', encoding='utf-8') as fh:
        json.dump(index, fh, ensure_ascii=False, indent=1)
    print(f'lookup: {len(places)} places, {sum(len(v) for v in by_place.values())} parts, {len(layer_index)} layers, '
          f'{len(names)} name files, {len(shards)} place files -> {args.out_dir}', file=sys.stderr)


if __name__ == '__main__':
    main()
