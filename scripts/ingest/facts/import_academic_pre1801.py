#!/usr/bin/env python3
"""Load the pre-1801 rows of the w58-academic ledger (ranks 28-31) and the Drogheda by-election of 1798.

The owner's approval of 18 Dec 2026 (stream w59-pre1801, question 12 of w59-academic): the 111 rows the w59-academic
stream prepared (pre1801-rows.csv, each with a proposed target) from four articles: Corcoran on the Drogheda voters'
lists of 1798 and 1802 (rank 28), O Neill on the Fortescues of County Louth (29), Ruxton on the Ruxtons of Ardee (30)
and Sherry on Scottish Presbyterian networks in the Irish House of Commons, 1692-1714 (31). Facts only (names, seats,
dates, poll figures), each cited to its article and page; no text of an article is held.

Every member these rows name that Civgraph did not hold was looked for in the History of Parliament archive
(archive.sqlite, read only; owner cleared 1 Oct 2026) by the slugs and headings of its 1660-1832 volumes: none of the
18 has a biography (the volumes are of Westminster members; these men sat only in Dublin). Each was looked for among
the persons Civgraph holds (non-candidate persons, tenures, the person registry) by name, seat and years: none is
held. They are registered from 907001. A row whose fact conflicts with a held fact or with another source, or whose
seat or date the article does not give, is not loaded; the report lists it with the reason.

Inputs (outside the repository):
  --ledger   the prepared rows (pre1801-rows.csv: the w58-academic ledger's rows of ranks 28-31)
  --report   where every row and what became of it is written (pre1801-import-report.csv)

Writes (with --write):
  data/offices/tenures/academic-w59-pre1801.json      the new tenures (Irish Commons seats, one Chief Secretary)
  data/elections/persons/non-candidate-persons.json   the members registered (907001-907099)
  data/offices/tenures/irish-parliament.json,
  data/offices/tenures/irish-parliament-offices.json  the article cited on the held tenures it agrees with
  data/elections/persons/reference-dates.json         dates of birth and death of held persons (source academic:<doi>)
  data/elections-source/data/elections/irish-house-of-commons/1798-03-16/drogheda.json and its date in
  data/elections-source/data/elections_index.json     the by-election of 14-16 March 1798
  data/elections/web-checked-sources.json             the articles cited on the Westminster contests they agree with
Every citation, date entry and registration of this step carries the tag '@w59-pre1801' in its fact, and is taken
out first: a second run writes every file again byte for byte. The Irish Parliament import (import_irish_parliament.py)
keeps the poll file, its index date and the tagged citations when it rewrites its own (write_polls,
keep_tagged_citations).

  python scripts/ingest/facts/import_academic_pre1801.py --ledger <pre1801-rows.csv> --report <dir> [--write]
"""
import argparse
import csv
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
TENURES_DIR = os.path.join(REPO, 'data', 'offices', 'tenures')
OUT_FILE = os.path.join(TENURES_DIR, 'academic-w59-pre1801.json')
HELD_FILES = [os.path.join(TENURES_DIR, 'irish-parliament.json'), os.path.join(TENURES_DIR, 'irish-parliament-offices.json')]
PERSONS = os.path.join(REPO, 'data', 'elections', 'persons')
NONCAND_FILE = os.path.join(PERSONS, 'non-candidate-persons.json')
DATES_FILE = os.path.join(PERSONS, 'reference-dates.json')
ELECTIONS_DIR = os.path.join(REPO, 'data', 'elections-source', 'data', 'elections')
INDEX_FILE = os.path.join(REPO, 'data', 'elections-source', 'data', 'elections_index.json')
BODY = 'irish-house-of-commons'
TAG = '@w59-pre1801'
BLOCK = (907001, 907099)
DATES_PREFIX = 'academic:'

HOP_NONE = ('not in the History of Parliament archive (no biography of the name in its 1660-1832 volumes, searched by '
            'slug and heading, 18 Dec 2026) and no person Civgraph holds of this name, seat and years')
# the members registered: id -> (name as printed, born, died, the rows that name him)
REGISTER = {
    '907001': ('John Ball', None, None, ['r28-0002']),
    '907002': ('Chichester Fortescue', '1718', '1757-06-16', ['r29-0002', 'r29-0003']),
    '907003': ('Thomas Fortescue', '1744', '1778', ['r29-0004']),
    '907004': ('James Hamilton', None, None, ['r31-0001']),
    '907005': ('Arthur Upton', None, None, ['r31-0004', 'r31-0009']),
    '907006': ('Randolph Brice', None, None, ['r31-0005', 'r31-0010']),
    '907007': ('Hugh Hamill', None, None, ['r31-0006', 'r31-0011']),
    '907008': ('William Stewart', None, None, ['r31-0007']),
    '907009': ('Thomas Knox', None, None, ['r31-0008', 'r31-0014']),
    '907010': ('Arthur Langford', None, None, ['r31-0013']),
    '907011': ('Henry Folliott', None, None, ['r31-0015']),
    '907012': ('George Phillips', None, '1697', ['r31-0016']),
    '907013': ('James Lenox', None, None, ['r31-0018', 'r31-0023']),
    '907014': ('William Jackson', None, None, ['r31-0019', 'r31-0020']),
    '907015': ('Patrick Dun', None, None, ['r31-0021']),
    '907016': ('William Cairnes', None, '1707', ['r31-0026']),
    '907017': ('William Craford', None, None, ['r31-0029']),
    '907018': ('Edward Brice', None, None, ['r31-0030']),
}
REGISTERED_BY = 'registered by this step (w59-pre1801): ' + HOP_NONE
# Two rows of one article that print the same name are one man (as the Irish Parliament import joins them): Thomas
# Knox at Newry (1692) and Dungannon (1695), James Lenox for the county (1697) and the city (1704-05) of Londonderry.

# the new tenures: row -> (office, person, start, end, startBy, stillInPostOn, began, ended, note)
P1692, P1695 = 'In the parliament of 1692', 'In the parliament of 1695'
TENURES = {
    'r28-0002': ('irish-commons-drogheda', '907001', '1797-11', None, None, None, 'elected', None, None),
    'r29-0002': ('irish-commons-trim', '907002', '1747', '1757-06-16', None, None, 'elected', 'died', None),
    'r29-0004': ('irish-commons-trim', '907003', '1768', '1778', None, None, 'elected', 'died', None),
    'r31-0001': ('irish-commons-downpatrick', '907004', None, None, '1692', None, None, None, P1692),
    'r31-0004': ('irish-commons-county-antrim', '907005', None, None, '1692', None, None, None, P1692),
    'r31-0009': ('irish-commons-county-antrim', '907005', None, None, '1695', None, None, None, P1695),
    'r31-0005': ('irish-commons-lisburn', '907006', None, None, '1692', None, None, None, P1692),
    'r31-0010': ('irish-commons-lisburn', '907006', None, None, '1695', None, None, None, P1695),
    'r31-0006': ('irish-commons-lifford', '907007', None, None, '1692', None, None, None, P1692),
    'r31-0011': ('irish-commons-lifford', '907007', None, None, '1695', None, None, None, P1695),
    'r31-0007': ('irish-commons-charlemont', '907008', None, None, '1692', None, None, None, P1692),
    'r31-0008': ('irish-commons-newry', '907009', None, None, '1692', None, None, None, P1692),
    'r31-0014': ('irish-commons-dungannon', '907009', None, None, '1695', None, None, None, P1695),
    'r31-0013': ('irish-commons-coleraine', '907010', None, None, '1695', None, None, None, P1695),
    'r31-0015': ('irish-commons-member', '907011', None, None, '1695', None, None, None, P1695 + ', for a County Donegal seat the article does not name'),
    'r31-0016': ('irish-commons-county-londonderry', '907012', None, '1697', None, None, None, 'died', None),
    'r31-0018': ('irish-commons-county-londonderry', '907013', '1697', '1697-08-21', None, None, 'elected', None,
                 'Returned at the by-election of 1697 (90 votes to 72); unseated on petition, 21 August 1697'),
    'r31-0020': ('irish-commons-county-londonderry', '907014', '1697-08-21', None, None, None, 'elected', None,
                 'Seated on petition, 21 August 1697, after the by-election of 1697 (72 votes to 90)'),
    'r31-0023': ('irish-commons-londonderry-city', '907013', None, None, '1704', '1705', None, None, None),
    'r31-0021': ('irish-commons-mullingar', '907015', None, None, '1703', None, None, None, 'In the parliament of 1703'),
    'r31-0026': ('irish-commons-belfast', '907016', None, '1707', None, None, None, 'died', None),
    'r31-0029': ('irish-commons-belfast', '907017', None, None, '1707', None, None, None, None),
    'r31-0030': ('irish-commons-dungannon', '907018', None, None, '1707', None, None, None, None),
    'r29-0033': ('chief-secretary-ireland', '123823', '1865', None, None, None, 'appointed', None, None),
}
# further rows cited on a new tenure: row -> the rows
EXTRA_CITES = {'r28-0002': ['r28-0001'], 'r31-0018': ['r31-0017'], 'r31-0020': ['r31-0017', 'r31-0019']}
HELD_MATCH = {'123823': 'the Chief Secretary Civgraph holds (123823, Chief Secretary from 16 Dec 1868), whom the article names in both terms'}
# rows that support a held tenure: row -> the tenure ids it is cited on
CITE = {
    'r28-0003': ['irish-commons-drogheda:126008:1797'],
    'r28-0018': ['irish-commons-drogheda:901466:by-1791'],
    'r29-0007': ['irish-commons-ardee:901474:by-1791'],
    'r29-0009': ['irish-commons-monaghan:900462:1800'],
    'r29-0015': ['irish-commons-county-louth:901451:1745-10'],
    'r29-0016': ['irish-commons-county-louth:901451:1761', 'irish-commons-monaghan:901451:1761'],
    'r29-0018': ['postmaster-general-of-ireland:901451:1763'],
    'r29-0021': ['irish-lords-member:901451:1770-05'],
    'r29-0026': ['irish-commons-county-louth:901332:1782'],
    'r29-0028': ['irish-commons-county-louth:126088:1795'],
    'r29-0034': ['chief-secretary-ireland:123823:1868-12-16'],
    'r29-0038': ['irish-commons-county-louth:125406:1768'],
    'r30-0003': ['irish-commons-ardee:900789:1661'],
    'r30-0005': ['irish-commons-ardee:901484:1749-10-10'],
    'r30-0007': ['irish-commons-ardee:900790:1751-11-25'],
    'r31-0002': ['irish-commons-killyleagh:900686:1692'],
    'r31-0003': ['irish-commons-tuam:901176:1692'],
    'r31-0012': ['irish-commons-newtownards:900350:1695'],
    'r31-0024': ['irish-commons-limavady:900516:1703'],
    'r31-0027': ['irish-commons-belfast:901141:1707'],
    'r31-0031': ['irish-commons-bangor:900585:1698'],
    'r31-0032': ['irish-commons-armagh:901137:1695'],
    'r31-0035': ['irish-commons-killyleagh:900691:1713'],
    'r31-0036': ['irish-commons-county-antrim:900350:1703'],
    'r31-0037': ['irish-commons-antrim:901375:1713'],
}
# dates of birth and death of held persons: row -> (person, born, died, page as printed, how he is matched)
DATES = {
    'r28-0017': ('125412', None, '1823-02-18', '322', 'the Drogheda member the article names (held for Drogheda, 1812-20); History of Parliament gives 1823'),
    'r29-0008': ('901474', None, '1847', '7', 'the member for Ardee in the lists of 1791 and 1796, as the ledger matched him'),
    'r29-0014': ('901329', '1682', '1769', '11', 'the member for Dundalk from 1727 the article names'),
    'r29-0022': ('901451', None, '1806-09', '8, 12', 'Lord Clermont, member for County Louth and Monaghan (held); the registration has his birth year, 1722, as the article'),
    'r29-0025': ('900669', None, '1782-05-11', '12', 'the member for County Louth to 1782 (held); the article\'s birth date is left out (the registration has 1728)'),
    'r29-0029': ('126088', '1764', '1829-06', '12-13', 'the member for County Louth 1795-1800 (held); History of Parliament gives 12 Oct 1764 and 1829'),
    'r29-0030': ('125043', '1815-03-09', '1887-07-29', '8', 'the member for County Louth of 1840 (held): Wikidata gives the same death date for his item'),
    'r29-0031': ('123823', '1823-01-18', '1898-01-30', '8, 10', 'the member for County Louth 1847-74 (held): Wikidata gives the same death date for his item'),
    'r29-0042': ('125835', None, '1845-01-22', '17', 'the County Louth candidate of 1826 (held), as the article names him'),
    'r30-0001': ('900789', '1616', None, '387', 'the member for Ardee from 1661 (held)'),
    'r30-0006': ('901484', '1697', '1751-02-15', '389', 'the member for Ardee from 1749 (held), whose seat ends in 1751'),
    'r30-0008': ('900790', '1721', '1785', '392', 'the member for Ardee from 1751 (held)'),
}
CHECKED = {('126088', 'born'): [{'title': 'The History of Parliament: the House of Commons 1790-1820, ed. R. Thorne (1986), member biography: FORTESCUE, William Charles (1764-1829)',
                                  'url': 'https://www.historyofparliamentonline.org/volume/1790-1820/member/fortescue-william-charles-1764-1829'}]}
# The eleven rows after the Union that agree with a held Westminster contest (owner, 20 Dec 2026, question 4): the
# article is cited on the contest in web-checked-sources.json, after its candidates' votes and the members returned
# are compared with the contest file. contest -> its rows, the page cited, and what each names: candidate -> votes
# (None where the article gives only who was returned) and whether elected
UK = 'house-of-commons-of-the-united-kingdom'
POST_UNION = {
    '1802-07-05/drogheda': (['r28-0009', 'r28-0010', 'r28-0011'], '320, 330, 332', {'Edward Hardman': (213, True), 'Henry Meade Ogle': (208, False)}),
    '1807-05-04/drogheda': (['r28-0013'], '320', {'Hon. Thomas Henry Foster': (None, True)}),
    '1812-10-05/drogheda': (['r28-0014'], '322', {'Henry Meade Ogle': (None, True)}),
    '1818-06-17/drogheda': (['r28-0015'], '322', {'Henry Meade Ogle': (None, True)}),
    '1826-06-07/county-louth': (['r29-0039', 'r29-0040', 'r29-0041'], '14',
                                {'Alexander Dawson': (862, True), 'John Leslie Foster': (552, True), 'Matthew Fortescue': (547, False)}),
    # Chichester Parkinson-Fortescue, member for County Louth 1847-74: every contest he was returned at
    '1847-07-29/county-louth': (['r29-0032'], '8', {'Chichester Fortescue': (None, True)}),
    '1852-07-07/county-louth': (['r29-0032'], '8', {'Chichester Fortescue': (None, True)}),
    '1854-02-27/county-louth': (['r29-0032', 'r29-0037'], '8, 17', {'Chichester Fortescue': (None, True)}),
    '1857-03-27/county-louth': (['r29-0032'], '8', {'Chichester Fortescue': (None, True)}),
    '1859-04-28/county-louth': (['r29-0032'], '8', {'Chichester Fortescue': (None, True)}),
    '1865-07-11/county-louth': (['r29-0032'], '8', {'Chichester Parkinson-Fortescue': (None, True)}),
    '1866-03-22/county-louth': (['r29-0032'], '8', {'Chichester Parkinson-Fortescue': (None, True)}),
    '1868-11-17/county-louth': (['r29-0032'], '8', {'Chichester Parkinson-Fortescue': (None, True)}),
    '1869-01-11/county-louth': (['r29-0032'], '8', {'Chichester Parkinson-Fortescue': (None, True)}),
}
POST_UNION_ROWS = {fid for rows_, _, _ in POST_UNION.values() for fid in rows_}
# what a row says of the whole contest, beside the candidates: row -> (what is compared, how it agrees)
POST_UNION_ALSO = {'r28-0011': ('number voted', '421 voted, the votes added'), 'r29-0037': ('date', 'by-election held 27 Feb 1854')}
WEB_CHECKED = os.path.join(REPO, 'data', 'elections', 'web-checked-sources.json')
WEB_BATCH = 'academic-pre1801-2026-12-20'
WEB_NOTE = ('Two journal articles on County Louth (Corcoran 1984 on Drogheda, O Neill 1997 on the Fortescues) compared with the held '
            'Westminster contests they name, 1802-69 (owner, 20 Dec 2026): the votes and the members returned. A record is written only where '
            'all agree. Cited by author, title, journal, volume, year, page and DOI; facts only.')
POLL_ROWS = ['r28-0005', 'r28-0006', 'r28-0007', 'r28-0008']
# rows used through another row: row -> the row that carries it
USED_WITH = {
    'r29-0003': 'registration 907002 (born 1718, died 16 June 1757)',
    'r28-0001': 'cited on 907001\'s Drogheda seat from Nov 1797 (r28-0002); not filed as a poll: no day and no votes',
    'r31-0017': 'cited on the Londonderry seats of 907013 and 907014 (their notes give the figures); not filed as a poll: no day',
    'r31-0019': 'cited on 907014\'s Londonderry seat (r31-0020); the 1697 poll is not filed: no day',
}
# rows not loaded: row -> why
LEFT_OUT = {
    'r28-0004': 'a candidate at the general election of Nov 1797, which is not filed (no day, no votes); he is a candidate at the 1798 poll',
    'r28-0012': 'the 1802 electorate is the author\'s estimate ("about 520": voters plus non-voters): not a figure the lists give',
    'r28-0016': 'conflict: the article has Ogle winning in 1820; the held 1820 Drogheda result elected Henry Metcalfe',
    'r28-0019': 'no office for the mayor of Drogheda',
    'r28-0020': 'no office for the mayor of Drogheda',
    'r29-0001': 'no office for a county high sheriff',
    'r29-0005': 'no date: the article gives Hillsborough but not when he sat',
    'r29-0006': 'his only seat row has no date (r29-0005): no person is registered for his birth and death alone',
    'r29-0010': 'conflict: the article ends his Louth seat with his death in 1740; the held seat runs to 1745',
    'r29-0011': 'conflict: a death in 1740 against the held Louth seat to 1745 (and "c. 1700" only for his birth)',
    'r29-0012': 'his Dunleer seat from 8 Nov 1715 needs an end: the held Dunleer members (Ludlow from Nov 1715, Tenison from 21 Dec 1715) fill both places',
    'r29-0013': 'conflict: a Dundalk election of 26 June 1727 against the general election of November 1727 the held seat starts at',
    'r29-0017': 'conflict: a 1768 Louth seat for Lord Clermont would be a third member beside the held Foster (from 1768) and James Fortescue (1761-82)',
    'r29-0019': 'conflict: Privy Councillor in 1764 against the held swearing of May 1755',
    'r29-0020': 'no office for custos rotulorum',
    'r29-0023': 'no date for his Dundalk seat, and the date it would end at conflicts (r29-0024)',
    'r29-0024': 'conflict: a Louth seat from 1757 against the held 1761 (the article itself says 1761 on p. 11)',
    'r29-0027': 'conflict: a seat from 1790 against the held Louth seat from 1795; the article does not name the seat',
    'r29-0035': 'a swearing at Windsor is the UK Privy Council, which Civgraph has no office for',
    'r29-0036': 'no offices for these UK posts',
    'r30-0002': 'no office for a county high sheriff',
    'r30-0009': 'conflict: a seat for Charles Ruxton from 1768 would be a third Ardee member beside John Ruxton (from 1751) and George Lowther (the list of 1769)',
    'r30-0010': 'waits on the page image (the family tree\'s text is garbled)',
    'r30-0011': 'no seat and no dates: the article names him a member, not his seat or years',
    'r30-0012': 'his only seat row has neither seat nor dates (r30-0011): no person is registered',
    'r30-0013': 'no office for a county high sheriff',
    'r31-0022': 'no date: "former member for Killyleagh"',
    'r31-0025': 'no office for the Sovereign of Belfast',
    'r31-0028': 'the 1707 Belfast by-election (the corporation\'s six votes) is not filed: no day',
    'r31-0033': 'not identifiable: "Sir Arthur Cairnes" is not a member Civgraph or the History of Parliament holds, and the 1713 dissenters include Sir Alexander Cairnes (901151, County Monaghan from 1713); the seat is not named',
    'r31-0034': 'the seat is not named, and Hugh Henry (900639) is held for Antrim only from the list of 1721: joined by name alone',
}


def precision(d):
    return None if not d else {4: 'year', 7: 'month', 10: 'day'}[len(d)]


def dump(path, doc, indent=1):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=indent)
        fh.write('\n')


def mine(c):
    return str(c.get('fact') or '').endswith(TAG)


def work_title(citation):
    """The article as reference-dates.json names a work: its author, title and journal, without year and pages."""
    return re.sub(r'\s*\(\d{4}\),\s*pp\.\s*[\d\-–]+\s*$', '', citation.strip())


def post_union_records(rows):
    """The web-checked records of POST_UNION; stops where a contest file does not say what the article says."""
    out = []
    for contest, (fids, page, named) in POST_UNION.items():
        path = os.path.join(ELECTIONS_DIR, UK, contest + '.json')
        held = {c['candidateName']: c for c in json.load(open(path, encoding='utf-8'))['Constituency']['countGroup']}
        votes = {n: int((c.get('Candidate_First_Pref_Votes') or '0').replace(',', '')) for n, c in held.items()}
        agree, compared = [], []
        for name, (polled, elected) in named.items():
            if name not in held or (held[name]['Status'] == 'Elected') != elected or (polled is not None and votes[name] != polled):
                sys.exit(f'FAIL: {contest}: {name} is not held as the article has him ({held.get(name)})')
            agree.append(name + (f' votes {polled},' if polled is not None else '') + (' elected' if elected else ' not elected'))
            compared += ['candidate votes'] if polled is not None and 'candidate votes' not in compared else []
        compared.append('who was elected')
        if 'r28-0011' in fids and sum(votes.values()) != 421:
            sys.exit(f'FAIL: {contest}: the votes do not add to the 421 who voted')
        for fid in fids:
            if fid in POST_UNION_ALSO:
                compared.append(POST_UNION_ALSO[fid][0])
                agree.append(POST_UNION_ALSO[fid][1])
        r = rows[fids[0]]
        out.append({'batch': WEB_BATCH, 'file': f'{UK}/{contest}.json',
                    'title': f"{r['citation'].strip()}, at p{'p' if re.search(r'[,-]', page) else ''}. {page} (doi:{r['doi']})",
                    'publisher': 'Journal of the County Louth Archaeological and Historical Society', 'url': 'https://doi.org/' + r['doi'],
                    'kind': 'academic', 'scope': 'this contest', 'checked': True, 'compared': compared, 'disagreements': [],
                    'check': 'All agree: ' + '; '.join(agree) + '.', 'accessed': '2026-12-20'})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ledger', required=True)
    ap.add_argument('--report', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    rows = {r['fact_id']: r for r in csv.DictReader(open(a.ledger, encoding='utf-8-sig'))}
    from import_academic_ledger import ledger_citation   # noqa: E402
    from import_journal_offices import tenure_id   # noqa: E402

    # every row is accounted for, once
    groups = [set(TENURES), set(CITE), set(DATES), set(POLL_ROWS), set(USED_WITH), POST_UNION_ROWS, set(LEFT_OUT)]
    seen = set()
    for g in groups:
        if seen & g:
            sys.exit(f'FAIL: rows in two groups: {sorted(seen & g)}')
        seen |= g
    if seen != set(rows):
        sys.exit(f'FAIL: rows not accounted for {sorted(set(rows) - seen)}; unknown rows {sorted(seen - set(rows))}')

    def cite(fid):
        c = ledger_citation(rows[fid])
        c['fact'] = fid + TAG
        return c

    # ---- the new tenures
    held = {}
    for f in HELD_FILES + [os.path.join(TENURES_DIR, n) for n in sorted(os.listdir(TENURES_DIR))]:
        if f.endswith('.json') and f != OUT_FILE and f not in held:
            held[f] = json.load(open(f, encoding='utf-8'))
    taken = {t['id'] for doc in held.values() for t in doc['tenures']}
    tenures = []
    for fid, (oid, pid, start, end, start_by, still, began, ended, note) in TENURES.items():
        r = rows[fid]
        if r['office_id'] and r['office_id'] != oid and oid != 'irish-commons-member':
            sys.exit(f'FAIL: {fid} is for {r["office_id"]}, not {oid}')
        t = {'id': None, 'personId': pid, 'officeId': oid, 'start': start, 'startPrecision': precision(start), 'end': end,
             'endPrecision': precision(end), 'began': began, 'ended': ended if end else None}
        if start_by:
            t['startBy'] = start_by
        if still:
            t['stillInPostOn'] = still
        if note:
            t['note'] = note
        t['matchedBy'] = HELD_MATCH.get(pid) or REGISTERED_BY
        t['citations'] = [cite(fid)]
        t['citations'] += [cite(x) for x in EXTRA_CITES.get(fid, [])]
        t['id'] = tenure_id(t, taken)
        tenures.append(t)
    tenures.sort(key=lambda t: (t['officeId'], t['start'] or t.get('startBy') or t['end'] or '', t['id']))

    # ---- citations on held tenures (this step's own taken out first)
    cited = 0
    by_id = {}
    for f in HELD_FILES:
        for t in held[f]['tenures']:
            t['citations'] = [c for c in t['citations'] if not mine(c)]
            by_id[t['id']] = t
    for fid, ids in CITE.items():
        for tid in ids:
            if tid not in by_id:
                sys.exit(f'FAIL: {fid}: no held tenure {tid}')
            by_id[tid]['citations'].append(cite(fid))
            cited += 1

    # ---- registrations
    persons = []
    for pid, (name, born, died, facts) in sorted(REGISTER.items()):
        ts = [t for t in tenures if t['personId'] == pid]
        if not ts:
            sys.exit(f'FAIL: {pid} {name} would be registered without a tenure')
        p = {'personId': pid, 'key': name.lower(), 'displayName': name, 'aliases': [name], 'officialPersonIds': [],
             'basis': sorted({t['officeId'] for t in ts}), 'citations': [cite(f) for f in facts][:4]}
        if born:
            p['born'] = born
        if died:
            p['died'] = died
        if born or died:
            p['lifeSource'] = 'the cited sources'
        persons.append(p)

    # ---- reference dates (one work per person: a person who has an entry already keeps it)
    ref = json.load(open(DATES_FILE, encoding='utf-8'))
    ref['people'] = {pid: e for pid, e in ref['people'].items() if not any(str(f).endswith(TAG) for f in e.get('facts') or [])}
    used = {e['source'] for e in ref['people'].values()}
    ref['sources'] = {k: v for k, v in ref['sources'].items() if not k.startswith(DATES_PREFIX) or k in used}
    dated = 0
    for fid, (pid, born, died, page, how) in DATES.items():
        r = rows[fid]
        if pid in ref['people']:
            sys.exit(f'FAIL: {fid}: {pid} has dates from {ref["people"][pid]["source"]} already (one work per person)')
        for v in (born, died):
            if v and v not in r['date_or_as_at']:
                sys.exit(f'FAIL: {fid}: {v} is not in the row ({r["date_or_as_at"]})')
        key = DATES_PREFIX + r['doi']
        ref['sources'][key] = {'title': work_title(r['citation']), 'year': int(re.search(r'\((\d{4})\)', r['citation']).group(1)), 'doi': r['doi']}
        e = {'source': key, 'entry': r['person_as_printed']}
        if born:
            e['born'] = born
        if died:
            e['died'] = died
        e['page'] = page
        checked = {f: CHECKED[(pid, f)] for f in ('born', 'died') if (pid, f) in CHECKED and e.get(f)}
        if checked:
            e['checkedAgainst'] = checked
        e['matchedBy'] = how
        e['facts'] = [fid + TAG]
        ref['people'][pid] = e
        dated += 1
    ref['people'] = dict(sorted(ref['people'].items(), key=lambda kv: int(kv[0])))

    # ---- the poll of 14-16 March 1798 (the day it closed)
    p = {fid: rows[fid] for fid in POLL_ROWS}
    if not ('Hardman 203' in p['r28-0005']['value'] and 'Smyth 155' in p['r28-0005']['value'] and '358' in p['r28-0008']['value']):
        sys.exit('FAIL: the 1798 poll rows do not give Hardman 203, Smyth 155, 358 voted')
    cand = [('Edward', 'Hardman', '203', 'Elected'), ('Ralph', 'Smyth', '155', 'Not elected')]
    group = [{'Candidate_First_Pref_Votes': v, 'Candidate_Id': '', 'Constituency_Number': '', 'Count_Number': '1', 'Firstname': fn,
              'Occurred_On_Count': '', 'Party_Colour': '#888888', 'Party_Name': '', 'Status': st, 'Surname': sn, 'Total_Votes': v,
              'Transfers': '0.00', 'candidateName': f'{fn} {sn}', 'id': i} for i, (fn, sn, v, st) in enumerate(cand)]
    r0 = p['r28-0005']
    poll = {'Constituency': {'countInfo': {'Constituency_Name': 'Drogheda', 'Constituency_Number': '', 'Number_Of_Seats': '1', 'Spoiled': '',
                                           'Total_Electorate': '', 'Total_Poll': '358', 'Valid_Poll': ''}, 'countGroup': group},
            'kind': 'by-election',
            'sources': [{'title': r0['citation'].strip(), 'kind': 'academic', 'url': 'https://doi.org/' + r0['doi'],
                         'note': 'pp. 320, 326-327; facts only, the article is not reproduced (w58-academic ledger rows ' + ', '.join(POLL_ROWS) + ')'}],
            'checked': "figures read from the article's pages: the running totals of the three days agree with the close",
            'partyLabels': 'none-recorded', 'pollDate': '1798-03-16',
            'note': ("Poll 14 to 16 March 1798 (the day it closed); 358 voted. The vacancy followed Edward Hardman's unseating on "
                     "Ralph Smyth's petition after the general election of November 1797.")}
    poll_file = os.path.join(ELECTIONS_DIR, BODY, '1798-03-16', 'drogheda.json')

    web = post_union_records(rows)

    # ---- report
    report = []
    for fid in sorted(rows):
        r = rows[fid]
        if fid in TENURES:
            t = next(t for t in tenures if any(c['fact'] == fid + TAG for c in t['citations']))
            what = f"tenure {t['id']}"
        elif fid in CITE:
            what = 'cited on ' + ', '.join(CITE[fid])
        elif fid in DATES:
            d = DATES[fid]
            what = f"reference dates of {d[0]}: " + ', '.join(f'{k} {v}' for k, v in (('born', d[1]), ('died', d[2])) if v)
        elif fid in POLL_ROWS:
            what = 'poll irish-house-of-commons/1798-03-16/drogheda.json'
        elif fid in USED_WITH:
            what = USED_WITH[fid]
        elif fid in POST_UNION_ROWS:
            what = 'cited on the held contests ' + ', '.join(c for c, (fids, _, _) in POST_UNION.items() if fid in fids)
        else:
            what = 'not loaded: ' + LEFT_OUT[fid]
        report.append({'fact_id': fid, 'status': r['status'], 'person': r['person_as_printed'], 'result': what})
    os.makedirs(a.report, exist_ok=True)
    with open(os.path.join(a.report, 'pre1801-import-report.csv'), 'w', encoding='utf-8', newline='') as fh:
        w = csv.DictWriter(fh, ['fact_id', 'status', 'person', 'result'])
        w.writeheader()
        w.writerows(report)
    print(f'pre-1801: {len(tenures)} tenures, {len(persons)} persons registered, {cited} citations on held tenures, '
          f'{dated} reference-date entries, 1 poll, {len(web)} held contests cited; rows {len(rows)} (left out {len(LEFT_OUT)})')
    if not a.write:
        print('(dry run: pass --write)')
        return

    dump(OUT_FILE, {'schemaVersion': 1, 'description': (
        'Seats in the Irish House of Commons before 1801, and one Chief Secretary for Ireland, from four journal articles the '
        'w58-academic ledger read (ranks 28, 29 and 31: Corcoran 1984 on Drogheda, O Neill 1997 on the Fortescues, Sherry 2013 on '
        'the Ulster members of 1692-1714), each cited to its page. Written by scripts/ingest/facts/import_academic_pre1801.py '
        '(w59-pre1801, owner approval of 18 Dec 2026). A member known only as sitting in a parliament has start null and '
        'startBy its year.'), 'tenures': tenures})
    for f in HELD_FILES:
        dump(f, held[f])
    nc = json.load(open(NONCAND_FILE, encoding='utf-8'))
    others = [q for q in nc['persons'] if not (BLOCK[0] <= int(q['personId']) <= BLOCK[1])]
    nc['persons'] = others + persons
    dump(NONCAND_FILE, nc)
    dump(DATES_FILE, ref)
    os.makedirs(os.path.dirname(poll_file), exist_ok=True)
    dump(poll_file, poll)
    from import_irish_parliament import merge_body_dates   # noqa: E402
    index = json.load(open(INDEX_FILE, encoding='utf-8'))
    body = next(b for b in index['bodies'] if b['slug'] == BODY)
    body['dates'] = merge_body_dates(body['dates'], {'1798-03-16': ['Drogheda']})
    dump(INDEX_FILE, index, indent=2)
    checked = json.load(open(WEB_CHECKED, encoding='utf-8'))
    checked['batches'] = [b for b in checked['batches'] if b['id'] != WEB_BATCH] + [{'id': WEB_BATCH, 'note': WEB_NOTE}]
    checked['records'] = [q for q in checked['records'] if q.get('batch') != WEB_BATCH] + web
    dump(WEB_CHECKED, checked)
    print('written')


if __name__ == '__main__':
    main()
