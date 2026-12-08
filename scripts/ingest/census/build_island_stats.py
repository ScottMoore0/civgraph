"""Census maps of the whole island, one legend across the border: Northern Ireland 2021 with the
Republic 2022, and 2011 with 2011.

  python -P scripts/ingest/census/build_island_stats.py --values tmp/island-values.json
      every map's figures, pooled by topic and size of area over both countries and both years
  node scripts/ingest/census/island-stats-breaks.mjs tmp/island-values.json
      one set of class limits a pool: island-stats-breaks.json
  python -P scripts/ingest/census/build_island_stats.py
      <out>/data/census/derived/island/*.csv            only figures the two streams' CSVs do not hold in one definition
      data/database/data-entries/island.json            one entry a map, each with two parts
      scripts/ingest/census/island-stats-report.json    joins, totals, and the joint CSO and NISRA tables they were checked against

The topics and their notes are in island-stats-topics.json. Both countries' figures are otherwise
read from the CSVs of build_ni_stats.py and build_roi_saps.py. A part has no value column of its own,
so a Northern Ireland figure that is defined or named differently is written again here, under the
Republic's column names:
- density in people per km2: the residents over NISRA's area (MS-A14), or NISRA's density by Small Area
- religion as a share of people who answered, because the Republic leaves "not stated" out
- homes owned include shared ownership, as in the joint table CPNI34 (the Republic has no such answer)
- White includes Irish Travellers; Roma and Arab are in neither White nor Asian, because the Republic's
  small-area table T2_2 counts both under "other" (the joint table CPNI14 puts Arab under Asian)

Sources: NISRA, Open Government Licence v3.0; CSO, CC BY 4.0 (files named in ni_stats_sources.py and
build_roi_saps.py). Joint tables CPNI*: CSO PxStat, CC BY 4.0. The joint report on 2011 is not used.
"""
import argparse
import hashlib
import itertools
import json
import sys
from pathlib import Path

import geopandas as gpd
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE))
import build_roi_saps as roi  # noqa: E402
from ni_stats_sources import commissioned, flexible_table, key_statistics, main_statistics  # noqa: E402

CSV_DIR = 'data/census/derived'
NI_YEAR = {'2022': 2021, '2011': 2011}
YEARS = ['2022', '2011']  # by the Republic's census
NI_MAPS = {'lgd': ('lgd-2012', 'LGDCode', 'GeographyCode', 'local-government/LGD_2012.fgb', 11),
           'dea': ('deas-2012', 'FinalR_DEA', 'Geography', 'local-government/DEAs_2012.fgb', 80),
           'dz': ('dz-2021', 'DZ2021_cd', 'GeographyCode', 'census-areas/DZ2021.fgb', 3780),
           'sa': ('sa-2011', 'SA2011', 'GeographyCode', 'census-areas/SA2011.fgb', 4537)}
ROI_FILES = {('2022', 'county'): ('ROI_Local_Authorities_2024.fgb', 31), ('2022', 'lea'): ('ROI_LEA_CSO_2022.fgb', 166),
             ('2022', 'sa'): ('ROI_Small_Areas_2022.fgb', 18919), ('2011', 'county'): ('ROI_Local_Authorities_2008.fgb', 34),
             ('2011', 'lea'): ('ROI_LEA_2008-lod1.fgb', 171), ('2011', 'sa'): ('ROI_Small_Areas_2011.fgb', 18488)}
# size of area: the Republic's areas; by year Northern Ireland's areas and the areaType
SIZES = {
    'county-lgd': ('county', {'2022': ('lgd', 'County or city and LGD'), '2011': ('lgd', 'County or city and LGD')}),
    'lea-dea': ('lea', {'2022': ('dea', 'LEA and DEA'), '2011': ('dea', 'LEA and DEA')}),
    'small-area': ('sa', {'2022': ('dz', 'Small Area and Data Zone'), '2011': ('sa', 'Small Area')}),
}
# Counted by NISRA inside the 2014 boundaries, so not estimates on the 2011 district and DEA maps.
EXACT_2011 = {'population', 'population-density', 'age-65-plus'}
ESTIMATE = 'NI figures are an estimate: NISRA fitted whole 2011 Small Areas to the 2014 boundaries.'
JOINT_SHARES = {  # topic: (joint table, its categories, what its total is called or None to add up the rest, "not stated")
    'born-outside-ireland-uk': ('CPNI17', ['Rest of Europe(1)', 'Asia (1) & Middle East (1)', 'Rest of the World (1)', 'Africa(1)'], None, None),
    'good-health': ('CPNI24', ['General health - Very good', 'General health - Good'], 'General health - All', 'Not stated'),
    'catholic': ('CPNI20', ['Roman Catholic'], None, 'Not stated'),
    'no-religion': ('CPNI20', ['No religion'], None, 'Not stated'),
    'home-owned': ('CPNI34', ['Owner occupied with loan or mortgage', 'Owner occupied without loan or mortgage'], 'All types of occupancy', 'Not stated'),
    'home-rented-social': ('CPNI34', ['Rented from a local authority', 'Rented from a voluntary body'], 'All types of occupancy', 'Not stated'),
    'home-rented-private': ('CPNI34', ['Rented from private landlord'], 'All types of occupancy', 'Not stated'),
    'white': ('CPNI14', ['White', 'Irish Traveller'], 'All ethnic or cultural backgrounds', 'Not stated'),
    'asian': ('CPNI14', ['Asian'], 'All ethnic or cultural backgrounds', 'Not stated'),
    'black': ('CPNI14', ['Black'], 'All ethnic or cultural backgrounds', 'Not stated'),
}


# ---------------------------------------------------------------- Northern Ireland, harmonised
def total(frame, endings):
    """The sum of the columns that end with each of `endings` (one column each)."""
    out = 0
    for ending in endings:
        found = [c for c in frame.columns[1:] if c.endswith(ending)]
        assert len(found) == 1, (ending, found)
        out = out + frame[found[0]]
    return out


def by_code(area, dataset, variable, groups):
    """A Census 2021 variable: (every answer together, {column: the codes it adds up})."""
    frame = flexible_table(dataset, variable, area)
    return frame.sum(axis=1), {column: frame[codes.split()].sum(axis=1) for column, codes in groups.items()}


def by_column(area, table, groups):
    """The same from a 2011 Key Statistics table."""
    frame = key_statistics(2011, table, area)
    return frame[frame.columns[1]], {column: total(frame, endings) for column, endings in groups.items()}


def northern_ireland(year, area):
    """{file: frame}: Northern Ireland's figures under the Republic's column names (see the top of this file)."""
    now = NI_YEAR[year] == 2021
    names = key_statistics(2011, 'ks101ni', 'sa')['Name'] if area == 'sa' else main_statistics('a01', area)['Name']
    assert len(names) == NI_MAPS[area][4]
    frames = {}

    def put(file, column, series, digits=None):
        if file not in frames:
            frames[file] = pd.DataFrame({'Geography': names, 'GeographyCode': names.index}, index=names.index)
        assert set(series.index) == set(names.index), (year, area, column)
        series = series.reindex(names.index)
        frames[file][column] = series.astype('Int64') if digits is None else series.astype(float).round(digits)

    def shares(file, base_column, found, not_stated=None):
        base, groups = found
        if not_stated:
            missing = groups.pop(not_stated)
            base = base - missing
            put(file, not_stated, missing)
        put(file, base_column, base)
        for column, count in groups.items():
            put(file, column, count)
            put(file, f'{column}_pct', 100 * count / base.where(base > 0), 2)

    if area == 'sa':
        put('people', 'PeoplePerSqKm', 100 * total(key_statistics(2011, 'qs102ni', 'sa'), ['per hectare)']), 1)
    else:
        a14 = main_statistics('a14', area)
        people = a14['All usual residents'] if now else commissioned(2011, 'people', area)['People']
        put('people', 'PeoplePerSqKm', 100 * people / a14['Area (hectares)'], 1)
    size = main_statistics('e02', area) if now else key_statistics(2011, 'ks403ni', area)
    put('people', 'PeoplePerHousehold', total(size, ['Average household size']), 2)
    shares('people', 'People', by_code(area, 'PEOPLE', 'AGE_BAND_5YR', {'Under15': '1 2 3'}) if now else by_column(
        area, 'ks102ni', {'Under15': ['Age 0-4 years', 'Age 5-7 years', 'Age 8-9 years', 'Age 10-14 years']}))
    shares('people', 'UsualResidents', by_code(area, 'PEOPLE', 'COB_BASIC', {'BornOutsideIrelandUK': '6 7 8 9 10 11 12'}) if now else by_column(
        area, 'ks204ni', {'BornOutsideIrelandUK': ['prior to 2004 expansion', 'Accession countries 2004 onwards', ': Other']}))

    shares('answers', 'ReligionAnswered', by_code(area, 'PEOPLE', 'RELIGION_BELONG_TO_DVO', {'ReligionNotStated': '8', 'Catholic': '1', 'NoReligion': '7'}) if now else by_column(
        area, 'ks211ni', {'ReligionNotStated': ['Religion not stated'], 'Catholic': [': Catholic'], 'NoReligion': [': No religion']}), 'ReligionNotStated')
    shares('answers', 'TenureAnswered', by_code(area, 'HOUSEHOLD', 'HH_TENURE_AGG7', {'Owned': '1 2', 'SocialRented': '3 4', 'PrivateRented': '5 6'}) if now else by_column(
        area, 'ks402ni', {'Owned': ['Owns outright', 'Owns with a mortgage or loan', 'Shared ownership'],
                          'SocialRented': ['Northern Ireland Housing Executive', 'Housing association or charitable trust'],
                          'PrivateRented': ['Private landlord or letting agency', 'Rented from: Other']}))
    shares('answers', 'EthnicityAnswered', by_code(area, 'PEOPLE', 'ETHNIC_GROUP_INTERMEDIATE', {'White': '1 2', 'Asian': '4 5 6 7 9', 'Black': '10 11'}) if now else by_column(
        area, 'ks201ni', {'White': [': White', ': Irish Traveller'],
                          'Asian': [': Chinese', ': Indian', ': Pakistani', ': Bangladeshi', ': Other Asian'],
                          'Black': [': Black Caribbean', ': Black African', ': Black other']}))
    return frames


def republic_white(data, year, area):
    """The Republic's whole White group (Irish, Irish Traveller, other White), which no CSV of the roi stream adds up."""
    frame = data[(year, area)]
    out = frame[[c for c in ('Name', 'ElectoralDivision') if c in frame]].copy()
    out.insert(0, 'Code', out.index.astype(str))
    out['White'] = frame[['T2_2WI', 'T2_2WIT', 'T2_2OW']].sum(axis=1)
    out['EthnicityAnswered'] = frame.T2_2T - frame.T2_2NS
    out['EthnicityNotStated'] = frame.T2_2NS
    out['White_pct'] = (100 * out.White / out.EthnicityAnswered.where(out.EthnicityAnswered > 0)).round(1)
    return out.sort_values('Code')


# ---------------------------------------------------------------- checks
def joint(inputs, code):
    """{(label, ...): figure} of a joint CSO and NISRA table."""
    cube = inputs.cube(code)
    labels = []
    for dim in cube['id']:
        cat = cube['dimension'][dim]['category']
        index = cat['index'] if isinstance(cat['index'], list) else sorted(cat['index'], key=cat['index'].get)
        labels.append([cat['label'][i].strip() for i in index])
    return dict(zip(itertools.product(*labels), cube['value']))


def joint_shares(inputs, wanted):
    """{topic: {table, ni, roi, island}}: the joint tables' percentages, of those who answered. Arab is
    taken out of their Asian group with the counts of MS-B01 and F5007."""
    out = {}
    for key, (code, parts, whole, missing) in JOINT_SHARES.items():
        if key not in wanted:
            continue
        cells = {}
        for labels, value in joint(inputs, code).items():
            if not labels[0].lower().startswith(('percentage', 'precentage')):
                place = next(x for x in labels if x in ('Ireland', 'Northern Ireland'))
                at = labels.index(place)
                cells.setdefault(place, {})[labels[at + 1]] = value
        counts = {}
        for place, row in cells.items():
            base = row[whole] if whole else sum(row.values())
            arab = 0
            if key == 'asian':
                arab = main_statistics('b01', 'ni')['Arab'].iloc[0] if place == 'Northern Ireland' else next(v for k, v in joint(inputs, 'F5007').items() if k[2:] == ('Arab', 'All citizenships'))
            counts[place] = (sum(row[p] for p in parts) - arab, base - (row[missing] if missing else 0))
        island = [sum(c[i] for c in counts.values()) for i in (0, 1)]
        out[key] = {'table': code, **{name: round(100 * n / d, 2) for name, (n, d) in (('ni', counts['Northern Ireland']), ('roi', counts['Ireland']), ('island', island))}}
    return out


def against_joint_tables(inputs, topics, tables):
    """County and district figures beside the joint tables, and the ages. For Northern Ireland CPNI02 and
    CPNI06 give the 2022 mid-year estimate, not the census, so only its areas can be compared."""
    by_key = {t['key']: t for t in topics}

    def mine(key):
        county, district = (tables.get(csv) for csv in part_csvs(by_key[key], '2022', 'county-lgd'))
        column = by_key[key]['value']
        return {f'{side} {roi.council_key(n)}': v for side, f, names in (('roi', county, county.Name), ('ni', district, district.Geography)) for n, v in zip(names, f[column])}

    ours_size, ours_density, people = mine('household-size'), mine('population-density'), mine('population')
    districts = {k[3:] for k in ours_size if k.startswith('ni ')}

    def theirs(code, statistic=None):
        rows = {roi.council_key(k[-1]): v for k, v in joint(inputs, code).items() if k[-1] not in ('Ireland', 'Northern Ireland') and (statistic is None or k[0] == statistic)}
        return {('ni ' if k in districts else 'roi ') + k: v for k, v in rows.items()}

    size, area = theirs('CPNI12'), theirs('CPNI06', 'Area (Sq. km)')
    assert set(size) == set(area) == set(ours_size) == set(ours_density)
    ages = joint(inputs, 'CPNI02')
    age = lambda bands: int(sum(v for k, v in ages.items() if k[0] == 'Population' and k[2] == 'Both sexes' and k[4] == 'Ireland' and k[3].split(' ')[0] in bands))  # noqa: E731
    return {
        'CPNI12 household size': {'areas': len(size), 'largestGap': round(max(abs(size[k] - ours_size[k]) for k in size), 3)},
        'CPNI06 area (people over our density)': {'areas': len(area), 'largestGapPercent': {
            side: round(max(100 * abs(people[k] / ours_density[k] / area[k] - 1) for k in area if k.startswith(side)), 2) for side in ('roi ', 'ni ')}},
        'CPNI02 Republic': {'aged0To14': age({'0', '5', '10'}), 'aged65AndOver': age({'65', '70', '75', '80', '85', '90'})},
    }


def map_codes(args, year, area, side):
    """The codes a boundary map carries, as text."""
    if side == 'ni':
        _, key, _, file, _ = NI_MAPS[area]
    else:
        key, file = roi.DRAWN[(year, area)][1], f'local-government/{ROI_FILES[(year, area)][0]}'
    path = Path(args.maps) / file
    path = path if path.exists() else Path(args.roi) / 'data/maps' / file
    return set(gpd.read_file(path, ignore_geometry=True)[key].astype(str))


# ---------------------------------------------------------------- the maps
class Tables:
    """The CSVs a part reads, each read once."""
    def __init__(self, args):
        self.roots, self.read = {'ni': args.ni, 'roi': args.roi, 'island': args.out}, {}

    def get(self, csv):
        if csv not in self.read:
            stream = 'island' if '/island/' in csv else 'roi' if '/roi/' in csv else 'ni'
            self.read[csv] = pd.read_csv(Path(self.roots[stream]) / csv, dtype={'Code': str, 'GeographyCode': str, 'Geography': str}, low_memory=False)
        return self.read[csv]


def part_csvs(topic, year, size):
    """(the Republic's CSV, Northern Ireland's CSV) of a map."""
    area, sides = SIZES[size]
    ni_area = sides[year][0]
    republic = f'{CSV_DIR}/island/roi-{year}-{area}-white.csv' if topic['roi'] == 'white' else f"{CSV_DIR}/roi/census-{year}-{area}-{topic['roi']}.csv"
    own = topic['ni'] in ('people', 'answers')
    north = f"{CSV_DIR}/island/ni-{NI_YEAR[year]}-{ni_area}-{topic['ni']}.csv" if own else f"{CSV_DIR}/ni-{NI_YEAR[year]}-{topic['ni']}-{ni_area}.csv"
    return republic, north


def note_of(topic, year, size, notes, missing):
    """The legend's note: both years and providers, the bases, then whether a figure is an estimate."""
    ni_year = NI_YEAR[year]
    out = [f'NISRA {ni_year}, CSO {year}.']
    for note in topic['notes']:
        text = note if isinstance(note, dict) else notes.get(note, note)
        out.append(text if isinstance(text, str) else text[year])
    if missing:
        out.append(missing)
    estimate = year == '2011' and size != 'small-area' and topic['key'] not in EXACT_2011
    return ' '.join([*out, *([ESTIMATE] if estimate else [])]), estimate


def entry_for(topic, year, size, csvs, limits, domain, note, estimate):
    area, sides = SIZES[size]
    ni_area, area_type = sides[year]
    ni_year, geography = NI_YEAR[year], roi.DRAWN[(year, area)][0]
    ni_map, ni_key, ni_column = NI_MAPS[ni_area][:3]
    when = {'year': 2011} if year == '2011' else {'period': '2021–2022'}
    words = area_type[0].lower() + area_type[1:] if size == 'county-lgd' else area_type
    slug = f"ireland-{year}-{topic['key']}-{size}"
    column = topic['value'].removesuffix('_pct')
    own = [topic.get('base'), topic.get('niBase'), column, topic['value']]
    out = {
        'id': slug, 'type': 'data-entry', 'name': f"{topic['label']} (Census {when.get('period', year)}, all Ireland, by {words})", 'slug': slug,
        'category': 'data-population', 'description': '', 'geography': geography,
        'csv': csvs[0], 'joinKey': roi.DRAWN[(year, area)][1], 'csvKeyColumn': 'Code',
        'parts': [{'geography': geography}, {'geography': ni_map, 'csv': csvs[1], 'joinKey': ni_key, 'csvKeyColumn': ni_column}],
        'valueColumn': topic['value'], 'areaNameColumn': 'Name', 'ramp': 'viridis', 'domain': domain, 'logarithmic': False, 'breaks': limits,
        'tableColumns': list(dict.fromkeys([*(['ElectoralDivision'] if size == 'small-area' else []), *(c for c in own if c)])),
        'keywords': ['census', *sorted({str(ni_year), year}), 'nisra', 'cso', 'ireland', 'all-island', topic['label'].lower(), area_type.lower()],
        'source': {'title': f"NISRA, Census {ni_year}, {topic['niTable'][year]} (Open Government Licence v3.0); CSO, Census {year}, Small Area Population Statistics, table {topic['roiTable']}",
                   'url': roi.URLS[year], 'licence': roi.CC_BY},
        'legendNote': note,
    }
    if topic.get('valueLabel'):
        out['valueLabel'] = topic['valueLabel']
    if topic.get('base'):
        out['denominator'] = {'column': topic['base'], 'label': topic['of']}
    out.update({'topic': topic['topic'], 'topicLabel': topic['label'], 'theme': topic['theme'], **when, 'areaType': area_type, 'jurisdiction': 'ireland',
                'provider': ['NISRA', 'CSO'], 'table': f"{topic['niTable'][year]}; {topic['roiTable']}", 'unit': topic['unit']})
    if estimate:
        out['estimate'] = True
    return out


def write_csvs(args, data, report):
    """The harmonised CSVs."""
    made = {}
    for year in YEARS:
        for area, sides in SIZES.values():
            for file, frame in northern_ireland(year, sides[year][0]).items():
                made[f'{CSV_DIR}/island/ni-{NI_YEAR[year]}-{sides[year][0]}-{file}.csv'] = frame
            made[f'{CSV_DIR}/island/roi-{year}-{area}-white.csv'] = republic_white(data, year, area)
    for csv, frame in made.items():
        path = Path(args.out) / csv
        path.parent.mkdir(parents=True, exist_ok=True)
        frame.to_csv(path, index=False, lineterminator='\n', encoding='utf-8')
        report['files'][csv] = {'rows': len(frame), 'bytes': path.stat().st_size, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}


def share_of(frame, topic):
    """(count, base) of a percentage, over every area."""
    base = topic['base'] if topic['base'] in frame else 'Population' if topic['key'] == 'age-65-plus' and 'ResidentsByAge' not in frame else topic.get('niBase', 'ResidentsByAge')
    return int(frame[topic['value'].removesuffix('_pct')].sum()), int(frame[base].sum())


def main():
    ap = argparse.ArgumentParser()
    roi.add_inputs(ap)
    ap.set_defaults(out='D:/civgraph-intake/wave50-2026-12-08/r2/w50-stats-island')
    ap.add_argument('--ni', default='D:/civgraph-intake/wave50-2026-12-08/r2/w50-stats-ni')
    ap.add_argument('--roi', default='D:/civgraph-intake/wave50-2026-12-08/r2/w50-stats-roi')
    ap.add_argument('--values', help='write the pooled figures here and stop')
    args = ap.parse_args()
    config = json.loads((HERE / 'island-stats-topics.json').read_text(encoding='utf-8'))
    topics, notes = config['topics'], config['notes']
    inputs = roi.Inputs(args)
    report = {'joins': {}, 'totals': {}, 'joint': {}, 'files': {}}
    write_csvs(args, roi.load(inputs, {}), report)
    tables = Tables(args)

    for year in YEARS:
        for area, sides in SIZES.values():
            ni_area = sides[year][0]
            for side, where, codes in (('roi', area, tables.get(f'{CSV_DIR}/roi/census-{year}-{area}-population.csv').Code),
                                       ('ni', ni_area, tables.get(f'{CSV_DIR}/ni-{NI_YEAR[year]}-population-{ni_area}.csv')[NI_MAPS[ni_area][2]])):
                drawn = map_codes(args, year, where, side)
                expected = NI_MAPS[where][4] if side == 'ni' else ROI_FILES[(year, where)][1]
                assert set(codes) == drawn and len(codes) == len(drawn) == expected, (year, side, where, len(codes), len(drawn), sorted(set(codes) ^ drawn)[:5])
                report['joins'][f'{NI_YEAR[year] if side == "ni" else year} {side} {where}'] = expected

    pools, spreads = {}, {}
    for topic, size in itertools.product(topics, SIZES):
        frames = [tables.get(csv) for year in YEARS for csv in part_csvs(topic, year, size)]
        values = pd.concat([pd.to_numeric(f[topic['value']]) for f in frames]).dropna()
        pools[f"{topic['key']}|{size}"] = {'unit': topic['unit'], 'values': [float(v) for v in values]}
        spreads[f"{topic['key']}|{size}"] = roi.spread(values.to_numpy())
    if args.values:
        Path(args.values).write_text(json.dumps(pools), encoding='utf-8')
        return
    limits = json.loads((HERE / 'island-stats-breaks.json').read_text(encoding='utf-8'))
    assert set(limits) == set(pools), set(limits) ^ set(pools)

    entries = []
    for year, size in itertools.product(YEARS, SIZES):
        for topic in topics:
            csvs = part_csvs(topic, year, size)
            republic, north = (tables.get(csv) for csv in csvs)
            missing = ''
            if topic['unit'] in ('count', 'percent'):
                both = [(int(f[topic['value']].sum()),) if topic['unit'] == 'count' else share_of(f, topic) for f in (north, republic)]
                both.append(tuple(sum(x) for x in zip(*both)))
                report['totals'].setdefault(topic['key'], {}).setdefault(year, {})[size] = {
                    name: [*c, *([round(100 * c[0] / c[1], 2)] if len(c) > 1 else [])] for name, c in zip(('ni', 'roi', 'island'), both)}
            if topic.get('missing'):
                # The State's and Northern Ireland's own shares, from the county tables, so that one topic has one note.
                county, district = (tables.get(csv) for csv in part_csvs(topic, year, 'county-lgd'))
                share = lambda f: f"{100 * f[topic['missing']].sum() / (f[topic['missing']].sum() + f[topic['base']].sum()):.1f}%" if topic['missing'] in f else None  # noqa: E731
                ni_share = share(district)
                missing = (f'Religion not stated, left out: {ni_share} in NI, {share(county)} in the Republic.' if ni_share
                           else f'No answer: {share(county)} in the Republic, left out; filled in by NISRA in NI.')
            note, estimate = note_of(topic, year, size, notes, missing)
            key = f"{topic['key']}|{size}"
            entries.append(entry_for(topic, year, size, csvs, limits[key], spreads[key], note, estimate))
    report['joint'] = joint_shares(inputs, {t['key'] for t in topics})
    report['againstJointTables'] = against_joint_tables(inputs, topics, tables)

    part = ROOT / 'data/database/data-entries/island.json'
    part.write_text('{"dataEntries":[\n' + ',\n'.join(json.dumps(e, ensure_ascii=False) for e in entries) + '\n]}\n', encoding='utf-8', newline='\n')
    (HERE / 'island-stats-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
    print(len(entries), 'entries,', len(report['files']), 'CSV files,', round(sum(f['bytes'] for f in report['files'].values()) / 1e6, 1), 'MB')


if __name__ == '__main__':
    main()
