#!/usr/bin/env python3
"""Join Tailte Eireann's 26 counties into one outline of the Republic of Ireland (the map roi-1938).

The map's old file had no known origin, so the owner asked for Tailte Eireann's outline in its place
(25 Dec 2026). Tailte's Counties - National Statutory Boundaries - 2019 are the 26 counties of our
Counties of Ireland map that carry a CO_ID; each is checked against the area Tailte prints for it
(AREA) before it is used. Nothing is drawn, moved or simplified. Where the lines of two counties do not
quite meet they leave specks inside the outline (237, under a third of a hectare in all); no county has
a hole of its own, so the specks are filled. The two columns are those of the old file, which the map's
label and popup read.

    python scripts/ingest/tailte-osi/roi_outline.py --counties <fgb> --out <fgb>
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import geopandas as gpd
import numpy as np
import shapely

ITM = 2157
COUNTIES = 26
AREA_TOLERANCE_M2 = 1      # each county against its printed area
SPECKS_AT_MOST_M2 = 5000   # all the specks together: more would mean a real gap


def square_metres(shapes) -> float:
    return float(gpd.GeoSeries(list(shapes), crs=4326).to_crs(ITM).area.sum())


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--counties', type=Path, required=True, help='Counties_Ireland.fgb')
    ap.add_argument('--out', type=Path, required=True)
    args = ap.parse_args()

    counties = gpd.read_file(args.counties)
    counties = counties[counties.CO_ID.notna()]
    if len(counties) != COUNTIES or counties.CO_ID.nunique() != COUNTIES:
        raise SystemExit(f'{len(counties)} counties with a CO_ID, not {COUNTIES}')
    counties = counties.set_geometry(gpd.GeoSeries(shapely.force_2d(counties.geometry.values), index=counties.index, crs=4326))
    off = (counties.to_crs(ITM).area - counties.AREA).abs().max()
    if off > AREA_TOLERANCE_M2:
        raise SystemExit(f"a county is {off:.1f} square metres from Tailte Eireann's printed area")
    if any(shapely.get_num_interior_rings(shapely.get_parts(shape)).any() for shape in counties.geometry):
        raise SystemExit('a county has a hole of its own')

    joined = shapely.get_parts(shapely.union_all(counties.geometry.values))
    specks = [shapely.Polygon(ring) for part in joined for ring in part.interiors]
    lost = square_metres(specks) if specks else 0
    if lost > SPECKS_AT_MOST_M2:
        raise SystemExit(f'{len(specks)} gaps between the counties, {lost:.0f} square metres')
    outline = shapely.multipolygons([shapely.Polygon(part.exterior) for part in joined])
    if not outline.is_valid:
        raise SystemExit('the outline is not a valid shape')

    args.out.parent.mkdir(parents=True, exist_ok=True)
    row = gpd.GeoDataFrame({'Name': ['Republic of Ireland'], 'Date': np.array([1938], dtype='int32')}, geometry=[outline], crs=4326)
    row.to_file(args.out, driver='FlatGeobuf', layer='RepublicOfIreland', engine='pyogrio')
    print(f'{args.out.name}: {len(joined)} pieces, {square_metres([outline]) / 1e6:.2f} square kilometres; '
          f'{len(specks)} specks filled, {lost:.0f} square metres; counties within {off:.2f} square metres of the printed areas')
    return 0


if __name__ == '__main__':
    sys.exit(main())
