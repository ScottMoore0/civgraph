"""The "Most common" statistics maps of the whole island, and of the early censuses' religions.

The whole island: only sets whose answers the CSO and NISRA print alike in their joint tables (CPNI*,
CSO PxStat), or that both forms worded alike (cars). Each side is added up from its own map's CSV
(build_category_maps.py, run first) into the joint table's categories, ISLAND below, and its total
is held against the joint table's. Not made, because the two censuses' area tables do not match:
religion, birthplace (the Republic's put Northern Ireland inside the United Kingdom), ethnic group,
marital status, language, qualifications, industry, activity, care and home type.
The early censuses: the five religions of the DED and parish CSVs the religion maps already use.

    python -P scripts/ingest/census/build_island_category_maps.py --pxstat FOLDER --derived FOLDER

Writes data/census/derived/most-common/, {island,history}-most-common.json and category-maps-checks.json.
"""
import argparse
import itertools
import json
from pathlib import Path

import pandas as pd

import build_category_maps as maps
import build_ni_stats as ni
import build_roi_saps as roi
from build_island_stats import ESTIMATE, NI_MAPS, NI_YEAR, SIZES
from category_counts import Found

COUNTED = 'NI: usual residents. Republic: people present on census night.'
PERMANENT = 'Republic: permanent homes only.'
AGES = [f'Age{n}To{n + 4}' for n in range(0, 85, 5)]
# grouping: joint table and its categories for ours; ours from each side's columns; the notes
ISLAND = {
    'tenure': {'of': 'households', 'joint': 'CPNI34', 'notes': [PERMANENT, 'Includes shared ownership, an answer only on NI’s form.'], 'sizes': SIZES, 'years': ['2022', '2011'],
               'sets': {'OwnedOutright': 'Owner occupied without loan or mortgage', 'OwnedMortgageOrShared': 'Owner occupied with loan or mortgage', 'PublicLandlord': 'Rented from a local authority',
                        'VoluntaryBody': 'Rented from a voluntary body', 'PrivateLandlord': 'Rented from private landlord', 'RentFree': 'Occupied free of rent'},
               'ni': {'OwnedMortgageOrShared': 'OwnedMortgage SharedOwnership OwnedMortgageOrShared', 'PublicLandlord': 'HousingExecutive', 'VoluntaryBody': 'HousingAssociation',
                      'PrivateLandlord': 'PrivateLandlord PrivateLandlordOrAgency LettingAgency Employer RelativeOrFriend OtherPrivateRented OtherRented'},
               'roi': {'OwnedMortgageOrShared': 'OwnedMortgage', 'PublicLandlord': 'LocalAuthority'}},
    'general-health': {'of': 'people', 'joint': 'CPNI24', 'notes': ['Same question and five answers.', COUNTED], 'sizes': SIZES, 'years': ['2022', '2011'],
                       'sets': {'VeryGood': 'General health - Very good', 'Good': 'General health - Good', 'Fair': 'General health - Fair', 'Bad': 'General health - Bad', 'VeryBad': 'General health - Very Bad'}},
    'household-size': {'of': 'households', 'joint': 'CPNI11', 'notes': [], 'sizes': SIZES, 'years': ['2022', '2011'],
                       'sets': {**{f'People{n}': f'Households - {n} person household' for n in range(1, 5)}, 'People5Plus': 'Households - 5 or more person household'},
                       'both': {'People5Plus': 'People5 People6 People7 People8Plus People6Plus'}},
    'age-group': {'of': 'people', 'joint': None, 'notes': [COUNTED], 'sizes': SIZES, 'years': ['2022'], 'sets': dict.fromkeys([*AGES, 'Age85Plus']), 'ni': {'Age85Plus': 'Age85To89 Age90Plus'}},
    'cars': {'of': 'households', 'joint': None, 'notes': [PERMANENT], 'sizes': SIZES, 'years': ['2022'], 'sets': dict.fromkeys(['NoCar', 'OneCar', 'TwoCars', 'ThreeCars', 'FourCarsPlus']),
             'ni': {'FourCarsPlus': 'FourCars FiveCarsPlus'}},
    'heating': {'of': 'households', 'joint': 'CPNI33', 'notes': [PERMANENT], 'sizes': SIZES, 'years': ['2022'],
                'sets': {'Oil': 'Oil', 'NaturalGas': 'Natural Gas', 'Electricity': 'Electricity', 'SolidFuel': 'Selected solid fuels (coal/peat)', 'LiquidGas': 'Liquid Petroleum Gas (LPG)',
                         'WoodOrPellets': 'Wood (incl. wood pellets)', 'OtherHeating': 'Other fuels', 'TwoOrMoreTypes': 'More than one type of heating', 'NoCentralHeating': 'No central heating'},
                'ni': {'NaturalGas': 'MainsGas', 'Electricity': 'Electric', 'LiquidGas': 'BottledGas', 'WoodOrPellets': 'Wood', 'OtherHeating': 'Renewable OtherHeating'},
                'roi': {'SolidFuel': 'Coal Peat', 'TwoOrMoreTypes': ''}},
    'travel-to-work': {'of': 'people at work', 'joint': 'CPNI48', 'notes': [], 'sizes': {'county-lgd': SIZES['county-lgd']}, 'years': ['2022'],
                       'sets': {'Home': 'Work mainly at or from home', 'CarOrVan': 'Car or van', 'Bus': 'Bus, minibus or coach', 'TrainOrTram': 'Train, DART or LUAS', 'Motorcycle': 'Motorcycle or scooter',
                                'Bicycle': 'Bicycle', 'Walk': 'On foot', 'OtherTravel': 'Other, incl. lorry'},
                       'ni': {'CarOrVan': 'CarDriver CarPassenger CarPool Taxi', 'TrainOrTram': 'Train'}, 'roi': {'CarOrVan': 'CarDriver CarPassenger Van'}},
}
ROUNDING = 10  # NISRA changes small counts a little, table by table
# What the small area tables count that the joint table does not (or the other way about), the Republic, 2022
APART = {
    ('tenure', 'roi'): (-4424, 'caravans and mobile homes (T6_1_CM_H) are only in the joint table'),
    ('heating', 'roi'): (-4424, 'caravans and mobile homes (T6_1_CM_H) are only in the joint table'),
    ('general-health', 'roi'): (64260, 'everyone present on census night; the joint table has usual residents who were present'),
    ('travel-to-work', 'roi'): (1804, 'the joint table is headed usual residents aged 16 years and over'),
}
COMPOSITION = {'OnePersonAged66': 'One Person, aged 66 years or over', 'OnePersonOther': 'One Person, aged 65 years or under', 'CoupleNoChildren': 'Couple without children',
               'CoupleWithChildren': 'Couple with children', 'LoneParentFamily': 'One parent with children', 'OtherHousehold': 'Other household types'}
RELIGIONS = ['Catholic', 'ChurchOfIreland', 'Presbyterian', 'Methodist', 'OtherReligion']


class Joint:
    """The joint tables of the CSO and NISRA."""
    def __init__(self, folder):
        self.folder = Path(folder)

    def cells(self, code):
        """{(labels of the cell): count}, percentages left out."""
        cube = json.loads((self.folder / 'CPN' / f'{code}.json').read_text(encoding='utf-8'))
        labels = []
        for dim in cube['id']:
            cat = cube['dimension'][dim]['category']
            index = cat['index'] if isinstance(cat['index'], list) else sorted(cat['index'], key=cat['index'].get)
            labels.append([cat.get('label', {}).get(i, i).strip() for i in index])
        return {k: v for k, v in zip(itertools.product(*labels), cube['value']) if 'ercentage' not in k[0] and 'recentage' not in k[0]}

    def country(self, code, category, place):
        return next(int(v) for k, v in self.cells(code).items() if category in k and place in k and not {'2001/2002', '2011'} & set(k))


def side_csv(place, year, grouping, area):
    return maps.ROOT / maps.CSV_DIR / f"{place}-{NI_YEAR[year] if place == 'ni' else year}-most-common-{grouping}-{area}.csv"


def side_frame(place, year, grouping, area, plan):
    """One side's figures in the joint categories; an area its own map leaves out stays out."""
    frame = pd.read_csv(side_csv(place, year, grouping, area), dtype={'Code': str, 'GeographyCode': str, 'Geography': str})
    parts = {**plan.get('both', {}), **plan.get(place, {})}
    counts, used = pd.DataFrame(index=frame.index), set()
    for category in plan['sets']:
        columns = [c for c in parts.get(category, category).split() if c in frame]
        assert columns or parts.get(category) == '', (place, year, grouping, area, category)
        used |= set(columns)
        counts[category] = frame[columns].sum(axis=1, min_count=len(columns)) if columns else frame[maps.TOTAL].where(frame[maps.TOTAL].isna(), 0)
    known = {c['id'] for c in maps.GROUPINGS[grouping]['categories']}
    assert not (known & set(frame.columns)) - used, (place, year, grouping, area, (known & set(frame.columns)) - used)
    found = Found(plan['joint'] or '', 'island', plan['of'], counts, frame[maps.TOTAL], frame.get(maps.MISSING))
    whole = counts.notna().all(axis=1) & found.total.notna()
    found.unequal = list(frame.index[whole & (counts.sum(axis=1) != found.total)])
    found.blank = list(frame.index[~whole])
    assert not found.unequal, (place, year, grouping, area, found.unequal[:5])
    names = frame[[c for c in ('Geography', 'GeographyCode', 'Code', 'Name', 'ElectoralDivision') if c in frame]]
    return maps.figures(found, grouping, names), found


def island_note(plan, year, size, republic):
    missing = republic.missing
    left_out = [f'No answer: {100 * missing.sum() / (missing.sum() + republic.total.sum()):.1f}% in the Republic, left out; filled in by NISRA in NI.'] if missing is not None else []
    estimate = year == '2011' and size != 'small-area'
    return ' '.join([f'NISRA {NI_YEAR[year]}, CSO {year}.', *plan['notes'], *left_out, *([ESTIMATE] if estimate else [])]), estimate


def island_entry(grouping, year, size, columns, of, tables, note, estimate):
    area, sides = SIZES[size]
    ni_area, area_type = sides[year]
    geography, key = roi.DRAWN[(year, area)][:2]
    when = {'year': 2011} if year == '2011' else {'period': '2021–2022'}
    title = maps.GROUPINGS[grouping]['title']
    words = area_type[0].lower() + area_type[1:] if size == 'county-lgd' else area_type
    slug = f'ireland-{year}-most-common-{grouping}-{size}'
    out = {'id': slug, 'type': 'data-entry', 'name': f"{title} (Census {when.get('period', year)}, all Ireland, by {words})", 'slug': slug, 'category': 'data-population', 'description': '',
           'geography': geography, 'csv': f'{maps.CSV_DIR}/{slug}-roi.csv', 'joinKey': key, 'csvKeyColumn': 'Code',
           'parts': [{'geography': geography}, {'geography': NI_MAPS[ni_area][0], 'csv': f'{maps.CSV_DIR}/{slug}-ni.csv', 'joinKey': NI_MAPS[ni_area][1], 'csvKeyColumn': NI_MAPS[ni_area][2]}],
           'valueColumn': maps.SHARE, 'areaNameColumn': 'Name', 'ramp': 'viridis', 'domain': [0, 100], 'logarithmic': False, 'breaks': maps.REGISTRY['shades'],
           'tableColumns': [maps.LEADER, maps.SHARE, *columns, maps.TOTAL],
           'keywords': ['census', *sorted({str(NI_YEAR[year]), year}), 'nisra', 'cso', 'ireland', 'all-island', 'most common', maps.GROUPINGS[grouping]['name'].lower(), area_type.lower()],
           'source': {'title': tables[0], 'url': roi.URLS[year], 'licence': roi.CC_BY}, 'legendNote': note, 'denominator': {'column': maps.TOTAL, 'label': of},
           'mode': 'most-common', 'grouping': grouping, 'topic': f'most-common-{grouping}', 'topicLabel': title, 'theme': maps.SETS[grouping]['theme'], **when, 'areaType': area_type,
           'jurisdiction': 'ireland', 'provider': ['NISRA', 'CSO'], 'table': tables[1], 'unit': 'percent'}
    if estimate:
        out['estimate'] = True
    return out


def table_of(place, year, grouping, area):
    part = json.loads((maps.ROOT / maps.PARTS / f'{place}-most-common.json').read_text(encoding='utf-8'))['dataEntries']
    wanted = side_csv(place, year, grouping, area).stem
    return next(e['table'] for e in part if e['id'] == wanted)


def against_joint(joint, plan, grouping, made):
    """The county and district maps' sums beside the joint table's: the whole must differ by exactly the people or homes
    the joint table is known to count otherwise (APART), and every category's share must be the same to a tenth of a point."""
    gaps = {}
    for place, label in (('ni', 'Northern Ireland'), ('roi', 'Ireland')):
        frame, found = made[place]
        ours = {c: int(frame[c].sum()) for c in plan['sets']}
        theirs = {c: joint.country(plan['joint'], printed, label) for c, printed in plan['sets'].items()}
        unstated = 0 if found.missing is None else int(found.missing.sum()) - joint.country(plan['joint'], 'Not stated', label)
        whole = sum(ours.values()) - sum(theirs.values()) + unstated
        expected, why = APART.get((grouping, place), (0, 'the same count'))
        assert abs(whole - expected) <= (ROUNDING if place == 'ni' else 0), (grouping, place, whole, expected)
        for category in ours:
            apart = 100 * ours[category] / sum(ours.values()) - 100 * theirs[category] / sum(theirs.values())
            assert abs(apart) <= 0.1, (grouping, place, category, ours[category], theirs[category])
            gaps[f'{place} {category}'] = ours[category] - theirs[category]
        gaps[f'{place} in all'] = f'{whole}: {why}'
    return gaps


def island(joint, checks):
    entries, report = [], {}
    for grouping, plan in ISLAND.items():
        for year, size in itertools.product(plan['years'], plan['sizes']):
            area, sides = SIZES[size]
            made = {place: side_frame(place, year, grouping, where, plan) for place, where in (('ni', sides[year][0]), ('roi', area))}
            if plan['joint'] and year == '2022' and size == 'county-lgd':
                report[grouping] = {'table': plan['joint'], 'ours less theirs': against_joint(joint, plan, grouping, made)}
            note, estimate = island_note(plan, year, size, made['roi'][1])
            tables = [table_of('ni', year, grouping, sides[year][0]), table_of('roi', year, grouping, area)]
            source = f'NISRA, Census {NI_YEAR[year]}, {tables[0]} (Open Government Licence v3.0); CSO, Census {year}, Small Area Population Statistics, table {tables[1]}'
            entry = island_entry(grouping, year, size, list(plan['sets']), plan['of'], (source, '; '.join(tables)), note, estimate)
            for place, (frame, found) in made.items():
                result = maps.summary(frame, found, grouping)
                maps.coloured(grouping, result['leaders'])
                maps.write_map(entry, frame, result, checks, f"{maps.CSV_DIR}/{entry['id']}-{place}.csv")
            entries.append(entry)
    entries.append(composition(joint, checks))
    return entries, report


def composition(joint, checks):
    """Household composition by council, which the joint table CPNI10 prints for all 42 of them."""
    cells = joint.cells('CPNI10')
    councils = {}
    for labels, value in cells.items():
        councils.setdefault(roi.council_key(labels[2]), {})[labels[3]] = value
    entry = island_entry('household-composition', '2022', 'county-lgd', list(COMPOSITION), 'households', (
        'CSO and NISRA, joint census table CPNI10 (CSO PxStat)', 'CPNI10'), 'NISRA 2021, CSO 2022.', False)
    entry['source']['url'] = 'https://data.cso.ie/table/CPNI10'
    for place, area in (('ni', 'lgd'), ('roi', 'county')):
        frame = pd.read_csv(side_csv(place, '2022', 'household-size', area), dtype={'Code': str, 'GeographyCode': str})
        names = frame[[c for c in ('Geography', 'GeographyCode', 'Code', 'Name') if c in frame]]
        rows = [councils[roi.council_key(n)] for n in names['Name' if place == 'roi' else 'Geography']]
        counts = pd.DataFrame({k: [int(r[v]) for r in rows] for k, v in COMPOSITION.items()}, index=names.index)
        total = pd.Series([int(r['All household types']) for r in rows], index=names.index)
        assert (counts.sum(axis=1) == total).all() and len(names) == {'ni': 11, 'roi': 31}[place]
        found = Found('CPNI10', 'joint', 'households', counts, total)
        out = maps.figures(found, 'household-composition', names)
        result = maps.summary(out, found, 'household-composition')
        maps.coloured('household-composition', result['leaders'])
        maps.write_map(entry, out, result, checks, f"{maps.CSV_DIR}/{entry['id']}-{place}.csv")
    return entry


def history(derived, checks):
    """The early censuses' religions, on the maps and with the sources their religion maps have."""
    drawn = [e for part in ('history', 'history-townlands') for e in json.loads((maps.ROOT / maps.PARTS / f'{part}.json').read_text(encoding='utf-8'))['dataEntries']
             if e.get('topic') == 'roman-catholics-historic']
    entries = []
    title = maps.GROUPINGS['religion']['title']
    for shown in drawn:
        frame = pd.read_csv(Path(derived) / Path(shown['csv']).name, dtype=str, keep_default_na=False, encoding='utf-8-sig')
        if not set(RELIGIONS) <= set(frame.columns):
            continue  # 1901 by DED: three churches only
        base = shown['denominator']['column']
        counts = frame[RELIGIONS].apply(pd.to_numeric)
        found = Found(shown['table'], 'history', shown['denominator']['label'], counts, pd.to_numeric(frame[base]))
        found.unequal = list(frame.index[counts.sum(axis=1) != found.total])
        found.blank = [i for i in frame.index[frame.get('Unclear', pd.Series('', frame.index)) != ''] if i not in found.unequal]
        if 'Unclear' not in frame:
            assert not found.unequal, (shown['id'], found.unequal[:5])
        by = 'parish' if 'area_id' in frame else 'ded'
        out = maps.figures(found, 'religion', frame[[c for c in frame.columns if c in ('DED', 'area_id', 'Geography', 'District', 'Barony', 'County') or c.startswith('fid_')]])
        result = maps.summary(out, found, 'religion')
        maps.coloured('religion', result['leaders'])
        slug = f"{'roi' if shown['jurisdiction'] == 'roi' else 'ireland'}-{shown['year']}-most-common-religion-{by}"
        entry = {**shown, 'id': slug, 'slug': slug, 'name': f"{title} {shown['year']} (by {'civil parish' if by == 'parish' else 'District Electoral Division'})", 'csv': f'{maps.CSV_DIR}/{slug}.csv',
                 'valueColumn': maps.SHARE, 'domain': [0, 100], 'breaks': maps.REGISTRY['shades'], 'keywords': [k for k in shown['keywords'] if k != 'roman catholics'] + ['most common'],
                 'tableColumns': [*(c for c in ('District', 'Barony', 'County') if c in out), maps.LEADER, maps.SHARE, *RELIGIONS, maps.TOTAL],
                 'denominator': {'column': maps.TOTAL, 'label': shown['denominator']['label']}, 'mode': 'most-common', 'grouping': 'religion', 'topic': 'most-common-religion', 'topicLabel': title}
        for gone in ('valueLabel', 'numeratorColumn', 'columnLabels'):
            entry.pop(gone, None)
        maps.write_map(entry, out, result, checks)
        entries.append(entry)
    return entries


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pxstat', required=True, help='the CSO PxStat mirror')
    ap.add_argument('--derived', required=True, help='the folder the early censuses’ religion CSVs are in')
    args = ap.parse_args()
    checks = maps.read_checks()
    made, report = island(Joint(args.pxstat), checks)
    maps.write_part('island', made)
    maps.write_part('history', history(args.derived, checks))
    maps.save_checks(checks)
    for grouping, found in report.items():
        print(grouping, found)


if __name__ == '__main__':
    main()
