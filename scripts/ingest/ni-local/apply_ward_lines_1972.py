#!/usr/bin/env python3
"""Draw the new lines the owner passes on the 1972 wards, and on the areas and districts that share them.

The lines (ward-lines-1972-review.geojson) replace short stretches of the wards map that stand 20 to
270 metres from the boundary the ward descriptions of 1972 give. They were drawn on 23 December 2026
for the owner to pass or refuse, each under its number. Nothing here runs until he has: --passed
names the numbers, and a line that is not named is not drawn.

A new line cuts the wards it runs between; each small piece it cuts off goes to the ward on its far
side. Where the two wards are in different electoral areas or districts, the piece moves there too.
Every other shape stays byte for byte, and the order of the features is kept (civ_fid).

    python scripts/ingest/ni-local/apply_ward_lines_1972.py --passed all|1,2,4 --wards <fgb> --areas <fgb>
        --districts <fgb> --wards-out <fgb> --areas-out <fgb> --districts-out <fgb> --changes <json>
"""
import argparse, collections, json, os, sys

import geopandas as gpd
import shapely

from correct_wards_1972 import faces

LINES = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ward-lines-1972-review.geojson')
GRID = 29902
REACH = 0.6      # metres each end of a line is carried on, so that it cuts through
TOUCH = 0.02     # metres: an end this near a shape's outline is on it (the lines are kept to 8 decimals)
SLIVER_M2 = 3    # a piece this small is a crossing of the old line and the new
SPECK_M2 = 20    # a piece cut off on both sides by new lines, too small to matter, stays where it was


def carried_on(line):
    c = list(line.coords)

    def beyond(p, q):
        n = max(((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2) ** .5, 1e-9)
        return (q[0] + (q[0] - p[0]) * REACH / n, q[1] + (q[1] - p[1]) * REACH / n)
    return shapely.LineString([beyond(c[1], c[0]), *c, beyond(c[-2], c[-1])])


def cut(shapes, lines):
    """Each shape without the pieces the lines cut off, and those pieces as (from, piece)."""
    ends = shapely.MultiPoint([p for q in lines for p in (q.coords[0], q.coords[-1])])
    knife = shapely.union_all([carried_on(q) for q in lines])
    main, pieces = [], []
    for i, shape in enumerate(shapes):
        keep = []
        for part in shapely.get_parts(shape):
            if not part.intersects(knife):
                keep.append(part)
                continue
            parts = [f for f in shapely.get_parts(shapely.polygonize([shapely.node(shapely.union_all([shapely.snap(part.boundary, ends, TOUCH), knife]))]))
                     if part.contains(f.representative_point())]
            whole = max(parts, key=lambda f: f.area)
            keep.append(whole)
            pieces += [(i, f) for f in parts if f is not whole]
        main.append(shapely.union_all(keep))
    return main, pieces


def moves(shapes, lines):
    """[(from, to, piece)]: each piece goes to the shape it meets along an old line."""
    main, pieces = cut(shapes, lines)
    new = shapely.union_all(lines).buffer(.05)
    out = []
    while pieces:
        left = []
        for i, piece in pieces:
            edge = piece.boundary.difference(new)
            length, to = max((edge.intersection(m.buffer(.05)).length, j) for j, m in enumerate(main))
            if length < .5:
                left.append((i, piece))
                continue
            main[to] = main[to].union(piece)
            if to != i and piece.area >= SLIVER_M2:
                out.append((i, to, piece))
        if len(left) == len(pieces):
            if any(p.area >= SPECK_M2 for _, p in left):
                sys.exit(f'a piece of {max(p.area for _, p in left):.0f} m2 meets no ward')
            break
        pieces = left
    return out


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--passed', required=True, help='the numbers the owner passed, or all')
    p.add_argument('--lines', default=LINES)
    for layer in ('wards', 'areas', 'districts'):
        p.add_argument(f'--{layer}', required=True)
        p.add_argument(f'--{layer}-out', required=True)
    p.add_argument('--changes', required=True)
    a = p.parse_args()
    targets = {'wards': a.wards_out, 'areas': a.areas_out, 'districts': a.districts_out}
    for f in targets.values():
        if os.path.exists(f):
            sys.exit(f'{f} is already there: not overwritten')
    # Read as JSON: a line's wards are a list of [ward, district].
    with open(a.lines, encoding='utf8') as f:
        items = collections.OrderedDict()
        for feature in json.load(f)['features']:
            items.setdefault(feature['properties']['number'], []).append(feature)
    passed = list(items) if a.passed == 'all' else sorted({int(n) for n in a.passed.split(',')})
    unknown = [n for n in passed if n not in items]
    if unknown or not passed:
        sys.exit(f'no such line: {unknown}')

    layers = {k: gpd.read_file(getattr(a, k)) for k in targets}
    old = {k: v.geometry.copy() for k, v in layers.items()}
    flat = {k: v.geometry.to_crs(GRID) for k, v in layers.items()}

    def holder(k, shape):
        point = shape.representative_point()
        hit = [i for i in flat[k].sindex.query(point, predicate='intersects')]
        assert len(hit) == 1, (k, len(hit))
        return hit[0]
    parent = {k: [holder(k, g) for g in flat['wards']] for k in ('areas', 'districts')}
    place = {(n, layers['districts'].NAME[d]): i for i, (n, d) in enumerate(zip(layers['wards'].NAME, parent['districts']))}

    changed = {k: {} for k in layers}
    listed = []

    def move(k, out, into, piece):
        flat[k].iloc[out] = flat[k].iloc[out].difference(piece)
        flat[k].iloc[into] = flat[k].iloc[into].union(piece)
        changed[k].update({out: 1, into: 1})

    for n in passed:
        wards = [place[tuple(w)] for w in items[n][0]['properties']['wards']]
        lines = list(gpd.GeoSeries([shapely.geometry.shape(f['geometry']) for f in items[n]], crs=4326).to_crs(GRID))
        got = moves([flat['wards'].iloc[i] for i in wards], lines)
        assert got, n
        for i, j, piece in got:
            i, j = wards[i], wards[j]
            move('wards', i, j, piece)
            for k in ('areas', 'districts'):
                if parent[k][i] != parent[k][j]:
                    move(k, parent[k][i], parent[k][j], piece)
            listed.append({'number': n, 'from': layers['wards'].NAME[i], 'to': layers['wards'].NAME[j], 'hectares': round(piece.area / 1e4, 2)})

    rows = {}
    for k, v in layers.items():
        rows[k] = []
        for i in sorted(changed[k]):
            shape = flat[k].iloc[i]
            shape = faces(shape)
            assert shape.is_valid and shape.geom_type in ('Polygon', 'MultiPolygon'), (k, v.NAME[i])
            before, was = old[k].iloc[[i]].to_crs(GRID).area.iloc[0], float(v.Area_SqKM[i])
            v.at[i, 'geometry'] = faces(gpd.GeoSeries([shape], crs=GRID).to_crs(4326).iloc[0])
            assert v.geometry[i].is_valid, (k, v.NAME[i])
            v.at[i, 'Area_SqKM'] = was * shape.area / before
            rows[k].append({'civ_fid': int(i), 'name': v.NAME[i], 'area_km2_before': round(was, 4), 'area_km2_after': round(float(v.Area_SqKM[i]), 4)})
        assert all(v.geometry[i].wkb == old[k].iloc[i].wkb for i in range(len(v)) if i not in changed[k])
        v.to_file(targets[k], driver='FlatGeobuf', layer=os.path.basename(targets[k])[:-4], SPATIAL_INDEX='NO')
        print(k, len(rows[k]), 'changed')
    with open(a.changes, 'w', encoding='utf8', newline='\n') as f:
        json.dump({'passed': passed, 'moved': listed, 'changed': rows}, f, indent=1, ensure_ascii=False)


if __name__ == '__main__':
    main()
