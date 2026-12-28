"""Checks the "Most common" and "Average" statistics maps against the census files, read again here
and not through the builders' readers.

    python -P scripts/ingest/census/verify_category_maps.py --headings OUT.txt ...   each category beside the heading its figures stand under
    python -P scripts/ingest/census/verify_category_maps.py --areas 60 --seed N ...  random areas of random maps, every category

The Republic's headings are those of the CSO's PxStat tables of the same counts by county (SAP<year>...CTY),
found by their figures: the CSVs themselves have codes only. Exits 1 if a figure differs.
"""
import argparse
import csv
import functools
import glob
import gzip
import io
import itertools
import json
import random
import re
import sys
import zipfile
from pathlib import Path

import openpyxl

import build_category_maps as maps
import build_island_category_maps as island
import build_roi_saps as roi
from category_sets import SETS
from ni_stats_commissioned import TABLES
from ni_stats_sources import FETCHED, FTB_GEOGRAPHY, LATER_TABLES, MAIN_STATISTICS, SHEETS, SOURCES

ROOT = maps.ROOT
HIDDEN = -1  # a dash in the counts beside a percentage above nought


def tidy(value):
    return re.sub(r'\s+', ' ', re.sub(r'\[notes? [^]]*\]', '', str(value))).strip()


def number(value):
    if value in (None, '', '-', '–'):
        return None
    text = str(value).replace(',', '').strip()
    try:
        return float(text)
    except ValueError:
        return None


@functools.lru_cache(maxsize=6)
def sheet(path, member, name):
    source = path if member is None else io.BytesIO(zipfile.ZipFile(path).read(member))
    book = openpyxl.load_workbook(source, read_only=True)
    return list(book[name].iter_rows(values_only=True)) if name in book.sheetnames else None


def printed_row(rows, code):
    """[(heading, figure)] of the first row for an area: its headings are the last full row above the first area."""
    at = next(i for i, row in enumerate(rows) if code in [str(c).strip() for c in row[:2]])
    top = at
    while rows[top][2] is None or any(number(c) is not None for c in rows[top][2:]):
        top -= 1
    return [(tidy(h), number(v)) for h, v in zip(rows[top], rows[at]) if h is not None]


def main_member(table):
    for path in sorted(glob.glob(f'{MAIN_STATISTICS}/*main-statistics*phase-*all-tables*.zip')):
        for name in zipfile.ZipFile(path).namelist():
            if name.endswith(f'census-2021-ms-{table}.xlsx'):
                return path, name
    raise FileNotFoundError(table)


@functools.lru_cache(maxsize=4)
def table_builder(dataset, geography, variable):
    with gzip.open(f'{SOURCES}/ftb/{dataset}__{geography}~{variable}.csv.gz', 'rt', encoding='utf-8-sig') as stream:
        out = {}
        for row in list(csv.reader(stream))[1:]:
            out.setdefault(row[0], {})[row[2]] = (tidy(row[3]), int(row[4]))
        return out


def ni_printed(entry, code, name):
    """{category: ([headings], figure)} of an area of Northern Ireland."""
    grouping, year, area = entry['grouping'], entry['year'], entry['id'].rsplit('-', 1)[1]
    source = SETS[grouping]['ni'][year]
    table = entry['table']
    if table.startswith('Flexible'):
        dataset, variable, ids, first = (*next(source[k] for k in ('dz', 'ftb') if k in source and source[k] and source[k][1] in table), 1)[:4]
        cells = table_builder(dataset, FTB_GEOGRAPHY[area], variable).get(code, {})
        return {c: ([cells[str(n)][0]] if str(n) in cells else ['(no row)'], cells.get(str(n), ('', 0))[1]) for n, c in enumerate(ids.split(), first)}
    kind = 'nra' if area == 'nra' else 'ct' if area in source.get('ct', {}) else 'ms' if year == 2021 else 'ks'
    wanted = source['ct'][area][1] if kind == 'ct' else source[kind][1]
    if kind == 'ks':
        path = f'{SOURCES}/ks{year}/census-{year}-{table.lower()}.xlsx'
        rows = sheet(path, None, SHEETS[year][area]) or sheet(path, None, 'DC')
    elif kind == 'ms':
        rows = sheet(*main_member(table[3:].lower()), SHEETS[2021][area])
    else:
        rows = sheet(f'{FETCHED}/{(LATER_TABLES if kind == "ct" else TABLES)[table][0]}', None, table)
    row = printed_row(rows, name if area == 'nra' else code)
    out = {}
    for category, pattern in wanted.items():
        found = [(h, v) for h, v in row if '(%)' not in h and not h.startswith(('%', 'Percentage')) and re.search(pattern.lstrip('+'), h)]
        found = found if pattern.startswith('+') else found[:1]
        out[category] = ([h for h, _ in found], sum(v or 0 for _, v in found) if any(v is not None for _, v in found) else None)
        shares = [v for h, v in row if '(%)' in h and re.search(pattern.lstrip('+'), h.replace('(%)', '').strip())]
        if out[category][1] is None and any(shares):
            out[category] = (['a dash, with a percentage above nought'], HIDDEN)
    return out


# The letters the 2022 county file has in place of names; written out here so that the check does not lean on the build.
COUNTY_LETTERS = dict(p.split('=') for p in (
    'CW=carlow CN=cavan CE=clare CC=corkcity CK=cork DL=donegal DC=dublincity DR=dunlaoghairerathdown FL=fingal GC=galwaycity GY=galway KY=kerry KE=kildare KK=kilkenny LS=laois LM=leitrim '
    'LK=limerick LD=longford LH=louth MO=mayo MH=meath MN=monaghan OY=offaly RN=roscommon SO=sligo SD=southdublin TY=tipperary WD=waterford WH=westmeath WX=wexford WW=wicklow').split())


@functools.lru_cache(maxsize=4)
def saps(folder, year, area):
    with open(Path(folder) / roi.SAPS[(year, area)], encoding='utf-8-sig' if year == '2011' else 'latin-1', newline='') as stream:
        rows = list(csv.DictReader(stream))
    out = {}
    for row in rows:
        guid, geog, named = row.get('GUID', ''), row['GEOGID'], row['GEOGDESC']
        key = {'county': COUNTY_LETTERS.get(geog, geog) if year == '2022' else geog if year == '2011' else roi.council_key(named), 'lea': guid if year != '2011' else geog[1:], 'ed': guid if year == '2022' else geog[1:] if year == '2011' else roi.CREEVE.get(geog.removeprefix('ED3409_'), geog.removeprefix('ED3409_')),
               'sa': guid if year == '2022' else named if year == '2011' else geog.removeprefix('SA2017_')}[area]
        out[key] = row
    return out


def roi_printed(folder, entry, row):
    grouping, year, area = entry['grouping'], str(entry['year']), entry['id'].rsplit('-', 1)[1]
    _, wanted, total, missing = SETS[grouping]['roi'][entry['year']]
    held = saps(folder, year, area)
    keys = row['Areas2016'].split(' + ') if row.get('Areas2016') else [roi.council_key(row['Name']) if area == 'county' and year != '2011' else row['Code']]
    figure = lambda codes: sum(int(held[k][c].replace(',', '')) for k in keys for c in (codes if isinstance(codes, list) else [codes]))  # noqa: E731
    out = {category: ([codes if isinstance(codes, str) else ' + '.join(codes)], figure(codes)) for category, codes in wanted.items()}
    if missing:
        out[maps.MISSING] = ([missing], figure(missing))
    return out


def read(csv_path):
    with open(ROOT / csv_path, encoding='utf-8', newline='') as stream:
        return list(csv.DictReader(stream))


def entries_of(*parts):
    out = []
    for part in parts:
        out += json.loads((ROOT / maps.PARTS / f'{part}.json').read_text(encoding='utf-8'))['dataEntries']
    return out


def compare(name, row, printed):
    """The figures that differ, and whether the leader and its share follow from the printed ones."""
    wrong = []
    if any(value == HIDDEN for _, value in printed.values()):
        return [] if row[maps.SHARE] == '' else [f'{name}: drawn, though the table hides a figure']
    for category, (headings, value) in printed.items():
        have = number(row.get(category))
        if have != value and not (value is None and have == 0 or have is None and row[maps.SHARE] == ''):
            wrong.append(f'{name}: {category} {have}, printed {value} under {headings}')
    grouping = next(g for g in maps.GROUPINGS.values() if g['id'] == name.grouping)
    lead = {c: v for c, (_, v) in printed.items() if c in {k['id'] for k in grouping['categories'] if not k.get('aside')} and v is not None}
    most = max(lead.values(), default=0)
    if row[maps.SHARE] != '' and most:
        whole = sum(v or 0 for c, (_, v) in printed.items() if c != maps.MISSING)
        leaders = '|'.join(c for c, v in lead.items() if v == most)
        if leaders != row[maps.LEADER]:
            wrong.append(f'{name}: leader {row[maps.LEADER]}, from the printed figures {leaders}')
        if abs(100 * most / whole - float(row[maps.SHARE])) > 0.02:
            wrong.append(f'{name}: share {row[maps.SHARE]}, from the printed figures {100 * most / whole:.2f}')
    return wrong


class Name(str):
    grouping = ''


def named(entry, row):
    out = Name(f"{entry['id']} / {row.get('GeographyCode') or row.get('Code') or row.get('Geography')}")
    out.grouping = entry['grouping']
    return out


def printed_of(folder, entry, row):
    if entry['jurisdiction'] == 'ni':
        return ni_printed(entry, row.get('GeographyCode', ''), row['Geography'])
    return roi_printed(folder, entry, row)


def island_printed(folder, entry, row, place, by_id):
    """An island area's figures, joined from the printed figures of its own country's map."""
    plan, size = island.ISLAND[entry['grouping']], entry['id'].split(f"{entry['grouping']}-", 1)[1]
    year = entry['id'].split('-')[1]
    area, sides = island.SIZES[size]
    source = by_id[island.side_csv(place, year, entry['grouping'], sides[year][0] if place == 'ni' else area).stem]
    key = 'GeographyCode' if place == 'ni' else 'Code'
    own = next(r for r in read(source['csv']) if r[key] == row[key])
    printed = printed_of(folder, source, own)
    parts = {**plan.get('both', {}), **plan.get(place, {})}
    out = {}
    for category in plan['sets']:
        found = [printed[c] for c in parts.get(category, category).split() if c in printed]
        out[category] = ([h for hs, _ in found for h in hs], sum(v for _, v in found))
    if maps.MISSING in printed:
        out[maps.MISSING] = printed[maps.MISSING]
    return out


def sample(args):
    rng = random.Random(args.seed)
    single, both = entries_of('ni-most-common', 'roi-most-common'), entries_of('island-most-common')
    by_id = {e['id']: e for e in single}
    wrong, checked = [], 0
    # A map of every census and area type has the same chance: the small areas would crowd out the rest.
    for n in range(args.areas):
        entry = rng.choice(both) if n % 6 == 5 else rng.choice(single)
        if entry['jurisdiction'] == 'ireland':
            place = rng.choice(['ni', 'roi'])
            row = rng.choice(read(entry['csv'] if place == 'roi' else entry['parts'][1]['csv']))
            if entry['grouping'] not in island.ISLAND:
                cells = island.Joint(args.pxstat).cells('CPNI10')
                council = roi.council_key(row['Name' if place == 'roi' else 'Geography'])
                printed = {k: ([v], next(x for c, x in cells.items() if roi.council_key(c[2]) == council and c[3] == v)) for k, v in island.COMPOSITION.items()}
            else:
                printed = island_printed(args.reports, entry, row, place, by_id)
        else:
            row = rng.choice(read(entry['csv']))
            printed = printed_of(args.reports, entry, row)
        name = named(entry, row)
        found = compare(name, row, printed)
        checked += len(printed)
        wrong += found
        print('WRONG' if found else 'ok', name, row[maps.LEADER], row[maps.SHARE], flush=True)
    print(f'{args.areas} areas, {checked} figures, {len(wrong)} wrong')
    for line in wrong:
        print(' ', line)
    return not wrong


def county_headings(pxstat, year, table):
    """{(figures by county, sorted): label} of the PxStat tables of a SAPS table."""
    out = {}
    for path in glob.glob(f'{pxstat}/SAP/SAP{year}{table.replace("_", "T", 1)}*CTY.json'):
        cube = json.loads(Path(path).read_text(encoding='utf-8'))
        labels = []
        for dim in cube['id']:
            cat = cube['dimension'][dim]['category']
            index = cat['index'] if isinstance(cat['index'], list) else sorted(cat['index'], key=cat['index'].get)
            labels.append([cat.get('label', {}).get(i, i) for i in index])
        place = max(range(len(labels)), key=lambda i: ('Carlow' in ' '.join(map(str, labels[i])), len(labels[i])))
        rows = {}
        for cell, value in zip(itertools.product(*labels), cube['value']):
            if not re.search(r'^(State|Ireland)$', cell[place]):
                rows.setdefault(tuple(c for i, c in enumerate(cell) if i != place and len(labels[i]) > 1), []).append(value or 0)
        for label, values in rows.items():
            out.setdefault(tuple(sorted(values)), ' / '.join(label))
    return out


def headings(args):
    lines = []
    for entry in entries_of('ni-most-common', 'roi-most-common'):
        labels = {c['id']: c['label'] for c in maps.GROUPINGS[entry['grouping']]['categories']}
        area = entry['id'].rsplit('-', 1)[1]
        key = (entry['jurisdiction'], entry['grouping'], entry['year'], entry['table'])
        if any(line[0] == key for line in lines) or entry['jurisdiction'] == 'roi' and area != 'county':
            continue
        rows = read(entry['csv'])
        if entry['jurisdiction'] == 'ni':
            printed = printed_of(args.reports, entry, next(r for r in rows if r[maps.SHARE]))
            lines.append((key, [(labels[c], h) for c, (h, _) in printed.items()]))
        else:
            # The CSO's cubes and the CSV list the same councils.
            known = county_headings(args.pxstat, entry['year'], entry['table'])
            lines.append((key, [(labels.get(c, 'NOT STATED'), [known.get(tuple(sorted(int(r[c]) for r in rows)), '??')]) for c in rows[0] if c in labels or c == maps.MISSING]))
    with open(args.headings, 'w', encoding='utf-8') as stream:
        for key, pairs in lines:
            stream.write(' | '.join(map(str, key)) + '\n' + ''.join(f'    {label}  <=  {" + ".join(h)}\n' for label, h in pairs))
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--reports', required=True, help='the CSO SAPS files')
    ap.add_argument('--pxstat', required=True, help='the CSO PxStat mirror')
    ap.add_argument('--areas', type=int, default=60)
    ap.add_argument('--seed', type=int, default=None)
    ap.add_argument('--headings', help='write the categories beside the printed headings here, and stop')
    args = ap.parse_args()
    sys.exit(0 if (headings(args) if args.headings else sample(args)) else 1)


if __name__ == '__main__':
    main()
