#!/usr/bin/env python3
"""Load who held office in Ireland, north and south, from six reference books.

The Northern Ireland Yearbook 2003, 2004 and 2008 (all but their council pages, which import_ni_yearbooks.py reads), the
Ulster Year Book 1960-62 and 1973 and the Irish Almanac and Yearbook of Facts 1997, 1998 and 1999: ministers, permanent
secretaries and secretaries general, judges, church leaders, the heads of public bodies, party officers, heads of councils,
and the members of the Assembly's committees, the Civic Forum and the Policing Board. The owner's approvals of 23 Dec 2026
(stream w64-yearbooks). Facts only: no text of the books is held.

The rows are prepared outside the repository, one file for all the books, so a person named in two of them is one person.
A name joins a person Civgraph holds only on two facts besides the name (the joining rule of 23 Dec 2026: a place, a party, an outside id; here also the seat the book prints); an entry with fewer is left out
and listed there. A book shows a person in post on a date Civgraph reads from it (startBy); only a minister's year of
appointment, and an end found as its note says, are dates of the term itself.

Persons no one on Civgraph matches are registered from 910001. The committed register fixes which id is whose: an id is
never moved or used again, and a person missing from the register stops the step (--register adds new ones at the end).

Inputs (outside the repository):
  --rows     books-offices-import.json: institutions, offices, persons and tenures
Reads:       data/facts/books-offices-wording.json, data/facts/books-office-holders-register.json
Writes (with --write):
  data/offices/tenures/books-office-holders.json, data/offices/offices.json,
  data/elections/persons/non-candidate-persons.json (910001-910999)

A second run writes every file byte for byte.
"""
import argparse
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
TENURES_DIR = os.path.join(REPO, 'data', 'offices', 'tenures')
OUT_FILE = os.path.join(TENURES_DIR, 'books-office-holders.json')
NONCAND_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'non-candidate-persons.json')
WORDING_FILE = os.path.join(REPO, 'data', 'facts', 'books-offices-wording.json')
REGISTER_FILE = os.path.join(REPO, 'data', 'facts', 'books-office-holders-register.json')
REGISTER_FROM, REGISTER_TO = 910001, 910999   # this step's block of registered ids
TAG = '@w64-yearbooks'
DESCRIPTION = (
    'Tenures of offices in Ireland, north and south, from the Northern Ireland Yearbook 2003, 2004 and 2008 (all but the '
    'councils), the Ulster Year Book 1960-62 and 1973 and the Irish Almanac and Yearbook of Facts 1997, 1998 and 1999. A '
    'book shows who was in post; only ministers have a year of appointment, and an end only where the note says how it was '
    'found. Written by scripts/ingest/facts/import_books_offices.py (w64-yearbooks, owner approvals of 23 Dec 2026).')
REGISTER_ABOUT = (
    'The ids import_books_offices.py has given to people Civgraph holds only as office holders, by the key of the prepared '
    'rows. Ids are never moved or used again; new people are added at the end (--register).')


def load(path):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def dump(path, doc):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


def fail(message):
    sys.exit('FAIL: ' + message)


def register(persons, add):
    """The id of each person of the rows, from the committed register."""
    ids = load(REGISTER_FILE)['persons'] if os.path.exists(REGISTER_FILE) else {}
    new = [p['key'] for p in persons if p['key'] not in ids]
    if new and not add:
        fail(f'{len(new)} people are not in the register, the first {new[0]!r}: run with --register')
    for key in new:
        ids[key] = str(REGISTER_FROM + len(ids))
    if ids and int(max(ids.values(), key=int)) > REGISTER_TO:
        fail('the block of registered ids is full')
    if new:
        dump(REGISTER_FILE, {'schemaVersion': 1, 'about': REGISTER_ABOUT, 'persons': ids})
    return ids


def citation(c, words, dated):
    fact = c['fact'] + TAG
    note = None if dated or not c.get('edition') else words[f"source_{c['edition']}"]
    out = {k: v for k, v in c.items() if k not in ('edition', 'fact')}
    out['fact'] = fact
    if note:
        out['readerNote'] = note
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--rows', required=True)
    ap.add_argument('--write', action='store_true')
    ap.add_argument('--register', action='store_true', help='add the people the register does not have, at its end')
    a = ap.parse_args()
    rows, words = load(a.rows), load(WORDING_FILE)['texts']
    from import_journal_offices import tenure_id   # noqa: E402
    ids = register(rows['persons'], a.register and a.write)

    off = load(OFFICES_FILE)
    have_i, have_o = {i['id']: i for i in off['institutions']}, {o['id']: o for o in off['offices']}
    added = 0
    for i in rows['institutions']:
        if i['id'] in have_i:
            if have_i[i['id']]['kind'] != i['kind']:
                fail(f"{i['id']} is held as another kind of institution")
            continue
        off['institutions'].append({k: i[k] for k in ('id', 'name', 'kind', 'jurisdiction', 'partyId') if k in i})
        have_i[i['id']] = i
    for o in rows['offices']:
        if o['id'] in have_o:
            if (have_o[o['id']]['institution'], have_o[o['id']]['kind']) != (o['institution'], o['kind']):
                fail(f"{o['id']} is held as another office")
            continue
        if o['institution'] not in have_i:
            fail(f"{o['id']}: no institution {o['institution']}")
        party = {'partyId': o['partyId']} if o.get('partyId') else {}
        off['offices'].append({**{k: o[k] for k in ('id', 'name', 'institution', 'jurisdiction', 'kind')}, **party, 'start': None,
                               'startPrecision': None, 'end': None, 'endPrecision': None, 'nameHistory': [], 'citations': []})
        have_o[o['id']] = o
        added += 1

    taken = set()
    for f in sorted(os.listdir(TENURES_DIR)):
        if f.endswith('.json') and f != os.path.basename(OUT_FILE):
            taken |= {t['id'] for t in load(os.path.join(TENURES_DIR, f))['tenures']}
    tenures = []
    for r in rows['tenures']:
        pid = ids[r['person'][1:]] if r['person'].startswith('+') else r['person']
        if not re.fullmatch(r'[1-9]\d*', pid) or r['officeId'] not in have_o or bool(r.get('start')) == bool(r.get('startBy')):
            fail(f"{r['officeId']}: person {pid!r}, start {r.get('start')!r}, in post by {r.get('startBy')!r}")
        t = {'id': None, 'personId': pid, 'officeId': r['officeId'], 'start': r.get('start'), 'startPrecision': r.get('startPrecision')}
        for k in ('startBy', 'stillInPostOn'):
            if r.get(k):
                t[k] = r[k]
        t.update(end=r.get('end'), endPrecision=r.get('endPrecision'), began=r.get('began'), ended=r.get('ended'))
        # A minister's dates as labels (owner, 24 Dec 2026, the structured-labels table, 70-74): a start the book gives only to the
        # year is the year alone, with no note; an end says what it is from ("End date from: next appointment").
        labels = [words[n] for n in r['notes'] if n != 'start_year']
        if labels:
            t['note'] = ' · '.join(labels)
        t['matchedBy'] = r['matchedBy']
        t['citations'] = [citation(c, words, bool(r.get('start'))) for c in r['citations']]
        t['id'] = tenure_id(t, taken)
        tenures.append(t)
    tenures.sort(key=lambda t: (t['officeId'], t['start'] or t['startBy'], t['id']))

    persons = []
    for p in rows['persons']:
        persons.append({'personId': ids[p['key']], 'key': p['name'].lower(), 'displayName': p['name'], 'aliases': [p['name']] + p['aliases'],
                        'officialPersonIds': [], 'basis': p['basis'], 'citations': [dict(p['citation'], fact=p['citation']['fact'] + TAG)]})
    persons.sort(key=lambda p: int(p['personId']))
    print(f"{len(tenures)} tenures of {len({t['officeId'] for t in tenures})} offices ({added} new), {len(persons)} persons registered")
    if not a.write:
        return
    dump(OUT_FILE, {'schemaVersion': 1, 'description': DESCRIPTION, 'tenures': tenures})
    dump(OFFICES_FILE, off)
    nc = load(NONCAND_FILE)
    nc['persons'] = [p for p in nc['persons'] if not REGISTER_FROM <= int(p['personId']) <= REGISTER_TO] + persons
    dump(NONCAND_FILE, nc)


if __name__ == '__main__':
    main()
