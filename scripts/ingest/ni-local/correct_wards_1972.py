#!/usr/bin/env python3
"""Corrections to the 1972 wards map, and to the districts and electoral areas drawn from it.

The owner approved them on 23 December 2026. They follow the descriptions of the wards in the
Local Government Boundaries Commissioner's Final Recommendations (HMSO, 1972), which the Local
Government (Boundaries) Order (Northern Ireland) 1972 repeats, and use OSNI's own townland shapes
(OSNI Open Data, Largescale Boundaries, Townlands): no line is drawn here.

  1. TOWNLANDS: a townland goes whole to the ward whose list names it. It is taken from any other
     ward, area or district that held a piece of it.
  2. OVERLAPS: ground drawn in two wards stays with the first and is cut from the second.
  3. GAPS: ground inside a townland that no ward held goes to the ward named.
  4. The outlines that crossed themselves are repaired without moving a line: the faces are the
     same, and slivers of no width are dropped.

The order of the features is kept, as a feature's place in the file is its id on the map's tiles
(civ_fid; data/database/census-join-crosswalks/wards-1972.json) and in maps.json
(coLoadWardIndices). Only the changed shapes get a new Area_SqKM. OSNI's townlands do not quite
meet one another: overlaps and gaps under 1.5 m wide are its own, and are left.

    python scripts/ingest/ni-local/correct_wards_1972.py --wards <Wards_1972.fgb> --areas <DEAs_1972.fgb>
        --districts <LGD_1972.fgb, with area_id> --townlands <folder of the six counties' townlands>
        --wards-out <fgb> --areas-out <fgb> --districts-out <fgb> --changes <json>

The three maps must not be there yet: they are never overwritten. --changes lists every shape
changed, with its area before and after and why. Every check is fatal.
"""
import argparse, json, os, sys

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

HAIRLINE_M2 = 20
HAIRLINE_M = 1.5
COUNTIES = ['Antrim', 'Armagh', 'Down', 'Fermanagh', 'Londonderry', 'Tyrone']

# (county, OSNI TOWNLAND_ID or name, ward, district, why)
LISTED = 'listed whole in this ward'
TOWNLANDS = [
    ('Down', 'GUNS ISLAND', 'STRANGFORD', 'DOWN', 'listed in Strangford; it was drawn in Ardglass'),
    ('Fermanagh', 'DERRYMAKEEN', 'LISBELLAW', 'FERMANAGH', 'listed in Lisbellaw; it was drawn in Castlecoole'),
    ('Down', 'LIGHT HOUSE ISLAND', 'DONAGHADEE NORTH', 'ARDS', 'listed; it was not on the map'),
    ('Down', 'MEW ISLAND', 'DONAGHADEE NORTH', 'ARDS', 'listed; it was not on the map'),
    ('Antrim', 'PORTMUCK (PART OF)', 'ISLAND MAGEE', 'LARNE', 'Muck Island, listed as part of Portmuck; it was not on the map'),
    ('Londonderry', 'LOUGHAN ISLAND', 'KNOCKANTERN', 'COLERAINE', 'named in the ward; it was not on the map'),
    ('Londonderry', 2510, 'CASTLEDAWSON', 'MAGHERAFELT', 'the intake east of Ballydermot, listed; it was not on the map'),
    # The former Urban District of Kilkeel: these two townlands, as every townland round them is listed elsewhere.
    ('Down', 'KILKEEL', 'KILKEEL', 'NEWRY AND MOURNE', 'the former Urban District'),
    ('Down', 'MAGHERAMURPHY', 'KILKEEL', 'NEWRY AND MOURNE', 'the former Urban District'),
    ('Down', 'DRUMCRO', 'LISNACREE', 'NEWRY AND MOURNE', LISTED),
    ('Down', 'AUGHNAHOORY', 'LISNACREE', 'NEWRY AND MOURNE', LISTED),
    ('Down', 'AUGHNALOOPY', 'LISNACREE', 'NEWRY AND MOURNE', LISTED),
    ('Down', 'MAGHEREAGH', 'BINNIAN', 'NEWRY AND MOURNE', LISTED),
    ('Down', 'DERRYOGE', 'CRANFIELD', 'NEWRY AND MOURNE', LISTED),
    ('Down', 'DUNNAMAN', 'CRANFIELD', 'NEWRY AND MOURNE', LISTED),
    ('Antrim', 'KILLEATON', 'COLLIN', 'LISBURN', LISTED),
    ('Fermanagh', 'CLONFANE', 'FLORENCE COURT & KINAWLEY', 'FERMANAGH', LISTED),
    ('Londonderry', 'BINN', 'BANAGHER', 'LONDONDERRY', LISTED),
    ('Londonderry', 'KINCULBRACK', 'BANAGHER', 'LONDONDERRY', LISTED),
    ('Londonderry', 'DUNGORKIN', 'CLAUDY', 'LONDONDERRY', LISTED),
    ('Londonderry', 'GREENAN', 'ENAGH', 'LONDONDERRY', LISTED),
    ('Londonderry', 'CARMONEY', 'EGLINTON', 'LONDONDERRY', LISTED),
    ('Londonderry', 'CAMPSEY UPPER', 'EGLINTON', 'LONDONDERRY', LISTED),
    ('Londonderry', 'GORTAGHERTY UPPER', 'EGLINTON', 'LONDONDERRY', LISTED),
    ('Tyrone', 'KILLYBRACK', 'GORTIN', 'OMAGH', LISTED),
    ('Tyrone', 'CORNABRACKEN', 'WEST', 'OMAGH', LISTED),
    ('Tyrone', 'CAVANALEE', 'VICTORIA BRIDGE', 'STRABANE', LISTED),
    ('Tyrone', 'TERRYGLASSOG (DET PORTION)', 'BENBURB', 'DUNGANNON', 'the part of Terryglassog listed in Benburb; it was not on the map'),
]
# (first, second, district, why the first keeps the ground)
OVERLAPS = [
    ('BALLYKEEL', 'GLENWHIRRY', 'BALLYMENA', 'the line is the motorway, and the ground is west of it'),
    ('LURGYVALLEN', 'DOWNS', 'ARMAGH', 'the line runs from Market Street along the south side of the cathedral entrance'),
    ('THE MALL', 'LISANALLY', 'ARMAGH', 'both lines are in the one road'),
    ('BRANDYWELL', 'WESTLAND', 'LONDONDERRY', 'both lines are in the one road'),
    ('PREHEN', 'CLONDERMOT', 'LONDONDERRY', 'Gobnascale is listed in Prehen'),
    ('AUDLEYS ACRE', 'QUOILE', 'DOWN', 'both lines are in the one road'),
    ('CREGGAN CENTRAL', 'CREGGAN SOUTH', 'LONDONDERRY', 'both lines are in the one road'),
    ('LURGYVALLEN', 'LISANALLY', 'ARMAGH', 'both lines are in the one road'),
    ('DONAGHMORE', 'LISNAHULL', 'DUNGANNON', 'Tullyodonnell is listed in Donaghmore'),
    ('BALLINAMALLARD', 'ERNE', 'FERMANAGH', 'Mullaghmeen is listed in Ballinamallard'),
    ('DUNGIVEN', 'UPPER GLENSHANE', 'LIMAVADY', 'Dungiven is listed in Dungiven'),
    ('LURGYVALLEN', 'THE MALL', 'ARMAGH', 'both lines are in the one road'),
    ('CRAWFORDSBURN', 'PRINCETOWN', 'NORTH DOWN', 'both lines are the one stream'),
]
# (ward, other wards round the gap, district, townland the gap is in, why)
GAPS = [
    ('DONAGHADEE SOUTH', ['DONAGHADEE NORTH'], 'ARDS', 'TOWN PARKS OF DONAGHADEE (MAIN PORTION)', 'south of Church Lane and High Street'),
    ('CRAWFORDSBURN', ['PRINCETOWN'], 'NORTH DOWN', 'BALLYKILLARE (MAIN PORTION)', 'west of the stream; Ballykillare is listed in Crawfordsburn'),
    ('CREGGAN CENTRAL', ['CREGGAN SOUTH'], 'LONDONDERRY', 'BALLYMAGOWAN', 'both lines are in the one road'),
    ('LURGYVALLEN', ['DOWNS'], 'ARMAGH', 'DRUMARG OR DOWNS', 'both lines are in the one road'),
    ('LURGYVALLEN', ['DOWNS', 'THE MALL'], 'ARMAGH', 'CORPORATION', 'both lines are in the one road'),
    ('LURGYVALLEN', ['THE MALL'], 'ARMAGH', 'CORPORATION', 'both lines are in the one road'),
    ('THE MALL', ['LISANALLY'], 'ARMAGH', 'CORPORATION', 'both lines are in the one road'),
    ('WOODSIDE', ['BACHELORS WALK'], 'CRAIGAVON', 'GARVAGHY', 'both lines are in the one road'),
    ('VICTORIA BRIDGE', ['EAST'], 'STRABANE', 'LISKINBWEE', 'Liskinbwee is listed in Victoria Bridge'),
]
# Townlands the districts map drew in the wrong district or left out, though its wards had them.
DISTRICT_TOWNLANDS = [
    ('Down', 'KILLARD LOWER', 'DOWN'), ('Down', 'KILLARD UPPER', 'DOWN'), ('Down', 'WATERESK', 'DOWN'),
    ('Down', 'MONEYLANE', 'DOWN'), ('Londonderry', 'LONGFIELD BEG', 'LIMAVADY'), ('Londonderry', 'LOWER DRUMMANS', 'LIMAVADY'),
    ('Down', 'BENAGH LOWER', 'NEWRY AND MOURNE'),
]


def faces(shape):
    """A shape's polygons, repaired: the same faces, nothing moved, no slivers of no width."""
    if not shape.is_valid:
        shape = shapely.make_valid(shape)
    parts = [p for a in shapely.get_parts(shape) for p in shapely.get_parts(a) if p.geom_type == 'Polygon' and p.area > 0]
    return parts[0] if len(parts) == 1 else shapely.MultiPolygon(parts)


def metres(shapes):
    return gpd.GeoSeries(list(shapes), crs=4326).to_crs(29902)


def main():
    p = argparse.ArgumentParser()
    for name in ('wards', 'areas', 'districts', 'townlands', 'wards-out', 'areas-out', 'districts-out', 'changes'):
        p.add_argument('--' + name, required=True)
    a = p.parse_args()
    names = {'wards': a.wards_out, 'areas': a.areas_out, 'districts': a.districts_out}
    for f in names.values():
        if os.path.exists(f):
            sys.exit(f'{f} is already there: not overwritten')
    layers = {k: gpd.read_file(getattr(a, k)) for k in names}
    old = {k: v.geometry.copy() for k, v in layers.items()}
    towns = pd.concat([gpd.read_file(os.path.join(a.townlands, f'{c}Townlands.fgb')).assign(county=c) for c in COUNTIES], ignore_index=True)

    def townland(county, key):
        hit = towns[(towns.county == county) & (towns.TOWNLAND_ID == key if isinstance(key, int) else towns.TownlandName == key)]
        return hit

    repaired = {}
    for k, v in layers.items():
        bad = ~v.geometry.is_valid
        repaired[k] = v.NAME[bad].tolist()
        v.loc[bad, 'geometry'] = v.geometry[bad].map(faces)
        assert v.geometry.is_valid.all()

    wards = layers['wards']
    # A ward's district and electoral area, by a point inside it.
    def holder(layer, shape):
        point = shape.representative_point()
        hit = layer.NAME[layer.geometry.contains(point)]
        return hit.iloc[0] if len(hit) else None
    district = [holder(layers['districts'], g) for g in wards.geometry]
    area = [holder(layers['areas'], g) for g in wards.geometry]
    assert all(district) and all(area)
    place = {}
    for i, (n, d) in enumerate(zip(wards.NAME, district)):
        assert (n, d) not in place, (n, d)
        place[(n, d)] = i

    changed = {k: {} for k in layers}

    def put(k, i, shape, why):
        layers[k].at[i, 'geometry'] = faces(shape)
        changed[k].setdefault(i, []).append(why)

    def give(k, target, shape, why, to):
        """The ground to one feature of a layer, and out of every other that held any of it."""
        layer = layers[k]
        for i in layer.sindex.query(shape, predicate='intersects'):
            if i == target:
                continue
            shared = layer.geometry[i].intersection(shape)
            if shared.area == 0 or metres([shared]).area.iloc[0] < HAIRLINE_M2:
                continue   # the townlands' own hairlines
            put(k, i, layer.geometry[i].difference(shape), f'{why}: out, to {to}')
        missing = shape.difference(layer.geometry[target])
        if missing.area and metres([missing]).area.iloc[0] >= HAIRLINE_M2:
            put(k, target, layer.geometry[target].union(shape), f'{why}: in')

    index = {k: {n: i for i, n in enumerate(layers[k].NAME)} for k in ('areas', 'districts')}
    for county, key, ward, dist, why in TOWNLANDS:
        w = place[(ward, dist)]
        hits = townland(county, key)
        # A name used twice in a county: the one that meets the ward.
        if len(hits) > 1:
            hits = hits[hits.geometry.intersects(wards.geometry[w].buffer(0.002))]
        assert len(hits) == 1, (county, key, len(hits))
        shape = faces(hits.geometry.iloc[0])
        label = f'{hits.TownlandName.iloc[0].title()} ({why})'
        give('wards', w, shape, label, ward)
        give('areas', index['areas'][area[w]], shape, label, area[w])
        give('districts', index['districts'][dist], shape, label, dist)
    for first, second, dist, why in OVERLAPS:
        i, j = place[(first, dist)], place[(second, dist)]
        shared = wards.geometry[i].intersection(wards.geometry[j])
        assert shared.area > 0, (first, second)
        put('wards', j, wards.geometry[j].difference(wards.geometry[i]), f'overlap with {first}: {why}')
    for ward, others, dist, town, why in GAPS:
        i = place[(ward, dist)]
        ring = [i, *[place[(o, dist)] for o in others]]
        shape = towns.geometry[(towns.TownlandName == town) & towns.geometry.intersects(wards.geometry[i].buffer(0.002))].union_all()
        near = shapely.union_all(wards.geometry.iloc[list(wards.sindex.query(shape.buffer(0.0005), predicate='intersects'))].values)
        gap = [q for q in shapely.get_parts(shape.difference(near)) if q.geom_type == 'Polygon' and q.area > 0]
        size = metres(gap).area
        gap = [q for q, m2 in zip(gap, size) if m2 > HAIRLINE_M2 and all(wards.geometry[j].distance(q) < 1e-6 for j in ring[:2])]
        assert gap, (ward, town, size.round().tolist())
        piece = shapely.union_all(gap)
        put('wards', i, wards.geometry[i].union(piece), f'gap in {town.title()}: {why}')
        for k, t in (('areas', index['areas'][area[i]]), ('districts', index['districts'][dist])):
            give(k, t, piece, f'gap in {town.title()}', layers[k].NAME[t])
    for county, name, dist in DISTRICT_TOWNLANDS:
        hits = townland(county, name)
        t = index['districts'][dist]
        hits = hits[hits.geometry.intersects(layers['districts'].geometry[t].buffer(0.002))]
        assert len(hits) == 1, name
        give('districts', t, faces(hits.geometry.iloc[0]), f'{name.title()} (its ward has it)', dist)

    # Ground two areas or two districts both held goes to the one whose ward holds it.
    for k, held in (('areas', area), ('districts', district)):
        layer = layers[k]
        shapes = layer.geometry.values
        left, right = shapely.STRtree(shapes).query(shapes, predicate='intersects')
        for i, j in zip(left, right):
            if i >= j:
                continue
            for piece in shapely.get_parts(layer.geometry[i].intersection(layer.geometry[j])):
                if piece.geom_type != 'Polygon' or not piece.area:
                    continue
                flat = metres([piece])
                if flat.area.iloc[0] < HAIRLINE_M2 or flat.buffer(-HAIRLINE_M / 2).is_empty.iloc[0]:
                    continue
                w = holder(wards.assign(NAME=held), piece)
                if w not in (layer.NAME[i], layer.NAME[j]):
                    sys.exit(f'{k}: {layer.NAME[i]} and {layer.NAME[j]} both hold ground of {w}')
                loser = j if w == layer.NAME[i] else i
                put(k, loser, layer.geometry[loser].difference(piece), f'overlap with {w}, whose ward has it')

    report = {}
    for k, v in layers.items():
        assert v.geometry.is_valid.all(), k
        assert list(v.NAME) == list(gpd.read_file(getattr(a, k), ignore_geometry=True).NAME)
        rows = []
        for i, why in sorted(changed[k].items()):
            before = metres([faces(old[k][i])]).area.iloc[0] / 1e6
            after = metres([v.geometry[i]]).area.iloc[0] / 1e6
            # Area_SqKM as the file has it (its own measure), scaled by the change.
            was = float(v.Area_SqKM[i])
            v.at[i, 'Area_SqKM'] = was + (after - before) * (was / before)
            rows.append({'civ_fid': int(i), 'name': v.NAME[i], **({'district': district[i], 'area': area[i]} if k == 'wards' else {}),
                         'area_km2_before': round(was, 4), 'area_km2_after': round(float(v.Area_SqKM[i]), 4), 'why': why})
        for i in range(len(v)):
            if i not in changed[k] and v.NAME[i] not in repaired[k]:
                assert v.geometry[i].wkb == old[k][i].wkb, (k, v.NAME[i])
        report[k] = {'changed': rows, 'repaired': repaired[k]}
        v.to_file(names[k], driver='FlatGeobuf', layer=os.path.basename(names[k])[:-4], SPATIAL_INDEX='NO')
        print(k, len(rows), 'changed,', len(repaired[k]), 'repaired')
    with open(a.changes, 'w', encoding='utf8', newline='\n') as f:
        json.dump(report, f, indent=1, ensure_ascii=False)


if __name__ == '__main__':
    main()
