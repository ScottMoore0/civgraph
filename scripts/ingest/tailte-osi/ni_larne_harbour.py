"""
Draw Larne harbour as it was in the 1920s on the NI maps of 1921-30 made from the 1930 DED file.

NorthernIrelandDEDs1926.fgb drew Larne's Central and Curran DEDs out to the modern port.
NI_DEDs_1930.fgb, and every file made from it, has an older shoreline, but one that still takes about
25 acres of harbour mud into Central and draws the quay strip of Kilwaughter (the part of it outside
the town's boundary at Larne Harbour) too large. SHORE, BOUNDARY and QUAY are traced from the OSNI
six-inch County Antrim sheet 40, Edition 4 (revised 1921, partially revised 1930); Edition 3 (revised
1902-03) shows the same shore and the same "U.D. Bdy". The owner reviewed the line on 7 Dec 2026.

Three DEDs change, and nothing else: Central loses the mud seaward of SHORE, Curran runs to the
BOUNDARY, and Kilwaughter's quay strip is the land between BOUNDARY and QUAY. Larne UD and the Larne
county division are the five town DEDs joined; Larne RD and the Glenarm county division take the new
quay strip in place of the old.

Reads the published files (--src-dir) and writes each under a new name, with the tile
pipeline's source copies. Every row keeps its place (the tiles number features by row: civ_fid) and
its fields, except the AREA_* fields of a changed shape; verify() refuses any other difference.
"""
from __future__ import annotations

import argparse
import runpy
import shutil
import struct
import sys
import tempfile
from pathlib import Path

import pyogrio
import shapely
from pyproj import Transformer
from shapely.geometry import MultiPolygon, Polygon
from shapely.ops import transform, unary_union

from ni_deds_newcastle_merge import CACHE, ED, ROOT, TO_IG, ogr

open_sqlite_handle = runpy.run_path(str(ROOT / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']
LG = ROOT / 'data' / 'maps' / 'local-government'
BASE = 'NI_DEDs_1930.fgb'
FILES = {  # published file -> (new file, the tile source's map id)
    'NorthernIrelandDEDs1926.fgb': (ED / 'NorthernIrelandDEDs1926_v2.fgb', 'deds-ni-1926'),
    BASE: (ED / 'NI_DEDs_1930_v2.fgb', 'ded-1925-06-24'),
    'NI_DEDs_1924-04-01_partial.fgb': (ED / 'NI_DEDs_1924-04-01_v2_partial.fgb', 'ded-1924-04-01'),
    'NI_DEDs_1924-06-20_partial.fgb': (ED / 'NI_DEDs_1924-06-20_v2_partial.fgb', 'ded-1924-06-20'),
    'NI_DEDs_1925-04-01_v2_partial.fgb': (ED / 'NI_DEDs_1925-04-01_v3_partial.fgb', 'ded-1925-04-01'),
    'NI_DEDs_1930-04-01_partial.fgb': (ED / 'NI_DEDs_1930-04-01_v2_partial.fgb', 'ded-1930-04-01'),
    'NI_County_Electoral_Divisions_1924-04-01_partial.fgb': (ED / 'NI_County_Electoral_Divisions_1924-04-01_v2_partial.fgb', 'county-ed-1924-04-01'),
    'NI_County_Electoral_Divisions_1924-06-20.fgb': (ED / 'NI_County_Electoral_Divisions_1924-06-20_v2.fgb', 'county-ed-1924-06-20'),
    'NI_Admin_Areas_1921-05-03_1924-04-01.fgb': (LG / 'NI_Admin_Areas_1921-05-03_1924-04-01_v2.fgb', 'admin-areas-1921-05-03'),
    'NI_Admin_Areas_1924-06-01_1927-04-01.fgb': (LG / 'NI_Admin_Areas_1924-06-01_1927-04-01_v2.fgb', 'admin-areas-1924-06-01'),
    'NI_Admin_Areas_1928-01-23_1929-01-23.fgb': (LG / 'NI_Admin_Areas_1928-01-23_1929-01-23_v2.fgb', 'admin-areas-1928-01-23'),
    'Admin_Areas_01-04-1930.fgb': (LG / 'Admin_Areas_01-04-1930_v2.fgb', 'admin-areas-1930-04-01'),
}
CENTRAL, CURRAN, KILWAUGHTER = '35009', '35010', '35122'
# The county's serials tell Larne's DEDs from others of the same name: Gardenmore, Inver, Town Parks.
TOWN = (CENTRAL, CURRAN, '35011', '35012', '35013')
# Irish Grid (EPSG:29903), metres. SHORE runs west to east from Inver's boundary; it starts at the
# DED file's own vertex there. LANDWARD and SEAWARD only close the two areas: inside Curran, and at sea.
SHORE = [(340129.8, 402359.5), (340159.6, 402385.9), (340199.2, 402411.1), (340252.2, 402428.9), (340324.9, 402446.8),
         (340410.9, 402468.6), (340477.1, 402485.2), (340543.2, 402499.7), (340609.3, 402509.0), (340675.5, 402513.6)]
SHORE_START = (340109.65, 402325.80)
SEAWARD = [(340741.6, 401600.0), (340212.5, 401600.0), (340106.7, 402055.1), (340040.5, 402187.4)]
BOUNDARY = [(341570.5, 402379.3), (341555.9, 402339.6), (341528.1, 402311.2), (341514.9, 402276.8), (341491.1, 402240.4),
            (341473.9, 402196.1), (341456.7, 402171.0), (341443.4, 402137.9), (341435.5, 402121.3)]
LANDWARD = [(341423.6, 402129.9), (341410.4, 402144.5), (341456.7, 402243.7), (341509.6, 402422.3), (341536.1, 402481.8), (341567.1, 402489.8)]
QUAY = [(341450.1, 402118.0), (341496.4, 402078.4), (341483.1, 402022.1), (341552.6, 401999.0), (341555.9, 402088.3),
        (341522.8, 402101.5), (341570.5, 402184.2), (341585.7, 402276.8), (341594.3, 402323.1), (341562.5, 402329.7)]
TO_WGS = Transformer.from_crs(29903, 4326, always_xy=True)
HECTARE, ACRE = 1e4, 4046.8564


def lonlat(points) -> list[tuple[float, float]]:
    return [TO_WGS.transform(x, y) for x, y in points]


def area(geom) -> float:
    return transform(TO_IG.transform, geom).area


def largest(geom) -> Polygon:
    """The one real polygon of an overlay result; the rest must be rounding slivers."""
    parts = sorted((p for p in getattr(geom, 'geoms', [geom]) if p.geom_type == 'Polygon'), key=area, reverse=True)
    if any(area(p) > 1 for p in parts[1:]):
        raise SystemExit(f'an overlay left a second piece: {[round(area(p)) for p in parts]} m2')
    return parts[0]


def solid(geom) -> Polygon:
    """That polygon without holes, which must be rounding slivers too."""
    shape = largest(geom)
    if any(area(Polygon(h)) > 1 for h in shape.interiors):
        raise SystemExit('an overlay left a hole')
    return Polygon(shape.exterior)


def with_quay(geom, strip) -> MultiPolygon:
    """The shape with its separate part at Larne Harbour (Kilwaughter's quay strip) replaced."""
    spot = shapely.Point(*lonlat([(341540, 402250)])[0])
    parts = list(geom.geoms)
    at, = [i for i, p in enumerate(parts) if p.covers(spot)]
    if area(parts[at]) > 60000:
        raise SystemExit('the quay strip is not a part of its own')
    parts[at] = strip
    return MultiPolygon(parts)


def larne_shapes(deds: dict) -> dict:
    """The new shapes from the 1930 file's: the three DEDs by CSO_ID, the quay strip and the town."""
    central, inver = deds[CENTRAL], deds['35012']
    ring = [c for p in central.geoms for c in p.exterior.coords]
    start = min(ring, key=lambda c: shapely.Point(TO_IG.transform(*c)).distance(shapely.Point(SHORE_START)))
    if start not in {c for p in inver.geoms for c in p.exterior.coords}:
        raise SystemExit('the shore does not start on the Inver boundary')
    sea = Polygon([start, *lonlat(SHORE), *lonlat(SEAWARD)])
    strip = Polygon(lonlat(BOUNDARY[1:] + QUAY))
    curran = unary_union([deds[CURRAN], Polygon(lonlat(BOUNDARY + LANDWARD))]).difference(strip)
    new = {CENTRAL: MultiPolygon([solid(central.difference(sea))]), CURRAN: MultiPolygon([solid(curran)]),
           KILWAUGHTER: with_quay(deds[KILWAUGHTER], strip)}
    town = solid(unary_union([{**deds, **new}[i] for i in TOWN]))
    return {**new, 'strip': strip, 'town': MultiPolygon([town])}


def new_geometry(row, shapes: dict):
    """The row's new shape, or None for a row that stays as it is."""
    if row.get('ED_NAME'):
        return shapes.get(row['CSO_ID']) if row['COUNTY'] == 'ANTRIM' else None
    place = row.get('AdministrativeArea') or f"{row.get('CED')}, {row.get('COUNTY')}"
    if place in ('Larne Urban District', 'Larne, Antrim'):
        return shapes['town']
    if place in ('Larne Rural District', 'Glenarm, Antrim'):
        return with_quay(row.geometry, shapes['strip'])
    return None


def areas(row, geom) -> dict:
    """The area fields a file holds, measured on the Irish Grid and rounded as the file rounds them."""
    if 'AREA_HA' in row:
        return {'AREA_HA': round(area(geom) / HECTARE, 2), 'AREA_ACRES': round(area(geom) / ACRE, 1)}
    return {'AREA_ACRES': round(area(geom) / ACRE)} if 'AREA_ACRES' in row else {}


def verify(before, after, changes: dict) -> None:
    if list(after.columns) != list(before.columns) or len(after) != len(before):
        raise SystemExit('the columns or the row count changed')
    expected = before.drop(columns='geometry')
    for i, (_, fields) in changes.items():
        for name, value in fields.items():
            expected.loc[i, name] = value
    if not after.drop(columns='geometry').equals(expected):
        raise SystemExit('a field changed')
    for i, (old, new) in enumerate(zip(before.geometry, after.geometry)):
        if new.wkb != (changes[i][0] if i in changes else old).wkb:
            raise SystemExit(f'row {i} has the wrong shape')


def rewrite(src: Path, out: Path, changes: dict) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        gpkg = str(Path(tmp) / 'work.gpkg')
        ogr('-f', 'GPKG', gpkg, str(src), '-nln', 'work', '-preserve_fid', '-lco', 'SPATIAL_INDEX=NO', '-lco', 'GEOMETRY_NAME=geom')
        db = open_sqlite_handle(gpkg)
        first = db.execute('SELECT min(fid) FROM work').fetchone()[0]
        for i, (geom, fields) in changes.items():
            blob = b'GP\x00\x01' + struct.pack('<i', 4326) + geom.wkb
            names = ', '.join(f'"{k}" = ?' for k in ('geom', *fields))
            db.execute(f'UPDATE work SET {names} WHERE fid = ?', (blob, *fields.values(), i + first))
        db.commit()
        db.close()
        out.parent.mkdir(parents=True, exist_ok=True)
        out.unlink(missing_ok=True)
        # No spatial index: it would re-sort the rows.
        ogr('-f', 'FlatGeobuf', str(out), gpkg, '-sql', 'SELECT * FROM work ORDER BY fid', '-nln', out.stem, '-lco', 'SPATIAL_INDEX=NO')


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--src-dir', type=Path, default=ED, help='folder holding the published files (district files may be in data/maps/local-government/)')
    src_dir = ap.parse_args().src_dir
    base = pyogrio.read_dataframe(src_dir / BASE)
    deds = {r.CSO_ID: r.geometry for r in base.itertuples() if r.CSO_ID in (*TOWN, KILWAUGHTER) and r.COUNTY == 'ANTRIM'}
    shapes = larne_shapes(deds)
    CACHE.mkdir(parents=True, exist_ok=True)
    for name, (out, map_id) in FILES.items():
        src = src_dir / name if (src_dir / name).exists() else LG / name
        before = pyogrio.read_dataframe(src)
        changes = {}
        for i, row in before.iterrows():
            geom = new_geometry(row, shapes)
            if geom is not None:
                changes[i] = (geom, areas(row, geom))
        rewrite(src, out, changes)
        verify(before, pyogrio.read_dataframe(out), changes)
        shutil.copyfile(out, CACHE / f'{map_id}.fgb')
        names = [next(filter(None, map(before.loc[i].get, ('ED_NAME', 'CED', 'AdministrativeArea')))) for i in changes]
        print(f'{out.name}: {len(before)} rows; ' + '; '.join(
            f'{n} {area(before.geometry[i]) / ACRE:,.2f} -> {area(g) / ACRE:,.2f} acres' for n, (i, (g, _)) in zip(names, changes.items())))
    print(f"quay strip: {area(shapes['strip']) / ACRE:.2f} acres")
    return 0


if __name__ == '__main__':
    sys.exit(main())
