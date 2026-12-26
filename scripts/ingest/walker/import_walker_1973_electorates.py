#!/usr/bin/env python3
"""Walker's electorate tables (IHS 1973) into Civgraph: the contest electorates and the full series.

    python scripts/ingest/walker/import_walker_1973_electorates.py \
        --staged <walker-electorates.csv> --staged-t13 <walker-electorates-t1-3.csv> \
        --checks <walker-1973-checks.json> --records <civgraph-records.sqlite> --report <dir> [--write]

Source: B. M. Walker, 'The Irish electorate, 1868-1915', Irish Historical Studies 18 (71) (1973),
pp. 359-406, doi:10.1017/s0021121400025864, Tables 4-10 (the journal-articles-catalogue stage-3 extraction,
walker-electorates.csv) and Tables 1-3 (walker-electorates-t1-3.csv, staged from the stage-2 extraction).
Facts only, each cited to its table and printed page; no text of the article is held (owner's go,
12 Dec 2026; Tables 1-3, owner's decisions D1-D4 of 12-13 Dec 2026; the journal extraction is an
approved source class, 3-5 Dec 2026).

The checks file (walker-1973-checks.json) holds the second sources and the owner's decisions:
  conflicts1880  the six 1880 contests whose held electorate (Walker 1978, through Wikipedia's boxes)
                 differs from Table 1's (the Home Office return H.C. 1880 (117)), with Dod's Parliamentary
                 Companion (1881) beside them; 'keep' holds the figure shown and notes both, 'walker-1973'
                 puts Table 1's figure in its place (Dungarvan 1880, owner's D2); 'also' adds a further
                 source printing Table 1's figure (Dundalk: the Précis of Official Papers, owner 15 Dec 2026);
  return1864     H.C. 1864 (350), the return of electors on the registers of 1862 and 1863: its 1863
                 column is the primary source of the nine 1863 contests (owner's D3); Tables 2-3 give
                 the 1862 register, so a different 1863 figure is not a conflict (listed not comparable);
  divisions      the Cavan and Donegal rows of Tables 8-9 whose division name the OCR lost, named
                 (owner's D1, D4; every measure of the line, w55-walker); 'note' adds what other
                 sources give where they differ from the printed figure; alsoIn: a second printed
                 source of a figure filled.
  lowResolved    low-confidence rows settled by other printed sources (w55-walker, standing approval:
                 two independent sources): the figure Walker prints (where the staged OCR misread it,
                 the corrected figure, saying so), the confidence it is held at, and the note citing
                 the sources. A row not listed stays low and out of the series.

What the tables hold (the printed page gives the table):
  4  pp. 378-379  each parliamentary borough, 1871: population, adult males (20 and over), electors
  5  pp. 380-381  each parliamentary county, 1871: the same
  6  pp. 382-383  each parliamentary borough, 1881: the same
  7  pp. 384-385  each parliamentary county, 1881: the same
  8  pp. 386-391  electors of each constituency in 1884 (the county or borough before 1885; a county's
                  figure includes its boroughs disfranchised in 1885), 1885 and 1915
  9  pp. 392-399  each constituency of 1885-1918, 1891 and 1911: population, adult males, electors
  10 pp. 400-405  each part of the British Isles (counties, boroughs, universities), 1861-1911

Writes (with --write):
  data/elections/corrections/walker-1973-electorates.json
      the contests whose electorate the tables give: a register year matched to a contest of the same
      year in the same constituency (Table 8's 1885 figures to the general election of 24 Nov 1885).
      status 'applied': the contest held no electorate and takes Walker's (see FILL_YEARS), or takes it
      in place of the figure imported where the owner decided so ('replaces', 'decision');
      'agrees': the contest holds the same figure, and Walker is cited for it;
      'held': the contest holds a different figure, which is kept; both are listed for the owner, and
      'electorateNote' is the panel's Electorate note naming both sources.
      notComparable: 1863 contests whose figure is the 1863 register's, not Tables 2-3's 1862 one.
      return1864: H.C. 1864 (350), the 1863 column, for each 1863 contest, with its Electorate note.
  data/elections/walker-volumes.json
      the article's entry (id ihs-walker-1973): the contest dates it gives figures for, so the
      election provenance and Browse cite it there.
  data/elections/walker-1973-electorate-series.json
      every high- and medium-confidence row of Tables 4-10, with its table and page. Medium rows had
      OCR digits repaired from the totals they reconcile to, and say so.
The report folder gets low.csv (low-confidence rows, not imported), differs.csv (the 'held'
records), unmatched.csv (register-year electors with no contest of that year), unfilled.csv
(contests left without an electorate: a county's 1884 aggregate) and division-name-lost.csv
(figures of divisions whose name the OCR lost, not joined to a contest).
"""
import argparse
import collections
import csv
import json
import os
import re
import sys
from pathlib import Path

open_sqlite_handle = __import__('runpy').run_path(str(Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
BODY = 'house-of-commons-of-the-united-kingdom'
ELECTIONS = os.path.join(REPO, 'data', 'elections-source', 'data', 'elections', BODY)
OUT_CONTESTS = os.path.join(REPO, 'data', 'elections', 'corrections', 'walker-1973-electorates.json')
OUT_SERIES = os.path.join(REPO, 'data', 'elections', 'walker-1973-electorate-series.json')
REL_ELECTIONS = f'data/elections-source/data/elections/{BODY}'
VOLUMES = os.path.join(REPO, 'data', 'elections', 'walker-volumes.json')
VOLUME_ID = 'ihs-walker-1973'

SOURCE = {
    'kind': 'academic',
    'author': 'Brian M. Walker',
    'title': 'The Irish electorate, 1868-1915',
    'journal': 'Irish Historical Studies',
    'volume': '18',
    'issue': '71',
    'year': 1973,
    'pages': '359-406',
    'publisher': 'Cambridge University Press',
    'doi': '10.1017/s0021121400025864',
    'url': 'https://doi.org/10.1017/s0021121400025864',
}
# Printed pages of each table (the article's own captions).
TABLES = [
    ('1', 372, 373, 'Electors of each Irish parliamentary borough, 1866, 1868, 1880 and 1884 (1868: the register of the general election; 1880 and 1884: the register in force)'),
    ('2', 374, 375, 'MPs, population and adult males (20 and over) of each Irish parliamentary borough, 1861 census, and electors on the 1862 register'),
    ('3', 376, 377, 'MPs, population and adult males (20 and over) of each Irish parliamentary county, 1861 census, and electors on the 1862 register'),
    ('4', 378, 379, 'Population, adult males (20 and over) and electors of each Irish parliamentary borough, 1871'),
    ('5', 380, 381, 'Population, adult males (20 and over) and electors of each Irish parliamentary county, 1871'),
    ('6', 382, 383, 'Population, adult males (20 and over) and electors of each Irish parliamentary borough, 1881'),
    ('7', 384, 385, 'Population, adult males (20 and over) and electors of each Irish parliamentary county, 1881'),
    ('8', 386, 391, 'Electors of each Irish constituency, 1884, 1885 and 1915 (1884: the county or borough before the 1885 redistribution; a county includes its boroughs disfranchised in 1885)'),
    ('9', 392, 399, 'Population, adult males and electors of each Irish constituency, 1891 and 1911 (adult males: 20 and over in 1891, 21 and over in 1911)'),
    ('10', 400, 405, 'Population and electors of each part of the British Isles (counties, boroughs, universities), 1861-1911'),
]
MEDIUM_NOTE = 'OCR digits repaired from the totals the table reconciles to'
# A register year's figure fills a contest of the same year that holds no electorate. Table 8's
# 1885 column is the register of the 1885 general election and the 1915 register stood until 1918;
# for the census-year registers (1871, 1881, 1891, 1911) every one of the 17 same-year by-elections
# that holds an electorate holds Walker's figure exactly, so the by-elections of those years used
# that register. Not a county's 1884 figure, which counts boroughs the 1885 Act disfranchised.
FILL_YEARS = {'1871', '1881', '1884', '1885', '1891', '1911', '1915'}
PART_ABBR = {'East': 'e', 'West': 'w', 'North': 'n', 'South': 's', 'Mid': 'mid', 'North East': 'ne', 'South East': 'se'}
NAMED_DIVISIONS = {'Connemara', 'Birr', 'Tullamore', 'Leix', 'Ossory'}
# Divisions whose name the OCR lost (Cavan's two and Donegal's four; the scrambled columns of
# p. 389 and its Table 9 pages): no order is assumed. A figure is joined to a division only where it
# equals the electorate Civgraph holds for exactly one of that county's divisions on that day (it
# then agrees, and is cited); otherwise it stays in the series under the unit as printed.
ILLEGIBLE = re.compile(r'^(?P<county>.+), division \d \(name illegible\)$')


def slug(text):
    return re.sub(r'[^a-z0-9]+', '-', text.lower().replace('’', "'")).strip('-')


def table_of(page):
    for table, lo, hi, _ in TABLES:
        if lo <= page <= hi:
            return table
    raise SystemExit(f'page {page} is in no table')


def contest_days(table, year, by_year):
    """The contest dates a register year is matched to. Table 8's 1885 column is the register of the
    1885 general election (24 Nov 1885); Table 1's 1868 column is the register of the 1868 general
    election (17 Nov 1868: an earlier 1868 by-election was fought on the old register). Tables 2-3
    give the 1862 register, matched to the contests of 1862 and of 1863 (the 1863 ones are compared
    with the 1863 register of H.C. 1864 (350): see return1864). Any other year: its own contests."""
    if year == '1885':
        return ['1885-11-24']
    if table == '1' and year == '1868':
        return ['1868-11-17']
    if table in ('2', '3'):
        return by_year.get('1862', []) + by_year.get('1863', [])
    return by_year.get(year, [])


def raw_electorate(source_file):
    """The electorate the imported contest file itself holds (before any overlay)."""
    doc = json.load(open(os.path.join(REPO, source_file), encoding='utf-8'))
    value = (doc.get('Constituency') or {}).get('countInfo', {}).get('Total_Electorate')
    return int(value) if str(value or '').strip().isdigit() else None


def n(value):
    return f'{value:,}'


def conflict_note(c, rec, titles):
    """The panel's Electorate note on an 1880 contest whose two printed figures differ."""
    w1978 = f"B. M. Walker, {titles['walker-1801-1922']}, p. {c['heldPage']}"
    w1973 = f"B. M. Walker, Irish Historical Studies 18 (1973), Table {rec['table']}, p. {rec['page']}"
    dod = c['dod']['text']
    if c['decision'] == 'walker-1973':
        return (f"{n(rec['electorate'])}: {w1973}, the register in force (H.C. 1880 (117)); also {dod}. "
                f"{w1978}, gives {n(c['held'])}")
    # Further sources that print the register's figure (Dundalk: where Dod's last digit is cut off).
    also = ''.join(f", as does {x['text']}" for x in c.get('also', []))
    sep = ', ' if dod.startswith('as does') else '; '
    return (f"{n(c['held'])} as in {w1978}. {w1973}, gives {n(rec['electorate'])} for the register in force "
            f"(H.C. 1880 (117)){also}{sep}{dod}")


def return_note(ret, c):
    """The panel's Electorate note on an 1863 contest: the 1863 column of H.C. 1864 (350)."""
    other = 'the same' if c['col1862'] == c['col1863'] else n(c['col1862'])
    scan = f"; {c['scan']}" if c.get('scan') else ''
    return (f"{n(c['col1863'])}: {ret['title']}, H.C. 1864 (350), p. {ret['page']}, 1863 column "
            f"(the 1862 column gives {other}{scan})")


def date_dirs():
    return sorted(d for d in os.listdir(ELECTIONS) if re.match(r'^\d{4}-\d{2}-\d{2}$', d))


def reference_slugs():
    """Pre-1885 file naming, read from the 1880 general election (every county and borough)."""
    return {f[:-5] for f in os.listdir(os.path.join(ELECTIONS, '1880-03-31')) if f.endswith('.json')}


def candidates(unit, unit_type, year, ref1880):
    """The contest file slugs a Walker unit may be held under (both orders of a division's name)."""
    if unit_type in ('county division', 'borough division'):
        county, part = unit.split(', ', 1)
        if ILLEGIBLE.match(unit):
            return []
        if part in NAMED_DIVISIONS:
            return [slug(part)]
        c, p = slug(county), slug(part)
        return [f'{c}-{PART_ABBR.get(part, p)}', f'{c}-{p}', f'{p}-{c}']
    if unit_type == 'university constituency':
        return ['dublin-university']
    base = re.sub(r'^Co\. ', '', unit)
    base = re.sub(r' \((city|borough)\)$', '', base)
    base = re.sub(r' County$', '', base)
    b = slug(base)
    if unit_type == 'parliamentary borough':
        forms = [f'{b}-city', f'{b}-borough', b]
        if int(year[:4]) < 1885:
            return [next((f for f in forms if f in ref1880), b)]
        return forms
    if unit_type == 'county constituency':
        if int(year[:4]) < 1885:
            return ['county-' + b] if 'county-' + b in ref1880 else [b]
        return [b, 'county-' + b]
    return []


def held_electorates(records):
    """Contest electorate as the records build holds it, keyed by source file."""
    con = open_sqlite_handle(records, read_only=True)
    out = {}
    for name, electorate, source_file in con.execute(
            'SELECT name, electorate, source_file FROM contests WHERE election_key LIKE ?', (f'{BODY}__%',)):
        out[source_file] = (name, electorate)
    con.close()
    return out


def previous_applied():
    """Contests this import filled on an earlier run: a records build made since holds Walker's own
    figure for them, which is not a second source agreeing."""
    if not os.path.exists(OUT_CONTESTS):
        return set()
    doc = json.load(open(OUT_CONTESTS, encoding='utf-8'))
    return {r['sourceFile'] for r in doc.get('records', []) if r.get('status') == 'applied'}


def row_note(row):
    notes = []
    if row['confidence'] == 'medium':
        notes.append(MEDIUM_NOTE)
    if row['note']:
        notes.append(row['note'])
    return '; '.join(notes) or None


def day_files(day):
    return sorted(f'{REL_ELECTIONS}/{day}/{f}' for f in os.listdir(os.path.join(ELECTIONS, day)) if f.endswith('.json'))


def volume_entry(records):
    """The article's entry in walker-volumes.json (the provenance bibliography): the 1885 general
    election, every constituency of which Table 8 gives, and each other date it gives a figure for,
    with the table and page. Where its figures reach only some of a date's contests (the 1868 and 1880
    general elections: Table 1 gives the boroughs), the rule names those contests' files."""
    by_date = collections.defaultdict(set)
    files_on = collections.defaultdict(set)
    registers = collections.defaultdict(set)
    for r in records:
        by_date[r['date']].add((int(r['table']), r['page']))
        files_on[r['date']].add(r['sourceFile'])
        registers[r['date']].add(r['register'])
    rules = []
    for day in sorted(by_date):
        if day == '1885-11-24':
            section = 'Table 8, electors of each constituency in 1885 (pp. 386-391)'
        else:
            spots = sorted(by_date[day])
            tables = sorted({t for t, _ in spots})
            section = '; '.join(f"Table {t}, {'p.' if len([1 for x, _ in spots if x == t]) == 1 else 'pp.'} "
                                + ', '.join(str(pg) for x, pg in spots if x == t) for t in tables)
            reg = sorted(registers[day])
            section += f', electors of {day[:4]}' if reg == [day[:4]] else f", electors on the {' and '.join(reg)} register"
        rule = {'body': BODY, 'from': day, 'to': day, 'section': section}
        if day != '1885-11-24' and sorted(files_on[day]) != day_files(day):
            rule['files'] = sorted(files_on[day])
        rules.append(rule)
    return {
        'id': VOLUME_ID,
        'title': SOURCE['title'],
        'editor': SOURCE['author'],
        'publisher': f"{SOURCE['journal']} {SOURCE['volume']} ({SOURCE['issue']}), pp. {SOURCE['pages']} ({SOURCE['publisher']})",
        'year': SOURCE['year'],
        'kind': 'academic',
        'url': SOURCE['url'],
        'note': ('A journal article: its Tables 1-10 give the electors of each Irish constituency by register year, 1862-1915. '
                 'In copyright: cited for figures only, by table and printed page; no text or table is reproduced here. '
                 'Covered contests are the ones its figures were joined to (data/elections/corrections/walker-1973-electorates.json).'),
        'rules': rules,
    }


def return_volume(ret, contests):
    """H.C. 1864 (350) as a bibliography entry: an official return, cited on the 1863 contests."""
    days = collections.defaultdict(list)
    for c in contests:
        days[c['date']].append(c['sourceFile'])
    rules = []
    for day in sorted(days):
        rule = {'body': BODY, 'from': day, 'to': day, 'section': f"p. {ret['page']}, 1863 column (electors on the 1863 register)"}
        if sorted(days[day]) != day_files(day):
            rule['files'] = sorted(days[day])
        rules.append(rule)
    return {
        'id': ret['id'],
        'title': ret['title'],
        'editor': 'House of Commons',
        'publisher': f"House of Commons paper {ret['paper']}",
        'year': 1864,
        'kind': 'official',
        'url': ret['url'],
        'note': ('A parliamentary return of the electors on the registers of 1862 and 1863 in each Irish county, city and borough. '
                 "Its 1863 column is the source of the 1863 contests' electorates (owner, 13 Dec 2026); the 1862 column is the one "
                 "Walker's Tables 2-3 (Irish Historical Studies, 1973) print."),
        'rules': rules,
    }


def write_volume(*entries):
    text = open(VOLUMES, encoding='utf-8').read()
    doc = json.loads(text)
    volumes = doc['volumes']
    for entry in entries:
        at = next((i for i, v in enumerate(volumes) if v.get('id') == entry['id']), None)
        if at is None:
            after = max([i for i, v in enumerate(volumes) if v.get('id') in (VOLUME_ID, 'walker-1918-1992')] or [len(volumes) - 1])
            volumes.insert(after + 1, entry)
        else:
            volumes[at] = entry
    with open(VOLUMES, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(json.dumps(doc, indent=2, ensure_ascii=False) + ('\n' if text.endswith('\n') else ''))


def write_csv(path, rows, fields):
    with open(path, 'w', encoding='utf-8', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=fields, extrasaction='ignore')
        w.writeheader()
        w.writerows(rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--staged', required=True, help='walker-electorates.csv (journal-articles-catalogue stage3/import): Tables 4-10')
    ap.add_argument('--staged-t13', required=True, help='walker-electorates-t1-3.csv (journal-articles-catalogue stage3/import): Tables 1-3')
    ap.add_argument('--checks', required=True, help='walker-1973-checks.json: second sources and the owner\'s decisions')
    ap.add_argument('--records', required=True, help='a records build (its SQLite file), for the electorates held')
    ap.add_argument('--report', required=True, help='folder for the review lists')
    ap.add_argument('--write', action='store_true')
    args = ap.parse_args()

    rows = list(csv.DictReader(open(args.staged_t13, encoding='utf-8-sig'))) + list(csv.DictReader(open(args.staged, encoding='utf-8-sig')))
    checks = json.load(open(args.checks, encoding='utf-8'))
    titles = checks['volumes']
    conflicts = {c['sourceFile']: c for c in checks['conflicts1880']}
    ret = checks['return1864']
    returns = {c['sourceFile']: c for c in ret['contests']}
    divisions = {d['fact']: d for d in checks['divisions']}
    also_in = {a['sourceFile']: a for a in checks['alsoIn']}
    held = held_electorates(args.records)
    filled_before = previous_applied()
    ref1880 = reference_slugs()
    dirs = date_dirs()
    by_year = collections.defaultdict(list)
    for d in dirs:
        by_year[d[:4]].append(d)
    os.makedirs(args.report, exist_ok=True)

    resolved = {x['fact']: x for x in checks.get('lowResolved', [])}
    series, low = [], []
    for row in rows:
        fix = resolved.pop(row['fact_id'], None)
        if fix:
            if row['confidence'] != 'low':
                raise SystemExit(f"lowResolved names {row['fact_id']}, which is not a low-confidence row")
            row = {**row, 'value': str(fix['value']), 'confidence': fix['confidence'], 'note': fix['note']}
        page = int(row['page'])
        rec = {
            'table': table_of(page), 'page': page, 'unit': row['unit'], 'unitType': row['unit_type'],
            'year': row['year'], 'measure': row['measure'], 'value': int(row['value']),
            'confidence': row['confidence'],
        }
        # Tables 1-3: which register the electors are, which census the population and adult males.
        if row.get('register_year'):
            rec['registerYear'] = row['register_year']
        if row.get('census_year'):
            rec['censusYear'] = row['census_year']
        note = row_note(row)
        named = divisions.get(row['fact_id'])
        if named:
            # A Cavan or Donegal division whose name the OCR lost, named from other sources.
            rec['division'] = named['division']
            rec['divisionNamed'] = f"{named['status']}: {named['basis']}"
            if named.get('census1891Electors') is not None:
                note = '; '.join(filter(None, [note, f"differs from the {checks['census1891']}, which gives {n(named['census1891Electors'])} electors"]))
            if named.get('note'):
                note = '; '.join(filter(None, [note, named['note']]))
        if note:
            rec['note'] = note
        rec['fact'] = row['fact_id']
        (low if row['confidence'] == 'low' else series).append(rec)
    if resolved:
        raise SystemExit(f'lowResolved names rows the staged tables do not hold: {sorted(resolved)}')

    records, differs, unmatched, unfilled, unconfirmed, not_comparable = [], [], [], [], [], []
    counts = collections.Counter()
    for r in series:
        if r['measure'] != 'electors' or r['unitType'] == 'country':
            continue
        year = r['year']
        days = contest_days(r['table'], year, by_year)
        unit = r.get('division') or r['unit']
        cands = candidates(unit, r['unitType'], year, ref1880)
        lost = None if r.get('division') else ILLEGIBLE.match(r['unit'])
        matched = False
        for day in days:
            files = {f[:-5] for f in os.listdir(os.path.join(ELECTIONS, day)) if f.endswith('.json')}
            if lost:
                prefix = slug(lost.group('county')) + '-'
                same = [f for f in files if f.startswith(prefix) and held.get(f'{REL_ELECTIONS}/{day}/{f}.json', (None, None))[1] == r['value']]
                cands = same if len(same) == 1 else []
            hit = next((c for c in cands if c in files), None)
            if not hit:
                continue
            matched = True
            source_file = f'{REL_ELECTIONS}/{day}/{hit}.json'
            name, electorate = held.get(source_file, (hit, None))
            if source_file in filled_before and electorate == r['value']:
                electorate = None
            conflict = conflicts.get(source_file)
            if conflict:
                # The figure the contest file holds, not the overlay's: a records build made after
                # Table 1's figure was put in its place (Dungarvan) holds Walker's own figure.
                electorate = raw_electorate(source_file)
                if electorate != conflict['held'] or r['value'] != conflict['walker1973']:
                    raise SystemExit(f"{source_file}: holds {electorate}, Table {r['table']} gives {r['value']}; the checks file says {conflict['held']} and {conflict['walker1973']}")
            aggregate = year == '1884' and r['unitType'] == 'county constituency'
            out = {'date': day, 'constituency': name, 'sourceFile': source_file, 'walkerUnit': r['unit'],
                   'register': year, 'table': r['table'], 'page': r['page'], 'electorate': r['value']}
            if r.get('division'):
                out['walkerUnit'] = f"{r['unit']}: {r['division']}"
            if day[:4] != year and r['table'] in ('2', '3'):
                # An 1863 contest against the 1862 register: the same figure agrees; a different one
                # is the 1863 register's (H.C. 1864 (350)), not a conflict.
                if electorate is None or int(electorate) != r['value']:
                    not_comparable.append({**out, 'held': electorate, 'reason': 'the contest was fought on the 1863 register (H.C. 1864 (350), 1863 column); the table gives the 1862 register'})
                    counts['notComparable'] += 1
                    continue
                out['note'] = "the table's 1862-register figure; the 1863 column of H.C. 1864 (350) gives the same"
            if electorate is None:
                if year not in FILL_YEARS or aggregate:
                    unfilled.append({**out, 'reason': 'county aggregate' if aggregate else f'no {year} register figure'})
                    counts['unfilled'] += 1
                    continue
                out['status'] = 'applied'
            elif int(electorate) == r['value']:
                out['status'] = 'agrees'
            else:
                if aggregate:
                    # A county's 1884 figure includes boroughs the 1885 Act disfranchised: another unit.
                    counts['aggregateNotComparable'] += 1
                    unmatched.append({**out, 'held': electorate, 'reason': '1884 county figure includes boroughs disfranchised in 1885'})
                    continue
                out['status'] = 'held'
                out['held'] = int(electorate)
            if conflict:
                out['heldSource'] = {'volume': 'walker-1801-1922', 'page': conflict['heldPage'], 'via': conflict['heldVia']}
                out['alsoPrintedIn'] = [{'volume': 'dod-1881', 'page': conflict['dod']['page'], 'reads': conflict['dod']['reads'],
                                         'cite': f"{titles['dod-1881']}, p. {conflict['dod']['page']}"}]
                for x in conflict.get('also', []):
                    if x['electorate'] != r['value']:
                        raise SystemExit(f"{source_file}: {titles[x['volume']]} gives {x['electorate']}, Table {r['table']} {r['value']}")
                    out['alsoPrintedIn'].append({'volume': x['volume'], 'page': x['page'], 'reads': n(x['electorate']),
                                                 'cite': f"{titles[x['volume']]}, p. {x['page']}"})
                out['electorateNote'] = conflict_note(conflict, out, titles)
                if conflict['decision'] == 'walker-1973':
                    # The owner's decision (D2): Table 1's figure in place of the one imported.
                    out['status'] = 'applied'
                    out['replaces'] = out.pop('held')
                    out['decision'] = conflict['decisionBy']
            extra = also_in.get(source_file)
            if extra:
                if extra['electorate'] != r['value']:
                    raise SystemExit(f'{source_file}: the second source gives {extra["electorate"]}, Table {r["table"]} {r["value"]}')
                out['alsoPrintedIn'] = [{'volume': extra['volume'], 'page': extra['page'],
                                         'cite': f"B. M. Walker, {titles[extra['volume']]}, p. {extra['page']}"}]
            out['confidence'] = r['confidence']
            if lost:
                out['identifiedBy'] = 'the division name is lost in the OCR; the figure equals the one Civgraph holds for this division and no other of the county'
            if r.get('division'):
                out["identifiedBy"] = f"the division name is lost in the OCR; named here ({r['divisionNamed']})"
            if r.get('note'):
                out['note'] = '; '.join(filter(None, [out.get('note'), r['note']]))
            out['fact'] = r['fact']
            records.append(out)
            counts[out['status']] += 1
            if out['status'] == 'held':
                differs.append(out)
        if not matched and lost:
            unconfirmed.append(r)
        if not matched:
            unmatched.append({'register': year, 'walkerUnit': r['unit'], 'table': r['table'], 'page': r['page'],
                              'electorate': r['value'], 'reason': 'no contest of this year in this constituency'})
            counts['noContestThatYear'] += 1

    # H.C. 1864 (350), the 1863 column: the primary source of each 1863 contest's electorate.
    returned = []
    for source_file, c in sorted(returns.items()):
        shown = raw_electorate(source_file)
        if shown != c['col1863']:
            raise SystemExit(f"{source_file}: holds {shown}; the 1863 column of H.C. 1864 (350) gives {c['col1863']}")
        returned.append({'date': source_file.split('/')[-2], 'sourceFile': source_file, 'electorate': c['col1863'],
                         'column1862': c['col1862'], 'status': 'agrees', **({'scan': c['scan']} if c.get('scan') else {}),
                         'electorateNote': return_note(ret, c)})

    records.sort(key=lambda x: (x['date'], x['sourceFile']))
    not_comparable.sort(key=lambda x: (x['date'], x['sourceFile']))
    status_counts = collections.Counter(r['status'] for r in records)
    contest_doc = {
        'schemaVersion': 1,
        'description': ("Contest electorates from B. M. Walker's tables of the Irish electorate (Irish Historical Studies, 1973), "
                        'Tables 1-9: a register year matched to a contest of the same year in the same constituency (Table 1: the 1868 '
                        'register to the 1868 general election; Tables 2-3: the 1862 register to the contests of 1862 and 1863). '
                        "'applied': the contest held no electorate and takes Walker's figure (every same-year by-election that "
                        "holds an electorate holds his figure, so a by-election used that year's register), or takes it in place of "
                        "the one imported where the owner decided so ('replaces', 'decision'); 'agrees': the contest "
                        "holds the same figure; "
                        "'held': it holds a different one, which is kept until the owner decides, with both sources and the "
                        "panel's Electorate note ('electorateNote'). 'notComparable': 1863 contests whose figure is the 1863 register's. "
                        "'return1864': H.C. 1864 (350), the 1863 column, the source of the 1863 contests' electorates (owner, 13 Dec 2026). "
                        'Facts and citations only (owner, 12-13 Dec 2026). Written by scripts/ingest/walker/import_walker_1973_electorates.py.'),
        'source': SOURCE,
        'counts': {'records': len(records), **{k: status_counts[k] for k in ('applied', 'agrees', 'held')},
                   'notComparable': len(not_comparable), 'return1864': len(returned)},
        'records': records,
        'notComparable': not_comparable,
        'return1864': {'id': ret['id'], 'title': ret['title'], 'paper': ret['paper'], 'page': ret['page'], 'url': ret['url'],
                       'contests': returned},
    }
    series_doc = {
        'schemaVersion': 1,
        'description': ("Every high- and medium-confidence figure of Tables 1-10 of B. M. Walker, 'The Irish electorate, 1868-1915' "
                        '(Irish Historical Studies, 1973): MPs, population, adult males and electors by constituency and register year, '
                        'and the totals of each part of the British Isles. Each row gives its table and printed page; Tables 1-3 rows '
                        'give the register year of electors (Tables 2-3: the 1862 register) and the census year of population and adult '
                        'males (1861). Medium rows say that OCR digits were repaired from the totals they reconcile to. Cavan and Donegal '
                        'rows whose division name the OCR lost are named where other sources settle it (division, divisionNamed). '
                        'A low-confidence row is held only where other printed sources settle it, and its note cites them; the '
                        'rest are not held. Facts and '
                        'citations only (owner, 12-13 Dec 2026). Written by scripts/ingest/walker/import_walker_1973_electorates.py.'),
        'source': SOURCE,
        'tables': [{'table': t, 'pages': f'{lo}-{hi}', 'holds': holds} for t, lo, hi, holds in TABLES],
        'counts': {'rows': len(series), 'high': sum(r['confidence'] == 'high' for r in series),
                   'medium': sum(r['confidence'] == 'medium' for r in series), 'lowNotHeld': len(low)},
        'rows': series,
    }
    fields = ['date', 'constituency', 'sourceFile', 'walkerUnit', 'register', 'table', 'page', 'electorate', 'held', 'replaces', 'status', 'reason', 'confidence', 'electorateNote', 'note', 'fact']
    write_csv(os.path.join(args.report, 'differs.csv'), differs + [r for r in records if r.get('replaces')], fields)
    write_csv(os.path.join(args.report, 'not-comparable.csv'), not_comparable, fields)
    write_csv(os.path.join(args.report, 'unmatched.csv'), unmatched, fields)
    write_csv(os.path.join(args.report, 'unfilled.csv'), unfilled, fields)
    write_csv(os.path.join(args.report, 'division-name-lost.csv'), unconfirmed, ['table', 'page', 'unit', 'unitType', 'year', 'measure', 'value', 'confidence', 'note', 'fact'])
    write_csv(os.path.join(args.report, 'low.csv'), low, ['table', 'page', 'unit', 'unitType', 'year', 'measure', 'value', 'confidence', 'note', 'fact'])
    summary = {'series': series_doc['counts'], 'contests': contest_doc['counts'], 'other': dict(counts),
               'divisionNameLostUnmatched': len(unconfirmed)}
    print(json.dumps(summary, indent=1))
    if args.write:
        for path, doc in ((OUT_CONTESTS, contest_doc), (OUT_SERIES, series_doc)):
            with open(path, 'w', encoding='utf-8', newline='\n') as fh:
                json.dump(doc, fh, indent=1, ensure_ascii=False)
                fh.write('\n')
        write_volume(volume_entry(records), return_volume(ret, returned))
        print('wrote', os.path.relpath(OUT_CONTESTS, REPO), 'and', os.path.relpath(OUT_SERIES, REPO), 'and the article and the return in', os.path.relpath(VOLUMES, REPO))
    return 0


if __name__ == '__main__':
    sys.exit(main())
