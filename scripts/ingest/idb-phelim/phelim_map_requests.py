#!/usr/bin/env python3
"""Write one of the maps Phelim Birch asked for on 24 December 2026 as a FlatGeobuf in WGS 84.

Nine files (owner, 26 Dec 2026: "I approve Phelim's map requests in full"):

  baronies-all-island          Townlands.ie, 24 April 2022 (the Wayback Machine's copy)
  baronies-roi                 Tailte Eireann, Baronies - National Statutory Boundaries - Ungeneralised 2026
  baronies-roi-20m             Tailte Eireann, Baronies - National Statutory Boundaries - 2019 - Generalised 20m
  baronies-ni                  OSNI, by FOI request
  civil-parishes-all-island    Townlands.ie, 24 April 2022 (the Wayback Machine's copy)
  civil-parishes-roi           Tailte Eireann, Civil Parishes - National Statutory Boundaries - Ungeneralised 2026
  civil-parishes-ni            OSNI, by FOI request
  env-noise-belfast-international-airport-lden   DAERA, noise mapping Round 3, end_noisedata_round3.zip, R3_bia_lden_all
  translink-bus-stops-2026-11  Translink, Bus Stop List, bus-stop-export-20261014.xls

Every value is the publisher's own, under the publisher's own field name. Each source must have the
SHA-256 and the number of areas below. What is done to it, and nothing else:
  - put into WGS 84; heights dropped (Tailte's are all -100000);
  - Tailte's 2026 files have one row for each piece of an area: the pieces are gathered into one
    row by BDY_ID, and only the fields that name the area are kept (the rest describe a piece);
    an area whose Irish name is blank on some of its pieces has the name its other pieces give;
  - Townlands.ie's user names of the people who last edited a line are left out;
  - OSNI's barony file keeps only BAR_NAME: its other fields are those of one townland in each barony;
  - a shape that crosses itself is made valid, its area unchanged to a square metre;
  - the noise areas gain noise_band, as the site's other three noise maps have it.

    python scripts/ingest/idb-phelim/phelim_map_requests.py --map <id> --source <file> --out <fgb>
"""
from __future__ import annotations

import argparse
import hashlib
import sys
from pathlib import Path

import geopandas as gpd
import pandas as pd
import shapely

ITM = 2157
SAME_AREA_M2 = 1

TAILTE_NAMES = ['BDY_ID', 'ENG_NAME_VALUE', 'GLE_NAME_VALUE']
EDITORS = ['OSM_USER', 'OSM_TIMEST', 'EPOCH_TSTM']  # who last edited the line, and when
STOP_COLUMNS = ['AtcoCode', 'CommonName', 'LocalityName', 'Latitude', 'Longitude', 'Easting', 'Northing']
NOISE_LAYER = '/END_NoiseData_Round3/Major_Airports/BIA/R3_bia_lden_all.shp'
# gridcode is the top of a 5 dB band; 1000 is the open band above the last (the site's other noise maps).
NOISE_BANDS = {54: '50–54 dB', 59: '55–59 dB', 64: '60–64 dB', 69: '65–69 dB', 74: '70–74 dB', 1000: '75 dB and above'}

# map: the source's SHA-256, its number of rows, and the number of rows written.
SOURCES = {
    'baronies-all-island': ('c24ed76f73c7e5e05b77585a6733e2263111459a883f6978cf7f7a13a3db6100', 328, 328),
    'baronies-roi': ('40d2942c14cadc6151edf563390506cd76ff732afd705a3c603f1413fab55114', 1027, 281),
    'baronies-roi-20m': ('ef0ed912bcf4a106dbe3f5b852e952e817c9dc117683929c96fa9bc5c88da0cc', 280, 280),
    'baronies-ni': ('da3d1c11d2b86d5fb84cdc797d3a4879c16a686b54b2dd150fe958e3af572c9c', 59, 59),
    'civil-parishes-all-island': ('ab383d6a94f7c90c6ed3b816dc6b9772c6f9fd346b25580361ea46fb1f6917f6', 2509, 2509),
    'civil-parishes-roi': ('254cc7b9270c42eff65e300637bebccdccce987ff68b9b9294e8185234e0002e', 3825, 2556),
    'civil-parishes-ni': ('34095aa1ba6b5293bcbd01917f7ac57a3bfacae27628fe798e5a063fef35ce0c', 275, 275),
    'env-noise-belfast-international-airport-lden': ('d8a47666054079c1291b323c3efc12717949e9fe47e0fb574acd28a890c71e5b', 20, 20),
    'translink-bus-stops-2026-11': ('52d407c5f03e95b95424915092c7259f5899d4df2215025f74a2fc4a64af6a37', 17275, 17275),
}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for block in iter(lambda: handle.read(1 << 20), b''):
            digest.update(block)
    return digest.hexdigest()


def read(map_id: str, source: Path) -> gpd.GeoDataFrame:
    if map_id == 'translink-bus-stops-2026-11':
        stops = pd.read_excel(source, dtype=str)
        for column in ('Latitude', 'Longitude'):
            stops[column] = stops[column].astype(float)
        for column in ('Easting', 'Northing'):
            stops[column] = stops[column].astype('int64')
        return gpd.GeoDataFrame(stops, geometry=gpd.points_from_xy(stops.Longitude, stops.Latitude), crs=4326)
    inside = NOISE_LAYER if map_id == 'env-noise-belfast-international-airport-lden' else ''
    # Townlands.ie's zips hold a shapefile without a .cpg; its text is UTF-8.
    zipped = source.suffix == '.zip'
    rows = gpd.read_file(f'/vsizip/{source.as_posix()}{inside}' if zipped else source, engine='pyogrio', **({'encoding': 'UTF-8'} if zipped else {}))
    if rows.has_z.any():
        rows = rows.set_geometry(gpd.GeoSeries(shapely.force_2d(rows.geometry.values), index=rows.index, crs=rows.crs))
    return rows


def one_row_an_area(rows: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    """Tailte's pieces gathered by BDY_ID; a piece that names its area otherwise than the rest stops the run."""
    names = rows[TAILTE_NAMES].drop_duplicates()
    # 11 parishes give their Irish name on some pieces and leave it blank on others.
    named = names[names.GLE_NAME_VALUE.notna()].BDY_ID
    names = names[names.GLE_NAME_VALUE.notna() | ~names.BDY_ID.isin(named)]
    if rows.BDY_ID.isna().any() or names.BDY_ID.duplicated().any():
        raise SystemExit(f'a BDY_ID with several names: {names[names.BDY_ID.duplicated(keep=False)].to_string()}')
    shapes = [shapely.multipolygons(shapely.get_parts(group.values)) for _, group in rows.groupby('BDY_ID').geometry]
    areas = names.sort_values('BDY_ID').reset_index(drop=True)
    return gpd.GeoDataFrame(areas.astype({'BDY_ID': 'int64'}), geometry=shapes, crs=rows.crs)


def made_valid(rows: gpd.GeoDataFrame) -> tuple[gpd.GeoDataFrame, int]:
    bad = ~rows.is_valid
    if not bad.any():
        return rows, 0
    before = rows[bad].to_crs(ITM).area
    fixed = gpd.GeoSeries(shapely.make_valid(rows[bad].geometry.values, method='structure'), index=rows.index[bad], crs=rows.crs)
    moved = (fixed.to_crs(ITM).area - before).abs().max()
    if moved > SAME_AREA_M2:
        raise SystemExit(f'making a shape valid changes its area by {moved:.1f} square metres')
    rows = rows.copy()
    rows.loc[bad, 'geometry'] = fixed
    return rows, int(bad.sum())


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--map', required=True, choices=sorted(SOURCES))
    ap.add_argument('--source', type=Path, required=True)
    ap.add_argument('--out', type=Path, required=True)
    args = ap.parse_args()

    expected, rows_in, rows_out = SOURCES[args.map]
    found = sha256(args.source)
    if found != expected:
        raise SystemExit(f'{args.source.name}: SHA-256 {found}, not {expected}')
    rows = read(args.map, args.source)
    if len(rows) != rows_in:
        raise SystemExit(f'{args.source.name}: {len(rows)} rows, not {rows_in}')

    if args.map in ('baronies-roi', 'civil-parishes-roi'):
        rows = one_row_an_area(rows)
    elif args.map in ('baronies-all-island', 'civil-parishes-all-island'):
        rows = rows.drop(columns=EDITORS).astype({'OSM_ID': 'int64'})
    elif args.map == 'baronies-ni':
        rows = rows[['BAR_NAME', 'geometry']]
    elif args.map == 'env-noise-belfast-international-airport-lden':
        rows['noise_band'] = rows.gridcode.map(NOISE_BANDS)
        if rows.noise_band.isna().any():
            raise SystemExit(f'a gridcode with no band: {sorted(set(rows.gridcode))}')
    elif args.map == 'translink-bus-stops-2026-11':
        rows = rows[[*STOP_COLUMNS, 'geometry']]
    rows, fixed = made_valid(rows)
    if len(rows) != rows_out:
        raise SystemExit(f'{len(rows)} rows written, not {rows_out}')

    args.out.parent.mkdir(parents=True, exist_ok=True)
    rows.to_crs(4326).to_file(args.out, driver='FlatGeobuf', layer=args.map, engine='pyogrio')
    print(f'{args.out.name}: {rows_in} rows read, {rows_out} written, {fixed} made valid')
    return 0


if __name__ == '__main__':
    sys.exit(main())
