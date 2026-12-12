"""Statistics beyond the census: population estimates, births and deaths, benefits, house prices,
crime, health and schools, for Northern Ireland (beyond_ni.py) and the Republic (beyond_roi.py).

Reads only tables already held, joins every area to the boundary map's own key (area-keys.json) and writes
  data/census/derived/beyond-<jurisdiction>-<theme>-<area>-<when>.csv   (one CSV, several entries)
  data/database/data-entries/beyond.json                               (the part file)

Held inputs: the cleaned NISRA data portal tables (R2 data/nisra-portal/cleaned/<table>.csv.gz) and
the CSO PxStat cubes (R2 data/cso-pxstat/<first three letters>/<matrix>.json). Each entry names its table.
With --pxstat-update (the fetch of 9 Dec 2026), a cube held there is read from it: an entry drawn from the
9 Dec 2026 edition of a revised cube cites that edition and the April 2026 copy as the earlier one, and its
CSV takes a new name (R2 keys are never overwritten). With --revised, the portal tables listed in
beyond_ni.REVISED are read from their updated copies (R2 data/nisra-portal/revisions/<date>/<table>.csv) instead.

  python scripts/ingest/statistics/build_beyond.py --portal DIR --pxstat DIR [--pxstat-update DIR] [--revised DIR] [--copy DIR] [--checks FILE]
"""
import argparse
import json
from pathlib import Path

from beyond_build import Builder
from beyond_ni import northern_ireland
from beyond_roi import republic


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--portal', required=True, type=Path, help='folder of cleaned NISRA portal tables')
    parser.add_argument('--revised', type=Path, help='folder of updated portal tables as PxStat CSV (<table>.csv; beyond_ni.REVISED)')
    parser.add_argument('--pxstat', required=True, type=Path, help='folder of CSO PxStat cubes (the copy of 29 Apr 2026)')
    parser.add_argument('--pxstat-update', type=Path, help='the fetch of 9 Dec 2026 (new/ and revisions/): its cubes are used where held')
    parser.add_argument('--copy', type=Path, help='also copy the CSVs here (for the R2 upload)')
    parser.add_argument('--checks', type=Path, help='write each sum of areas beside the published total, as JSON')
    args = parser.parse_args()
    b = Builder()
    northern_ireland(b, args.portal, args.revised)
    republic(b, args.pxstat, args.pxstat_update)
    b.write(args.copy)
    if args.checks:
        args.checks.write_text(json.dumps(b.checks, indent=1) + '\n', encoding='utf8')
    print(f"{len(b.entries)} entries, {len({e['topic'] for e in b.entries})} topics, {len(b.tables)} CSVs")


if __name__ == '__main__':
    main()
