"""Averages the statistics maps did not have: the "Average" of the Show menu.

Published, as the census office printed them:
- Northern Ireland: average (mean) age 2001 and 2011 (KS02, KS102NI), cars and vans per household 2021
  (MS-E10), rooms per household 2001 (KS19).
- Republic of Ireland: average age by council 2011 and 2022 (CD213, FY051A).
Worked out here: the Republic's median age by area, which the CSO publishes for the State only. Its area
tables (T1_1) give ages to 19 by single year, then in bands of five: the age is taken to rise evenly
inside its band. An estimate, so it has a topic of its own beside the published figures. Each kind of
area has its own counts; medians are never averaged. The State's is held against CPNI03.

    python -P scripts/ingest/census/build_average_maps.py --pxstat FOLDER --loaded PICKLE

Writes data/census/derived/averages/, data/database/data-entries/averages.json and average-maps-checks.json.
"""
import argparse
import hashlib
import itertools
import json
from pathlib import Path

import numpy as np
import pandas as pd

import build_ni_stats as ni
import build_roi_saps as roi
from ni_stats_sources import key_statistics, main_statistics

ROOT = Path(__file__).resolve().parents[3]
CSV_DIR = 'data/census/derived/averages'
ESTIMATED = 'Estimate: worked out from the CSO’s counts by five-year age group.'
OPEN_BAND = 85
# topic: label, theme, unit, column, unit of the key, class limits by size of area
TOPICS = {
    'mean-age': ('Average age', 'age', 'years', 'MeanAge', {'large': [34, 36, 37, 38, 39, 40], 'middle': [32, 34, 36, 38, 40], 'small': [28, 32, 36, 40, 44]}),
    'median-age-estimate': ('Median age (estimate)', 'age', 'years', 'MedianAge', {'large': [34, 36, 38, 40], 'middle': [33, 35, 37, 39, 42], 'division': [34, 36, 38, 40, 42, 45], 'small': [30, 35, 40, 45, 50]}),
    'cars-per-household': ('Average cars and vans per household', 'travel', 'ratio', 'CarsPerHousehold', {'large': [1, 1.2, 1.4, 1.6], 'middle': [0.8, 1.1, 1.4, 1.6, 1.8], 'small': [0.8, 1.1, 1.4, 1.6, 1.8]}),
    'rooms-per-household': ('Average rooms per household', 'housing', 'ratio', 'RoomsPerHousehold', {'large': [5.4, 5.6, 5.8, 6], 'middle': [5, 5.4, 5.8, 6.2, 6.6], 'small': [4.6, 5.2, 5.8, 6.4, 7]}),
}
SIZE = {'lgd': 'large', 'dea': 'middle', 'lgd1993': 'large', 'county': 'large', 'lea': 'middle', 'ed': 'middle', 'ward': 'middle', 'ward1993': 'middle', 'settlement': 'middle', 'soa': 'middle', 'sa': 'small', 'oa': 'small'}
NI_FIGURES = [  # topic, year, table, the column's ending
    ('mean-age', 2011, 'ks102ni', 'Mean age'), ('mean-age', 2001, 'ks02', 'Mean age'),
    ('cars-per-household', 2021, 'e10', 'Average number of cars or vans available per household'), ('rooms-per-household', 2001, 'ks19', 'Average number of rooms per household'),
]
FY051A, CD213 = 'FY0/FY051A', 'CD2/CD213'


def estimated_median(counts):
    """The age, in completed years, by which half the people of each area are counted. `counts`: a column an age
    group in order, named by its first age; people are taken as evenly spread within a group. Blank for an area
    with a blank group, with nobody, or whose middle person is in the open group at the top."""
    starts = np.array([*counts.columns, np.nan], dtype=float)
    people = counts.to_numpy(float)
    half = people.sum(axis=1) / 2
    running = people.cumsum(axis=1)
    out = []
    for row, up_to, middle in zip(people, running, half):
        if not middle > 0:
            out.append(np.nan)
            continue
        at = int(np.argmax(up_to >= middle))
        width = starts[at + 1] - starts[at]
        out.append(np.floor(starts[at] + width * (middle - (up_to[at] - row[at])) / row[at] - 1e-9))
    return pd.Series(out, index=counts.index)


def ages_of(frame):
    """The columns of T1_1 as {first age: people}."""
    columns = {n: f'T1_1AGE{n}T' for n in range(20)} | {n: f'T1_1AGE{n}_{n + 4}T' for n in range(20, OPEN_BAND, 5)} | {OPEN_BAND: 'T1_1AGEGE_85T'}
    out = pd.DataFrame({age: frame[c] for age, c in columns.items()})
    assert (out.sum(axis=1) == frame['T1_1AGETT']).all()
    return out


def cube(folder, code):
    return json.loads((Path(folder) / f'{code}.json').read_text(encoding='utf-8'))


def cells(data):
    labels = []
    for dim in data['id']:
        cat = data['dimension'][dim]['category']
        index = cat['index'] if isinstance(cat['index'], list) else sorted(cat['index'], key=cat['index'].get)
        labels.append([cat.get('label', {}).get(i, i).strip() for i in index])
    return dict(zip(itertools.product(*labels), data['value']))


def council_ages(pxstat, year):
    """{council: average age} as the CSO printed it."""
    code = FY051A if year == 2022 else CD213
    out = {}
    for labels, value in cells(cube(pxstat, code)).items():
        if 'Both sexes' in labels and str(year) in labels and (year == 2022 or labels[2] == 'State'):
            out[roi.council_key(labels[3])] = value
    return out


class Out:
    def __init__(self):
        self.entries, self.checks = [], {}

    def add(self, topic, place, year, area, frame, where, source, table, notes, estimate):
        label, theme, unit, column, limits = TOPICS[topic]
        geography, area_type, words, join, key, parts, name_column = where
        slug = f'{place}-{year}-{topic}-{area}'
        csv = f'{CSV_DIR}/{slug}.csv'
        path = ROOT / csv
        path.parent.mkdir(parents=True, exist_ok=True)
        frame.to_csv(path, index=False, lineterminator='\n', encoding='utf-8')
        values = frame[column].dropna()
        entry = {'id': slug, 'type': 'data-entry', 'name': f'{label} (Census {year}, by {words})', 'slug': slug, 'category': 'data-population', 'description': '', 'geography': geography,
                 'csv': csv, **({'parts': parts} if parts else {}), 'joinKey': join, 'csvKeyColumn': key, 'valueColumn': column, **({'areaNameColumn': name_column} if name_column else {}),
                 'ramp': 'viridis', 'domain': ni.bounds(values), 'logarithmic': False, 'breaks': limits.get('division' if area == 'ed' else SIZE[area], limits[SIZE[area]]), 'tableColumns': [*([] if name_column else ['Geography']), column],
                 'keywords': ['census', str(year), 'nisra' if place == 'ni' else 'cso', 'average', label.lower(), words.lower()], 'source': source}
        if notes:
            entry['legendNote'] = ' '.join(notes)
        entry.update({'topic': topic, 'topicLabel': label, 'theme': theme, 'year': year, 'areaType': area_type, 'jurisdiction': place, 'provider': 'NISRA' if place == 'ni' else 'CSO', 'table': table, 'unit': unit})
        if estimate:
            entry['estimate'] = True
        self.entries.append(entry)
        self.checks[slug] = {'areas': len(frame), 'drawn': len(values), 'lowest': float(values.min()), 'highest': float(values.max()), 'quarters': [float(q) for q in values.quantile([.25, .5, .75])],
                             'bytes': path.stat().st_size, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}


def northern_ireland(out):
    for topic, year, table, ending in NI_FIGURES:
        for area in ni.YEAR_AREAS[year]:
            try:
                source = main_statistics(table, area) if year == 2021 else key_statistics(year, table, area)
            except KeyError:
                continue
            if source is None:
                continue
            column = [c for c in source.columns if ending.lower() in c.lower()]
            assert len(column) == 1, (table, area, column or list(source.columns))
            frame = ni.start(year, area)
            frame[TOPICS[topic][3]] = source[column[0]].reindex(frame.index)
            assert frame[TOPICS[topic][3]].notna().any()
            name = f'MS-{table.upper()}' if year == 2021 else table.upper()
            geography, area_type, words, join, key, _, _ = ni.AREAS[area]
            note = ni.ESTIMATES.get((year, area))
            out.add(topic, 'ni', year, area, frame, (geography, area_type, words, join, key, None, None),
                    ni.source_of(None, year, {'table': name, 'kind': 'ms' if year == 2021 else 'ks'}), name, [note] if note else [], bool(note))


def republic(out, pxstat, tables):
    for (year, area), frame in tables.items():
        if (year, area) not in roi.DRAWN:
            continue
        geography, key, area_type, words = roi.DRAWN[(year, area)]
        where = (geography, area_type, words, key, 'Code', roi.ED_PARTS if geography == 'eds-2022' else None, 'Name')
        named = pd.DataFrame({'Code': frame.index, 'Name': frame['Name'].to_numpy()}, index=frame.index)
        people = ages_of(frame)
        notes = [ESTIMATED, 'People present on census night.']
        if (year, area) == ('2016', 'sa'):
            notes.append('Drawn on the 2011 map. Areas the CSO joined after 2011 share one figure.')
        out.add('median-age-estimate', 'roi', int(year), area, named.assign(MedianAge=estimated_median(people).astype('Int64')), where,
                {'title': f'CSO, Census {year}, Small Area Population Statistics, table T1_1', 'url': roi.URLS[year], 'licence': roi.CC_BY}, 'T1_1', notes, True)
        if area == 'county':
            out.checks[f'State {year}'] = {'medianAgeEstimate': float(estimated_median(people.sum().to_frame().T).iloc[0]), 'CPNI03': next(
                v for k, v in cells(cube(pxstat, 'CPN/CPNI03')).items() if year in k and 'Both sexes' in k and 'Ireland' in k)}
        if area == 'county' and year in ('2011', '2022'):
            ages = council_ages(pxstat, int(year))
            code = (FY051A if year == '2022' else CD213).split('/')[1]
            out.add('mean-age', 'roi', int(year), area, named.assign(MeanAge=[ages[roi.council_key(n)] for n in named.Name]), where,
                    {'title': f'CSO, Census {year}, average age of the population, table {code}', 'url': f'https://data.cso.ie/table/{code}', 'licence': roi.CC_BY}, code, [], False)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pxstat', required=True, help='the CSO PxStat mirror')
    ap.add_argument('--loaded', required=True, help='the pickle of build_roi_saps.load() that build_category_maps.py writes')
    args = ap.parse_args()
    tables = pd.read_pickle(args.loaded)
    out = Out()
    northern_ireland(out)
    republic(out, args.pxstat, tables[0] if isinstance(tables, tuple) else tables)
    rank = list(TOPICS)
    out.entries.sort(key=lambda e: rank.index(e['topic']))
    (ROOT / 'data/database/data-entries/averages.json').write_text('{"dataEntries":[\n' + ',\n'.join(json.dumps(e, ensure_ascii=False) for e in out.entries) + '\n]}\n', encoding='utf-8', newline='\n')
    Path(__file__).with_name('average-maps-checks.json').write_text('{\n' + ',\n'.join(f'{json.dumps(k)}: {json.dumps(v)}' for k, v in out.checks.items()) + '\n}\n', encoding='utf-8', newline='\n')
    for k, v in out.checks.items():
        print(k, {a: b for a, b in v.items() if a not in ('bytes', 'sha256')})


if __name__ == '__main__':
    main()
