"""Match the Irish Election Literature post index to Civgraph's elections, contests and candidacies.

Reads the harvest (harvest.mjs: post titles, dates, links and taxonomy names; never post text or
images) and the records build (read only, through packages/storage's adapter), and writes:
  <out>/mapping.csv    one row per post and candidacy (or per post, for a contest- or election-level
                       match) with its confidence and the reason
  <out>/unmatched.csv  every post not matched, with the reason
  --write FILE         the high and medium matches as data/elections/election-literature.json

A post's election comes from the type and year its title names (else its tags); its contest from a
contest name in the title (or a tag that is exactly one); its candidates from the candidacy names of
that contest in the title. high: type, year, contest and candidates from the title; medium: one of
them from the tags, or a form of a name (initial, a known short form, a doubled letter); low: the
rest (kept out of the file, listed for review).

    python -I scripts/ingest/irish-election-literature/match.py --db <records sqlite> --harvest DIR --out DIR [--write FILE]
"""
import argparse
import csv
import html
import json
import re
import sys
import unicodedata
from collections import Counter, OrderedDict, defaultdict
from pathlib import Path

_STORAGE = __import__('runpy').run_path(str(Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))
open_sqlite_handle = _STORAGE['open_sqlite_handle']

ap = argparse.ArgumentParser()
ap.add_argument('--db', required=True, help='the records build (read only)')
ap.add_argument('--harvest', required=True, help='the folder harvest.mjs wrote')
ap.add_argument('--out', required=True, help='folder for mapping.csv and unmatched.csv')
ap.add_argument('--write', help='write the high and medium matches to this file (data/elections/election-literature.json)')
ap.add_argument('--research', help='posts re-checked by hand (data/elections/election-literature-research.csv)')
ap.add_argument('--harvested', default=None, help='the harvest date recorded in the file (default: the newest post date)')
ARGS = ap.parse_args()
Path(ARGS.out).mkdir(parents=True, exist_ok=True)
PREFIX = 'data/elections-source/data/elections/'


def load_records(file):
    db = open_sqlite_handle(file, read_only=True)
    q = lambda sql: db.execute(sql).fetchall()
    snap = {
        'elections': [dict(zip(['key', 'body', 'date', 'year', 'kind', 'contest_type', 'title'], r))
                      for r in q('SELECT key, body, date, year, kind, contest_type, display_title FROM r_elections')],
        'contests': [dict(zip(['key', 'seq', 'name', 'slug', 'file'], r)) for r in q('SELECT election_key, seq, name, slug, source_file FROM contests')],
        'candidacies': [dict(zip(['key', 'seq', 'name', 'printed', 'personId', 'party', 'elected'], r))
                        for r in q('SELECT election_key, contest_seq, name, name_as_printed, person_id, party_label, elected FROM candidacies')],
    }
    db.close()
    return snap


def fold(s):
    s = unicodedata.normalize('NFKD', html.unescape(s or '').replace('\xa0', ' '))
    s = ''.join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = re.sub(r"[‘’‛'`´]", '', s)
    return s

PREFIXES = {'o', 'mc', 'mac', 'ni', 'nic', 'ui', 'ua', 'de', 'di', 'le', 'van', 'von', 'fitz'}

def tokens(s):
    toks = re.findall(r'[a-z0-9]+', fold(s).replace('-', ' ').replace('/', ' '))
    out = []
    i = 0
    while i < len(toks):
        t = toks[i]
        if t in PREFIXES and i + 1 < len(toks) and toks[i + 1].isalpha() and len(toks[i + 1]) > 2:
            out.append(t + toks[i + 1]); i += 2; continue
        out.append(t); i += 1
    return out

def seq_in(needle, hay):
    n = len(needle)
    if not n: return False
    return any(hay[i:i + n] == needle for i in range(len(hay) - n + 1))

def loose_in(first, last, hay, window=3):
    for i, t in enumerate(hay):
        if t == first:
            if last in hay[i + 1:i + 1 + window]: return True
    return False

snap = load_records(ARGS.db)
elections = {e['key']: e for e in snap['elections']}
contests = defaultdict(list)
for c in snap['contests']: contests[c['key']].append(c)
cands = defaultdict(list)
for c in snap['candidacies']: cands[(c['key'], c['seq'])].append(c)

def family(e):
    k = e['key']; fam = k.split('__')[0]; kind = e['kind']
    if fam == 'dail-eireann': return 'dail-' + ('by' if kind == 'by-election' else 'ge')
    if fam == 'ireland-local': return 'local-roi'
    if fam.startswith('local-government-'): return 'local-ni'
    if fam in ('ireland-european',): return 'euro-roi'
    if fam == 'european-parliament': return 'euro-ni'
    if fam == 'seanad-eireann': return 'seanad'
    if fam == 'ireland-president': return 'president'
    if fam in ('northern-ireland-assembly', 'northern-ireland-forum-for-political-dialogue', 'northern-ireland-constitutional-convention'): return 'assembly'
    if fam == 'house-of-commons-of-the-united-kingdom': return 'westminster-' + ('by' if kind == 'by-election' else 'ge')
    if fam == 'parliament-of-northern-ireland': return 'stormont-' + ('by' if kind == 'by-election' else 'ge')
    if 'referendum' in fam: return 'referendum'
    if any(x in fam for x in ('council', 'commissioners')): return 'local-ni-old'
    return 'other'

by_year = defaultdict(list)
for e in snap['elections']:
    if e['year']: by_year[int(e['year'])].append(e)

TYPE_FAMILIES = {
    'ge': {'dail-ge', 'westminster-ge', 'stormont-ge'},
    'le': {'local-roi', 'local-ni', 'local-ni-old'},
    'by': {'dail-by', 'westminster-by', 'stormont-by', 'seanad', 'local-ni'},
    'euro': {'euro-roi', 'euro-ni'},
    'seanad': {'seanad'},
    'president': {'president'},
    'assembly': {'assembly'},
    'westminster': {'westminster-ge', 'westminster-by'},
    'stormont': {'stormont-ge', 'stormont-by'},
    'referendum': {'referendum'},
}

TYPE_PATTERNS = [
    ('by', r'by[\s-]*elections?|bye[\s-]*elections?|by[\s-]*poll'),
    ('referendum', r'referend|plebiscite'),
    ('president', r'presiden'),
    ('seanad', r'seanad|\bnui\b|trinity|university panel|senate election'),
    ('euro', r'europ[a-z]* (parliament )?elections?|euro[\s-]*elections?|\beuros?\b(?! ?\d)|\bep\d\d|\bmep\b|european parliament'),
    ('assembly', r'assembly|\bforum\b|convention'),
    ('westminster', r'westminster|uk general|british general|house of commons'),
    ('stormont', r'stormont|northern ireland parliament|parliament of northern ireland'),
    ('le', r'local (government )?elections?|council elections?|\ble\s?\d\d|\ble\b|corporation election|county council|city council|urban district|\bucd?c\b'),
    ('ge', r'general elections?|\bge\s?\d\d|\bge\b|dail election'),
]
MONTHS = {m: i for i, m in enumerate(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], 1)}

def signals(text):
    """(types, years, months) named in a piece of text."""
    t = fold(text)
    types = [name for name, pat in TYPE_PATTERNS if re.search(pat, t)]
    years = set(int(y) for y in re.findall(r'(?<!\d)(1[89]\d\d|20[0-3]\d)(?!\d)', t))
    for m in re.finditer(r'#?(ge|le|ep|ae|euro|by|eu)\s?(\d\d)(\d\d)?\b', t):
        yy = int(m.group(2)); years.add(2000 + yy if yy < 40 else 1900 + yy)
        types.append({'ge': 'ge', 'le': 'le', 'ep': 'euro', 'eu': 'euro', 'euro': 'euro', 'ae': 'assembly', 'by': 'by'}[m.group(1)])
    months = set(MONTHS[m[:3]] for m in re.findall(r'\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|sept|oct|nov|dec)\.? (?:1[89]|20)\d\d\b', t))
    return list(dict.fromkeys(types)), years, months

GENERIC = {'north', 'south', 'east', 'west', 'central', 'city', 'county', 'mid', 'the', 'and', 'of', 'ireland', 'dublin', 'cork', 'area', 'no', 'ward', 'rural', 'urban', 'town', 'borough', 'lower', 'upper', 'inner', 'outer'}
CONTEST_ALIASES = {
    'national university of ireland': ['nui', 'national university'],
    'university of dublin': ['trinity', 'tcd', 'dublin university', 'trinity college'],
    'laoighis offaly': ['laois offaly', 'leix offaly'],
    'ireland': [],
}

def contest_keys(name):
    base = re.sub(r'\s*\(.*?\)', '', name or '')
    base = base.split(' - ')[0] if ' - ' in base else base
    forms = [tokens(name), tokens(base)]
    for alias in CONTEST_ALIASES.get(' '.join(tokens(base)), []): forms.append(tokens(alias))
    out = []
    for f in forms:
        if not f or f in out: continue
        if len(f) == 1 and f[0] in GENERIC: continue
        if all(x in ('area', 'no', 'ward') or x.isdigit() for x in f): continue
        out.append(f)
    return out

NICK = {}
for group in ['michael mick mike mickey micheal', 'oliver ollie', 'james jim jimmy seamus', 'patrick pat paddy padraig', 'thomas tom tommy', 'joseph joe',
              'daniel dan danny', 'william bill billy willie liam', 'robert bob bobby rob', 'gerard ger gerry', 'anthony tony', 'edward ned ted eddie eamon eamonn',
              'catherine kate cathy', 'elizabeth liz', 'margaret maggie peggy', 'richard dick', 'francis frank', 'christopher chris christy', 'kenneth ken',
              'nicholas nick', 'laurence larry', 'andrew andy', 'alexander alex', 'david dave', 'stephen steve', 'matthew matt', 'samuel sam', 'timothy tim',
              'philip phil', 'raymond ray', 'ronald ron', 'john sean jack johnny', 'denis dinny', 'peter pete', 'jeremiah jerry', 'cornelius con', 'bernard bernie',
              'patricia trish', 'deborah debbie', 'susan sue', 'jennifer jenny', 'josephine josie', 'teresa theresa', 'brendan bren', 'kevin kev']:
    ws = group.split()
    for w in ws: NICK.setdefault(w, set()).update(ws)

def dedouble(t): return re.sub(r'(.)\1+', r'\1', t)

def name_match(c, toks):
    nt = tokens(c['name'])
    if len(nt) < 2: return None
    if seq_in(nt, toks): return 'full name'
    if seq_in([nt[0], nt[-1]], toks): return 'first and last name'
    if loose_in(nt[0], nt[-1], toks): return 'first and last name, apart'
    pr = tokens(c.get('printed') or '')
    if len(pr) >= 2 and pr != nt and seq_in(pr, toks): return 'name as printed'
    return None

def fuzzy_match(c, toks):
    """Within a contest the title names: the surname (letters undoubled) after a first name that is the same, a known form of it, or its initial."""
    nt = tokens(c['name'])
    if len(nt) < 2: return None
    last, first = dedouble(nt[-1]), nt[0]
    if len(last) < 3: return None
    for i, t in enumerate(toks):
        if dedouble(t) == last and i > 0:
            for j in range(max(0, i - 3), i):
                f = toks[j]
                if f == first or f in NICK.get(first, ()) or first in NICK.get(f, ()): return 'surname and a form of the first name'
                if len(f) == 1 and f == first[0]: return 'surname and initial'
    return None

REF_WORDS = {
    'divorce': ['dissolution-of-marriage', 'regulation-of-divorce'], 'abortion': ['right-to-life', 'protection-of-human-life', 'termination-of-pregnancy'],
    '8th': ['right-to-life', 'termination-of-pregnancy'], 'eighth': ['right-to-life', 'termination-of-pregnancy'], 'repeal': ['termination-of-pregnancy'],
    'pro life': ['right-to-life', 'protection-of-human-life', 'termination-of-pregnancy'], 'lisbon': ['lisbon'], 'nice': ['nice'], 'fiscal': ['fiscal-treaty'],
    'stability': ['fiscal-treaty'], 'seanad': ['abolition-of-the-seanad'], 'marriage': ['equal-marriage'], 'children': ['children'], 'citizenship': ['citizenship'],
    'maastricht': ['european-union'], 'single european': ['single-european-act'], 'amsterdam': ['amsterdam'], 'good friday': ['northern-ireland', 'belfast-agreement'],
    'family': ['the-family'], 'care': ['care'], 'blasphemy': ['blasphemy'], 'judges': ['judges'], 'inquiries': ['inquiries'], 'court of appeal': ['court-of-appeal'],
    'bail': ['bail'], 'cabinet': ['cabinet'], 'mayor': ['mayor'], 'pr ': ['voting-system'], 'proportional': ['voting-system'], 'voting system': ['voting-system'],
    'eec': ['european-communities', 'eec'], 'common market': ['european-communities'], 'death penalty': ['death-penalty'], 'criminal court': ['criminal-court'],
    'border poll': ['border-poll'], 'alternative vote': ['alternative-vote'], 'brexit': ['eu-membership'],
}

def match_referendum(title, tagtext, years):
    t = fold(title + ' ' + tagtext)
    pool = [e for y in years for e in by_year.get(y, []) if family(e) == 'referendum']
    if not pool:
        return None
    hits = [e for e in pool if any(any(slug in e['key'] for slug in slugs) for w, slugs in REF_WORDS.items() if w in t)]
    if len(hits) == 1: return hits[0], 'referendum named by subject and year'
    if len(pool) == 1: return pool[0], 'the only referendum of the year'
    dates = {e['date'] for e in (hits or pool)}
    return None if len(dates) != 1 else (None, 'several referendums that day: ' + ', '.join(e['key'] for e in (hits or pool)))

def best_in_election(e, toks, tagtoks_list):
    """Score every contest of an election: (cand matches, contest-name match)."""
    results = []
    for k in contests[e['key']]:
        cm = []
        for c in cands[(e['key'], k['seq'])]:
            how = name_match(c, toks)
            if how: cm.append((c, how))
        name_how = None
        for f in contest_keys(k['name']):
            if seq_in(f, toks): name_how = 'title'; break
        if not name_how:
            for tt in tagtoks_list:
                if any(seq_in(f, tt) and len(f) == len(tt) for f in contest_keys(k['name'])): name_how = 'tag'; break
        if name_how and not cm:
            for c in cands[(e['key'], k['seq'])]:
                how = fuzzy_match(c, toks)
                if how: cm.append((c, how))
        if cm or name_how: results.append((k, cm, name_how))
    return results

ORG = {'fianna', 'fine', 'labour', 'sinn', 'party', 'green', 'greens', 'workers', 'socialist', 'progressive', 'democrats', 'democratic', 'people', 'the', 'irish',
       'independent', 'independents', 'social', 'alliance', 'aontu', 'campaign', 'committee', 'association', 'league', 'union', 'movement', 'clann', 'cumann', 'ogra',
       'young', 'national', 'communist', 'christian', 'renua', 'solidarity', 'sdlp', 'dup', 'uup', 'ulster', 'unionist', 'left', 'right', 'friends', 'group'}

def names_person(title):
    for m in re.finditer(r"\b(?:from|for|by)\s+((?:[A-ZÀ-Þ][\w'’À-ſ]+\s?){2,4})", html.unescape(title)):
        words = [w.lower() for w in m.group(1).split()]
        if not any(fold(w) in ORG for w in words): return True
    return False

def kind_of(title):
    t = fold(title)
    for k, pat in [('manifesto', r'manifesto'), ('canvass card', r'canvass card|canvas card'), ('poster', r'poster'), ('newsletter', r'newsletter'),
                   ('letter', r'\bletter\b'), ('brochure', r'brochure|booklet'), ('postcard', r'postcard'), ('flyer', r'flyer'), ('leaflet', r'leaflet'),
                   ('broadcast', r'broadcast'), ('advertisement', r'\bad\b|advert'), ('podcast', r'podcast')]:
        if re.search(pat, t): return k
    return ''

posts = json.load(open(f'{ARGS.harvest}/posts.json', encoding='utf-8'))
C = {c['id']: html.unescape(c['name']) for c in json.load(open(f'{ARGS.harvest}/categories.json', encoding='utf-8'))}
T = {t['id']: html.unescape(t['name']) for t in json.load(open(f'{ARGS.harvest}/tags.json', encoding='utf-8'))}

rows, unmatched = [], []
for p in sorted(posts, key=lambda p: p['id']):
    title = html.unescape(p['title']['rendered']).replace('\xa0', ' ').strip()
    tagnames = [T.get(i, '') for i in p['tags']] + [C.get(i, '') for i in p['categories']]
    tagtext = ' ; '.join(tagnames)
    toks = tokens(title)
    tagtoks_list = [tokens(x) for x in tagnames if x]
    base = {'post_id': p['id'], 'post_date': p['date'][:10], 'url': p['link'], 'title': title, 'kind': kind_of(title)}
    if base['kind'] == 'podcast':
        unmatched.append({**base, 'reason': 'podcast, not election literature'}); continue
    types, years, months = signals(title)
    title_types = bool(types)
    where = 'title'
    if not years:
        t2, y2, m2 = signals(tagtext)
        types = types or t2; years = y2; months = months or m2; where = 'tags'
    elif not types:
        for tg in tagnames:
            t2, y2, _ = signals(tg)
            if t2 and (not y2 or y2 <= years): types = list(dict.fromkeys(types + t2))
    if not years:
        if re.search(r'referend', fold(title + ' ' + tagtext)):
            pool = [e for e in snap['elections'] if family(e) == 'referendum']
            tt = fold(title + ' ' + tagtext)
            hits = [e for e in pool if any(any(slug in e['key'] for slug in slugs) for w, slugs in REF_WORDS.items() if w in tt)]
            if len(hits) == 1:
                e = hits[0]
                ft = fold(title)
                in_title = any(w in ft for w, slugs in REF_WORDS.items() if any(slug in e['key'] for slug in slugs)) and not re.search(r'border poll', ft) and 'eu-membership' not in e['key']  # Brexit leaflets mostly postdate the 2016 vote
                sure = in_title and bool(re.search(r'referend|treaty', ft + ' ' + fold(tagtext)))
                rows.append({**base, 'level': 'election', 'election_key': e['key'], 'contest_seq': '', 'contest': '', 'contest_file': '', 'person_id': '', 'candidate': '',
                             'confidence': 'medium' if sure else 'low',
                             'reason': 'referendum named by subject only (no year)' + ('; the subject is in the title and names one referendum' if sure else '')})
                continue
        unmatched.append({**base, 'reason': 'no year in the title or tags'}); continue
    if len(years) > 3:
        unmatched.append({**base, 'reason': f'several years named: {sorted(years)}'}); continue
    if 'referendum' in types:
        r = match_referendum(title, tagtext, years)
        if r and r[0]:
            e, why = r
            rows.append({**base, 'level': 'election', 'election_key': e['key'], 'contest_seq': '', 'contest': '', 'contest_file': '', 'person_id': '', 'candidate': '',
                         'confidence': 'medium' if where == 'title' else 'low', 'reason': f'{why} ({where})'})
        else:
            unmatched.append({**base, 'reason': (r[1] if r else 'referendum not held in Civgraph for ' + ','.join(map(str, sorted(years))))})
        continue
    fams = set().union(*(TYPE_FAMILIES[t] for t in types)) if types else None
    pool = [e for y in years for e in by_year.get(y, []) if family(e) not in ('referendum', 'other') and (fams is None or family(e) in fams)]
    if months:
        mpool = [e for e in pool if (e['date'] or '')[5:7].isdigit() and int(e['date'][5:7]) in months]
        if mpool: pool = mpool
    if not pool:
        unmatched.append({**base, 'reason': f'no Civgraph election of type {"/".join(types) or "any"} in {",".join(map(str, sorted(years)))}'}); continue
    scored = []
    for e in pool:
        for k, cm, name_how in best_in_election(e, toks, tagtoks_list):
            score = 10 * len(cm) + (15 if name_how == 'title' else 3 if name_how == 'tag' else 0)
            scored.append((score, e, k, cm, name_how))
    if not scored:
        # election known, contest not: a national item (manifesto) when a single election fits
        gen = [e for e in pool if e['kind'] != 'by-election' and family(e) in ('dail-ge', 'local-roi', 'euro-roi', 'president', 'seanad', 'assembly', 'westminster-ge', 'local-ni', 'stormont-ge', 'euro-ni')]
        if types and where == 'title' and title_types and len({e['key'] for e in gen}) == 1 and len(types) == 1:
            e = gen[0]
            if family(e) == 'president':
                k = contests[e['key']][0]
                rows.append({**base, 'level': 'contest', 'election_key': e['key'], 'contest_seq': k['seq'], 'contest': k['name'], 'contest_file': k['file'], 'person_id': '', 'candidate': '',
                             'confidence': 'medium', 'reason': f'presidential election by year ({where}); no candidate named matched'})
            else:
                rows.append({**base, 'level': 'election', 'election_key': e['key'], 'contest_seq': '', 'contest': '', 'contest_file': '', 'person_id': '', 'candidate': '',
                             'confidence': 'medium' if where == 'title' else 'low', 'reason': f'election by type and year ({where}); no contest named'})
        else:
            unmatched.append({**base, 'reason': f'election(s) {", ".join(e["key"] for e in pool[:4])}{"..." if len(pool) > 4 else ""}: no contest or candidate matched'})
        continue
    scored.sort(key=lambda x: -x[0])
    top = scored[0][0]
    best = [s for s in scored if s[0] == top]
    # one contest per (election, contest) key
    uniq = {(s[1]['key'], s[2]['seq']): s for s in best}
    if len(uniq) > 1:
        # several contests tie: a joint leaflet names candidates of one contest only; ties are ambiguous
        unmatched.append({**base, 'reason': 'ambiguous: ' + '; '.join(f"{s[1]['key']} {s[2]['name']}" for s in list(uniq.values())[:4])}); continue
    score, e, k, cm, name_how = best[0]
    explicit = title_types and where == 'title'
    typed = bool(types)
    full = bool(cm) and all(h == 'full name' for _, h in cm)
    if cm and explicit and (name_how == 'title' or full): conf = 'high'
    elif cm and typed and (name_how or full): conf = 'medium'
    elif cm and name_how and full: conf = 'medium'
    elif cm: conf = 'low'
    elif name_how == 'title' and explicit and not names_person(title): conf = 'medium'
    else: conf = 'low'
    why_parts = [f'year from {where}, ' + ('type from title' if title_types else 'type from tags' if types else 'no type named')]
    if name_how: why_parts.append(f'contest name in {name_how}')
    if cm:
        for c, how in cm:
            rows.append({**base, 'level': 'candidate', 'election_key': e['key'], 'contest_seq': k['seq'], 'contest': k['name'], 'contest_file': k['file'], 'person_id': c['personId'] or '',
                         'candidate': c['name'], 'confidence': conf, 'reason': '; '.join(why_parts + [f'candidate {how}'])})
    else:
        rows.append({**base, 'level': 'contest', 'election_key': e['key'], 'contest_seq': k['seq'], 'contest': k['name'], 'contest_file': k['file'], 'person_id': '', 'candidate': '',
                     'confidence': conf, 'reason': '; '.join(why_parts + ['no candidate matched'])})

def apply_research(file):
    """Posts re-checked by hand (title, tags, date and Civgraph's candidate lists): each row an election, a
    contest (by name) and its candidates (Civgraph names, '; '-separated); the post's automatic result is replaced."""
    global rows, unmatched
    by_post = defaultdict(list)
    for r in csv.DictReader(open(file, encoding='utf-8')): by_post[int(r['post_id'])].append(r)
    post_of = {p['id']: p for p in posts}
    problems, added = [], []
    for pid, decisions in by_post.items():
        p = post_of.get(pid)
        if not p: problems.append(f'post {pid}: not in the harvest'); continue
        title = html.unescape(p['title']['rendered']).replace('\xa0', ' ').strip()
        base = {'post_id': pid, 'post_date': p['date'][:10], 'url': p['link'], 'title': title, 'kind': kind_of(title)}
        for d in decisions:
            k = next((c for c in contests[d['election_key']] if c['name'] == d['contest']), None)
            if not k: problems.append(f"post {pid}: no contest {d['contest']} in {d['election_key']}"); continue
            names = [n.strip() for n in d['candidates'].split(';') if n.strip()]
            pool = cands[(d['election_key'], k['seq'])]
            found = [next((c for c in pool if fold(c['name']) == fold(n)), None) for n in names]
            for n, c in zip(names, found):
                if not c: problems.append(f"post {pid}: no candidate {n} in {d['election_key']} {d['contest']}")
            for c in [c for c in found if c] or [None]:
                added.append({**base, 'level': 'candidate' if c else 'contest', 'election_key': d['election_key'], 'contest_seq': k['seq'], 'contest': k['name'],
                              'contest_file': k['file'], 'person_id': (c or {}).get('personId') or '', 'candidate': c['name'] if c else '',
                              'confidence': 'researched', 'reason': 'researched: ' + d['reason']})
    if problems:
        sys.exit('research decisions do not fit the records:\n  ' + '\n  '.join(problems))
    done = set(by_post)
    rows = [r for r in rows if r['post_id'] not in done] + added
    unmatched = [u for u in unmatched if u['post_id'] not in done]


if ARGS.research:
    apply_research(ARGS.research)
rows.sort(key=lambda r: (r['post_id'], r['election_key'], str(r['contest_seq']), r['candidate']))

FIELDS = ['post_id', 'post_date', 'url', 'title', 'kind', 'level', 'election_key', 'contest_seq', 'contest', 'contest_file', 'person_id', 'candidate', 'confidence', 'reason']
with open(f'{ARGS.out}/mapping.csv', 'w', newline='', encoding='utf-8') as f:
    w = csv.DictWriter(f, FIELDS); w.writeheader(); w.writerows(rows)
with open(f'{ARGS.out}/unmatched.csv', 'w', newline='', encoding='utf-8') as f:
    w = csv.DictWriter(f, ['post_id', 'post_date', 'url', 'title', 'kind', 'reason']); w.writeheader()
    w.writerows({k: u[k] for k in ['post_id', 'post_date', 'url', 'title', 'kind', 'reason']} for u in unmatched)

matched_posts = {r['post_id'] for r in rows}
print('posts', len(posts), 'matched', len(matched_posts), 'unmatched', len(unmatched))
print('rows by level/confidence', Counter((r['level'], r['confidence']) for r in rows))
print('posts by best level', Counter(min((r['level'] for r in rows if r['post_id'] == pid), key=['candidate', 'contest', 'election'].index) for pid in matched_posts))
print('unmatched reasons', Counter(re.sub(r'[:(].*', '', u['reason']).strip() for u in unmatched).most_common(12))


def write_file(doc, file):
    """One item a line, so a change to one link is a one-line diff."""
    head = {k: v for k, v in doc.items() if k != 'items'}
    text = json.dumps(head, ensure_ascii=False, indent=1)[:-2] + ',\n "items": [\n'
    text += ',\n'.join('  ' + json.dumps(i, ensure_ascii=False) for i in doc['items']) + '\n ]\n}\n'
    with open(file, 'w', encoding='utf-8', newline='\n') as f: f.write(text)


if ARGS.write:
    rows = [{k: str(v) for k, v in r.items()} for r in rows if r['confidence'] in ('high', 'medium', 'researched')]
    items = OrderedDict()
    for r in rows:
        key = (r['post_id'], r['election_key'], r['contest_file'])
        it = items.get(key)
        if not it:
            it = OrderedDict(post=int(r['post_id']), title=r['title'], url=r['url'], published=r['post_date'])
            if r['kind']: it['kind'] = r['kind']
            it['election'] = r['election_key']
            if r['contest_file']: it['contest'] = r['contest_file'][len(PREFIX):] if r['contest_file'].startswith(PREFIX) else r['contest_file']
            it['candidates'] = []
            it['match'] = r['confidence']
            items[key] = it
        if r['candidate'] and r['candidate'] not in it['candidates']:
            it['candidates'].append(r['candidate'])
        if r['confidence'] != 'high' and it['match'] != 'researched': it['match'] = r['confidence']
    out = OrderedDict(
        schemaVersion=1,
        description=('Links to items held by Irish Election Literature (irishelectionliterature.com), matched to the contests and candidates '
                     'they are for (owner decision 23, 30 Nov 2026; per-contest design approved 4 Dec 2026). Titles and links only: no image or post '
                     'text is copied. Matched by scripts/ingest/irish-election-literature/match.py from the post index of the WordPress REST API; '
                     'match is high (election, contest and candidate named in the title), medium (one of them from the post\'s tags or a '
                     'variant form of a name) or researched (re-checked by hand, data/elections/election-literature-research.csv). An item with no contest is for the election as a whole; candidates are Civgraph candidacy names in that contest.'),
        archive=OrderedDict(id='irish-election-literature', name='Irish Election Literature', url='https://irishelectionliterature.com/'),
        harvested=ARGS.harvested or max(p['date'][:10] for p in posts),
        items=sorted(items.values(), key=lambda i: (i['election'], i.get('contest', ''), i['published'], i['post'])),
    )
    for it in out['items']:
        if not it['candidates']: del it['candidates']
    write_file(out, ARGS.write)
    print('wrote', len(out['items']), 'items to', ARGS.write)
