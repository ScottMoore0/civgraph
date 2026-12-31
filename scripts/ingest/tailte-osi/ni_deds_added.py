"""
Add to six Northern Ireland DED maps the divisions they lacked and whose line is held, and move Aughnahoory (owner, 29 Dec 2026).

The maps of 20 Jun 1924 and 1 Apr 1925: Whitehead, Templecorran and Island Magee South as the order of 18 May 1923 has them
(Belfast Gazette, issue 105, 29 Jun 1923, p. 288): whole townlands, less the corner of Lockstown that Paddy Matthews's Glynn
holds. The head of Larne Lough, in no townland, stays empty.

The maps the censuses are drawn on (26 Jun 1935, 1 Apr 1950, 1 Apr 1958, 2 Apr 1969): thirty divisions, each as an earlier
edition draws it, or a town as the district map of the day draws it, or an earlier division less that town, or the whole
townlands an order or notice names. On the last three, Aughnahoory goes from Ballinran to Ballykeel, as the order of
21 Dec 1936 has it (issue 809, 25 Dec 1936, p. 486).

Every other row keeps its shape, its fields and its place: the tiles number features by row, and the census tables name those
numbers. The new rows follow the last one. Reads the published files under --maps and writes new names.
"""
from __future__ import annotations

import argparse
import shutil
import struct
import sys
import tempfile
from pathlib import Path

import pyogrio
import shapely
from shapely.geometry import MultiPolygon
from shapely.ops import transform

from ni_deds_newcastle_merge import CACHE, ED, ROOT, TO_IG, ogr
from ni_larne_harbour import ACRE, HECTARE, area, open_sqlite_handle

# Whole townlands, by TOWNLAND_ID in the OSNI open layer of the county, in the order the source names them.
TOWNLANDS = {
    'WHITEHEAD': ('Antrim', [2635]),
    'TEMPLECORRAN': ('Antrim', [2419, 2481, 2557, 2589, 2562, 2512, 2642, 2643, 2703, 2522, 2759, 2688, 2447, 2449]),
    'ISLAND MAGEE SOUTH': ('Antrim', [2267, 2327, 2394, 2279, 2480, 2577, 2483, 2341, 2426, 2552]),
    'AUGHNAHOORY': ('Down', [9467]),
    'BALLYKEEL': ('Down', [9467, 9476, 9501]),  # issue 809, p. 486
    'BUSH': ('Tyrone', [4702, 4734, 4939, 4867, 4725, 4614, 4511, 4644, 4925, 4964, 4589, 4847, 4820, 4909, 5001, 4961, 4949, 4948, 4738, 4832]),  # issue 1424, p. 245
    'GRANVILLE': ('Tyrone', [5429, 5663, 5659, 5545, 5609, 5383, 5634, 5105, 5208, 5736, 5558, 5520, 5329, 5233, 4972, 5517, 5199, 5145, 5328, 5730, 5555, 5426, 5657, 5622, 5763, 5888, 5728, 5464]),
    'BALLYGOMARTIN': ('Antrim', [3589, 3873, 4071, 3592, 3602, 3677, 3684, 3958, 3738, 3791, 3291, 3782, 3694, 4003, 3848, 3450, 3504, 3985, 3320]),  # issue 1848, p. 311: what lies outside the city
}
OMAGH, STRABANE, BANGOR, KILKEEL = 'Omagh Urban District', 'Strabane Urban District', 'Bangor Municipal Borough', 'Kilkeel Urban District'
D1950, D1958, D1969 = '1950-04-01_1955-04-01', '1958-04-01_1962-01-01', '1969-04-02_1969-04-02'


def like(name, edition, before, cso, how=None, **fields):
    """A new row: its name, the edition and the row of it (its name there, its CSO_ID) whose fields it takes, and whose shape unless `how` says otherwise."""
    return {'name': name, 'edition': edition, 'before': before, 'cso': cso, 'how': how, 'fields': fields}


def townlands(name, edition, before, cso, **fields):
    return like(name, edition, before, cso, ('townlands', name), **fields)


def kilkeel(dates, rural):
    return [like('KILKEEL URBAN', '1935-06-26_v2', 'KILKEEL SOUTH', '38104', ('town', dates, KILKEEL), CSO_ID=None, civ_fid=702, AdministrativeArea=KILKEEL),
            townlands('BALLYKEEL', '1950-04-01_v2', 'BALLINRAN', '38092', CSO_ID=None, civ_fid=703, AdministrativeArea=rural)]


WHITEHEAD = [townlands('WHITEHEAD', '1935-06-26_v2', 'WHITEHEAD URBAN', '35126', CSO_ID=None, civ_fid=704, AdministrativeArea='Larne Rural District'),
             townlands('TEMPLECORRAN', '1945-04-01_v2', 'TEMPLECORRAN', '35125'), townlands('ISLAND MAGEE SOUTH', '1945-04-01_v2', 'ISLAND MAGEE SOUTH', '35121')]
GLYNN = like('GLYNN', '1947-10-02_v2', 'GLYNN', '35119')
CROSSMORE = like('CROSSMORE', '1947-10-02_v2', 'CROSSMORE', '36021')
OMAGH_NORTH = like('OMAGH NORTH', '1933-04-24_v2', 'OMAGH NORTH URBAN', '42005')
WATERSIDE = like('WATERSIDE', '1935-06-26_v2', 'WATERSIDE', '40004')
CASTLE, CLIFTON, DUFFERIN = (like(f'BANGOR {n.split()[0]}', '1949-07-07_v2', n, cso) for n, cso in (('CASTLE (BANGOR)', '38004'), ('CLIFTON', '38005'), ('DUFFERIN', '38006')))
BUSH, GRANVILLE = townlands('BUSH', '1948-04-01_v2', 'BUSH', '42064'), townlands('GRANVILLE', '1948-04-01_v2', 'GRANVILLE', '42072')
LISBURN_SOUTH = like('LISBURN SOUTH', '1954-08-01_v2', 'LISBURN SOUTH', '35016')
DUNCAIRN = like('DUNCAIRN', '1957-04-01_v2', 'DUNCAIRN', '37005')
STRABANE_WARDS = [like(f'STRABANE {w}', '1968-04-01_v2', f'STRABANE {w} URBAN', cso) for w, cso in (('NORTH', '42009'), ('SOUTH', '42010'), ('WEST', '42011'))]
MAPS = {  # published file: its map, the new file, the new rows
    '1924-06-20_v2': ('ded-1924-06-20', 'NI_DEDs_1924-06-20_v3', WHITEHEAD),
    '1925-04-01_v3': ('ded-1925-04-01', 'NI_DEDs_1925-04-01_v4', WHITEHEAD),
    '1935-06-26_v2': ('ded-1935-06-26', 'NI_DEDs_1935-06-26_v3_partial', [like('OMAGH NORTH URBAN', '1933-04-24_v2', 'OMAGH NORTH URBAN', '42005')]),
    '1950-04-01_v2': ('ded-1950-04-01', 'NI_DEDs_1950-04-01_v3_partial', [
        GLYNN, CROSSMORE, CASTLE, CLIFTON, DUFFERIN, *kilkeel(D1950, 'Kilkeel Rural District'), OMAGH_NORTH, BUSH, GRANVILLE, WATERSIDE]),
    '1958-04-01_v2': ('ded-1958-04-01', 'NI_DEDs_1958-04-01_v3_partial', [
        LISBURN_SOUTH, GLYNN, townlands('BALLYGOMARTIN', '1957-04-01_v2', 'BALLYGOMARTIN', '35103', AdministrativeArea='Lisburn Rural District'), CROSSMORE, CLIFTON, DUFFERIN,
        *kilkeel(D1958, 'Kilkeel Rural District'), OMAGH_NORTH, BUSH, GRANVILLE, WATERSIDE, DUNCAIRN]),
    '1969-04-02_v2': ('ded-1969-04-02', 'NI_DEDs_1969-04-02_v3_partial', [
        like('BALLYCLARE URBAN', '1964-06-02_v2', 'BALLYCLARE URBAN', '35003', ('town', D1969, 'Ballyclare Urban District')),
        like('LISBURN SOUTH', '1954-08-01_v2', 'LISBURN SOUTH', '35016', AdministrativeArea='Lisburn Municipal Borough'),
        like('BALLYCLARE RURAL', '1964-06-02_v2', 'BALLYCLARE RURAL', '35020', ('less', D1969, 'Ballyclare Urban District')),
        GLYNN, like('DERRYAGHY', '1962-04-01_v2', 'DERRYAGHY', '35131'), CROSSMORE, *kilkeel(D1969, 'South Down Rural District'),
        like('STRABANE EAST', '1968-04-01_v2', 'STRABANE EAST URBAN', '42008', ('town', D1969, STRABANE)), *STRABANE_WARDS, BUSH, GRANVILLE,
        *(like(n, '1963-09-13_v2', n, cso, ('less', D1969, OMAGH)) for n, cso in (('EDENDERRY', '42094'), ('MOUNTJOY FOREST WEST', '42107'), ('OMAGH RURAL', '42111'))),
        like('EDYMORE', '1968-04-01_v2', 'EDYMORE', '42133', ('less', D1969, STRABANE)), WATERSIDE,
        like('PORTSTEWART', '1962-01-01_v2', 'PORTSTEWART RURAL', '41020'), like('SOMERSET', '1962-01-01_v2', 'SOMERSET', '41023'), DUNCAIRN,
        like('FALLS', '1962-01-01_v2', 'FALLS', '37006'), like("ST. ANNE'S", '1962-01-01_v2', "ST. ANNE'S", '37009')]),
}


def width(polygon) -> float:
    """The mean width of a narrow shape, in metres."""
    ground = transform(TO_IG.transform, polygon)
    return 2 * ground.area / ground.length


def solid(geom) -> MultiPolygon:
    """The polygons of an overlay, without the slivers and pinholes that two copies of one line leave."""
    real = lambda p: area(p) >= 100 and width(p) >= 1
    parts = [p for g in shapely.get_parts(shapely.make_valid(geom)) for p in shapely.get_parts(g) if p.geom_type == 'Polygon']
    return MultiPolygon([shapely.Polygon(p.exterior, [r for r in p.interiors if real(shapely.Polygon(r))]) for p in parts if real(p)])


class Source:
    """The published files. Only the rows asked for are read: whole, the files do not fit in half a gigabyte together."""
    def __init__(self, root: Path):
        self.root = root

    def rows(self, name: str, where: str, count: int = 1):
        d = pyogrio.read_dataframe(self.root / name, where=where)
        if len(d) != count:
            raise SystemExit(f'{name}: {len(d)} rows for {where}, not {count}')
        return d

    def division(self, row: dict):
        name = row['before'].replace("'", "''")
        return self.rows(f"electoral-divisions/NI_DEDs_{row['edition']}_partial.fgb", f"ED_NAME = '{name}' AND CSO_ID = '{row['cso']}'").iloc[0]

    def town(self, dates: str, name: str):
        return shapely.make_valid(self.rows(f'local-government/NI_Admin_Areas_{dates}_partial.fgb', f"AdministrativeArea = '{name}'").geometry[0])

    def townlands(self, name: str):
        county, ids = TOWNLANDS[name]
        found = self.rows(f'townlands/{county}Townlands.fgb', f"TOWNLAND_ID IN ({', '.join(map(str, ids))})", len(ids))
        return shapely.union_all(shapely.make_valid(found.geometry.values))


def shape(source: Source, row: dict, before, placed: list):
    """The new row's shape: an earlier edition's untouched, or one made of other files, cut where a division already placed begins."""
    how = row['how']
    if how is None:
        return before.geometry
    if how[0] == 'townlands':
        geom = source.townlands(how[1])
    else:
        town = source.town(*how[1:])
        geom = town if how[0] == 'town' else shapely.make_valid(before.geometry).difference(town)
    near = [shapely.make_valid(g) for g in placed if g.intersects(shapely.box(*geom.bounds))]
    return solid(geom.difference(shapely.union_all(near)))


def measured(geom) -> dict:
    return {'AREA_HA': round(area(geom) / HECTARE, 2), 'AREA_ACRES': round(area(geom) / ACRE, 1)}


def edited(source: Source, drawn, rows: list) -> tuple[dict, list]:
    """The rows of an edition that change (row: shape and fields), and the rows added to it."""
    changed = {}
    if any(r['name'] == 'BALLYKEEL' for r in rows):
        at, = drawn[(drawn.ED_NAME == 'BALLINRAN') & (drawn.COUNTY == 'DOWN')].index
        geom = solid(shapely.make_valid(drawn.geometry[at]).difference(source.townlands('AUGHNAHOORY')))
        changed[at] = (geom, measured(geom))
    placed = [changed[i][0] if i in changed else g for i, g in drawn.geometry.items()]
    made = {}
    for row in sorted(rows, key=lambda r: r['how'] is not None):  # the untouched first: the others give way to them
        before = source.division(row)
        geom = shape(source, row, before, placed)
        fields = {k: before[k] for k in drawn.columns if k != 'geometry'}
        fields.update({'ED_NAME': row['name'], 'edition': drawn.edition[0], **({} if row['how'] is None else measured(geom)), **row['fields']})
        placed.append(geom)
        made[row['name']] = (geom, fields)
    return changed, [made[r['name']] for r in rows]


def write(src: Path, out: Path, changed: dict, added: list) -> None:
    blob = lambda geom: b'GP\x00\x01' + struct.pack('<i', 4326) + geom.wkb
    with tempfile.TemporaryDirectory() as tmp:
        gpkg = str(Path(tmp) / 'work.gpkg')
        ogr('-f', 'GPKG', gpkg, str(src), '-nln', 'work', '-preserve_fid', '-lco', 'SPATIAL_INDEX=NO', '-lco', 'GEOMETRY_NAME=geom')
        db = open_sqlite_handle(gpkg)
        first, last = db.execute('SELECT min(fid), max(fid) FROM work').fetchone()
        plain = lambda v: v.item() if hasattr(v, 'item') else v
        for i, (geom, fields) in changed.items():
            db.execute(f"UPDATE work SET geom = ?, {', '.join(f'{k} = ?' for k in fields)} WHERE fid = ?", (blob(geom), *fields.values(), i + first))
        for n, (geom, fields) in enumerate(added, 1):
            db.execute(f"INSERT INTO work (fid, geom, {', '.join(fields)}) VALUES (?, ?{', ?' * len(fields)})", (last + n, blob(geom), *map(plain, fields.values())))
        db.commit()
        db.close()
        out.parent.mkdir(parents=True, exist_ok=True)
        out.unlink(missing_ok=True)
        # No spatial index: it would re-sort the rows.
        ogr('-f', 'FlatGeobuf', str(out), gpkg, '-sql', 'SELECT * FROM work ORDER BY fid', '-nln', out.stem, '-lco', 'SPATIAL_INDEX=NO')


def verify(before, after, changed: dict, added: list) -> None:
    if list(after.columns) != list(before.columns) or len(after) != len(before) + len(added):
        raise SystemExit('the columns or the row count changed')
    for i in range(len(before)):
        old, new = before.iloc[i], after.iloc[i]
        geom, fields = changed.get(i, (old.geometry, {}))
        if new.geometry.wkb != geom.wkb or any(new[k] != fields.get(k, old[k]) and not (new[k] is None and old[k] is None) for k in before.columns if k != 'geometry'):
            raise SystemExit(f'row {i} is not as it should be')
    for (geom, fields), (_, new) in zip(added, after.iloc[len(before):].iterrows(), strict=True):
        if new.geometry.wkb != geom.wkb or new.ED_NAME != fields['ED_NAME']:
            raise SystemExit(f"{fields['ED_NAME']} was not written as made")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--maps', type=Path, default=ROOT / 'data' / 'maps', help='the folder of the published map files')
    ap.add_argument('--only', nargs='*', default=list(MAPS), help='editions to write')
    args = ap.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    for edition in args.only:
        map_id, name, rows = MAPS[edition]
        src, out = args.maps / f'electoral-divisions/NI_DEDs_{edition}_partial.fgb', ED / f'{name}.fgb'
        before = pyogrio.read_dataframe(src)
        changed, added = edited(Source(args.maps), before, rows)
        write(src, out, changed, added)
        verify(before, pyogrio.read_dataframe(out), changed, added)
        shutil.copyfile(out, CACHE / f'{map_id}-2026-12-29.fgb')
        print(f'{map_id}: {out.name}, {len(before)} rows and {len(added)} more')
        for i, (geom, _) in changed.items():
            print(f'  {i} {before.ED_NAME[i]}: {area(before.geometry[i]) / ACRE:,.1f} -> {area(geom) / ACRE:,.1f} acres')
        for n, (geom, fields) in enumerate(added, len(before)):
            print(f"  {n} {fields['ED_NAME']}: {area(geom) / ACRE:,.1f} acres, {len(shapely.get_parts(geom))} parts; {fields['AdministrativeArea']}; {fields['CED']}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
