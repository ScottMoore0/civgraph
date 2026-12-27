#!/usr/bin/env python3
"""Load who led Northern Ireland's 26 councils in the Northern Ireland Yearbook 2003, 2004 and 2008.

The owner's approvals of 23 Dec 2026 (stream w64-yearbooks): the mayors, chairmen and their deputies, the council members
the last election did not elect, the chairs and vice-chairs of the council committees (2003 and 2004 editions), and the
chief executives. The other council officers are not decided and are not read. Facts only, no text of the books is held.

A yearbook shows a person in post, never when the term began or ended, so every tenure has only the date it is in post by
(startBy). The books do not date their council pages; the dates are Civgraph's reading, said in the note under each
citation (data/facts/ni-yearbooks-wording.json). The 2003 and 2004 editions make one tenure where they name the same
person in the same post; a chief executive's makes one over all three.

A committee is one office (kind council-committee), its name as printed with the abbreviations of the 2003 edition written
out by the book's own key (p. 218); a tenure of it has the post held (role). Chief executives are registered from 909001,
where no person Civgraph holds is the same man or woman.

Inputs (outside the repository):
  --rows     the prepared rows (yearbooks-import.csv: one a printed fact, the persons matched by council, party and seat)
Writes (with --write):
  data/offices/tenures/ni-yearbooks.json, data/offices/offices.json (2 institutions and the offices the rows need),
  data/elections/persons/non-candidate-persons.json (909001-909099)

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
OUT_FILE = os.path.join(TENURES_DIR, 'ni-yearbooks.json')
NONCAND_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'non-candidate-persons.json')
WORDING_FILE = os.path.join(REPO, 'data', 'facts', 'ni-yearbooks-wording.json')
REGISTER_FROM, REGISTER_TO = 909001, 909099   # this step's block of registered ids (frozen: never reused or moved)
TAG = '@w64-yearbooks'
KINDS = {'head', 'member', 'committee', 'chief-executive'}
INSTITUTIONS = {'council-banbridge': 'Banbridge District Council', 'council-moyle': 'Moyle District Council'}
BY = {'2003': '2002', '2004': '2004', '2008': '2007'}   # edition -> the year its people are in post by
LAST = {'2004': '2003', '2008': '2007'}   # edition -> the year its people were certainly still in post (2003-04 began in 2003)
MEMBER_NOTE = 'used for seats filled by co-option, which are tenures, not elections'   # as on the held councillor offices
DESCRIPTION = (
    'Tenures of offices (Northern Ireland councils, 2002-2007), from the Northern Ireland Yearbook 2003, 2004 and 2008: the '
    'heads of the 26 councils and their deputies, the members the last election did not elect, the chairs and vice-chairs of '
    'their committees (2003 and 2004 editions) and their chief executives. The books show who was in post and give no start '
    'or end, so none is given. Written by scripts/ingest/facts/import_ni_yearbooks.py (w64-yearbooks, owner approvals of 23 '
    'Dec 2026).')
# In order from 909001: council, name. A name printed two ways is one person of one council and post.
REGISTER = [
    ('Antrim', 'Samuel Magee'), ('Antrim', 'David McCammick'), ('Ards', 'David Fallows'), ('Ards', 'Ashley Boreland'),
    ('Armagh', 'Victor Brownlees'), ('Armagh', 'John Briggs'), ('Ballymena', 'Mervyn Rankin'), ('Ballymoney', 'John Dempsey'),
    ('Banbridge', 'Robert Gilmore'), ('Banbridge', 'Liam Hannaway'), ('Belfast', 'Peter McNaney'), ('Carrickfergus', 'Alan Cardwell'),
    ('Castlereagh', 'Adrian Donaldson'), ('Coleraine', 'Wavell Moore'), ('Coleraine', 'Desi Wreath'), ('Cookstown', 'Michael McGuckin'),
    ('Craigavon', 'Trevor Reaney'), ('Craigavon', 'Francis Rock'), ('Derry', 'Cathal Logue'), ('Derry', 'Anthony McGurk'),
    ('Down', 'John McGrillen'), ('Dungannon and South Tyrone', 'William Beattie'), ('Larne', 'Colm McGarry'), ('Larne', 'Geraldine McGahey'),
    ('Limavady', 'John Stevenson'), ('Limavady', 'Liam Flanagan'), ('Lisburn', 'Norman Davidson'), ('Magherafelt', 'John McLaughlin'),
    ('Moyle', 'Richard Lewis'), ('Newry and Mourne', 'Thomas McCall'), ('Newtownabbey', 'Norman Dunn'), ('North Down', 'Trevor Polley'),
    ('Omagh', 'Daniel McSorley'), ('Strabane', 'Philip Faithful'),
]
NOT_JOINED = {   # namesakes Civgraph holds, and why the chief executive is not joined to them
    'William Beattie': 'not 96686, a councillor in these years, nor 104775 (1929)',
    'John Stevenson': 'not joined to 57620 (Fermanagh and South Tyrone, 2010) or 106002 (2014): no source says they are one man',
    'John McLaughlin': 'the men of the name Civgraph holds stood in the Republic or before 1960',
}


def dump(path, doc):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


def fail(message):
    sys.exit('FAIL: ' + message)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--rows', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    with open(a.rows, encoding='utf-8-sig', newline='') as fh:
        rows = list(csv.DictReader(fh))
    with open(WORDING_FILE, encoding='utf-8') as fh:
        words = json.load(fh)['texts']
    from import_journal_offices import tenure_id   # noqa: E402
    ids = {who: str(REGISTER_FROM + i) for i, who in enumerate(REGISTER)}
    unread = {r['kind'] for r in rows} - KINDS
    if unread:
        fail(f'rows of a kind this step does not read: {sorted(unread)}')
    named = {(r['council'], r['person']) for r in rows if r['kind'] == 'chief-executive'}
    if named != set(ids):
        fail(f'the chief executives are not those registered: {sorted(named ^ set(ids))}')

    taken = set()
    for f in sorted(os.listdir(TENURES_DIR)):
        if f.endswith('.json') and f != os.path.basename(OUT_FILE):
            with open(os.path.join(TENURES_DIR, f), encoding='utf-8') as fh:
                taken |= {t['id'] for t in json.load(fh)['tenures']}
    offices, groups = {}, {}
    for r in rows:
        pid = ids[(r['council'], r['person'])] if r['kind'] == 'chief-executive' else r['person_id']
        if not re.fullmatch(r'[1-9]\d*', pid) or r['edition'] not in BY or bool(r['role']) != (r['kind'] == 'committee'):
            fail(f"{r['fact']}: person {pid!r}, edition {r['edition']!r}, role {r['role']!r}")
        offices.setdefault(r['office_id'], r)
        # one tenure for the same person in the same post in the 2003 and 2004 editions, a year apart; a council
        # changes its head every year, so the 2008 edition begins another, but a chief executive is one appointment
        groups.setdefault((r['office_id'], pid, r['role'], r['edition'] == '2008' and r['kind'] != 'chief-executive'), []).append(r)
    tenures = []
    for (oid, pid, role, _), own in groups.items():
        own.sort(key=lambda r: r['edition'])
        first = own[0]
        if len({r['edition'] for r in own}) != len(own):
            fail(f'{oid}: {pid} is named twice in one edition')
        t = {'id': None, 'personId': pid, 'officeId': oid, 'start': None, 'startPrecision': None, 'startBy': BY[first['edition']]}
        if len(own) > 1:
            t['stillInPostOn'] = LAST[own[-1]['edition']]
        t.update(end=None, endPrecision=None)
        if role:
            t['role'] = role
        t.update(began='acting' if first['acting'] else None, ended=None)
        if first['kind'] == 'member':
            # As labels (owner, 24 Dec 2026, the structured-labels table, 62).
            t['note'] = ' · '.join([words['member_area'].format(area=first['area']), words['member_election'].format(year=first['election']), words['member_seated']])
        if first['kind'] == 'chief-executive':
            t['matchedBy'] = 'registered by this step: ' + NOT_JOINED.get(first['person'], 'no person Civgraph holds has this name')
        elif first['kind'] == 'member':
            t['matchedBy'] = f"council, party and electoral area: {first['evidence']}; the seat is that of {first['vacancy']}"
        else:
            t['matchedBy'] = first['evidence']
        t['citations'] = [{'kind': 'book', 'title': f"Northern Ireland Yearbook {r['edition']}, p. {r['page']}", 'publisher': 'bmf Publishing', 'url': None,
                           'page': r['page'], 'citation': f"Northern Ireland Yearbook {r['edition']}, p. {r['page']}", 'fact': r['fact'] + TAG,
                           'readerNote': words[f"source_note_{r['edition']}"]} for r in own]
        t['id'] = tenure_id(t, taken)
        tenures.append(t)
    tenures.sort(key=lambda t: (t['officeId'], t['startBy'], t['id']))

    with open(OFFICES_FILE, encoding='utf-8') as fh:
        off = json.load(fh)
    have = {i['id'] for i in off['institutions']}
    for iid, name in INSTITUTIONS.items():
        if iid not in have:
            off['institutions'].append({'id': iid, 'name': name, 'kind': 'council', 'jurisdiction': 'northern-ireland'})
    have = {o['id']: o for o in off['offices']}
    for oid in sorted(offices):
        r = offices[oid]
        if oid in have:
            if have[oid]['institution'] != r['institution'] or have[oid]['kind'] != r['office_kind']:
                fail(f'{oid} is held as another office')
            continue
        o = {'id': oid, 'name': r['office_name'], 'institution': r['institution'], 'jurisdiction': 'northern-ireland', 'kind': r['office_kind'],
             'start': None, 'startPrecision': None, 'end': None, 'endPrecision': None, 'nameHistory': []}
        if r['kind'] == 'member':
            o['note'] = MEMBER_NOTE
        off['offices'].append(dict(o, citations=[]))

    persons = []
    for (council, name), pid in ids.items():
        own = [t for t in tenures if t['personId'] == pid]
        printed = sorted({re.sub(r', MBE$| MBE$', '', r['name_as_printed']) for r in rows if r['kind'] == 'chief-executive' and (r['council'], r['person']) == (council, name)} - {name})
        cite = {k: v for k, v in own[0]['citations'][0].items() if k != 'readerNote'}
        persons.append({'personId': pid, 'key': name.lower(), 'displayName': name, 'aliases': [name] + printed, 'officialPersonIds': [],
                        'basis': sorted({t['officeId'] for t in own}), 'citations': [cite]})
    kinds = {k: sum(offices[t['officeId']]['kind'] == k for t in tenures) for k in sorted(KINDS)}
    print(f'{kinds}; {len(rows)} rows: {len(tenures)} tenures, {len(offices)} offices ({len(set(offices) - set(have))} new), {len(persons)} persons registered')
    if not a.write:
        return
    dump(OUT_FILE, {'schemaVersion': 1, 'description': DESCRIPTION, 'tenures': tenures})
    dump(OFFICES_FILE, off)
    with open(NONCAND_FILE, encoding='utf-8') as fh:
        nc = json.load(fh)
    nc['persons'] = [p for p in nc['persons'] if not REGISTER_FROM <= int(p['personId']) <= REGISTER_TO] + persons
    dump(NONCAND_FILE, nc)


if __name__ == '__main__':
    main()
