#!/usr/bin/env python3
"""Load the members, chairmen and secretaries of councils named in the councils' own minute books, from 1661 (most from 1899).

The owner's instruction of 26 Dec 2026 ("Read the council minute books for members, chairs and resignations"; stream w68-minute-books): the
members listed at the first meeting after each election, the chairmen and vice-chairmen, co-options and whose seat they filled, resignations,
deaths and secretaries, read by eye on the page images. Facts only, each cited to the meeting, the volume and the image: no scan, no text.

What the minutes show. A list at a first meeting shows who sat that day. It gives no votes and no date of election, so the tenure has no start:
`startBy` is the first meeting that names the person and `stillInPostOn` the last of an unbroken run of the councils read. `began` is "elected"
only where the minutes say so of the list. A co-option, a chairman's election and a resignation have the date of the meeting. A death has the
date the minutes give; where they give none, the note has the meeting that reported it and there is no end. The books of Limerick Corporation
for 1841 to 1898 report every November election and most by-elections, with the day of the poll: there a term starts on that day and ends on the
day the member's seat was filled again (a councillor sat three years before 1853 and four after, an alderman six), or, for the last members, when
the council of 1899 took over. The books of Drogheda Corporation for 1842 to 1898 are read in the same way; they leave out the November
elections of fourteen years, and a member first or last seen beside one of those has no date of election or of leaving. Until 1925 the chairmen of the
rural district councils sat on the county council by right: they are chairmen of their districts here, not members elected to the county.

Who is joined to whom. A person Civgraph holds is used only where the name and two further facts agree (owner, 23 Dec 2026). Everyone else is
registered from 940001, a run of numbers for each council, so that a council added later moves nobody. The pairs that rest on less are in the
stream's report, not joined here.

A person of the yearly directories (import_council_directories.py, data/offices/tenures/council-directories.json) may be shown here in the same
post at the same time. That is one term, not two: the minutes' dates, note and citations are added to the directories' term, in that step's
file. The directories step writes its file anew, so this step is run again after it. The chairmen and the county and city managers of the
directory of 1981 and the Who's Who of 1973 (data/offices/tenures/directory-1981-whos-who-1973.json) are treated in the same way; the managers'
offices, chief-executive-council-*, are the ones the site has, and none is made here.

Input (outside the repository):
  --rows   the people and tenures the w68-minute-books stream prepared (import.json)

Writes (with --write):
  data/offices/tenures/council-minute-books.json, data/offices/offices.json (its institutions and offices, those of other steps left as they
  are), data/offices/tenures/council-directories.json (the terms both sources show) and
  data/elections/persons/non-candidate-persons.json (940001 to 944999). A second run writes the same files.

  python scripts/ingest/facts/import_council_minutes.py --rows <import.json> [--write]
"""
import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from import_journal_offices import known_end, merge_into, tenure_id   # noqa: E402
from import_ulster_directories import OFFICES_FILE, TENURES_DIR, dump, in_place   # noqa: E402
from council_facts import DIRECTORIES_FILE, candidacies, current_ids, held_elsewhere, matched_by, offices_before, registered, undated_office, write_step   # noqa: E402
from import_irish_parliament import precision   # noqa: E402

OUT_FILE = os.path.join(TENURES_DIR, 'council-minute-books.json')
DIRECTORY_1981_FILE = os.path.join(TENURES_DIR, 'directory-1981-whos-who-1973.json')
MANAGER = 'chief-executive-council-'   # the start of the ids of the county and city managers' offices
REGISTER_FROM, REGISTER_TO = 940001, 944999
TAG = '@w68-minute-books'
DESCRIPTION = (
    'Members, mayors, chairmen, vice-chairmen, secretaries or clerks, county managers and Finance Committee chairmen of county, town and rural district councils named in the '
    'councils\' own minute books, from 1899, and of Limerick Corporation, Drogheda Corporation and Ballinasloe Town Commissioners from the 1840s, with the portreeves, recorders and town clerks of Ardee Corporation from 1661 and the commissioner who replaced Leitrim County Council in 1923. A list of members at a meeting shows who sat, not the votes or the date of election: startBy is the first meeting that names the '
    'person, stillInPostOn the last of an unbroken run of the councils read. '
    'Written by scripts/ingest/facts/import_council_minutes.py (w68-minute-books, owner instruction of 26 Dec 2026).')
# a council of the rows (a town's is the site's id of it) -> its name, its institution on the site, who holds the books, the first number of its people
COUNCILS = {
    'limerick-county': ('Limerick County Council', 'council-limerick-county', 'Limerick Archives', 940001),
    'wicklow': ('Wicklow County Council', 'council-wicklow', 'Wicklow County Archives', 940501),
    'leitrim': ('Leitrim County Council', 'council-leitrim', 'Leitrim County Library', 941001),
    'donegal': ('Donegal County Council', 'council-donegal', 'Donegal County Archives', 941501),
    'galway-county': ('Galway County Council', 'council-galway-county', 'Galway County Council Archives', 942001),
    'loughrea-town-commissioners': ('Loughrea Town Commissioners', 'loughrea-town-commissioners', 'Galway County Council Archives', 942401),
    'tuam-town-commissioners': ('Tuam Town Commissioners', 'council-tuam-town-commissioners', 'Galway County Council Archives', 942501),
    'louth': ('Louth County Council', 'council-louth', 'Louth County Archives', 943001),
    'dundalk-urban-district-council': ('Dundalk Urban District Council', 'dundalk-urban-district-council', 'Louth County Archives', 943501),
    'dundalk-town-commissioners': ('Dundalk Town Commissioners', 'dundalk-town-commissioners', 'Louth County Archives', 943701),
    'ardee-town-commissioners': ('Ardee Town Commissioners', 'ardee-town-commissioners', 'Louth County Archives', 943801),
    'inishowen-rural-district-council': ('Inishowen Rural District Council', 'inishowen-rural-district-council', 'Donegal County Archives', 943900),
    'ardee-corporation': ('Ardee Corporation', 'ardee-corporation', 'Louth County Archives', 943970),
    'drogheda-corporation': ('Drogheda Corporation', 'drogheda-corporation', 'Louth County Archives', 944001),
    'limerick-corporation': ('Limerick Corporation', 'limerick-corporation', 'Limerick Archives', 944201),
    'wicklow-udc': ('Wicklow Urban District Council', 'council-wicklow-udc', 'Wicklow County Archives', 941401),
    'bray-udc': ('Bray Urban District Council', 'council-bray-udc', 'Wicklow County Archives', 944660),
    'ballinasloe-no-1-rural-district-council': ('Ballinasloe No. 1 Rural District Council', 'ballinasloe-no-1-rural-district-council', 'Galway County Council Archives', 944701),
    'ballinasloe-no-2-rural-district-council': ('Ballinasloe No. 2 Rural District Council', 'ballinasloe-no-2-rural-district-council', 'Galway County Council Archives', 944791),
    'ballinasloe-town-commissioners': ('Ballinasloe Town Commissioners', 'ballinasloe-town-commissioners', 'Galway County Council Archives', 944821),
    'ardee-rural-district-council': ('Ardee Rural District Council', 'ardee-rural-district-council', 'Louth County Archives', 944930),
    'drogheda-rural-district-council': ('Drogheda Rural District Council', 'drogheda-rural-district-council', 'Louth County Archives', 944960),
}
BOOKS = {'ardee-rural-district-council': 'Ardee No. 1 Rural District Council'}   # the name on the books, where the site's is shorter
COMMITTEE_BOOKS = {'GC/3/': 'the Finance Committee of Galway County Council', 'LCC_MB_6_': 'the Executive Committee of Louth County Council'}   # the volumes of a committee's own minutes, by the start of their numbers
SECOND_RUN = {'drogheda-corporation': 944601, 'ardee-corporation': 942901}   # a council whose people outgrow the run above goes on from here
SEATS = {'councillor': ('Member of', 'councillor'), 'chair': ('Chairman of', 'council-chair'), 'vice-chair': ('Vice-Chairman of', 'council-vice-chair'),
         'secretary': ('Secretary of', 'official'), 'town-clerk': ('Town Clerk,', 'official'), 'clerk': ('Clerk,', 'official'),
         'mayor': ('Mayor of', 'mayor'), 'alderman': ('Alderman of', 'councillor'),
         'portreeve': ('Portreeve of', 'mayor'), 'recorder': ('Recorder of', 'judge'), 'commissioner': ('Commissioner in place of', 'commissioner')}
# the offices of a council's committee, by the start of their ids: the names Scott approved on 28 Dec 2026
COMMITTEES = {'finance-committee-chair': ('Chairman of the Finance Committee', 'chair'), 'finance-committee-member': ('Member of the Finance Committee', 'member')}
MONTHS = ('January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December')


def citation(council, c):
    """The meeting, the volume and the image the fact was read on (and the page, where the book numbers it)."""
    name, _, holder, _ = COUNCILS[council]
    year, month, day = c['date'].split('-')
    where = f'{c["vol"]}, {"p. " + c["page"] + ", " if c["page"] else ""}image {c["image"]}'
    when = c.get('when') or f'{int(day)} {MONTHS[int(month) - 1]} {year}'   # `when`: a meeting whose own date is not in the book
    book = next((v for k, v in COMMITTEE_BOOKS.items() if c['vol'].startswith(k)), BOOKS.get(council, name))
    title = f'Minutes of {book}, {when}'
    slug = re.sub(r'[^A-Za-z0-9]+', '-', f'{c["vol"]}-{c["image"]}')
    # The page field takes a number or a range (data/schemas/citation.schema.json): of "257 (a)" it is 257, and the title keeps the rest.
    leaf = re.match(r'[0-9ivxlc]+([-–][0-9ivxlc]+)?(?![\w])', c['page'] or '')
    return {'kind': 'official', 'title': f'{title} ({holder}, {where})', 'publisher': holder, 'url': c['url'], **({'page': leaf[0]} if leaf else {}),
            'citation': f'{title}, {where}', 'fact': f'{slug}{TAG}'}


def office_of(oid, districts):
    """(name, institution, kind) of an office id"""
    for stem, (label, kind) in COMMITTEES.items():
        cid = oid[len(stem) + 1:]
        if oid.startswith(stem + '-') and cid in COUNCILS:
            return f'{label} ({COUNCILS[cid][0]})', COUNCILS[cid][1], kind
    for stem, (label, kind) in SEATS.items():
        cid = oid[len(stem) + 1:]
        if oid.startswith(stem + '-') and cid in COUNCILS:
            return f'{label} {COUNCILS[cid][0]}', COUNCILS[cid][1], kind
        if oid.startswith(stem + '-') and cid in districts:
            return f'{label} {districts[cid]}', cid, kind
    sys.exit(f'FAIL: no office {oid}')


# The members for the Galway area elected on 26 June 1934 stand in its contest (ireland-local/1934-06-26/galway.json), made from the same
# minutes: once the person registry holds the candidate, his terms take the candidate's number (coordinator, 26 December 2026).
ELECTED = {f'galway-county:{name}': f'{candidate or name}||Galway County Council 1934' for name, candidate in {
    'M. A. Ashe': '', 'Patrick Concannon': '', 'Martin J. Cooke': '', 'T. Flanagan': '', 'Patrick Fury': '', 'Michael Newell': '',
    'Martin McDonagh (1934)': 'Martin McDonogh', 'T. C. McDonagh (1934)': 'T. C. McDonogh'}.items()}


def numbers(people):
    """key -> person id: the person held, by the number he has now, the candidate he is (ELECTED), or the next number of his council's run"""
    current, stood = current_ids(), candidacies()
    ids, following = {}, {c: v[3] for c, v in COUNCILS.items()}
    starts = sorted([*following.values(), *SECOND_RUN.values(), REGISTER_TO + 1])
    end_of = dict(zip(starts, starts[1:]))
    end = {c: end_of[start] for c, start in following.items()}
    for p in people:
        if p['id']:
            ids[p['key']] = current(p['id'])
            following[p['key'].split(':')[0]] += bool(p.get('reserved'))   # registered once, since joined to a person held: the number stays his, unused
            continue
        council = p['key'].split(':')[0]
        second = SECOND_RUN.get(council)
        if second and following[council] == end[council] != end_of[second]:
            following[council], end[council] = second, end_of[second]
        if following[council] >= end[council]:
            sys.exit(f'FAIL: more people than {council} has numbers for')
        ids[p['key']] = str(following[council])
        following[council] += 1
        if ELECTED.get(p['key']) in stood:   # the number stays his, unused, so no other person's moves
            p['id'] = ids[p['key']] = current(stood[ELECTED[p['key']]])
            p['how'] = 'the council, the area and the election of 26 June 1934, in the same minutes'
    return ids


def years(t):
    """The first and the last year a term is shown; a member whose death was reported to the council sat until about then."""
    dead = re.search(r'Reported dead: [^;]*(\d{4})', t.get('note') or '')
    return int((t.get('startBy') or t['start'])[:4]), int(dead[1] if dead else known_end(t)[:4])


def one_term(h, seen, t):
    """The directories and the minutes show the man in the same post at the same time, or in one year and the next: the directories are printed
    late in the year before the one they are named for. `seen` is the directories' own years; a term already added to is known by the citations."""
    if (h['personId'], h['officeId']) != (t['personId'], t['officeId']):
        return False
    if any(c['fact'].endswith(TAG) for c in h['citations']):
        return any(c in h['citations'] for c in t['citations'])
    t0, t1 = years(t)
    apart = 2 if h['officeId'].startswith('town-clerk-') else 1   # one clerk at a time, and named in the books only now and then
    return seen[0] <= t1 + apart and t0 <= seen[1] + apart


def nearer(h, t, tenures):
    """Another term of the man in this post was running in the very year the directories name; this one only ran in the year beside it."""
    at = years(h)[1]
    runs = lambda x: years(x)[0] <= at <= years(x)[1]
    return not runs(t) and any(runs(x) for x in tenures if (x['personId'], x['officeId']) == (t['personId'], t['officeId']))


def add_to_directories(tenures, file):
    """The terms the directories of a file do not have. The others are added to the directories' own, whose document is returned with them."""
    doc = json.load(open(file, encoding='utf-8'))
    pairs = []
    for t in tenures:
        same = [h for h in doc['tenures'] if one_term(h, years(h), t) and not nearer(h, t, tenures)]
        first = next((x for h, x in pairs if same and h is same[0]), None)
        if len(same) == 1 and first and first['end'] and years(same[0])[1] <= int(first['end'][:4]) and (t.get('startBy') or t['start'])[:4] >= first['end'][:4]:
            continue   # he left, and came back later: the directories' year is that of his first term
        if len(same) > 1 or same and any(h is same[0] for h, _ in pairs):
            sys.exit(f'FAIL: which term of the directories is {t["officeId"]} {t["personId"]} {years(t)}?')
        pairs += [(same[0], t)] if same else []
    for h, t in pairs:
        note, how, last = t.pop('note', None), t['matchedBy'], h.get('stillInPostOn') or h.get('startBy') or ''
        dead = re.search(r'Reported dead: [^;]*(\d{4})', note or '')
        if t['start'] and h.get('startBy') and t['start'].startswith(h['startBy']):   # by 1884, and from 1 January 1884
            h['startBy'] = t['start']
        merge_into(h, t)
        for k, how_k in (('start', 'began'), ('end', 'ended')):   # the directories print the year, the minutes the day
            if h[k] and t[k] and h[f'{k}Precision'] == 'year' and t[k].startswith(h[k]):
                h[k], h[f'{k}Precision'], h[how_k] = t[k], t[f'{k}Precision'], t[how_k]
        if not h['end'] and (h.get('stillInPostOn') or h.get('startBy') or h['start'])[:4] < last[:4] <= (dead[1] if dead else last)[:4]:   # the directories show him later than the minutes read, and not after his death was reported: the book was in print by then
            h['stillInPostOn'] = last
        elif dead and (h.get('stillInPostOn') or '')[:4] > dead[1]:   # the directories went on printing him: the last of them that is not after his death was reported
            h['stillInPostOn'] = max([t.get('stillInPostOn') or ''] + [y for c in h['citations'] for y in re.findall(r', (\d{4}) \(', c['title']) if y <= dead[1] and not c['fact'].endswith(TAG)])
        if note and h.get('note'):   # the ward the directories give already
            note = '; '.join(n for n in note.split('; ') if n != f'Elected for: {h["note"].split("; ")[0]}')
        if note and note not in (h.get('note') or ''):
            h['note'] = f'{h["note"]}; {note}' if h.get('note') else note
        if how not in h['matchedBy']:
            h['matchedBy'] = f'{h["matchedBy"]}; in the minutes, {how}'
        h.update({k: h.pop(k) for k in ('matchedBy', 'citations')})   # the two last, as in every term
    return [t for t in tenures if not any(t is x for _, x in pairs)], doc


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--rows', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    with open(a.rows, encoding='utf-8') as fh:
        rows = json.load(fh)
    ids = numbers(rows['people'])
    people = {p['key']: p for p in rows['people']}

    taken, others = held_elsewhere(OUT_FILE)
    tenures = []
    for r in rows['tenures']:
        p = people[r['person']]
        t = {'id': None, 'personId': ids[r['person']], 'officeId': r['office'], 'start': r['start'], 'startPrecision': precision(r['start']), 'end': r['end'],
             'endPrecision': precision(r['end']), 'began': r['began'], 'ended': r['ended'] if r['end'] else None}
        for field, value in (('startBy', r['startBy']), ('stillInPostOn', r['still']), ('note', r['note'])):
            if value:
                t[field] = value
        if p.get('same'):   # this step registered him under an earlier key: one man in lists apart, as the directories' importer says it
            t['matchedBy'] = matched_by({**p, 'id': None}) + f'; one man in lists apart: {p["same"]}'
        else:
            t['matchedBy'] = matched_by({**p, 'how': r.get('how') or p['how']})
        t['citations'] = [citation(c.get('council') or r.get('council') or r['person'].split(':')[0], c) for c in r['cites']]
        tenures.append(t)
    shown = len(tenures)
    tenures, directories = add_to_directories(tenures, DIRECTORIES_FILE)
    tenures, directory_1981 = add_to_directories(tenures, DIRECTORY_1981_FILE)
    for t in tenures:
        t['id'] = tenure_id(t, taken)
    since = lambda t: t.get('startBy') or t['start']
    tenures.sort(key=lambda t: (t['officeId'], since(t), int(t['personId']), t['id']))

    districts = rows['councils']
    off = json.load(open(OFFICES_FILE, encoding='utf-8'))
    before = offices_before(OUT_FILE)
    have = {o['id']: o for o in off['offices']}
    offices, keep = {}, {t['officeId'] for t in tenures}
    for oid in sorted(keep):
        if oid.startswith(MANAGER) and oid in have:   # another step's office
            continue
        name, inst, kind = office_of(oid, districts)
        if oid in have:   # an office the site has: used as it is, never written over
            if (have[oid]['institution'], have[oid]['kind']) != (inst, kind):
                sys.exit(f'FAIL: {oid} is another office on the site')
            continue
        offices[oid] = undated_office(oid, name, inst, kind)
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
        persons[ids[p['key']]] = registered(p, ids[p['key']], own)
    print(f'{shown - len(tenures)} tenures added to those of the directories; {len(tenures)} tenures in {len(keep)} offices, {len(districts)} district councils, {len(persons)} persons registered, '
          f'{sum(1 for p in rows["people"] if p["id"])} joined to persons held')
    if not a.write:
        return
    dump(DIRECTORIES_FILE, directories)
    dump(DIRECTORY_1981_FILE, directory_1981)
    write_step(OUT_FILE, DESCRIPTION, tenures, off, persons, lambda i: REGISTER_FROM <= int(i) <= REGISTER_TO)


if __name__ == '__main__':
    main()
