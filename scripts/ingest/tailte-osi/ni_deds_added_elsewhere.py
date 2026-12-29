"""
Put the divisions of ni_deds_added.py on the other Northern Ireland DED maps too, where they stood at that date.

A division is copied, shape and fields, from the approved map it stands on, to every edition between the order that made it so
and the next order that changed it (the orders are in data/database/ni-boundary-orders-1921-1972.json). Ballinran loses
Aughnahoory on the same editions as Ballykeel gains it.

Not copied, because the printed acreage says the shape is a little too big: Crossmore (5 acres of 5,065 went to Keady on
1 Apr 1948), Glynn from 1 Apr 1956 (7 acres of 5,011) and Somerset from 1 Apr 1962 (2 acres of 5,656).

Reads the published files under --maps and the six approved files beside the output; writes new names.
"""
from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

import pyogrio

from ni_deds_added import ACRE, CACHE, ED, ROOT, area, verify, write

APPROVED = {d: f'NI_DEDs_{d}_v3{end}.fgb' for d, end in (('1924-06-20', ''), ('1935-06-26', '_partial'), ('1950-04-01', '_partial'), ('1958-04-01', '_partial'), ('1969-04-02', '_partial'))}
# division, the approved map it is copied from, the first and last day it stood so (Belfast Gazette, issue and page)
PIECES = [
    ('WHITEHEAD', '1924-06-20', '1924-04-01', '1925-06-23'), ('TEMPLECORRAN', '1924-06-20', '1924-04-01', '1925-06-23'), ('ISLAND MAGEE SOUTH', '1924-06-20', '1924-04-01', '1925-06-23'),  # 105 p. 288; 209
    ('LISBURN SOUTH', '1958-04-01', '1955-04-01', '1964-06-01'), ('LISBURN SOUTH', '1969-04-02', '1964-06-02', '1972'),  # 1747 p. 330; a borough from 2 Jun 1964
    ('BALLYCLARE URBAN', '1969-04-02', '1965-04-01', '1972'), ('BALLYCLARE RURAL', '1969-04-02', '1965-04-01', '1972'),  # 2305 pp. 175-177
    ('GLYNN', '1950-04-01', '1948-04-01', '1956-03-31'),  # 1379 p. 295; 1819 p. 121
    ('BALLYGOMARTIN', '1958-04-01', '1958-04-01', '1963-09-12'),  # 1848 p. 311; 2209 p. 336
    ('DERRYAGHY', '1969-04-02', '1963-09-13', '1972'),  # 2209 p. 336
    ('CASTLE (BANGOR)', '1950-04-01', '1950-04-01', '1956-03-31'), ('CLIFTON', '1950-04-01', '1950-04-01', '1962-03-31'), ('DUFFERIN', '1950-04-01', '1950-04-01', '1962-03-31'),  # 1490 p. 9; 1819 p. 121; 2121 p. 59
    ('KILKEEL URBAN', '1950-04-01', '1937-04-01', '1972'),  # 787 p. 274; 809 pp. 485-486
    ('BALLYKEEL', '1950-04-01', '1937-04-01', '1966-07-03'), ('BALLYKEEL', '1969-04-02', '1966-07-04', '1972'),  # 809 p. 486; the district renamed South Down
    ('OMAGH NORTH URBAN', '1935-06-26', '1935-06-26', '1964-03-31'),  # 731 p. 208; 2209 p. 330
    ('BUSH', '1950-04-01', '1949-04-01', '1972'), ('GRANVILLE', '1950-04-01', '1949-04-01', '1972'),  # 1424 p. 245
    ('EDENDERRY', '1969-04-02', '1964-04-01', '1972'), ('MOUNTJOY FOREST WEST', '1969-04-02', '1964-04-01', '1972'), ('OMAGH RURAL', '1969-04-02', '1964-04-01', '1972'),  # 2209 p. 334
    *((n, '1969-04-02', '1969-04-01', '1972') for n in ('STRABANE EAST URBAN', 'STRABANE NORTH URBAN', 'STRABANE SOUTH URBAN', 'STRABANE WEST URBAN', 'EDYMORE')),  # 2544 pp. 135-137
    ('WATERSIDE', '1950-04-01', '1938-05-15', '1972'),  # 808 p. 474
    ('DUNCAIRN', '1958-04-01', '1958-04-01', '1972'),  # 1889 p. 244
    ('PORTSTEWART RURAL', '1969-04-02', '1962-04-01', '1972'), ('FALLS', '1969-04-02', '1962-04-01', '1972'), ("ST. ANNE'S", '1969-04-02', '1962-04-01', '1972'),  # 2166 p. 493; 2125 p. 97
]
# The names the approved maps have from the census tables; the other editions keep the name their neighbours have, but for
# Bangor's three wards, which stand only on editions beside the approved maps of 1950 and 1958 (the timeline would show a renaming).
AS_APPROVED = {'CASTLE (BANGOR)': 'BANGOR CASTLE', 'CLIFTON': 'BANGOR CLIFTON', 'DUFFERIN': 'BANGOR DUFFERIN', 'PORTSTEWART RURAL': 'PORTSTEWART', **{f'STRABANE {w} URBAN': f'STRABANE {w}' for w in ('EAST', 'NORTH', 'SOUTH', 'WEST')}}
EDITIONS = ['1924-04-01', '1937-04-01', '1938-04-01', '1938-05-15', '1938-05-23', '1939-04-01', '1939-05-23', '1945-04-01', '1946-04-01', '1946-06-11', '1947-04-01', '1947-10-02', '1948-04-01',
            '1949-04-01', '1949-05-30', '1949-07-01', '1949-07-07', '1954-08-01', '1955-04-01', '1956-04-01', '1957-04-01', '1962-01-01', '1962-04-01', '1963-09-13', '1964-04-01', '1964-06-02',
            '1965-04-01', '1966-07-04', '1967-04-01', '1968-04-01', '1969-04-01']


def approved(date: str, name: str):
    """The row of an approved map: of two divisions of one name, the added one, which comes last."""
    at = AS_APPROVED.get(name, name).replace("'", "''")
    return pyogrio.read_dataframe(ED / APPROVED[date], where=f"ED_NAME = '{at}'").iloc[-1]


def pieces(date: str) -> list[tuple[str, str]]:
    return [(name, source) for name, source, first, last in PIECES if first <= date <= last]


def label(name: str) -> str:
    return AS_APPROVED[name] if name in ('CASTLE (BANGOR)', 'CLIFTON', 'DUFFERIN') else name


def edited(date: str, drawn) -> tuple[dict, list]:
    columns = [c for c in drawn.columns if c != 'geometry']
    changed, added = {}, []
    for name, source in pieces(date):
        row = approved(source, name)
        if (drawn.ED_NAME.isin([name, label(name)]) & (drawn.CSO_ID == row.CSO_ID) & (drawn.COUNTY == row.COUNTY)).any():
            raise SystemExit(f'{date}: {name} is drawn already')
        added.append((row.geometry, {**{c: row[c] for c in columns}, 'ED_NAME': label(name), 'edition': drawn.edition[0]}))
        if name == 'BALLYKEEL':
            at, = drawn[(drawn.ED_NAME == 'BALLINRAN') & (drawn.COUNTY == 'DOWN')].index
            less = approved(source, 'BALLINRAN')
            changed[at] = (less.geometry, {'AREA_HA': less.AREA_HA, 'AREA_ACRES': less.AREA_ACRES})
    return changed, added


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--maps', type=Path, default=ROOT / 'data' / 'maps', help='the folder of the published map files')
    ap.add_argument('--only', nargs='*', default=EDITIONS, help='editions to write')
    args = ap.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    for date in args.only:
        src, out = args.maps / f'electoral-divisions/NI_DEDs_{date}_v2_partial.fgb', ED / f'NI_DEDs_{date}_v3_partial.fgb'
        before = pyogrio.read_dataframe(src)
        changed, added = edited(date, before)
        write(src, out, changed, added)
        verify(before, pyogrio.read_dataframe(out), changed, added)
        shutil.copyfile(out, CACHE / f'ded-{date}-2026-12-29.fgb')
        print(f'ded-{date}: {out.name}, {len(before)} rows and {len(added)} more')
        for i, (geom, _) in changed.items():
            print(f'  {i} {before.ED_NAME[i]}: {area(before.geometry[i]) / ACRE:,.1f} -> {area(geom) / ACRE:,.1f} acres')
        for n, ((geom, fields), (_, source)) in enumerate(zip(added, pieces(date), strict=True), len(before)):
            print(f"  {n} {fields['ED_NAME']}: {area(geom) / ACRE:,.1f} acres; {fields['AdministrativeArea']}; {fields['CED']}; from {source}", flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
