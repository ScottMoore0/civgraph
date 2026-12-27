"""The "Most common" statistics maps: the category most people (or homes) of an area are in.

One map for each set of categories (category_sets.py), census and area type the census offices
publish the whole set for: its CSV holds the count of every category, the share of the largest and
which one it is; data/registries/statistic-groupings.json names the categories and gives their hues.
Tests: the unit test category-maps.test.mjs reads the CSVs back; verify_category_maps.py compares them
with the census files.

    python -P scripts/ingest/census/build_category_maps.py --reports ... --pxstat ... --boundaries ... [--only religion,...]

The Republic's inputs are build_roi_saps.py's and Northern Ireland's build_ni_stats.py's (its
NI_STATS_* folders). Writes data/census/derived/most-common/ (R2, not committed), the part files
{ni,roi}-most-common.json and category-maps-checks.json; build_island_category_maps.py then makes the
whole island's and the early censuses' from these CSVs. --survey FILE writes what is held instead.
"""
import argparse
import csv as csvfile
import hashlib
import json
from collections import Counter
from pathlib import Path

import pandas as pd

import build_ni_stats as ni
import build_roi_saps as roi
from category_counts import counts
from category_sets import SETS

ROOT = Path(__file__).resolve().parents[3]
CSV_DIR = 'data/census/derived/most-common'
PARTS = 'data/database/data-entries'
CHECKS = Path(__file__).with_name('category-maps-checks.json')
REGISTRY = json.loads((ROOT / 'data/registries/statistic-groupings.json').read_text(encoding='utf-8'))
GROUPINGS = {g['id']: g for g in REGISTRY['groupings']}
AREAS = {'ni': ni.YEAR_AREAS, 'roi': dict.fromkeys((2022, 2016, 2011), ['county', 'lea', 'ed', 'sa'])}
SHARE, LEADER, TOTAL, MISSING = 'MostCommon_pct', 'MostCommon', 'Total', 'NotStated'


def ordered(grouping):
    return GROUPINGS[grouping].get('ordered', False)


def standing(grouping):
    """The categories that can lead: "not stated" is an answer nobody gave."""
    return [c['id'] for c in GROUPINGS[grouping]['categories'] if not c.get('aside')]


def figures(found, grouping, areas):
    """The table of a map: the areas' names, the leader, its share, then every category's count."""
    out = areas.copy()
    counted = found.counts.reindex(out.index)
    usable = pd.Series(found.usable, index=found.counts.index).reindex(out.index, fill_value=False)
    total = found.total.reindex(out.index)
    can_lead = [c for c in found.counts if c in set(standing(grouping))]
    most = counted[can_lead].max(axis=1)
    out[LEADER] = ['|'.join(c for c in can_lead if row[c] == top) if ok and top > 0 else ''
                   for (_, row), top, ok in zip(counted.iterrows(), most, usable)]
    share = (100 * most.astype(float) / total.astype(float).where(total.astype(float) > 0)).round(2)
    out[SHARE] = share.where(usable & (most > 0))
    for category in counted:
        out[category] = counted[category].astype('Int64')
    if found.missing is not None:
        out[MISSING] = found.missing.reindex(out.index).astype('Int64')
    out[TOTAL] = total.astype('Int64')
    # An area left out shows nothing: a part of its answers would pass for all of them.
    out.loc[~usable & (total.fillna(1) != 0), [*counted, TOTAL]] = pd.NA
    return out


def close(row, near):
    """'tie', 'near' or '' for the counts of an area."""
    most = sorted((float(v) for v in row.dropna()), reverse=True)
    if len(most) < 2 or not most[0]:
        return ''
    return 'tie' if most[0] == most[1] else 'near' if near(most[0], most[1]) else ''


def summary(frame, found, grouping):
    drawn = frame[frame[SHARE].notna()]
    can_lead = [c for c in found.counts if c in set(standing(grouping))]
    limit = REGISTRY['nearTie']
    marks = Counter(close(row[can_lead], lambda a, b, t=row[TOTAL]: 100 * (a - b) / t < limit) for _, row in drawn.iterrows())
    leaders = Counter(c for value in drawn[LEADER] for c in value.split('|'))
    return {'areas': len(frame), 'drawn': len(drawn), 'ties': marks['tie'], 'nearTies': marks['near'], 'unequal': len(found.unequal),
            'blank': len(found.blank), 'provenNought': len(found.proven), 'nobody': int((found.total == 0).sum()), 'leaders': dict(leaders.most_common())}


def ni_entry(grouping, year, area, found):
    geography, area_type, words, join, key, _, _ = ni.AREAS[area]
    fitted = found.kind not in ni.EXACT_KINDS and (year, area) in ni.ESTIMATES
    notes = [ni.ESTIMATES[(year, area)]] if fitted else [ni.LATER_NOTES[area]] if year == 2011 and area in ni.LATER_AREAS else []
    out = {'geography': geography, 'joinKey': join, 'csvKeyColumn': key,
           'source': ni.source_of(None, year, {'table': found.table, 'kind': found.kind})}
    if area == 'settlement':
        out['noFigureNote'] = f'Settlements with no figure in the {year} tables are outlined, not shaded.'
    return out, area_type, words, notes, fitted


def roi_entry(grouping, year, area, found):
    geography, key, area_type, words = roi.DRAWN[(str(year), area)]
    notes = ['Of those who answered: “not stated” is left out.'] if found.missing is not None else []
    if (year, grouping) == (2011, 'cars'):
        notes.append('“No car” includes those who did not answer.')
    if (year, area) == (2016, 'sa'):
        notes.append('Drawn on the 2011 map. Areas the CSO joined after 2011 share one figure.')
    if (year, area) == (2022, 'lea'):
        notes.append('The CSO’s areas for 2022, made of whole Electoral Divisions: 27 differ from the legal ones.')
    out = {'geography': geography, **({'parts': roi.ED_PARTS} if geography == 'eds-2022' else {}), 'joinKey': key, 'csvKeyColumn': 'Code', 'areaNameColumn': 'Name',
           'source': {'title': f'CSO, Census {year}, Small Area Population Statistics, table {found.table}', 'url': roi.URLS[str(year)], 'licence': roi.CC_BY}}
    if (year, area) == (2016, 'sa'):
        out['noFigureNote'] = 'One area was divided between its neighbours before 2016.'
    return out, area_type, words, notes, False


def entry(grouping, place, year, area, found, frame):
    where, area_type, words, notes, estimate = ni_entry(grouping, year, area, found) if place == 'ni' else roi_entry(grouping, year, area, found)
    title = GROUPINGS[grouping]['title']
    slug = f'{place}-{year}-most-common-{grouping}-{area}'
    source = where.pop('source')
    before = [c for c in ('ElectoralDivision', 'Areas2016') if c in frame]
    out = {'id': slug, 'type': 'data-entry', 'name': f'{title} (Census {year}, by {words})', 'slug': slug, 'category': 'data-population', 'description': '',
           'geography': where.pop('geography'), 'csv': f'{CSV_DIR}/{slug}.csv', **where, 'valueColumn': SHARE, 'ramp': 'viridis', 'domain': ni.bounds(frame[SHARE]),
           'logarithmic': False, 'breaks': REGISTRY['shades'], 'tableColumns': [*before, LEADER, SHARE, *found.counts, *([MISSING] if MISSING in frame else []), TOTAL],
           'keywords': ['census', str(year), 'nisra' if place == 'ni' else 'cso', 'most common', GROUPINGS[grouping]['name'].lower(), words.lower()], 'source': source,
           'denominator': {'column': TOTAL, 'label': found.of}}
    if notes:
        out['legendNote'] = ' '.join(notes)
    out.update({'mode': 'most-common', 'grouping': grouping, 'topic': f'most-common-{grouping}', 'topicLabel': title, 'theme': SETS[grouping]['theme'], 'year': year,
                'areaType': area_type, 'jurisdiction': place, 'provider': 'NISRA' if place == 'ni' else 'CSO', 'table': found.table, 'unit': 'percent'})
    if estimate:
        out['estimate'] = True
    return out


def area_names(place, year, area, republic):
    if place == 'ni':
        return ni.start(year, area)
    source = republic[(str(year), area)]
    names = source[[c for c in ('Name', 'ElectoralDivision', 'Areas2016') if c in source]].copy()
    names.insert(0, 'Code', names.index)
    return names


def held(groupings, republic):
    """(grouping, place, year, area, Found or None) of every set a census was asked for."""
    for grouping in groupings:
        for place, years in AREAS.items():
            for year in sorted(SETS[grouping].get(place, {}), reverse=True):
                for area in years[year]:
                    yield grouping, place, year, area, counts(grouping, place, year, area, republic)


def coloured(grouping, leaders):
    """Every category that leads somewhere has a hue of its own on the map."""
    if ordered(grouping):
        return
    hues = {c['id']: c.get('colour') for c in GROUPINGS[grouping]['categories']}
    bare = [c for c in leaders if not hues[c]]
    assert not bare, f'{grouping}: {bare} lead somewhere and have no colour in statistic-groupings.json'


def write_part(place, entries):
    path = ROOT / PARTS / f'{place}-most-common.json'
    old = json.loads(path.read_text(encoding='utf-8'))['dataEntries'] if path.exists() else []
    made = {e['id'] for e in entries}
    done = {e['grouping'] for e in entries}
    rank = {g: i for i, g in enumerate(GROUPINGS)}
    entries = sorted([*entries, *(e for e in old if e['id'] not in made and e['grouping'] not in done)], key=lambda e: rank[e['grouping']])
    path.write_text('{"dataEntries":[\n' + ',\n'.join(json.dumps(e, ensure_ascii=False) for e in entries) + '\n]}\n', encoding='utf-8', newline='\n')
    return entries


def write_map(made, frame, report, checks, csv=None):
    """The CSV of a map, and what is known of it: `report`, its size and its sum."""
    path = ROOT / (csv or made['csv'])
    path.parent.mkdir(parents=True, exist_ok=True)
    frame.to_csv(path, index=False, lineterminator='\n', encoding='utf-8')
    content = path.read_bytes()
    checks[path.stem] = {**report, 'bytes': len(content), 'sha256': hashlib.sha256(content).hexdigest()}


def read_checks():
    return json.loads(CHECKS.read_text(encoding='utf-8')) if CHECKS.exists() else {}


def save_checks(checks):
    """The checks of every CSV the part files name, in their order."""
    listed = []
    for part in sorted((ROOT / PARTS).glob('*-most-common.json')):
        for e in json.loads(part.read_text(encoding='utf-8'))['dataEntries']:
            listed += dict.fromkeys(Path(c).stem for c in [e['csv'], *(p['csv'] for p in e.get('parts', []) if 'csv' in p)])
    CHECKS.write_text('{\n' + ',\n'.join(f'{json.dumps(k)}: {json.dumps(checks[k])}' for k in listed) + '\n}\n', encoding='utf-8', newline='\n')
    print(len(listed), 'CSVs,', round(sum(checks[k]['bytes'] for k in listed) / 1e6, 1), 'MB')


def build(groupings, republic):
    checks = read_checks()
    for grouping in groupings:
        entries = {'ni': [], 'roi': []}
        for _, place, year, area, found in held([grouping], republic):
            if found is None:
                continue
            frame = figures(found, grouping, area_names(place, year, area, republic))
            report = summary(frame, found, grouping)
            coloured(grouping, report['leaders'])
            made = entry(grouping, place, year, area, found, frame)
            write_map(made, frame, report, checks)
            entries[place].append(made)
            print(made['id'], {k: v for k, v in report.items() if k != 'leaders' and v}, flush=True)
        # Written a set at a time: a build that was stopped goes on with --only.
        for place, made in entries.items():
            if made:
                write_part(place, made)
        save_checks(checks)


def survey(path, groupings, republic):
    with open(path, 'w', encoding='utf-8-sig', newline='') as stream:
        out = csvfile.writer(stream)
        out.writerow(['subject', 'place', 'census', 'area_type', 'held', 'table', 'of', 'categories', 'areas', 'areas_drawn', 'areas_left_out', 'ties', 'near_ties', 'most_common_somewhere'])
        for grouping, place, year, area, found in held(groupings, republic):
            words = ni.AREAS[area][1] if place == 'ni' else roi.DRAWN[(str(year), area)][2]
            row = [GROUPINGS[grouping]['name'], {'ni': 'Northern Ireland', 'roi': 'Republic of Ireland'}[place], year, words]
            if found is None:
                out.writerow([*row, 'no'])
                continue
            r = summary(figures(found, grouping, area_names(place, year, area, republic)), found, grouping)
            labels = {c['id']: c.get('short', c['label']) for c in GROUPINGS[grouping]['categories']}
            out.writerow([*row, 'complete', found.table, found.of, len(found.counts.columns), r['areas'], r['drawn'], r['unequal'] + r['blank'], r['ties'], r['nearTies'],
                          '; '.join(f'{labels[c]} {n}' for c, n in r['leaders'].items())])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--reports', required=True, help='the CSO SAPS files')
    ap.add_argument('--pxstat', required=True, help='the CSO PxStat mirror')
    ap.add_argument('--maps', default=str(roi.MAPS))
    ap.add_argument('--boundaries', required=True, help='map files that are only on R2')
    ap.add_argument('--loaded', help='a pickle of build_roi_saps.load(), read if it exists, else written')
    ap.add_argument('--only', help='these sets, by comma')
    ap.add_argument('--survey', help='write what is held to this CSV, and stop')
    args = ap.parse_args()
    if args.loaded and Path(args.loaded).exists():
        republic = pd.read_pickle(args.loaded)
    else:
        republic = roi.load(roi.Inputs(args), {})
        if args.loaded:
            pd.to_pickle(republic, args.loaded)
    republic = republic[0] if isinstance(republic, tuple) else republic
    groupings = args.only.split(',') if args.only else list(SETS)
    if args.survey:
        survey(args.survey, groupings, republic)
    else:
        build(groupings, republic)


if __name__ == '__main__':
    main()
