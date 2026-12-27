#!/usr/bin/env python3
"""The returns of about 1659 as Civgraph shows them, from Pender's edition of the book.

Reads (--tables, outside the repository): the tables read from the page images of
  Séamus Pender (ed.), A Census of Ireland, circa 1659 (Dublin, Stationery Office for the Irish Manuscripts Commission, 1939)
  places-1659.csv, baronies-1659.csv, parishes-1659.csv, principal-names-1659.csv, poll-money-commissioners.csv and the
  two joins to today's baronies and civil parishes, site-table-baronies-1659.csv and site-table-parishes-1659.csv
  --parishes: the civil parishes map with its area ids (FlatGeobuf), for the parish map's join
  readings.txt, commissioners.txt, surnames.txt: what was read by eye from the images, applied to the names and the lists
  matches.txt: the parishes whose name alone gave the wrong parish of the map, or whose places lie elsewhere, each with why

Writes:
  data/census/derived/ireland-1659-barony.csv, ireland-1659-parish-2026-12-26-2.csv   the four maps
  data/database/data-entries/history-1659.json                           the four statistics those maps are
  data/census/derived/1659-2026-12-26-2/                                   the box of a place, and the full tables
    index.json          which file and entry a barony, parish, county or townland is
    <county>.json       a county's returns: its places that are a townland for certain, parishes, baronies, commissioners
    places.csv parishes.csv baronies.csv surnames.csv commissioners.csv  everything read, matched or not

Figures are as printed: a figure the book leaves out is blank, never zero, and a slip of the print is kept and marked.
Only a firm match is put on a map or a place's page. A name or number still to be read stops the build. A second run writes every file byte for byte.
"""
import argparse
import collections
import csv
import io
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import names_as_printed  # noqa: E402

FOLDER = 'data/census/derived/1659-2026-12-26-2'
MODERN = {"King's County": 'offaly', "Queen's County": 'laois'}
MISSING = ['Cavan', 'Galway', 'Mayo', 'Tyrone', 'Wicklow']
PART = ['Cork', 'Meath']
# The book's own summary of this barony calls the second column "Irish and Old English" (Pender, p. xiii, xviii).
OLD_ENGLISH = {'wexford/bargy'}

# The four statistics. Their names and notes are drafts for the owner (data/owner-wording.json, returns-1659-*).
SOURCE = dict(title='A Census of Ireland, circa 1659, edited by Séamus Pender (Dublin, Irish Manuscripts Commission, 1939)', url='https://archive.org/details/censusofirelandc0000seam',
              licence=dict(name='Public domain (returns of about 1659); facts only from the edition of 1939', short='Public domain', url='https://creativecommons.org/publicdomain/mark/1.0/'))
# What the introduction says of the figures, word for word (images 0009, 0011 and 0024 of the scan). Simington took the
# returns for the poll tax's, whose payers were over 15; Pender did not. The box shows only CAUTION (packages/core/src/returns-1659.mjs).
POLL_TAX = '“the Tax referred to specifically as ‘Pole-money’—on those above 15 years of age … It is from these Ordinances … that a definite conclusion may be drawn as to the true source of origin of the hitherto called Census Returns.” (R. C. Simington, p. iii)'
NOT_POLL_TAX = '“My own point of view is that the Returns here printed are not Poll Tax Returns” (S. Pender, p. v)'
CAUTION = '“in any use that may be made of these returns for the purpose of estimating the constituent elements of the population as regards countries of origin, the greatest caution, as Dr. Eoin MacNeill has intimated to me … is necessary.” (S. Pender, p. xviii)'
# The cities and towns with a return of their own, which no barony's figure counts.
TOWNS_APART = ['Bandon', 'Dublin city', 'Enniscorthy', 'Kilkenny city', 'Kinsale', 'Mallow', 'New Ross', 'Waterford city', 'Wexford', 'Youghal']
PARISHES_DRAWN = 2422
NO_RETURN = 'Cavan, Galway, Mayo, Tyrone, Wicklow; parts of Cork and Meath'
BLANK = {'barony': 'Blank: no return', 'parish': 'Blank: no return, parish not named, or not matched'}
MEASURES = [
    dict(topic='people-returned-1659', label='People returned about 1659', column='People_per_km2', value='People per km²', unit='density', domain=[0, 60], breaks=[2, 4, 6, 8, 10, 15, 25], note=f'{POLL_TAX} {NOT_POLL_TAX}', words=['population']),
    dict(topic='english-or-scots-1659', label='English or Scots about 1659', column='English_or_Scots_pct', value='English or Scots (%)', unit='percent', domain=[0, 100], breaks=[2, 5, 10, 20, 30, 40, 50], note=CAUTION, words=['english', 'scots', 'irish'],
         numeratorColumn='English_or_Scots', denominator=dict(column='People', label='people')),
]
PLACES = {
    'barony': dict(geography='baronies-all-ireland-ungeneralised', csv='data/census/derived/ireland-1659-barony.csv', joinKey='civ_fid', csvKeyColumn='civ_fid', areaType='Barony', by='barony', table=['County', 'Barony_1659', 'People', 'English_or_Scots', 'Irish', 'Settlers_headed', 'Pages']),
    'parish': dict(geography='civil-parishes-by-province', csv='data/census/derived/ireland-1659-parish-2026-12-26-2.csv', joinKey='area_id', csvKeyColumn='area_id', areaType='Civil parish', by='civil parish', table=['County', 'Parish_1659', 'People', 'English_or_Scots', 'Irish', 'Counted_with', 'Pages'],
                   # Four ids name two parishes in Connacht and Ulster, whose maps tell them apart by area_id. The maps of
                   # Leinster and Munster have only the id, which there is the same as the area_id.
                   parts=[dict(geography='civil-parishes-connacht'), dict(geography='civil-parishes-leinster', joinKey='id'), dict(geography='civil-parishes-munster', joinKey='id'), dict(geography='civil-parishes-ulster')]),
}
COLUMN_LABELS = {'Barony_1659': 'As returned', 'Parish_1659': 'As returned', 'English_or_Scots': 'English or Scots', 'Settlers_headed': 'Headed in the book', 'Counted_with': 'Combined figure'}


def statistics(combined, parishes):
    """The entries. combined: how many of the map's areas share a figure, a kind ("118 of 256"); parishes: how many parishes have a figure."""
    entries = []
    for m in MEASURES:
        for kind, p in PLACES.items():
            key = f"ireland-1659-{m['topic'].removesuffix('-1659')}-{kind}"
            entry = dict(id=key, type='data-entry', name=f"{m['label']} (by {p['by']})", slug=key, category='data-population', description='', valueColumn=m['column'], valueLabel=m['value'], logarithmic=False, tableColumns=p['table'], keywords=['historic', 'data', '1659', 'census of 1659', 'poll tax', p['by'], 'all-island', *m['words']], source=SOURCE, geography=p['geography'], csv=p['csv'], joinKey=p['joinKey'], csvKeyColumn=p['csvKeyColumn'], areaType=p['areaType'], jurisdiction='ireland', provider='Irish Manuscripts Commission', columnLabels={c: COLUMN_LABELS[c] for c in p['table'] if c in COLUMN_LABELS})
            if 'parts' in p:
                entry['parts'] = p['parts']
            entry.update(year=1659, topic=m['topic'], topicLabel=m['label'], theme='population', unit=m['unit'], ramp='viridis', domain=m['domain'], breaks=m['breaks'])
            entry.update({k: m[k] for k in ('numeratorColumn', 'denominator') if k in m})
            entry.update(legendNote=m['note'], noFigureNote=BLANK[kind])
            entry['noteFields'] = [['combined', combined[kind]], *([['notOnMap', ', '.join(TOWNS_APART)]] if kind == 'barony' else [['blank', f'{PARISHES_DRAWN - parishes:,} of {PARISHES_DRAWN:,} parishes'], ['noReturn', NO_RETURN]])]
            entries.append(entry)
    return dict(dataEntries=entries)


slug = lambda county: MODERN.get(county, county.lower())
number = lambda text: int(text) if text not in ('', None) else None


def table(folder, name):
    with open(os.path.join(folder, name), encoding='utf-8', newline='') as f:
        return list(csv.DictReader(f))


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)
    return len(text.encode())


def write_csv(path, header, rows):
    out = io.StringIO()
    w = csv.writer(out, lineterminator='\n')
    w.writerow(header)
    w.writerows([['' if v is None else v for v in row] for row in rows])
    return write(path, out.getvalue())


def pages(text):
    """"3-3" is page 3; "213-215; 215-221" stays two runs."""
    runs = [(r.split('-') * 2)[:2] if '-' not in r else r.split('-') for r in re.split(r'[;,]\s*', text) if r]
    return ', '.join(dict.fromkeys(a if a == b else f'{a}–{b}' for a, b in runs))


def clean_place(text):
    text = re.sub(r'M[¢®©](?=[A-Z a-z])', 'Mc', text)
    return '' if text == '—' else text


def matched_again(joined, returned, areas, path):
    """The joined table with matches.txt applied: a return put with another parish, with several, or with none.

    The second list is the rows with a return that is now with none: what is left of such a parish is not the whole of it.
    """
    lines = [[f.strip() for f in line.split('|')] for line in open(path, encoding='utf-8') if line.strip() and not line.startswith('#')]
    again = {(county, unit, parish): ids for county, unit, parish, ids, _ in lines}
    by_return = {(r['county'], r['barony_unit'], r['parish_1659']): r for r in returned}
    lost = [' | '.join(k) for k in again if k not in by_return]
    if lost or len(again) != len(lines):
        raise SystemExit(f'matches.txt: not a return, or named twice: {lost}')
    parts_of = lambda q: [r for r in by_return.values() if r['county'] == q['County'] and r['barony_unit'] in q['Baronies_1659'].split(' + ') and r['parish_1659'] in q['Parish_1659'].split(' + ') and set(r['civil_parish'].split('|')) & set(q['Geography'].split(' and '))]
    key = lambda r: (r['county'], r['barony_unit'], r['parish_1659'])
    count = lambda rs, c: sum(int(r[c] or 0) for r in rs)
    # The people are the two columns together, as in the joined table: a few places print a third number that does not agree.
    figures = lambda rs: {'People': str(count(rs, 'english_or_scots') + count(rs, 'irish')), 'English_or_Scots': str(count(rs, 'english_or_scots')), 'Irish': str(count(rs, 'irish'))}
    row = lambda q, rs: {**q, **figures(rs), 'Parish_1659': ' + '.join(dict.fromkeys(r['parish_1659'] for r in rs)), 'Baronies_1659': ' + '.join(dict.fromkeys(r['barony_unit'] for r in rs)), 'Pages': ';'.join(r['pages'] for r in rs)}
    out, blank, used = [], [], set()
    for q in joined:
        parts = parts_of(q)
        if not any(key(r) in again for r in parts):
            out.append(q)
            continue
        if figures(parts)['People'] != q['People']:
            raise SystemExit(f"{q['Geography']}: its returns do not add up to {q['People']}")
        stay = [r for r in parts if key(r) not in again]
        if stay:
            out.append(row(q, stay))
        for r in parts:
            ids = again.get(key(r))
            used.add(key(r))
            if ids == 'blank':
                blank.append(q)
            elif ids:
                out.append({**row(q, [r]), 'PARISH': ids, 'Geography': ' and '.join(areas[i][0][1] for i in ids.split(';')), 'Match': 'firm', 'Has_part_only': ''})
    if set(again) - used:
        raise SystemExit(f'matches.txt: not in the joined table: {sorted(set(again) - used)}')
    return out, blank


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument('--tables', required=True)
    a.add_argument('--parishes', required=True)
    a.add_argument('--out', default='.')
    args = a.parse_args()
    here = os.path.dirname(os.path.abspath(__file__))
    read = lambda name: table(args.tables, name)

    rows = {r['id']: r for r in read('places-1659.csv')}
    for r in rows.values():
        r['tituladoes'] = names_as_printed.restore(r['tituladoes'])
        r['place'], r['parish'] = clean_place(r['place']), clean_place(r['parish'])
    names_as_printed.apply(rows, os.path.join(here, 'readings.txt'))
    rows = list(rows.values())

    # The barony or town each place is returned under. Two cities and three Armagh baronies are printed in several parts.
    returns = read('baronies-1659.csv')
    unit_of = {(b['county'], part): b['unit_id'] for b in returns for part in [b['barony_1659'], *b['barony_1659'].split(' + ')]}
    for r in rows:
        r['unit'] = unit_of[r['county'], r['barony_unit']]
    by_unit = {b['unit_id']: b for b in returns}
    printed = {}  # the printed total where the book gives one, else the sum of its places
    for u, b in by_unit.items():
        from_total = bool(b['stated_total'])
        e, i = (number(b['stated_english_or_scots']), number(b['stated_irish'])) if from_total else (number(b['rows_english_or_scots']), number(b['rows_irish']))
        printed[u] = dict(people=(e or 0) + (i or 0), settlers=e or 0, irish=i or 0, basis='printed total' if from_total else 'sum of its places')

    drawn = read('site-table-baronies-1659.csv')
    joined_to = {}  # a return -> the drawn unit it is part of
    for d in drawn:
        joined_to[d['UNIT_1659']] = d['UNIT_1659']
    joined_to.update({'cork/carbery-east': 'cork/kilbrittain', 'carlow/carlow-barony': 'carlow/carlow-borough', 'roscommon/athlone-borough': 'roscommon/athlone'})
    members = collections.defaultdict(list)
    for u in by_unit:
        if u in joined_to:
            members[joined_to[u]].append(u)

    # --- the barony map: each of today's baronies, by its place in the barony map ---
    barony_rows, barony_entry = [], {}
    for d in drawn:
        units = members[d['UNIT_1659']]
        total = {k: sum(printed[u][k] for u in units) for k in ('people', 'settlers', 'irish')}
        if [total['people'], total['settlers'], total['irish']] != [int(d['People']), int(d['English_or_Scots']), int(d['Irish'])]:
            raise SystemExit(f"{d['UNIT_1659']}: {total} is not the joined table's {d['People']}")
        places = sum(number(by_unit[u]['rows_people']) or 0 for u in units)
        modern = [n.title() for n in d['Baronies_today'].split('|')]
        for fid in d['Feature_ids'].split('|'):
            barony_rows.append([int(fid), d['Geography'], d['County'], '; '.join(by_unit[u]['barony_1659'] for u in units), total['people'], total['settlers'], total['irish'], d['Settlers_counted_as'], d['English_or_Scots_pct'], d['People_per_km2'], places, d['Return'], pages(d['Pages'])])
        barony_entry[d['UNIT_1659']] = dict(fids=d['Feature_ids'].split('|'), modern=modern, incomplete=d['Return'] == 'incomplete')
    barony_rows.sort(key=lambda r: r[0])
    size = {}
    base = os.path.join(args.out, 'data/census/derived')
    size['ireland-1659-barony.csv'] = write_csv(f'{base}/ireland-1659-barony.csv', ['civ_fid', 'Geography', 'County', 'Barony_1659', 'People', 'English_or_Scots', 'Irish', 'Settlers_headed', 'English_or_Scots_pct', 'People_per_km2', 'Sum_of_places', 'Return', 'Pages'], barony_rows)

    # --- the parish map: only a firm match, whole ---
    import geopandas
    shapes = geopandas.read_file(args.parishes).to_crs(2157)
    letters = lambda t: re.sub(r'[^a-z]', '', t.lower())
    areas = collections.defaultdict(list)  # a parish's id -> its areas; four ids name two parishes, told apart by name
    for s, km2 in zip(shapes.itertuples(), shapes.area / 1e6):
        areas[str(s.id)].append((str(s.area_id), str(s.name_en), str(s.province_source).lower(), km2))

    def areas_of(pid, wanted):
        found = areas[pid]
        if len({letters(f[1]) for f in found}) > 1:
            found = [f for f in found if letters(f[1]) in wanted]
        if not found:
            raise SystemExit(f'{pid}: none of its parishes is {wanted}')
        return found

    drawn_parishes, blank = matched_again([q for q in read('site-table-parishes-1659.csv') if q['PARISH']], read('parishes-1659.csv'), areas, os.path.join(here, 'matches.txt'))
    named = lambda q: [letters(n) for n in q['Geography'].split(' and ')]
    keys_of = lambda q: sorted({(pid, f[1]) for pid in q['PARISH'].split(';') for f in areas_of(pid, named(q))})
    whole = [q for q in drawn_parishes if q['Match'] == 'firm' and not q['Has_part_only']]
    # A parish another return names only in part, or not for certain, is not whole: its figure would be too small.
    unsure = {k for q in drawn_parishes if q not in whole for k in keys_of(q)}
    given = {i for line in open(os.path.join(here, 'matches.txt'), encoding='utf-8') if line.strip() and not line.startswith('#') for i in line.split('|')[3].strip().split(';')}
    unsure |= {k for q in blank for k in keys_of(q) if k[0] not in given}
    # Returns that share a parish (two parishes counted together in one, a parish in two counties) have one figure.
    group = {}
    for q in whole:
        ks = keys_of(q)
        members_ = {k for k in ks} | {m for k in ks for m in group.get(k, ((), ()))[0]}
        joined = [q] + [r for r in {id(r): r for k in ks for r in group.get(k, ((), ()))[1]}.values()]
        for k in members_:
            group[k] = (members_, joined)
    parish_rows, parish_groups = [], {}
    for ks, qs in {id(g[1]): g for g in group.values()}.values():
        if ks & unsure:
            continue
        qs = sorted(qs, key=lambda q: (q['County'], q['Parish_1659']))
        people, settlers, irish = (sum(int(q[c]) for q in qs) for c in ('People', 'English_or_Scots', 'Irish'))
        shapes_ = sorted({f for pid, name in ks for f in areas[pid] if f[1] == name})
        km2 = sum({f[0]: f[3] for f in shapes_}.values())  # a parish drawn on two provinces' maps is one piece of ground
        today = ' and '.join(sorted({name for _, name in ks}))
        whose = dict(name=' + '.join(dict.fromkeys(q['Parish_1659'] for q in qs)), today=today, figures=[people, settlers, irish], pages=', '.join(dict.fromkeys(pages(q['Pages']) for q in qs)), county=' and '.join(dict.fromkeys(q['County'] for q in qs)), parts=[(q['County'], b, part) for q in qs for b in q['Baronies_1659'].split(' + ') for part in q['Parish_1659'].split(' + ')], areas=[])
        for pid, name in sorted(ks):
            drawn = sorted({(f[0], f[2]) for f in areas[pid] if f[1] == name})
            whose['areas'] += [(province, area if province in ('connacht', 'ulster') else pid) for area, province in drawn]
            for area in sorted({area for area, _ in drawn}):
                parish_rows.append([area, name, whose['county'], whose['name'], people, settlers, irish, round(100 * settlers / people, 1) if people else None, round(people / km2, 1), today if len(ks) > 1 else '', '; '.join(dict.fromkeys(q['Baronies_1659'] for q in qs)), whose['pages'], ', '.join(province.title() for _, province in drawn)])
        parish_groups[tuple(sorted(ks))] = whose  # by the parishes themselves: two of a county can have one name
    parish_rows.sort(key=lambda r: (int(r[0].split('-')[0]), r[0]))
    if len({r[0] for r in parish_rows}) != len(parish_rows):
        raise SystemExit('two figures for one parish')
    size['ireland-1659-parish.csv'] = write_csv(f'{base}/ireland-1659-parish-2026-12-26-2.csv', ['area_id', 'Geography', 'County', 'Parish_1659', 'People', 'English_or_Scots', 'Irish', 'English_or_Scots_pct', 'People_per_km2', 'Counted_with', 'Baronies_1659', 'Pages', 'Province'], parish_rows)

    # --- a file a county, for a place's box ---
    index = dict(counties={}, baronies={}, parishes={p: {} for p in ('connacht', 'leinster', 'munster', 'ulster')}, townlands={'ni': {}, 'roi': {}}, files=[])
    counties = [c['county'] for c in read('counties-1659.csv')]
    surnames = names_as_printed.surnames(read('principal-names-1659.csv'), os.path.join(here, 'surnames.txt'))
    commissioners = names_as_printed.commissioners(read('poll-money-commissioners.csv'), os.path.join(here, 'commissioners.txt'))
    for county in sorted(counties + MISSING):
        file = slug(county)
        at = len(index['files'])
        index['files'].append(file)
        index['counties'][{'offaly': 'OFFALY', 'laois': 'LAOIS'}.get(file, county.upper())] = at
        mine = [r for r in rows if r['county'] == county]
        doc = dict(county=county, returns='none' if county in MISSING else 'part' if county in PART else 'whole')
        units = [u for u in by_unit if by_unit[u]['county'] == county]
        if units:
            doc['total'] = [sum(printed[u][k] for u in units) for k in ('people', 'settlers', 'irish')]
        # baronies and towns, as the book returns them
        doc['units'], unit_at = [], {}
        for u in units:
            b, d = by_unit[u], joined_to.get(u)
            lists = collections.OrderedDict()
            for s in surnames:
                if s['county'] == county and unit_of.get((county, s['barony_unit'])) == u:
                    lists.setdefault(s['list_heading'], []).append([s['name'], int(s['number'])])
            unit_at[u] = len(doc['units'])
            entry = dict(name=b['barony_1659'], heading=b['settler_heading'], figures=[printed[u][k] for k in ('people', 'settlers', 'irish')], pages=pages(b['pages']) if b.get('pages') else '', surnames=[[k, v] for k, v in lists.items()])
            if u in OLD_ENGLISH:
                entry['irish'] = 'Irish and Old English'
            if d:
                entry['today'] = barony_entry[d]['modern']
                if barony_entry[d]['incomplete']:
                    entry['incomplete'] = True
            doc['units'].append(entry)
        for u, d in joined_to.items():
            if u in unit_at:
                for fid in barony_entry[d]['fids']:
                    index['baronies'].setdefault(fid, [at]).append(unit_at[u])
        # parishes that are on the map: one in two counties is in the file of the first
        doc['parishes'], parish_at = [], {}
        for g in parish_groups.values():
            if county not in g['county'].split(' and '):
                continue
            for c, barony, part in g['parts']:
                if c == county:
                    parish_at[barony, part] = len(doc['parishes'])
            for province, key in g['areas']:
                index['parishes'][province].setdefault(key, []).append([at, len(doc['parishes'])])
            doc['parishes'].append({k: g[k] for k in ('name', 'today', 'figures', 'pages')})

        # places: those that are a townland for certain, and those with principal people
        doc['places'], doc['townlands'] = [], {}
        for r in mine:
            firm = r['townland_match'] == 'firm'
            if not firm and not r['tituladoes']:
                continue
            n = len(doc['places'])
            doc['places'].append([r['place'], r['parish'], unit_at[r['unit']], parish_at.get((r['barony_unit'], r['parish']), -1), number(r['people']), number(r['english_or_scots']), number(r['irish']), r['tituladoes'], int(r['page']), r['townland_names'].replace('+', ';').split(';') if firm and re.search('[;+]', r['townland_names']) else 0])
            if firm:
                for t, name in zip(re.split('[;+]', r['townland_ids']), re.split('[;+]', r['townland_names'])):
                    entry = doc['townlands'].setdefault(t, [name])
                    if letters(entry[0]) != letters(name):
                        raise SystemExit(f'{county} townland {t} is both {entry[0]} and {name}')
                    if n not in entry:
                        entry.append(n)
                    side = 'ni' if file in ('antrim', 'armagh', 'down', 'fermanagh', 'londonderry', 'tyrone') else 'roi'
                    was = index['townlands'][side].get(t, at)
                    index['townlands'][side][t] = at if was == at else sorted({at, *([was] if isinstance(was, int) else was)})
        # the two lists of commissioners of the poll money
        lists = collections.OrderedDict()
        for c in commissioners:
            if c['county'] == county:
                area = f"{c['area_type']} {c['area']}".replace(' of of ', ' of ')
                lists.setdefault((c['ordinance'], area, c['page']), []).append(', '.join(x for x in (f"{c['name_as_printed']} {c['rank']}".strip(), c['office']) if x))
        grouped = collections.OrderedDict()
        for (ordinance, area, page), people in lists.items():
            grouped.setdefault(ordinance, collections.OrderedDict()).setdefault(area, [[], []])
            grouped[ordinance][area][0].append(page)
            grouped[ordinance][area][1].extend(people)
        doc['commissioners'] = [[ordinance, [[area, pages(';'.join(f'{p}-{p}' for p in dict.fromkeys(ps))), people] for area, (ps, people) in by.items()]] for ordinance, by in grouped.items()]
        size[f'{file}.json'] = write(os.path.join(args.out, FOLDER, f'{file}.json'), json.dumps(doc, ensure_ascii=False, separators=(',', ':')) + '\n')
    size['index.json'] = write(os.path.join(args.out, FOLDER, 'index.json'), json.dumps(index, ensure_ascii=False, separators=(',', ':')) + '\n')

    shared = [len(b['fids']) for b in barony_entry.values() if len(b['fids']) > 1]
    combined = {'barony': f'{sum(shared)} of {len(barony_rows)} baronies', 'parish': f'{sum(bool(r[9]) for r in parish_rows)} of {len(parish_rows)} parishes'}
    if len(set(by_unit) - set(joined_to)) != len(TOWNS_APART):
        raise SystemExit(f'towns returned apart: {sorted(set(by_unit) - set(joined_to))}')
    size['history-1659.json'] = write(os.path.join(args.out, 'data/database/data-entries/history-1659.json'), json.dumps(statistics(combined, len(parish_rows)), ensure_ascii=False, indent=1) + '\n')

    # --- the full tables, matched or not ---
    out = lambda name, header, body: size.__setitem__(name, write_csv(os.path.join(args.out, FOLDER, name), header, body))
    word = {'firm': 'matched', 'likely': 'unmatched (likely)', 'part': 'unmatched (part of the places only)', 'ambiguous': 'unmatched (several possible)', 'none': 'unmatched', 'no townland name given': 'unmatched (no name printed)'}
    figure_note = lambda r: 'not printed' if not r['people'] and not r['english_or_scots'] and not r['irish'] else 'the printed figures do not add up' if 'do not add up' in r['figures_check'] else ''
    out('places.csv', ['Id', 'County', 'Barony_1659', 'Parish_1659', 'Place', 'People', 'English_or_Scots', 'Irish', 'Settlers_headed', 'Figures_note', 'Principal_people', 'Page', 'Folio', 'Townland_match', 'Townlands', 'Townland_ids', 'Likely_townlands'],
        [[r['id'], r['county'], r['barony_unit'], r['parish'], r['place'], r['people'], r['english_or_scots'], r['irish'], r['settler_heading'], figure_note(r), r['tituladoes'], r['page'], r['folio'], word[r['townland_match']], r['townland_names'] if r['townland_match'] == 'firm' else '', r['townland_ids'] if r['townland_match'] == 'firm' else '', r['townland_names'] if r['townland_match'] != 'firm' else ''] for r in rows])
    out('parishes.csv', ['County', 'Barony_1659', 'Parish_1659', 'Places', 'People', 'English_or_Scots', 'Irish', 'Pages', 'Civil_parish', 'Match'],
        [[y['county'], y['barony_unit'], y['parish_1659'], y['rows'], y['people'], y['english_or_scots'], y['irish'], pages(y['pages']), y['civil_parish'], ('part of the parish' if y['is_part'] else 'matched') if y['match'] == 'firm' else 'unmatched' if y['match'] == 'none' else 'unmatched (likely)'] for y in read('parishes-1659.csv')])
    out('baronies.csv', ['County', 'Barony_1659', 'Barony_today', 'Settlers_headed', 'English_or_Scots', 'Irish', 'Total', 'Figures_from', 'Sum_of_places', 'On_the_map'],
        [[b['county'], b['barony_1659'], b['barony_modern_spelling'], b['settler_heading'], printed[u]['settlers'], printed[u]['irish'], printed[u]['people'], printed[u]['basis'], b['rows_people'], 'yes' if u in joined_to else 'no'] for u, b in by_unit.items()])
    out('surnames.csv', ['County', 'Barony_1659', 'List', 'Name', 'Number', 'Page'], [[s['county'], s['barony_unit'], s['list_heading'], s['name'], s['number'], s['page']] for s in surnames])
    out('commissioners.csv', ['Ordinance', 'Area_type', 'Area', 'County', 'Name', 'Rank', 'Office', 'Page'], [[c['ordinance'], c['area_type'], c['area'], c['county'], c['name_as_printed'], c['rank'], c['office'], c['page']] for c in commissioners])

    report = dict(places=len(rows), people=sum(number(r['people']) or 0 for r in rows), matched_places=sum(r['townland_match'] == 'firm' for r in rows), townlands=sum(len(v) for v in index['townlands'].values()), places_with_names=sum(bool(r['tituladoes']) for r in rows), baronies_on_the_map=len(barony_rows), barony_units=len(drawn), returns=len(returns), parishes_on_the_map=len(parish_rows), parish_figures=len(parish_groups), parish_figures_left_out=len(drawn_parishes) - sum(len(g['parts']) > 0 for g in parish_groups.values()), people_in_drawn_parishes=sum(g['figures'][0] for g in parish_groups.values()), bytes=sum(size.values()), largest=max(size.items(), key=lambda kv: kv[1]))
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
