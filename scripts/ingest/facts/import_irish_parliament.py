#!/usr/bin/env python3
"""Load the Parliament of Ireland before the Union (to 31 December 1800), the Chief Secretaries for
Ireland (1566-1922) and the Irish representative peers (1800-1961) into the facts model.

Inputs (all outside the repository, read only):
  --staging    the staged extraction (facts.csv: one fact per row, each with its printed page and
               full citation), from journal articles (owner approval 3 Dec 2026).
               Facts only: names, seats, offices and dates; no text of any article is copied.
  --catalogue  the catalogue of those articles (catalogue.sqlite), for each article's DOI.
  --hop        the History of Parliament archive (archive.sqlite): the "MP [I]" years of members'
               biographies (facts only, cited to the biography; owner cleared 1 Oct 2026).
  --records    a records build (civgraph-records.sqlite), read for the published UK House of
               Commons candidacies of 1801-1859 that link a member to the person Civgraph holds.

Output (docs/facts-model.md, "The Parliament of Ireland before 1801"):
  data/offices/offices.json                           four institutions and their offices
  data/offices/tenures/irish-parliament.json          the tenures, each cited
  data/elections/persons/non-candidate-persons.json   the people Civgraph did not hold (900001 block)
  data/elections-source/data/elections/irish-house-of-commons/<date>/<seat>.json and
  data/elections-source/data/elections_index.json     the polls a source dates to the day
  <report dir>/unmapped.csv, links.csv                what was not loaded and why; every person link
The run merges with what other steps and hands added (write_polls, keep_tagged_citations): poll files of the body
that are not its own POLLS, with their dates in the index, and citations tagged '@<step>' on its tenures, are kept.

Persons. A man is joined to a person Civgraph holds only on evidence beyond the name: the History
of Parliament biography Civgraph already links to him (hop-person-links.json) agreeing on name and
life years, or his seat at the Union (the members Civgraph files on 1 January 1801) or a later UK
seat in the same constituency and years. Otherwise he is a new person. Mentions of one man in
different articles are joined when the name agrees AND the life years agree or the same seat in
overlapping years; a name alone never joins. A member a filed poll names is left to the poll (his
candidate id is assigned at the person-id re-stamp) and his other rows are listed as unmapped.

Usage:
  python scripts/ingest/facts/import_irish_parliament.py --staging PATH --catalogue PATH --hop PATH
         --records PATH --report DIR [--write]
"""
import argparse
import collections
import csv
import html
import json
import os
import re
open_sqlite_handle = __import__('runpy').run_path(str(__import__('pathlib').Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
TENURES_FILE = os.path.join(REPO, 'data', 'offices', 'tenures', 'irish-parliament.json')
NONCAND_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'non-candidate-persons.json')
HOP_LINKS_FILE = os.path.join(REPO, 'data', 'elections', 'hop', 'hop-person-links.json')
ELECTIONS_DIR = os.path.join(REPO, 'data', 'elections-source', 'data', 'elections')
INDEX_FILE = os.path.join(REPO, 'data', 'elections-source', 'data', 'elections_index.json')
BODY = 'irish-house-of-commons'
BODY_NAME = 'Irish House of Commons'
FIRST_NEW_ID = 900171  # the first id after the registered persons of 30 Nov 2026
NEXT_BLOCK = 902001    # the journal-articles import (import_journal_offices.py) registers from here: kept as they are

# ---------------------------------------------------------------- constituencies (1692-1800 and earlier)
COUNTIES = ['Antrim', 'Armagh', 'Carlow', 'Cavan', 'Clare', 'Cork', 'Donegal', 'Down', 'Dublin', 'Fermanagh',
            'Galway', 'Kerry', 'Kildare', 'Kilkenny', "King's County", 'Leitrim', 'Limerick', 'Londonderry',
            'Longford', 'Louth', 'Mayo', 'Meath', 'Monaghan', "Queen's County", 'Roscommon', 'Sligo',
            'Tipperary', 'Tyrone', 'Waterford', 'Westmeath', 'Wexford', 'Wicklow']
# The boroughs as Hayton, Parliamentary History 24 (2005), classes them, with the cities named as
# Civgraph names them after 1801 where they continued.
BOROUGHS = ['Antrim', 'Ardee', 'Ardfert', 'Armagh', 'Askeaton', 'Athboy', 'Athenry', 'Athlone', 'Athy', 'Augher',
            'Ballynakill', 'Ballyshannon', 'Baltimore', 'Baltinglass', 'Banagher', 'Bandon', 'Bangor', 'Bannow',
            'Belfast', 'Belturbet', 'Blessington', 'Boyle', 'Callan', 'Carlingford', 'Carlow', 'Carrick-on-Shannon',
            'Carrickfergus', 'Carysfort', 'Cashel', 'Castlebar', 'Castlemartyr', 'Cavan', 'Charlemont', 'Charleville',
            'Clogher', 'Clonakilty', 'Clonmel', 'Clonmines', 'Coleraine', 'Cork City', 'Londonderry City', 'Dingle',
            'Donegal', 'Doneraile', 'Downpatrick', 'Drogheda', 'Dublin City', 'Duleek', 'Dundalk', 'Dungannon',
            'Dungarvan', 'Dunleer', 'Ennis', 'Enniscorthy', 'Enniskillen', 'Fethard (County Tipperary)',
            'Fethard (County Wexford)', 'Fore', 'Galway', 'Gorey', 'Gowran', 'Granard', 'Harristown', 'Hillsborough',
            'Inistioge', 'Jamestown', 'Kells', 'Kilbeggan', 'Kildare', 'Kilkenny City', 'Killybegs', 'Killyleagh',
            'Kilmallock', 'Kinsale', 'Knocktopher', 'Lanesborough', 'Lifford', 'Limavady', 'Limerick City', 'Lisburn',
            'Lismore', 'Longford', 'Mallow', 'Maryborough', 'Midleton', 'Monaghan', 'Mullingar', 'Naas', 'Navan',
            'New Ross', 'Newcastle', 'Newry', 'Newtownards', 'Old Leighlin', 'Philipstown', 'Portarlington',
            'Randalstown', 'Rathcormack', 'Ratoath', 'Roscommon', 'Sligo', 'St Canice', 'St Johnstown (County Donegal)',
            'St Johnstown (County Longford)', 'Strabane', 'Swords', 'Taghmon', 'Tallow', 'Thomastown', 'Tralee', 'Trim',
            'Tuam', 'Tulsk', 'Waterford City', 'Wexford', 'Wicklow', 'Youghal']
UNIVERSITY = 'Dublin University'


def fold(text):
    text = unicodedata.normalize('NFKD', text or '')
    text = ''.join(c for c in text if not unicodedata.combining(c))
    return text.replace('’', "'").replace('‘', "'").replace('�', "'")


def slug(text):
    return re.sub(r'[^a-z0-9]+', '-', fold(text).lower().replace("'", '')).strip('-')


def constituency_names():
    names = {}
    for c in COUNTIES:
        names['County ' + c] = 'county'
    for b in BOROUGHS:
        names[b] = 'borough'
    names[UNIVERSITY] = 'university'
    return names


CONSTITUENCIES = constituency_names()
_ALIASES = {
    'tcd': UNIVERSITY, 'dublin university': UNIVERSITY, 'dublin university (trinity college)': UNIVERSITY,
    'trinity college': UNIVERSITY, 'dublin': 'Dublin City', 'city of dublin': 'Dublin City', 'dublin city': 'Dublin City',
    'cork': 'Cork City', 'cork city': 'Cork City', 'derry': 'Londonderry City', 'londonderry city': 'Londonderry City',
    'city of londonderry': 'Londonderry City', 'kilkenny': 'Kilkenny City', 'kilkenny city': 'Kilkenny City',
    'limerick': 'Limerick City', 'limerick city': 'Limerick City', 'waterford': 'Waterford City',
    'waterford city': 'Waterford City', 'ballinakill': 'Ballynakill', 'inistiogue': 'Inistioge',
    'rathcormac': 'Rathcormack', 'bandon bridge': 'Bandon', 'kinsale town': 'Kinsale', 'clogher city': 'Clogher',
    'town of coleraine': 'Coleraine', 'manor of mullingar': 'Mullingar', 'fethard (co. tipperary)': 'Fethard (County Tipperary)',
    'fethard (co. wexford)': 'Fethard (County Wexford)', 'fethard, co. wexford': 'Fethard (County Wexford)',
    'st johnston (co. donegal)': 'St Johnstown (County Donegal)', 'st johnstown, co. donegal': 'St Johnstown (County Donegal)',
    'st johnstown (co. longford)': 'St Johnstown (County Longford)', 'st johnstown, co. longford': 'St Johnstown (County Longford)',
    'antrim (borough)': 'Antrim', 'antrim borough': 'Antrim', 'atherdee': 'Ardee', 'newtown': 'Newtownards',
    'mon-aghan': 'Monaghan',
}


# King's County and Queen's County as the sources print them, with "County" or "Co." or neither, an
# apostrophe or none (Westminster's contests of 1801-59 are named "King's County" and "Queen's County",
# which the county pattern used to read as a county named "King's" and refuse), and by their later
# names, Offaly and Laois (Leix).
_SHIRES = {}
for _forms, _seat in ((("king's", 'kings', 'offaly'), "County King's County"),
                      (("queen's", 'queens', 'laois', 'leix'), "County Queen's County")):
    for _f in _forms:
        _SHIRES[_f] = _seat
        _SHIRES[_f + ' county'] = _seat


def resolve_constituency(raw):
    """A seat as an article prints it -> (Civgraph's name, None) or (None, why)."""
    s = fold(raw).strip()
    s = re.sub(r'^MP (?:\[I\] )?(?:for )?', '', s)
    if not s or 'not stated' in s or ' or ' in s or ' and ' in s:
        return None, 'seat not stated or not one seat'
    s = re.sub(r'\s+B\.$', '', s)
    s = re.sub(r'^(?:bor\.|borough|city) of ', '', s, flags=re.I)
    s = re.sub(r' (?:borough|B\.)$', '', s, flags=re.I)
    low = re.sub(r'\bst\.\s*', 'st ', s.lower().strip())  # "St. Canice" is St Canice
    if low in _ALIASES:
        return _ALIASES[low], None
    shire = _SHIRES.get(re.sub(r'\s+(?:county|co\.?)$', '', low))
    if shire:
        return shire, None
    m = re.match(r'^(?:co\.?|county)\s+(.+)$', low) or re.match(r'^(.+?)\s+(?:county|co\.?)$', low)
    if m:
        name = m.group(1).strip()
        name = re.sub(r'\s+(?:county|co\.?)$', '', name)
        if name in _SHIRES:
            return _SHIRES[name], None
        for c in COUNTIES:
            if c.lower() == name:
                return 'County ' + c, None
        if name in ('londonderry', 'derry'):
            return 'County Londonderry', None
        return None, 'county not recognised'
    for b in BOROUGHS:
        if b.lower() == low:
            return b, None
    return None, 'not a seat of the Irish House of Commons'


def constituency_display(name):
    if name in ("County King's County", "County Queen's County"):
        return name[len('County '):]
    return name


# ---------------------------------------------------------------- names
HONORIFICS = {'sir', 'hon', 'rt', 'right', 'the', 'dr', 'capt', 'captain', 'col', 'colonel', 'major', 'general',
              'mr', 'rev', 'ald', 'alderman', 'lt', 'lieut', 'lt-col', 'hon.', 'revd', 'lord'}
# one man's name as two sources spell it (Dennehy 2009 and McGrath 2020 on the Speaker of 1634)
SPELLINGS = {'catlin': 'catelin'}
SUFFIXES = {'bt', 'bart', 'jr', 'jun', 'junior', 'sr', 'snr', 'sen', 'esq', 'kb', 'lld', 'll', 'd', 'kc', 'mp', 'jnr', 'junr'}


def parse_life(person):
    """'Samuel Burton (1687-1733)' -> ('Samuel Burton', born, died)."""
    born = died = None
    person = re.sub(r'\s*\((?:see|later|from|afterwards|the younger|not)\b[^)]*\)', '', person, flags=re.I)
    m = re.search(r'\(([^)]*\d{4}[^)]*)\)', person)
    if m:
        inner = fold(m.group(1)).replace('–', '-').replace('—', '-')
        mm = re.match(r'^\s*(?:c\.|\?|b\.\s*)?\s*(\d{4})\s*-\s*(\d{2,4})\s*$', inner)
        if mm:
            born = mm.group(1)
            d = mm.group(2)
            died = d if len(d) == 4 else born[:4 - len(d)] + d
        mm = re.match(r'^\s*d\.\s*(\d{4})\s*$', inner)
        if mm:
            died = mm.group(1)
        person = (person[:m.start()] + person[m.end():]).strip()
    return re.sub(r'\s+', ' ', person).strip(' ,'), born, died


def person_name(printed):
    """'Bishop of Kildare (Welbore Ellis)' -> 'Welbore Ellis, Bishop of Kildare'; '[William] Power' -> 'William Power'."""
    s = re.sub(r'\[([^\]]*)\]', r'\1', re.sub(r'^see\s+', '', printed.strip(), flags=re.I))
    m = re.match(r'^((?:Arch)?[Bb]ishop of [^()]+?|Primate)\s*\(([^)]+)\)\s*$', s)
    if m:
        s = f'{m.group(2)}, {m.group(1)}'
    return s


def name_key(display):
    """(first forename, surname), folded, or None: honorifics, ordinals, suffixes and residences dropped."""
    s = fold(display).lower()
    s = re.sub(r'\([^)]*\)', ' ', s)
    s = re.split(r'\s+of\s+|,', s)[0]
    toks = [t for t in re.split(r"[\s.]+", s) if t]
    toks = [t for t in toks if t not in HONORIFICS and t not in SUFFIXES and not re.match(r'^\d+(st|nd|rd|th)?$', t)]
    toks = [t.strip("'") for t in toks if t.strip("'")]
    toks = [SPELLINGS.get(t, t) for t in toks]
    if len(toks) < 2:
        return None
    return (toks[0], toks[-1])


def year(value):
    m = re.match(r'^(\d{4})', value or '')
    return int(m.group(1)) if m else None


def clean_date(value):
    """An ISO date as precise as given, or None (ranges such as '1640-1641' keep their first year)."""
    v = (value or '').strip()
    m = re.match(r'^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?', v)
    if not m:
        return None
    if m.group(2) and not (1 <= int(m.group(2)) <= 12):
        return m.group(1)
    if re.match(r'^\d{4}-\d{4}', v) or re.match(r'^\d{4}/', v):
        return m.group(1)
    return '-'.join(g for g in m.groups() if g)


def precision(date):
    return None if not date else {4: 'year', 7: 'month', 10: 'day'}[len(date)]


def conflict(a, b):
    """Two life years that disagree by more than a year."""
    return a is not None and b is not None and abs(int(a) - int(b)) > 1


# ---------------------------------------------------------------- citations
class Citations:
    def __init__(self, catalogue):
        self.meta = {}
        if catalogue:
            con = open_sqlite_handle(catalogue, read_only=True)
            for fname, doi in con.execute('select fname, doi from catalogue'):
                self.meta[fname] = doi
            con.close()

    def article(self, row):
        title = re.sub(r'\s+', ' ', fold(row['citation'])).strip()
        title = title.lstrip(', ').strip()
        cit = {'kind': 'academic', 'title': title}
        page = re.sub(r'\s', '', (row.get('page') or '').replace('–', '-'))
        if re.match(r'^[0-9ivxlc]+(-[0-9ivxlc]+)?$', page):
            cit['page'] = page
        doi = row.get('doi') or self.meta.get(row['fname'])
        if doi:
            cit['url'] = 'https://doi.org/' + doi
        cit['fact'] = row['fact_id']
        return cit


def hop_citation(rec):
    vol = rec['vol']
    titles = {'1660-1690': ('The History of Parliament: the House of Commons 1660-1690', 'B. D. Henning', 1983),
              '1690-1715': ('The History of Parliament: the House of Commons 1690-1715', 'D. Hayton, E. Cruickshanks and S. Handley', 2002),
              '1715-1754': ('The History of Parliament: the House of Commons 1715-1754', 'R. Sedgwick', 1970),
              '1754-1790': ('The History of Parliament: the House of Commons 1754-1790', 'L. Namier and J. Brooke', 1964),
              '1790-1820': ('The History of Parliament: the House of Commons 1790-1820', 'R. Thorne', 1986),
              '1820-1832': ('The History of Parliament: the House of Commons 1820-1832', 'D. R. Fisher', 2009)}
    t, ed, yr = titles[vol]
    return {'kind': 'web', 'title': f'{t}, ed. {ed} ({yr}), member biography: {rec["heading"]}',
            'publisher': 'History of Parliament Trust', 'url': rec['url']}


# ---------------------------------------------------------------- mentions
class Mention:
    """One man as one source names him."""
    __slots__ = ('mid', 'source', 'display', 'printed', 'key', 'born', 'died', 'seats', 'offices', 'snapshots',
                 'hop', 'link', 'citations', 'uk_seats', 'poll', 'rows')

    def __init__(self, mid, source, printed):
        self.mid = mid
        self.source = source
        self.printed = printed
        self.display, self.born, self.died = parse_life(person_name(printed))
        # what is left in brackets describes him ("(Chief Baron)", "(Buttevant)"): his name is outside them
        self.display = re.sub(r'\s+', ' ', re.sub(r'\s*\([^)]*\)', '', self.display)).strip(' ,') or self.display
        self.key = name_key(self.display)
        self.seats = []      # (constituency, start, end, began, ended, citation, row)
        self.offices = []    # (office id, start, end, startBy, note, citation, began, ended)
        self.snapshots = []  # (constituency or None, date, citation)
        self.uk_seats = []   # (constituency name, start year, end year)
        self.hop = None
        self.link = None
        self.citations = []
        self.poll = False
        self.rows = []

    def years(self):
        out = []
        for s in self.seats:
            out += [y for y in (year(s[1]), year(s[2])) if y]
        for s in self.snapshots:
            if year(s[1]):
                out.append(year(s[1]))
        for o in self.offices:
            out += [y for y in (year(o[1]), year(o[2]), year(o[3])) if y]
        return out


class UnionFind:
    def __init__(self):
        self.parent = {}

    def find(self, x):
        self.parent.setdefault(x, x)
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[max(ra, rb)] = min(ra, rb)


# ---------------------------------------------------------------- the polls a source dates to the day
POLLS = [
    {'date': '1749-11-11', 'constituency': 'Dublin City', 'seats': 2, 'kind': 'by-election', 'facts': [
        'j.1750-0206.1983.tb00516.x#1', 'j.1750-0206.1983.tb00516.x#2', 'j.1750-0206.1983.tb00516.x#3', 'j.1750-0206.1983.tb00516.x#4'],
     'note': 'Two vacancies (Somerville died 16 Aug 1748, Pearson died 12 May 1749); the poll opened 24 Oct and closed 11 Nov 1749, and the sheriffs declared Cooke and Latouche elected on 16 Nov. On 18 Dec 1749 the House unseated Latouche on petition (112 to 60) and seated Charles Burton.'},
    {'date': '1755-10-20', 'constituency': 'Navan', 'seats': 1, 'kind': 'by-election', 'facts': [
        's002112140000585x#1', 's002112140000585x#2'],
     'note': 'Polled by the freemen. Hamilton petitioned on 1 Nov 1755; the House unseated Preston and seated Richard Hamilton, 105 votes to 99.'},
    {'date': '1761-05-19', 'constituency': 'County Westmeath', 'seats': 2, 'kind': 'general', 'facts': [
        '27728212#1', '27728212#2', '27728212#3'],
     'note': 'Poll at Mullingar, 11 to 19 May 1761 (the day it closed). Gustavus Lambert was also nominated; no votes are given for him.'},
    {'date': '1767-11-11', 'constituency': 'County Louth', 'seats': 1, 'kind': 'by-election', 'facts': [
        '27736856#1', '27736856#2'],
     'note': 'Poll at Dundalk, 9 to 11 Nov 1767 (the day it closed); the vacancy followed Anthony Foster\'s appointment as Lord Chief Baron.'},
]


def split_name(display):
    d = re.sub(r'\s*\([^)]*\)', '', display).strip()
    parts = d.split()
    return ' '.join(parts[:-1]), parts[-1]


def poll_files(rows_by_id, cites):
    files = []
    for poll in POLLS:
        group = []
        for i, fid in enumerate(poll['facts']):
            r = rows_by_id[fid]
            name = re.sub(r'\s+', ' ', r['candidate']).strip()
            first, last = split_name(name)
            elected = r['elected'] == 'True'
            group.append({'Candidate_First_Pref_Votes': r['votes'], 'Candidate_Id': '', 'Constituency_Number': '',
                          'Count_Number': '1', 'Firstname': first, 'Occurred_On_Count': '', 'Party_Colour': '#888888',
                          'Party_Name': '', 'Status': 'Elected' if elected else 'Not elected', 'Surname': last,
                          'Total_Votes': r['votes'], 'Transfers': '0.00', 'candidateName': name, 'id': i})
        first_row = rows_by_id[poll['facts'][0]]
        cit = cites.article(first_row)
        source = {'title': cit['title'], 'kind': 'academic'}
        if cit.get('url'):
            source['url'] = cit['url']
        pages = sorted({rows_by_id[f]['page'] for f in poll['facts']})
        source['note'] = 'p. ' + ', '.join(pages) + '; facts only, the article is not reproduced'
        doc = {'Constituency': {'countInfo': {'Constituency_Name': poll['constituency'], 'Constituency_Number': '',
                                              'Number_Of_Seats': str(poll['seats']), 'Spoiled': '', 'Total_Electorate': '',
                                              'Total_Poll': '', 'Valid_Poll': ''}, 'countGroup': group},
               'kind': poll['kind'], 'sources': [source], 'checked': 'figures read from the article\'s page',
               'partyLabels': 'none-recorded', 'pollDate': poll['date'], 'note': poll['note']}
        files.append((poll, doc))
    return files


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--staging', required=True)
    ap.add_argument('--catalogue')
    ap.add_argument('--hop')
    ap.add_argument('--records')
    ap.add_argument('--report', required=True)
    ap.add_argument('--write', action='store_true')
    args = ap.parse_args()
    cites = Citations(args.catalogue)
    rows = list(csv.DictReader(open(args.staging, encoding='utf-8')))
    rows_by_id = {r['fact_id']: r for r in rows}
    unmapped = []

    def skip(row, why):
        unmapped.append({'fact_id': row['fact_id'], 'type': row['fact_type'], 'person': row.get('person') or row.get('candidate'),
                         'office': row.get('office'), 'start': row.get('start'), 'end': row.get('end'),
                         'in_post': row.get('in_post'), 'why': why})

    mentions = {}

    def mention(source, printed):
        k = (source, printed)
        if k not in mentions:
            mentions[k] = Mention(f'{source}|{printed}', source, printed)
        return mentions[k]

    # life facts first, so a man's born/died join his mention
    life = collections.defaultdict(dict)
    for r in rows:
        if r['fact_type'] == 'person_fact' and r['attribute'] in ('born', 'died') and r['person']:
            y = year(r['value'] or r['date'])
            if y:
                life[(r['fname'], r['person'])][r['attribute']] = str(y)

    for r in rows:
        if r['fact_type'] != 'office_holding' or not r['person']:
            continue
        office, inst = fold(r['office']), fold(r['institution'])
        start, end, in_post = clean_date(r['start']), clean_date(r['end']), clean_date(r['in_post'])
        if start and end and end < start:
            skip(r, 'end before start')
            continue
        if re.search(r'not given|unnamed|unknown', r['person'], re.I):
            skip(r, 'no name')
            continue
        if re.search(r'\(or |\bor\b [A-Z]', r['person']):
            skip(r, 'the source is not sure of the name')
            continue
        m = mention(r['fname'], r['person'].strip())
        lf = life.get((r['fname'], r['person']), {})
        m.born = m.born or lf.get('born')
        m.died = m.died or lf.get('died')
        cit = cites.article(r)
        if r['confidence'] == 'low':
            skip(r, 'low confidence')
            continue
        if office.startswith('MP') and ('UK House of Commons' in inst or (year(start) or 0) >= 1801):
            seat, _ = resolve_constituency(office)
            if seat:
                m.uk_seats.append((seat, year(start), year(end) or year(start)))
            skip(r, 'a UK House of Commons seat: used only to identify the man')
            continue
        if office.startswith('MP') and ('Irish House of Commons' in inst or not inst or inst == 'Irish Parliament'):
            if re.search(r'\[(E|GB|E & GB)\]|Great Britain|England|English', office):
                skip(r, 'a seat outside Ireland')
                continue
            if (year(start) or year(in_post) or 0) > 1800:
                skip(r, 'after the Union')
                continue
            seat, why = resolve_constituency(office)
            if not seat:
                if why == 'seat not stated or not one seat' or office.startswith('MP [I]'):
                    m.snapshots.append((None, start or in_post, cit, r, end))
                else:
                    skip(r, why)
                continue
            if start:
                m.seats.append((seat, start, end, r['began'], r['ended'], cit, r))
            elif in_post or end:
                m.snapshots.append((seat, in_post or end, cit, r, None))
            else:
                skip(r, 'no date')
            continue
        if office == 'Speaker of the Irish House of Commons':
            if start or in_post:
                m.offices.append(('irish-commons-speaker', start, end, None if start else in_post, None, cit, r['began'], r['ended']))
            else:
                skip(r, 'no date')
            continue
        if office == 'Chief Secretary for Ireland':
            if start and 's0021121400027231' in r['fname']:
                note = re.sub(r'^viceroy:\s*', 'Viceroy: ', r['note']) if r['note'].startswith('viceroy') else None
                m.offices.append(('chief-secretary-ireland', start, end, None, note, cit, 'appointed', None))
            else:
                m.offices.append(('chief-secretary-ireland?', start, end, in_post, None, cit, None, None))
            continue
        if office.startswith('Member of the Irish House of Lords'):
            if TITLE_ONLY.match(r['person'].strip()) and ',' not in re.sub(r'\([^)]*\)', '', r['person']):
                skip(r, 'a peer named by his title only: not identifiable as one man')
                continue
            m.offices.append(('irish-lords-member', start, end, None if start else in_post, None, cit, None, None))
            continue
        if office == 'Irish representative peer':
            # only the complete list (Parliamentary History 2009, ch. 3) makes a tenure; the others cite it
            oid = 'irish-representative-peer' if r['fname'] == '1750-0206.12129.pdf' else 'irish-representative-peer?'
            m.offices.append((oid, start, end, None if start else in_post, None, cit, 'elected', None))
            continue
        skip(r, 'office out of scope (only Commons seats, Speakers, Chief Secretaries, Lords and representative peers)')

    # ---- poll candidates: their mentions stay with the poll
    poll_keys, poll_printed = set(), set()
    for poll in POLLS:
        for fid in poll['facts']:
            r = rows_by_id[fid]
            poll_printed.add((r['fname'], r['candidate'].strip()))
            k = name_key(r['candidate'])
            if k:
                poll_keys.add((k, poll['constituency'], int(poll['date'][:4])))

    # ---- History of Parliament: the "MP [I]" years of each biography
    hop_recs = load_hop(args.hop) if args.hop else []
    hop_links = {l['url']: l for l in json.load(open(HOP_LINKS_FILE, encoding='utf-8'))['links']}
    for rec in hop_recs:
        m = mention('hop', rec['url'])
        m.display, m.born, m.died = rec['display'], rec['born'], rec['died']
        m.key = name_key(rec['display'])
        m.hop = rec
        link = hop_links.get(rec['url'])
        if link and link.get('personId'):
            m.link = (str(link['personId']), f"History of Parliament biography {rec['url']} (linked to this person in data/elections/hop/hop-person-links.json, by {link['method']})")
        for a, b in rec['ranges']:
            m.snapshots.append((None, str(a), hop_citation(rec), None, str(b)))
        for a, b in rec['rep_peer']:
            m.offices.append(('irish-representative-peer?', str(a), str(b) if b else None, None, None, hop_citation(rec), 'elected', None))

    # ---- join mentions of one man
    uf = UnionFind()
    allm = list(mentions.values())
    by_key = collections.defaultdict(list)
    for m in allm:
        uf.find(m.mid)
        if m.key:
            by_key[m.key].append(m)

    def seats_overlap(a, b):
        for sa in a.seats + [(s[0], s[1], s[1]) for s in a.snapshots if s[0]]:
            for sb in b.seats + [(s[0], s[1], s[1]) for s in b.snapshots if s[0]]:
                if sa[0] != sb[0]:
                    continue
                a0, a1 = year(sa[1]), year(sa[2]) or year(sa[1])
                b0, b1 = year(sb[1]), year(sb[2]) or year(sb[1])
                # the same seat within ten years, neither side outside the other's lifetime
                if a0 and b0 and a0 - 10 <= b1 and b0 - 10 <= a1 and alive(a, b0, b1) and alive(b, a0, a1):
                    return True
        return False

    def alive(m, y0, y1):
        return not ((m.died and y0 > int(m.died)) or (m.born and y1 < int(m.born) + 16))

    def service_overlap(a, b):
        ya, yb = a.years(), b.years()
        return ya and yb and min(ya) - 1 <= max(yb) and min(yb) - 1 <= max(ya)

    def same_office(a, b):
        for oa in a.offices:
            for ob in b.offices:
                if oa[0] == ob[0] == 'irish-commons-speaker':
                    return True  # one Speaker of the name: the Speakers are a short, known list
                if oa[0].rstrip('?') == ob[0].rstrip('?'):
                    a0 = year(oa[1] or oa[3]); b0 = year(ob[1] or ob[3])
                    a1 = year(oa[2]) or a0; b1 = year(ob[2]) or b0
                    if a0 and b0 and a0 - 1 <= b1 and b0 - 1 <= a1:
                        return True
        return False

    for key, ms in by_key.items():
        for i, a in enumerate(ms):
            for b in ms[i + 1:]:
                if a.source == b.source and a.source != 'hop':
                    if a.printed == b.printed:
                        uf.union(a.mid, b.mid)
                    continue
                if conflict(a.born, b.born) or conflict(a.died, b.died):
                    continue
                if fold(a.printed).lower() == fold(b.printed).lower() and any(o[0] == 'irish-lords-member' for o in a.offices) \
                        and any(o[0] == 'irish-lords-member' for o in b.offices):
                    uf.union(a.mid, b.mid)  # a peer or bishop printed alike, name and title or see
                    continue
                lives = (a.born and b.born and not conflict(a.born, b.born)) or (a.died and b.died and not conflict(a.died, b.died))
                if a.hop and b.hop:
                    if hop_slug(a.hop['url']) == hop_slug(b.hop['url']):
                        uf.union(a.mid, b.mid)  # one man's biographies in two volumes
                    continue
                if lives and (service_overlap(a, b) or a.hop or b.hop):
                    uf.union(a.mid, b.mid)
                elif seats_overlap(a, b) or same_office(a, b):
                    uf.union(a.mid, b.mid)
                elif (a.hop or b.hop) and service_overlap(a, b) and any(m.seats or any(x[0] for x in m.snapshots) for m in (a, b)):
                    uf.union(a.mid, b.mid)

    clusters = collections.defaultdict(list)
    for m in allm:
        clusters[uf.find(m.mid)].append(m)
    # a cluster that holds two biographies is two men fused: break it up again (each mention alone)
    fixed = {}
    for cid, ms in list(clusters.items()):
        if len({hop_slug(m.hop['url']) for m in ms if m.hop}) > 1:
            for m in ms:
                fixed[m.mid] = [m]
        else:
            fixed[cid] = ms
    clusters = fixed

    # ---- links to persons Civgraph holds
    union_members, uk_members = load_records(args.records)
    links = []
    people = []
    for cid, ms in sorted(clusters.items()):
        person = Person(ms)
        # poll candidates
        if any((m.source, m.printed) in poll_printed for m in ms) or person.key and any(
                (person.key, s[0], y) in poll_keys for s in person.all_seats() if year(s[1])
                              for y in range(year(s[1]) - 1, (year(s[2]) or year(s[1])) + 2)):
            for m in ms:
                for s in m.seats:
                    skip(s[6], 'this member is a candidate at a filed poll; his rows wait for his candidate id (person-id re-stamp)')
            continue
        hop_links_ = sorted({m.link for m in ms if m.link})
        if len({pid for pid, _ in hop_links_}) == 1:
            person.link = (hop_links_[0][0], '; '.join(ev for _, ev in hop_links_))  # his biographies in two volumes
        elif hop_links_:
            person.ambiguous = 'History of Parliament biographies linked to two persons: ' + ', '.join(sorted({p for p, _ in hop_links_}))
        if not person.link and person.key:
            found = set()
            for s in person.all_seats():
                if (year(s[2]) or 0) >= 1797 or (year(s[1]) or 0) >= 1797:
                    for pid, name in union_members.get(s[0], []):
                        if name_key(name) == person.key:
                            found.add((pid, f'member for {s[0]} at the Union: Civgraph files him for that seat on 1 January 1801'))
            for m in ms:
                for seat, a, b in m.uk_seats:
                    for pid, name, y in uk_members.get(seat, []):
                        if name_key(name) == person.key and a and a - 1 <= y <= (b or a) + 1:
                            found.add((pid, f'UK House of Commons member for {seat} in {y}, as {m.source} gives his later seat'))
            pids = {f[0] for f in found}
            if len(pids) == 1:
                person.link = (pids.pop(), '; '.join(sorted(f[1] for f in found)))
            elif len(pids) > 1:
                person.ambiguous = 'more than one person Civgraph holds fits: ' + ', '.join(sorted(pids))
        people.append(person)

    # ---- one person Civgraph holds is one man, however many clusters reached him
    by_link = {}
    for person in people:
        if person.link:
            other = by_link.get(person.link[0])
            if other:
                other.ms.extend(person.ms)
                person.merged_into = other
            else:
                by_link[person.link[0]] = person
    people = [p for p in people if p.merged_into is None]

    # ---- representative peers: join the complete list's titles to the personal names of the others
    join_rep_peers(people)

    # ---- tenures
    tenures, persons_new = [], []
    next_id = FIRST_NEW_ID
    existing = json.load(open(NONCAND_FILE, encoding='utf-8'))
    keep = [p for p in existing['persons'] if int(p['personId']) < FIRST_NEW_ID]
    keep_after = [p for p in existing['persons'] if int(p['personId']) >= NEXT_BLOCK]
    existing_before = [p for p in existing['persons'] if FIRST_NEW_ID <= int(p['personId']) < NEXT_BLOCK]
    people.sort(key=lambda p: (fold(p.display).lower(), p.first_year() or 9999))
    for person in people:
        if person.merged_into is not None:
            continue
        anchored = any(m.seats or m.hop or any(s[0] for s in m.snapshots) or any(not o[0].endswith('?') for o in m.offices)
                       for m in person.ms)
        if not anchored:
            for m in person.ms:
                for s in m.snapshots:
                    if s[3]:
                        skip(s[3], 'named without a seat in a list, and in no other source with his seat, office or life years: not identifiable')
            continue
        ts = person.tenures(skip)
        if not ts:
            continue
        if person.link:
            pid = person.link[0]
            links.append({'personId': pid, 'name': person.display, 'evidence': person.link[1],
                          'mentions': ' | '.join(sorted({m.source for m in person.ms}))})
            matched = person.link[1]
        else:
            pid = str(next_id)
            next_id += 1
            matched = 'new person: ' + ('; '.join(person.evidence) or 'one source')
            if person.ambiguous:
                links.append({'personId': pid, 'name': person.display, 'evidence': 'NOT linked: ' + person.ambiguous, 'mentions': ''})
            persons_new.append(person.registration(pid, ts))
        for t in ts:
            t['personId'] = pid
            t['matchedBy'] = matched
            t['id'] = f"{t['officeId']}:{pid}:{t['start'] or ('by-' + t['startBy'] if t.get('startBy') else 'to-' + t['end'])}"
            tenures.append(t)
    # unique ids
    seen = collections.Counter()
    for t in tenures:
        seen[t['id']] += 1
        if seen[t['id']] > 1:
            t['id'] += f':{seen[t["id"]]}'
    used_offices = {t['officeId'] for t in tenures}

    offices_doc = json.load(open(OFFICES_FILE, encoding='utf-8'))
    inst, offs = build_offices(used_offices)
    ours = {i['id'] for i in inst} | {o['id'] for o in offs}
    offices_doc['institutions'] = [i for i in offices_doc['institutions'] if i['id'] not in ours] + inst
    offices_doc['offices'] = [o for o in offices_doc['offices'] if o['id'] not in ours] + offs
    file_decided_seats(tenures)
    tenures.sort(key=lambda t: (t['officeId'], t['start'] or t.get('startBy') or t['end'] or '', t['id']))
    lost = keep_tagged_citations(tenures, json.load(open(TENURES_FILE, encoding='utf-8'))['tenures'])
    if lost and args.write:
        sys.exit(f'FAIL: {len(lost)} tenure(s) another step cites on would be dropped (first: {lost[0]}); '
                 'their citations are never overwritten')
    tenures_doc = {'schemaVersion': 1, 'description': TENURES_DESCRIPTION, 'tenures': tenures}
    if next_id > NEXT_BLOCK:
        sys.exit(f'FAIL: the new persons run into the block of the journal-articles import ({NEXT_BLOCK})')
    existing['persons'] = keep + persons_new + keep_after
    polls = poll_files(rows_by_id, cites)

    counts = collections.Counter(t['officeId'].split('-')[0] + ('-member' if t['officeId'].startswith('irish-commons-') and t['officeId'] not in ('irish-commons-speaker',) else '') for t in tenures)
    print(f'tenures {len(tenures)}: ' + ', '.join(f'{k} {v}' for k, v in sorted(collections.Counter(
        ('irish-commons seat' if t['officeId'].startswith('irish-commons-') and t['officeId'] not in ('irish-commons-speaker', 'irish-commons-member') else t['officeId']) for t in tenures).items())))
    print(f'offices {len(offs)} (of which constituency seats {sum(1 for o in offs if o["kind"] == "member" and o["id"].startswith("irish-commons-") and o["id"] != "irish-commons-member")})')
    print(f'new persons {len(persons_new)} ({FIRST_NEW_ID}-{next_id - 1}); linked to persons Civgraph holds {sum(1 for l in links if not l["evidence"].startswith("NOT"))}')
    print(f'polls {len(polls)}; unmapped rows {len(unmapped)}')
    os.makedirs(args.report, exist_ok=True)
    with open(os.path.join(args.report, 'unmapped.csv'), 'w', encoding='utf-8', newline='') as fh:
        w = csv.DictWriter(fh, ['fact_id', 'type', 'person', 'office', 'start', 'end', 'in_post', 'why'])
        w.writeheader()
        w.writerows(unmapped)
    with open(os.path.join(args.report, 'links.csv'), 'w', encoding='utf-8', newline='') as fh:
        w = csv.DictWriter(fh, ['personId', 'name', 'evidence', 'mentions'])
        w.writeheader()
        w.writerows(links)
    moved = moved_published_ids(existing_before, persons_new)
    if moved and args.write:
        sys.exit(f'FAIL: this run would give {len(moved)} published person id(s) to another man or drop them '
                 f'(first: {moved[0]}). The ids 900171-901513 were published on 4 Dec 2026 (5375ea7c87) and the '
                 'duplicates work of w40-ip-duplicates merged some: this importer numbers its persons afresh on every '
                 'run, so it must not be re-run to write until it keeps the published ids.')
    if not args.write:
        print('(dry run: pass --write)')
        return
    dump(OFFICES_FILE, offices_doc)
    dump(TENURES_FILE, tenures_doc)
    dump(NONCAND_FILE, existing)
    write_polls(polls, ELECTIONS_DIR, INDEX_FILE)
    print('written')


# ---------------------------------------------------------------- merging with what others added
# This importer owns its tenures in irish-parliament.json and the polls of POLLS. Other steps and hand edits add to
# the same body and tenures: a poll file under irish-house-of-commons/ that is not one of POLLS (the Drogheda
# by-election of 1798, academic-pre1801 step) with its date in the elections index, and citations on its tenures
# whose fact carries '@<step>' (the academic steps tag theirs so). A run keeps all of them as they stand.
TAG_MARK = '@'

# Seats a biography does not name, filed where another source does (owner, 20 Dec 2026, w59-pre1801 question 1):
# tenure id -> (the seat's office, a note).
DECIDED_SEATS = {
    'irish-commons-member:126008:1797': ('irish-commons-drogheda', 'Returned in November 1797; unseated on petition and elected again on 16 March 1798'),
}

DIB = 'Dictionary of Irish Biography (Cambridge University Press for the Royal Irish Academy, 2009), '
# Seats an article ends with the last parliament it names, where the member died in it (w68-offices, 26 Dec 2026): Hughes 1952 gives
# Clutterbuck's seat as 1715-60 and Carey's as 1727-60, the years of the parliaments; they died in 1742 and 1757.
# Foster's seat of 1783 has no end in the articles. tenure id -> (the end, how it ended, its citation)
DECIDED_ENDS = {
    'irish-commons-lisburn:901316:1715': ('1742-11-23', 'died', {
        'kind': 'academic', 'title': 'The History of Parliament: the House of Commons 1715-1754, CLUTTERBUCK, Thomas (1697-1742)',
        'url': 'https://www.historyofparliamentonline.org/volume/1715-1754/member/clutterbuck-thomas-1697-1742',
        'fact': 'clutterbuck-death@w68-offices'}),
    'irish-commons-clogher:901387:1727': ('1757-04-27', 'died', {
        'kind': 'academic', 'title': 'The History of Parliament: the House of Commons 1715-1754, CAREY, Walter (1685-1757)',
        'url': 'https://www.historyofparliamentonline.org/volume/1715-1754/member/carey-walter-1685-1757',
        'fact': 'carey-death@w68-offices'}),
    'irish-commons-dunleer:900803:1783': ('1790', None, {
        'kind': 'book', 'title': DIB + 'vol. 8, PLUNKET, Katharine (1820-1932)', 'page': '160', 'url': None, 'fact': 'foster-of-dunleer@w68-offices'}),
}


# The Parliament Stubbs 1919 heads "14 July, 10 Car. I, 1635": the July of the tenth year of Charles I is that of 1634, the year D'Alton
# gives the two members for Drogheda (w77-minutes, 28 Dec 2026; owner's rule 3, conflicting figures). tenure id -> further citations.
STUBBS_1634 = 'prints "14 July, 10 Car. I, 1635"'
DALTON_1634 = {
    'kind': 'book', 'title': 'John D’Alton, The History of Drogheda, vol. 1 (Dublin, 1844), p. 244', 'publisher': 'The author', 'url': None, 'page': '244',
    'citation': 'D’Alton, History of Drogheda, vol. 1 (1844), p. 244', 'fact': 'members-1634@w77-minutes'}
DECIDED_STARTS = {
    'irish-commons-drogheda:900994:1635': ('1634', [DALTON_1634]),
    'irish-commons-drogheda:901362:1635': ('1634', [DALTON_1634]),
    'irish-commons-dundalk:900930:1635': ('1634', []),
    'irish-commons-dundalk:900953:1635': ('1634', []),
}


# One record that held the seats of several men (w68-offices, 26 Dec 2026; owner, 23 Dec 2026: a weak join is split): a term dated
# after the death, or in the childhood, of the man it was filed under. tenure id -> (the person, what the citation adds to the
# term, the citation that names him); None where the term's own citations name him. The people are registered from 927001.
DECIDED_HOLDERS = {
    'irish-commons-naas:901307:1731': ('927001', {}, {
        'kind': 'book', 'title': DIB + 'vol. 1, BOURKE, John (c.1700-1790)', 'page': '676', 'url': None, 'fact': 'burgh-of-oldtown@w68-offices'}),
    'irish-commons-lanesborough:901307:by-1736-03-18': ('927002', {'start': '1727', 'startPrecision': 'year', 'end': '1758', 'endPrecision': 'year'}, {
        'kind': 'book', 'title': DIB + 'vol. 2, BURGH, Thomas (1744-1810)', 'page': '11', 'url': None, 'fact': 'burgh-of-bert@w68-offices'}),
    'irish-commons-drogheda:900435:1717-11-08': ('927003', {'end': '1726', 'endPrecision': 'year', 'ended': 'died'}, None),
    'irish-commons-dunleer:900803:1790': ('927004', {}, None),
    'irish-commons-dunleer:900803:by-1782': ('927005', {}, None),
    'irish-commons-ennis:900803:by-1784': ('927005', {}, None),
    'irish-commons-monaghan:125550:1761': ('927006', {}, None),
}


def file_decided_seats(tenures):
    """Give the tenures of DECIDED_SEATS their seat, its note and the id that follows from it, those of DECIDED_ENDS their end,
    those of DECIDED_STARTS their start, and those of DECIDED_HOLDERS their person; the id follows from the start and the person."""
    for t in tenures:
        if t['id'] in DECIDED_HOLDERS:
            t['personId'], more, cite = DECIDED_HOLDERS[t['id']]
            t.update(more)
            if t['start']:
                t.pop('startBy', None)
            if cite:
                t['citations'].append(dict(cite))
            t['matchedBy'] = 'a separate person: the term falls outside the life of the man it was filed under (DECIDED_HOLDERS)'
            t['id'] = f"{t['officeId']}:{t['personId']}:{t['start'] or 'by-' + t['startBy']}"
        if t['id'] in DECIDED_STARTS:
            t['start'], more = DECIDED_STARTS[t['id']]
            for c in t['citations']:
                c['note'] = STUBBS_1634
            t['citations'] += [dict(c) for c in more]
            t['id'] = f"{t['officeId']}:{t['personId']}:{t['start']}"
        if t['id'] in DECIDED_ENDS:
            t['end'], t['ended'], cite = DECIDED_ENDS[t['id']]
            t['endPrecision'] = 'day' if len(t['end']) == 10 else 'year'
            if cite not in t['citations']:
                t['citations'].append(dict(cite))
        if t['id'] in DECIDED_SEATS:
            office, note = DECIDED_SEATS[t['id']]
            t['id'] = office + t['id'][len(t['officeId']):]
            t['officeId'], t['note'] = office, note
    return tenures


def tagged(c):
    return TAG_MARK in str(c.get('fact') or '')


def keep_tagged_citations(new_tenures, old_tenures):
    """Carry the tagged citations of the tenure file as it stands onto the tenures of this run, by tenure id, after
    the run's own citations. Returns the ids of tenures that held one and that this run no longer writes."""
    by_id = {t['id']: t for t in new_tenures}
    lost = []
    for old in old_tenures:
        extra = [c for c in old.get('citations') or [] if tagged(c)]
        if not extra:
            continue
        host = by_id.get(old['id'])
        if host is None:
            lost.append(old['id'])
            continue
        host['citations'] = [c for c in host['citations'] if not tagged(c)] + extra
    return lost


def merge_body_dates(existing_dates, own):
    """The body's dates in the elections index after a run: the polls this importer writes (own: date ->
    constituencies) and every date and constituency another step or a hand put there, newest first."""
    merged = {d['date']: list(d['constituencies']) for d in existing_dates}
    for date, names in own.items():
        have = merged.setdefault(date, [])
        have.extend(n for n in names if n not in have)
    return [{'date': d, 'constituencies': merged[d]} for d in sorted(merged, reverse=True)]


def write_polls(polls, elections_dir, index_file):
    """Write this importer's poll files and its body's entry in the elections index. Only the files of POLLS are
    written; any other file under the body's folder, and its date in the index, is left as it stands."""
    own = collections.defaultdict(list)
    for poll, doc in polls:
        folder = os.path.join(elections_dir, BODY, poll['date'])
        os.makedirs(folder, exist_ok=True)
        dump(os.path.join(folder, slug(poll['constituency']) + '.json'), doc)
        own[poll['date']].append(poll['constituency'])
    index = json.load(open(index_file, encoding='utf-8'))
    body = next((b for b in index['bodies'] if b['slug'] == BODY), None)
    if body is None:
        body = {'name': BODY_NAME, 'slug': BODY, 'dates': []}
        index['bodies'].append(body)
    body['dates'] = merge_body_dates(body['dates'], own)
    dump(index_file, index, indent=2)


def dump(path, doc, indent=1):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=indent)
        fh.write('\n')


TENURES_DESCRIPTION = (
    'Tenures of the Parliament of Ireland before the Union (to 31 December 1800): the members of its House of '
    'Commons by constituency (and, where a source gives the years but not the seat, as members with the seat not '
    'recorded), its Speakers and the members of its House of Lords; the Chief Secretaries for Ireland, 1566-1922; and '
    'the Irish representative peers in the House of Lords of the United Kingdom, 1800-1961. From journal articles '
    '(facts only, each cited to its page) and the History of Parliament biographies. A tenure known only from a list '
    'of a given day (a division list, a list of the House) has start null and startBy that day. Written by '
    'scripts/ingest/facts/import_irish_parliament.py; see docs/facts-model.md.')


class Person:
    def __init__(self, ms):
        self.ms = ms
        self.link = None
        self.ambiguous = None
        self.merged_into = None
        named = [m for m in ms if m.source != 'hop'] or ms
        hop = [m for m in ms if m.hop]
        self.display = max((m.display for m in named), key=lambda d: (len(re.findall(r'[A-Za-z]+', d)), len(d)))
        if hop and not [m for m in ms if m.source != 'hop']:
            self.display = hop[0].display
        self.key = next((m.key for m in ms if m.key), None)
        self.born = next((m.born for m in ms if m.born), None)
        self.died = next((m.died for m in ms if m.died), None)
        self.evidence = sorted({('life years' if m.born or m.died else 'seat and years') for m in ms}) if len(ms) > 1 else []

    def all_seats(self):
        out = []
        for m in self.ms:
            out += [(s[0], s[1], s[2]) for s in m.seats]
            out += [(s[0], s[1], s[1]) for s in m.snapshots if s[0]]
        return out

    def first_year(self):
        ys = [y for m in self.ms for y in m.years()]
        return min(ys) if ys else None

    def registration(self, pid, ts):
        aliases = sorted({re.sub(r'\s+', ' ', m.display) for m in self.ms if m.display})
        cites = []
        for t in ts:
            for c in t['citations']:
                if c not in cites:
                    cites.append(c)
        reg = {'personId': pid, 'key': ' '.join(fold(self.display).lower().split()), 'displayName': self.display,
               'aliases': aliases or [self.display], 'officialPersonIds': [],
               'basis': sorted({t['officeId'] for t in ts}), 'citations': cites[:4]}
        if self.born:
            reg['born'] = self.born
        if self.died:
            reg['died'] = self.died
        if self.born or self.died:
            reg['lifeSource'] = 'the cited sources'
        return reg

    def tenures(self, skip):
        out = []
        # constituency seats: ranged rows merged where they overlap
        by_seat = collections.defaultdict(list)
        for m in self.ms:
            for seat, start, end, began, ended, cit, row in m.seats:
                by_seat[seat].append({'start': start, 'end': end, 'began': began, 'ended': ended, 'citations': [cit]})
        for seat, items in by_seat.items():
            items.sort(key=lambda i: i['start'])
            merged = []
            for it in items:
                if merged and overlaps(merged[-1], it):
                    last = merged[-1]
                    if (it['end'] or '') > (last['end'] or '') and not (last['end'] and len(last['end']) > len(it['end'] or '') and last['end'][:4] == (it['end'] or '')[:4]):
                        last['end'], last['ended'] = it['end'], it['ended'] or last['ended']
                    if len(it['start']) > len(last['start']) and it['start'][:4] == last['start'][:4]:
                        last['start'] = it['start']
                    last['began'] = last['began'] or it['began']
                    last['citations'] += [c for c in it['citations'] if c not in last['citations']]
                else:
                    merged.append(dict(it))
            for it in merged:
                out.append(tenure('irish-commons-' + slug(seat), it['start'], it['end'], None, it['began'], it['ended'], it['citations']))
        # dated lists: inside a seat's tenure they cite it; otherwise one tenure per seat and parliament
        loose = collections.defaultdict(list)
        for m in self.ms:
            for seat, date, cit, row, end in m.snapshots:
                if not date:
                    continue
                office = 'irish-commons-' + slug(seat) if seat else None
                host = None
                for t in out:
                    if t['officeId'].startswith('irish-commons-') and (office is None or t['officeId'] == office):
                        if covers(t, date, end):
                            host = t
                            break
                if host:
                    if cit not in host['citations']:
                        host['citations'].append(cit)
                    continue
                loose[(office or 'irish-commons-member', parliament_of(date))].append((date, end, cit, m.source == 'hop'))
        for (office, _), items in sorted(loose.items(), key=lambda kv: (kv[0][0], kv[0][1] or 0)):
            items.sort(key=lambda i: (i[0], i[1] or ''))
            if any(i[3] for i in items):  # a biography's years: a ranged tenure
                for date, end, cit, _ in items:
                    if not any(t['officeId'] == office and t['start'] == date and t['end'] == end for t in out):
                        out.append(tenure(office, date, end, None, None, None, [cit]))
                continue
            first = items[0][0]
            dates = sorted({i[0] for i in items})
            note = 'In the list of ' + ', '.join(dates) if len(dates) > 1 else None
            t = tenure(office, None, None, first, None, None, [])
            for i in items:
                if i[2] not in t['citations']:
                    t['citations'].append(i[2])
            if note:
                t['note'] = note
            out.append(t)
        # merge biography ranges of the seat-not-recorded office that overlap a known seat
        out = [t for t in out if not (t['officeId'] == 'irish-commons-member' and t['start'] and any(
            o is not t and o['officeId'].startswith('irish-commons-') and o['officeId'] != 'irish-commons-speaker' and o['start']
            and overlaps(o, t) and not o['citations'].extend(c for c in t['citations'] if c not in o['citations']) for o in out))]
        # national offices (a source's own tenures first; the rows that only cite one after)
        for m, (office, start, end, start_by, note, cit, began, ended) in sorted(
                ((m, o) for m in self.ms for o in m.offices),
                key=lambda mo: (mo[1][0].endswith('?'), mo[1][1] or mo[1][3] or '9999', mo[1][1] is None)):
            if True:
                if office.endswith('?'):
                    base = office[:-1]
                    host = next((t for t in out if t['officeId'] == base and covers(t, start or start_by, end)), None)
                    if host:
                        if cit not in host['citations']:
                            host['citations'].append(cit)
                        continue
                    continue  # only a complete list makes the tenure; this row could only cite one
                if not (start or start_by):
                    continue
                # an open-ended Speaker's or Lords tenure goes on until a later row shows otherwise
                host = next((t for t in out if t['officeId'] == office and (overlaps(t, {'start': start or start_by, 'end': end}) or (
                    office != 'chief-secretary-ireland' and not t['end']
                    and (year(t['start'] or t.get('startBy')) or 9999) <= (year(start or start_by) or 0)))), None)
                if host and office != 'chief-secretary-ireland':
                    if cit not in host['citations']:
                        host['citations'].append(cit)
                    if start and not host['start']:
                        host['start'], host['startPrecision'] = start, precision(start)
                        host.pop('startBy', None)
                    continue
                t = tenure(office, start, end, None if start else start_by, began, ended, [cit])
                if note:
                    t['note'] = note
                out.append(t)
        # a Lords member sits from the earliest day a source shows him: one tenure each
        lords = [t for t in out if t['officeId'] == 'irish-lords-member']
        if len(lords) > 1:
            lords.sort(key=lambda t: t['start'] or t.get('startBy') or '9999')
            keep_ = lords[0]
            for t in lords[1:]:
                keep_['citations'] += [c for c in t['citations'] if c not in keep_['citations']]
                out.remove(t)
        for t in out:
            t['citations'] = t['citations'][:6]
        return out


def tenure(office, start, end, start_by, began, ended, citations):
    began = {'elected': 'elected', 'by-election': 'elected', 'unopposed': 'elected', 'on petition': 'elected',
             'seated on petition': 'elected', 'appointed': 'appointed'}.get((began or '').strip())
    ended = {'died': 'died', 'union': 'office-abolished', 'resigned': 'resigned'}.get((ended or '').strip())
    if office.startswith('irish-commons-') and office != 'irish-commons-speaker' and not began and start:
        began = 'elected'
    t = {'id': None, 'personId': None, 'officeId': office, 'start': start, 'startPrecision': precision(start),
         'end': end, 'endPrecision': precision(end), 'began': began, 'ended': ended, 'citations': list(citations)}
    if (office.startswith('irish-commons-') or office == 'irish-lords-member') and end and end > '1800-12-31':
        # a source that runs a man's seat past the Union counts his Westminster years with it
        t['end'], t['endPrecision'], t['ended'] = '1800-12-31', 'day', 'office-abolished'
    if start_by and not start:
        t['startBy'] = start_by
        if end and end[:4] < start_by[:4]:
            t['end'] = t['endPrecision'] = None  # a date before the one he was in post by is not his end
    return t


def overlaps(a, b):
    a0, b0 = year(a.get('start') or a.get('startBy')), year(b.get('start') or b.get('startBy'))
    a1, b1 = year(a.get('end')) or a0, year(b.get('end')) or b0
    if not (a0 and b0):
        return False
    return a0 <= b1 and b0 <= a1


def covers(t, date, end=None):
    y0 = year(t['start'] or t.get('startBy'))
    y1 = year(t['end']) or y0
    d0, d1 = year(date), year(end) or year(date)
    if not (y0 and d0):
        return False
    if t['start'] and t['end']:
        return y0 <= d0 and d1 <= y1
    return y0 <= d0 <= y1 + 1 and d1 <= y1 + 1


PARLIAMENTS = [1560, 1585, 1613, 1634, 1640, 1661, 1689, 1692, 1695, 1703, 1713, 1715, 1727, 1761, 1768, 1776, 1783, 1790, 1797]


def parliament_of(date):
    y = year(date)
    if not y:
        return None
    return max([p for p in PARLIAMENTS if p <= y] or [0])


TITLE_ONLY = re.compile(r'^(the )?(\d+\w* )?(Earl|Baron|Lord|Viscount|Duke|Marquess|Marquis|Countess)\b', re.I)


def hop_slug(url):
    return url.rstrip('/').rsplit('/', 1)[-1]


TITLE_WORDS = {'E.': 'Earl', 'V.': 'Viscount', 'L.': 'Baron', 'B.': 'Baron', 'M.': 'Marquess', 'Mq.': 'Marquess', 'D.': 'Duke'}


def ordinal(n):
    n = int(n)
    return f'{n}{"th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")}'


def expand_title(printed):
    """'Altamont, 3 E.' -> 'Altamont, 3rd Earl'; 'Ashtown, 3 L.' -> 'Ashtown, 3rd Baron' (the list's own order:
    whether a title takes 'of' is not in the list, so it is not supplied)."""
    m = re.match(r"^(.+?),\s*(\d+)\s*([A-Z][a-z]?)\.?\s*$", printed.strip())
    if not m:
        return None
    place, n, rank = m.group(1), m.group(2), TITLE_WORDS.get(m.group(3) + '.')
    if not rank:
        return None
    return f'{place}, {ordinal(n)} {rank}'


def join_rep_peers(people):
    """The complete list (1750-0206.12129) prints titles; give each its man where another source names him
    for the same title and the same year of election, or where his History of Parliament biography records his
    election as a representative peer in that year and names the title."""
    listed = [p for p in people if any(m.source == '1750-0206.12129.pdf' for m in p.ms)]
    for p in listed:
        exp = expand_title(p.ms[0].printed)
        if exp:
            p.display = exp
            p.key = None
    for p in listed:
        lm = next(m for m in p.ms if m.source == '1750-0206.12129.pdf')
        place = fold(lm.printed.split(',')[0]).lower()
        start = next((o[1] for o in lm.offices if o[0] == 'irish-representative-peer'), None)
        if not start:
            continue
        for q in people:
            if q is p or q.merged_into is not None or any(m.source == '1750-0206.12129.pdf' for m in q.ms):
                continue
            for m in q.ms:
                for o in m.offices:
                    if o[0].rstrip('?') != 'irish-representative-peer' or year(o[1] or o[3]) != year(start):
                        continue
                    text = fold(m.printed + ' ' + (m.hop['family'] if m.hop else '')).lower()
                    if re.search(r'\b' + re.escape(place) + r'\b', text):
                        p.ms.extend(q.ms)
                        q.merged_into = p
                        if q.link:
                            p.link = q.link
                        if not re.search(r'\d', m.printed) and ',' in m.printed:
                            p.display = re.sub(r'\s+', ' ', m.printed.strip())
                        elif m.hop:
                            p.display = m.display + ', ' + p.display
                        p.evidence = sorted(set(p.evidence) | {'title and year of election'})
                        break
                if q.merged_into is p:
                    break


def moved_published_ids(before, after):
    """The registered ids of an earlier run (published) that this run gives to another man (another key) or
    drops: each a published id moving, which only the owner may approve."""
    now = {p['personId']: p['key'] for p in after}
    return [f"{p['personId']} {p['displayName']}" for p in before if now.get(p['personId']) != p['key']]


def load_hop(path):
    con = open_sqlite_handle(path, read_only=True)
    out = []
    for url, body in con.execute("select url, body from responses where url like '%/member/%' and status = 200"):
        m = re.search(r'/volume/(1660-1690|1690-1715|1715-1754|1754-1790|1790-1820|1820-1832)/member/[^/?#]+$', url)
        if not m:
            continue
        b = body if isinstance(body, str) else body.decode('utf-8', 'replace')
        if 'Bot check' in b[:3000] or '[I]' not in b:
            continue
        t = html.unescape(re.sub(r'<[^>]+>', '\n', b))
        t = re.sub(r'[ \t]+', ' ', t)
        t = re.sub(r'\n\s*\n+', '\n', t)
        h = re.search(r'\n([A-Z][A-Z\'’\- ]+,[^\n]*?\(([^)]*\d{2,4}[^)]*)\)[^\n]*)\n', t)
        if not h:
            continue
        heading = h.group(1).strip().rstrip('.')
        offices = t.split('Offices Held', 2)
        held = offices[2] if len(offices) > 2 else (offices[1] if len(offices) > 1 else '')
        held = held.split('\nBiography\n', 1)[0]
        ranges = []
        for mm in re.finditer(r'(?:^|[\n.;] ?)M\.?P\.? \[I\] ((?:\d{4}(?:\s*[-–]\s*\d{1,4})?(?:,\s*)?)+)', held):
            for part in re.split(r',\s*', mm.group(1)):
                pm = re.match(r'(\d{4})(?:\s*[-–]\s*(\d{1,4}))?', part.strip())
                if pm:
                    a = int(pm.group(1))
                    b = pm.group(2)
                    b = int(str(a)[:4 - len(b)] + b) if b else a
                    if a <= 1800 and b >= a:
                        ranges.append((a, min(b, 1800)))
        rep = []
        for mm in re.finditer(r'rep\. peer \[I\] (\d{4})(?:\s*[-–]\s*(\d{1,4}|d\.))?', held):
            a = int(mm.group(1))
            b = mm.group(2)
            rep.append((a, None if not b or b == 'd.' else int(str(a)[:4 - len(b)] + b)))
        if not ranges and not rep:
            continue
        name_part = heading.split('(')[0].strip().rstrip(',')
        sur, _, fore = name_part.partition(',')
        fore = fore.split(',')[0]  # a courtesy title or baronetcy follows a second comma
        fore = re.sub(r'\b(Hon|Rt|Sir|Lord|Visct|Earl|Bt|Bart|Mq|Baron)\.?\b', ' ', fore)
        fore = re.sub(r'\d+(st|nd|rd|th)', ' ', fore)
        fore = re.sub(r'[,.]', ' ', fore)
        display = re.sub(r'\s+', ' ', f'{fore.strip()} {sur.strip().title()}').strip(' ,.')
        display = re.sub(r"Mc([a-z])", lambda x: 'Mc' + x.group(1).upper(), display)
        _, born, died = parse_life('x (' + h.group(2) + ')')
        family = t.split('Family and Education', 1)[1][:1500] if 'Family and Education' in t else ''
        out.append({'vol': m.group(1), 'url': url, 'heading': heading, 'display': display, 'born': born, 'died': died,
                    'ranges': sorted(set(ranges)), 'rep_peer': rep, 'family': family})
    con.close()
    return out


def load_records(path):
    union, uk = collections.defaultdict(list), collections.defaultdict(list)
    if not path:
        return union, uk
    con = open_sqlite_handle(path, read_only=True)
    q = ("select c.election_key, c.person_id, c.name, ct.name from candidacies c join contests ct on "
         "ct.election_key = c.election_key and ct.seq = c.contest_seq where c.elected = 1 and "
         "c.election_key >= 'house-of-commons-of-the-united-kingdom__1801' and c.election_key < 'house-of-commons-of-the-united-kingdom__1860'")
    for key, pid, name, seat in con.execute(q):
        date = key.split('__')[1]
        canon = uk_seat_name(seat)
        if not canon or not pid:
            continue
        if date == '1801-01-01':
            union[canon].append((str(pid), name))
        uk[canon].append((str(pid), name, int(date[:4])))
    con.close()
    return union, uk


def uk_seat_name(seat):
    s, _ = resolve_constituency(seat)
    return s


OFFICE_CITATION_NOTE = 'The Act of Union joined the Parliament of Ireland to that of Great Britain from 1 January 1801.'


def build_offices(used):
    inst = [
        {'id': 'irish-house-of-commons', 'name': 'Irish House of Commons (to 1800)', 'kind': 'legislature', 'jurisdiction': 'ireland', 'bodySlug': BODY},
        {'id': 'irish-house-of-lords', 'name': 'Irish House of Lords (to 1800)', 'kind': 'legislature', 'jurisdiction': 'ireland'},
        {'id': 'irish-administration', 'name': 'Irish administration (Dublin Castle)', 'kind': 'government', 'jurisdiction': 'ireland'},
        {'id': 'uk-house-of-lords', 'name': 'House of Lords of the United Kingdom', 'kind': 'legislature', 'jurisdiction': 'united-kingdom'},
    ]
    def office(oid, name, institution, kind, end=None, note=None, jurisdiction='ireland'):
        o = {'id': oid, 'name': name, 'institution': institution, 'jurisdiction': jurisdiction, 'kind': kind,
             'start': None, 'startPrecision': None, 'end': end, 'endPrecision': precision(end), 'nameHistory': [], 'citations': []}
        if note:
            o['note'] = note
        return o
    offs = [
        office('irish-commons-speaker', 'Speaker of the Irish House of Commons', 'irish-house-of-commons', 'speaker', '1800-12-31', OFFICE_CITATION_NOTE),
        office('irish-commons-member', 'Member of the Irish House of Commons (seat not recorded)', 'irish-house-of-commons', 'member', '1800-12-31',
               'A member whose source gives his years in the House but not his seat.'),
        office('irish-lords-member', 'Member of the Irish House of Lords', 'irish-house-of-lords', 'member', '1800-12-31', OFFICE_CITATION_NOTE),
        office('chief-secretary-ireland', 'Chief Secretary for Ireland', 'irish-administration', 'chief-secretary', None,
               'Secretary to the Lord Deputy or Lord Lieutenant (the viceroy), from 1566; after the Union a minister of the United Kingdom government, to 1922.'),
        office('irish-representative-peer', 'Irish representative peer', 'uk-house-of-lords', 'member', None,
               'Twenty-eight peers of Ireland elected for life by the Irish peerage to sit in the House of Lords of the United Kingdom, first on 2 August 1800; no election was held after 1919.',
               jurisdiction='united-kingdom'),
    ]
    for name in sorted(CONSTITUENCIES):
        oid = 'irish-commons-' + slug(name)
        if oid in used:
            offs.append(office(oid, f'Member for {constituency_display(name)} (Irish House of Commons)', 'irish-house-of-commons', 'member', '1800-12-31'))
    return inst, [o for o in offs if o['id'] in used or o['id'] in ('irish-commons-speaker', 'chief-secretary-ireland', 'irish-representative-peer', 'irish-lords-member')]


if __name__ == '__main__':
    main()
