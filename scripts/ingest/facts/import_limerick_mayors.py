#!/usr/bin/env python3
"""Load the mayors of Limerick, 1842-2008, from Matthew Potter's First Citizens of the Treaty City (2007).

The owner's approval of 23 Dec 2026 ("Extract the facts and data from these in full, and for those appropriate to
bring onto the website, bring them onto the website"; stream w65-potter-boundary). Facts only, each cited to its page:
179 terms as mayor and 2 as deputy mayor, the dates of birth and death of the 113 holders, and an occupation where the
book gives one. No sentence of the book is held.

A holder is joined to a person Civgraph holds only on two facts besides the name (HELD gives them for each); the rest
are registered from 915001, in the book's order. A holder alive when the book was printed has the date of birth it
prints (every one held an office: birth_date_rule.py; owner, 26 Dec 2026), and no occupation: the prepared rows carry none,
and this step stops if they do. A date is written only where the person's page shows none.

Ten terms start on the day the corporation's minutes give for the election, not the book's date (ELECTED; owner, 26 Dec 2026:
a body's own minutes come before a later book). The book's date stays as a note on its citation.

Inputs (outside the repository, prepared from the page images):
  --people   people.csv: name, person_id, born, died, living_in_2007, occupation, page
  --terms    terms.csv: name, office (mayor, deputy), start, end, began, ended, page
Writes (with --write):
  data/offices/tenures/books-limerick-mayors.json, data/offices/offices.json (one institution, two offices),
  data/elections/persons/non-candidate-persons.json (915001-915099), reference-dates.json, reference-occupations.json

A second run writes every file byte for byte.
"""
import argparse
import csv
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
TENURES_DIR = os.path.join(REPO, 'data', 'offices', 'tenures')
OUT_FILE = os.path.join(TENURES_DIR, 'books-limerick-mayors.json')
PERSONS = os.path.join(REPO, 'data', 'elections', 'persons')
NONCAND_FILE = os.path.join(PERSONS, 'non-candidate-persons.json')
DATES_FILE = os.path.join(PERSONS, 'reference-dates.json')
OCC_FILE = os.path.join(PERSONS, 'reference-occupations.json')
OFFICIAL_IDS_FILE = os.path.join(PERSONS, 'official-person-ids.json')
CROSSWALK_FILE = os.path.join(PERSONS, 'official-person-crosswalk.json')
WIKIDATA_FILE = os.path.join(PERSONS, 'wikidata-persons.json')
REGISTER_FROM, REGISTER_TO = 915001, 915099   # this step's block of registered ids (frozen: never reused or moved)
TAG = '@w65-limerick-mayors'
SOURCE = 'potter-2007'
WORK = 'First Citizens of the Treaty City: The Mayors and Mayoralty of Limerick 1197-2007'
AUTHOR = 'Matthew Potter'
PUBLISHER = 'Limerick City Council'
YEAR = 2007
LIST_PAGES = '265-269'
# The ids and names of w64-yearbooks, which files two of these terms from the Irish Almanac.
INSTITUTION = {'id': 'council-limerick-city', 'name': 'Limerick City Council', 'kind': 'council', 'jurisdiction': 'ireland'}
OFFICES = {'mayor': ('mayor-limerick-city', 'Mayor of Limerick', 'mayor'),
           'deputy': ('deputy-mayor-limerick-city', 'Deputy Mayor of Limerick', 'deputy-mayor')}
DESCRIPTION = (
    'The mayors of Limerick from the reformed corporation of 1842 to 2008, one tenure a term, and two deputy or acting mayors of 1921, '
    'from Matthew Potter, First Citizens of the Treaty City (Limerick City Council, 2007), each cited to the page of the holder\'s '
    'entry and checked against the list on pp. 265-269. Ten elections are dated by the corporation\'s minutes. Written by scripts/ingest/facts/import_limerick_mayors.py '
    '(w65-potter-boundary, owner approval of 23 Dec 2026).')
HELD = {   # person id -> two facts the book and Civgraph share, besides the name
    '125022': 'stood for Limerick City in 1852, as a Conservative, as the book says',
    '123783': 'member for Limerick City from 1858 and a Conservative, as the book says',
    '124122': 'stood for Limerick City in 1868 and 1874; the book gives his contest of 1874',
    '138183': 'returned for Ossory at the by-election of February 1886, while mayor, as the book says; Irish Party',
    '123116': 'member for Limerick City, 1888 to 1900, as the book says',
    '123332': 'returned for Limerick City in 1895 while in prison, as the book says',
    '122792': 'member for Limerick City from 1900, of the Irish Party, as the book says',
    '100046': 'Labour TD for Limerick, and Limerick East to 1957, as the book says',
    '179235': 'on the Limerick council to 1960, as an Independent, as the book says',
    '100087': 'Fianna Fail TD for Limerick from 1927 to 1952, as the book says',
    '100140': 'TD for Limerick from 1932, Cumann na nGaedheal and then Fine Gael, as the book says',
    '179237': 'Limerick council, Fianna Fail, as the book says',
    '100789': 'TD for Limerick East, Clann na Poblachta and then Labour, as the book says',
    '101929': 'Fine Gael TD for Limerick East, 1952 to 1961, as the book says',
    '100686': 'Limerick East, Clann na Poblachta and then Independent; senator, as the book says',
    '179715': 'Limerick council, Labour, not returned in 1960, as the book says',
    '131536': 'Limerick council, 1960 to 1974, Fianna Fail, as the book says',
    '132354': 'Limerick council, 1960 to 1967, Labour, as the book says',
    '101106': 'Fianna Fail TD for Limerick East, 1954 to 1968, as the book says',
    '155171': 'Limerick council, 1960 and 1967, Fianna Fail, as the book says',
    '179236': 'elected to the Limerick council in 1960, for the Ratepayers, whose association the book places her in',
    '179239': 'Limerick council, Clann na Poblachta, as the book says',
    '121372': 'Limerick council, 1960 to 1991, Labour, as the book says',
    '130844': 'Limerick council, 1967 to 1974, Fianna Fail, as the book says',
    '118009': 'Limerick council, 1967 to 2004, Fianna Fail, as the book says',
    '121358': 'Limerick council from 1967, Fine Gael, as the book says',
    '118827': 'Limerick council, to 1985, Fianna Fail, as the book says',
    '110118': 'Limerick council, Labour; TD for Limerick East, as the book says',
    '102051': 'Limerick council from 1967, Fine Gael and then Independent, as the book says',
    '131553': 'Limerick council, 1974, Labour, as the book says',
    '120838': 'Limerick council from 1974, Labour; TD for Limerick East, as the book says',
    '121376': 'Limerick council from 1974, Fine Gael, as the book says',
    '130637': 'Limerick council, 1967 to 1985, Fianna Fail, as the book says',
    '130640': 'Limerick council, elected in 1979, Labour, as the book says',
    '158781': 'Limerick council, 1967 to 1985, Fianna Fail, as the book says',
    '131566': 'Limerick council, elected in 1979, Fine Gael, as the book says',
    '121365': 'Limerick council, lost in 1974 and 1979 and elected in 1985, Fine Gael, as the book says',
    '121359': 'Limerick council, elected in 1979 and 1985, Fianna Fail, as the book says',
    '109578': 'Limerick council from 1974; TD for Limerick East, Democratic Socialist and then Labour, as the book says',
    '130699': 'Limerick council, elected in 1979, Fianna Fail, as the book says',
    '100698': 'Limerick council from 1985, Democratic Socialist and then Labour, as the book says',
    '118351': 'Limerick council from 1991, Progressive Democrats and then Fianna Fail, as the book says',
    '117775': 'Limerick council from 1991, Progressive Democrats, as the book says',
    '112383': 'Limerick council, 1985 and 1991, Independent, as the book says',
    '109743': 'Limerick council from 1991, Workers\' Party and then Labour, as the book says',
    '118468': 'Limerick council from 1999, Fianna Fail, as the book says',
    '118001': 'Limerick council from 1999, Fine Gael, as the book says',
    '118014': 'Limerick council from 1999, Fine Gael, as the book says',
    '109611': 'Limerick council from 1999, Labour, as the book says',
    '118012': 'Limerick council from 1985, Fine Gael, as the book says',
}

# (the person, the book's start) -> the day the corporation elected the mayor, by its minutes, and the page: volume, printed page,
# image of the scan. In nine the last mayor was still in office at the meeting, so that term ends the same day; in 1896 the
# last mayor had resigned, and VACATED has the day the council accepted that. Each page was looked at twice.
ELECTED = {
    ('915039', '1896-05-28'): ('1896-06-05', '7', '130', '68R'),
    ('100046', '1928-06'): ('1928-07-07', '14', '4', '342'),
    ('915063', '1950-06'): ('1950-09-30', '21', '249', '689'),
    ('100686', '1955-06'): ('1955-07-04', '23', '382', '167'),
    ('132354', '1960-06'): ('1960-07-08', '25', '479', '530'),
    ('101106', '1961-06'): ('1961-07-01', '26', '75', '461'),
    ('179236', '1963-06'): ('1963-07-01', '28', '59', '479'),
    ('100686', '1967-06'): ('1967-07-08', '32', '58', '770'),
    ('121358', '1971-06'): ('1971-07-05', '36', '62', '681'),
    ('118827', '1972-06'): ('1972-07-03', '38', '85', '13'),
}
VACATED = {('915039', '1896-05-28'): ('1896-05-28', '7', '124', '65R')}
# person id -> the day of death the corporation's minutes give, not the book's, and the page: the day of the meeting, volume, page, image.
DIED = {'915008': ('1876-04-02', '1876-04-13', '4', '619', '313L')}   # the book gives 12 April
MONTHS = 'January February March April May June July August September October November December'.split()


def precision(d):
    return None if not d else {4: 'year', 7: 'month', 10: 'day'}[len(d)]


def load(path):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def dump(path, doc):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


def read_rows(path):
    with open(path, encoding='utf-8-sig', newline='') as fh:
        return list(csv.DictReader(fh))


def display(name):
    """The name without a style or the book's (senior), (junior)."""
    return re.sub(r'\s*\((?:senior|junior)\)', '', re.sub(r'^Sir ', '', name))


def citation(page):
    return {'kind': 'book', 'title': f'{AUTHOR}, {WORK} (Limerick: {PUBLISHER}, {YEAR}), p. {page}', 'publisher': PUBLISHER, 'url': None,
            'page': str(page), 'citation': f'Potter, First Citizens (2007), p. {page}; list, pp. {LIST_PAGES}'}


def in_words(d):
    """1928-07-07 -> 7 July 1928; 1928-06 -> June 1928."""
    y, m, *day = d.split('-')
    return ' '.join([str(int(x)) for x in day] + [MONTHS[int(m) - 1], y])


def minutes_citation(day, volume, page, image):
    """In the form of council-minute-books.json."""
    head = f'Minutes of Limerick Corporation, {in_words(day)}'
    return {'kind': 'official', 'title': f'{head} (Limerick Archives, L/MIN/{volume}, p. {page}, image {image})', 'publisher': 'Limerick Archives',
            'url': 'https://s3-eu-west-1.amazonaws.com/archives.limerick.ie/Digital+Archive/Government+Collections/'
                   f'L.Min+Limerick+City+Council+Minutebooks/L-MIN-{volume}Watermarked.pdf',
            'page': page, 'citation': f'{head}, L/MIN/{volume}, p. {page}, image {image}'}


def elected_by_minutes(rows):
    """Put the minutes' day on the terms of ELECTED and on the end of the term before; each changed row gets its `cites` and the book's dates."""
    left, last = dict(ELECTED), None
    for r in rows:
        r['cites'], r['book'] = [], []
        if r['office'] != 'mayor':
            continue
        key = (r['person'], r['start'])
        if key in left:
            day, *where = left.pop(key)
            r['book'].append(f"the start as {in_words(r['start'])}")
            r['cites'].append(minutes_citation(day, *where))
            if not last or not r['start'].startswith(last['end']):
                sys.exit(f'FAIL: the term before {key} does not end when it starts')
            ended, *where = VACATED.get(key, ELECTED[key])
            last['book'].append(f"the end as {in_words(last['end'])}")
            last['cites'].append(minutes_citation(ended, *where))
            last['end'], r['start'] = ended, day
        last = r
    if left:
        sys.exit(f'FAIL: no such terms in the rows: {sorted(left)}')


def shown_dates():
    """Person id -> the fields whose date the person's page already takes from Wikidata."""
    people = load(CROSSWALK_FILE)['people']
    out = {}
    for pid, link in load(WIKIDATA_FILE)['persons'].items():
        item = people.get(link['qid']) or {}
        out[pid] = {f: item[f] for f in ('born', 'died') if item.get(f)}
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--people', required=True)
    ap.add_argument('--terms', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    from import_journal_offices import tenure_id   # noqa: E402
    from import_ulster_directories import in_place   # noqa: E402
    people, terms = read_rows(a.people), read_rows(a.terms)
    if len(people) != 113 or len(terms) != 181 or {p['person_id'] for p in people if p['person_id']} != set(HELD):
        sys.exit(f'FAIL: the rows are not the 113 holders and 181 terms prepared: {len(people)}, {len(terms)}')
    for p in people:
        if p['living_in_2007'] and (p['died'] or p['occupation']):
            sys.exit(f"FAIL: {p['name']} was alive when the book was printed: only a date of birth may be given")

    ids, fresh = {}, 0
    for p in people:
        if not p['person_id']:
            fresh += 1
        ids[p['name']] = p['person_id'] or str(REGISTER_FROM + fresh - 1)

    for r in terms:
        r['person'] = ids[r['name']]
    terms.sort(key=lambda r: r['start'] or r['end'])
    elected_by_minutes(terms)

    taken = set()
    for f in sorted(os.listdir(TENURES_DIR)):
        if f.endswith('.json') and f != os.path.basename(OUT_FILE):
            taken |= {t['id'] for t in load(os.path.join(TENURES_DIR, f))['tenures']}
    # What another source has added to a term stays (the Irish Almanac's, w64-yearbooks).
    own = {minutes_citation(*row)['title'] for row in [*ELECTED.values(), *VACATED.values()]}
    others = {t['id']: [c for c in t['citations'] if WORK not in c['title'] and c['title'] not in own] for t in load(OUT_FILE)['tenures']} if os.path.exists(OUT_FILE) else {}
    tenures = []
    for r in terms:
        pid = r['person']
        start, end = r['start'] or None, r['end'] or None
        t = {'id': None, 'personId': pid, 'officeId': OFFICES[r['office']][0], 'start': start, 'startPrecision': precision(start),
             'end': end, 'endPrecision': precision(end), 'began': r['began'] or None, 'ended': r['ended'] or None,
             'matchedBy': (f'the person Civgraph holds: {HELD[pid]}' if pid in HELD
                           else 'registered by this step: no person Civgraph holds is this man or woman on two facts besides the name'),
             'citations': [*r['cites'], {**citation(r['page']), **({'note': f"The book gives {' and '.join(r['book'])}"} if r['book'] else {})}]}
        t['id'] = tenure_id(t, taken)
        t['citations'] += others.get(t['id'], [])
        tenures.append(t)
    tenures.sort(key=lambda t: (t['officeId'], t['start'] or t['end'], t['id']))

    off = load(OFFICES_FILE)
    if INSTITUTION['id'] not in {i['id'] for i in off['institutions']}:
        off['institutions'].append(INSTITUTION)
    have = {o['id'] for o in off['offices']}
    for oid, name, kind in OFFICES.values():
        if oid not in have:
            off['offices'].append({'id': oid, 'name': name, 'institution': INSTITUTION['id'], 'jurisdiction': 'ireland', 'kind': kind,
                                   'start': None, 'startPrecision': None, 'end': None, 'endPrecision': None, 'nameHistory': [], 'citations': []})

    persons = []
    for p in people:
        pid = ids[p['name']]
        if pid in HELD:
            continue
        name = display(p['name'])
        entry = {'personId': pid, 'key': name.lower(), 'displayName': name,
                 'aliases': [name] + ([p['name']] if p['name'].startswith('Sir ') else []), 'officialPersonIds': []}
        if p['born']:
            entry['born'] = p['born']
        if p['died']:
            entry['died'] = p['died']
        if p['born'] or p['died']:
            entry['lifeSource'] = 'the cited sources'
        entry['basis'] = sorted({t['officeId'] for t in tenures if t['personId'] == pid})
        entry['citations'] = [citation(p['page'])]
        if pid in DIED:
            entry['died'], *page = DIED[pid]
            entry['citations'].append(minutes_citation(*page))
        persons.append(entry)

    # ---- dates of held persons, where the page shows none (one work per person)
    ref, wikidata = load(DATES_FILE), shown_dates()
    ref['people'] = {k: e for k, e in ref['people'].items() if e['source'] != SOURCE}
    dated, checks, fuller = 0, [], []
    for p in people:
        pid = p['person_id']
        if not pid or not (p['born'] or p['died']):
            continue
        shown = wikidata.get(pid, {})
        other = ref['people'].get(pid, {})
        for f in ('born', 'died'):
            had = shown.get(f) or other.get(f)
            if had and p[f]:
                n = min(len(had), len(p[f]))
                checks.append((had[:n] == p[f][:n], pid, p['name'], f, p[f], had))
        # The book's day extends a year Wikidata gives (Tony Bromell; owner, 23 and 26 Dec 2026: full dates of birth of members and
        # councillors, and the facts of this book).
        longer = {f: shown[f] for f in ('born', 'died') if shown.get(f) and len(p[f]) > len(shown[f]) and p[f].startswith(shown[f] + '-')}
        new = {f: p[f] for f in ('born', 'died') if p[f] and (f in longer or not shown.get(f))}
        if not new or other:
            continue
        fuller += [f'{pid} {f}: {had} -> {p[f]}' for f, had in longer.items()]
        ref['people'][pid] = {'source': SOURCE, 'entry': display(p['name']), **new, 'page': p['page'],
                              'matchedBy': HELD[pid], 'facts': ['limerick-mayors' + TAG],
                              **({'preferOver': {f: f'Wikidata gives {had}' for f, had in longer.items()}} if longer else {})}
        dated += 1
    ref['sources'][SOURCE] = {'title': f'{AUTHOR}, {WORK}', 'publisher': PUBLISHER, 'year': YEAR}
    ref['people'] = dict(sorted(ref['people'].items(), key=lambda kv: int(kv[0])))

    # ---- occupations
    occ = load(OCC_FILE)
    mine = lambda row: (row.get('source') or {}).get('title') == WORK   # noqa: E731
    occ['people'] = {k: rows for k, rows in ((k, [r for r in v if not mine(r)]) for k, v in occ['people'].items()) if rows}
    worked = 0
    for p in people:
        if not p['occupation']:
            continue
        occ['people'].setdefault(ids[p['name']], []).append({'value': p['occupation'], 'source': {'title': WORK, 'author': AUTHOR, 'year': YEAR, 'page': p['page']}})
        worked += 1
    occ['people'] = dict(sorted(occ['people'].items(), key=lambda kv: int(kv[0])))

    print(f'{len(tenures)} tenures, {len(HELD)} held persons, {len(persons)} registered, {dated} date entries, {worked} occupations')
    print('  extended:', '; '.join(fuller) or 'none')
    for ok, pid, name, f, book, had in checks:
        print(f"  {'agrees' if ok else 'DIFFERS'}: {pid} {name}, {f}: the book {book}, held {had}")
    if not a.write:
        return
    dump(OUT_FILE, {'schemaVersion': 1, 'description': DESCRIPTION, 'tenures': tenures})
    dump(OFFICES_FILE, off)
    nc = load(NONCAND_FILE)
    block = {q['personId']: q for q in persons}
    nc['persons'] = in_place([q for q in nc['persons'] if q['personId'] in block or not REGISTER_FROM <= int(q['personId']) <= REGISTER_TO], block, 'personId')
    dump(NONCAND_FILE, nc)
    dump(DATES_FILE, ref)
    dump(OCC_FILE, occ)


if __name__ == '__main__':
    main()
