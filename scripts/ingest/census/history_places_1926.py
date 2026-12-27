"""Census of Saorstát Éireann 1926: the number of people in each townland and street, counted from the returns.

A count and nothing else: no person, return, household or name. Reads the totals made privately from the National Archives'
returns (CIVGRAPH_CENSUS_1926_DIR: totals-1926-townland.csv, one row a place) and the printed populations in the table of
history_returns_1926.py, and writes
  data/census/derived/roi-1926-place-people-2026-12-26.csv   one row a place, under the division it was filed in

Every place is there, however few its people (the owner, 26 December 2026). A place has no figure only where its division's
count is more than 10% from print, since print gives no townlands to test it by. Names are the Archives', spaces apart.
"""
import csv
import os
from pathlib import Path

from history_lib import DERIVED, whole, write_csv
from history_returns_1926 import TABLE, TOGETHER, near

PLACES = 'roi-1926-place-people-2026-12-26.csv'


def places(folder):
    with open(DERIVED / TABLE, encoding='utf-8-sig') as f:
        printed = {r['DED']: r for r in csv.DictReader(f)}
    with open(folder / 'totals-1926-townland.csv', encoding='utf8') as f:
        rows = [(r['ded_code'], ' '.join(r['place'].split()), whole(r['people'])) for r in csv.DictReader(f)]
    counted = {}
    for code, _, people in rows:
        counted[code] = counted.get(code, 0) + people
    group = {code: pair for pair in TOGETHER for code in pair}
    pairs = {code: group.get(code, (code,)) for code in counted}
    sure = {code: near(sum(counted.get(c, 0) for c in pair), sum(whole(printed[c]['Population_1926']) for c in pair)) for code, pair in pairs.items()}
    return [{'DED': code, 'Place': place, 'Geography': printed[code]['Geography'], 'District': printed[code]['District'], 'County': printed[code]['County'],
             'People_counted_1926': people if sure[code] else None} for code, place, people in rows]


if __name__ == '__main__':
    made = places(Path(os.environ['CIVGRAPH_CENSUS_1926_DIR']))
    assert len({(r['DED'], r['Place']) for r in made}) == len(made) == 56886
    write_csv(PLACES, made)
    shown = [r['People_counted_1926'] for r in made if r['People_counted_1926'] is not None]
    print(f'  {len(shown)} places with a figure, {sum(shown)} people; {len(made) - len(shown)} without')
