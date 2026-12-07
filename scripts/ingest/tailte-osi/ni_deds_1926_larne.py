"""
Give the 1926 NI DED map (deds-ni-1926) the Larne harbour shoreline of the 1930 DED file.

NorthernIrelandDEDs1926.fgb drew Larne's Central and Curran DEDs out to the modern port, over the
mud that the OSNI six-inch County Antrim sheet 40 shows inside the harbour (Edition 3, revised
1902-03; Edition 4, revised 1921, partially revised 1930). NI_DEDs_1930.fgb is the same map row by
row (701 DEDs, 698 of them byte-identical shapes) except for three Antrim DEDs at that harbour:
Central (Larne), Curran and Kilwaughter. This takes those three shapes from it, unchanged, and draws
no line of its own.

Reads both files (--src-dir) and writes NorthernIrelandDEDs1926_v2.fgb beside the script's checkout
(data/maps/electoral-divisions/) and the tile pipeline's source copy. Every row keeps its place (the
tiles number features by row: civ_fid) and its fields; verify() refuses any other difference.
"""
from __future__ import annotations

import argparse
import shutil
import sys
import tempfile
from pathlib import Path

import pyogrio

from ni_deds_newcastle_merge import CACHE, ED, ogr

SRC, DONOR, OUT = 'NorthernIrelandDEDs1926.fgb', 'NI_DEDs_1930.fgb', 'NorthernIrelandDEDs1926_v2.fgb'
DEDS = ('CENTRAL', 'CURRAN', 'KILWAUGHTER')
# The county's serials tell Larne's Central from any other.
CSO_IDS = ('35009', '35010', '35122')


def changed_rows(a, b) -> list[int]:
    return [i for i, (x, y) in enumerate(zip(a.geometry, b.geometry)) if x.wkb != y.wkb]


def verify(before, donor, after) -> None:
    fields = [c for c in before.columns if c != 'geometry']
    if list(after.columns) != list(before.columns) or not after[fields].equals(before[fields]):
        raise SystemExit('a field changed')
    rows = changed_rows(before, after)
    if [before.CSO_ID[i] for i in rows] != list(CSO_IDS):
        raise SystemExit(f'rows changed: {rows}')
    if any(after.geometry[i].wkb != donor.geometry[i].wkb for i in rows):
        raise SystemExit('a replaced shape is not the 1930 file\'s')


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--src-dir', type=Path, default=ED, help='folder holding the two published files')
    src, donor = (ap.parse_args().src_dir / name for name in (SRC, DONOR))
    before, other = pyogrio.read_dataframe(src), pyogrio.read_dataframe(donor)
    rows = changed_rows(before, other)
    if len(before) != len(other) or [(before.ED_NAME[i], before.CSO_ID[i]) for i in rows] != list(zip(DEDS, CSO_IDS)):
        raise SystemExit(f'the two files differ elsewhere than at Larne harbour: rows {rows}')
    where = f"CSO_ID IN ({', '.join(repr(i) for i in CSO_IDS)})"
    ED.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        gpkg = str(Path(tmp) / 'work.gpkg')
        ogr('-f', 'GPKG', gpkg, str(src), '-nln', 'work', '-preserve_fid', '-where', f'NOT ({where})')
        # The 1930 file's one extra field (AdministrativeArea) has no column to go to, and is left out.
        ogr('-append', '-update', '-preserve_fid', gpkg, str(donor), '-nln', 'work', '-where', where)
        (ED / OUT).unlink(missing_ok=True)
        # No spatial index: it would re-sort the rows.
        ogr('-f', 'FlatGeobuf', str(ED / OUT), gpkg, '-sql', 'SELECT * FROM work ORDER BY fid',
            '-nln', Path(OUT).stem, '-lco', 'SPATIAL_INDEX=NO')
    verify(before, other, pyogrio.read_dataframe(ED / OUT))
    shutil.copyfile(ED / OUT, CACHE / 'deds-ni-1926.fgb')
    print(f'{OUT}: {len(before)} features, 3 shapes from {DONOR}: {", ".join(DEDS)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
