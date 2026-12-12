"""
Phelim Birch's note "1926 & 1911 DED map errors" (Drive, 24 Oct 2026): the corrections that still apply.

The note lists ten errors. Seven were already put right on the site's 1911 maps by 1 Nov 2026 (the Ulster
layer is now Phelim's own 1912 map, matched to the 1911 census; Monkstown, Co. Cork, is one DED again in the
Munster file; Leinster is Phelim's own 29 Apr 1910 map). What still stands is on Paddy Matthews's Leinster file
of the 1 Oct 1921 edition (eds-1926; the same file is behind the hidden eds-roi-1921-06-28), and Drogheda on
both editions. This script makes:

1. Leinster1926EDs_2026-12-09.fgb and its tile source eds-leinster-1926-2026-12-09.fgb, with
   a) Wicklow Urban as one DED: the three ward polygons (Castle, Kilmantin, Abbey), which already share one
      OBJECTID, CSO_ID and area, are dissolved. No new line. The merged DED keeps the first ward's row; the
      file's last two rows move into the two rows freed (as ni_deds_newcastle_merge.py does), so every other
      feature keeps its row (civ_fid).
   b) three whole townlands moved between DEDs along the townland layer's own lines (Townlands_Dublin.fgb,
      Tailte Eireann): Clonskeagh (barony of Uppercross) from Rathmines and Rathgar East to Donnybrook,
      Conyngham Road from Arran Quay to New Kilmainham, Roebuck (barony of Dublin) from Dundrum to
      Pembroke East. Phelim's own 1910 and 1 Oct 1921 maps have all three this way.
2. Review candidates only (--review-dir, never data/maps): Drogheda's three DEDs (Fair Gate, West Gate,
   St. Lawrence Gate) as Phelim drew them in "1921 10 01 ROI.fgb", on the 1 Oct 1921 Leinster file and on
   Phelim's 29 Apr 1910 Leinster file. These move lines, so they wait for the owner's review; the 1901 and 1911
   census areas (Table VI, Louth) agree with the lines on the site, not with these.

Reads the published files from --src-dir (the main checkout's data/maps/electoral-divisions) and the tile
source cache from --cache-dir; writes only into this checkout and the review folder. Each changed row is
logged with its area before and after in acres (Irish Transverse Mercator).
"""
from __future__ import annotations

import argparse
import json
import runpy
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

import pyogrio
import shapely
from pyproj import Transformer
from shapely.geometry import MultiPolygon
from shapely.ops import transform, unary_union

ROOT = Path(__file__).resolve().parent.parent.parent.parent
ED = ROOT / 'data' / 'maps' / 'electoral-divisions'
CACHE = ROOT / 'render' / 'source-cache' / 'vector-intake'
VERSION = '2026-12-09'
ACRE = 4046.8564224
TO_ITM = Transformer.from_crs(4326, 2157, always_xy=True)
SLIVER_ACRES = 0.25
open_sqlite_handle = runpy.run_path(str(ROOT / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']

WICKLOW = ['WICKLOW URBAN (CASTLE)', 'WICKLOW URBAN (KILMANTIN)', 'WICKLOW URBAN (ABBEY)']
WICKLOW_FIELDS = {'ED_NAME': 'WICKLOW URBAN', 'CSO_P_NAME': 'Wicklow Urban'}
# (townland OBJECTID in Townlands_Dublin.fgb, its name there, from DED, to DED)
TOWNLANDS = [
    (50640, 'Clonskeagh [B: Uppercross]', 'RATHMINES and RATHGAR EAST', 'DONNYBROOK'),
    (50579, 'Conyngham Road', 'ARRAN QUAY', 'NEW KILMAINHAM'),
    (50639, 'Roebuck [B: Dublin]', 'DUNDRUM', 'PEMBROKE EAST'),
]
GATES = ['FAIR GATE', 'WEST GATE', 'ST. LAWRENCE GATE']


def acres(geom) -> float:
    return round(transform(TO_ITM.transform, geom).area / ACRE, 2)


def multi(geom):
    geom = shapely.make_valid(geom)
    if geom.geom_type == 'GeometryCollection':
        geom = unary_union([g for g in geom.geoms if g.geom_type in ('Polygon', 'MultiPolygon')])
    return MultiPolygon([geom]) if geom.geom_type == 'Polygon' else geom


def key(name) -> str:
    return ' '.join(str(name).upper().split())


def find(frame, column: str, name: str, county: str) -> int:
    hits = frame.index[(frame[column].map(key) == key(name)) & (frame.COUNTY.str.upper() == county)]
    if len(hits) != 1:
        raise SystemExit(f'{name}, {county}: {len(hits)} rows')
    return int(hits[0])


def write(src: Path, out: Path, geoms: dict, fields: dict, drop: list[int]) -> None:
    """Copy src to out with new shapes and fields for some rows and some rows removed; the file's last rows
    move into the removed rows, so every other row keeps its place. No spatial index (it would re-sort)."""
    with tempfile.TemporaryDirectory() as tmp:
        gpkg = str(Path(tmp) / 'work.gpkg')
        subprocess.run(['ogr2ogr', '-f', 'GPKG', gpkg, str(src), '-nln', 'work', '-preserve_fid',
                        '-lco', 'SPATIAL_INDEX=NO', '-lco', 'GEOMETRY_NAME=geom'], check=True, capture_output=True)
        db = open_sqlite_handle(gpkg)
        first = db.execute('SELECT min(fid) FROM work').fetchone()[0]
        for i, geom in geoms.items():
            blob = b'GP\x00\x01' + struct.pack('<i', 4326) + geom.wkb
            sets = {'geom': blob, **fields.get(i, {})}
            db.execute(f'UPDATE work SET {", ".join(f"{chr(34)}{k}{chr(34)} = ?" for k in sets)} WHERE fid = ?',
                       (*sets.values(), i + first))
        last = db.execute('SELECT max(fid) FROM work').fetchone()[0]
        for i in sorted(drop):
            db.execute('DELETE FROM work WHERE fid = ?', (i + first,))
        for i in sorted(drop):
            while last in [d + first for d in drop]:
                last -= 1
            if last > i + first:
                db.execute('UPDATE work SET fid = ? WHERE fid = ?', (i + first, last))
                last -= 1
        db.commit()
        db.close()
        out.parent.mkdir(parents=True, exist_ok=True)
        out.unlink(missing_ok=True)
        subprocess.run(['ogr2ogr', '-f', 'FlatGeobuf', str(out), gpkg, '-sql', 'SELECT * FROM work ORDER BY fid',
                        '-nln', out.stem, '-lco', 'SPATIAL_INDEX=NO'], check=True, capture_output=True)


def reassign(frame, column: str, townlands, county: str, log: list) -> dict:
    """{row: new shape} for each townland moved whole from one DED to another."""
    shapes = {}
    for oid, name, src_name, dst_name in TOWNLANDS:
        tl = townlands.loc[townlands.OBJECTID == oid]
        if len(tl) != 1 or tl.ENG_NAME_VALUE.iloc[0] != name:
            raise SystemExit(f'townland {oid} is not {name}')
        a, b = find(frame, column, src_name, county), find(frame, column, dst_name, county)
        ga, gb = shapes.get(a, frame.geometry[a]), shapes.get(b, frame.geometry[b])
        piece = shapely.make_valid(tl.geometry.iloc[0]).intersection(ga)
        rest = ga.difference(piece)
        parts = list(getattr(rest, 'geoms', [rest]))
        main = max(parts, key=lambda p: p.area)
        slivers = [p for p in parts if p is not main and acres(p) < SLIVER_ACRES and p.distance(gb) < 1e-7]
        kept = [p for p in parts if p is main or p not in slivers]
        new_a = multi(unary_union(kept))
        new_b = multi(unary_union([gb, piece, *slivers]))
        log.append({'change': f'{name}: {src_name} -> {dst_name}', 'townland_acres': acres(tl.geometry.iloc[0]),
                    'moved_acres': acres(piece), 'sliver_acres': round(sum(acres(p) for p in slivers), 3),
                    src_name: [acres(ga), acres(new_a)], dst_name: [acres(gb), acres(new_b)],
                    'overlap_after_acres': acres(new_a.intersection(new_b))})
        shapes[a], shapes[b] = new_a, new_b
    return shapes


def gates_from(frame, column: str, phelim, log: list, label: str) -> dict:
    """{row: shape} for Drogheda's three DEDs as Phelim's 1 Oct 1921 file draws them, kept inside the three
    DEDs' present outer boundary (so no neighbour changes); any scrap left goes to the gate it touches most."""
    rows = [find(frame, column, g, 'LOUTH') for g in GATES]
    outer = unary_union([frame.geometry[i] for i in rows])
    new = {}
    for g, i in zip(GATES, rows):
        p = phelim.loc[phelim.ENGLISH.map(key) == key(g)]
        p = p.loc[p.COUNTY.str.upper() == 'LOUTH']
        new[i] = shapely.make_valid(p.geometry.iloc[0]).intersection(outer)
    left = outer.difference(unary_union(list(new.values())))
    for scrap in getattr(left, 'geoms', [left]):
        if scrap.is_empty:
            continue
        best = max(rows, key=lambda i: scrap.buffer(1e-6).intersection(new[i]).area)
        new[best] = new[best].union(scrap)
    for g, i in zip(GATES, rows):
        new[i] = multi(new[i])
        log.append({'file': label, 'change': f'Drogheda {g} (review candidate)', 'acres': [acres(frame.geometry[i]), acres(new[i])]})
    return new


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--src-dir', type=Path, default=ED, help='folder holding Leinster1926EDs.fgb and the Leinster 1910 file')
    ap.add_argument('--cache-dir', type=Path, default=CACHE, help='folder holding eds-leinster-1926-area-ids-2026-12-08.fgb')
    ap.add_argument('--townlands', type=Path, required=True, help='Townlands_Dublin.fgb')
    ap.add_argument('--phelim-1921', type=Path, required=True, help="Phelim Birch's '1921 10 01 ROI.fgb'")
    ap.add_argument('--review-dir', type=Path, required=True, help='folder for the Drogheda review candidates')
    args = ap.parse_args()
    townlands = pyogrio.read_dataframe(args.townlands, columns=['OBJECTID', 'ENG_NAME_VALUE']).set_crs(4326, allow_override=True)
    townlands['geometry'] = shapely.force_2d(townlands.geometry)
    phelim = pyogrio.read_dataframe(args.phelim_1921)
    log: list = []

    sources = [(args.src_dir / 'Leinster1926EDs.fgb', ED / f'Leinster1926EDs_{VERSION}.fgb', False),
               (args.cache_dir / 'eds-leinster-1926-area-ids-2026-12-08.fgb', CACHE / f'eds-leinster-1926-{VERSION}.fgb', True)]
    for src, out, ids in sources:
        frame = pyogrio.read_dataframe(src)
        if len(frame) != 1019:
            raise SystemExit(f'{src.name}: {len(frame)} rows, expected 1019')
        rows = [find(frame, 'ED_NAME', w, 'WICKLOW') for w in WICKLOW]
        if frame.OBJECTID[rows].nunique() != 1:
            raise SystemExit('the Wicklow wards do not share one OBJECTID')
        wick = multi(unary_union([frame.geometry[i] for i in rows]))
        geoms = {rows[0]: wick}
        fields = {rows[0]: dict(WICKLOW_FIELDS, **({'area_id': str(int(frame.OBJECTID[rows[0]]))} if ids else {}))}
        log.append({'file': out.name, 'change': 'Wicklow Urban: three wards dissolved into one DED',
                    'acres': [[acres(frame.geometry[i]) for i in rows], acres(wick)], 'row': rows[0], 'rows_freed': rows[1:],
                    'rows_moved': {str(len(frame) - 1 - n): r for n, r in enumerate(sorted(rows[1:]))}})
        sub: list = []
        geoms.update(reassign(frame, 'ED_NAME', townlands, 'DUBLIN', sub))
        log.extend({'file': out.name, **s} for s in sub)
        write(src, out, geoms, fields, rows[1:])
        after = pyogrio.read_dataframe(out)
        if len(after) != len(frame) - 2:
            raise SystemExit(f'{out.name}: {len(after)} rows')
        if ids and after.area_id.nunique() != len(after):
            raise SystemExit(f'{out.name}: two features share an area_id')
        print(f'{out.name}: {len(frame)} -> {len(after)} features')

    args.review_dir.mkdir(parents=True, exist_ok=True)
    for src, column, name in [(args.src_dir / 'Leinster1926EDs.fgb', 'ED_NAME', f'Leinster1926EDs_{VERSION}_drogheda-candidate.fgb'),
                              (args.src_dir / 'Wards_DEDs_Leinster_1910_April_29_2026-11-23.fgb', 'ENGLISH',
                               f'Wards_DEDs_Leinster_1910_April_29_{VERSION}_drogheda-candidate.fgb')]:
        frame = pyogrio.read_dataframe(src)
        geoms = gates_from(frame, column, phelim, log, name)
        out = args.review_dir / name
        write(src, out, geoms, {}, [])
        print(f'{name}: written for review')

    (args.review_dir / f'ded-error-note-fixes-{VERSION}.json').write_text(json.dumps(log, indent=1), encoding='utf-8')
    print(json.dumps(log, indent=1))
    return 0


if __name__ == '__main__':
    sys.exit(main())
