"""Census of Ireland 1901 and 1911, counted from the returns by place: totals only, never a person, a return or a name.

Reads the totals made privately from the National Archives' census returns (CIVGRAPH_CENSUS_RETURNS_DIR: one CSV a year
by division and one by townland or street) and writes
  data/census/derived/ireland-1901-1911-returns-ded.csv   the divisions, one row a feature of eds-1911
  data/census/derived/townlands/returns-<date>/<county>-returns-<year>.csv, returns-index.json (--townlands)   every townland,
                                                           street and division: a new folder each time, as R2 files are never overwritten
  data/database/data-entries/history-returns.json          the statistics

A division whose count is more than 10% from its printed population has no figures. Some divisions the archive files
together: each of them carries the figure for all, and Shown_with names them. Religion, and reading and writing, of 1911
are the printed figures (CSO HCA09) for divisions. LEFT_OUT names the subjects with copying faults in the returns, which
their townlands go without. Marriage of 1901 is left out: it is up to 5 points from print. The infirmity column is never
read.
"""
import argparse
import csv
import gzip
import io
import json
import os
import re
from collections import defaultdict
from pathlib import Path

from history_entries import CC_BY, DED_1911, entry
from history_lib import REPO, share, whole
from returns_townlands import join, town_key

OUT_CSV = REPO / 'data/census/derived/ireland-1901-1911-returns-ded.csv'
OUT_ENTRIES = REPO / 'data/database/data-entries/history-returns.json'
YEARS = (1901, 1911)
PROVINCES = ('connacht', 'leinster', 'munster', 'ulster')
NORTH = ('antrim', 'armagh', 'down', 'fermanagh', 'londonderry', 'tyrone')
SOURCE = {'title': 'The National Archives, Ireland, 1901 and 1911 censuses. Totals calculated by Civgraph', 'url': 'https://nationalarchives.ie/collections/search-the-census/', 'licence': CC_BY}
# The townland map of a county, where its name is not the county's.
MAP_COUNTY = {"King's Co.": 'offaly', "Queen's Co.": 'laois', "King's County": 'offaly', "Queen's County": 'laois', 'Belfast': 'antrim'}

# The figures of a place, in the order the tables give them: (key, the columns of the totals added together).
FIELDS = [
    ('people', ['persons']), ('males', ['males']), ('females', ['females']), ('homes', ['homes']), ('people_in_homes', ['in_homes']),
    *((f'age_{a}', [f'age_{a}']) for a in ('0_4', '5_8', '9_14', '15_24', '25_44', '45_64')), ('age_65', ['age_65_up']),
    ('roman_catholic', ['rel_rc']), ('church_of_ireland', ['rel_ci']), ('presbyterian', ['rel_pr']), ('methodist', ['rel_me']), ('other_religion', ['rel_ot']), ('religion_not_given', ['rel_not_given', 'rel_unclassed']),
    ('read_and_write', ['r9_rw']), ('read_only', ['r9_ro']), ('cannot_read', ['r9_no']),
    ('irish_and_english', ['ir_both']), ('irish_only', ['ir_only']),
    ('born_in_county', ['b_county']), ('born_elsewhere_in_ireland', ['b_ireland']), ('born_in_england_or_wales', ['b_eng_wales']), ('born_in_scotland', ['b_scotland']), ('born_abroad', ['b_abroad']), ('birthplace_not_given', ['b_not_given', 'b_ireland_unplaced']),
    ('farming', ['occ_agricultural']), ('industry', ['occ_industrial']), ('commerce', ['occ_commercial']), ('domestic', ['occ_domestic']), ('professional', ['occ_professional']), ('no_occupation', ['occ_none', 'occ_unclassed']),
    ('single_15', ['m15_single']), ('married_15', ['m15_married']), ('widowed_15', ['m15_widowed']),
    ('married_women', ['c_wives']), ('children_born', ['c_born_sum']), ('children_living', ['c_living_sum']),
]
KEYS = [key for key, _ in FIELDS]
READING = ('read_and_write', 'read_only', 'cannot_read')
RELIGION = ('roman_catholic', 'church_of_ireland', 'presbyterian', 'methodist', 'other_religion', 'religion_not_given')
MARRIAGE = ('single_15', 'married_15', 'widowed_15')
CHILDREN = ('married_women', 'children_born', 'children_living')
AGES = tuple(k for k in KEYS if k.startswith('age_'))
WORK = ('farming', 'industry', 'commerce', 'domestic', 'professional')
LEFT_OUT = {('Leitrim', 1911): READING, ('Waterford', 1911): READING, ('Donegal', 1911): RELIGION}


def rows(path):
    raw = path.read_bytes()
    text = (gzip.decompress(raw) if path.suffix == '.gz' else raw).decode('utf8')
    return csv.DictReader(io.StringIO(text))


def county_file(county):
    """The county as the townland keys name it (tl-<county>-<id>)."""
    return MAP_COUNTY.get(county, county.lower())


def figures(row, county, year):
    """The figures of one row, None where a subject is left out or absent."""
    skip = {*LEFT_OUT.get((county, year), ()), *((*MARRIAGE, *CHILDREN) if year == 1901 else ())}
    out = {}
    for key, columns in FIELDS:
        parts = [row.get(column) for column in columns]
        out[key] = None if key in skip or all(p in (None, '') for p in parts) else sum(whole(p) or 0 for p in parts)
    return out


def add(a, b):
    return b if a is None else {k: None if a[k] is None and b[k] is None else (a[k] or 0) + (b[k] or 0) for k in KEYS}


def place_name(name):
    """The archive's name of a place without its filing notes: "Loughans (file 1)" is Loughans."""
    notes = r"\s*\(?\b(in )?\d* ?files?\b ?\d*\)?\.?|~file \d+|\(?\bcontd?\b\.?\)?|\bcontinued\b|^Form [A-Z]\.\s*|\s*(Part of )?Form N\b.*|\bNote enclosed\b.*|\bThe form following\b.*"
    name = re.sub(r'\s+', ' ', re.sub(notes, ' ', name or '', flags=re.I)).strip(' .,;-~')
    return name if len(name) <= 90 else name[:87].rsplit(' ', 1)[0] + ' …'


def in_words(name):
    """A map's name in capitals as a reader writes it: DRUMNAMOE (DETACHED PORTION) is Drumnamoe (Detached Portion)."""
    name = re.sub(r"[^\W\d_]{2,}", lambda m: m[0].capitalize() if m[0].isupper() else m[0], name)
    name = re.sub(r"(?<=[A-Za-z]['’])S\b", 's', name)
    return re.sub(r'(?<=\S )(Of|Or|And|The|In|On|By|With)(?= )', lambda m: m[0].lower(), name)


def letters(name):
    return re.sub(r'[^a-z0-9]', '', name.lower())


def read_places(folder):
    """{county: {'t': {townland id: place}, 's': {(division, letters of the name): place}}}. A townland the archive files in parts is
    added up. Which townland a place is: returns_townlands.py, from the townland map (map-townlands.csv: the divisions each
    townland lies in) and the printed people (townland-print.csv, town-print.csv)."""
    out = defaultdict(lambda: {'t': {}, 's': {}})
    townlands, printed, towns = defaultdict(dict), defaultdict(dict), defaultdict(lambda: defaultdict(int))
    for r in rows(folder / 'map-townlands.csv'):
        townlands[r['county']][r['id']] = (r['name'], r['divisions'].split(), r['next_to'].split())
    for r in rows(folder / 'townland-print.csv'):
        printed[r['county'], int(r['year'])][r['id']] = whole(r['people'])
    for r in rows(folder / 'town-print.csv'):
        for code in {r['code'], ''}:
            towns[r['county'], int(r['year'])][code, town_key(r['name'])] += whole(r['people'])
    # The archive's names that need a hand: a 0 it has for "nil" (Mun0ly is Munnilly), a filing note, a house number.
    right = {r['archive_name']: r['name'] for r in rows(folder / 'place-name-fixes.csv')}
    for year in YEARS:
        filed = defaultdict(dict)
        for at, r in enumerate(rows(folder / f'ireland-{year}-returns-townland.csv.gz')):
            filed[county_file(r['county'])][at] = r
        for county, lines in filed.items():
            joined = join({at: (r['townland'], r['unit'].split('+') if r['unit'] else [], whole(r['persons'])) for at, r in lines.items()}, townlands[county], printed[county, year], towns[county, year])
            for at, r in lines.items():
                name, tid = place_name(r['townland']), joined.get(at)
                unit, name = r['unit'], right.get(name, name)
                group, new = out[county], {'name': in_words(townlands[county][tid][0]) if tid else name, 'divisions': set()}
                # Without a settled division, the archive's own name for it keeps two Main Streets apart.
                place = group['t'].setdefault(tid, new) if tid else group['s'].setdefault((unit or r['ded'], letters(name)), new)
                place['divisions'].add(unit)
                place[year] = add(place.get(year), figures(r, r['county'], year))
    return out


def write_counties(folder, divisions, target):
    """Two CSVs a county, one a census: its townlands (Id: their key without "tl-<county>-"), its streets and villages, and its
    divisions; and returns-index.json: the county of a feature of the countrywide townland maps and of the division maps."""
    target.mkdir(parents=True, exist_ok=True)
    places, where, made = read_places(folder), {'ni': {}, 'roi': {}}, {}
    counties = sorted(places)
    # The counties with a division's places: Belfast's are in Antrim's file and Down's.
    files = {code: {county_file(d['County'])} for code, d in divisions.items()}
    for i, county in enumerate(counties):
        group = places[county]
        for tid in group['t']:
            where['ni' if county in NORTH else 'roi'].setdefault(tid, []).append(i)
        lines = [(tid, 'townland', p['name'], ' '.join(sorted(filter(None, p['divisions']))), p) for tid, p in sorted(group['t'].items(), key=lambda x: int(x[0]))]
        lines += [('', 'place', p['name'], ''.join(p['divisions']), p) for _, p in sorted(group['s'].items(), key=lambda x: x[0])]
        for line in lines:
            for code in re.split(r'[ +]', line[3]):
                if code:
                    files[code].add(county)
        lines += [('', 'division', d['Geography'], code, d) for code, d in sorted(divisions.items()) if county_file(d['County']) == county]
        for year in YEARS:
            skip = (*MARRIAGE, *CHILDREN) if year == 1901 else ()
            keys = [k for k in KEYS if k not in skip]
            with open(target / f'{county}-returns-{year}.csv', 'w', encoding='utf8', newline='') as f:
                w = csv.writer(f, lineterminator='\n')
                w.writerow(['Id', 'Kind', 'Name', 'Divisions', 'Shown_with', *keys])
                w.writerows([*line[:4], line[4].get(f'with_{year}') or '', *('' if line[4][year][k] is None else line[4][year][k] for k in keys)] for line in lines if line[4].get(year))
        made[county] = tuple(sum(line[1] == kind for line in lines) for kind in ('townland', 'place', 'division'))
    # A division's row in its province's map file: its code and its counties.
    rows_of = {p: sorted((int(d[f'fid_{p}']), f"{code}:{','.join(str(i) for i, c in enumerate(counties) if c in files[code])}") for code, d in divisions.items() if d[f'fid_{p}'] != '') for p in PROVINCES}
    assert all([row for row, _ in r] == list(range(len(r))) for r in rows_of.values())
    index = {'counties': counties, 'divisions': {p: [name for _, name in r] for p, r in rows_of.items()}, **{side: {tid: at[0] if len(at) == 1 else at for tid, at in ids.items()} for side, ids in where.items()}}
    (target / 'returns-index.json').write_text(json.dumps(index, separators=(',', ':')), encoding='utf8', newline='\n')
    return made


def read_divisions(folder):
    """{DED: its names, its map feature, and the figures of each year}, 1911's religion and reading from print."""
    with open(REPO / DED_1911['csv'], encoding='utf8') as f:
        printed = {r['DED']: r for r in csv.DictReader(f)}
    out = {}
    for year in YEARS:
        for r in rows(folder / f'ireland-{year}-returns-ded.csv'):
            p = printed[r['DED']]
            d = out.setdefault(r['DED'], {'DED': r['DED'], **{f'fid_{x}': p[f'fid_{x}'] for x in PROVINCES}, 'Geography': p['Geography'], 'District': p['District'], 'County': p['County'], 'Printed': {}})
            d['Printed'][year] = whole(r['printed_population'])
            if r['status'] not in ('population agrees', 'near'):
                continue
            d[year], d[f'with_{year}'] = figures(r, r['county'], year), r['shared_with']
            if year == 1911:
                # A joined figure is of several divisions, and print of one: those go without.
                alone = not r['shared_with']
                faith = [whole(p[c]) if alone else None for c in ('Catholic', 'ChurchOfIreland', 'Presbyterian', 'Methodist', 'OtherReligion')]
                d[year].update(zip(RELIGION, [*faith, 0 if alone else None]))
                # Print gives those who could not read or write, not who could only read.
                d[year].update(read_and_write=None, read_only=None, cannot_read=whole(p['Cannot_read_or_write']) if alone else None)
    return out


def shares(v):
    """The columns a map shows, from one division's figures."""
    total = lambda keys: sum(v[k] or 0 for k in keys)
    born = total(k for k in KEYS if k.startswith('born_'))
    away, ages, worked = born - (v['born_in_county'] or 0), total(AGES), total(WORK)
    outside = away - (v['born_elsewhere_in_ireland'] or 0)
    faith, reads, irish = total(RELIGION[:-1]), total(READING), total(('irish_and_english', 'irish_only'))
    # A share needs nearly everyone's answer: birthplace is blank for whole streets of some divisions.
    if born < .85 * v['people']:
        born = away = outside = None
    wives = v['married_women'] if (v['married_women'] or 0) >= 5 else None
    return {
        'People': v['people'], 'Irish_speakers': irish, 'Irish_speakers_pct': share(irish, v['people']),
        'Aged_9_and_over': reads or None, 'Cannot_read': v['cannot_read'], 'Cannot_read_pct': share(v['cannot_read'], reads),
        'Religion_answered': faith or None, **{n: v[k] for n, k in FAITHS}, **{f'{n}_pct': share(v[k], faith) for n, k in FAITHS},
        'Birthplace_answered': born, 'Born_outside_county': away, 'Born_outside_county_pct': share(away, born), 'Born_outside_Ireland': outside, 'Born_outside_Ireland_pct': share(outside, born),
        'With_occupation': worked, 'Farming': v['farming'], 'Farming_pct': share(v['farming'], worked),
        'Homes': v['homes'], 'People_per_home': round(v['people_in_homes'] / v['homes'], 2) if v['homes'] else None,
        'Age_answered': ages, 'Under_15': total(AGES[:3]), 'Under_15_pct': share(total(AGES[:3]), ages), 'Aged_65_and_over': v['age_65'], 'Aged_65_and_over_pct': share(v['age_65'], ages),
        'Married_women': wives, 'Children_born': v['children_born'], 'Children_living': v['children_living'],
        'Children_per_married_woman': round(v['children_born'] / wives, 2) if wives else None, 'Children_living_pct': share(v['children_living'], v['children_born']) if wives else None}


FAITHS = (('Catholic', 'roman_catholic'), ('ChurchOfIreland', 'church_of_ireland'), ('Presbyterian', 'presbyterian'))
OF_1911 = ('Married_women', 'Children_born', 'Children_living', 'Children_per_married_woman', 'Children_living_pct')
# 1911: ireland-1911-ded.csv has these from print.
PRINTED_1911 = ('Aged_9_and_over', 'Cannot_read', 'Cannot_read_pct', 'Religion_answered', *(n for n, _ in FAITHS), *(f'{n}_pct' for n, _ in FAITHS))


def write_divisions(divisions):
    names = list(shares({k: 1 for k in KEYS}))
    columns = [(n, y) for y in YEARS for n in names if not (n in OF_1911 and y == 1901) and not (n in PRINTED_1911 and y == 1911)]
    head = ['DED', *(f'fid_{p}' for p in PROVINCES), 'Geography', 'District', 'County']
    with open(OUT_CSV, 'w', encoding='utf8', newline='') as f:
        w = csv.writer(f, lineterminator='\n')
        w.writerow([*head, *(f'Population_{y}' for y in YEARS), *(f'Shown_with_{y}' for y in YEARS), *(f'{n}_{y}' for n, y in columns), 'Irish_speakers_change_points'])
        for code in sorted(divisions):
            d = divisions[code]
            of = {y: shares(d[y]) if d.get(y) else {} for y in YEARS}
            before, after = (of[y].get('Irish_speakers_pct') for y in YEARS)
            line = [d[h] for h in head] + [d['Printed'].get(y) for y in YEARS] + [d.get(f'with_{y}') for y in YEARS] + [of[y].get(n) for n, y in columns] + [None if before is None or after is None else round(after - before, 1)]
            w.writerow(['' if x is None else x for x in line])
    return len(divisions)


# ---- The statistics -------------------------------------------------------------------------------------------

WHERE = {**{k: v for k, v in DED_1911.items() if k not in ('csv', 'provider')}, 'csv': 'data/census/derived/ireland-1901-1911-returns-ded.csv', 'provider': 'The National Archives, Ireland'}
# Draft wording: data/owner-wording.json.
COUNTED = 'Counted from the census returns. A division is blank where its returns do not match its printed population. Some divisions share one figure.'
ON_1911 = 'On the boundaries of 1911.'


def statistic(slug, name, value, label, year, columns, words, topic, theme, unit, domain, breaks, note='', of=None, **rest):
    """One statistic. topic is (id, label); of is (count column, total column, what the total counts); year is a census, or None for the change between the two."""
    when, tag = ({'year': year}, str(year)) if year else ({'period': '1901–1911'}, '1901-1911')
    note = ' '.join(x for x in (note, COUNTED, '' if year == 1911 else ON_1911) if x)
    shown = [f'Shown_with_{y}' for y in YEARS if year in (None, y)]
    return entry(
        f'ireland-{tag}-{slug}-returns-ded', f'{name} (by District Electoral Division)', value=value, label=label, columns=['District', 'County', *columns, *shown, value],
        keywords=[*words, 'ded', 'all-island', 'national archives', *([str(year)] if year else map(str, YEARS))], source=SOURCE, **WHERE, **when, topic=topic[0], topicLabel=topic[1], theme=theme, unit=unit,
        ramp='change' if unit == 'change' else 'viridis', domain=domain, breaks=breaks, legendNote=note,
        **({'numeratorColumn': of[0], 'denominator': {'column': of[1], 'label': of[2]}} if of else {}), **rest)


def percent(slug, name, column, total, label, year, words, topic, theme, breaks, counted, note=''):
    """A share of people: its count, total and percentage columns follow from the count's name."""
    count, whole_ = f'{column}_{year}', f'{total}_{year}'
    return statistic(slug, f'{name} {year}', f'{column}_pct_{year}', label, year, [count, whole_], words, topic, theme, 'percent', [0, 100], breaks, note, (count, whole_, counted))


def statistics():
    irish = ['irish language', 'gaeltacht']
    # Topics of their own where the printed censuses' rows already hold the topic: the batch sign-off of 8 Dec 2026
    # covers those topics' maps by their fingerprint, and the returns are a second source (w64-combined, 24 Dec 2026).
    out = [percent('irish-speakers', 'Irish speakers', 'Irish_speakers', 'People', f'Irish speakers {y} (%)', y, irish, ('irish-speakers-returns', 'Irish speakers (census returns)'), 'language', [2, 5, 10, 25, 50, 75], 'people', 'No answer means that no Irish was claimed.') for y in YEARS]
    out.append(statistic('irish-speakers-change', 'Change in Irish speakers 1901 to 1911', 'Irish_speakers_change_points', 'Change 1901 to 1911 (percentage points)', None, [f'Irish_speakers_pct_{y}' for y in YEARS], irish,
                         ('irish-speakers-returns-change', 'Change in Irish speakers (census returns)'), 'language', 'change', [-100, 100], [-20, -10, -5, 0, 5, 10]))
    out.append(percent('cannot-read', 'People who could not read', 'Cannot_read', 'Aged_9_and_over', 'Cannot read (%)', 1901, ['illiteracy', 'literacy', 'education'], ('cannot-read-or-write-returns', 'People who cannot read or write (census returns)'), 'education', [4, 6, 8, 10, 15, 25], 'people aged 9 and over'))
    for (column, _), slug, name, breaks, note in zip(FAITHS, ('roman-catholics', 'church-of-ireland', 'presbyterians'), ('Roman Catholics', 'Church of Ireland', 'Presbyterians'), ([10, 25, 50, 75, 90, 95, 99], [1, 5, 10, 20, 30, 50], [1, 5, 10, 25, 50, 75]), ('', 'The census calls them Protestant Episcopalians.', '')):
        out.append(percent(slug, name, column, 'Religion_answered', f'{name} (%)', 1901, ['religion', name.lower()], (f'{slug}-returns', f'{name} (census returns)'), 'religion', breaks, 'people whose religion is known', note))
    for y in YEARS:
        out += [
            percent('born-outside-county', 'People born outside their county', 'Born_outside_county', 'Birthplace_answered', 'Born outside the county (%)', y, ['birthplace', 'migration'], ('born-outside-county-historic', 'People born outside their county (early censuses)'), 'birthplace', [5, 10, 15, 20, 30, 50], 'people whose birthplace is known', 'Belfast counts with County Antrim.'),
            percent('born-outside-ireland', 'People born outside Ireland', 'Born_outside_Ireland', 'Birthplace_answered', 'Born outside Ireland (%)', y, ['birthplace', 'migration'], ('born-outside-ireland-historic', 'People born outside Ireland (early censuses)'), 'birthplace', [0.5, 1, 2, 4, 8, 15], 'people whose birthplace is known'),
            percent('farming', 'People working in farming', 'Farming', 'With_occupation', 'In farming (%)', y, ['occupation', 'agriculture', 'farmers'], ('farming-historic', 'People working in farming (early censuses)'), 'work', [10, 25, 50, 65, 75, 85], 'people with an occupation', 'The census includes farm labourers, gardeners and people working with animals.'),
            percent('under-15', 'People aged under 15', 'Under_15', 'Age_answered', 'Aged under 15 (%)', y, ['age', 'children'], ('under-15-historic', 'People aged under 15 (early censuses)'), 'age', [23, 26, 28, 30, 32, 35], 'people whose age is known'),
            percent('aged-65', 'People aged 65 and over', 'Aged_65_and_over', 'Age_answered', 'Aged 65 and over (%)', y, ['age', 'older people'], ('aged-65-historic', 'People aged 65 and over (early censuses)'), 'age', [4, 6, 8, 10, 12, 15], 'people whose age is known'),
            statistic('people-per-home', f'People per home {y}', f'People_per_home_{y}', 'People per home', y, [f'Homes_{y}'], ['households', 'household size'], ('people-per-home-historic', 'People per home (early censuses)'), 'households', 'rate', [1, 12], [4, 4.3, 4.6, 4.9, 5.2, 5.6], 'Returns with more than 20 people, such as barracks and workhouses, are left out.')]
    out.append(statistic('children-per-married-woman', 'Children born to each married woman 1911', 'Children_per_married_woman_1911', 'Children per married woman', 1911, ['Children_born_1911', 'Married_women_1911'], ['children', 'family size'], ('children-per-married-woman', 'Children born to each married woman'), 'births-deaths', 'rate', [0, 12], [3.8, 4.2, 4.5, 4.8, 5.1, 5.5], 'All married women who gave their years of marriage. No answer counts as no children.'))
    out.append(statistic('children-still-living', 'Children still living 1911', 'Children_living_pct_1911', 'Still living (%)', 1911, ['Children_living_1911', 'Children_born_1911'], ['children', 'child mortality'], ('children-still-living', 'Children still living'), 'births-deaths', 'percent', [0, 100], [78, 81, 83, 85, 87, 90], 'Of the children born to married women.', ('Children_living_1911', 'Children_born_1911', 'children born')))
    return out


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__.split('\n', maxsplit=1)[0])
    parser.add_argument('--townlands', type=Path, help='write the county tables here (R2: data/census/derived/townlands/)')
    parser.add_argument('--entries-only', action='store_true')
    options = parser.parse_args()
    if not options.entries_only:
        source = Path(os.environ['CIVGRAPH_CENSUS_RETURNS_DIR'])
        found = read_divisions(source)
        print(f'{OUT_CSV.name}: {write_divisions(found)} divisions')
        if options.townlands:
            made = write_counties(source, found, options.townlands)
            print(f'{len(made)} counties: ' + ', '.join(f'{sum(m[i] for m in made.values())} {what}' for i, what in enumerate(('townlands', 'streets and other places', 'divisions'))))
    made = statistics()
    OUT_ENTRIES.write_text(json.dumps({'dataEntries': made}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    print(f'{OUT_ENTRIES.name}: {len(made)} statistics')
