"""
The tile sources of the thirteen Republic council maps of 1930 to 1980 (local-authorities-1930 to
-1980), from Phelim Birch's files of 25 July 2026.

Those files are the maps' downloads, and were drawn on 3 August; on 23 August the maps were rebuilt
from working copies that still held his files of May, which undid his corrected Dublin shoreline
(reports of 24 and 26 Dec 2026). The owner approved redrawing them (26 Dec 2026). Every line here is his:
the script moves, joins and simplifies nothing.

The words are his too, but for the name of the Laois council up to 1957, which stays as the site has it
until he answers: KEPT_WORDS holds it, and why. So his three other corrections of names are taken
(1953 to 1980: County Dublin's Irish name and county name, Louth's county name). A July file that does
not say what the table expects stops the run, and so does a file that is not the one his delivery
records (data/intake/2026-07-26-phelim-delivery.json, SHA-256).

    python scripts/ingest/idb-phelim/council_maps_1930_80_sources.py --july <folder> --out-dir <folder>

From 1965 no word is kept, so the source is his file, byte for byte.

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
COUNCILS = 31
DELIVERY = Path(__file__).resolve().parents[3] / 'data/intake/2026-07-26-phelim-delivery.json'

# (first year, last year, council in the July file, column, the July file's word, the word kept)
KEPT_WORDS = (
    # The census of 1936 (p. 60) and of 1956 (p. 64) print Laoighis; the council's own name was Leix.
    (1930, 1957, 'LEIX COUNTY COUNCIL', 'COUNTYNAME', 'Leix County', 'Laoighis County'),
    (1930, 1957, 'LEIX COUNTY COUNCIL', 'ENGLISH', 'LEIX COUNTY COUNCIL', 'LAOIGHIS COUNTY COUNCIL'),
)


def delivered_checksums():
    files = json.loads(DELIVERY.read_text(encoding='utf-8'))['files']
    return {f['name']: f['sha256'] for f in files if f['folder'] == 'Civgraph/Local Authorities'}


def keep_words(areas, year):
    """The July file's rows with the words the site keeps. Exits where a cell is not as KEPT_WORDS says."""
    for first, last, council, column, july, kept in KEPT_WORDS:
        if not first <= year <= last:
            continue
        rows = areas.index[areas.ENGLISH == council]
        if len(rows) != 1 or areas.at[rows[0], column] != july:
            sys.exit(f'{year}: {column} of {council} is not {july!r} in this file')
        areas.at[rows[0], column] = kept
    return areas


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
        name = f'local-authorities-{year}-{VERSION}'
        out = a.out_dir / f'{name}.fgb'
        if out.exists():
            sys.exit(f'{out} exists: a source file is not overwritten')
        areas = pyogrio.read_dataframe(source)
        kept = any(first <= year <= last for first, last, *_ in KEPT_WORDS)
        if kept:
            areas = keep_words(areas, year)
        if len(areas) != COUNCILS or areas.ENGLISH.nunique() != COUNCILS:
            sys.exit(f'{year}: {len(areas)} areas, not {COUNCILS} of different names')
        if kept:
            pyogrio.write_dataframe(areas, out, driver='FlatGeobuf', layer=name)
        else:
            shutil.copyfile(source, out)
        print(f"{out.name}: {len(areas)} areas{'' if kept else ', his file as it is'}")


if __name__ == '__main__':
    main()
