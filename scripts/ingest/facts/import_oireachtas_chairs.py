#!/usr/bin/env python3
"""The chairs and deputy chairs of the two Houses of the Oireachtas, from the start (stream w79-gaps-votes, 28 Dec 2026).

Offices, all held already: the Ceann Comhairle to 26 June 1997 (the terms from that day are in ireland-governments.json,
which build_government_tenures.py writes), the Leas-Cheann Comhairle, the Cathaoirleach and the Leas-Chathaoirleach. One
tenure is one unbroken holding; each later election is in its note and cited. Every election was read in the Official Report of
its day; the lists of office holders in two Wikipedia articles are the second source, and where they differ the citation's
note says what they give and the Official Report stands.

An end is a day where the Official Report gives a resignation or a death, or where the next chair was elected; the deputies'
terms that ran out with a Dáil or a Seanad have the year only, or no end where the sources leave even the year open.

Writes (with --write):
  data/offices/tenures/oireachtas-chairs.json   every term, the held ones of other files folded in under their published ids
                                                with their citations kept
A second run writes the same files.

  python scripts/ingest/facts/import_oireachtas_chairs.py [--write]
"""
import argparse
import glob
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from import_heads_of_government import TENURES, dump, load, precision, words  # noqa: E402

OUT_FILE = os.path.join(TENURES, 'oireachtas-chairs.json')
NOT_OURS = 'ireland-governments.json'
WIKI_READ = '2026-09-13'
CC, LCC, CATH, LCATH = 'ceann-comhairle', 'leas-cheann-comhairle', 'cathaoirleach', 'leas-chathaoirleach'
NAMES = {CC: ('Dáil', 'Ceann Comhairle'), LCC: ('Dáil', 'Leas-Cheann Comhairle'), CATH: ('Seanad', 'Cathaoirleach'), LCATH: ('Seanad', 'Leas-Chathaoirleach')}
HOW = 'member of the House on that day; Oireachtas member code, held with the person record; name, constituency or panel, and party'
# A man held twice: the councillor's record (Donegal County Council 1955-67) and the deputy's. The terms are the deputy's.
SAME_MAN = {'157108': '100086'}
# A held start its source rounds: the book gives 1961 for a term that began on 3 January 1962.
ROUNDED = {'leas-chathaoirleach:100152:1961': '1962-01-03'}

# office, person, start, end, how it ended, elections [(day, section of the Official Report, votes for, against, or the words for it)], other debates
# [(day, section, title)], what the Wikipedia list gives where it differs, a sentence of its own for the note
TERMS = [
    (CC, '101817', '1919-01-21', '1919-01-22', None, [('1919-01-21', 2)], [], None, 'Elected for the day.'),
    (CC, '100032', '1919-01-22', '1921-08-16', None, [('1919-01-22', 10), ('1919-04-01', 2)], [], None, None),
    (CC, '100504', '1921-08-16', '1922-09-09', None, [('1921-08-16', 2)], [], None, None),
    (CC, '100205', '1922-09-09', '1932-03-09', None, [('1922-09-09', 3), ('1922-12-06', 3), ('1923-09-19', 5), ('1927-06-23', 3), ('1927-10-11', 2)], [], None, None),
    (CC, '112715', '1932-03-09', '1951-06-13', None, [('1932-03-09', 2, 78, 71), ('1933-02-08', 2), ('1937-07-21', 2), ('1938-06-30', 2), ('1943-07-01', 2), ('1944-06-09', 2), ('1948-02-18', 2)], [], None, None),
    (CC, '112142', '1951-06-13', '1967-11-07', 'resigned', [('1951-06-13', 2), ('1954-06-02', 3), ('1957-03-20', 3), ('1961-10-11', 2), ('1965-04-21', 3)],
     [('1967-11-07', 2, 'Retirement of Ceann Comhairle')], None, None),
    (CC, '100086', '1967-11-14', '1973-03-14', None, [('1967-11-14', 40), ('1969-07-02', 2)], [('1967-11-07', 3, 'Appointment of Ceann Comhairle for time being')], None,
     'Appointed for the time being on 7 November 1967.'),
    (CC, '101274', '1973-03-14', '1977-07-05', None, [('1973-03-14', 2)], [], None, None),
    (CC, '100063', '1977-07-05', '1980-07-13', 'died', [('1977-07-05', 3, 84, 60)], [('1980-10-15', 3, 'Death of Ceann Comhairle')], None, None),
    (CC, '101229', '1980-10-16', '1981-06-30', None, [('1980-10-16', 15)], [], None, None),
    (CC, '109100', '1981-06-30', '1982-12-14', None, [('1981-06-30', 3), ('1982-03-09', 3)], [], None, None),
    (CC, '103751', '1982-12-14', '1987-03-10', None, [('1982-12-14', 3, 86, 80)], [], None, None),
    (CC, '101274', '1987-03-10', '1997-06-26', None, [('1987-03-10', 2), ('1989-06-29', 3, 87, 78), ('1992-12-14', 3)], [], None, None),

    (LCC, '101265', '1919-04-01', '1921-08-26', 'resigned', [('1919-04-01', 3), ('1921-08-16', 3)], [('1921-08-26', 9, 'Resignation of Deputy Speaker')], None, None),
    (LCC, '100650', '1921-08-26', '1922-02-28', 'resigned', [('1921-08-26', 9)], [('1922-02-28', 10, 'Resignation of the Deputy Speaker')], None, None),
    (LCC, '100320', '1922-09-09', '1927', None, [('1922-09-09', 3), ('1922-12-06', 4), ('1923-09-25', 19)], [], '6 December 1922 to 23 May 1927', None),
    (LCC, '100139', '1927-07-01', '1927', None, [('1927-07-01', 6, 54, 20)], [], None, None),
    (LCC, '112142', '1927-10-27', '1928-03-08', 'resigned', [('1927-10-27', 30, 90, 58)], [('1928-03-08', 42, 'Resignation of Leas-Cheann Comhairle')], None, None),
    (LCC, '100035', '1928-05-02', '1932', None, [('1928-05-02', 28, 79, 49)], [], None, None),
    (LCC, '112142', '1932-03-15', '1938', None, [('1932-03-15', 28), ('1933-03-01', 39), ('1937-07-21', 16)], [], None, None),
    (LCC, '100043', '1938-07-05', '1939-05-12', 'resigned', [('1938-07-05', 7)], [('1939-05-12', 3, 'Resignation of the Leas-Cheann Comhairle')], None, None),
    (LCC, '100195', '1939-05-31', '1943', None, [('1939-05-31', 20)], [], None, None),
    (LCC, '100034', '1943-10-20', '1944', None, [('1943-10-20', 58)], [], '20 October 1943 to 12 January 1948', None),
    (LCC, '100195', '1944-09-19', '1948', None, [('1944-09-19', 53)], [], 'Daniel McMenamin in office until 12 January 1948', None),
    (LCC, '112142', '1948-02-25', '1951', None, [('1948-02-25', 14)], [], None, None),
    (LCC, '100086', '1951-07-04', '1967-11', None, [('1951-07-04', 64, 73, 59), ('1954-06-16', 7), ('1957-03-26', 25), ('1961-11-15', 66), ('1965-04-27', 33)], [], None, None),
    (LCC, '101105', '1967-11-15', '1977', None, [('1967-11-15', 14), ('1969-07-08', 55), ('1973-03-28', 61)], [], None, None),
    (LCC, '100509', '1977-07-06', '1981', None, [('1977-07-06', 4, 83, 56)], [], None, None),
    (LCC, '100701', '1981-07-07', '1982', None, [('1981-07-07', 19, 80, 79), ('1982-03-23', 9, 81, 80)], [], None, None),
    (LCC, '109682', '1982-12-15', '1987', None, [('1982-12-15', 4, 83, 76)], [], None, None),
    (LCC, '100701', '1987-03-24', None, None, [('1987-03-24', 22, 79, 75), ('1989-07-18', 6, 78, 72)], [], '24 March 1987 to 4 January 1993', None),
    (LCC, '109609', '1993-02-10', '1997', None, [('1993-02-10', 4, 94, 59)], [], None, None),
    (LCC, '110554', '1997-07-09', '2002', None, [('1997-07-09', 20)], [], None, None),
    (LCC, '101267', '2002-06-18', '2007', None, [('2002-06-18', 16)], [], None, None),
    (LCC, '100647', '2007-06-26', '2011', None, [('2007-06-26', 27, 106, 49)], [], None, None),
    (LCC, '102015', '2011-03-31', '2016', None, [('2011-03-31', 4)], [], None, None),
    (LCC, '100151', '2016-07-07', '2020', None, [('2016-07-07', 6)], [], None, None),
    (LCC, '100652', '2020-07-23', '2024', None, [('2020-07-23', 30)], [], None, None),
    (LCC, '100303', '2025-02-19', None, None, [('2025-02-19', 19)], [], None, None),

    (CATH, '124108', '1922-12-12', '1928-12', None, [('1922-12-12', 5), ('1923-12-12', 3), ('1925-12-09', 3, 34, 18)], [], '6 December 1922 to 6 December 1928', None),
    (CATH, '123502', '1928-12-12', '1936-05', 'office-abolished', [('1928-12-12', 5, 41, 12), ('1931-12-09', 3), ('1934-12-12', 3, ' on the casting vote after 28 votes each')], [], '6 December 1928 to 19 May 1936', None),
    (CATH, '101270', '1938-04-27', '1943-09-08', None, [('1938-04-27', 2, 29, 26), ('1938-09-07', 2)], [], None, None),
    (CATH, '100336', '1943-09-08', '1948-04-21', None, [('1943-09-08', 2), ('1944-08-18', 2)], [], None, None),
    (CATH, '100155', '1948-04-21', '1951-08-14', None, [('1948-04-21', 2)], [], None, None),
    (CATH, '158563', '1951-08-14', '1954-07-22', None, [('1951-08-14', 2)], [], None, None),
    (CATH, '100322', '1954-07-22', '1957-05-22', None, [('1954-07-22', 2, 35, 20)], [], None, None),
    (CATH, '158563', '1957-05-22', '1969-11-05', None, [('1957-05-22', 2, 32, 22), ('1961-12-14', 2), ('1965-06-23', 2)], [], None, None),
    (CATH, '102026', '1969-11-05', '1973-01-01', 'resigned', [('1969-11-05', 2)], [('1973-01-03', 2, 'Vacancy in Office of Cathaoirleach')], '5 November 1969 to 3 January 1973', None),
    (CATH, '158646', '1973-01-03', '1973-06-01', None, [('1973-01-03', 7, 28, 14)], [], None, None),
    (CATH, '158566', '1973-06-01', '1977-10-27', None, [('1973-06-01', 2)], [], None, None),
    (CATH, '100778', '1977-10-27', '1981-10-08', None, [('1977-10-27', 2)], [], None, None),
    (CATH, '101821', '1981-10-08', '1982-05-13', None, [('1981-10-08', 2)], [], None, None),
    (CATH, '158567', '1982-05-13', '1983-02-23', None, [('1982-05-13', 2)], [], None, None),
    (CATH, '101246', '1983-02-23', '1987-04-25', None, [('1983-02-23', 2)], [], None, None),
    (CATH, '158567', '1987-04-25', '1989-11-01', None, [('1987-04-25', 2)], [], None, None),
    (CATH, '103683', '1989-11-01', '1992-01-22', 'resigned', [('1989-11-01', 2, 32, 25)], [('1992-01-22', 2, 'Resignation of Cathaoirleach')], '1 November 1989 to 23 January 1992', None),
    (CATH, '112252', '1992-01-23', '1995-07-04', 'died', [('1992-01-23', 2), ('1993-02-17', 2)], [('1995-07-04', 3, 'Death of Cathaoirleach')], None, None),
    (CATH, '112278', '1995-07-12', '1996-11-16', 'died', [('1995-07-12', 2)], [('1996-11-20', 3, 'Death of Cathaoirleach')], None, None),
    (CATH, '109894', '1996-11-27', '1997-09-17', None, [('1996-11-27', 8, 31, 28)], [], None, None),
    (CATH, '120937', '1997-09-17', '2002-09-12', None, [('1997-09-17', 2)], [], None, None),
    (CATH, '110553', '2002-09-12', '2007-09-13', None, [], [('2002-09-13', 6, 'the appointment of the Cathaoirleach on the day before')], None, None),
    (CATH, '118817', '2007-09-13', '2011-05-25', None, [('2007-09-13', 3)], [], None, None),
    (CATH, '119411', '2011-05-25', '2016-06-08', None, [('2011-05-25', 3)], [], None, None),
    (CATH, '101847', '2016-06-08', '2020-06-29', None, [('2016-06-08', 6, 44, 6)], [], None, None),
    (CATH, '158023', '2020-06-29', '2022-12-15', 'resigned', [('2020-06-29', 6, 46, 6)], [('2022-12-16', 2, 'the resignation of the Cathaoirleach on 15 December')], '29 June 2020 to 16 December 2022', None),
    (CATH, '100699', '2022-12-16', '2024-11', None, [('2022-12-16', 2, 35, 8)], [], None, None),
    (CATH, '158023', '2025-02-12', None, None, [('2025-02-12', 7)], [], None, None),

    (LCATH, '158608', '1922-12-12', '1925-12-09', None, [('1922-12-12', 6), ('1923-12-12', 5)], [], None, None),
    (LCATH, '123502', '1925-12-09', '1928-12-12', None, [('1925-12-09', 4)], [], None, None),
    (LCATH, '159134', '1928-12-12', '1931-04-22', 'died', [('1928-12-12', 6, 27, 21)], [('1931-04-23', 2, 'Death of the Leas-Chathaoirleach')], None, None),
    (LCATH, '159013', '1931-05-06', '1931-09-06', 'died', [('1931-05-06', 3, 28, 18)], [('1931-10-14', 2, 'Death of the Leas-Chathaoirleach')], None, None),
    (LCATH, '159131', '1932-01-20', '1934', None, [('1932-01-20', 2)], [], None, None),
    (LCATH, '159010', '1934-12-19', '1936-02-24', None, [('1934-12-19', 3, 26, 25)], [('1936-02-26', 3, 'Announcement of Casual Vacancy')], '12 December 1934 to 24 February 1936', None),
    (LCATH, '159113', '1936-03-11', '1936-05', 'office-abolished', [('1936-03-11', 2)], [], None, None),
    (LCATH, '100320', '1938-05-11', '1938', None, [('1938-05-11', 4, 30, 23)], [], None, None),
    (LCATH, '102083', '1938-11-30', '1944', None, [('1938-11-30', 3, 34, 12), ('1943-10-27', 2)], [], None, None),
    (LCATH, '100155', '1944-10-25', '1948', None, [('1944-10-25', 5)], [], '18 August 1944 to 21 April 1948', None),
    (LCATH, '100336', '1948-06-02', '1951', None, [('1948-06-02', 2)], [], '21 April 1948 to 14 August 1951', None),
    (LCATH, '100155', '1951-11-07', '1954', None, [('1951-11-07', 5)], [], None, None),
    (LCATH, '158563', '1954-07-27', '1957', None, [('1954-07-27', 4)], [], None, None),
    (LCATH, '100322', '1957-05-29', '1959-04-03', 'died', [('1957-05-29', 3)], [('1959-04-29', 2, 'Death of Leas-Chathaoirleach')], None, None),
    (LCATH, '100715', '1959-05-30', None, None, [('1959-05-30', 7)], [], '30 May 1959 to 3 January 1962', None),
    (LCATH, '100152', '1962-01-03', '1965', None, [('1962-01-03', 10, 19, 7)], [], None, None),
    (LCATH, '158566', '1965-06-30', '1973', None, [('1965-06-30', 9, 18, 6), ('1969-11-12', 9)], [], None, None),
    (LCATH, '158686', '1973-06-20', '1977', None, [('1973-06-20', 4, 30, 18)], [], None, None),
    (LCATH, '100708', '1977-11-02', '1979-07-12', 'resigned', [('1977-11-02', 4)], [('1979-07-17', 2, 'Resignation of Leas-Chathaoirleach')], None, None),
    (LCATH, '101821', '1979-07-18', '1981', None, [('1979-07-18', 5)], [], '18 July 1979 to 13 May 1982', None),
    (LCATH, '100778', '1981-10-09', '1982', None, [('1981-10-09', 3)], [], None, None),
    (LCATH, '101821', '1982-05-19', '1983', None, [('1982-05-19', 4)], [], None, None),
    (LCATH, '158567', '1983-03-09', '1987', None, [('1983-03-09', 3)], [], None, None),
    (LCATH, '101821', '1987-05-20', '1989', None, [('1987-05-20', 4)], [], None, None),
    (LCATH, '112278', '1989-11-08', '1995-07-12', None, [('1989-11-08', 6, 15, 10), ('1993-02-25', 5, 19, 6)], [], None, None),
    (LCATH, '120937', '1995-07-19', '1997', None, [('1995-07-19', 4)], [], None, None),
    (LCATH, '109894', '1997-09-18', '2002', None, [('1997-09-18', 4)], [], None, None),
    (LCATH, '119411', '2002-09-13', '2011', None, [('2002-09-13', 5), ('2007-09-26', 7)], [], None, None),
    (LCATH, '101847', '2011-06-01', '2016', None, [('2011-06-01', 4)], [], '25 May 2011 to 8 June 2016', None),
    (LCATH, '112372', '2016-06-15', '2020', None, [('2016-06-15', 10, 36, 11)], [], None, None),
    (LCATH, '100699', '2020-07-07', '2020-08-21', 'resigned', [('2020-07-07', 6, 43, 6)], [('2020-09-10', 4, 'Resignation of Leas-Chathaoirleach')], None, None),
    (LCATH, '101154', '2020-09-18', '2022-12-15', 'resigned', [('2020-09-18', 11)], [('2022-12-16', 2, 'the resignation of the Leas-Chathaoirleach on 15 December')], '22 August 2020 to 16 December 2022', None),
    (LCATH, '158023', '2022-12-16', None, None, [('2022-12-16', 6)], [], '16 December 2022 to 12 February 2025', None),
    (LCATH, '103474', '2025-02-19', None, None, [('2025-02-19', 3, 36, 15)], [], None, None),
]


def debate(house, day, section, title):
    url = f'https://www.oireachtas.ie/en/debates/debate/{"dail" if house == "Dáil" else "seanad"}/{day}/{section}/'
    return {'kind': 'official', 'title': f'{house} Éireann debate, {words(day)}: {title}', 'publisher': 'Houses of the Oireachtas', 'url': url}


def wikipedia(house, gives):
    title = 'Ceann Comhairle' if house == 'Dáil' else 'Cathaoirleach'
    return {'kind': 'web', 'title': f'Wikipedia, "{title}"', 'url': 'https://en.wikipedia.org/wiki/' + title.replace(' ', '_'), 'accessed': WIKI_READ,
            **({'note': f'gives {gives}'} if gives else {})}


def by_votes(e):
    if len(e) < 3:
        return ''
    return e[2] if len(e) == 3 else f' by {e[2]} votes to {e[3]}'


def note(elections, own):
    """The votes and the later elections of one holding, in the words heads-of-government.json and ireland-governments.json use."""
    parts = [own] if own else []
    parts += [f'Elected{by_votes(elections[0])}.'] if elections and len(elections[0]) > 2 else []
    again = [f'on {words(e[0])}{by_votes(e)}' for e in elections[1:]]
    if again:
        parts.append('Re-elected ' + (', '.join(again[:-1]) + ' and ' if again[1:] else '') + again[-1] + '.')
    return ' '.join(parts)


def within(held, term):
    """Whether a held tenure of the same person and office is this term: its known date falls in it, to the precision it has."""
    d = ROUNDED.get(held['id']) or held.get('start') or held.get('startBy') or held.get('stillInPostOn') or held.get('end')
    start, end = term[2], term[3] or '9999'
    # A held end two days off the Official Report's still names the term it ends.
    return start[:len(d)] <= d and d[:len(end)] <= end or bool(held.get('end') and not held.get('start') and start <= d and d[:7] == end[:7])


def same(a, b):
    return all(a.get(k) == b.get(k) for k in ('title', 'page', 'fact'))


def build(held):
    left, out = list(held), []
    for term in TERMS:
        office, pid, start, end, ended, elections, others, gives, own = term
        house, name = NAMES[office]
        mine = [t for t in left if t['officeId'] == office and SAME_MAN.get(t['personId'], t['personId']) == pid and within(t, term)]
        left = [t for t in left if t not in mine]
        mine.sort(key=lambda t: (t.get('start') or t.get('startBy') or t.get('end'), t['id']))
        # the published id stays, unless it names the councillor's record
        tid = next((t['id'] for t in mine if t['personId'] == pid), None) or f'{office}:{pid}:{start}'
        t = {'id': tid, 'personId': pid, 'officeId': office, 'start': start, 'startPrecision': precision(start),
             'end': end, 'endPrecision': precision(end), 'began': 'elected', 'ended': ended}
        text = note(elections, own)
        if text:
            t['note'] = text
        t['matchedBy'] = HOW
        t['citations'] = [debate(house, e[0], e[1], f'Election of {name}') for e in elections] + [debate(house, *o) for o in others] + [wikipedia(house, gives)]
        for old in mine:
            t['citations'] += [c for c in old['citations'] if not any(same(c, x) for x in t['citations'])]
        out.append(t)
    if left:
        sys.exit('FAIL: held tenures that fit no term: ' + ', '.join(t['id'] for t in left))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    docs = {p: load(p) for p in sorted(glob.glob(os.path.join(TENURES, '*.json'))) if os.path.basename(p) != NOT_OURS}
    held = [t for d in docs.values() for t in d['tenures'] if t['officeId'] in NAMES]
    tenures = build(held)
    if len({t['id'] for t in tenures}) != len(tenures):
        sys.exit('FAIL: two terms have one id')
    print(f'{len(tenures)} terms from {len(held)} held tenures')
    if not a.write:
        return
    for p, d in docs.items():
        kept = [t for t in d['tenures'] if t['officeId'] not in NAMES]
        if p != OUT_FILE and len(kept) != len(d['tenures']):
            d['tenures'] = kept
            dump(p, d)
    dump(OUT_FILE, {'schemaVersion': 1, 'description': 'The chairs and deputy chairs of the two Houses of the Oireachtas: the Ceann Comhairle from 1919 to 26 June 1997 (those from that day are in ireland-governments.json), the Leas-Cheann Comhairle from 1919, and the Cathaoirleach and Leas-Chathaoirleach of Seanad Éireann from 1922. Each election is cited to the Official Report of its day, with the list in a Wikipedia article as the second source. Facts only. Written by scripts/ingest/facts/import_oireachtas_chairs.py. Schema: data/schemas/tenures.schema.json.', 'tenures': tenures})


if __name__ == '__main__':
    main()
