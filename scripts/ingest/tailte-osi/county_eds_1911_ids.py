"""
Give every county electoral division of 1911 an id.

OBJECTID is the id the map selects, labels and links a division by. In County_Electoral_Divisions_1911_v2.fgb
it is empty on 122 of the 678 divisions (the six Northern Ireland counties and one in Galway), so the map
took them for one feature. The other 556 keep their number, as published links use it; the 122 get
10001 to 10122 in row order, clear of the Republic's numbers (4 to 3441). Nothing else changes.
"""
from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

import pyogrio

from ni_deds_newcastle_merge import CACHE, ED
from ni_larne_harbour import rewrite, verify

FIRST = 10001


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--src-dir', type=Path, default=ED, help='folder holding County_Electoral_Divisions_1911_v2.fgb')
    src = ap.parse_args().src_dir / 'County_Electoral_Divisions_1911_v2.fgb'
    out = ED / 'County_Electoral_Divisions_1911_v3.fgb'
    before = pyogrio.read_dataframe(src)
    empty = before.index[before.OBJECTID.isna()]
    if len(before) != 678 or len(empty) != 122 or before.OBJECTID.max() >= FIRST:
        raise SystemExit(f'{src.name}: {len(before)} rows, {len(empty)} without an id, highest {before.OBJECTID.max()}')
    changes = {i: (before.geometry[i], {'OBJECTID': FIRST + n}) for n, i in enumerate(empty)}
    rewrite(src, out, changes)
    # Pandas reads a whole-number column as float while it has gaps.
    after = pyogrio.read_dataframe(out).astype({'OBJECTID': float})
    verify(before, after, changes)
    if after.OBJECTID.nunique() != len(after):
        raise SystemExit('two divisions share an id')
    CACHE.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(out, CACHE / 'county-ed-1911.fgb')
    print(f'{out.name}: {len(empty)} divisions numbered {FIRST} to {FIRST + len(empty) - 1}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
