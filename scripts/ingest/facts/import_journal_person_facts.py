#!/usr/bin/env python3
"""Person facts from the journal articles the owner holds privately (owner's go of 12 Dec 2026, re-using the
journal extraction he approved on 3-5 Dec 2026): dates of birth and death, occupations and other offices of
persons Civgraph holds, each cited to the article's author, title, journal, volume, issue, year, page and DOI.
No text of an article is held: a date, a short occupation or an office name, and the page.

Inputs (staged extractions, outside the repository):
  --stage2 / --stage3 / --stage4   journal-articles-catalogue stage folders (facts.csv, comparison.csv)
  --stage5                         optional: the stage-5 folder (12 Dec 2026); its facts are taken at high
                                   confidence only
  --catalogue                      the articles' catalogue (catalogue.sqlite): author, title, journal, volume,
                                   issue, year and DOI of each article
  --records                        a records build (its SQLite file): the persons, their candidacies and the
                                   dates their pages show
  --ip-links                       the Irish Parliament import's person links (import-report/links.csv): the
                                   mentions it joined to persons Civgraph holds
  --decisions                      optional: the owner's answers to the unclear-persons list (fact group ->
                                   person id), applied as matches (data/facts/journal-person-decisions.csv: the
                                   research verdicts accepted on 12-13 Dec 2026). Optional columns: `basis`, the
                                   evidence recorded as matchedBy; `withhold`, the attributes (born;died) of the
                                   group that are listed for the owner and never written
  --report                         where the review lists are written (every fact with its verdict, the
                                   unclear persons, the conflicts)

Writes (with --write):
  data/elections/persons/reference-dates.json        a date of birth or death where the person's page shows
      none, from one article (no held date is changed: a date that would change one is listed, standing
      approval 2 needs two agreeing independent sources)
  data/elections/persons/reference-occupations.json  occupations, the short name of the occupation only
  data/elections/persons/reference-offices.json      offices outside Civgraph's tenures and election results

A person is joined only on evidence beyond the name (docs/facts-model.md): a seat or candidacy the same article
gives him and Civgraph holds, the Irish Parliament import's link of the same article's mention, a registered
person who already cites the same article under the same name, or (for the yearbooks) the one candidate id
whose seats fit the period. Anything else goes to the owner's unclear-persons list, never guessed.
"""
import argparse
import collections
import csv
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from import_irish_parliament import HONORIFICS, SUFFIXES, clean_date, fold  # noqa: E402
from journal_offices_evidence import NICK, open_sqlite_handle  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
PERSONS = os.path.join(REPO, 'data', 'elections', 'persons')
DATES_FILE = os.path.join(PERSONS, 'reference-dates.json')
OCC_FILE = os.path.join(PERSONS, 'reference-occupations.json')
OFF_FILE = os.path.join(PERSONS, 'reference-offices.json')
NONCAND_FILE = os.path.join(PERSONS, 'non-candidate-persons.json')
HONOURS_FILE = os.path.join(PERSONS, 'honours.json')
TENURES_DIR = os.path.join(REPO, 'data', 'offices', 'tenures')
TENURES_OUT = 'journal-person-facts.json'
REPORT_DIR = ['.']
SOURCE_PREFIX = 'journal:'          # reference-dates source keys of this import: journal:<doi>

PEERAGE = {'baron', 'baroness', 'viscount', 'earl', 'marquess', 'marquis', 'duke', 'countess', 'lord', 'lady', 'bt', 'bart',
           'baronet', 'knight', 'archbishop', 'bishop', 'dean', 'primate'}
EXTRA_HONORIFICS = {'fr', 'father', 'mrs', 'miss', 'ms', 'dowager', 'count', 'senator', 'professor', 'prof', 'canon', 'very',
                    'most', 'reverend', 'judge', 'justice', 'master', 'counsellor', 'cornet', 'lieutenant', 'lieutenant-colonel',
                    'major-general', 'speaker', 'serjeant', 'sergeant', 'mr.', 'dr.'}
ELECTED_BODIES = ('house-of-commons-of-the-united-kingdom', 'dail-eireann', 'seanad-eireann', 'northern-ireland-assembly',
                  'parliament-of-northern-ireland', 'european-parliament', 'irish-house-of-commons', 'ireland-president',
                  'northern-ireland-forum-for-political-dialogue', 'northern-ireland-constitutional-convention')


def status_of(cmp_row):
    return cmp_row.get('final_status') or cmp_row.get('status_adjusted') or cmp_row.get('status') or ''


# ---------------------------------------------------------------- names
def tokens(name):
    """Folded name tokens, honorifics, suffixes, ordinals and bracketed words dropped; a peer's title after the
    comma is kept apart ('Arthur Annesley, 14th Baron Altham' -> (['arthur', 'annesley'], 'baron altham'))."""
    s = fold(name or '').lower()
    s = re.sub(r'\([^)]*\)', ' ', s)
    head, _, tail = s.partition(',')
    toks = [t.strip("'.") for t in re.split(r"[\s]+", head) if t.strip("'.")]
    toks = [t for t in toks if t not in HONORIFICS and t not in SUFFIXES and t not in EXTRA_HONORIFICS
            and not re.match(r'^\d+(st|nd|rd|th)?$', t)]
    title = ' '.join(t for t in re.split(r'\s+', tail) if t and not re.match(r'^\d+(st|nd|rd|th)?$', t) and t not in ('of', 'the'))
    return toks, title.strip()


def forename_ok(a, b):
    if not a or not b:
        return False
    a, b = a.replace('-', ''), b.replace('-', '')
    if a == b or b in NICK.get(a, set()) or a in NICK.get(b, set()):
        return True
    # an initial ("J. Smith") agrees with any forename of that letter
    return (len(a) == 1 and b.startswith(a)) or (len(b) == 1 and a.startswith(b))


RANKS = ('baron', 'viscount', 'earl', 'marquess', 'marquis', 'duke', 'bishop', 'archbishop')


def title_parts(name):
    """('7th', 'earl') from 'Robert Dillon, 7th earl of Roscommon'; None where not printed."""
    tail = fold(name or '').lower().partition(',')[2]
    o = re.search(r'\b(\d+)(st|nd|rd|th)\b', tail)
    r = next((k for k in RANKS if re.search(r'\b' + k + r'\b', tail)), None)
    return (o.group(1) if o else None, 'marquess' if r == 'marquis' else r)


def title_place(name):
    """'altham' from 'Arthur Annesley, 14th Baron Altham'; 'santry' from '3rd Baron Barry of Santry'."""
    tail = re.sub(r'\([^)]*\)', ' ', fold(name or '').lower()).partition(',')[2]
    if not any(re.search(r'\b' + k + r'\b', tail) for k in RANKS):
        return None
    words = [t for t in re.findall(r"[a-z'-]+", tail) if t not in RANKS and t not in ('of', 'the', 'st', 'nd', 'rd', 'th', 'and', 'in', 'county', 'later', 'cr')]
    return words[-1] if words else None


def titles_agree(a, b):
    """Where both names print an ordinal, a rank or the title's place, they are the same."""
    (oa, ra), (ob, rb) = title_parts(a), title_parts(b)
    pa, pb = title_place(a), title_place(b)
    return not (oa and ob and oa != ob) and not (ra and rb and ra != rb) and not (pa and pb and pa != pb)


def names_agree(a, b):
    """Two printed names of one man: the surname and the first forename agree (variants allowed), or the
    peer's title agrees ('earl of charleville' / 'charleville, 1 v.')."""
    ta, pa = tokens(a)
    tb, pb = tokens(b)
    if len(ta) >= 2 and len(tb) >= 2 and ta[-1] == tb[-1] and forename_ok(ta[0], tb[0]):
        return True
    return False


# ---------------------------------------------------------------- inputs
class Catalogue:
    def __init__(self, path):
        self.meta = {}
        con = open_sqlite_handle(path, read_only=True)
        for row in con.execute('select fname, doi, title, authors, container, volume, issue, year, page_range from catalogue'):
            self.meta[row[0]] = dict(zip(('fname', 'doi', 'title', 'authors', 'journal', 'volume', 'issue', 'year', 'pages'), row))
        con.close()

    def work(self, fname, fallback_doi=None):
        m = self.meta.get(fname) or {}
        doi = (m.get('doi') or fallback_doi or '').lower()
        authors = [a.strip() for a in (m.get('authors') or '').split(';') if a.strip()]
        # 'Kelly, James' -> 'James Kelly'
        authors = [' '.join(reversed([p.strip() for p in a.split(',', 1)])) if ',' in a else a for a in authors]
        vol = str(m.get('volume') or '').strip()
        issue = str(m.get('issue') or '').strip()
        return {'doi': doi, 'author': ' and '.join(authors) if len(authors) <= 2 else ', '.join(authors[:-1]) + ' and ' + authors[-1],
                'title': re.sub(r'\s+', ' ', (m.get('title') or '').strip()), 'journal': (m.get('journal') or '').strip(),
                'volume': vol, 'issue': issue, 'year': m.get('year'), 'pages': m.get('pages') or ''}


def journal_title(w):
    """'Select documents: ...', Irish Historical Studies 34(134)"""
    vol = w['volume'] + (f"({w['issue']})" if w['issue'] else '')
    return f"'{w['title']}', {w['journal']}" + (f' {vol}' if vol else '')


def clean_page(page):
    p = re.sub(r'\s', '', (page or '').replace('–', '-'))
    return p if re.match(r'^[0-9ivxlc]+(-[0-9ivxlc]+)?$', p) else None


def load_stage(folder, stage):
    facts = {r['fact_id']: r for r in csv.DictReader(open(os.path.join(folder, 'facts.csv'), encoding='utf-8-sig'))}
    rows = []
    for c in csv.DictReader(open(os.path.join(folder, 'comparison.csv'), encoding='utf-8-sig')):
        f = facts.get(c['fact_id'])
        if f is None:
            continue
        r = dict(f)
        r['stage'] = stage
        r['status'] = status_of(c)
        r['hint'] = c.get('civgraph_person') or ''
        r['review'] = c.get('review') or ''
        rows.append(r)
    return rows


class Held:
    """The persons of a records build: names, candidacies (body, year, constituency) and the dates their
    pages show; and the registered non-candidates of this checkout."""

    def __init__(self, records):
        con = open_sqlite_handle(records, read_only=True)
        self.name = {}
        self.surname = collections.defaultdict(set)
        self.names = collections.defaultdict(set)
        for pid, name in con.execute('select person_id, display_name from persons'):
            self.name[str(pid)] = name
        for name, pid in con.execute('select name, person_id from person_names'):
            pid = str(pid)
            self.names[pid].add(name)
            t, _ = tokens(name)
            if t:
                self.surname[t[-1]].add(pid)
        self.cands = collections.defaultdict(list)
        for pid, body, date, contest, elected in con.execute(
                'select c.person_id, e.body_slug, e.date, k.name, c.elected from candidacies c join r_elections e on e.key = c.election_key '
                'join contests k on k.election_key = c.election_key and k.seq = c.contest_seq where c.person_id is not null'):
            self.cands[str(pid)].append((body, int(date[:4]), contest or '', bool(elected)))
        self.card = {}
        for pid, card in con.execute('select id, card from person_cards'):
            c = json.loads(card)
            self.card[str(pid)] = {'born': c.get('born'), 'died': c.get('died'), 'hop': bool(c.get('historyOfParliament')),
                                   'bornSource': c.get('bornSource'), 'diedSource': c.get('diedSource')}
        con.close()
        self.noncand = {p['personId']: p for p in json.load(open(NONCAND_FILE, encoding='utf-8'))['persons']}
        for pid, p in self.noncand.items():
            for n in [p['displayName']] + (p.get('aliases') or []):
                self.names[pid].add(n)
                t, _ = tokens(n)
                if t:
                    self.surname[t[-1]].add(pid)
            self.name.setdefault(pid, p['displayName'])
            if pid not in self.card:
                self.card[pid] = {'born': p.get('born'), 'died': p.get('died'), 'hop': False,
                                  'bornSource': p.get('lifeSource'), 'diedSource': p.get('lifeSource')}

    def exists(self, pid):
        return str(pid) in self.name

    def lookup(self, printed):
        """Ids printed under a name that agrees (surname and first forename)."""
        t, _ = tokens(printed)
        if len(t) < 2:
            return []
        out = []
        for pid in sorted(self.surname.get(t[-1], ())):
            if any(names_agree(printed, n) for n in self.names[pid]):
                out.append(pid)
        return out

    def cites(self, pid, doi):
        p = self.noncand.get(pid)
        return bool(p and doi and any((c.get('url') or '').lower().endswith(doi) for c in p.get('citations') or []))


def norm_seat(text):
    s = fold(text or '').lower()
    s = re.sub(r'\b(county|co\.|city|borough|of|the|division|parliamentary|constituency)\b', ' ', s)
    s = s.replace("'", '').replace('-', ' ')
    return ' '.join(re.findall(r'[a-z]+', s))


SEAT_RE = re.compile(r"\b(?:MP|M\.P\.|TD|T\.D\.|MLA|member|returned|elected|sat|represented|seat)\b[^;,.]*?\bfor\s+([A-Z][A-Za-z'\. -]+?)(?=\s*(?:[,;(.]|\d|$| in | from | at | on | and | until | to |\s-))")


def seats_in(text):
    return [m.group(1).strip() for m in SEAT_RE.finditer(text or '')]


# ---------------------------------------------------------------- matching
def mention_context(all_rows):
    """(fname, printed person) -> seats (constituency, y0, y1) and years the same article gives him."""
    ctx = collections.defaultdict(lambda: {'seats': [], 'years': []})
    for r in all_rows:
        who = r.get('person') or r.get('candidate')
        if not who:
            continue
        c = ctx[(r['fname'], who)]
        ys = [int(m) for m in re.findall(r'\b(1[0-9]{3}|20[0-2][0-9])\b', ' '.join([r.get('start') or '', r.get('end') or '', r.get('date') or '', r.get('as_at') or '']))]
        c['years'].extend(ys)
        y0, y1 = (min(ys), max(ys)) if ys else (None, None)
        if r['fact_type'] == 'office_holding':
            m = re.match(r'^(?:MP|TD|MLA|Member)\s+for\s+(.+)$', (r.get('office') or '').strip(), re.I)
            if m and y0:
                c['seats'].append((m.group(1), y0, y1))
        elif r['fact_type'] == 'election_candidate' and r.get('constituency') and y0:
            c['seats'].append((r['constituency'], y0, y1))
        for seat in seats_in(r.get('value') or ''):
            if y0:
                c['seats'].append((seat, y0 - 40, y1))
    return ctx


def seat_evidence(held, pid, seats):
    for body, y, contest, elected in held.cands.get(pid, []):
        cn = norm_seat(contest)
        for seat, y0, y1 in seats:
            sn = norm_seat(seat)
            if sn and cn and (sn == cn or cn.startswith(sn + ' ') or sn.startswith(cn + ' ')) and y0 - 2 <= y <= y1 + 2:
                return f'{body} {y} {contest}'
    return None


def period_evidence(held, pid, years):
    """A seat won in an elected body within 45 years before the article's latest year for him."""
    if not years:
        return None
    y1 = max(years)
    won = [(b, y, c) for b, y, c, el in held.cands.get(pid, []) if el and b in ELECTED_BODIES and y1 - 45 <= y <= y1]
    return f'won {won[-1][0]} {won[-1][1]} {won[-1][2]}' if won else None


LORDS_WORKS = {'1750-0206.12533.pdf': {'irish-lords-member'}, 'j.1750-0206.2009.00078.x.pdf': {'irish-representative-peer'},
               'j.1750-0206.2009.00098.x.pdf': {'irish-representative-peer'}}


def multi_hint_of(held, hints):
    return len([h for h in hints if held.exists(h)]) > 1


def resolve(held, links, key, rows, ctx, decisions):
    """-> (verdict, person id or None, evidence, candidate ids)."""
    fname, printed = key
    doi = rows[0]['doi_norm']
    if key in decisions:
        d, basis = decisions[key]['decision'], decisions[key]['basis'] or 'owner decision'
        if d.lower() in ('none', 'no', 'not held'):
            return 'owner: not held', None, basis, []
        return ('owner decision', d, basis, [d]) if held.exists(d) else ('owner decision names no held id', None, d, [d])
    c = ctx.get(key, {'seats': [], 'years': []})
    ids = set(held.lookup(printed))
    hints = sorted({h for r in rows for h in (r['hint'] or '').split(';') if h})
    ip = links.get((fold(printed).lower(), fname))
    if ip:
        ids.add(ip)
    for h in hints:
        if held.exists(h):
            ids.add(h)
    ev = {}
    for pid in sorted(ids):
        why = []
        if ip == pid:
            why.append('the Irish Parliament import linked this article\'s mention')
        if held.cites(pid, doi) and any((names_agree(printed, n) and titles_agree(printed, n)) or fold(printed).lower() == fold(n).lower() for n in held.names[pid]):
            why.append('registered person who cites this article under this name')
        s = seat_evidence(held, pid, c['seats'])
        if s and any(names_agree(printed, n) for n in held.names[pid]):
            why.append('seat the article gives: ' + s)
        if pid in hints and not why:
            p = period_evidence(held, pid, c['years'] or [int(y) for r in rows for y in re.findall(r'\b(1[89]\d\d|20[0-2]\d)\b', r.get('date') or '')])
            if p:
                why.append('yearbook match with a seat in the period: ' + p)
        if why:
            ev[pid] = '; '.join(why)
    # a man the article dates cannot have sat before he was 18 or after he died (father and son of one name)
    born = [int(d[:4]) for r in rows if r['attribute'] == 'born' for d in [date_of(r) or ''] if d]
    died = [int(d[:4]) for r in rows if r['attribute'] == 'died' for d in [date_of(r) or ''] if d]
    if len(ev) > 1 and (born or died):
        alive = {pid: e for pid, e in ev.items()
                 if not any((born and y < born[0] + 18) or (died and y > died[0]) for b, y, c, el in held.cands.get(pid, []) if b in ELECTED_BODIES)}
        if alive and len(alive) < len(ev):
            ev = {pid: e + '; the only namesake whose seats fall in the life the article gives' for pid, e in alive.items()}
    # the Irish Parliament import joined this article's mention to one of them
    if len(ev) > 1 and ip in ev:
        ev = {ip: ev[ip] + '; of the namesakes that fit, the one the Irish Parliament import linked'}
    # a numbered peerage ("Francis Bermingham, 14th Baron Athenry") names one man
    if not ev and re.search(r',\s*\d+(st|nd|rd|th)\s+(baron|viscount|earl|marquess|duke)\b', printed, re.I):
        same = [pid for pid in ids if any(fold(n).lower() == fold(printed).lower() for n in held.names[pid])]
        if len(same) == 1:
            ev = {same[0]: 'the same numbered peerage title and name'}
    # the article lists a body (the Irish House of Lords, the representative peers): the one namesake Civgraph
    # registered as a member of it
    body = LORDS_WORKS.get(fname)
    if not ev and body:
        members = [pid for pid in ids if set(held.noncand.get(pid, {}).get('basis') or []) & body
                   and any(names_agree(printed, n) and titles_agree(printed, n) for n in held.names[pid])]
        if len(members) == 1:
            ev = {members[0]: 'the one namesake registered as a member of the body the article lists (' + ', '.join(sorted(body)) + ')'}
    # a modern article: the one namesake who won a seat in the period
    years = c['years'] or [int(y) for r in rows for y in re.findall(r'\b(1[89]\d\d|20[0-2]\d)\b', r.get('date') or '')]
    if not ev and not multi_hint_of(held, hints) and years and min(years) >= 1900:
        won = {pid: period_evidence(held, pid, years) for pid in ids}
        won = {pid: e for pid, e in won.items() if e}
        if len(won) == 1:
            ev = {pid: 'the one namesake with a seat in the period: ' + e for pid, e in won.items()}
    multi_hint = multi_hint_of(held, hints)
    if len(ev) == 1 and not multi_hint:
        pid = next(iter(ev))
        card = held.card.get(pid, {})
        far = [f"{att} {d} here, {card.get(att)} held" for att in ('born', 'died') for r in rows if r['attribute'] == att
               for d in [date_of(r)] if d and card.get(att) and abs(int(d[:4]) - int(str(card[att])[:4])) > 3]
        if far:
            return 'unclear: the article dates another man of the name', None, f'{pid} {held.name.get(pid)}: ' + '; '.join(far) + ' (' + ev[pid] + ')', sorted(ids)
        return 'clear', pid, ev[pid], sorted(ids)
    if multi_hint and len(ev) <= 1:
        return 'unclear: the yearbook match names several ids', None, ' | '.join(f'{p}: {ev.get(p, "no evidence")}' for p in sorted(ids)), sorted(ids)
    if len(ev) > 1:
        return 'unclear: several held persons fit', None, ' | '.join(f'{p}: {e}' for p, e in sorted(ev.items())), sorted(ids)
    if ids:
        return 'unclear: name only', None, 'namesakes held: ' + ', '.join(f'{p} {held.name.get(p)}' for p in sorted(ids)[:8]), sorted(ids)
    return 'not held', None, 'no person of the name', []


# ---------------------------------------------------------------- dates
def date_of(row):
    """The ISO date a born/died fact states, or None where it is a range, a guess or a circa."""
    v = (row.get('date') or '').strip()
    val = (row.get('value') or '').strip()
    note = (row.get('note') or '') + ' ' + val
    if re.search(r'\b(c\.|circa|about|approx|possibly|probably|perhaps|before|after|or)\b|\?', note, re.I) and not re.match(r'^\d{4}(-\d\d){0,2}$', val):
        return None
    if not re.match(r'^\d{4}(-\d{2}){0,2}$', v):
        return None
    return clean_date(v)


def compare_dates(new, held):
    """'none' (nothing held), 'agrees', 'refines' (consistent, the article more exact) or 'conflicts'."""
    if not held:
        return 'none'
    h = str(held)
    n = new
    k = min(len(h), len(n))
    if h[:k] != n[:k]:
        return 'conflicts'
    return 'refines' if len(n) > len(h) else 'agrees'


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--stage2', required=True)
    ap.add_argument('--stage3', required=True)
    ap.add_argument('--stage4', required=True)
    ap.add_argument('--stage5', help='the stage-5 extraction (12 Dec 2026): its facts are taken at high confidence only')
    ap.add_argument('--catalogue', required=True)
    ap.add_argument('--records', required=True)
    ap.add_argument('--ip-links', required=True)
    ap.add_argument('--decisions')
    ap.add_argument('--report', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()

    cat = Catalogue(a.catalogue)
    all_rows = load_stage(a.stage2, 'stage2') + load_stage(a.stage3, 'stage3') + load_stage(a.stage4, 'stage4')         + (load_stage(a.stage5, 'stage5') if a.stage5 else [])
    for r in all_rows:
        r['doi_norm'] = (cat.meta.get(r['fname'], {}).get('doi') or r.get('doi') or '').lower()
    ctx = mention_context(all_rows)
    held = Held(a.records)
    links = {}
    for r in csv.DictReader(open(a.ip_links, encoding='utf-8-sig')):
        for m in (r.get('mentions') or '').split('|'):
            m = m.strip()
            if m.endswith('.pdf'):
                links[(fold(r['name']).lower(), m)] = r['personId']
    decisions = {}
    if a.decisions and os.path.exists(a.decisions):
        for r in csv.DictReader(open(a.decisions, encoding='utf-8-sig')):
            if (r.get('decision') or '').strip():
                decisions[(r['fname'], r['person'])] = {
                    'decision': r['decision'].strip(), 'basis': (r.get('basis') or '').strip(),
                    'withhold': {x.strip() for x in (r.get('withhold') or '').split(';') if x.strip()}}

    pfs = [r for r in all_rows if r['fact_type'] == 'person_fact' and r['status'] in ('new', 'agrees')]
    groups = collections.defaultdict(list)
    for r in pfs:
        groups[(r['fname'], r['person'])].append(r)

    os.makedirs(a.report, exist_ok=True)
    REPORT_DIR[0] = a.report
    verdicts = {}
    for key, rows in groups.items():
        verdicts[key] = resolve(held, links, key, rows, ctx, decisions)

    print('persons:', dict(collections.Counter(v[0].split(':')[0] for v in verdicts.values())))
    with open(os.path.join(a.report, 'person-matches.csv'), 'w', newline='', encoding='utf-8') as fh:
        w = csv.writer(fh)
        w.writerow(['fname', 'person', 'facts', 'verdict', 'personId', 'heldName', 'evidence', 'candidates'])
        for key, (verdict, pid, ev, cands) in sorted(verdicts.items()):
            w.writerow([key[0], key[1], len(groups[key]), verdict, pid or '', held.name.get(pid, '') if pid else '', ev, ';'.join(cands)])
    # the owner's list: every group not joined, with the namesakes and the evidence, and an empty decision
    with open(os.path.join(a.report, 'unclear-persons.csv'), 'w', newline='', encoding='utf-8') as fh:
        w = csv.writer(fh)
        w.writerow(['fname', 'person', 'citation', 'facts', 'verdict', 'evidence', 'candidates', 'decision'])
        for key, (verdict, pid, ev, cands) in sorted(verdicts.items()):
            if not pid and verdict != 'not held':
                rows = groups[key]
                w.writerow([key[0], key[1], rows[0]['citation'], ' | '.join(f"{r['attribute']}: {r['value'][:80]} ({r['date']}, p. {r['page']})" for r in rows),
                            verdict, ev, ';'.join(cands), ''])

    out = place_facts(groups, verdicts, held, cat, {k: v['withhold'] for k, v in decisions.items() if v['withhold']})
    write_review(a.report, out)
    if a.write:
        write_files(out, cat, set(decisions))
    else:
        print('facts (dry run):', dict(collections.Counter(row['verdict'].split(' (')[0] for row in out['review'])))


# ---------------------------------------------------------------- the facts
CURATED = {
    # fact id -> (kind, value, start, end): the short name of an occupation or office the article states; a
    # date only where the article gives it. Rows not named here are listed, not loaded.
    '07907180108406635#15': ('occupation', 'Presbyterian minister', None, None),
    '27729225#41': ('occupation', 'Lieutenant-colonel', None, None),
    '27729225#42': ('office', 'Alderman of Drogheda', None, None),
    '27729225#68': ('office', 'Alderman of Drogheda', None, None),
    '27729225#100': ('office', 'Recorder of Drogheda', None, None),
    '27729225#101': ('occupation', 'Brigadier-general', None, None),
    '27729280#55': ('office', 'Colonel of the Louth Militia', None, None),
    '27729190#42': ('office', 'Deputy Remembrancer of the Court of Exchequer (Ireland)', '1757', None),
    '27729722#1': ('occupation', 'Barrister', None, None),
    '27729722#38': ('occupation', 'Tenant farmer', None, None),
    'S0021121400018757#35': ('occupation', 'Whiskey merchant and contractor', None, None),
    's0021121400113495#28': ('occupation', 'Barrister (non-practising)', None, None),
    's0021121400027231#265': ('office', 'Catholic Bishop of Clogher', None, None),
    's0021121400019684#3': ('office', 'Justice of the Peace for County Clare', None, None),
    's0021121400024901#5': ('office', 'Lord High Treasurer', '1714-07', None),
}
PEERAGE_RE = re.compile(r'^(?:\d+(?:st|nd|rd|th) Bt; |\d+(?:st|nd|rd|th) baron of [A-Za-z]+; )?cr\. ((?:Baron|Viscount|earl|Earl|Marquess)\b.+)$')


def place_facts(groups, verdicts, held, cat, withhold=None):
    """Each fact -> (verdict, what is written). Returns the review rows and what to write. `withhold`: fact group ->
    the attributes a decision keeps back (a date the owner is to settle), listed and never written."""
    review, dates, others, tenures, honours = [], collections.defaultdict(dict), [], [], []
    for key, rows in sorted(groups.items()):
        verdict, pid, ev, _ = verdicts[key]
        for r in rows:
            base = {'fact': r['fact_id'], 'stage': r['stage'], 'fname': r['fname'], 'person': r['person'], 'attribute': r['attribute'],
                    'value': r['value'], 'date': r['date'], 'page': r['page'], 'confidence': r['confidence'], 'personId': pid or '',
                    'heldName': held.name.get(pid, '') if pid else '', 'match': verdict, 'evidence': ev, 'held': ''}
            if not pid:
                review.append({**base, 'verdict': 'unmatched: ' + verdict})
                continue
            if r['stage'] == 'stage5' and r['confidence'] != 'high':
                # owner's go of 12 Dec 2026: a stage-5 fact below high confidence is listed unless a check settles it
                review.append({**base, 'verdict': f"listed: {r['confidence'] or 'no'} confidence (stage 5)"})
                continue
            att = r['attribute']
            if att in (withhold or {}).get(key, ()):
                review.append({**base, 'verdict': 'listed: withheld by the decision (the owner settles it)'})
                continue
            if att in ('born', 'died'):
                d = date_of(r)
                card = held.card.get(pid, {})
                base['held'] = card.get(att) or ''
                if r['confidence'] == 'low':
                    review.append({**base, 'verdict': 'listed: low confidence'})
                    continue
                if not d:
                    review.append({**base, 'verdict': 'listed: not an exact date (a range, a circa or a guess)'})
                    continue
                y = int(d[:4])
                bad = [f'{b} {cy} {c}' for b, cy, c, el in held.cands.get(pid, []) if b in ELECTED_BODIES and ((att == 'died' and cy > y) or (att == 'born' and cy < y + 18))]
                if bad:
                    review.append({**base, 'verdict': 'listed: a candidacy Civgraph holds falls outside the life the article gives (' + bad[0] + ')'})
                    continue
                how = compare_dates(d, card.get(att))
                if how == 'none':
                    dates[pid].setdefault(att, []).append((d, r, ev))
                    review.append({**base, 'verdict': 'pending'})
                elif how == 'agrees':
                    review.append({**base, 'verdict': 'agrees'})
                elif how == 'refines':
                    review.append({**base, 'verdict': 'listed: more exact than the held date (would change it; needs a second source)'})
                else:
                    review.append({**base, 'verdict': 'listed: conflicts with the held date'})
            elif r['fact_id'] in CURATED:
                kind, value, start, end = CURATED[r['fact_id']]
                others.append((pid, kind, value, start, end, r, ev))
                review.append({**base, 'verdict': f'added: {kind}'})
            elif att == 'office' and (r['value'] or '').startswith('Irish privy councillor (sworn)') and clean_date(r['date']):
                tenures.append((pid, clean_date(r['date']), r, ev))
                review.append({**base, 'verdict': 'pending privy council'})
            elif att == 'office' and PEERAGE_RE.match(r['value'] or '') and re.match(r'^\d{4}$', r['date'] or ''):
                honours.append((pid, PEERAGE_RE.match(r['value']).group(1), r['date'], r, ev))
                review.append({**base, 'verdict': 'pending peerage'})
            else:
                review.append({**base, 'verdict': f'listed: {att} (not an occupation or office name the files hold, or held already)'})
    return {'review': review, 'dates': dates, 'others': others, 'tenures': tenures, 'honours': honours}


def write_review(folder, out):
    with open(os.path.join(folder, 'person-facts-review.csv'), 'w', newline='', encoding='utf-8') as fh:
        cols = ['fact', 'stage', 'fname', 'person', 'attribute', 'value', 'date', 'page', 'confidence', 'personId', 'heldName', 'held', 'verdict', 'match', 'evidence']
        w = csv.DictWriter(fh, fieldnames=cols, extrasaction='ignore')
        w.writeheader()
        for row in out['review']:
            w.writerow(row)


def citation_source(w, page, fact):
    src = {'title': journal_title(w), 'year': w['year']}
    if w['author']:
        src['author'] = w['author']
    if page:
        src['page'] = page
    src['doi'] = w['doi']
    src['fact'] = fact
    return src


def academic(w, page, fact):
    title = (f"{w['author']}, " if w['author'] else '') + f"{journal_title(w)} ({w['year']})" + (f", pp. {w['pages']}" if w['pages'] and '-' in w['pages'] else '')
    c = {'kind': 'academic', 'title': title}
    if page:
        c['page'] = page
    c['url'] = 'https://doi.org/' + w['doi']
    c['fact'] = fact
    return c


def write_files(out, cat, decided=frozenset()):
    review = {row['fact']: row for row in out['review']}
    # ---- reference dates: one work per person (the file's shape); the work giving most of his dates
    ref = json.load(open(DATES_FILE, encoding='utf-8'))
    ref['people'] = {pid: e for pid, e in ref['people'].items() if not str(e.get('source', '')).startswith(SOURCE_PREFIX)}
    ref['sources'] = {k: v for k, v in ref['sources'].items() if not k.startswith(SOURCE_PREFIX)}
    for pid, fields in sorted(out['dates'].items(), key=lambda kv: int(kv[0])):
        if pid in ref['people']:
            for att, lst in fields.items():
                for d, r, ev in lst:
                    review[r['fact_id']]['verdict'] = 'listed: the person\'s dates already cite another reference work (one work per person)'
            continue
        works = collections.Counter(r['doi_norm'] for lst in fields.values() for d, r, ev in lst)
        doi = works.most_common(1)[0][0]
        # a decided group (data/facts/journal-person-decisions.csv) never overturns a date an article joined without
        # a decision gives: where the two articles differ, that article's work is cited and the other is listed
        clash = [att for att, lst in fields.items() if len({d for d, r, ev in lst}) > 1]
        firm = collections.Counter(r['doi_norm'] for lst in fields.values() for d, r, ev in lst if (r['fname'], r['person']) not in decided)
        if clash and firm:
            doi = firm.most_common(1)[0][0]
            for att in list(fields):
                kept = [x for x in fields[att] if x[1]['doi_norm'] == doi]
                for d, r, ev in fields[att]:
                    if r['doi_norm'] != doi:
                        review[r['fact_id']]['verdict'] = ('listed: conflicts with the date another article gives (cited; a decision does not overturn it)'
                                                           if att in clash else "listed: another article's dates are cited for this person (one work per person)")
                fields[att] = kept
        entry, facts, pages = {}, [], {}
        for att in ('born', 'died'):
            lst = fields.get(att) or []
            vals = {d for d, r, ev in lst}
            if len(vals) > 1:
                for d, r, ev in lst:
                    review[r['fact_id']]['verdict'] = 'listed: the articles give different dates'
                continue
            for d, r, ev in lst:
                if r['doi_norm'] != doi:
                    review[r['fact_id']]['verdict'] = 'agrees with the other article, not cited (one work per person)'
                    continue
                if att not in entry:
                    entry[att] = d
                    pages[att] = clean_page(r['page']) or r['page']
                    entry_ev = ev
                    review[r['fact_id']]['verdict'] = f'added: {att}'
                else:
                    review[r['fact_id']]['verdict'] = 'agrees (the same article again)'
                facts.append(r['fact_id'])
        if not entry:
            continue
        fname = next(r['fname'] for lst in fields.values() for d, r, ev in lst if r['doi_norm'] == doi)
        w = cat.work(fname, doi)
        key = SOURCE_PREFIX + doi
        ref['sources'][key] = {k: v for k, v in {'title': (w['author'] + ', ' if w['author'] else '') + journal_title(w), 'year': w['year'], 'doi': doi}.items() if v}
        printed = next(r['person'] for lst in fields.values() for d, r, ev in lst if r['doi_norm'] == doi)
        e = {'source': key, 'entry': printed}
        e.update({att: entry[att] for att in ('born', 'died') if att in entry})
        e['page'] = pages.get('born') or pages.get('died')
        if len(set(pages.values())) > 1:
            e['pages'] = pages
        e['matchedBy'] = entry_ev
        e['facts'] = facts
        ref['people'][pid] = e
    ref['people'] = dict(sorted(ref['people'].items(), key=lambda kv: int(kv[0])))
    dump(DATES_FILE, ref)

    # ---- occupations and offices
    mine = {o[5]['fact_id'] for o in out['others']}
    for path, kind in ((OCC_FILE, 'occupation'), (OFF_FILE, 'office')):
        doc = json.load(open(path, encoding='utf-8'))
        people = {pid: [x for x in rows if (x.get('source') or {}).get('fact') not in mine] for pid, rows in doc['people'].items()}
        for pid, k, value, start, end, r, ev in out['others']:
            if k != kind:
                continue
            row = {'value': value}
            if start:
                row['start'] = start
            if end:
                row['end'] = end
            row['source'] = citation_source(cat.work(r['fname'], r['doi_norm']), clean_page(r['page']) or r['page'], r['fact_id'])
            people.setdefault(pid, []).append(row)
        doc['people'] = dict(sorted(((k, v) for k, v in people.items() if v), key=lambda kv: int(kv[0])))
        dump(path, doc)

    # ---- the Privy Council of Ireland (office irish-privy-counsellor) and peerages
    held_pc = collections.defaultdict(list)
    for f in sorted(os.listdir(TENURES_DIR)):
        if f.endswith('.json') and f != TENURES_OUT:
            for t in json.load(open(os.path.join(TENURES_DIR, f), encoding='utf-8'))['tenures']:
                if t['officeId'] == 'irish-privy-counsellor':
                    held_pc[t['personId']].append(t['id'])
    tenures = []
    for pid, d, r, ev in out['tenures']:
        if held_pc.get(pid):
            review[r['fact_id']]['verdict'] = 'held: a Privy Council tenure already (' + held_pc[pid][0] + ')'
            continue
        tenures.append({'id': f'irish-privy-counsellor:{pid}:{d}', 'personId': pid, 'officeId': 'irish-privy-counsellor',
                        'start': d, 'startPrecision': precision_of(d), 'end': None, 'endPrecision': None,
                        'began': 'appointed', 'ended': None, 'matchedBy': ev,
                        'citations': [academic(cat.work(r['fname'], r['doi_norm']), clean_page(r['page']), r['fact_id'])]})
        review[r['fact_id']]['verdict'] = 'added: Privy Council of Ireland (sworn)'
    dump(os.path.join(TENURES_DIR, TENURES_OUT), {
        'schemaVersion': 1,
        'description': 'Members of the Privy Council of Ireland, each from the day a journal article gives for his swearing in (the Chief Secretaries, Hughes, Irish Historical Studies 8, 1952), where Civgraph held no tenure of the office for him. The end is not given. Facts only, cited to the article and page. Written by scripts/ingest/facts/import_journal_person_facts.py. Schema: data/schemas/tenures.schema.json.',
        'tenures': sorted(tenures, key=lambda t: (t['start'], t['id']))})
    # peerages go to the reference offices, not honours.json, whose every entry cites Elliott & Flackes
    # and a second source; an earlier run's journal peerages are taken out of honours.json
    hon = json.load(open(HONOURS_FILE, encoding='utf-8'))
    mine = {h[3]['fact_id'] for h in out['honours']}
    kept = [h for h in hon['honours'] if not any(c.get('fact') in mine for c in h.get('citations') or [])]
    if len(kept) != len(hon['honours']):
        hon['honours'] = kept
        dump(HONOURS_FILE, hon)
    have = {h['id'] for h in kept}
    doc = json.load(open(OFF_FILE, encoding='utf-8'))
    people = {pid: [x for x in rows if (x.get('source') or {}).get('fact') not in mine] for pid, rows in doc['people'].items()}
    for pid, title, y, r, ev in out['honours']:
        if f'{pid}:peerage:{y}' in have:
            review[r['fact_id']]['verdict'] = 'held: a peerage of that year already'
            continue
        have.add(f'{pid}:peerage:{y}')
        people.setdefault(pid, []).append({'value': f'Created {title[0].upper() + title[1:]} (peerage of Ireland)', 'start': y,
                                           'source': citation_source(cat.work(r['fname'], r['doi_norm']), clean_page(r['page']) or r['page'], r['fact_id'])})
        review[r['fact_id']]['verdict'] = 'added: peerage'
    doc['people'] = dict(sorted(((k, v) for k, v in people.items() if v), key=lambda kv: int(kv[0])))
    dump(OFF_FILE, doc)
    for row in out['review']:
        if row['verdict'].startswith('pending'):
            row['verdict'] = 'listed: not placed'
    write_review(REPORT_DIR[0], out)
    print('facts:', dict(collections.Counter(row['verdict'].split(' (')[0] for row in out['review'])))


def precision_of(d):
    return {4: 'year', 7: 'month', 10: 'day'}[len(d)]


def dump(path, doc):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


if __name__ == '__main__':
    main()
