"""
The tile sources of the thirteen Republic council maps of 1930 to 1980 (local-authorities-1930 to
-1980), from Phelim Birch's files of 25 July 2026.

Those files are the maps' downloads, and were drawn on 3 August; on 23 August the maps were rebuilt
from working copies that still held his files of May, which undid his corrected Dublin shoreline
(reports of 24 and 26 Dec 2026). The owner approved redrawing them (26 Dec 2026). Every line here is his:
the script moves, joins and simplifies nothing.

The words are the ones the site showed before, not the July files': KEPT_WORDS holds each cell that
differs, and why. Phelim is to be asked about them. A July file that does not say what the table
expects stops the run, and so does a file that is not the one his delivery records
(data/intake/2026-07-26-phelim-delivery.json, SHA-256).

    python scripts/ingest/idb-phelim/council_maps_1930_80_sources.py --july <folder> --out-dir <folder>

--july holds 1930.fgb to 1980.fgb as he sent them. Refuses to write over a file.
"""
import argparse
import hashlib
import json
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
    # The July files also correct a stray bracket and a county's name, and fill in a blank. The owner had
    # not been told of these when he approved the lines.
    (1955, 1980, 'DUBLIN COUNTY COUNCIL', 'COUNTYNAME', 'Dublin County', 'Dublin County Council'),
    (1953, 1980, 'DUBLIN COUNTY COUNCIL', 'GAEILGE', 'Comhairle Contae Bhaile Átha Cliath', 'Comhairle Contae Bhaile Átha Cliath)'),
    (1953, 1966, 'LOUTH COUNTY COUNCIL', 'COUNTYNAME', 'Louth County', None),
)


def delivered_checksums():
    files = json.loads(DELIVERY.read_text(encoding='utf-8'))['files']
    return {f['name']: f['sha256'] for f in files if f['folder'] == 'Civgraph/Local Authorities'}


def keep_words(areas, year):
    """The July file's rows with the site's present words. Exits where a cell is not as KEPT_WORDS says."""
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
        areas = keep_words(pyogrio.read_dataframe(source), year)
        if len(areas) != COUNCILS or areas.ENGLISH.nunique() != COUNCILS:
            sys.exit(f'{year}: {len(areas)} areas, not {COUNCILS} of different names')
        pyogrio.write_dataframe(areas, out, driver='FlatGeobuf', layer=name)
        print(f'{out.name}: {len(areas)} areas')


if __name__ == '__main__':
    main()
