#!/usr/bin/env python3
"""The heads of government and the Presidents of Ireland, complete from the start (owner approval of 23 Dec 2026:
"fill the Taoiseach, President and Prime Minister pages"; stream w64-papers).

Offices: the President of Dail Eireann (1919-22) and the President of the Executive Council (1922-37), both new; the
Chairman of the Provisional Government (1922), the Taoiseach, the President of Ireland and the Prime Minister of
Northern Ireland, held already. Each term rests on two sources: for the Irish heads of government to 1982 the appendix
of Coakley (1984), read on the page image, and the Dail's Official Report or division of the same day; for the
Presidents and the Northern Prime Ministers a newspaper of the day and a list or an article. Where they differ the
note or the source's note says so. No date is inferred: one the sources leave open is given to the month.

Writes (with --write):
  data/offices/offices.json                            the two offices, the terms of the offices, and the rename of 1937
  data/offices/tenures/heads-of-government.json        every term, the held ones moved here under their published ids
                                                       with their citations kept (the governments from 1997 stay in
                                                       ireland-governments.json, which build_government_tenures.py writes)
A second run writes the same files.

  python scripts/ingest/facts/import_heads_of_government.py [--write]
"""
import argparse
import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
TENURES = os.path.join(REPO, 'data', 'offices', 'tenures')
OUT_FILE = os.path.join(TENURES, 'heads-of-government.json')
READ = '2026-12-23'
COAKLEY = {'kind': 'academic', 'title': "Coakley, John, 'Selecting a Prime Minister: the Irish experience', Parliamentary Affairs 37(1) (1984), pp. 403-417",
           'url': 'https://doi.org/10.1093/oxfordjournals.pa.a051953'}
EXEC, TAOI, DAIL, CHAIR = 'ie-president-executive-council', 'taoiseach', 'ie-president-dail-eireann', 'ie-provisional-government-1922-chairman'
PRES, PMNI = 'president-of-ireland', 'ni-prime-minister'
MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']


def words(d):
    y, m, day = d.split('-')
    return f'{int(day)} {MONTHS[int(m) - 1]} {y}'


def coakley(page):
    return {**COAKLEY, 'page': str(page), 'note': 'page image'}


def debate(date, n, title):
    return {'kind': 'official', 'title': f'Dáil Éireann debate, {words(date)}: {title}', 'publisher': 'Houses of the Oireachtas',
            'url': f'https://www.oireachtas.ie/en/debates/debate/dail/{date}/{n}/', 'accessed': READ}


def division(date, dail, n, title='Nomination of Taoiseach'):
    return {'kind': 'official', 'title': f'Dáil Éireann division, {words(date)}, vote {n}: {title}', 'publisher': 'Houses of the Oireachtas',
            'url': f'https://data.oireachtas.ie/ie/oireachtas/division/house/dail/{dail}/{date}/vote_{n}', 'accessed': READ}


def paper(name, date, page):
    return {'kind': 'newspaper', 'title': f'{name}, {words(date)}, p. {page}', 'publisher': name, 'url': None, 'page': str(page)}


def wiki(title):
    return {'kind': 'web', 'title': f'Wikipedia, "{title}"', 'url': 'https://en.wikipedia.org/wiki/' + title.replace(' ', '_'), 'accessed': READ}


CONSTITUTION = {'kind': 'official', 'title': 'Bunreacht na hÉireann', 'publisher': 'Government of Ireland', 'url': 'https://www.irishstatutebook.ie/eli/cons/en/html',
                'note': 'in operation from 29 December 1937'}
FREE_STATE = {'kind': 'official', 'title': 'Constitution of the Irish Free State (Saorstát Éireann) Act, 1922', 'publisher': 'Government of Ireland',
              'url': 'https://www.irishstatutebook.ie/eli/1922/act/1/enacted/en/html', 'note': 'in operation from 6 December 1922'}
TEMPORARY = {'kind': 'official', 'title': 'Northern Ireland (Temporary Provisions) Act 1972 (c. 22)', 'publisher': 'UK Parliament',
             'url': 'https://www.legislation.gov.uk/ukpga/1972/22/contents', 'note': '30 March 1972'}
PRESIDENTS, PREMIERS = wiki('List of presidents of Ireland'), wiki('Prime Minister of Northern Ireland')
PEC = 'Nomination of President of the Executive Council'


def nominated(*votes):
    """'Nominated by Dail Eireann on <day> by <for> votes to <against>', the form ireland-governments.json uses."""
    parts = [f'on {words(d)} by {a} votes to {b}' if a else f'on {words(d)} without a division' for d, a, b in votes]
    return 'Nominated by Dáil Éireann ' + '; '.join(parts) + '.'


# (published id or None, person, office, start, end, began, ended, contest, note, citations)
TERMS = [
    (None, '101817', DAIL, '1919-01-22', '1919-04-01', 'acting', 'resigned', None, 'Elected without a division as acting President.',
     [coakley(416), debate('1919-01-22', 7, 'Dáil Ministry'), debate('1919-04-01', 25, 'Resignation of Ministry')]),
    (None, '112666', DAIL, '1919-04-01', '1922-01-09', 'elected', 'resigned', None,
     'Elected without a division on 1 April 1919 and again on 26 August 1921. Resigned on 9 January 1922; the motion to re-elect him was lost by 60 votes to 58.',
     [coakley(416), debate('1919-04-01', 26, 'Election of President of Dáil'), debate('1921-08-26', 3, 'Election of President'),
      debate('1922-01-09', 2, 'Resignation of President de Valera')]),
    (None, '105038', DAIL, '1922-01-10', '1922-08-12', 'elected', 'died', None, 'Elected without a division.',
     [coakley(416), debate('1922-01-10', 2, 'Election of President')]),
    (None, '100052', DAIL, '1922-09-09', '1922-12-06', 'elected', 'office-abolished', None, 'Elected without a division.',
     [coakley(416), debate('1922-09-09', 4, 'Election of President'), FREE_STATE]),
    ('ie-provisional-government-1922-chairman:102255:1922-01-16', '102255', CHAIR, '1922-01-16', '1922-08-22', 'appointed', 'died', None,
     'The Provisional Government was elected on 14 January 1922; it took office and held its first meeting on 16 January 1922.',
     [coakley(407), {'kind': 'academic', 'title': "Regan, John M., 'The politics of reaction: the dynamics of treatyite government and policy, 1922–33', Irish Historical Studies 30(120) (1997), pp. 542-563",
                     'page': '550', 'url': 'https://doi.org/10.1017/s0021121400013444', 'note': 'gives 14 January 1922'}, wiki('Chairman of the Provisional Government of the Irish Free State')]),
    (None, '100052', CHAIR, '1922-08', '1922-12-06', None, 'office-abolished', None, 'Acting chairman after the death of Michael Collins on 22 August 1922.',
     [paper('Strabane Chronicle', '1922-08-26', 3), wiki('Chairman of the Provisional Government of the Irish Free State'), FREE_STATE]),
    (None, '100052', EXEC, '1922-12-06', '1932-03-09', 'appointed', None, None,
     nominated(('1922-12-06', None, None), ('1923-09-19', None, None), ('1927-06-23', 68, 22), ('1927-10-11', 76, 70), ('1930-04-02', 80, 65)),
     [coakley(416), debate('1922-12-06', 5, 'Election of President'), debate('1923-09-19', 6, 'Nomination of President'), division('1927-06-23', 5, 1, PEC),
      division('1927-10-11', 6, 1, PEC), division('1930-04-02', 6, 3, PEC), debate('1932-03-09', 7, PEC)]),
    (None, '112666', EXEC, '1932-03-09', '1937-12-29', 'appointed', 'office-abolished', None, nominated(('1932-03-09', 81, 68), ('1933-02-08', 82, 54), ('1937-07-21', 82, 52)),
     [coakley(416), division('1932-03-09', 7, 2, PEC), division('1933-02-08', 8, 1, PEC), division('1937-07-21', 9, 1, 'Election of President of the Executive Council'), CONSTITUTION]),
    (None, '112666', TAOI, '1937-12-29', '1948-02-18', None, None, None,
     'President of the Executive Council until the Constitution came into operation on 29 December 1937. '
     + nominated(('1938-06-30', 75, 45), ('1943-07-01', 67, 37), ('1944-06-09', 81, 37)),
     [CONSTITUTION, coakley(416), division('1938-06-30', 10, 1, 'Election of Taoiseach'), division('1943-07-01', 11, 1, 'Election of Taoiseach'), division('1944-06-09', 12, 1),
      debate('1948-02-18', 12, 'Appointment of Taoiseach')]),
    (None, '100062', TAOI, '1948-02-18', '1951-06-13', 'appointed', None, None, nominated(('1948-02-18', 75, 68)),
     [coakley(416), division('1948-02-18', 13, 2), debate('1948-02-18', 12, 'Appointment of Taoiseach'), debate('1951-06-13', 11, 'Appointment of Taoiseach')]),
    (None, '112666', TAOI, '1951-06-13', '1954-06-02', 'appointed', None, None, nominated(('1951-06-13', 74, 69)),
     [{**coakley(416), 'note': 'page image; prints 72 votes to 69'}, division('1951-06-13', 14, 2), debate('1951-06-13', 11, 'Appointment of Taoiseach'), debate('1954-06-02', 11, 'Appointment of Taoiseach')]),
    (None, '100062', TAOI, '1954-06-02', '1957-03-20', 'appointed', None, None, nominated(('1954-06-02', 79, 66)),
     [coakley(417), division('1954-06-02', 15, 2), debate('1954-06-02', 11, 'Appointment of Taoiseach'), debate('1957-03-20', 8, 'Appointment of Taoiseach')]),
    (None, '112666', TAOI, '1957-03-20', '1959-06-23', 'appointed', 'resigned', None, nominated(('1957-03-20', 78, 53)),
     [coakley(417), division('1957-03-20', 16, 1), debate('1957-03-20', 8, 'Appointment of Taoiseach'), debate('1959-06-23', 2, 'Resignation of Taoiseach')]),
    (None, '112669', TAOI, '1959-06-23', '1966-11-10', 'appointed', 'resigned', None, nominated(('1959-06-23', 75, 51), ('1961-10-11', 72, 68), ('1965-04-21', 72, 67)),
     [coakley(417), division('1959-06-23', 16, 1), division('1961-10-11', 17, 1), division('1965-04-21', 18, 1), debate('1966-11-10', 2, 'Resignation of Taoiseach')]),
    ('taoiseach:100197:1966', '100197', TAOI, '1966-11-10', '1973-03-14', 'appointed', None, None, nominated(('1966-11-10', 71, 64), ('1969-07-02', 74, 66)),
     [coakley(417), division('1966-11-10', 18, 1), division('1969-07-02', 19, 1), debate('1973-03-14', 10, 'Appointment of Taoiseach and Nomination of Members of Government')]),
    ('taoiseach:100143:1973', '100143', TAOI, '1973-03-14', '1977-07-05', 'appointed', None, None, nominated(('1973-03-14', 72, 70)),
     [coakley(417), division('1973-03-14', 20, 2), debate('1977-07-05', 11, 'Appointment of Taoiseach and Nomination of Members of Government')]),
    ('taoiseach:100197:1977', '100197', TAOI, '1977-07-05', '1979-12-11', 'appointed', 'resigned', None, nominated(('1977-07-05', 82, 61)),
     [coakley(417), division('1977-07-05', 21, 2), debate('1979-12-11', 2, 'Resignation of Taoiseach')]),
    ('taoiseach:100435:1979-12', '100435', TAOI, '1979-12-11', '1981-06-30', 'appointed', None, None, nominated(('1979-12-11', 82, 62)),
     [{**coakley(417), 'note': 'page image; prints 12 December 1979'}, debate('1979-12-11', 5, 'Appointment of Taoiseach'), debate('1981-06-30', 11, 'Appointment of Taoiseach and Nomination of Members of Government')]),
    ('taoiseach:109291:1981-06', '109291', TAOI, '1981-06-30', '1982-03-09', 'appointed', None, None, nominated(('1981-06-30', 81, 78)),
     [coakley(417), division('1981-06-30', 22, 2), debate('1982-03-09', 8, 'Appointment of Taoiseach and Nomination of Members of Government')]),
    ('taoiseach:100435:1982-03-09', '100435', TAOI, '1982-03-09', '1982-12-14', 'appointed', None, None, nominated(('1982-03-09', 86, 79)),
     [coakley(417), division('1982-03-09', 23, 1), debate('1982-12-14', 14, 'Appointment of Taoiseach and Nomination of Members of Government')]),
    ('taoiseach:109291:1982-12', '109291', TAOI, '1982-12-14', '1987-03-10', 'appointed', None, None, nominated(('1982-12-14', 85, 79)),
     [coakley(417), division('1982-12-14', 24, 3), debate('1987-03-10', 11, 'Appointment of Taoiseach and Nomination of Members of Government')]),
    # The Presidents
    (None, '109095', PRES, '1938-06-25', '1945-06-24', 'elected', 'term-ended', 'ireland-president__1938-05-04', None, [PRESIDENTS, paper('Irish Examiner', '1938-06-27', 3)]),
    (None, '100032', PRES, '1945-06-25', '1959-06-24', 'elected', 'term-ended', 'ireland-president__1945-06-16', 'Returned unopposed again in 1952.', [PRESIDENTS, paper('Irish Independent', '1945-06-26', 3)]),
    (None, '112666', PRES, '1959-06-25', '1973-06-24', 'elected', 'term-ended', 'ireland-president__1959-06-17', 'Re-elected in 1966.', [PRESIDENTS, paper('Evening Echo', '1959-06-25', 1)]),
    (None, '100292', PRES, '1973-06-25', '1974-11-17', 'elected', 'died', 'ireland-president__1973-05-30', None,
     [PRESIDENTS, paper('Irish Press', '1973-06-26', 1), paper('Sunday Independent', '1974-11-17', 1)]),
    (None, '103143', PRES, '1974-12-19', '1976-10-22', 'elected', 'resigned', 'ireland-president__1974-12-03', None,
     [PRESIDENTS, paper('Evening Echo', '1974-12-19', 1), paper('Irish News', '1976-10-23', 1)]),
    (None, '103222', PRES, '1976-12-03', '1990-12-02', 'elected', 'term-ended', 'ireland-president__1976-11-09', 'Returned unopposed again in 1983.',
     [PRESIDENTS, paper('Clare Champion', '1976-12-03', 1), paper('Evening Echo', '1983-12-03', 1)]),
    ('president-of-ireland:110017:1990-12-03', '110017', PRES, '1990-12-03', '1997-09-12', 'elected', 'resigned', 'ireland-president__1990-11-07', None, [PRESIDENTS]),
    ('president-of-ireland:103487:1997-11-11', '103487', PRES, '1997-11-11', '2011-11-10', 'elected', 'term-ended', 'ireland-president__1997-10-30', 'Returned unopposed again in 2004.',
     [PRESIDENTS, paper('Irish Independent', '2011-11-11', 13)]),
    (None, '100313', PRES, '2011-11-11', '2025-11-10', 'elected', 'term-ended', 'ireland-president__2011-10-27', 'Re-elected in 2018.',
     [PRESIDENTS, paper('Belfast Telegraph', '2011-11-12', 8), paper('Irish Examiner', '2025-11-11', 4)]),
    (None, '100652', PRES, '2025-11-11', None, 'elected', None, 'ireland-president__2025-10-24', None, [PRESIDENTS, paper('Irish Independent', '2025-11-12', 1)]),
    # The Prime Ministers of Northern Ireland
    (None, '104106', PMNI, '1921-06-07', '1940-11-24', 'appointed', 'died', None, None,
     [PREMIERS, paper('Irish Independent', '1921-06-08', 5), paper('Belfast News-Letter', '1940-11-25', 7)]),
    (None, '103912', PMNI, '1940-11', '1943-05-01', 'appointed', 'resigned', None, 'Chosen by the Cabinet on 25 November 1940.',
     [paper('Evening Echo', '1940-11-26', 4), {**PREMIERS, 'note': 'gives 27 November 1940'}, paper('Evening Echo', '1943-05-01', 1)]),
    (None, '104349', PMNI, '1943-05-01', '1963-03-25', 'appointed', 'resigned', None, None,
     [PREMIERS, paper('Evening Echo', '1943-05-01', 1), paper('Derry Journal', '1943-05-03', 3), paper('Irish Independent', '1963-03-26', 1)]),
    ('ni-prime-minister:104220:to-1969-05', '104220', PMNI, '1963-03-25', '1969-05-01', 'appointed', 'resigned', None, None,
     [PREMIERS, paper('Irish Press', '1963-03-26', 1), paper('Belfast News-Letter', '1969-05-02', 8)]),
    ('ni-prime-minister:103868:1969-05-01', '103868', PMNI, '1969-05-01', '1971-03-23', 'elected', 'resigned', 'uup-leadership__1969-05-01', None,
     [PREMIERS, paper('Belfast News-Letter', '1969-05-02', 8), paper('Evening Echo', '1971-03-23', 1)]),
    ('ni-prime-minister:54656:1971-03', '54656', PMNI, '1971-03-23', '1972-03-30', 'appointed', 'office-abolished', None,
     'The office was suspended on 30 March 1972 and abolished in 1973.', [PREMIERS, paper('Evening Echo', '1971-03-23', 1), TEMPORARY]),
]
HOW = 'the only person of the name with the seats or candidacies of the period that Civgraph holds, checked against the second source'

NEW_OFFICES = [
    {'id': DAIL, 'name': 'President of Dáil Éireann', 'institution': 'dail-eireann', 'jurisdiction': 'ireland', 'kind': 'head-of-government',
     'start': '1919-01-22', 'startPrecision': 'day', 'end': '1922-12-06', 'endPrecision': 'day',
     'nameHistory': [{'name': 'President of the Ministry', 'note': 'an earlier title'}], 'citations': [coakley(416)]},
    {'id': EXEC, 'name': 'President of the Executive Council', 'institution': 'ie-government', 'jurisdiction': 'ireland', 'kind': 'head-of-government',
     'start': '1922-12-06', 'startPrecision': 'day', 'end': '1937-12-29', 'endPrecision': 'day', 'nameHistory': [], 'citations': [FREE_STATE, CONSTITUTION]},
]
OFFICE_TERMS = {TAOI: ('1937-12-29', None, [CONSTITUTION]), PMNI: ('1921-06-07', '1973-07-18', [PREMIERS])}
RENAME = {'fromName': 'President of the Executive Council', 'from': EXEC, 'toName': 'Taoiseach', 'to': TAOI, 'date': '1937-12-29', 'citations': [CONSTITUTION]}


def precision(d):
    return None if not d else {4: 'year', 7: 'month', 10: 'day'}[len(d)]


def load(path):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def dump(path, doc):
    # written beside the file and moved over it, so a run that is stopped never leaves half a file
    with open(path + '.new', 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')
    os.replace(path + '.new', path)


def same(a, b):
    return a.get('title') == b.get('title') and a.get('page') == b.get('page')


def build(held):
    """The terms as tenures; a held term keeps its id, how its person was matched and its own citations."""
    out = []
    for tid, pid, office, start, end, began, ended, contest, note, cites in TERMS:
        old = held.get(tid)
        if tid and not old:
            sys.exit(f'FAIL: the held tenure {tid} is missing')
        t = {'id': tid or f'{office}:{pid}:{start}', 'personId': pid, 'officeId': office, 'start': start, 'startPrecision': precision(start),
             'end': end, 'endPrecision': precision(end), 'began': began, 'ended': ended}
        if contest:
            t['contest'] = contest
        if note:
            t['note'] = note
        t['matchedBy'] = (old or {}).get('matchedBy') or HOW
        t['citations'] = [{k: v for k, v in c.items()} for c in cites]
        t['citations'] += [c for c in (old or {}).get('citations', []) if not any(same(c, x) for x in t['citations'])]
        out.append(t)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    docs = {p: load(p) for p in sorted(glob.glob(os.path.join(TENURES, '*.json')))}
    ids = {t[0] for t in TERMS if t[0]}
    held = {t['id']: t for d in docs.values() for t in d['tenures'] if t['id'] in ids}
    tenures = build(held)
    offices = load(OFFICES_FILE)
    have = {o['id']: o for o in offices['offices']}
    for o in NEW_OFFICES:
        if o['id'] in have:
            have[o['id']].update(o)
        else:
            at = next(i for i, x in enumerate(offices['offices']) if x['id'] == TAOI)
            offices['offices'].insert(at, o)
    for oid, (start, end, cites) in OFFICE_TERMS.items():
        have[oid].update({'start': start, 'startPrecision': precision(start), 'end': end, 'endPrecision': precision(end), 'citations': cites})
    offices['renames'] = [r for r in offices['renames'] if r.get('to') != TAOI] + [RENAME]
    print(f'{len(tenures)} terms, {len(held)} held before; {len(NEW_OFFICES)} new offices')
    if not a.write:
        return
    for p, d in docs.items():
        kept = [t for t in d['tenures'] if t['id'] not in ids]
        if p != OUT_FILE and len(kept) != len(d['tenures']):
            d['tenures'] = kept
            dump(p, d)
    dump(OUT_FILE, {'schemaVersion': 1, 'description': 'The heads of government and the Presidents of Ireland from the start: the President of Dáil Éireann (1919-22), the Chairman of the Provisional Government (1922), the President of the Executive Council (1922-37), the Taoiseach to 1987, the President of Ireland and the Prime Minister of Northern Ireland. The Taoisigh of 1987-97 are in journal-articles.json and ireland.json, those from 1997 in ireland-governments.json. Each term rests on two sources, cited. Facts only. Written by scripts/ingest/facts/import_heads_of_government.py. Schema: data/schemas/tenures.schema.json.', 'tenures': tenures})
    dump(OFFICES_FILE, offices)


if __name__ == '__main__':
    main()
