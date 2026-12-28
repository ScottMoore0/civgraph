"""
The tile sources of the thirteen Republic council maps of 1930 to 1980 (local-authorities-1930 to
-1980), from Phelim Birch's files of 25 July 2026.

Those files are the maps' downloads, and were drawn on 3 August; on 23 August the maps were rebuilt
from working copies that still held his files of May, which undid his corrected Dublin shoreline
(reports of 24 and 26 Dec 2026). The owner approved redrawing them (26 Dec 2026). Every line here is his:
the script moves, joins and simplifies nothing.

The words are his too, so each source is his file, byte for byte. To 1957 the Laois council is Leix (owner,
26 Dec 2026, on Phelim's answer: "Leix up to 1957 (the use is based on what spelling is used for Dáil
constituencies, Laoighis was first used in 1959)"); the site had kept Laoighis on those nine maps until he
answered, so they are written under a second name (LEIX_VERSION), and the four from 1965 keep theirs. A file
that is not the one his delivery records (data/intake/2026-07-26-phelim-delivery.json, SHA-256) stops the
run, and so does one that spells the council the other way.

    python scripts/ingest/idb-phelim/council_maps_1930_80_sources.py --july <folder> --out-dir <folder>

--july holds 1930.fgb to 1980.fgb as he sent them. Refuses to write over a file.
"""
import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path

import pyogrio

YEARS = (1930, 1931, 1941, 1942, 1944, 1950, 1953, 1955, 1957, 1965, 1966, 1977, 1980)
VERSION = '2026-12-26'
LEIX_TO = 1957                 # the last map that spells the council Leix
LEIX_VERSION = '2026-12-26b'   # those maps, first drawn on the same day with Laoighis
COUNCILS = 31
DELIVERY = Path(__file__).resolve().parents[3] / 'data/intake/2026-07-26-phelim-delivery.json'


def delivered_checksums():
    files = json.loads(DELIVERY.read_text(encoding='utf-8'))['files']
    return {f['name']: f['sha256'] for f in files if f['folder'] == 'Civgraph/Local Authorities'}


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--july', type=Path, required=True)
    p.add_argument('--out-dir', type=Path, required=True)
    a = p.parse_args()
    checksums = delivered_checksums()
    a.out_dir.mkdir(parents=True, exist_ok=True)
    for year in YEARS:
        source = a.july / f'{year}.fgb'
        if hashlib.sha256(source.read_bytes()).hexdigest() != checksums[source.name]:
            sys.exit(f'{source} is not the file Phelim sent on 26 July 2026')
        out = a.out_dir / f'local-authorities-{year}-{LEIX_VERSION if year <= LEIX_TO else VERSION}.fgb'
        if out.exists():
            sys.exit(f'{out} exists: a source file is not overwritten')
        councils = set(pyogrio.read_dataframe(source, columns=['ENGLISH'], read_geometry=False).ENGLISH)
        spelling, other = ('LEIX', 'LAOIGHIS') if year <= LEIX_TO else ('LAOIGHIS', 'LEIX')
        if len(councils) != COUNCILS or f'{spelling} COUNTY COUNCIL' not in councils or f'{other} COUNTY COUNCIL' in councils:
            sys.exit(f'{year}: not {COUNCILS} councils of different names with {spelling} COUNTY COUNCIL')
        shutil.copyfile(source, out)
        print(f'{out.name}: {len(councils)} councils, his file as it is')


if __name__ == '__main__':
    main()
