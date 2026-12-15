"""Check the election figures of the owner's journal articles against the held contests (owner's go of 12 Dec 2026).

The staged extraction of the core PDFs (core-pdfs-catalogue stages 2 and 4) gives candidate figures (a
candidate's votes, whether elected) and aggregates (a party's or an area's votes, share, seats,
candidates, electorate, turnout). This compares each, mechanically, with the contests in a records build:

  * a candidate: the contest is found by election and constituency, the candidate by surname (and the
    forename, where both print one); votes and the elected flag are compared;
  * an aggregate: for an area, the one contest of that name; for the whole election ("national",
    "Northern Ireland", "Ireland"), every contest held for it; party figures sum the candidacies whose
    party label means the article's party (an alias table; an unknown party is not compared).

Where every figure an article gives for a contest agrees, the article is added to
data/elections/web-checked-sources.json as an agreeing citation for that contest ('this contest'), or,
for figures of the whole election, for every contest file of it ('this election'). Nothing in a
contest file is changed: a figure that differs, a contest not held and a figure that cannot be compared
are listed in the review file for the owner, never written. Articles are cited by author, title,
journal, volume(issue), year, page and DOI; figures only, no text.

Usage:
  python scripts/ingest/facts/check_journal_election_figures.py --stage2 DIR --stage4 DIR --catalogue SQLITE \
      --records SQLITE --report DIR [--write]
"""
import argparse
import collections
import csv
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from import_irish_parliament import fold  # noqa: E402
from import_journal_person_facts import Catalogue, clean_page, forename_ok, journal_title, status_of, tokens  # noqa: E402
from journal_offices_evidence import open_sqlite_handle  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
WEB_CHECKED = os.path.join(ROOT, 'data', 'elections', 'web-checked-sources.json')
BATCH = 'journal-figures-2026-12-12'
ACCESSED = '2026-12-12'
BATCH5 = 'journal-figures-2026-12-13'
ACCESSED5 = '2026-12-13'
# stage-5 review verdicts whose rows are not compared (listed in the stage-5 conflicts.md for the owner)
SET_ASIDE = {'extraction error', 'definitional', 'genuine disagreement', 'held error (probable)', 'genuine disagreement (date)'}
# Irish Political Studies 32 (2017), the Northern Ireland data yearbook for 2016: the winners and the seats per
# constituency it prints under the Assembly election of 5 May 2016 are those of 2 March 2017 (stage-5 review);
# they are compared with the 2017 election, re-dated
REDATE = {'10.1080/07907184.2017.1375712': ('northern-ireland-assembly__2016-05-05', 'northern-ireland-assembly__2017-03-02',
                                            '2017-03-02', '2017 Assembly election')}
# That yearbook's constituency table (pp. 529-531) is headed 5 May 2016 and its electorate, valid poll and turnout
# are 2016's; only its "Elected" column (five names a constituency) is 2017's. The constituency rows are compared
# with 2016, without the seat count, which the extraction took from the five names, and without the "valid poll",
# which is the total poll (electorate x turnout; the held contests' first preferences are the valid poll)
# (w55-stage5, 15 Dec 2026).
REREAD_AGGREGATES = {'10.1080/07907184.2017.1375712'}
# Rows the extraction filed under the wrong constituency (fact id -> the constituency the table prints them in):
# Stalford is printed under Belfast South, whose names run on over the page break to p. 530
FACT_FIXES = {'07907184.2017.1375712#155': {'constituency': 'Belfast South'}}
FILE_PREFIX = 'data/elections-source/data/elections/'
# statuses the staging comparison gave; 'conflicts' were reviewed in the core-pdfs batches already
CHECKED_STATUSES = ('agrees', 'held_unchecked', 'new')
NATIONAL = {'national', 'northern ireland', 'ireland', 'republic of ireland', 'irish free state', 'state', 'nationwide',
            'all', 'total', 'whole country', 'all constituencies'}
BODIES = {'uk house of commons': 'house-of-commons-of-the-united-kingdom', 'dail eireann': 'dail-eireann',
          'seanad eireann': 'seanad-eireann', 'northern ireland assembly': 'northern-ireland-assembly',
          'parliament of northern ireland': 'parliament-of-northern-ireland', 'european parliament': 'european-parliament'}

# party label (folded, lower case) -> one key; an article's party and a held label agree when their keys do
PARTY = [
    ('ff', r'(ff|fianna fail)( party)?'), ('fg', r'(fg|fine gael)'), ('pd', r'(pds?|progressive democrats?)'),
    ('wp', r"(wp|workers'?( party)?|sinn fein the workers'? party|sfwp|republican clubs)"), ('dl', r'(dl|democratic left)( \(ireland\))?'),
    ('green', r'(green|green party|greens|comhaontas glas)'),
    ('lab-ie', r'(lab|labour|labour party|irish labour|irish labour party)'),
    ('sfpro', r'(pro-treaty sinn fein|sinn fein \(pro-treaty\)|pro-treaty)'),
    ('sfanti', r'(anti-treaty sinn fein|sinn fein \(anti-treaty\)|anti-treaty|republican|republicans)'),
    ('sf', r'(sf|sinn fein|provisional sinn fein)'), ('cng', r'(cumann na ngaedheal|cng)'),
    ('farm', r"(farmers|farmers'? party)"),
    ('sdlp', r'(sdlp|social democratic and labour( party)?)'),
    ('uup', r'(uup|oup|ulster unionist( party)?|official unionist( party)?|official ulster unionist( party)?|unionist)'),
    ('dup', r'(dup|democratic unionist( party)?)'), ('alliance', r'(alliance|apni|alliance party)'),
    ('pup', r'(pup|progressive unionist( party)?)'), ('ukup', r'(ukup|uk unionist( party)?)'),
    ('niwc', r"((ni |northern ireland )?women'?s coalition|niwc)"),
    ('udp', r'(udp|ulster democratic( party)?)'), ('uuup', r'(uuup|united ulster unionist( party)?)'),
    ('nilp', r'(nilp|ni labour|northern ireland labour( party)?|labour party of northern ireland)'),
    ('iip', r'(iip|irish independence party)'), ('nlp', r'(natural law( party)?)'),
    ('con', r'(conservative|conservatives|tory|tories)'), ('lib', r'(liberal|liberals|whig|whigs)'),
    ('hr', r'(home rule|home rulers?)'), ('yes', r'(yes|for)'), ('no', r'(no|against)'),
    # added for stage 5 (13 Dec 2026): the newer parties and the 2016 EU referendum's sides
    ('tuv', r'(tuv|traditional unionist voice)'), ('ukip', r'(ukip|uk independence party)'),
    ('pbp', r'(pbp|people before profit( alliance)?)'), ('solpbp', r'(solidarity-? ?pbp|solidarity-? ?people before profit)'),
    ('socdem', r'social democrats'), ('aontu', r'aontu'), ('renua', r'renua( ireland)?'), ('ni21', r'ni21'),
    ('ddi', r'direct democracy( ireland)?'), ('remain', r'remain'), ('leave', r'leave'),
]
# independents and "others" are grouped differently by every author, so they are not compared
ALL_PARTIES = {'all', 'total', 'all parties', 'all candidates', ''}


def party_key(label):
    s = re.sub(r'\s+', ' ', fold(label or '').lower().replace('’', "'")).strip()
    for key, rx in PARTY:
        if re.fullmatch(rx, s):
            return key
    return None


def norm_area(name):
    s = fold(name or '').lower().replace("'", '').replace('&', ' and ')
    s = re.sub(r'\([^)]*\)', ' ', s).replace('*', ' ')
    words = re.findall(r'[a-z]+', s)
    short = {'n': 'north', 's': 'south', 'e': 'east', 'w': 'west', 'mid': 'mid'}
    return tuple(sorted(short.get(w, w) for w in words if w not in ('county', 'co', 'city', 'borough', 'the', 'of', 'and', 'division')))


def surname_ok(fact_name, held_name):
    ft, _ = tokens(fact_name)
    ht, _ = tokens(held_name)
    if not ft or not ht:
        return False
    s = ft[-1]
    if s in ht or (s == 'don' and 'oconor' in ''.join(ht)):
        return True
    # one letter's difference in a long surname (Munroe / Monroe)
    for h in ht:
        if len(s) >= 5 and len(h) == len(s) and sum(a != b for a, b in zip(s, h)) == 1:
            return True
    return False


PARTICLES = {'de', 'st', 'o', 'mac', 'mc', 'le', 'la', 'van', 'von', 'the'}


def one_letter(a, b):
    """Spellings a letter apart: Gerard / Gerrard, Jonathan / Jonathon."""
    if abs(len(a) - len(b)) > 1 or min(len(a), len(b)) < 4:
        return False
    if len(a) == len(b):
        return sum(x != y for x, y in zip(a, b)) == 1
    short, long_ = sorted((a, b), key=len)
    return any(long_[:i] + long_[i + 1:] == short for i in range(len(long_)))


def same_forename(ft, ht):
    """The article's first name agrees with the held one, or with a held middle name ('Pearson Longbottom'),
    or is a surname particle ('De Cobain', 'St Lawrence')."""
    f = ft[0]
    return (f in PARTICLES or forename_ok(f, ht[0]) or f in ht[1:-1] or one_letter(f, ht[0]))


def number(text):
    t = (text or '').replace(',', '').strip()
    try:
        return float(t)
    except ValueError:
        return None


def decimals(text):
    """Decimal places printed; the extraction writes a whole number as '68.0', read as printed whole."""
    t = (text or '').strip()
    if re.fullmatch(r'-?\d+(\.0)?', t):
        return 0
    return len(t.split('.', 1)[1]) if '.' in t else 0


class Records:
    def __init__(self, path):
        con = open_sqlite_handle(path, read_only=True)
        self.elections = collections.defaultdict(list)  # body -> [(date, key)]
        for key, date in con.execute('select key, date from r_elections'):
            if '__' in key and date:
                self.elections[key.split('__')[0]].append((date, key))
        self.contests = collections.defaultdict(list)
        for key, seq, name, src, electorate, turnout, meta in con.execute(
                'select election_key, seq, name, source_file, electorate, turnout_pct, meta from contests'):
            m = json.loads(meta or '{}')
            self.contests[key].append({'key': key, 'seq': seq, 'name': name, 'file': (src or '').replace(FILE_PREFIX, ''),
                                       'electorate': electorate, 'turnout': turnout, 'validPoll': m.get('validPoll'),
                                       'totalPoll': m.get('totalPoll'), 'status': m.get('contestStatus'), 'cands': []})
        index = {(c['key'], c['seq']): c for cs in self.contests.values() for c in cs}
        for key, seq, name, label, fp, el, unopp in con.execute(
                'select election_key, contest_seq, name, party_label, first_prefs, elected, unopposed from candidacies'):
            c = index.get((key, seq))
            if c is not None:
                c['cands'].append({'name': name, 'party': label, 'votes': fp, 'elected': bool(el), 'unopposed': bool(unopp)})
        con.close()

    def elections_for(self, body, date, reason_key):
        """Elections of the body on the fact's date (a year or month matches every election in it), and the
        election the staging comparison named."""
        keys = [k for d, k in self.elections.get(body, []) if date and d.startswith(date[:10])]
        if reason_key and reason_key in self.contests and reason_key not in keys:
            keys.append(reason_key)
        return [k for k in keys if self.contests.get(k)]


def reason_key(reason):
    m = re.search(r'([a-z0-9-]+__\d{4}-\d{2}-\d{2}[a-z0-9-]*)', reason or '')
    return m.group(1) if m else None


def body_of(row, rkey):
    if rkey:
        return rkey.split('__')[0]
    return BODIES.get(fold(row['body']).lower().strip())


def resolve_election(records, row, rkey):
    """The one election an aggregate is about: the comparison's key, or that body's election within three
    days of it (the staging keys are sometimes a day out, or name a referendum without its suffix)."""
    if not rkey:
        return None, 'no held election named'
    fdate = row['date'] if re.fullmatch(r'\d{4}-\d{2}-\d{2}', row['date'] or '') else None
    if fdate and abs(day(fdate) - day(rkey.split('__')[1][:10])) > 3:
        # the staging named an election of another date (the NI 1985 locals as the Republic's): look for the
        # one election of that date whose body the article's election names
        words = set(re.findall(r'[a-z]+', fold(row['election'] + ' ' + row['body']).lower()))
        words |= {'house', 'commons'} if words & {'westminster', 'general'} else set()
        near = {k for b, es in records.elections.items() for d, k in es
                if records.contests.get(k) and abs(day(d) - day(fdate)) <= 3 and words & set(b.split('-')) - {'of', 'the'}}
        if len(near) == 1:
            return near.pop(), None
        return None, 'the staging matched an election of another date'
    if records.contests.get(rkey):
        return rkey, None
    body, date = rkey.split('__')[0], rkey.split('__')[1][:10]
    near = [k for d, k in records.elections.get(body, []) if records.contests.get(k) and abs(day(d) - day(date)) <= 3]
    if len(near) == 1:
        return near[0], None
    if len(near) > 1:
        words = set(re.findall(r'[a-z]+', fold(row['election']).lower()))
        pick = [k for k in near if any(w in words for w in k.split('__')[1][11:].split('-') if len(w) > 3)]
        if len(pick) == 1:
            return pick[0], None
        return None, f'several held elections on the date ({len(near)})'
    return None, 'the election is not held'


def day(iso):
    y, m, d = (iso + '-01-01')[:10].split('-')
    return int(y) * 372 + int(m) * 31 + int(d)


def held_figures(contests, party):
    """Votes, seats and candidates of a party (or of all) over the contests; votes None where a contested
    contest lacks a candidate's votes."""
    want = None if party in ALL_PARTIES else party_key(party)
    if party not in ALL_PARTIES and want is None:
        return None
    votes, total, seats, cands, complete = 0, 0, 0, 0, True
    for c in contests:
        for k in c['cands']:
            mine = want is None or party_key(k['party']) == want
            if k['votes'] is None:
                # a candidate returned unopposed has no votes; a contest held with none recorded (the 1977
                # Seanad panels) is unknown, not nought
                if not (k['unopposed'] or (c['status'] != 'contested' and all(x['votes'] is None for x in c['cands']))):
                    complete = False
            else:
                total += k['votes']
                if mine:
                    votes += k['votes']
            if mine:
                cands += 1
                seats += int(k['elected'])
    return {'votes': votes if complete else None, 'total': total if complete else None, 'seats': seats, 'candidates': cands}


def compare_aggregate(row, contests, national):
    """[(figure, ours, theirs, agrees)] for the figures the article gives and we can compute."""
    held = held_figures(contests, (row['party'] or '').strip().lower() if (row['party'] or '').strip().lower() in ALL_PARTIES else row['party'])
    if held is None:
        return None, 'the party is not one Civgraph labels'
    out = []
    v = number(row['votes'])
    if v is not None and held['votes'] is not None:
        out.append(('votes', held['votes'], v, abs(held['votes'] - v) < 0.5))
    p = number(row['vote_pct'])
    if p is not None and held['votes'] is not None and held['total'] and (row['party'] or '').strip().lower() not in ALL_PARTIES:
        ours = 100 * held['votes'] / held['total']
        out.append(('vote share', round(ours, 2), p, abs(ours - p) <= 0.5 * 10 ** -decimals(row['vote_pct']) + 1e-9))
    s = number(row['seats'])
    if s is not None:
        out.append(('seats', held['seats'], s, held['seats'] == s))
    n = number(row['candidates'])
    if n is not None:
        out.append(('candidates', held['candidates'], n, held['candidates'] == n))
    e = number(row['electorate'])
    if e is not None and (row['party'] or '').strip().lower() in ALL_PARTIES | {''} or (e is not None and not row['party']):
        ours = sum(c['electorate'] or 0 for c in contests) if all(c['electorate'] for c in contests) else None
        if ours is not None:
            out.append(('electorate', ours, e, ours == e))
    t = number(row['turnout_pct'])
    if t is not None and len(contests) == 1 and contests[0]['turnout'] is not None:
        ours = contests[0]['turnout']
        out.append(('turnout', ours, t, abs(ours - t) <= 0.5 * 10 ** -decimals(row['turnout_pct']) + 0.05))
    if not out:
        return None, 'no figure the held contests give'
    return out, None


def compare_candidate(records, row, rkey):
    body = body_of(row, rkey)
    if not body:
        return None, None, 'the body is not held'
    keys = records.elections_for(body, row['date'], rkey)
    if not keys:
        return None, None, 'the election is not held'
    want = norm_area(row['constituency'])
    found = [c for k in keys for c in records.contests[k] if norm_area(c['name']) == want]
    if not found:
        return None, None, 'the contest is not held'
    name = row['candidate'] or ''
    if not tokens(name)[0] or re.search(r'unnamed|candidate$|^(conservative|liberal)$', name.lower()) or ';' in name:
        return None, None, 'the article names no candidate'
    hits = [(c, k) for c in found for k in c['cands'] if surname_ok(name, k['name'])]
    if len(hits) != 1:
        return None, None, 'no held candidate of the name' if not hits else 'several held candidates fit'
    c, k = hits[0]
    out = []
    ft, ht = tokens(name)[0], tokens(k['name'])[0]
    if len(ft) >= 2 and len(ht) >= 2 and not same_forename(ft, ht):
        out.append(('forename', k['name'], name, False))
    v = number(row['votes'])
    if v is not None:
        out.append(('votes', k['votes'], v, k['votes'] is not None and abs(k['votes'] - v) < 0.5))
    if row['elected'] in ('True', 'False'):
        out.append(('elected', k['elected'], row['elected'] == 'True', k['elected'] == (row['elected'] == 'True')))
    if not out:
        out.append(('candidate', k['name'], name, True))
    return c, out, None


def load(folder, stage):
    facts = {r['fact_id']: r for r in csv.DictReader(open(os.path.join(folder, 'facts.csv'), encoding='utf-8-sig'))}
    for c in csv.DictReader(open(os.path.join(folder, 'comparison.csv'), encoding='utf-8-sig')):
        r = facts.get(c['fact_id'])
        if r and r['fact_type'] in ('election_candidate', 'election_aggregate'):
            yield dict(r, stage=stage, status=status_of(c), reason=c.get('reason') or '', verdict=c.get('verdict') or '')


def redate(row):
    """A stage-5 row of REDATE's yearbook that the review found to be the 2017 election: compared as that."""
    fix = REDATE.get((row.get('doi') or '').lower())
    if not fix or row['verdict'] != 'extraction error' or row['date'][:10] != fix[0].split('__')[1]:
        return None
    old, new, date, election = fix
    if row.get('fact_type') == 'election_aggregate' and (row.get('doi') or '').lower() in REREAD_AGGREGATES:
        return dict(row, seats='', votes='', status='new', verdict='re-read',
                    redated=f'the table is of {old}; its seat count (the names, which are 2017\'s) and its "valid poll" '
                            '(the total poll) are not compared')
    return dict(row, **FACT_FIXES.get(row.get('fact_id'), {}), date=date, election=election, reason=new, status='new', verdict='re-dated',
                redated=f'printed under {old}; the review found it to be {new}')


def stage5_rows(folder):
    """(rows to compare, rows set aside with why) of the stage-5 extraction."""
    keep, aside = [], []
    for row in load(folder, 'stage5'):
        again = redate(row)
        if again:
            keep.append(again)
        elif row['verdict'] in SET_ASIDE:
            aside.append((row, 'set aside by the stage-5 review: ' + row['verdict']))
        elif row['confidence'] == 'low':
            aside.append((row, 'low confidence'))
        else:
            keep.append(row)
    return keep, aside


def compare_rows(rows, records, cat, review, per_file, counts, batch):
    """Compare each row with the held contests; gather the figures per (article, file, scope)."""
    for row in rows:
        kind = 'candidate' if row['fact_type'] == 'election_candidate' else 'aggregate'
        if row['status'] not in CHECKED_STATUSES:
            counts[(batch, kind, 'already reviewed' if row['status'] == 'conflicts' else row['status'] or 'no status')] += 1
            continue
        rkey = reason_key(row['reason'])
        files, figs, why, scope = [], None, None, 'this contest'
        if kind == 'candidate':
            c, figs, why = compare_candidate(records, row, rkey)
            files = [c['file']] if c else []
        else:
            key, why = resolve_election(records, row, rkey)
            if key:
                area = fold(row['area'] or row['constituency'] or '').lower().strip()
                contests = records.contests[key]
                # an election with a regional list beside its constituencies (the 1996 Forum) is summed from the list
                region = [c for c in contests if norm_area(c['name']) == ('ireland', 'northern')]
                if area in NATIONAL and region and len(contests) > 1:
                    contests = region
                if area in NATIONAL or (len(contests) == 1 and norm_area(area) == norm_area(contests[0]['name'])):
                    figs, why = compare_aggregate(row, contests, True)
                    scope = 'this election' if len(contests) > 1 else 'this contest'
                    files = sorted({c['file'] for c in contests})
                else:
                    one = [c for c in contests if norm_area(c['name']) == norm_area(row['area'] or row['constituency'])]
                    if len(one) == 1:
                        figs, why = compare_aggregate(row, one, False)
                        files = [one[0]['file']]
                    else:
                        why = 'the area is not one held contest'
        if figs is None:
            verdict = 'not compared'
        elif all(f[3] for f in figs):
            verdict = 'agrees'
        else:
            verdict = 'differs'
        counts[(batch, kind, verdict)] += 1
        w = cat.work(row['fname'], row.get('doi'))
        review.append({'fact_id': row['fact_id'], 'type': kind, 'stage_status': row['status'], 'verdict': verdict,
                       'reason': '; '.join(x for x in (why, row.get('redated')) if x), 'election': row['election'], 'date': row['date'],
                       'area': row['area'] or row['constituency'], 'party_or_candidate': row['party'] if kind == 'aggregate' else row['candidate'],
                       'figures': '; '.join(f"{f[0]}: ours {fmt(f[1])}, article {fmt(f[2])}{'' if f[3] else ' (differs)'}" for f in figs or []),
                       'files': ' '.join(files[:3]) + (f' (+{len(files) - 3})' if len(files) > 3 else ''),
                       'citation': f"{w['author']}, {journal_title(w)} ({w['year']}), p. {row['page']}, doi:{w['doi']}"})
        if figs is None or not w['doi']:
            continue
        label = row['party'] if kind == 'aggregate' else row['candidate']
        for f in files:
            slot = per_file[(w['doi'], f, scope)]
            slot['fname'] = row['fname']
            slot['scope'] = scope
            page = clean_page(row['page'])
            if page:
                slot['pages'].add(page)
            for fig in figs:
                (slot['agree'] if fig[3] else slot['differ']).append((kind, fig[0], label, fig[2]))


def new_slots():
    return collections.defaultdict(lambda: {'agree': [], 'differ': [], 'scope': 'this contest', 'pages': set()})


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--stage2', required=True)
    ap.add_argument('--stage4', required=True)
    ap.add_argument('--stage5', help='the stage-5 extraction (facts.csv, comparison.csv with the review verdicts): its own batch')
    ap.add_argument('--catalogue', required=True)
    ap.add_argument('--records', required=True)
    ap.add_argument('--report', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    records = Records(a.records)
    cat = Catalogue(a.catalogue)
    review, counts = [], collections.Counter()
    per_file = new_slots()
    compare_rows([*load(a.stage2, 'stage2'), *load(a.stage4, 'stage4')], records, cat, review, per_file, counts, BATCH)
    out = build_records(per_file, cat, BATCH, ACCESSED, (BATCH, BATCH5))
    out5, review5 = [], []
    if a.stage5:
        keep, aside = stage5_rows(a.stage5)
        per5 = new_slots()
        compare_rows(keep, records, cat, review5, per5, counts, BATCH5)
        for row, why in aside:
            kind = 'candidate' if row['fact_type'] == 'election_candidate' else 'aggregate'
            counts[(BATCH5, kind, 'set aside')] += 1
            review5.append({'fact_id': row['fact_id'], 'type': kind, 'stage_status': row['status'], 'verdict': 'set aside', 'reason': why,
                            'election': row['election'], 'date': row['date'], 'area': row['area'] or row['constituency'],
                            'party_or_candidate': row['party'] if kind == 'aggregate' else row['candidate'], 'figures': '', 'files': '',
                            'citation': ''})
        out5 = build_records(per5, cat, BATCH5, ACCESSED5, (BATCH5,), {(r['url'], r['file']) for r in out})
    os.makedirs(a.report, exist_ok=True)
    for name, rows in (('election-figures-review.csv', review), ('election-figures-review-stage5.csv', review5)):
        if not rows:
            continue
        with open(os.path.join(a.report, name), 'w', encoding='utf-8', newline='') as fh:
            wr = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
            wr.writeheader()
            wr.writerows(sorted(rows, key=lambda r: (r['verdict'] != 'differs', r['type'], r['fact_id'])))
    for k, v in sorted(counts.items()):
        print(f'{k[0]} {k[1]:9} {k[2]:20} {v}')
    for batch, recs in ((BATCH, out), (BATCH5, out5)):
        print(f'{batch}: {len(recs)} records ({sum(r["scope"] == "this election" for r in recs)} for a whole election), '
              f'{len({r["url"] for r in recs})} articles')
    if a.write:
        write(out, out5 if a.stage5 else None)


def fmt(x):
    if isinstance(x, bool):
        return 'elected' if x else 'not elected'
    if isinstance(x, float) and x.is_integer():
        x = int(x)
    return f'{x:,}' if isinstance(x, int) else str(x)


def build_records(per_file, cat, batch, accessed, own_batches, also=()):
    """One record per article and contest file where every figure compared agrees (none where another batch,
    or the pairs in also, already cite the article for the file)."""
    have = set(also)
    if os.path.exists(WEB_CHECKED):
        for r in json.load(open(WEB_CHECKED, encoding='utf-8'))['records']:
            if r.get('batch') not in own_batches:
                have.add((r.get('url'), r.get('file')))
    out = []
    for (doi, f, _), s in sorted(per_file.items(), key=lambda kv: (kv[0][1], kv[0][0], kv[0][2])):
        url = f'https://doi.org/{doi}'
        if s['differ'] or not s['agree'] or (url, f) in have:
            continue
        w = cat.work(s['fname'], doi)
        pages = sorted(s['pages'], key=lambda p: int(re.match(r'\d+', p).group()) if re.match(r'\d', p) else 0)
        at = f", at {'pp.' if len(pages) > 1 or '-' in ''.join(pages) else 'p.'} {', '.join(p.replace('-', '–') for p in pages)}" if pages else ''
        span = f", pp. {w['pages'].replace('-', '–')}" if w['pages'] else ''
        compared = sorted({compared_name(k, fig) for k, fig, _, _ in s['agree']})
        out.append({'batch': batch, 'file': f,
                    'title': f"{w['author']}, {journal_title(w)} ({w['year']}){span}{at} (doi:{doi})",
                    'publisher': w['journal'], 'url': url, 'kind': 'academic', 'scope': s['scope'], 'checked': True,
                    'compared': compared, 'disagreements': [], 'check': check_note(s['agree'], s['scope']), 'accessed': accessed})
    return out


def compared_name(kind, fig):
    if kind == 'candidate':
        return {'votes': 'candidate votes', 'elected': 'who was elected', 'candidate': 'candidates'}.get(fig, fig)
    return {'votes': 'party votes', 'vote share': 'party vote shares', 'seats': 'party seats', 'candidates': 'candidates per party',
            'electorate': 'electorate', 'turnout': 'turnout'}.get(fig, fig)


def check_note(agree, scope):
    items = []
    for kind, fig, label, val in agree:
        who = (label or 'all').strip()
        items.append(f'{who} {fig} {fmt(val)}' if fig not in ('elected', 'candidate') else f"{who} {fmt(val) if fig == 'elected' else 'stood'}")
    seen = list(dict.fromkeys(items))
    head = 'Figures for the whole election, compared with the sum of its held contests; all agree: ' if scope == 'this election' else 'All agree: '
    body = '; '.join(seen[:12]) + (f'; and {len(seen) - 12} more' if len(seen) > 12 else '')
    return head + body + '.'


NOTES = {
    BATCH: ("Figures in the owner's journal articles (the core-PDFs extraction, stages 2 and 4) compared "
            'mechanically with the held contests on 12 Dec 2026: candidates\' votes and who was elected, and '
            "parties' votes, shares, seats and candidates by contest or for the whole election. A record is "
            'written only where every figure the article gives for that contest agrees; figures that differ '
            'are listed for the owner and change nothing. Subscription works: cited by author, title, journal, '
            'volume, year, page and DOI; figures only.'),
    BATCH5: ("Figures in 100 more of the owner's journal articles (the core-PDFs extraction, stage 5, 12 Dec 2026) "
             'compared mechanically with the held contests on 13 Dec 2026, as in journal-figures-2026-12-12; rows '
             "the stage-5 review set aside are not compared. The winners list of Irish Political Studies' Northern "
             'Ireland yearbook for 2016, printed under the Assembly election of 2016, is compared with the Assembly '
             'election of 2 March 2017, whose winners it lists; the same table\'s electorate, valid poll and turnout '
             'are compared with 2016, the date it is headed with. A record is written only where every figure the '
             'article gives for that contest agrees, and not where an earlier batch cites the article for it. '
             'Subscription works: cited by author, title, journal, volume, year, page and DOI; figures only.'),
}


def write(out, out5=None):
    """out: the stage-2/4 batch; out5: the stage-5 batch (None: left as held)."""
    doc = json.load(open(WEB_CHECKED, encoding='utf-8'))
    mine = {BATCH: out}
    if out5 is not None:
        mine[BATCH5] = out5
    doc['records'] = [r for r in doc['records'] if r.get('batch') not in mine] + [r for b in (BATCH, BATCH5) if b in mine for r in mine[b]]
    batches = doc['batches']
    for b in mine:
        entry = {'id': b, 'note': NOTES[b]}
        if isinstance(batches, dict):
            batches[b] = {k: v for k, v in entry.items() if k != 'id'}
        else:
            batches = [x for x in batches if x.get('id') != b] + [entry]
    doc['batches'] = batches
    with open(WEB_CHECKED, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


if __name__ == '__main__':
    main()
