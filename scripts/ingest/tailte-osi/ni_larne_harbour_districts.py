"""
Draw Larne harbour as it was on the union, district and county files of 1899-1929 made from older DED maps.

The poor law unions, rural and urban districts, dispensary districts and administrative counties were
dissolved from DED maps whose coast at Larne is the modern port, the same coast that
NorthernIrelandDEDs1926.fgb had. This step draws no line: it takes the one the owner approved on
7 Dec 2026 from ni_larne_harbour.py's output (NI_DEDs_1930_v2.fgb) and gives it to these files.

Whatever the old town had beyond the new shore is cut away, and the quay strip is made whole. The quay
was outside the urban district, in Kilwaughter DED: the 1911 census counts the "persons on board
shipping in Larne Harbour" in that DED's part of Curran and Drumaliss. So Larne Rural District takes
the strip, and Larne Urban District loses it.

Only Larne's rows change (Antrim's in the county file), with the fields computed from their area.
Each old value must be reproduced from the old shape before the new one is written.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import pyogrio
import shapely
from pyproj import Transformer
from shapely.geometry import MultiPolygon, Polygon
from shapely.ops import transform, unary_union

from ni_deds_newcastle_merge import ED, ROOT, TO_IG
from ni_larne_harbour import ACRE, BOUNDARY, KILWAUGHTER, LG, QUAY, TO_WGS, TOWN, area, lonlat, rewrite, verify

HEALTH = ROOT / 'data' / 'maps' / 'health'
NAMES = {
    LG: ['Poor_Law_Unions_1901', 'Poor_Law_Unions_1911', 'Poor_Law_Unions_1921',
         'Poor_Law_Unions_NI_1921-04-01', 'Poor_Law_Unions_NI_1924-04-01',
         'Poor_Law_Union_Parts_1901', 'Poor_Law_Union_Parts_1911', 'Poor_Law_Union_Parts_1921',
         'Rural_Urban_Districts_1901', 'Rural_Urban_Districts_1911', 'Administrative_Counties_1899'],
    HEALTH: ['Dispensary_Districts_NI_1921-04-01', 'Dispensary_Districts_NI_1924-04-01', 'Dispensary_Districts_NI_1929-01-01'],
}
# These files share the old coast to within a few millimetres; the cut reaches this far past it.
REACH = 0.05
# The files measure area on ITM, the NI ones (those with land_area_km2) on the European equal-area grid.
ITM = Transformer.from_crs(4326, 2157, always_xy=True)
LAEA = Transformer.from_crs(4326, 3035, always_xy=True)


def antrim_deds(path: Path) -> dict:
    rows = pyogrio.read_dataframe(path)
    rows = rows[(rows.COUNTY == 'ANTRIM') & rows.CSO_ID.isin([*TOWN, KILWAUGHTER])]
    return {r.CSO_ID: r.geometry for r in rows.itertuples()}


def solid_parts(geom, cut) -> MultiPolygon:
    """The shape without the slivers (parts or holes under 1 m2) an overlay leaves around the cut."""
    near = shapely.box(*cut.bounds)

    def real(polygon) -> bool:
        return area(polygon) > 1 or not polygon.intersects(near)
    parts = [p for p in getattr(geom, 'geoms', [geom]) if p.geom_type == 'Polygon' and real(p)]
    return MultiPolygon([Polygon(p.exterior, [h for h in p.interiors if real(Polygon(h))]) for p in parts])


def larne_kind(row) -> str | None:
    """What a row is at Larne: 'all' for an area holding both town and quay, else 'town' or 'rural'."""
    if 'map_acres' in row:
        return 'all' if row['name'] == 'Antrim' else None
    if 'type' in row:
        return {'Larne Urban District': 'town', 'Larne Rural District': 'rural'}.get(row['name'])
    name = next(row[k] for k in ('union_printed', 'district', 'union') if k in row)
    return 'all' if name == 'Larne' else None


def new_shape(geom, kind: str, cut, strip) -> MultiPolygon:
    if kind == 'rural':
        # The strip is a part of its own: it touches the town only.
        return MultiPolygon([*geom.geoms, strip])
    if kind == 'town':
        return solid_parts(geom.difference(cut.union(strip)), cut)
    return solid_parts(geom.difference(cut).union(strip), cut)


def fields(row, before, after) -> dict:
    """The fields computed from area, for the new shape; refuses a file whose old values it can't reproduce."""
    grid = LAEA if 'land_area_km2' in row else ITM
    old_m2, new_m2 = (transform(grid.transform, g).area for g in (before, after))

    def values(m2: float) -> dict:
        acres = m2 / ACRE
        if 'land_area_km2' in row:
            # No lake was redrawn, so the land changes by as much as the whole.
            land = row['land_area_km2'] + round((m2 - old_m2) / 1e6, 3)
            out = {'area_km2': round(m2 / 1e6, 3), 'land_area_km2': round(land, 3),
                   'land_acres_est': round(land * 1e6 / ACRE, 0 if 'census_acres' in row else 1)}
            if 'census_acres' in row:
                out['land_vs_census_pct'] = round((out['land_acres_est'] / row['census_acres'] - 1) * 100, 2)
            return out
        out = {'area_km2': round(m2 / 1e6, 3 if 'type' in row and 'map_acres' not in row else 2)}
        if 'map_vs_census_area_pct' in row:
            out['map_vs_census_area_pct'] = round((acres / row['census_acres'] - 1) * 100, 2)
        if 'area_ratio_map_to_census' in row:
            out['area_ratio_map_to_census'] = round(acres / row['census_acres'], 4)
        if 'map_acres' in row:
            out['map_acres'] = round(acres, 0)
            out['ratio_map_to_summary_1901'] = round(out['map_acres'] / float(row['summary_acres_1901']), 4)
            out['ratio_map_to_census_land_1901'] = round(out['map_acres'] / row['census_land_acres_1901'], 4)
        return out

    for name, value in values(old_m2).items():
        if abs(value - row[name]) > 1e-9:
            raise SystemExit(f'{name}: the file has {row[name]}, its shape gives {value}')
    return values(new_m2)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--src-dir', type=Path, required=True, help='folder holding the published files, with NorthernIrelandDEDs1926.fgb')
    src_dir = ap.parse_args().src_dir
    old, new = antrim_deds(src_dir / 'NorthernIrelandDEDs1926.fgb'), antrim_deds(ED / 'NI_DEDs_1930_v2.fgb')
    town = unary_union([new[i] for i in TOWN])
    land = unary_union([town, new[KILWAUGHTER]])
    strip = Polygon(lonlat(BOUNDARY[1:] + QUAY))
    port = transform(TO_IG.transform, unary_union([old[i] for i in TOWN]).difference(land))
    port = unary_union([p for p in port.geoms if p.area > 1])
    cut = transform(TO_WGS.transform, port.buffer(REACH, join_style='mitre')).difference(land)
    for folder, names in NAMES.items():
        for name in names:
            src, out = src_dir / f'{name}.fgb', folder / f'{name}_v2.fgb'
            before = pyogrio.read_dataframe(src)
            changes = {}
            for i, row in before.iterrows():
                kind = larne_kind(row)
                if kind:
                    geom = new_shape(row.geometry, kind, cut, strip)
                    if not shapely.is_valid(geom):
                        raise SystemExit(f'{name} row {i}: the new shape is not valid')
                    changes[i] = (geom, fields(row, row.geometry, geom))
            if len(changes) != (2 if 'Rural_Urban' in name else 1):
                raise SystemExit(f'{name}: {len(changes)} rows at Larne')
            rewrite(src, out, changes)
            verify(before, pyogrio.read_dataframe(out), changes)
            print(f'{out.name}: {len(before)} rows; ' + '; '.join(
                f'row {i} {area(before.geometry[i]) / ACRE:,.2f} -> {area(g) / ACRE:,.2f} acres, '
                f'{len(before.geometry[i].geoms)} -> {len(g.geoms)} parts, {f}' for i, (g, f) in changes.items()))
    return 0


if __name__ == '__main__':
    sys.exit(main())
