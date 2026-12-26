#!/usr/bin/env python3
"""Load facts of TDs and senators, front benches, council heads and polls from three editions of Nealon's Guide.

Ted Nealon, Nealon's Guide to the 28th Dail & Seanad (1997), and The Irish Times Nealon's Guide to the 29th (Geraldine
Kennedy ed., 2002) and to the 31st Dail & 24th Seanad (Stephen Collins ed., 2011), all Gill & Macmillan. The owner's words
of 23 Dec 2026: "Extract the facts and data from these in full, and for those appropriate to bring onto the website, bring
them onto the website" (stream w65-nealon). Facts only: no text of the books is held.

The rows are prepared outside the repository (each person matched to the held one by constituency or panel, party and Dail
or Seanad). Education, birth place and birth dates are not here: they wait for the owner.

Inputs (outside the repository):
  --rows     nealon-import.json: institutions, offices, tenures, referenceOffices, occupations, relations, polls, citeHeld
Writes (with --write):
  data/offices/offices.json                          the offices and institutions the rows need and Civgraph lacks
  data/offices/tenures/nealon-guides.json            front benches of 1997 and 2002, heads of councils
  data/offices/tenures/*.json                        a citation on the front-bench terms of 1997 held from a yearbook
  data/elections/persons/reference-offices.json      council seats our results do not show, heads of town councils
  data/elections/persons/reference-occupations.json  an occupation where the person has none
  data/elections/persons/reference-relations.json    relatives who are Civgraph persons, filed under both
  data/elections/corrections/nealon-polls.json       total poll and spoiled votes of 49 contests that had none

A term another book shows only as "in post by" a date inside ours, or with the same dates (the same person and office), is
taken over: ours keeps its citations and the other file loses it. A second run writes every file byte for byte.
"""
import argparse
import json
import os
import re
import sys

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
TENURES_DIR = os.path.join(REPO, 'data', 'offices', 'tenures')
OUT_FILE = os.path.join(TENURES_DIR, 'nealon-guides.json')
PERSONS = os.path.join(REPO, 'data', 'elections', 'persons')
POLLS_FILE = os.path.join(REPO, 'data', 'elections', 'corrections', 'nealon-polls.json')
TAG = '@w65-nealon'
BOOKS = {
    1997: ('nealon-28', "Nealon's Guide to the 28th Dáil & Seanad", 'Ted Nealon'),
    2002: ('nealon-29', "The Irish Times Nealon's Guide to the 29th Dáil & Seanad", 'Geraldine Kennedy (ed)'),
    2011: ('nealon-31', "The Irish Times Nealon's Guide to the 31st Dáil & 24th Seanad", 'Stephen Collins (ed)'),
}
PUBLISHER = 'Gill & Macmillan'
# Offices other books brought in first under another id: the rows' id -> the one held.
HELD_AS = {'council-clonmel': 'council-clonmel-borough', 'mayor-clonmel': 'mayor-clonmel-borough',
           'council-drogheda': 'drogheda-corporation', 'mayor-drogheda': 'mayor-drogheda-corporation'}
MATCHED = 'constituency or panel, party, and the Dáil or Seanad'
DESCRIPTION = (
    "Tenures from three editions of Nealon's Guide to the Dáil and Seanad (1997, 2002, 2011): the front benches and junior "
    'spokespersons appointed after the general elections of 1997 and 2002, and the heads of Irish councils who sat in the Dáil or '
    'Seanad. A council year is the pair of years the book prints; a single year is one the book shows the person in post. Facts '
    "only, each cited to its page. Written by scripts/ingest/facts/import_nealon_guides.py (w65-nealon, the owner's words of 23 Dec 2026).")
POLLS_ABOUT = (
    "Total poll and spoiled votes of the 41 contests of the general election of 6 June 1997 and the European elections of 1999 and "
    "2009 in the Republic, which had none, from Nealon's Guides. Each total poll is the spoiled votes and the valid poll Civgraph "
    "holds; the 1997 columns add up to the national totals the book prints (1,806,932 and 17,947). volume is the id in "
    'walker-volumes.json. Written by scripts/ingest/facts/import_nealon_guides.py.')


def load(path):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def dump(path, doc):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


def fail(message):
    sys.exit('FAIL: ' + message)


def fact(year, page):
    return f'{BOOKS[year][0]}-p{page}{TAG}'


def citation(year, page):
    """A tenure's citation (data/schemas/citation.schema.json)."""
    _, title, author = BOOKS[year]
    return {'kind': 'book', 'title': f'{author}, {title} ({year}), p. {page}', 'publisher': PUBLISHER, 'url': None,
            'page': str(page), 'citation': f'{title} ({year}), p. {page}', 'fact': fact(year, page)}


def source(year, page):
    """A reference fact's source (scripts/lib/reference-person-facts.mjs)."""
    _, title, author = BOOKS[year]
    return {'title': title, 'author': author, 'year': year, 'page': str(page), 'fact': fact(year, page)}


def ours(row):
    return str((row.get('source') or {}).get('fact', '')).endswith(TAG)


def precision(date):
    return {4: 'year', 7: 'month', 10: 'day'}[len(date)] if date else None


def file_reference(name, rows, keep):
    """Replace this step's rows of a reference file. keep(held rows of the person, row) says whether to add a row."""
    path = os.path.join(PERSONS, name)
    doc = load(path)
    people = {p: [r for r in held if not ours(r)] for p, held in doc['people'].items()}
    people = {p: held for p, held in people.items() if held}
    added = 0
    for r in rows:
        out = {'value': r['value']}
        if r.get('other'):
            out['person'] = r['other']
        for k in ('start', 'end'):
            if r.get(k):
                out[k] = r[k]
        out['source'] = source(*r['cites'][0])
        if keep(people.get(r['person'], []), out):
            people.setdefault(r['person'], []).append(out)
            added += 1
    doc['people'] = dict(sorted(people.items(), key=lambda kv: int(kv[0])))
    return path, doc, added


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--rows', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    rows = load(a.rows)
    rows['institutions'] = [i for i in rows['institutions'] if i['id'] not in HELD_AS]
    rows['offices'] = [o for o in rows['offices'] if o['id'] not in HELD_AS]
    rows['tenures'] = [{**t, 'office': HELD_AS.get(t['office'], t['office'])} for t in rows['tenures']]
    known = {str(p['personId']) for p in load(os.path.join(PERSONS, 'person_registry.json'))['entities']}
    named = {t['person'] for k in ('tenures', 'referenceOffices', 'occupations', 'relations') for t in rows[k]} | {r['other'] for r in rows['relations']}
    if named - known:
        fail(f'not in the person registry: {sorted(named - known)[:5]}')

    off = load(OFFICES_FILE)
    have_i, have_o = {i['id'] for i in off['institutions']}, {o['id']: o for o in off['offices']}
    off['institutions'] += [i for i in rows['institutions'] if i['id'] not in have_i]
    new = [o for o in rows['offices'] if o['id'] not in have_o]
    for o in rows['offices']:
        held = have_o.get(o['id'])
        if held and (held['institution'], held['kind']) != (o['institution'], o['kind']):
            fail(f"{o['id']} is held as another office")
    off['offices'] += [{**{k: o[k] for k in ('id', 'name', 'institution', 'jurisdiction', 'kind')}, **({'partyId': o['partyId']} if o.get('partyId') else {}),
                        'start': None, 'startPrecision': None, 'end': None, 'endPrecision': None, 'nameHistory': [], 'citations': []} for o in new]
    offices = {o['id'] for o in off['offices']}

    files = {f: load(os.path.join(TENURES_DIR, f)) for f in sorted(os.listdir(TENURES_DIR)) if f.endswith('.json') and f != os.path.basename(OUT_FILE)}
    changed = set()
    # what a term took over on an earlier run
    taken = {t['id']: [c for c in t['citations'] if not str(c.get('fact', '')).endswith(TAG)] for t in load(OUT_FILE)['tenures']} if os.path.exists(OUT_FILE) else {}
    tenures = []
    for r in rows['tenures']:
        if r['office'] not in offices:
            fail(f"no office {r['office']}")
        start, end = r['start'], r['end'] or None
        dated = {'start': None, 'startPrecision': None, 'startBy': start, 'stillInPostOn': start} if r.get('only') else {'start': start, 'startPrecision': precision(start)}
        t = {'id': f"{r['office']}:{r['person']}:{'by-' if r.get('only') else ''}{start}", 'personId': r['person'], 'officeId': r['office'], **dated,
             'end': end, 'endPrecision': precision(end), 'began': 'appointed' if 'spokesperson' in r['office'] else None, 'ended': None,
             'matchedBy': MATCHED, 'citations': [citation(*c) for c in r['cites']]}
        t['citations'] += taken.get(t['id'], [])
        for f, doc in files.items():
            for h in list(doc['tenures']):
                if (h['officeId'], str(h['personId'])) != (r['office'], r['person']):
                    continue
                year = (h.get('startBy') or '')[:4]
                if (end and not h['start'] and start[:4] <= year <= end[:4]) or (not r.get('only') and (h['start'], h['end']) == (start, end)):
                    t['citations'] += [c for c in h['citations'] if c not in t['citations']]
                    doc['tenures'].remove(h)
                    changed.add(f)
                elif h['id'] == t['id']:
                    fail(f"{t['id']} is held in {f}")
        tenures.append(t)
    tenures.sort(key=lambda t: (t['officeId'], t.get('startBy') or t['start'], t['id']))
    if len({t['id'] for t in tenures}) != len(tenures):
        fail('a tenure is listed twice')

    by_id = {t['id']: (f, t) for f, doc in files.items() for t in doc['tenures']}
    cited = 0
    for r in rows['citeHeld']:
        f, t = by_id.get(r['tenure'], (None, None))
        if not t:
            fail(f"no held tenure {r['tenure']}")
        cites = [c for c in t['citations'] if not str(c.get('fact', '')).endswith(TAG)] + [citation(*c) for c in r['cites']]
        if cites != t['citations']:
            t['citations'] = cites
            changed.add(f)
        cited += 1

    seen = lambda held, r: not any(h['value'].lower() == r['value'].lower() and h.get('start') == r.get('start') for h in held)
    refs = [
        file_reference('reference-offices.json', rows['referenceOffices'], seen),
        file_reference('reference-occupations.json', rows['occupations'], lambda held, r: not held),
        file_reference('reference-relations.json', rows['relations'], lambda held, r: not any(str(h['person']) == r['person'] for h in held)),
    ]
    polls = [{'sourceFile': r['sourceFile'], **({'electorate': r['electorate']} if r['electorate'] else {}), 'totalPoll': r['totalPoll'], 'spoilt': r['spoilt'],
              'validPoll': r['validPoll'], 'volume': BOOKS[r['book']][0], 'page': r['page'], 'status': 'fill'} for r in rows['polls']]
    for r in polls:
        if r['totalPoll'] - r['spoilt'] != r['validPoll'] or not re.fullmatch(r'data/elections-source/.+\.json', r['sourceFile']):
            fail(f"{r['sourceFile']}: {r['totalPoll']} is not {r['spoilt']} and {r['validPoll']}")

    print(f"{len(tenures)} tenures of {len({t['officeId'] for t in tenures})} offices ({len(new)} new), {cited} held terms cited; "
          + ', '.join(f'{n} {os.path.basename(p)}' for p, _, n in refs) + f'; {len(polls)} polls')
    if not a.write:
        return
    dump(OUT_FILE, {'schemaVersion': 1, 'description': DESCRIPTION, 'tenures': tenures})
    dump(OFFICES_FILE, off)
    for f in sorted(changed):
        dump(os.path.join(TENURES_DIR, f), files[f])
    for path, doc, _ in refs:
        dump(path, doc)
    dump(POLLS_FILE, {'schemaVersion': 1, 'description': POLLS_ABOUT, 'records': polls})


if __name__ == '__main__':
    main()
