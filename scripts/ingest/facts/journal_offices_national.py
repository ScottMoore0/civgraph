"""The national offices of the Kingdom of Ireland in the journal articles on the Parliament of Ireland
(stage3-irish-parliament: the rows import_irish_parliament.py left as 'office out of scope'; and the
pre-1801 articles of the OCR stage 4, Hayton IHS 22, Kearney IHS 9 and McCracken IHS 3): who held them,
joined to the person Civgraph holds on evidence, or registered. Imported by import_journal_offices.py;
uses the Irish Parliament import's own name and citation helpers."""
import collections
import csv
import json
import os
import re

from import_irish_parliament import Citations, clean_date, fold, name_key, parse_life, person_name, precision, year

INST = 'irish-administration'
# printed office -> (office id, name or None where another spelling names it, institution, kind)
OFFICES = {
    'Lord Lieutenant of Ireland': ('lord-lieutenant-of-ireland', 'Lord Lieutenant of Ireland', INST, 'viceroy'),
    'Lord Deputy of Ireland': ('lord-deputy-of-ireland', 'Lord Deputy of Ireland', INST, 'viceroy'),
    'Lord Justice of Ireland': ('lord-justice-of-ireland', 'Lord Justice of Ireland (one of the Lords Justices governing in the viceroy\'s absence)', INST, 'viceroy'),
    'Lord justice [I]': ('lord-justice-of-ireland', None, INST, 'viceroy'),
    'Justiciar of Ireland': ('justiciar-of-ireland', 'Justiciar of Ireland', INST, 'viceroy'),
    'Lord Chancellor of Ireland': ('lord-chancellor-of-ireland', 'Lord Chancellor of Ireland', INST, 'judge'),
    'Commissioner of the great seal [I]': ('commissioner-of-the-great-seal-of-ireland', 'Commissioner of the Great Seal of Ireland', INST, 'judge'),
    'One of the keepers of the great seal [I]': ('commissioner-of-the-great-seal-of-ireland', None, INST, 'judge'),
    'Speaker of the Irish House of Lords': ('irish-lords-speaker', 'Speaker of the Irish House of Lords', 'irish-house-of-lords', 'speaker'),
    'Attorney-General for Ireland': ('attorney-general-for-ireland', 'Attorney-General for Ireland (to 1922)', INST, 'law-officer'),
    'Solicitor-General for Ireland': ('solicitor-general-for-ireland', 'Solicitor-General for Ireland (to 1922)', INST, 'law-officer'),
    'Prime Serjeant of Ireland': ('prime-serjeant-of-ireland', 'Prime Serjeant of Ireland', INST, 'law-officer'),
    'Prime Serjeant': ('prime-serjeant-of-ireland', None, INST, 'law-officer'),
    'Chancellor of the Exchequer of Ireland': ('chancellor-of-the-exchequer-of-ireland', 'Chancellor of the Exchequer of Ireland', INST, 'minister'),
    'Master of the Rolls in Ireland': ('master-of-the-rolls-in-ireland', 'Master of the Rolls in Ireland', INST, 'judge'),
    'Chief Justice of the Common Pleas (Ireland)': ('chief-justice-of-the-irish-common-pleas', 'Chief Justice of the Common Pleas for Ireland', INST, 'judge'),
    'Lord Chief Justice of the Common Pleas': ('chief-justice-of-the-irish-common-pleas', None, INST, 'judge'),
    "Lord Chief Justice of the King's Bench": ('chief-justice-of-the-irish-kings-bench', "Lord Chief Justice of the King's Bench for Ireland", INST, 'judge'),
    "Justice of the King's Bench (Ireland)": ('justice-of-the-irish-kings-bench', "Justice of the King's Bench for Ireland", INST, 'judge'),
    'Lord Chief Baron of the Irish Exchequer': ('chief-baron-of-the-irish-exchequer', 'Lord Chief Baron of the Irish Exchequer', INST, 'judge'),
    'Lord Chief Baron of the Exchequer': ('chief-baron-of-the-irish-exchequer', None, INST, 'judge'),
    'Revenue Commissioner (Ireland)': ('irish-revenue-commissioner', 'Commissioner of the Revenue (Ireland)', INST, 'commissioner'),
    'Revenue commissioner [I]': ('irish-revenue-commissioner', None, INST, 'commissioner'),
    'Chief Commissioner of the Revenue (Ireland)': ('irish-revenue-chief-commissioner', 'Chief Commissioner of the Revenue (Ireland)', INST, 'commissioner'),
    'Postmaster General of Ireland': ('postmaster-general-of-ireland', 'Postmaster General of Ireland', INST, 'official'),
    'Under-Secretary at Dublin Castle': ('under-secretary-for-ireland', 'Under-Secretary at Dublin Castle', INST, 'civil-service-head'),
    'Auditor-General of Ireland': ('auditor-general-of-ireland', 'Auditor-General of Ireland', INST, 'official'),
    'Auditor General of the Court of Exchequer': ('auditor-general-of-ireland', None, INST, 'official'),
    'Master-general of the ordnance [I]': ('master-general-of-the-ordnance-ireland', 'Master-General of the Ordnance (Ireland)', INST, 'official'),
    'Lieutenant of ordnance [I]': ('lieutenant-of-the-ordnance-ireland', 'Lieutenant of the Ordnance (Ireland)', INST, 'official'),
    'Joint vice-treasurer and paymaster-general [I]': ('vice-treasurer-of-ireland', 'Vice-Treasurer of Ireland', INST, 'official'),
    'Joint clerk of the pells [I]': ('clerk-of-the-pells-ireland', 'Clerk of the Pells (Ireland)', INST, 'official'),
    'Chief remembrancer of the exchequer [I]': ('chief-remembrancer-of-the-irish-exchequer', 'Chief Remembrancer of the Irish Exchequer', INST, 'official'),
    'Deputy-remembrancer, Court of Exchequer (Ireland)': ('deputy-remembrancer-of-the-irish-exchequer', 'Deputy Remembrancer of the Irish Exchequer', INST, 'official'),
    'Joint prothonotary of common pleas [I]': ('prothonotary-of-the-irish-common-pleas', 'Prothonotary of the Common Pleas (Ireland)', INST, 'official'),
    'Commander-in-chief [I]': ('commander-in-chief-ireland', 'Commander-in-Chief, Ireland', INST, 'official'),
    'Serjeant at Arms': ('irish-commons-serjeant-at-arms', 'Serjeant at Arms of the Irish House of Commons', 'irish-house-of-commons', 'official'),
    # the stage-4 OCR articles (Hayton IHS 22, Kearney IHS 9, McCracken IHS 3) print some offices their own way
    'Attorney General for Ireland': ('attorney-general-for-ireland', None, INST, 'law-officer'),
    'Solicitor General for Ireland': ('solicitor-general-for-ireland', None, INST, 'law-officer'),
    'Commissioner of the Revenue (Irish revenue board)': ('irish-revenue-commissioner', None, INST, 'commissioner'),
    'Master-General of the Ordnance': ('master-general-of-the-ordnance-ireland', None, INST, 'official'),
    'Secretary of State (Ireland)': ('secretary-of-state-ireland', 'Principal Secretary of State for Ireland', INST, 'official'),
    'Quarter-Master-General (Ireland)': ('quartermaster-general-ireland', 'Quartermaster-General (Ireland)', INST, 'official'),
    'Surveyor-General': ('surveyor-general-of-ireland', 'Surveyor-General of Ireland', INST, 'official'),
    'Teller of the Exchequer': ('teller-of-the-irish-exchequer', 'Teller of the Exchequer (Ireland)', INST, 'official'),
    'Deputy Vice-Treasurer': ('deputy-vice-treasurer-of-ireland', 'Deputy Vice-Treasurer of Ireland', INST, 'official'),
    'Member of the Irish Privy Council': ('irish-privy-counsellor', 'Privy Counsellor (Ireland)', 'irish-privy-council', 'member'),
    'Privy councillor [I]': ('irish-privy-counsellor', 'Privy Counsellor (Ireland)', 'irish-privy-council', 'member'),
    'Privy Councillor of Ireland': ('irish-privy-counsellor', 'Privy Counsellor (Ireland)', 'irish-privy-council', 'member'),
    'Member of the Privy Council of Ireland': ('irish-privy-counsellor', 'Privy Counsellor (Ireland)', 'irish-privy-council', 'member'),
}
OUT_OF_SCOPE = [
    (r'^(Arch)?[Bb]ishop of ', 'a see: the Church, not a national office'),
    (r'^Summoned by special writ', 'a summons to the Parliament of 1310: a membership, not an office (left for a Parliament-of-1310 import)'),
    (r'Dundalk|Dunleer|^Governor of|^County governor|Vice-admiral of Connacht', 'a local office'),
    (r'^MP\b', 'a seat whose constituency is not stated or outside Ireland: left by the members import'),
    (r'\[GB\]|Envoy', 'an office outside Ireland'),
    (r'^Provost of Trinity', 'a college office'),
    (r'Burgomaster|Burgess|High Sheriff|Recorder of', 'a local office'),
    (r'^(?:Lord )?Chief Justice \(Ireland\)', 'the court is not stated'),
    (r'Lord Treasurer|Secretary of State \((?:Southern|Northern)|Scotland|Great Britain|Captain-General', 'an office outside Ireland'),
    (r'^Commissioner to remodel', 'an ad hoc commission, not an office'),
    (r'^Leader of', 'a leadership, not an office'),
    (r'^Chairman', 'a committee chair (left for later, owner 4 Dec)'),
    (r'^Primate|^Archbishop', 'a see: the Church, not a national office'),
    (r'^Secretary to the Lord Lieutenant|^Chief Secretary|^Speaker of the Irish House of Commons', 'a Chief Secretary or Speaker row: matched by hand (s4_preunion.py)'),
    (r'^Registrar', 'a court office (registrar), not a national office'),
]
KINDS = {'viceroy': 'Viceroy', 'judge': 'Judge', 'official': 'Official'}


def ended_of(value):
    v = (value or '').strip().lower()
    return {'died': 'died', 'resigned': 'resigned', 'dismissed': 'dismissed'}.get(v)


SPELLING = {'ormonde': 'ormond', 'townsend': 'townshend', 'capell': 'capel', 'sydney': 'sidney', 'wych': 'wyche', 'clanbrassill': 'clanbrassil'}
PREFIX = re.compile(r'^(?:Lord Chancellor|Lord Chief Baron|Primate|Chief Baron|Speaker)\s+(?=[A-Z])')
# one man printed two ways where the article itself says so (the extraction's note records the article's identification)
SAME_MAN = [(('s0021121400013675.pdf', 'Earl of Shannon'), ('1750-0206.12534.pdf', 'Henry Boyle'),
             'the article names the Earl of Shannon as Henry Boyle, Lord Justice with the Primate and Ponsonby'),
            (('s0021121400024901.pdf', 'Archbishop Lindsay of Armagh'), ('j.1750-0206.1995.tb00217.x.pdf', 'Thomas Lindsay, Primate of Armagh'),
             'the Archbishop of Armagh a Lord Justice in 1714 in both articles'),
            (('s0021121400024901.pdf', 'Archbishop Vesey of Tuam'), ('j.1750-0206.1995.tb00217.x.pdf', 'John Vesey, Archbishop of Tuam'),
             'the Archbishop of Tuam a Lord Justice in 1714 in both articles'),
            (('s0021121400016825.pdf', 'Hely Hutchinson'), ('s0021121400013675.pdf', 'John Hely-Hutchinson'),
             'Prime Serjeant: appointed December 1761 in one article, in post May 1769 in the other'),
            (('s0021121400026328.pdf', 'John Hely-Hutchinson'), ('s0021121400013675.pdf', 'John Hely-Hutchinson'),
             'Prime Serjeant: appointed December 1761 in one article, in post 1769 in the other')]

# a man the evidence cannot settle, held for the owner with the reason (fname, name as printed) -> why
HOLD_MAN = {('j.1750-0206.1991.tb00255.x.pdf', 'Lord Sydney'):
            'may be Henry, Viscount Sidney (Lord Lieutenant 1692 to July 1693, another article); this article has him in post in 1695'}


def spell(text):
    return ' '.join(SPELLING.get(w, w) for w in fold(text).lower().replace('-', '').split())


TITLE_RE = re.compile(r'^(?:the\s+)?(?:\d+\w*\s+)?(duke|earl|marquess|marquis|viscount|lord|baron)\s+(?:of\s+)?([A-Za-z\'-]+)', re.I)


def title_key(display):
    m = TITLE_RE.match(fold(display).strip())
    if not m:
        return None
    return SPELLING.get(m.group(2).lower(), m.group(2).lower())


def words(display):
    return {SPELLING.get(w, w) for w in re.findall(r'[a-z]+', fold(display).lower())}


class M:
    """One man as one article names him for national offices."""
    def __init__(self, fname, printed):
        self.fname, self.printed = fname, printed
        disp, self.born, self.died = parse_life(person_name(printed))
        self.display = PREFIX.sub('', re.sub(r'\s+', ' ', re.sub(r'\s*\([^)]*\)', '', disp)).strip(' ,') or disp)
        self.key = name_key(spell(fold(self.display))) if not TITLE_RE.match(fold(self.display)) else None
        self.surname = (re.findall(r'[a-z]+', spell(fold(self.display).lower())) or [''])[-1]
        self.title = title_key(self.display)
        self.rows = []   # (office spec, row, citation)
        self.link = None  # (personId, evidence)
        self.group = None


def build(staging_dir, w38_tenures, noncand, cites_catalogue=None, known_names=None, extra_rows=None):
    """-> dict: mentions, groups (lists of mentions of one man), joins, skipped, held.
    known_names: {(first, surname) key: [(personId, display, first year, last year)]} of the persons Civgraph
    holds outside the Parliament import (candidates), to hold back a man who may be one of them."""
    facts = {r['fact_id']: r for r in csv.DictReader(open(os.path.join(staging_dir, 'facts.csv'), encoding='utf-8'))}
    unmapped = [r for r in csv.DictReader(open(os.path.join(staging_dir, 'import-report', 'unmapped.csv'), encoding='utf-8'))
                if r['why'].startswith('office out of scope')]
    for r in extra_rows or []:   # rows of other extractions, already in this shape (s4_preunion.adapt)
        facts[r['fact_id']] = r
        unmapped.append({'fact_id': r['fact_id'], 'why': 'stage 4'})
    cites = Citations(cites_catalogue)
    # the persons the Irish Parliament import joined each article's printed name to
    printed_pid = {}
    for t in w38_tenures:
        for c in t['citations']:
            f = facts.get(c.get('fact') or '')
            if f and f.get('person'):
                printed_pid.setdefault((f['fname'], f['person'].strip()), set()).add(t['personId'])
    registered = {p['personId']: p for p in noncand}
    by_key = collections.defaultdict(list)
    for p in noncand:
        for alias in p.get('aliases') or [p['displayName']]:
            k = name_key(spell(fold(alias)))
            if k and p not in by_key[k]:
                by_key[k].append(p)
    skipped, mentions = [], {}
    for u in unmapped:
        r = facts[u['fact_id']]
        office = (r['office'] or '').strip()
        spec = OFFICES.get(office)
        if not spec:
            why = next((w for pat, w in OUT_OF_SCOPE if re.search(pat, office)), 'not a national office of Ireland')
            skipped.append({**u, 'why_here': why})
            continue
        if r['confidence'] == 'low':
            skipped.append({**u, 'why_here': 'low confidence'})
            continue
        if not (r['start'] or r['end'] or r['in_post']):
            skipped.append({**u, 'why_here': 'no date'})
            continue
        if re.search(r'\band\b', r['person']) and not re.search(r'\band\b', person_name(r['person']).split(',')[-1] if ',' in r['person'] else ''):
            if re.match(r'^(Duke|Earl|Lord|Viscount|Marquess).* and (Duke|Earl|Lord|Viscount|Marquess|Sir)\b', r['person']):
                skipped.append({**u, 'why_here': 'two men in one row'})
                continue
        k = (r['fname'], r['person'].strip())
        m = mentions.setdefault(k, M(*k))
        m.rows.append((spec, r, cites.article(r)))
    ms = list(mentions.values())
    # 1. the same article's printed name, already joined to a person by the members import
    for m in ms:
        pids = printed_pid.get((m.fname, m.printed))
        if pids and len(pids) == 1:
            pid = next(iter(pids))
            m.link = (pid, f'the same article names him as a member or office-holder the Irish Parliament import joined to person {pid} ({registered.get(pid, {}).get("displayName", "")})')
    # 2. name and life years agreeing with one registered person
    for m in ms:
        if m.link or not m.key or not (m.born or m.died):
            continue
        hits = {p['personId']: p for p in by_key.get(m.key, []) if (p.get('born') or p.get('died'))
                and (not m.born or not p.get('born') or abs(int(p['born']) - int(m.born)) <= 1)
                and (not m.died or not p.get('died') or abs(int(p['died']) - int(m.died)) <= 1)}
        if len(hits) == 1:
            p = next(iter(hits.values()))
            m.link = (p['personId'], f'name and life years ({m.born or "?"}-{m.died or "?"}) agree with person {p["personId"]} ({p["displayName"]}, {p.get("born", "?")}-{p.get("died", "?")})')
    # 2b. the only person Civgraph registers under exactly this name (a numbered title, or active within
    #     fifteen years of the office), when no other person shares the name
    years_of_pid = collections.defaultdict(list)
    for t in w38_tenures:
        for d in (t['start'], t.get('startBy'), t['end']):
            if year(d):
                years_of_pid[t['personId']].append(year(d))
    by_display = collections.defaultdict(set)
    for p in noncand:
        for alias in set(p.get('aliases') or []) | {p['displayName']}:
            by_display[spell(fold(alias).lower()).strip()].add(p['personId'])
    for m in ms:
        if m.link or not m.key:
            continue
        exact = by_display.get(spell(fold(m.display).lower()).strip(), set())
        same_key = {p['personId'] for p in by_key.get(m.key, [])}
        numbered = re.search(r'\b\d+(st|nd|rd|th) (bt|baronet|baron|viscount|earl|marquess|duke)\b', fold(m.display).lower())
        if len(exact) != 1 or (same_key - exact and not numbered):
            continue
        pid = next(iter(exact))
        p = registered[pid]
        ys = [y for spec, r, _ in m.rows for y in (year(clean_date(r['start'])), year(clean_date(r['end'])), year(clean_date(r['in_post']))) if y]
        theirs = years_of_pid.get(pid, [])
        near = ys and theirs and min(ys) - 15 <= max(theirs) and min(theirs) - 15 <= max(ys)
        if numbered or near:
            m.link = (pid, f'the only person Civgraph registers as {p["displayName"]} (person {pid}, '
                           + ('the same numbered title' if numbered else f'in the Irish Parliament {min(theirs)}-{max(theirs)}') + ')')
    # 3. join mentions of one man: one office in years that touch, or the same article naming him by title and surname,
    #    or the name and life years; never two mentions linked to different persons
    parent = {id(m): id(m) for m in ms}
    byid = {id(m): m for m in ms}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def group_link(root):
        return next((byid[x].link for x in parent if find(x) == root and byid[x].link), None)

    def span(m, oid):
        ys = []
        for spec, r, _ in m.rows:
            if spec[0] == oid:
                ys += [y for y in (year(clean_date(r['start'])), year(clean_date(r['end'])), year(clean_date(r['in_post']))) if y]
        return (min(ys), max(ys)) if ys else None

    def same_name(a, b):
        if a.key and b.key:
            return a.key == b.key
        if a.title and b.title:
            return a.title == b.title
        t, other = (a, b) if a.title else (b, a)
        return bool(t.title) and t.title in words(other.display)

    def life_ok(a, b):
        for x, y in ((a.born, b.born), (a.died, b.died)):
            if x and y and abs(int(x) - int(y)) > 1:
                return False
        return True

    joins = []

    def join(a, b, why):
        ra, rb = find(id(a)), find(id(b))
        if ra == rb:
            return
        la, lb = group_link(ra), group_link(rb)
        if la and lb and la[0] != lb[0]:
            return
        parent[max(ra, rb)] = min(ra, rb)
        joins.append((a, b, why))

    for i, a in enumerate(ms):
        for b in ms[i + 1:]:
            if not life_ok(a, b):
                continue
            if a.fname == b.fname and (a.title or b.title) and not (a.title and b.title):
                t, o = (a, b) if a.title else (b, a)
                if o.surname == t.title or t.title in words(o.display):
                    join(a, b, 'the same article names him by his title and by his name')
                    continue
            if not same_name(a, b):
                continue
            if a.key and a.key == b.key and (a.born or a.died) and (b.born or b.died):
                join(a, b, 'name and life years')
                continue
            for oid in sorted({s[0] for s, _, _ in a.rows} & {s[0] for s, _, _ in b.rows}):
                sa, sb = span(a, oid), span(b, oid)
                if sa and sb and sa[0] - 1 <= sb[1] and sb[0] - 1 <= sa[1]:
                    join(a, b, f'the same office ({oid}) in the same years')
                    break
    # the same name (forename and surname) in offices of one kind within ten years, no life years against it
    for i, a in enumerate(ms):
        for b in ms[i + 1:]:
            if not (a.key and a.key == b.key and life_ok(a, b)) or find(id(a)) == find(id(b)):
                continue
            close = [(sa[3], ra, rb) for sa, ra, _ in a.rows for sb, rb, _ in b.rows if sa[3] == sb[3]]
            for kind, ra, rb in close:
                ya = [y for y in (year(clean_date(ra['start'])), year(clean_date(ra['end'])), year(clean_date(ra['in_post']))) if y]
                yb = [y for y in (year(clean_date(rb['start'])), year(clean_date(rb['end'])), year(clean_date(rb['in_post']))) if y]
                if ya and yb and min(abs(x - y) for x in ya for y in yb) <= 10:
                    join(a, b, f'the same name in offices of one kind ({kind}) within ten years')
                    break
    for (ka, kb, why) in SAME_MAN:
        if ka in mentions and kb in mentions:
            join(mentions[ka], mentions[kb], why)
    groups = collections.defaultdict(list)
    for m in ms:
        groups[find(id(m))].append(m)
    # 4. a man no evidence joins to a person, whose name a person Civgraph holds bears in overlapping years: held
    held, out = [], []
    for g in groups.values():
        link = next((m.link for m in g if m.link), None)
        if link:
            out.append(g)
            continue
        ys = [y for m in g for spec, r, _ in m.rows for y in (year(clean_date(r['start'])), year(clean_date(r['end'])), year(clean_date(r['in_post']))) if y]
        y0, y1 = (min(ys), max(ys)) if ys else (None, None)
        keys = {m.key for m in g if m.key}
        clash = [HOLD_MAN[(m.fname, m.printed.strip())] for m in g if (m.fname, m.printed.strip()) in HOLD_MAN]
        if all(not m.title and len(re.findall(r'[a-z]+', fold(m.display))) < 2 for m in g):
            sur = {m.surname for m in g}
            clash.append('printed by surname only' + ''.join(
                '; persons Civgraph holds with the surname: ' + ', '.join(f"{p['personId']} {p['displayName']}" for p in ps[:8])
                for ps in [sorted({p['personId']: p for k, v in by_key.items() if k[1] in sur for p in v}.values(), key=lambda p: p['personId'])] if ps))
        for k in keys:
            for p in by_key.get(k, []):
                clash.append(f"{p['personId']} {p['displayName']} ({p.get('born', '?')}-{p.get('died', '?')}; {', '.join(p.get('basis') or [])[:80]})")
            for pid, disp, f, l in (known_names or {}).get(k, []):
                if y0 and f and l and f - 40 <= y1 and y0 <= l + 5:
                    clash.append(f'{pid} {disp} (candidate {f}-{l})')
        if clash:
            held.append((g, sorted(set(clash))))
        else:
            out.append(g)
    return {'mentions': ms, 'groups': out, 'joins': joins, 'skipped': skipped, 'held': held, 'facts': facts}


def before(a, b):
    """a is earlier than b at the precision both carry ('1713' is not before '1713-05')."""
    n = min(len(a), len(b))
    return a[:n] < b[:n]


def tenures_of(group, pid):
    """Rows of one person -> tenures, per office: rows with the same years from different articles merge; a
    row of a day he was in post joins the tenure it falls in (or one no source ends that began before it); an
    end with no start closes the open tenure before it."""
    by_office = collections.defaultdict(list)
    for m in group:
        for spec, r, cit in m.rows:
            by_office[spec[0]].append((spec, r, cit))
    out = []
    for oid, rows in by_office.items():
        items = []
        for spec, r, cit in rows:
            s, e, ip = clean_date(r['start']), clean_date(r['end']), clean_date(r['in_post'])
            items.append({'s': s, 'e': e, 'ip': ip, 'ip0': ip, 'began': r['began'], 'ended': ended_of(r['ended']), 'cits': [cit]})
        merged = []
        for it in sorted(items, key=lambda x: (x['s'] or x['ip'] or x['e'] or '')):
            hit = None
            for t in merged:
                ys = (year(it['s']), year(it['e']))
                ts = (year(t['s']), year(t['e']))
                if it['s'] and t['s'] and ys == ts:
                    hit = t
                elif it['s'] and t['s'] and ys[0] == ts[0] and (not it['e'] or not t['e']):
                    hit = t   # the same appointment, one article giving no end
                elif it['s'] and not t['s'] and t['ip'] and not t['e'] and year(t['ip']) == ys[0]:
                    hit = t   # in post the year he was appointed
                elif not it['s'] and not it['ip'] and it['e'] and t['e'] and year(it['e']) == year(t['e']):
                    hit = t   # the same end, given more or less exactly
                elif not it['s'] and not t['s'] and it['ip'] and t['ip'] and year(it['ip']) == year(t['ip']):
                    hit = t   # in post the same year
                elif not it['s'] and not it['ip'] and it['e'] and not t['s'] and t['ip'] and not t['e'] and not before(it['e'], t['ip']):
                    hit = t   # an end after the days he was seen in post
                elif not it['s'] and it['ip'] and t['s'] and year(t['s']) <= year(it['ip']) <= (year(t['e']) or 9999):
                    hit = t   # seen in post within a tenure, or after an appointment no source ends
                elif not it['s'] and not it['ip'] and it['e'] and t['s'] and not t['e'] and not before(it['e'], t['s']):
                    hit = t   # an end with no start, after an appointment no source ends: its end
                elif not it['s'] and not t['s'] and it['ip'] and it['ip'] == t['ip']:
                    hit = t
                if hit:
                    break
            if not hit:
                merged.append(it)
                continue
            for f in ('s', 'e'):
                if it[f] and (not hit[f] or (year(it[f]) == year(hit[f]) and len(it[f]) > len(hit[f]))):
                    hit[f] = it[f]
            if it['ip'] and (not hit['ip'] or it['ip'] > hit['ip']):
                hit['ip'] = it['ip']
            if it['ip0'] and (not hit['ip0'] or it['ip0'] < hit['ip0']):
                hit['ip0'] = it['ip0']
            hit['ended'] = hit['ended'] or it['ended']
            hit['began'] = hit['began'] or it['began']
            hit['cits'] += [c for c in it['cits'] if c not in hit['cits']]
        for t in merged:
            start, end = t['s'], t['e']
            start_by = None if start else t['ip0'] or None
            if not start and not start_by and not end:
                continue
            if end and (start or start_by) and before(end, start or start_by):
                end = None  # an end before the start, or before a day he was in post, is not his end
            still = t['ip'] if (t['ip'] and not end and before(start or start_by or '0', t['ip'])) else None
            row = {'id': None, 'personId': pid, 'officeId': oid, 'start': start, 'startPrecision': precision(start), 'end': end,
                   'endPrecision': precision(end), 'began': 'appointed' if start else None, 'ended': t['ended'] if end else None,
                   'citations': t['cits']}
            if start_by:
                row['startBy'] = start_by
            if still:
                row['stillInPostOn'] = still
            out.append(row)
    return join_overlapping(out)


def join_overlapping(rows):
    """Two tenures of one office whose dated spans share more than a day are one appointment the articles date
    differently: one tenure, every citation kept, the earliest start and the latest end, and a note of both."""
    def bounds(t):
        a = t['start'] or t.get('startBy')
        b = t['end'] or t.get('stillInPostOn') or a
        return a, b
    out = []
    for t in sorted(rows, key=lambda t: (t['officeId'], t['start'] or t.get('startBy') or t['end'] or '')):
        prev = out[-1] if out and out[-1]['officeId'] == t['officeId'] else None
        if prev and prev['end'] and t['end'] and (prev['start'] or prev.get('startBy')) and (t['start'] or t.get('startBy')):
            (pa, pb), (ta, tb) = bounds(prev), bounds(t)
            if before(ta, pb) and year(ta) != year(pb):
                notes = []
                if prev['start'] and t['start'] and prev['start'] != t['start']:
                    notes.append(f"the articles give {prev['start']} and {t['start']} for the start")
                if not prev['start'] and t['start']:   # a dated appointment, and a day he was in post before it
                    if prev.get('startBy') and before(prev['startBy'], t['start']) and year(prev['startBy']) != year(t['start']):
                        notes.append(f"one article has him in post by {prev['startBy']}")
                    prev.pop('startBy', None)
                    prev.update({'start': t['start'], 'startPrecision': t['startPrecision'], 'began': t['began']})
                if prev['end'] != t['end']:
                    notes.append(f"{prev['end']} and {t['end']} for the end" if notes else f"the articles give {prev['end']} and {t['end']} for the end")
                end = max(prev['end'], t['end'], key=lambda d: (d[:4], len(d)))
                prev.update({'end': end, 'endPrecision': precision(end)})
                prev['citations'] += [c for c in t['citations'] if c not in prev['citations']]
                if notes:
                    note = '; '.join(notes) + '.'
                    prev['note'] = note[0].upper() + note[1:]
                continue
        out.append(t)
    return out
