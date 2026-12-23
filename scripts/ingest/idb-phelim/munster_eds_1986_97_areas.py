"""
The tile source of Phelim Birch's Munster electoral divisions 1986, 1994 and 1997
(eds-munster-1986, -1994, -1997): one row an area, from the download's pieces.

The download (EDs_Munster_pre_2019.fgb) has one row a piece: 1,200. The tiles drew one area for the
pieces of one English name in one county (1,179), which also joined three pairs of different
divisions that share an English name: Cullen in Cork (An Cuileann, Cuillinn), Clonea in Waterford
(Cluain Fhia, Cluain Aodha) and Bealanageary in Cork (Macroom, Dunmanway). The owner approved
separating them (23 Dec 2026, item 1d). Here an area is the pieces of one English name and one
county with one Irish name; a piece with no Irish name joins its namesake (Ballynakill and Kilbarry,
Waterford). That gives 1,182 areas.

Ids (civ_fid, the tiles' promoted id): every area keeps the id the tiles gave it, read from the
published archive (--ids, a CSV of civ_fid, ENGLISH, GAEILGE, CONTAE, COUNTY, PROVINCE), with its
names as they were; each divided pair keeps the old id for the division whose Irish name the old
area carried, and the other takes the next free id, in the order of the old ids. So every published
link to an area still finds it.

    python scripts/ingest/idb-phelim/munster_eds_1986_97_areas.py --download <EDs_Munster_pre_2019.fgb>
        --ids <ids.csv> --out <file.fgb> --layer <eds_munster_1986>

Refuses an existing --out. Prints the areas and the new ids.
"""
import argparse
import csv
import os
import sys

import geopandas as gpd
import pandas as pd
from shapely.validation import make_valid

FIELDS = ['ENGLISH', 'GAEILGE', 'CONTAE', 'COUNTY', 'PROVINCE']


def area_keys(pieces):
    """One key a piece: (ENGLISH, COUNTY, Irish name or None). The Irish name is in the key only
    where one English name in one county has two or more Irish names."""
    irish = {}
    for english, county, ga in zip(pieces.ENGLISH, pieces.COUNTY, pieces.GAEILGE):
        if isinstance(ga, str) and ga.strip():
            irish.setdefault((english, county), set()).add(ga)
    keys = []
    for english, county, ga in zip(pieces.ENGLISH, pieces.COUNTY, pieces.GAEILGE):
        split = len(irish.get((english, county), ())) > 1
        keys.append((english, county, ga if split else None))
    return keys


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--download', required=True)
    p.add_argument('--ids', required=True)
    p.add_argument('--out', required=True)
    p.add_argument('--layer', required=True)
    a = p.parse_args()
    if os.path.exists(a.out):
        sys.exit(f'{a.out} exists: a source file is not overwritten')

    pieces = gpd.read_file(a.download)
    pieces['key'] = area_keys(pieces)
    with open(a.ids, encoding='utf-8') as f:
        old = list(csv.DictReader(f))
    by_name = {(r['ENGLISH'], r['COUNTY']): r for r in old}
    if len(by_name) != len(old):
        sys.exit('the old ids repeat an English name in one county')

    rows = []
    split_off = []
    for key, group in pieces.groupby('key', sort=False):
        english, county, ga = key
        r = by_name.get((english, county))
        if r is None:
            sys.exit(f'no old id for {english}, {county}')
        geom = make_valid(group.geometry.union_all())
        if ga is None or ga == r['GAEILGE']:
            rows.append({'civ_fid': int(r['civ_fid']), **{k: r[k] for k in FIELDS}, 'geometry': geom})
        else:
            first = group.iloc[0]
            split_off.append({'old': int(r['civ_fid']), **{k: first[k] for k in FIELDS}, 'geometry': geom})
    used = {row['civ_fid'] for row in rows}
    if len(used) != len(old):
        sys.exit(f'{len(old) - len(used)} old ids found no area')
    next_id = max(used) + 1
    for row in sorted(split_off, key=lambda r: r['old']):
        old_id = row.pop('old')
        rows.append({'civ_fid': next_id, **row})
        print(f'new id {next_id}: {row["ENGLISH"]}, {row["COUNTY"]} ({row["GAEILGE"]}), divided from {old_id}')
        next_id += 1

    out = gpd.GeoDataFrame(pd.DataFrame(rows).sort_values('civ_fid'), geometry='geometry', crs=pieces.crs)
    out['civ_fid'] = out['civ_fid'].astype('int64')
    out.to_file(a.out, driver='FlatGeobuf', layer=a.layer, SPATIAL_INDEX='NO')
    print(f'{a.out}: {len(out)} areas from {len(pieces)} pieces')


if __name__ == '__main__':
    main()
