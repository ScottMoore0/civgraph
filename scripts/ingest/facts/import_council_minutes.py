#!/usr/bin/env python3
"""Load the members, chairmen and secretaries of county councils named in the councils' own minute books, from 1899.

The owner's instruction of 26 Dec 2026 ("Read the council minute books for members, chairs and resignations"; stream w68-minute-books): the
members listed at the first meeting after each election, the chairmen and vice-chairmen, co-options and whose seat they filled, resignations,
deaths and secretaries, read by eye on the page images. Facts only, each cited to the meeting, the volume and the image: no scan, no text.

What the minutes show. A list at a first meeting shows who sat that day. It gives no votes and no date of election, so the tenure has no start:
`startBy` is the first meeting that names the person and `stillInPostOn` the last of an unbroken run of the councils read. `began` is "elected"
only where the minutes say so of the list. A co-option, a chairman's election and a resignation have the date of the meeting. A death has the
date the minutes give; where they give none, the note has the meeting that reported it and there is no end. Until 1925 the chairmen of the
rural district councils sat on the county council by right: they are chairmen of their districts here, not members elected to the county.

Who is joined to whom. A person Civgraph holds is used only where the name and two further facts agree (owner, 23 Dec 2026). Everyone else is
registered from 940001, a run of numbers for each council, so that a council added later moves nobody. The pairs that rest on less are in the
stream's report, not joined here.

Input (outside the repository):
  --rows   the people and tenures the w68-minute-books stream prepared (import.json)

Writes (with --write):
  data/offices/tenures/council-minute-books.json, data/offices/offices.json (its institutions and offices, those of other steps left as they
  are) and data/elections/persons/non-candidate-persons.json (940001 to 944999). A second run writes the same files.

  python scripts/ingest/facts/import_council_minutes.py --rows <import.json> [--write]
"""
import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from import_journal_offices import tenure_id   # noqa: E402
from import_ulster_directories import NONCAND_FILE, OFFICES_FILE, TENURES_DIR, dump, in_place   # noqa: E402
from import_irish_parliament import precision   # noqa: E402

OUT_FILE = os.path.join(TENURES_DIR, 'council-minute-books.json')
REGISTER_FROM, REGISTER_TO = 940001, 944999
TAG = '@w68-minute-books'
DESCRIPTION = (
    'Members, chairmen, vice-chairmen and secretaries of county councils, and chairmen of rural district councils, named in the minute books of the county '
    'councils from 1899. A list of members at a meeting shows who sat, not the votes or the date of election: startBy is the first meeting that names the '
    'person, stillInPostOn the last of an unbroken run of the councils read. '
    'Written by scripts/ingest/facts/import_council_minutes.py (w68-minute-books, owner instruction of 26 Dec 2026).')
# a council of the rows -> its name, its institution on the site, who holds the books, the first number of its people
COUNCILS = {
    'limerick-county': ('Limerick County Council', 'council-limerick-county', 'Limerick Archives', 940001),
    'wicklow': ('Wicklow County Council', 'council-wicklow', 'Wicklow County Archives', 940501),
    'leitrim': ('Leitrim County Council', 'council-leitrim', 'Leitrim County Library', 941001),
    'donegal': ('Donegal County Council', 'council-donegal', 'Donegal County Archives', 941501),
}
SEATS = {'councillor': ('Member of', 'councillor'), 'chair': ('Chairman of', 'council-chair'), 'vice-chair': ('Vice-Chairman of', 'council-vice-chair'),
         'secretary': ('Secretary of', 'official')}
MONTHS = ('January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December')


def citation(council, c):
    """The meeting, the volume and the image the fact was read on (and the page, where the book numbers it)."""
    name, _, holder, _ = COUNCILS[council]
    year, month, day = c['date'].split('-')
    where = f'{c["vol"]}, {"p. " + c["page"] + ", " if c["page"] else ""}image {c["image"]}'
    title = f'Minutes of {name}, {int(day)} {MONTHS[int(month) - 1]} {year}'
    slug = re.sub(r'[^A-Za-z0-9]+', '-', f'{c["vol"]}-{c["image"]}')
    return {'kind': 'official', 'title': f'{title} ({holder}, {where})', 'publisher': holder, 'url': c['url'], **({'page': c['page']} if c['page'] else {}),
            'citation': f'{title}, {where}', 'fact': f'{slug}{TAG}'}


def office_of(oid, districts):
    """(name, institution, kind) of an office id"""
    for stem, (label, kind) in SEATS.items():
        cid = oid[len(stem) + 1:]
        if oid.startswith(stem + '-') and cid in COUNCILS:
            return f'{label} {COUNCILS[cid][0]}', COUNCILS[cid][1], kind
        if oid.startswith(stem + '-') and cid in districts:
            return f'{label} {districts[cid]}', cid, kind
    sys.exit(f'FAIL: no office {oid}')


def numbers(people):
    """key -> person id: the person held, or the next number of his council's run"""
    ids, following = {}, {c: v[3] for c, v in COUNCILS.items()}
    ends = [*sorted(following.values())[1:], REGISTER_TO + 1]
    end_of = dict(zip(sorted(following, key=following.get), ends))
    for p in people:
        if p['id']:
            ids[p['key']] = p['id']
            continue
        council = p['key'].split(':')[0]
        ids[p['key']] = str(following[council])
        following[council] += 1
        if following[council] > end_of[council]:
            sys.exit(f'FAIL: more people than the run of {council} holds')
    return ids


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--rows', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    with open(a.rows, encoding='utf-8') as fh:
        rows = json.load(fh)
    ids = numbers(rows['people'])
    people = {p['key']: p for p in rows['people']}

    taken, others = set(), set()
    for f in sorted(os.listdir(TENURES_DIR)):
        if f.endswith('.json') and f != os.path.basename(OUT_FILE):
            held = json.load(open(os.path.join(TENURES_DIR, f), encoding='utf-8'))['tenures']
            taken |= {t['id'] for t in held}
            others |= {t['officeId'] for t in held}
    tenures = []
    for r in rows['tenures']:
        p = people[r['person']]
        t = {'id': None, 'personId': ids[r['person']], 'officeId': r['office'], 'start': r['start'], 'startPrecision': precision(r['start']), 'end': r['end'],
             'endPrecision': precision(r['end']), 'began': r['began'], 'ended': r['ended'] if r['end'] else None}
        for field, value in (('startBy', r['startBy']), ('stillInPostOn', r['still']), ('note', r['note'])):
            if value:
                t[field] = value
        t['matchedBy'] = f'the person Civgraph holds: {p["how"]}' if p['id'] else 'registered by this step: no person Civgraph holds agrees by name and two further facts'
        t['citations'] = [citation(r['person'].split(':')[0], c) for c in r['cites']]
        t['id'] = tenure_id(t, taken)
        tenures.append(t)
    since = lambda t: t.get('startBy') or t['start']
    tenures.sort(key=lambda t: (t['officeId'], since(t), int(t['personId']), t['id']))

    districts = rows['councils']
    off = json.load(open(OFFICES_FILE, encoding='utf-8'))
    before = {t['officeId'] for t in json.load(open(OUT_FILE, encoding='utf-8'))['tenures']} if os.path.exists(OUT_FILE) else set()
    have = {o['id']: o for o in off['offices']}
    offices, keep = {}, {t['officeId'] for t in tenures}
    for oid in sorted(keep):
        name, inst, kind = office_of(oid, districts)
        if oid in have:   # an office the site has: used as it is, never written over
            if (have[oid]['institution'], have[oid]['kind']) != (inst, kind):
                sys.exit(f'FAIL: {oid} is another office on the site')
            continue
        offices[oid] = {'id': oid, 'name': name, 'institution': inst, 'jurisdiction': 'ireland', 'kind': kind, 'start': None, 'startPrecision': None,
                        'end': None, 'endPrecision': None, 'nameHistory': [], 'citations': []}
    # an office of this step that no tenure uses any more goes; a chairman's office that the site has without a holder stays
    gone = {i for i in before - others - keep if not i.startswith('chair-') or i.endswith('-rural-district-council')}
    off['offices'] = in_place([o for o in off['offices'] if o['id'] not in gone], offices)
    known = {i['id'] for i in off['institutions']}
    off['institutions'] += [{'id': cid, 'name': name, 'kind': 'council', 'jurisdiction': 'ireland'} for cid, name in sorted(districts.items()) if cid not in known]

    persons = {}
    for p in rows['people']:
        if p['id']:
            continue
        own = [t for t in tenures if t['personId'] == ids[p['key']]]
        plain = p['name'][4:] if p['name'].startswith('Sir ') else p['name']
        persons[ids[p['key']]] = {'personId': ids[p['key']], 'key': plain.lower(), 'displayName': plain, 'aliases': list(dict.fromkeys([plain, *p['aliases']])),
                                  'officialPersonIds': [], 'basis': sorted({t['officeId'] for t in own}), 'citations': [min(own, key=since)['citations'][0]]}
    print(f'{len(tenures)} tenures in {len(keep)} offices, {len(districts)} district councils, {len(persons)} persons registered, '
          f'{sum(1 for p in rows["people"] if p["id"])} joined to persons held')
    if not a.write:
        return
    dump(OUT_FILE, {'schemaVersion': 1, 'description': DESCRIPTION, 'tenures': tenures})
    dump(OFFICES_FILE, off)
    nc = json.load(open(NONCAND_FILE, encoding='utf-8'))
    nc['persons'] = in_place([p for p in nc['persons'] if p['personId'] in persons or not REGISTER_FROM <= int(p['personId']) <= REGISTER_TO], persons, 'personId')
    dump(NONCAND_FILE, nc)


if __name__ == '__main__':
    main()
