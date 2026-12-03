"""Compare ARK Northern Ireland Elections results with Civgraph's records, contest by contest.

ARK's results (Nicholas Whyte, https://www.ark.ac.uk/elections/) are used on Civgraph with credit
(owner, 29 Nov 2026). This reads ARK's results as parsed per contest (one JSON per contest under
ARK_DIR/structured/<body>/<date>/, each naming the ARK page or spreadsheet it came from, with the
match to a Civgraph contest file in ARK_DIR/crosscheck.json) and Civgraph's built election records
(tmp/records/elections/*.json, the figures after every correction), and writes, per contest:

  gaps           what ARK gives that Civgraph lacks: a candidate, a first preference, the count
                 stages, who was elected, the electorate / total poll / valid poll / quota
  disagreements  figures both give that differ (first preferences, stage totals, who was elected,
                 the electorate, total poll, valid poll, quota and seats)

Nothing here changes the records: make_ark_fixes.py turns the report into corrections.

  python scripts/ingest/ark/compare_ark.py ARK_DIR [OUT_JSON]
"""
import collections
import difflib
import glob
import json
import os
import re
import sys

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
RECORDS = os.path.join(REPO, 'tmp', 'records', 'elections')
PREFIX = 'data/elections-source/data/elections/'
# ARK's way of saying who was elected: only these are compared with Civgraph's winners.
MARKED = ('marked in sheet', 'bold in page')
TITLES = re.compile(r"\b(MP|MLA|MEP|QC|KC|Jr|Jnr|Sr|Snr|OBE|MBE|CBE|Dr|Rev|Revd|Sir|Capt|Maj|Col|Lt|Hon|Mrs|Mr|Miss|Ms|Prof|Cllr)\b\.?", re.I)


def surname_key(name):
    n = TITLES.sub(' ', name or '')
    if ',' in n:
        s = n.split(',')[0]
    else:
        toks = [t for t in n.split() if t and not re.fullmatch(r"[A-Z]\.?", t)]
        s = toks[-1] if toks else n
    s = s.lower().replace('mac', 'mc').replace('’', "'")
    return re.sub(r'[^a-z]', '', s)


def forename_initial(name):
    n = TITLES.sub(' ', name or '').strip()
    if ',' in n:
        rest = n.split(',', 1)[1].strip()
        return rest[:1].lower()
    return n[:1].lower()


def same_name(a, b):
    return a == b or (len(a) > 3 and len(b) > 3 and difflib.SequenceMatcher(None, a, b).ratio() >= 0.8)


def num(v):
    if v in (None, ''):
        return None
    try:
        return float(str(v).replace(',', ''))
    except ValueError:
        return None


def load_records():
    """sourceFile -> the contest as the records hold it."""
    out = {}
    for f in glob.glob(os.path.join(RECORDS, '*.json')):
        key = os.path.basename(f)[:-5]
        body = key.split('__')[0]
        if not (body.startswith('local-government') or body in (
                'northern-ireland-assembly', 'house-of-commons-of-the-united-kingdom', 'european-parliament',
                'northern-ireland-constitutional-convention', 'northern-ireland-forum-for-political-dialogue')):
            continue
        with open(f, encoding="utf-8") as fh:
            e = json.load(fh)
        for r in e.get('results') or []:
            sf = r.get('sourceFile')
            if not sf:
                continue
            ci = r.get('countInfo') or {}
            cands = []
            for c in r.get('candidates') or []:
                name = c.get('name') or ''
                if not name or name.lower() == 'non-transferable':
                    continue
                counts = c.get('counts') or []
                cands.append({'name': name, 'fp': num(c.get('firstPrefs')), 'elected': bool(c.get('elected')),
                              'stages': {int(x['count']): num(x.get('total')) for x in counts if x.get('count') is not None}})
            out[sf] = {'election': key, 'constituency': r.get('constituency'), 'seats': num(ci.get('Number_Of_Seats')),
                       'electorate': num(ci.get('Total_Electorate')), 'total_poll': num(ci.get('Total_Poll')),
                       'valid_poll': num(ci.get('Valid_Poll')), 'quota': num(ci.get('Quota')),
                       'has_stages': bool(r.get('hasCountDetail')) and len(r.get('countNumbers') or []) > 1,
                       'voting_system': e.get('votingSystem'), 'candidates': cands}
    return out


def ark_name_keys(a):
    p = a.get('name_as_printed') or ''
    if ',' in p:
        return [surname_key(p.split(',')[0])]
    toks = [x for x in re.sub(r'\(.*?\)', '', TITLES.sub(' ', p)).split() if len(x.strip('.')) > 1]
    keys = [surname_key(toks[-1])] if toks else [surname_key(p)]
    if len(toks) > 1:
        keys.append(surname_key(toks[0]))
    return [k for k in keys if k]


def pair(ark_c, civ_c):
    """Pair by surname (fuzzy), then forename initial and closest vote; then by an equal vote."""
    pairs, used = [], set()
    for a in ark_c:
        keys = ark_name_keys(a)
        opts = [(i, c) for i, c in enumerate(civ_c) if i not in used and any(same_name(k, surname_key(c['name'])) for k in keys)]
        if len(opts) > 1:
            ini = forename_initial(a.get('name_as_printed') or '')
            narrowed = [o for o in opts if forename_initial(o[1]['name']) == ini] or opts
            if a.get('first_pref') is not None:
                narrowed.sort(key=lambda o: abs((o[1]['fp'] or 0) - a['first_pref']))
            opts = narrowed
        if opts:
            used.add(opts[0][0])
            pairs.append([a, opts[0][1], 'name'])
        else:
            pairs.append([a, None, None])
    for p in pairs:
        a = p[0]
        if p[1] is not None or a.get('first_pref') is None:
            continue
        opts = [(i, c) for i, c in enumerate(civ_c) if i not in used and c['fp'] is not None and abs(c['fp'] - a['first_pref']) <= 0.5]
        if len(opts) == 1:
            used.add(opts[0][0])
            p[1], p[2] = opts[0][1], 'votes'
    extra = [c for i, c in enumerate(civ_c) if i not in used]
    return pairs, extra


def compare(ark, civ):
    gaps, dis = {}, {}
    # The figures both sides give, so a check can say exactly what it compared.
    compared = []
    for k in ('electorate', 'total_poll', 'valid_poll', 'quota', 'seats'):
        a, c = ark.get(k), civ.get(k)
        if a is None:
            continue
        if c is not None and not (c == 0 and a):
            compared.append(k)
        if c is None or (c == 0 and a):
            gaps[k] = a
        elif abs(float(a) - float(c)) > (1 if k == 'quota' else 0.5):
            dis[k] = {'ark': a, 'civgraph': c}
    if ark['body'] == 'forum':
        return gaps, dis, compared
    pairs, extra = pair(ark.get('candidates') or [], civ['candidates'])
    fp_gap, fp_dis, by_votes, stage_dis, stage_unread = [], [], [], [], []
    for a, c, how in pairs:
        if c is None:
            continue
        if how == 'votes':
            by_votes.append({'ark': a['name_as_printed'], 'civgraph': c['name'], 'votes': a.get('first_pref')})
        af = a.get('first_pref')
        if af is not None:
            if c['fp'] is None or (c['fp'] == 0 and af):
                fp_gap.append({'name': c['name'], 'ark': af})
            elif abs(af - c['fp']) > 0.5:
                fp_dis.append({'ark_name': a['name_as_printed'], 'name': c['name'], 'ark': af, 'civgraph': c['fp']})
        if civ['has_stages'] and len(a.get('stages') or []) > 1:
            prev = None
            for s in a['stages']:
                t, ct = s.get('total'), c['stages'].get(int(s['stage']))
                # Only a stage ARK's own sheet adds up for (the last total plus this transfer) is
                # compared: where it does not, the sheet's columns were not read as laid out.
                tr = s.get('transfer')
                consistent = prev is None or (t is not None and tr is not None and abs(float(prev) + float(tr) - float(t)) <= 0.05)                     or (t in (0, None) and tr is not None and abs(float(prev) + float(tr)) <= 0.05)                     or (tr is None and t is not None and abs(float(prev) - float(t)) <= 0.05)
                # A stage one side numbers a step apart (an exclusion shown at the stage it was made
                # or the next) and a zero for an excluded candidate are conventions, not figures.
                shifted = any(abs(float(c['stages'].get(int(s['stage']) + d) or -1e9) - float(t or 0)) <= 0.05 for d in (-1, 1))                     or any(abs(float(x.get('total') or -1e9) - float(ct or 0)) <= 0.05 for x in a['stages'] if abs(int(x['stage']) - int(s['stage'])) == 1)
                if consistent and t is not None and ct is not None and abs(float(t) - float(ct)) > 0.5                         and float(t) != 0 and float(ct) != 0 and not shifted:
                    stage_dis.append({'name': c['name'], 'stage': s['stage'], 'ark': t, 'civgraph': ct})
                if not consistent:
                    stage_unread.append(s['stage'])
                if t is not None:
                    prev = t
    if fp_gap:
        gaps['first_preferences'] = fp_gap
    if fp_dis:
        dis['first_preferences'] = fp_dis
    if stage_dis and not stage_unread:
        dis['stage_totals'] = stage_dis
    if by_votes:
        dis['names_paired_on_votes'] = by_votes
    only_ark = [a for a, c, _ in pairs if c is None]
    if pairs and len(only_ark) * 2 > len(pairs):
        return {}, {'not_the_same_contest': {'ark': [a['name_as_printed'] for a, _, _ in pairs], 'civgraph': [c['name'] for c in civ['candidates']]}}, []
    if only_ark:
        gaps['candidates'] = [{'name': a['name_as_printed'], 'party': a.get('party_as_printed'), 'first_pref': a.get('first_pref'),
                               'elected': a.get('elected')} for a in only_ark]
    if extra:
        dis['candidates_only_in_civgraph'] = [c['name'] for c in extra]
    ark_stages = max((len(a.get('stages') or []) for a in ark.get('candidates') or []), default=0)
    if ark_stages > 1 and not civ['has_stages'] and not only_ark and not extra:
        gaps['stages'] = ark_stages
    if any(a.get('first_pref') is not None for a, c, _ in pairs if c is not None):
        compared.append('first_preferences')
    if civ['has_stages'] and any(len(a.get('stages') or []) > 1 for a, c, _ in pairs if c is not None) and not stage_unread:
        compared.append('stage_totals')
    if ark.get('elected_basis') in MARKED:
        compared.append('elected')
        civ_el = {c['name'] for c in civ['candidates'] if c['elected']}
        ark_el = {c['name'] for a, c, _ in pairs if c is not None and a.get('elected')}
        n_ark = sum(1 for a in ark.get('candidates') or [] if a.get('elected'))
        if not civ_el and ark_el:
            gaps['elected'] = sorted(ark_el)
        elif civ_el and n_ark and (civ_el - ark_el or ark_el - civ_el) and (ark.get('seats') in (None, n_ark)):
            dis['elected'] = {'ark_only': sorted(ark_el - civ_el), 'civgraph_only': sorted(civ_el - ark_el)}
    return gaps, dis, compared


BODY_DIR = {'local': 'local-government', 'assembly': 'northern-ireland-assembly', 'european': 'european-parliament',
            'westminster': 'house-of-commons-of-the-united-kingdom', 'convention': 'northern-ireland-constitutional-convention',
            'forum': 'northern-ireland-forum-for-political-dialogue'}


def match_by_candidates(ark, civ):
    """An ARK contest the first match missed: the Civgraph contest of that body and date (or year,
    where ARK gives only the year) whose candidates' surnames are mostly ARK's."""
    body = BODY_DIR.get(ark.get('body'))
    when = ark.get('date') or str(ark.get('year') or '')
    keys = {k for a in ark.get('candidates') or [] for k in ark_name_keys(a)[:1]}
    if not body or not when or not keys:
        return None
    best, score = None, 0.0
    for sf, c in civ.items():
        rel = sf[len(PREFIX):]
        if not rel.startswith(body + '/' + when):
            continue
        ck = {surname_key(x['name']) for x in c['candidates']}
        if not ck:
            continue
        sc = len(keys & ck) / max(len(keys), len(ck))
        if sc > score:
            best, score = rel, sc
    return best if score >= 0.6 else None


def main():
    ark_dir = sys.argv[1]
    out_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(REPO, 'tmp', 'scratch', 'ark-compare.json')
    mapping = {c['ark_id']: c.get('civgraph_file') for c in json.load(open(os.path.join(ark_dir, 'crosscheck.json'), encoding='utf-8'))['contests']}
    civ = load_records()
    rows, missing = [], []
    for f in sorted(glob.glob(os.path.join(ark_dir, 'structured', '*', '*', '*.json'))):
        ark = json.load(open(f, encoding='utf-8'))
        cf = mapping.get(ark.get('id')) or match_by_candidates(ark, civ)
        if not cf:
            missing.append({'ark_id': ark.get('id'), 'url': (ark.get('source') or {}).get('url')})
            continue
        c = civ.get(PREFIX + cf)
        if c is None:
            missing.append({'ark_id': ark.get('id'), 'civgraph_file': cf, 'note': 'not in the records'})
            continue
        gaps, dis, compared = compare(ark, c)
        rows.append({'ark_id': ark['id'], 'body': ark['body'], 'date': ark.get('date'), 'year': ark.get('year'),
                     'area': ark.get('area'), 'council': ark.get('council'), 'by_election': ark.get('by_election'),
                     'sourceFile': PREFIX + cf, 'election': c['election'], 'ark_url': (ark.get('source') or {}).get('url'),
                     'ark_pages': ark.get('html_pages'), 'page_title': ark.get('page_title'), 'elected_basis': ark.get('elected_basis'),
                     'compared': compared, 'candidates': len(c['candidates']),
                     'gaps': gaps, 'disagreements': dis})
    json.dump({'contests': rows, 'missing_in_civgraph': missing}, open(out_path, 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    tally = collections.Counter()
    for r in rows:
        for k in r['gaps']:
            tally['gap:' + k] += 1
        for k in r['disagreements']:
            tally['dis:' + k] += 1
        if not r['gaps'] and not r['disagreements']:
            tally['agree'] += 1
    print(f'{len(rows)} contests compared, {len(missing)} not matched; wrote {out_path}')
    for k, v in sorted(tally.items()):
        print(f'  {k:40} {v}')


if __name__ == '__main__':
    main()
