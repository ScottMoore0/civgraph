#!/usr/bin/env python3
"""The leaders of the Green Party in Northern Ireland, 2002 to 2007 (owner, 26 Dec 2026: "Fill in the gaps"; stream
w68-gaps), on the island's one Green Party page (institution party-green-ie; owner, 15 Dec 2026: no second institution).

The sources are the party's own dated articles (greens-in.org, in the Internet Archive) and the Northern Ireland
Yearbooks of 2003 and 2004. They say who held the post on a day, not when a term began or ended, so a term has the
first and the last day it is seen, never a start or an end. Most name two leaders at once: `sharedWith` has the other one's
id, from a source that names both or calls each co-leader of the other. The leaders from 2011 are not part of this step.

Writes data/offices/tenures/green-ni-leaders.json and the office in data/offices/offices.json. The institution's
Northern Ireland period from 1990 is in ef_offices.py (PARTY_JURISDICTION_PERIODS), which the elliott-flackes step
writes; this step sets it too, so it can run alone.

  python scripts/ingest/facts/import_green_ni_leaders.py [--write]
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from ef_offices import PARTY_JURISDICTION_PERIODS  # noqa: E402
from import_journal_offices import new_tenure, tenure_id  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
OUT_FILE = os.path.join(REPO, 'data', 'offices', 'tenures', 'green-ni-leaders.json')
OFFICE, INSTITUTION = 'green-ni-leader', 'party-green-ie'
TAG = '@w68-gaps'


def archived(stamp, address, what, fact):
    return {'kind': 'web', 'title': f'Green Party in Northern Ireland, {what} (archived)', 'publisher': 'Green Party in Northern Ireland',
            'url': f'https://web.archive.org/web/{stamp}/http://www.greens-in.org/{address}', 'accessed': '2026-12-26', 'fact': fact + TAG}


def article(n, stamp, day):
    return archived(stamp, f'article/{n}', f'article {n}, {day}', f'greens-in-{n}')


def yearbook(year, page, when):
    title = f'Northern Ireland Yearbook {year}, p. {page}'
    return {'kind': 'book', 'title': title, 'publisher': 'bmf Publishing', 'url': None, 'page': page, 'citation': title,
            'fact': f'niy{year}-p{page}{TAG}', 'readerNote': f'The book’s lists are undated. We take them as {when}.'}


WHO = archived('20071005110351', 'tiki-page.php?pageName=Who+is+Who+in+the+Green+Party', 'Who is Who in the Green Party, 5 October 2007', 'greens-in-who')
BOTH_2004 = article(310, '20041027070655', '20 July 2004')
BOTH_2005 = article(528, '20071215043929', '26 May 2005')
# Left out: article 833 (8 March 2007), by Peter Doran, calls him co-leader with Kelly Andrews; the party's own list of
# October 2007 has Andrews and Barry as leaders and Doran for the media.
# person id, first seen in post, last seen in post, who shared the post, how the person was matched, citations
TERMS = [
    ('63910', '2002', None, ['75643'], 'name and party: stood for the Green Party in the period',
     [yearbook('2003', '88', 'late 2002')]),
    ('75643', '2002', None, ['63910'], 'name and party: on the Green list for Lagan Valley at the Forum election of 1996',
     [yearbook('2003', '88', 'late 2002')]),
    ('67956', '2003-04-03', '2007-10-05', ['86356', '106384'], 'name, party and place: the Green candidate in North Down in 2003',
     [article(15, '20071218141511', '3 April 2003'), yearbook('2004', '67', '2003–04'), article(113, '20071216192245', '29 October 2003'), BOTH_2004, BOTH_2005, WHO]),
    ('86356', '2004-05-21', '2005-03-07', ['67956'], 'name and party: the Green candidate at the European election of June 2004',
     [article(211, '20071218142625', '21 May 2004'), article(213, '20040906085734', '24 May 2004'), BOTH_2004, article(465, '20071213152358', '7 March 2005')]),
    ('106384', '2005-05-26', '2007-10-05', ['67956'], 'name, party and place: the Green candidate in North Down in May 2005',
     [BOTH_2005, article(672, '20071213152813', '10 May 2006'), WHO]),
]


def dump(path, doc):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


def main():
    taken, tenures = set(), []
    for pid, first, last, shared, how, cites in TERMS:
        t = new_tenure(OFFICE, pid, start_by=first, still=last, matched=how, citations=cites)
        t['sharedWith'] = shared
        t['id'] = tenure_id(t, taken)
        tenures.append(t)
    off = json.load(open(OFFICES_FILE, encoding='utf-8'))
    next(i for i in off['institutions'] if i['id'] == INSTITUTION)['jurisdictions'] = PARTY_JURISDICTION_PERIODS['green-ie']
    if not any(o['id'] == OFFICE for o in off['offices']):
        off['offices'].append({'id': OFFICE, 'name': 'Leader in Northern Ireland, Green Party', 'institution': INSTITUTION, 'jurisdiction': 'northern-ireland',
                               'kind': 'party-leader', 'start': None, 'startPrecision': None, 'end': None, 'endPrecision': None,
                               'nameHistory': [], 'citations': [], 'partyId': 'green-party-ni'})
    print(f'green-ni-leaders: {len(tenures)} tenures')
    if '--write' in sys.argv[1:]:
        dump(OFFICES_FILE, off)
        dump(OUT_FILE, {'schemaVersion': 1, 'description': (
            "Leaders of the Green Party in Northern Ireland, 2002 to 2007, from the party's own dated articles (greens-in.org, in the Internet Archive) "
            'and the Northern Ireland Yearbooks of 2003 and 2004. The sources show who was in post on a day and give no start or end, so none is given. '
            'Written by scripts/ingest/facts/import_green_ni_leaders.py (w68-gaps, owner, 26 Dec 2026).'), 'tenures': tenures})


if __name__ == '__main__':
    main()
