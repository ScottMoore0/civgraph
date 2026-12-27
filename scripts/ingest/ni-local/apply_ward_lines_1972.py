#!/usr/bin/env python3
"""Draw the lines the owner accepted on the 1972 wards, and on the areas and districts that share them.

The lines (ward-lines-1972-review.geojson) replace short stretches of the wards map that stood 35 to
270 metres from the boundary the ward descriptions of 1972 give. They were drawn with AI tools on
23 December 2026, at 31 numbered places; the owner accepted all 31 on 24 December 2026 (his words are
in the file). A line whose status is not "accepted" is never drawn.

A line cuts the wards it runs between, and each piece it cuts off goes to the ward on its far side.
Where the two wards are in different electoral areas or districts, the area and the district are cut by
the same line and the same ground moves there too, so the three maps share the line vertex for vertex.
The maps' old outlines do not quite meet one another (hairlines, under 1.5 m); where ground moves, the
hairline that was the old line is closed, so none is left inside a shape. The cutting is done in the
maps' own coordinates: nothing is reprojected, a shape that is not cut stays byte for byte, and a shape
that is cut keeps every vertex away from the line. The order of the features is kept (civ_fid).

    python scripts/ingest/ni-local/apply_ward_lines_1972.py --wards <fgb> --areas <fgb> --districts <fgb>
        --wards-out <fgb> --areas-out <fgb> --districts-out <fgb> --changes <json>

The three maps must not be there yet. --changes lists every piece moved and every shape changed.
"""
import argparse, collections, json, os, sys

import geopandas as gpd
import shapely

LINES = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ward-lines-1972-review.geojson')
GRID = 29902
DEGREE = 1 / 111000   # a metre, near enough, in the maps' own coordinates
TOUCH = .02 * DEGREE  # an end this near a ward's outline is on it (the lines are kept to 8 decimals)
REACH = 2 * DEGREE    # such an end is carried on, across any hairline, so that the line cuts through
HAIRLINE = .75 * DEGREE  # half the width of the widest hairline
MEET = 1e-9           # a tenth of a millimetre: two vertices this near are one
SPECK = .05 * DEGREE ** 2  # about a tenth of a square metre
CROSSING_M2 = 3       # a piece this small is a crossing of the old line and the new: moved, not listed


def square_metres(shape):
    return gpd.GeoSeries([shape], crs=4326).to_crs(GRID).area.iloc[0]


def knife(lines, outlines):
    """The lines as one cutter: ends on a ward's outline put exactly on it, and carried on."""
    out = []
    for line in lines:
        c = list(line.coords)
        for at, inner in ((0, 1), (-1, -2)):
            end = shapely.Point(c[at])
            near = shapely.shortest_line(end, outlines)
            if near.length <= TOUCH:
                x, y = near.coords[-1]
                dx, dy = x - c[inner][0], y - c[inner][1]
                n = (dx * dx + dy * dy) ** .5
                c[at] = (x, y)
                c.insert(0 if at == 0 else len(c), (x + dx * REACH / n, y + dy * REACH / n))
        out.append(shapely.LineString(c))
    return shapely.union_all(out)


def cells(shape, cutter):
    """A shape cut up: [(the part of it a cell is from, the cell)]."""
    for n, part in enumerate(shapely.get_parts(shape)):
        if not part.intersects(cutter):
            yield n, part
            continue
        for f in shapely.get_parts(shapely.polygonize([shapely.node(shapely.union_all([part.boundary, cutter]))])):
            if part.contains(f.representative_point()):
                yield n, f


def moves(shapes, cutter):
    """[(from, to, piece)]: each piece the lines cut off a ward goes to the ward it meets along an old line."""
    main, loose = [], []
    for i, shape in enumerate(shapes):
        by_part = collections.defaultdict(list)
        for n, f in cells(shape, cutter):
            by_part[n].append(f)
        keep = [max(fs, key=lambda f: f.area) for fs in by_part.values()]
        main.append(shapely.union_all(keep))
        loose += [(i, f) for fs in by_part.values() for f in fs if not any(f is k for k in keep)]
    new = cutter.buffer(TOUCH)
    out = []
    for along_new in (False, True):   # then any speck shut in between new lines goes to its longest neighbour
        while loose:
            left = []
            for i, piece in loose:
                edge = piece.boundary if along_new else piece.boundary.difference(new)
                length, to = max((edge.intersection(m.buffer(HAIRLINE)).length, j) for j, m in enumerate(main))
                if length <= 0:
                    left.append((i, piece))
                    continue
                main[to] = main[to].union(piece)
                out.append((i, to, piece))
            if len(left) == len(loose):
                break
            loose = left
    if loose:
        sys.exit(f'{len(loose)} piece(s) meet no ward')
    return [q for q in out if q[0] != q[1]]


def tidy(shape, was):
    """Without the specks and pinholes that exact arithmetic leaves where two outlines meet: one the
    shape had before stays, if it is over a tenth of a square metre."""
    had = [q for q in shapely.get_parts(was) if q.area < 10 * SPECK]
    parts = [shapely.Polygon(q.exterior, [h for h in q.interiors if shapely.Polygon(h).area > SPECK])
             for q in shapely.get_parts(shape) if q.geom_type == 'Polygon' and (q.area > 10 * SPECK or (q.area > SPECK and any(q.equals(h) for h in had)))]
    return parts[0] if len(parts) == 1 else shapely.MultiPolygon(parts)


def redraw(shapes, near, cutter, moved):
    """Cut the shapes and give each cell to its new holder; moved is [(from, to, ground)]. Returns the shapes changed.

    An area or district is cut by the outline of the ground as well as by the lines, as a line may end
    on the edge of a ward that is inside it. Their outlines and the wards' differ by hairlines, so a
    cell is known by the ground it covers, and the thin cells between two outlines go with the ground
    or stay, whichever they meet for longer.
    """
    received, was = collections.defaultdict(list), list(shapes)
    for x in dict.fromkeys(x for x, _, _ in moved):
        mine = [(y, ground) for frm, y, ground in moved if frm == x]
        keep, thin, gone = [], [], collections.defaultdict(list)
        for _, f in cells(shapes[x], shapely.union_all([cutter, *[ground.boundary for _, ground in mine]])):
            to = next((y for y, ground in mine if f.intersection(ground).area > f.area / 2), None)
            if to is not None:
                gone[to].append(f)
            elif f.buffer(-HAIRLINE).is_empty:
                thin.append(f)
            else:
                keep.append(f)
        sides = [(None, shapely.union_all(keep))] + [(y, shapely.union_all(fs)) for y, fs in gone.items()]
        for f in thin:
            to = max(sides, key=lambda q: f.boundary.intersection(q[1].boundary.buffer(MEET)).length)[0]
            (keep if to is None else gone[to]).append(f)
        for y, fs in gone.items():
            received[y] += fs
        shapes[x] = tidy(shapely.union_all(keep), was[x])
    for y, got in received.items():
        ground = shapely.union_all(got)
        joined = shapely.snap(shapes[y], ground, MEET).union(ground)
        # The hairline that was the old line between them is closed.
        closed = joined.intersection(ground.buffer(6 * HAIRLINE)).buffer(HAIRLINE, join_style='mitre').buffer(-HAIRLINE, join_style='mitre')
        zone = ground.buffer(2 * HAIRLINE)
        others = shapely.union_all([shapes[i] for i in near(zone) if i != y] + [f for z, fs in received.items() if z != y for f in fs])
        crack = closed.intersection(zone).difference(others).difference(joined)
        cracks = [q for q in shapely.get_parts(crack) if q.geom_type == 'Polygon' and q.area > SPECK]
        shapes[y] = tidy(shapely.union_all([joined, *cracks]), was[y])
    return {x for x, _, _ in moved} | set(received)


def main():
    p = argparse.ArgumentParser()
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
    items = collections.OrderedDict()
    with open(a.lines, encoding='utf8') as f:
        for feature in json.load(f)['features']:
            if feature['properties']['status'] == 'accepted':
                items.setdefault(feature['properties']['number'], []).append(feature)
    if not items:
        sys.exit('no accepted line')

    layers = {k: gpd.read_file(getattr(a, k)) for k in targets}
    old = {k: list(v.geometry) for k, v in layers.items()}
    now = {k: list(v.geometry) for k, v in layers.items()}

    def holder(k, shape):
        hit = [i for i in layers[k].sindex.query(shape.representative_point(), predicate='intersects')]
        assert len(hit) == 1, (k, len(hit))
        return hit[0]
    parent = {k: [holder(k, g) for g in now['wards']] for k in ('areas', 'districts')}
    place = {(n, layers['districts'].NAME[d]): i for i, (n, d) in enumerate(zip(layers['wards'].NAME, parent['districts']))}
    changed = {k: set() for k in layers}
    near = {k: (lambda zone, tree=layers[k].sindex: tree.query(zone, predicate='intersects')) for k in layers}
    pairs = []
    for n, features in items.items():
        wards = [place[tuple(w)] for w in features[0]['properties']['wards']]
        cutter = knife([shapely.geometry.shape(f['geometry']) for f in features], shapely.union_all([now['wards'][i].boundary for i in wards]))
        pieces = collections.defaultdict(list)
        for i, j, piece in moves([now['wards'][i] for i in wards], cutter):
            pieces[(wards[i], wards[j])].append(piece)
        moved = [(x, y, shapely.union_all(ps)) for (x, y), ps in pieces.items()]
        assert moved, f'{n} moves nothing'
        for k in ('areas', 'districts'):
            up = [(parent[k][x], parent[k][y], g) for x, y, g in moved if parent[k][x] != parent[k][y] and g.area > SPECK]
            changed[k] |= redraw(now[k], near[k], cutter, up)
        changed['wards'] |= redraw(now['wards'], near['wards'], cutter, moved)
        for x, y, g in moved:
            size = square_metres(g)
            if size >= CROSSING_M2:
                pairs.append({'number': n, 'from': layers['wards'].NAME[x], 'to': layers['wards'].NAME[y], 'square_metres': round(size)})

    rows = {}
    for k, v in layers.items():
        rows[k] = []
        for i in sorted(changed[k]):
            parts = [q for q in shapely.get_parts(now[k][i]) if q.geom_type == 'Polygon']
            shape = parts[0] if len(parts) == 1 else shapely.MultiPolygon(parts)
            assert shape.is_valid, (k, v.NAME[i])
            before, was = square_metres(old[k][i]), float(v.Area_SqKM[i])
            v.at[i, 'geometry'] = shape
            v.at[i, 'Area_SqKM'] = was * square_metres(shape) / before
            rows[k].append({'civ_fid': int(i), 'name': v.NAME[i], 'area_km2_before': round(was, 4), 'area_km2_after': round(float(v.Area_SqKM[i]), 4)})
        assert all(v.geometry[i].wkb == old[k][i].wkb for i in range(len(v)) if i not in changed[k])
        v.to_file(targets[k], driver='FlatGeobuf', layer=os.path.basename(targets[k])[:-4], SPATIAL_INDEX='NO')
        print(k, len(rows[k]), 'changed')
    with open(a.changes, 'w', encoding='utf8', newline='\n') as f:
        json.dump({'moved': pairs, 'changed': rows}, f, indent=1, ensure_ascii=False)
        f.write('\n')


if __name__ == '__main__':
    main()
