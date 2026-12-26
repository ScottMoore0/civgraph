#!/usr/bin/env python3
"""The academic articles whose facts agree with Civgraph's, as citations (owner approval of 23 Dec 2026; w64-papers).

The stage-6 comparison of 607 papers (journal-articles-catalogue/stage6) found 4,453 rows, 3,297 separate facts, that agree
with a held record; the reading of 48 papers' page images added more. Each row becomes a reference: the article, its
page and what of it agrees. Facts and references only; no text of an article is held and no figure changes.

  * a figure of a whole election (a party's votes, share or seats, the turnout): once for each election and article, in
    data/elections/article-agreements.json, which the election's own page lists in a folded list. Stage 5 wrote such a
    citation on every contest of the election; with 19 articles on one general election that would be 780 rows of it.
  * a figure, a candidate or a member of one contest: a checked citation of that contest
    (data/elections/web-checked-sources.json, batch journal-figures-2026-12-23);
  * an office holder: on the holder's tenure (data/offices/tenures/*.json);
  * a party's founding, split, merger, renaming or end, and its leaders: on the held party event or the leader's tenure.

A row is left out, and listed in the report with the reason, where the article names another person than the record it
was matched to, where its dates fall outside the tenure, or where no single contest can be found for it. Rows whose
passage was read again and settled by hand are in DECIDED, with the reason; the rules never override it. Citations of
this step carry the fact id with TAG, and are taken out first, so a second run writes the same files. Run after
heads-of-government.

  python scripts/ingest/facts/import_papers_agreements.py --stage6 DIR [--images DIR] --records SQLITE --report DIR [--write]
"""
import argparse
import collections
import csv
import difflib
import glob
import json
import os
import re
import unicodedata

from journal_offices_evidence import open_sqlite_handle

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
WEB_CHECKED = os.path.join(REPO, 'data', 'elections', 'web-checked-sources.json')
ARTICLES = os.path.join(REPO, 'data', 'elections', 'article-agreements.json')
TENURES = os.path.join(REPO, 'data', 'offices', 'tenures')
EVENTS = os.path.join(REPO, 'data', 'elections', 'parties', 'party-events.json')
BATCH, READ, TAG = 'journal-figures-2026-12-23', '2026-12-23', '@w64-papers'
PREFIX = 'data/elections-source/data/elections/'
PAGE = re.compile(r'[0-9ivxlc]+([-–][0-9ivxlc]+)?')
BATCH_NOTE = ("Facts in 607 more journal articles (the journal-articles extraction, stage 6, 23 Dec 2026) that agree with "
              'the contest they were compared with: figures by party, turnout and electorate, candidates and their votes, and who was '
              'elected. The figures an article gives for a whole election are in article-agreements.json, once for each election. A row '
              'that differs is listed for the owner and changes nothing. Subscription works: cited by author, title, journal, volume, '
              'year, page and DOI; figures only.')
# proper names kept with their capitals when a title printed in capitals is set in ordinary letters
PROPER = {w.lower(): w for w in ('Ireland Irish Northern Ulster Republic STV Fianna Fail Dail Eireann Sinn Fein Lisbon European Labour '
                                 'British Britain England Acton Parliament Galway Westminster Tory Lord October May I').split()}


def fold(s):
    return unicodedata.normalize('NFKD', str(s or '').replace('’', "'")).encode('ascii', 'ignore').decode().lower()


# a title before a name or a place (Duke of Richmond, Baron Talbot, 4th Earl); H. E. Duke keeps his surname
TITLE = re.compile(r'\b(?:Duke|Marquess|Marquis|Baron|Archbishop|Bishop)\b(?= of\b| [A-Z])|\b\d+(?:st|nd|rd|th)\b')


def words_of(s):
    drop = ('sir', 'dr', 'mr', 'mrs', 'ms', 'lord', 'the', 'of', 'earl', 'viscount', 'later', 'junior', 'senior')
    s = TITLE.sub('', str(s or ''))
    return [w for w in re.findall(r'[a-z]+', fold(s).replace("'", '')) if len(w) > 1 and w not in drop]


def sentence_case(title):
    """A title printed all in capitals, in ordinary letters: the first word, a word after a colon and proper names keep theirs."""
    out, start = [], True
    for w in title.split(' '):
        low = w.lower()
        core = re.sub(r"'s$", '', low.strip("'‘’“”().,:;?"))
        new = low.replace(core, PROPER[core], 1) if core in PROPER else low
        if start:
            i = next((k for k, c in enumerate(new) if c.isalpha()), 0)
            new = new[:i] + new[i:i + 1].upper() + new[i + 1:]
        out.append(new)
        start = w.endswith((':', '?', '.'))
    return ' '.join(out).replace('great Britain', 'Great Britain').replace('Northern ireland—ii', 'Northern Ireland—II')


def mostly_capitals(s):
    letters = [x for x in s if x.isalpha()]
    return bool(letters) and sum(x.isupper() for x in letters) / len(letters) > 0.8


def author_case(who):
    """BARR, COLIN as Barr, Colin; initials and names already in ordinary letters are left."""
    if not mostly_capitals(who) or len(re.findall('[A-Za-z]{2,}', who)) < 2 and not re.search('[A-Z]{3,}', who):
        return who
    return re.sub(r'(Mc)?([A-Z]{2,})', lambda m: (m.group(1) or '') + m.group(2).capitalize(), who)


def work_title(citation):
    """The staged citation as the site prints it: no empty author, no 'None' for a missing volume, no '?' for its pages."""
    c = citation.strip().lstrip(', ').strip()
    c = c.replace(' None(', ' (').replace(' None (', ' (').replace(', pp. ?', '').replace(',  (', ' (').replace("electors1'", "electors'")
    m = re.match(r"^(?:(.*?), )?'(.*)'(, .*| \(.*)$", c)
    if not m:
        return c
    who, title, rest = m.group(1) or '', m.group(2), m.group(3)
    if mostly_capitals(title):
        title = sentence_case(title.replace(' 0F ', ' OF ').replace('GAL WAY', 'GALWAY'))
    who = author_case(who)
    return f"{who + ', ' if who else ''}'{title}'{rest}"


def publisher(citation):
    m = re.search(r"', (.+?)(?: [IVXLC\d]+(?:\([^)]*\))?)? \(\d{4}\)", work_title(citation))
    return m.group(1).strip() if m else None


def load(path):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def dump(path, doc):
    # written beside the file and moved over it, so a run that is stopped never leaves half a file
    with open(path + '.new', 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')
    os.replace(path + '.new', path)


def read_rows(folder, name):
    with open(os.path.join(folder, name), encoding='utf-8-sig') as fh:
        return list(csv.DictReader(fh))


def page_of(row):
    return row['page'] if PAGE.fullmatch(row['page'] or '') else None


def academic(row):
    out = {'kind': 'academic', 'title': work_title(row['citation'])}
    if page_of(row):
        out['page'] = row['page']
    if row['doi']:
        out['url'] = f"https://doi.org/{row['doi']}"
    out['fact'] = row['fact_id'] + TAG
    return out


# ---------------------------------------------------------------------------------------------- elections
FIGURES = [('total votes ', 'valid poll'), ('total seats ', 'seats'), ('votes ', 'votes'), ('vote% ', 'vote shares'), ('seats ', 'seats'),
           ('candidates ', 'candidates'), ('turnout% ', 'turnout'), ('electorate ', 'electorate')]


def figures_of(text):
    """What of an election row agrees, from the comparison's words ('(national): vote% 1.85, seats 0')."""
    names = []
    for part in text.split('): ', 1)[-1].split(', '):
        name = next((n for head, n in FIGURES if part.strip().startswith(head)), None)
        if name and name not in names:
            names.append(name)
    return names


def norm(s):
    drop = ('county', 'co', 'city', 'borough', 'the', 'of', 'and', 'constituency', 'division', 'town')
    return ' '.join(sorted(w for w in re.findall(r'[a-z]+', fold(s).replace("'", '')) if w not in drop))


class Contests:
    """The contests of a records build, read only."""

    def __init__(self, path):
        self.db = open_sqlite_handle(path, read_only=True)
        self.by_key = {}

    def of(self, key):
        if key not in self.by_key:
            self.by_key[key] = [(name, (f or '').replace(PREFIX, '')) for name, f in
                                self.db.execute('select name, source_file from contests where election_key=? order by seq', (key,))]
        return self.by_key[key]

    def named(self, key, name, electorate=None):
        """The one contest of the name; of a borough and a county of one name, the one with the electorate given."""
        hits = [f for n, f in self.of(key) if norm(n) == norm(name) and f]
        if len(hits) > 1 and electorate:
            hits = [f for f in hits if self.db.execute('select 1 from contests where election_key=? and source_file in (?, ?) and electorate=?',
                                                       (key, f, PREFIX + f, electorate)).fetchone()]
        return hits[0] if len(hits) == 1 else None

    def of_person(self, key, pid):
        """The contests of the election the person stood in, with his votes and whether he was elected."""
        rows = self.db.execute(
            'select c.source_file, k.first_prefs, k.elected, k.name from candidacies k join contests c '
            'on c.election_key=k.election_key and c.seq=k.contest_seq where k.election_key=? and k.person_id=?', (key, pid))
        return [(f.replace(PREFIX, ''), votes, elected, name) for f, votes, elected, name in rows if f]

    def of_name(self, key, name, votes=None):
        """The same for a candidate whose person id has changed since the comparison: by the name printed, with the votes where the article gives them."""
        rows = self.db.execute(
            'select c.source_file, k.first_prefs, k.elected, k.name from candidacies k join contests c '
            'on c.election_key=k.election_key and c.seq=k.contest_seq where k.election_key=?', (key,))
        return [(f.replace(PREFIX, ''), v, elected, held) for f, v, elected, held in rows
                if f and words_of(held) == words_of(name) and (votes is None or v is not None and float(v) == votes)]

    def names(self):
        return dict(self.db.execute('select person_id, display_name from persons'))


def number(x):
    return f'{int(x):,}' if isinstance(x, (int, float)) and float(x).is_integer() else str(x)


def pages_text(pages):
    p = sorted(pages, key=lambda x: (int(re.match(r'\d+', x).group()) if re.match(r'\d', x) else 0, x))
    if not p:
        return ''
    return ('pp. ' if len(p) > 1 or re.search('[-–]', p[0]) else 'p. ') + ', '.join(x.replace('-', '–') for x in p)


def votes_said(row):
    m = re.search(r'__\d{4}-\d\d-\d\d(?:-[a-z-]+)?: ([\d,.]+)$', row['what_agrees'])
    return float(m.group(1).replace(',', '')) if m else None


def person_said(row, found):
    """What the article agrees on about one candidate: his votes, that he was elected, or that he stood."""
    _, votes, elected, name = found
    if votes is not None and votes_said(row) == float(votes):
        return f'{name} {number(votes)} votes', 'candidate votes'
    if 'elected' in row['what_agrees'] and elected:
        return f'{name} elected', 'who was elected'
    return f'{name} stood', 'candidates'


def contest_said(row):
    """What the article agrees on about one contest's figures."""
    if row['fact_type'] == 'population':
        return f"electorate {number(int(re.search(r'electorate (\d+)', row['what_agrees']).group(1)))}", ['electorate']
    tail = row['what_agrees'].split('): ', 1)[-1].replace('vote% ', 'share ').replace('turnout% ', 'turnout ')
    party = '' if (row.get('party') or '').lower() == 'all' else row.get('party') or ''
    said = f'{party} {tail}'.strip()
    return re.sub(r'(share|turnout) ([\d.]+)', r'\1 \2%', said), figures_of(row['what_agrees']) or ['figures']


def elections(rows, contests, report):
    """(whole-election agreements by election and article, contest agreements by file and article)."""
    whole, single = {}, {}
    for r in rows:
        ids = r['civgraph_ids'].split(';')
        key = next(x for x in ids if '__' in x)
        contest = next((x[8:] for x in ids if x.startswith('contest:')), None)
        pid = next((x[7:] for x in ids if x.startswith('person:')), None)
        said, compared, f = None, [], None
        if not contests.of(key):
            report(r, 'left out', 'the election is not in the records under this key')
            continue
        if pid:
            found = contests.of_person(key, pid)
            if not found and (r.get('candidate') or r.get('person')):
                found = contests.of_name(key, r.get('candidate') or r['person'], votes_said(r))
            if len(found) != 1:
                report(r, 'left out', f'{len(found)} contests of the election hold the person')
                continue
            f = found[0][0]
            said, one = person_said(r, found[0])
            compared = [one]
        elif contest:
            said_electorate = re.search(r'electorate (\d+)$', r['what_agrees'])
            f = contests.named(key, contest, int(said_electorate.group(1)) if said_electorate else None)
            if not f:
                report(r, 'left out', 'no single contest of that name')
                continue
            said, compared = contest_said(r)
        elif r['what_agrees'].startswith('elected MEP'):
            if len(contests.of(key)) != 1:
                report(r, 'left out', 'no single contest')
                continue
            f, said, compared = contests.of(key)[0][1], f"{r['person']} elected", ['who was elected']
        if f:
            slot = single.setdefault((f, r['doi']), {'row': r, 'pages': set(), 'said': [], 'compared': []})
            slot['compared'] += [c for c in compared if c not in slot['compared']]
            slot['said'] += [said] if said not in slot['said'] else []
            report(r, 'contest', f)
        else:
            slot = whole.setdefault((key, r['doi']), {'row': r, 'pages': set(), 'figures': []})
            names = ['seats'] if r['fact_type'] == 'party_fact' else figures_of(r['what_agrees']) or ['figures']
            slot['figures'] += [n for n in names if n not in slot['figures']]
            report(r, 'election', key)
        if page_of(r):
            slot['pages'].add(r['page'])
    return whole, single


def contest_records(single, have):
    out = []
    for (f, doi), s in sorted(single.items()):
        url = f'https://doi.org/{doi}'
        if (url, f) in have:
            continue
        at = pages_text(s['pages'])
        said, more = s['said'][:12], len(s['said'][12:])
        out.append({'batch': BATCH, 'file': f, 'title': f"{work_title(s['row']['citation'])}{', at ' + at if at else ''} (doi:{doi})",
                    'publisher': publisher(s['row']['citation']), 'url': url, 'kind': 'academic', 'scope': 'this contest', 'checked': True,
                    'compared': sorted(s['compared']), 'disagreements': [],
                    'check': 'All agree: ' + '; '.join(said) + (f'; and {more} more' if more else '') + '.', 'accessed': READ})
    return out


def election_document(whole):
    works, by_election = {}, {}
    for (key, doi), s in sorted(whole.items()):
        works.setdefault(doi, work_title(s['row']['citation']))
        entry = {'doi': doi, 'agrees': sorted(s['figures'])}
        if s['pages']:
            entry['pages'] = pages_text(s['pages'])
        by_election.setdefault(key, []).append(entry)
    return {'schemaVersion': 1,
            'description': 'Academic articles that print figures of a whole election which agree with the sum of its contests on Civgraph: once for each '
                           'election and article, with the pages and which figures agree. The election page lists them in a folded list; the citations of one '
                           'contest are in web-checked-sources.json. References only: no text and no figure of an article is held. Written by '
                           'scripts/ingest/facts/import_papers_agreements.py; read by packages/core/src/article-agreements.mjs.',
            'works': dict(sorted(works.items())), 'elections': by_election}


# ---------------------------------------------------------------------------------------------- offices and parties
def year(d):
    return int(d[:4]) if d and re.match(r'\d{4}', d) else None


def slug_of(name):
    return re.sub(r'[^a-z]+', '-', fold(name).replace("'", '')).strip('-')


def dated(row):
    return bool(row.get('start') or row.get('end') or row.get('date'))


# years a paper's date may lie outside what is held of a term with an open side, before it must be another man's
SPAN = 40


def within(t, row):
    """Do the article's dates fit the tenure, to the year? A tenure with no date to compare fits only an undated row.

    A term held only as "in post by" a year has no start to compare: the article's own term must then take in that year,
    and on an open side no date may lie more than SPAN years from what is held.
    """
    start, by, end = year(t['start']), year(t.get('startBy')), year(t['end'] or t.get('stillInPostOn'))
    first, last = year(row.get('start') or row.get('date') or row.get('as_at')), year(row.get('end'))
    given = [y for y in (first, last) if y]
    if not given:
        return True
    known = [y for y in (start, by, end) if y]
    if not known:
        return False
    if start is None and by and row.get('start') and last and not first <= by <= last:
        return False
    return all((min(known) - SPAN if start is None else start) <= y <= (year(t['end']) or max(known) + SPAN) for y in given)


def name_agrees(printed, slug):
    """The article's surname is a word of the record's name; a peer's title may stand for it.

    A given name counts only beside a surname spelt nearly alike (Audley Mervyn, Audley Mervin)."""
    held = set(re.sub(r'-\d+$', '', slug).replace('o-', 'o').split('-')) | set(slug.split('-'))
    before = words_of(printed.split(',')[0])
    words = words_of(printed)
    if ',' in printed and len(before) == 1:
        words = before
    elif len(before) > 1:
        words = words[1:]
    if held & {w for w in words if len(w) > 3 or w == words[-1]}:
        return True
    return len(before) > 1 and before[0] in held and any(difflib.SequenceMatcher(None, before[-1], w).ratio() >= 0.8 for w in held)


# Rows whose passage was read again on 26 Dec 2026: the tenure each supports, or None where it supports none held, and why.
CLERMONT = 'the member for Louth 1745-60 and Monaghan 1761-70 who became Earl of Clermont, not William Fortescue of Whiterath'
MINISTER = 'J. M. O\'Sullivan, the Cumann na nGaedheal minister to 1932, not Jan O\'Sullivan, minister from 2014'
RICHMOND = 'the Duke of Richmond, Lord Lieutenant 1807-13: his own term is in academic-papers.json (papers-new-facts)'
ADVENTURER = 'one name in a list of adventurers who sat in 1661; no seat or other fact given'
DECIDED = {
    'eir.2012.0015#22': ('ie-minister-for-education:100093:1925', MINISTER),
    'eir.2014.0019#55': ('ie-minister-for-education:100093:1925', MINISTER),
    'nhr.2001.0029#8': (None, RICHMOND),
    'nhr.2001.0029#18': (None, RICHMOND),
    'S0018246X00027436#37': (None, RICHMOND),
    'nhr.2001.0029#10': (None, 'Earl Talbot, Lord Lieutenant to 1821, not the Duke of Shrewsbury of 1713: his own term is in academic-papers.json'),
    '27695431#7': (None, 'Sir William Russell, Lord Deputy in 1594: his own term is in academic-papers.json'),
    '27729676#26': (None, 'Thomas Howard, Earl of Surrey, 1520-22, not Archbishop Thomas Jones'),
    's002112140003399x#2': (None, 'Sir Henry Sidney, Lord Deputy 1565-71 and 1575-78, not Viscount Sidney of 1690'),
    '27699539#14': (None, 'Sir Henry Sidney, Lord Deputy from 1565, not Viscount Sidney of 1690'),
    '27729877#3': ('irish-commons-monaghan:901451:1761', CLERMONT),
    '27729877#13': (None, 'James Fortescue, member for Dundalk 1757-60, not William Henry Fortescue; no Dundalk term of James is held'),
    's0021121400022744#22': (None, f'{ADVENTURER}: Anthony Morgan of 1661 is not Marcus Anthony Morgan, member in 1736 and 1749'),
    's0021121400022744#26': (None, f'{ADVENTURER}: Henry Tichborne, Baron Ferrard, was born in 1662'),
    '13689880208413069#48': ('ni-first-minister:84615:1998-07-01', 'First Minister at the election of June 2001, before he resigned on 1 July'),
}


def tenure_rows(rows, by_office, names, report):
    """tenure id -> the rows that agree with it."""
    out = collections.defaultdict(list)
    held = {t['id'] for ts in by_office.values() for t in ts}
    for r in rows:
        if r['fact_id'] in DECIDED:
            tenure, why = DECIDED[r['fact_id']]
            if tenure and tenure not in held:
                raise SystemExit(f"FAIL: {r['fact_id']} was settled on {tenure}, which is not held")
            if tenure:
                out[tenure].append(r)
            report(r, 'tenure' if tenure else 'left out', tenure or f'read again: {why}')
            continue
        m = re.match(r'([a-z0-9-]+): ([a-z0-9-]+)-(\d+) (.*)$', r['what_agrees'])
        printed = r.get('person') or r.get('candidate') or (r.get('value') if r['fact_type'] == 'party_fact' else '') or ''
        if not m:
            report(r, 'left out', 'the comparison names no tenure')
            continue
        office, slug, pid, since = m.groups()
        mine = [t for t in by_office.get(office, []) if t['personId'] == pid]
        if not mine:   # its holder has another person id since the comparison (two records joined): the same office from the same day
            mine = [t for t in by_office.get(office, []) if (t['start'] or t.get('startBy')) == since[:10] and name_agrees(printed, slug_of(names.get(t['personId'], '')))]
        if not name_agrees(printed, slug):
            other = [t for t in by_office.get(office, []) if name_agrees(printed.split(',')[0], slug_of(names.get(t['personId'], ''))) and within(t, r)]
            if len({t['personId'] for t in other}) != 1:
                report(r, 'left out', f'the article names {printed or "nobody"}, the record {slug}')
                continue
            mine = other
        fits = [t for t in mine if within(t, r)]
        if not dated(r) and office.startswith(('irish-commons-', 'protectorate-')):
            report(r, 'left out', 'undated, and namesakes held such seats')
            continue
        if not fits or (len(mine) > 1 and not dated(r)):
            report(r, 'left out', 'its dates fall outside the held term' if not fits else 'undated, and the person held the office more than once')
            continue
        said = year(r.get('start') or r.get('date') or r.get('end')) or 0
        best = min(fits, key=lambda t: abs((year(t['start'] or t.get('startBy') or t['end']) or 0) - said))
        out[best['id']].append(r)
        report(r, 'tenure', best['id'])
    return out


# the office a printed title means, where the comparison took the Taoiseach's or the President's for several
TITLES = {'President of the Executive Council': 'ie-president-executive-council', 'President of the Executive Council; Taoiseach': 'ie-president-executive-council',
          'President of Dáil Éireann': 'ie-president-dail-eireann', 'President of the Ministry (Dáil Éireann)': 'ie-president-dail-eireann',
          'President of Ireland': 'president-of-ireland', 'Taoiseach': 'taoiseach', 'Prime Minister of Northern Ireland': 'ni-prime-minister'}


def place_safest(rows, by_office, names, report):
    """The 'new' office terms the site holds now: the one tenure of the office whose holder and dates they fit."""
    placed = []
    for r in rows:
        office = r['civgraph_ids'][7:]
        if office in ('taoiseach', 'president-of-ireland', 'ni-prime-minister'):
            office = TITLES.get(r['office'])
        hit = [t for t in by_office.get(office, []) if name_agrees(r['person'], slug_of(names.get(t['personId'], ''))) and within(t, r)]
        if len(hit) > 1:
            hit = [t for t in hit if year(t['start'] or t.get('startBy')) == year(r['start'] or r['end'])]
        if len(hit) == 1:
            placed.append({**r, 'what_agrees': f"{office}: {slug_of(names[hit[0]['personId']])}-{hit[0]['personId']} held"})
        else:
            report(r, 'new', 'a term the site does not hold')
    return placed


def cite(target, rows):
    """Add the rows' citations: one for each article, on the first page of it that states the fact."""
    have = {c.get('url') for c in target['citations'] if c.get('url')}
    n = 0
    for r in sorted(rows, key=lambda r: (r['doi'], int(re.match(r'\d+', r['page']).group()) if re.match(r'\d', r['page'] or '') else 0)):
        c = academic(r)
        if not c.get('url') or c['url'] in have:
            continue
        have.add(c['url'])
        target['citations'].append(c)
        n += 1
    return n


def in_place(items, was):
    """The items in the order they stood in before this run; new ones after them."""
    at = {}
    for i, x in enumerate(was):
        at.setdefault(json.dumps(x, sort_keys=True), i)
    return sorted(items, key=lambda x: at.get(json.dumps(x, sort_keys=True), len(was)))


def untag(target):
    target['citations'] = [c for c in target['citations'] if not str(c.get('fact') or '').endswith(TAG)]


def event_rows(rows, events, report):
    out = collections.defaultdict(list)
    for r in rows:
        m = re.match(r'([a-z0-9-]+) ([a-z ]+) (\d{4}[\d-]*)$', r['what_agrees'])
        hit = [e for e in events if m and (e['partyId'], e['type'], e['date']) == m.groups()]
        if len(hit) != 1:
            report(r, 'left out', 'no single held event')
        elif r.get('date') and not (hit[0]['date'].startswith(r['date']) or r['date'].startswith(hit[0]['date'])):
            report(r, 'left out', f"the article's date {r['date']} is not the held {hit[0]['date']}")
        else:
            out[hit[0]['id']].append(r)
            report(r, 'party event', hit[0]['id'])
    return out


def staged_rows(stage6, images):
    """(the agreements, the 'safest' new office terms), each with the fact's own fields."""
    facts = {r['fact_id']: r for r in read_rows(stage6, 'facts.csv')}
    agreed = [{**facts[r['fact_id']], **r} for r in read_rows(os.path.join(stage6, 'import'), 'agreements-as-citations.csv')]
    safest = [{**facts[r['fact_id']], **r, 'what_agrees': ''} for r in read_rows(os.path.join(stage6, 'import'), 'new-facts-safest.csv')
              if r['fact_type'] == 'office_holding' and r['civgraph_ids'].startswith('office:')]
    if images:
        read = {r['fact_id']: r for r in read_rows(images, 'facts.csv')}
        agreed += [{**read[r['fact_id']], **r, 'what_agrees': r['reason']} for r in read_rows(images, 'comparison_raw.csv')
                   if r['fact_id'] not in facts and r['status'] == 'agrees']
    return agreed, safest


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--stage6', required=True, help='the staged stage-6 comparison (facts.csv, import/)')
    ap.add_argument('--images', help='the comparison of the facts read on page images (facts.csv, comparison_raw.csv)')
    ap.add_argument('--records', required=True)
    ap.add_argument('--report', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    agreed, safest = staged_rows(a.stage6, a.images)
    lines = []

    def report(r, outcome, detail):
        lines.append({'fact_id': r['fact_id'], 'type': r['fact_type'], 'outcome': outcome, 'detail': detail, 'what_agrees': r['what_agrees'],
                      'summary': r.get('summary', ''), 'citation': r['citation'], 'page': r['page']})

    contests = Contests(a.records)
    names = contests.names()
    docs = {p: load(p) for p in sorted(glob.glob(os.path.join(TENURES, '*.json')))}
    tenures, by_office = {}, collections.defaultdict(list)
    was = {}
    for t in (t for d in docs.values() for t in d['tenures']):
        was[t['id']] = t['citations']
        untag(t)
        tenures[t['id']] = t
        by_office[t['officeId']].append(t)
    rows = agreed + place_safest(safest, by_office, names, report)
    on_election = [r for r in rows if '__' in r['civgraph_ids']]
    on_office = [r for r in rows if '__' not in r['civgraph_ids'] and 'office:' in r['civgraph_ids']]
    on_party = [r for r in rows if r['fact_type'] == 'party_fact' and '__' not in r['civgraph_ids'] and 'office:' not in r['civgraph_ids']]
    placed = {id(r) for r in on_election + on_office + on_party}
    for r in rows:
        if id(r) not in placed:
            report(r, 'left out', 'a life date or a census figure')
    whole, single = elections(on_election, contests, report)
    by_tenure = tenure_rows(on_office, by_office, names, report)
    events = load(EVENTS)
    for e in events['events']:
        untag(e)
    by_event = event_rows(on_party, events['events'], report)
    n_tenure = sum(cite(tenures[i], rs) for i, rs in by_tenure.items())
    for i in by_tenure:
        tenures[i]['citations'] = in_place(tenures[i]['citations'], was[i])
    held_event = {e['id']: e for e in events['events']}
    n_event = sum(cite(held_event[i], rs) for i, rs in by_event.items())
    checked = load(WEB_CHECKED)
    others = [r for r in checked['records'] if r.get('batch') != BATCH]
    records = contest_records(single, {(r.get('url'), r.get('file')) for r in others})
    document = election_document(whole)
    os.makedirs(a.report, exist_ok=True)
    with open(os.path.join(a.report, 'agreements-report.csv'), 'w', encoding='utf-8-sig', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=list(lines[0]))
        w.writeheader()
        w.writerows(lines)
    print(f"{len(agreed)} agreements and {len(safest)} safest office terms: {dict(collections.Counter(x['outcome'] for x in lines))}")
    print(f"{sum(len(v) for v in document['elections'].values())} citations on {len(document['elections'])} whole elections ({len(document['works'])} articles); "
          f'{len(records)} on contests; {n_tenure} on {len(by_tenure)} tenures; {n_event} on {len(by_event)} party events')
    if not a.write:
        return
    at = next((i for i, r in enumerate(checked['records']) if r.get('batch') == BATCH), len(others))   # the batches of later steps stay after it
    checked['records'] = others[:at] + records + others[at:]
    if BATCH not in {b.get('id') for b in checked['batches']}:
        checked['batches'].append({'id': BATCH, 'note': BATCH_NOTE})
    dump(WEB_CHECKED, checked)
    dump(ARTICLES, document)
    dump(EVENTS, events)
    for p, d in docs.items():
        dump(p, d)


if __name__ == '__main__':
    main()
