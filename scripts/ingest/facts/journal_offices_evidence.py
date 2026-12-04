"""Person evidence for import_journal_offices.py, from a records build (read only): who a candidate id is,
which Oireachtas or Assembly seats the person won and with which party, and which offices Civgraph already
holds for the id; and the matcher that decides whether a stage-3 group of the Irish political data
yearbooks names one person clearly (the owner's rule of 4 Dec 2026: several candidate ids are never
imported without the owner's decision)."""
import collections
import glob
import json
import os
import re
import runpy
import unicodedata
from pathlib import Path

open_sqlite_handle = runpy.run_path(str(Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']


def fold(text):
    text = unicodedata.normalize('NFKD', text or '')
    text = ''.join(c for c in text if not unicodedata.combining(c))
    return text.replace('’', "'").replace('‘', "'").lower().strip()


PARTY_ABBR = {
    'ff': 'fianna fail', 'fianna fail': 'fianna fail', 'fg': 'fine gael', 'fine gael': 'fine gael',
    'lab': 'labour', 'labour': 'labour', 'pd': 'progressive democrats', 'pds': 'progressive democrats',
    'progressive democrats': 'progressive democrats', 'dl': 'democratic left', 'democratic left': 'democratic left',
    'dup': 'democratic unionist', 'sf': 'sinn fein', 'uup': 'ulster unionist', 'sdlp': 'social democratic and labour',
    'ind': 'independent', 'con': 'conservative', 'conservative': 'conservative', 'green': 'green',
}


def party_key(label):
    s = re.sub(r'[^a-z ]', '', fold(label)).strip()
    return PARTY_ABBR.get(s, s)


class Records:
    """The persons of a records build, with the tenures and registered non-candidates of a checkout.
    exclude_tenure_files: tenure files this import writes itself (not evidence for its own matching), except
    keep_ids: the tenures of other files it moved there (evidence as they were before the move)."""

    def __init__(self, path, repo, exclude_tenure_files=(), keep_ids=frozenset()):
        self.con = open_sqlite_handle(path, read_only=True)
        self._persons = {}
        self._names = None
        self.tenures = collections.defaultdict(list)
        for f in sorted(glob.glob(os.path.join(repo, 'data', 'offices', 'tenures', '*.json'))):
            excluded = os.path.basename(f) in exclude_tenure_files
            for t in json.load(open(f, encoding='utf-8'))['tenures']:
                if excluded and t['id'] not in keep_ids:
                    continue
                self.tenures[t['personId']].append((t['officeId'], t['start'] or t.get('startBy') or '', t['end'] or '', os.path.basename(f), t['id']))
        self.noncand = {p['personId']: p for p in json.load(open(os.path.join(repo, 'data', 'elections', 'persons', 'non-candidate-persons.json'), encoding='utf-8'))['persons']}

    def use_tenures(self, tenures, source):
        """Hold these tenures (the moved ones, as this import writes them) in place of any of the same id."""
        ids = {t['id'] for t in tenures}
        for pid in list(self.tenures):
            self.tenures[pid] = [x for x in self.tenures[pid] if x[4] not in ids]
        for t in tenures:
            self.tenures[t['personId']].append((t['officeId'], t['start'] or t.get('startBy') or '', t['end'] or '', source, t['id']))

    def person(self, pid):
        pid = str(pid)
        if pid in self._persons:
            return self._persons[pid]
        row = self.con.execute('select display_name, first_year, last_year, meta from persons where person_id=?', (pid,)).fetchone()
        info = None
        if row:
            meta = json.loads(row[3]) if row[3] else {}
            cands = self.con.execute(
                'select e.body_slug, e.date, c.party_label, c.elected, c.name_as_printed from candidacies c join r_elections e on e.key=c.election_key '
                'where c.person_id=? order by e.date', (pid,)).fetchall()
            info = {'id': pid, 'name': row[0], 'first': row[1], 'last': row[2],
                    'official': meta.get('officialPersonIds') or [], 'cands': cands, 'noncand': False}
        elif pid in self.noncand:
            p = self.noncand[pid]
            info = {'id': pid, 'name': p['displayName'], 'first': None, 'last': None, 'official': p.get('officialPersonIds') or [],
                    'cands': [], 'noncand': True, 'basis': p.get('basis')}
        self._persons[pid] = info
        return info

    def names(self):
        """surname -> person ids (every name a person is printed under, and the registered non-candidates)."""
        if self._names is None:
            self._names = collections.defaultdict(set)
            for name, pid in self.con.execute('select name, person_id from person_names'):
                toks = re.findall(r"[a-z']+", fold(name))
                if toks:
                    self._names[toks[-1].strip("'")].add(str(pid))
            for pid, p in self.noncand.items():
                toks = re.findall(r"[a-z']+", fold(p['displayName']))
                if toks:
                    self._names[toks[-1].strip("'")].add(pid)
        return self._names

    def summary(self, pid, bodies=('dail-eireann', 'seanad-eireann')):
        p = self.person(pid)
        if not p:
            return f'{pid}: not a person Civgraph holds'
        bits = []
        if p['noncand']:
            bits.append('registered non-candidate (basis ' + ', '.join(p.get('basis') or []) + ')')
        by_body = collections.defaultdict(list)
        for b, d, party, el, _ in p['cands']:
            by_body[b].append((d[:4], party, el))
        for b, rows in by_body.items():
            won = [y for y, _, el in rows if el]
            parties = sorted({party for _, party, _ in rows if party})
            short = b.replace('-eireann', '').replace('ireland-', 'ie-')
            bits.append(f"{short} {len(rows)} cand." + (f" (won {','.join(won[:12])}{'...' if len(won) > 12 else ''})" if won else ' (never won)')
                        + (f" [{'/'.join(parties)[:40]}]" if parties else ''))
        oir = [o for o in p['official'] if o.startswith('oireachtas:')]
        if oir:
            bits.append('Oireachtas member ' + ', '.join(o.split(':', 1)[1] for o in oir))
        offs = self.tenures.get(pid, [])
        if offs:
            bits.append('holds ' + '; '.join(f'{o} {s[:7]}-{e[:7]}' for o, s, e, _, _ in offs[:6]) + ('...' if len(offs) > 6 else ''))
        return f"{pid} {p['name']} ({p['first'] or '?'}-{p['last'] or '?'}): " + ' | '.join(bits)

    def member_in(self, pid, y0, y1, party=None, bodies=('dail-eireann', 'seanad-eireann')):
        """(member, party agrees): a seat won in an election up to five years before the period and not after
        it, or a government office Civgraph holds in the period. The party agrees when any candidacy within
        five years of the period carries it (a party switcher stays matched)."""
        p = self.person(pid)
        if not p:
            return False, False
        won = [int(d[:4]) for b, d, pl, el, _ in p['cands'] if el and b in bodies and y0 - 5 <= int(d[:4]) <= y1]
        member = bool(won)
        if not member:
            for o, s, e, _, _ in self.tenures.get(pid, []):
                if o.startswith(('ie-', 'taoiseach', 'tanaiste', 'seanad-')) and s and int(s[:4]) <= y1 and (not e or int(e[:4]) >= y0):
                    member = True
        if party is None:
            return member, True
        near = {party_key(pl) for b, d, pl, el, _ in p['cands'] if pl and y0 - 5 <= int(d[:4]) <= y1 + 5}
        want = party_key(party)
        return member, (not near or any(want == k or want in k for k in near))


# ---------------------------------------------------------------- the stage-3 group matcher
NICK = {'william': {'willie', 'bill', 'liam'}, 'liam': {'william'}, 'daniel': {'dan', 'danny'}, 'dan': {'danny', 'daniel'},
        'danny': {'dan', 'daniel'}, 'robert': {'bobby', 'bob'}, 'bobby': {'robert'}, 'patrick': {'pat', 'paddy'},
        'pat': {'patrick', 'paddy'}, 'james': {'jim', 'jimmy'}, 'jim': {'james'}, 'thomas': {'tom', 'tommy'}, 'tom': {'thomas'},
        'tommy': {'thomas', 'tom'}, 'edward': {'ned', 'ted', 'eddie'}, 'ned': {'edward'}, 'ted': {'edward'}, 'charles': {'charlie'},
        'charlie': {'charles'}, 'gerard': {'gerry', 'ger'}, 'gerry': {'gerard'}, 'ger': {'gerard', 'gerry'}, 'michael': {'mick', 'mike'},
        'allan': {'alan'}, 'alan': {'allan'}, 'pascal': {'paschal'}, 'paschal': {'pascal'}, 'joseph': {'joe'}, 'joe': {'joseph'},
        'elizabeth': {'liz'}, 'liz': {'elizabeth'}, 'marjorie': {'mo'}, 'mo': {'marjorie'}, 'anthony': {'tony'}, 'tony': {'anthony'},
        'seamus': {'james'}, 'sean': {'john'}, 'eoghan': {'owen'}, 'toddy': {'timothy'}, 'desmond': {'des', 'dessie'},
        'des': {'desmond'}, 'dessie': {'desmond'}}


def name_tokens(name):
    s = re.sub(r'\([^)]*\)', ' ', fold(name))
    s = re.sub(r'\b(sir|dr|the|cope)\b', ' ', s)
    return [t.strip("'") for t in re.findall(r"[a-z'-]+", s) if t.strip("'")]


def compatible(a, b):
    a, b = a.replace('-', ''), b.replace('-', '')
    return a == b or b in NICK.get(a, set()) or a in NICK.get(b, set())


def fact_years(facts):
    ys = []
    for f in facts:
        for k in ('start', 'end', 'as_at'):
            m = re.match(r'^(\d{4})', f.get(k) or '')
            if m:
                ys.append(int(m.group(1)))
    return (min(ys), max(ys)) if ys else (None, None)


def resolve(rec, group, facts, scope):
    """-> (verdict, person id or None, candidate ids, evidence lines). verdict 'clear...' imports; any other
    verdict goes to the owner's list. Stage 3 listing more than one candidate id is never clear."""
    y0, y1 = fact_years(facts)
    y0, y1 = y0 or 1900, y1 or 2030
    listed = [p for p in group['civgraph_person'].split(';') if p]
    bodies = (('northern-ireland-assembly',) if scope == 'ni' else ('ireland-president',) if 'president-of-ireland' in group['office_key']
              else ('dail-eireann', 'seanad-eireann'))
    party = group['party'] or None
    if party and party_key(party) == 'independent':
        party = None
    cands, how = list(listed), 'stage-3 matcher'
    single_fails = bool(listed) and not any(all(rec.member_in(x, y0, y1, party, bodies)) for x in listed)
    if not listed or single_fails:
        toks = name_tokens(group['person'])
        if len(toks) >= 2:
            for pid in sorted(rec.names().get(toks[-1], ())):
                p = rec.person(pid)
                if p and name_tokens(p['name']) and compatible(name_tokens(p['name'])[0], toks[0]) and pid not in cands:
                    cands.append(pid)
            how = 'surname and forename (variants) lookup' + (' (the stage-3 id fails the check)' if single_fails else '')
    evidence, good = [], []
    for pid in cands:
        held_office = scope == 'party' and any(o.split('-')[0] in group['office_key'] for o, *_ in rec.tenures.get(pid, []))
        if (scope == 'ni' and group['office_key'].startswith('secretary-of-state')) or held_office:
            member, party_ok = rec.person(pid) is not None, True
        else:
            member, party_ok = rec.member_in(pid, y0, y1, party, bodies)
        evidence.append(('MEMBER ' if member else 'no seat in period ') + ('' if party_ok else '(party differs) ') + rec.summary(pid, bodies))
        if member and party_ok:
            good.append(pid)
    if len(listed) > 1:
        verdict = 'unclear: several candidate ids (stage 3)'
    elif not cands:
        verdict = 'no person: none found'
    elif len(good) == 1 and (len(cands) == 1 or how != 'stage-3 matcher') and not (single_fails and good == listed):
        verdict = 'clear' if listed else ('clear by name variant' if len(cands) == 1 else 'clear: one of the namesakes sat in the period')
    elif not good:
        verdict = 'unclear: no candidate sat in the period with that party'
    else:
        verdict = 'unclear: several namesakes sat in the period'
    pid = good[0] if verdict.startswith('clear') else None
    return verdict, pid, cands, good, how, evidence
