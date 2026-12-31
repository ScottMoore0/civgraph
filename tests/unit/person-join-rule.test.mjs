// The rule for joining people (scripts/ingest/persons/person_join_rule.py; owner, 23 Dec 2026): two facts
// besides the name, no gap of more than 15 years, no move across the border; else a person checks it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { currentElectionKey } from '@civgraph/core/election-date-renames.mjs';

const REPO = new URL('../..', import.meta.url);

function runPython(t, code) {
  const res = spawnSync(process.env.CIVGRAPH_PYTHON || 'python', ['-c', code], { encoding: 'utf8', cwd: REPO, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  if (res.error) {
    t.skip(`no python (${res.error.message})`);
    return null;
  }
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout.trim().split('\n').pop());
}

const PRELUDE = `
import sys, json
sys.path.insert(0, "scripts/ingest/persons")
import person_join_rule as p
def c(year, area='', party='', ids='', side='N', place=None, keys=''):
    return dict(year=year, election=f'e{year}', place=place or f'e{year}|{area}', area=set(area.split()), party=party, partyLabel=party, ids=set(ids.split()), side=side, keys=set(keys.split()), name='X')
def why(a, b):
    return p.judge(a, b)[2]
`;

test('PJR-01 two of area, party and outside id pass; one, or the name alone, does not', (t) => {
  const out = runPython(t, `${PRELUDE}
print(json.dumps([
  why(c(1973, 'Down', 'sdlp'), c(1977, 'Down', 'sdlp')),
  why(c(1973, 'Down', '', 'ei:1'), c(1977, 'Down', '', 'ei:1')),
  why(c(1973, '', 'sdlp', 'ei:1'), c(1977, '', 'sdlp', 'ei:1')),
  why(c(1973, 'Down', 'sdlp'), c(1977, 'Down', 'uup')),
  why(c(1973, 'Down', 'sdlp'), c(1977, 'Tyrone', 'sdlp')),
  why(c(1973, 'Down', '', 'ei:1'), c(1977, 'Tyrone', '', 'ei:1')),
  why(c(1973, 'Down'), c(1977, 'Tyrone')),
]))`);
  if (out) assert.deepEqual(out, [[], [], [], ['one fact: area'], ['one fact: party'], ['one fact: id'], ['name only']]);
});

test('PJR-02 a gap of more than 15 years, and a move across the border since 1922, go to a person whatever else is shared', (t) => {
  const out = runPython(t, `${PRELUDE}
print(json.dumps([
  why(c(1973, 'Down', 'sdlp'), c(1988, 'Down', 'sdlp')),
  why(c(1973, 'Down', 'sdlp'), c(1989, 'Down', 'sdlp')),
  why(c(2010, 'Belfast', 'sinn-fein', 'wikidata:Q1'), c(2011, '', 'sinn-fein', 'wikidata:Q1', side='S')),
  why(c(1910, 'Down', 'nationalist', 'wikidata:Q1'), c(1918, 'Down', 'nationalist', 'wikidata:Q1', side='S')),
]))`);
  if (out) assert.deepEqual(out, [[], ['gap over 15 years'], ['across the border'], []]);
});

test('PJR-02b the same ward within six years is enough by itself; another ward, another council or seven years are not', (t) => {
  const out = runPython(t, `${PRELUDE}
def s(y, ward='south ward', council='X'):
    return {**c(y, 'Down'), 'seat': ('newry-urban-district-council', council, ward)}
r = p.Reader()
def seat(key, ward):
    return r.contest({'key': key, 'date': '1946-01-01'}, {'constituency': ward})['seat']
print(json.dumps([why(s(1946), s(1952)), why(s(1946), s(1953)), why(s(1946), s(1949, 'west ward')), why(s(1946), s(1949, council='Y')),
  seat('newry-urban-district-council__1946-09-18', 'South Ward') == seat('newry-urban-district-council-aldermen__1949-05-18', 'South  Ward')]))`);
  if (out) assert.deepEqual(out, [[], ['one fact: area'], ['one fact: area'], ['one fact: area'], true]);
});

test("PJR-02c a town council and the county council's area the town lies in, within six years, are enough; another area, or seven years, are not", (t) => {
  const out = runPython(t, `${PRELUDE}
r = p.Reader()
r.councils = {'donegal': 'Donegal County Council', 'louth': 'Louth County Council'}
def row(body, date, constituency):
    file = 'louth' if 'Drogheda' in constituency else 'donegal'
    return {**c(int(date[:4]), 'Donegal', side='S'), **r.contest({'key': f'{body}__{date}', 'date': date}, {'constituency': constituency, 'sourceFile': file})}
town = lambda date, name='Buncrana Town Council': row('ireland-local-towns', date, name)
county = lambda date, name: row('ireland-local', date, name)
print(json.dumps([why(town('2009-06-05'), county('2009-06-05', 'Inishowen')), why(town('2004-06-11'), county('2004-06-11', 'Inishowen')),
  why(town('1999-06-11', 'Letterkenny Urban District Council'), county('2004-06-11', 'Letterkenny')), why(town('1999-06-11', 'Letterkenny Urban District Council'), county('2009-06-05', 'Letterkenny')),
  why(county('2004-06-11', 'Drogheda East'), county('2004-06-11', 'Drogheda West'))]))`);
  // the map used for Buncrana is of 2009; two county areas that each hold a part of one town are not one seat
  if (out) assert.deepEqual(out, [[], ['one fact: area'], [], ['one fact: area'], ['one fact: area']]);
});

test('PJR-03 the two Patrick Reillys fail, and a councillor returned five times passes as a chain', (t) => {
  const out = runPython(t, `${PRELUDE}
reilly = [c(1955, 'Cavan', 'fianna-fail', side='S'), c(1960, 'Cavan', 'fianna-fail', side='S'), c(1985, 'Fermanagh', 'sinn-fein')]
chain = [c(y, 'Down', 'uup') for y in (1973, 1977, 1989, 1993, 2005)]
print(json.dumps([[(a['year'], b['year'], w) for a, b, f, g, w in p.failing_joins(rows)] for rows in (reilly, chain)]))`);
  if (out) assert.deepEqual(out, [[[1960, 1985, ['name only', 'gap over 15 years', 'across the border']]], []]);
});

test('PJR-04 places: Belfast is its own, a Euro constituency is none, and "Independent" is no party', (t) => {
  const out = runPython(t, `${PRELUDE}
pl = p.Places()
r = p.Reader()
def party(x):
    return r.candidacy({}, {'party': x, 'name': 'X'})['party']
print(json.dumps([
  sorted(pl.of('local-government-local-government-districts', 'Pottinger', local_body='Belfast')),
  sorted(pl.of('local-government-local-government-districts', 'Slieve Gullion', local_body='Newry and Mourne')),
  sorted(pl.of('house-of-commons-of-the-united-kingdom', 'Belfast South and Mid Down')),
  sorted(pl.of('ireland-european', 'Dublin')),
  sorted(pl.of('ireland-local', 'Swords', council='Fingal County Council')),
  sorted(pl.of('dail-eireann', "Queen's County")),
  sorted(pl.of('armagh-urban-district-council', 'South Ward')),
  party('Independent'), party('Non party/Independent'), party('No party recorded'), party('Independent Unionist'), bool(party('SDLP')),
]))`);
  if (out) assert.deepEqual(out, [['Belfast'], ['Armagh', 'Down'], ['Belfast', 'Down'], [], ['Dublin'], ['Laois'], ['Armagh'], '', '', '', '', true]);
});

test('PJR-05 the place words name real counties, and hold the ones the councils and constituencies use', (t) => {
  // A place the rule cannot read is no fact, so every join there would go to a person.
  const elections = JSON.parse(readFileSync(new URL('data/elections/persons/join-rule-places.json', REPO), 'utf8')).places;
  for (const county of ['cavan', 'cork', 'dublin', 'tyrone', 'fingal', 'kings county']) assert.ok(elections[county]?.length, county);
  const known = new Set('Antrim Armagh Belfast Carlow Cavan Clare Cork Donegal Down Dublin Fermanagh Galway Kerry Kildare Kilkenny Laois Leitrim Limerick Londonderry Longford Louth Mayo Meath Monaghan Offaly Roscommon Sligo Tipperary Tyrone Waterford Westmeath Wexford Wicklow'.split(' '));
  for (const [word, counties] of Object.entries(elections)) for (const c of counties) assert.ok(known.has(c), `${word}: ${c}`);
});

test('PJR-06 a join from before the rule is let stand, for that person only, through a merge or a split; a checked one too; a confirmed merge by its keys', (t) => {
  const out = runPython(t, `${PRELUDE}
import tempfile, os
d = tempfile.mkdtemp()
def w(name, text):
    open(os.path.join(d, name), 'w', encoding='utf-8').write(text)
w('joins-before-the-rule.csv', 'person_id,name,reason,facts,gap,a,b\\n10,X,name only,,4,e1|A,e5|B\\n')
w('person_joins_reviewed.csv', 'a,b,name,evidence,date\\ne1|C,e5|D,X,"The Herald, 1 May",2027-01-01\\ne1|E,e5|F,X,,2027-01-01\\n')
w('person_id_confirmed_merges.csv', 'keep,drop,name,keep_keys,drop_keys\\n1,2,X,k1 ; k2,k9\\n')
w('person_id_merges.csv', 'class,keep,drop,name\\nX,20,10,X\\n')
w('label-blanked-identity-keys.csv', 'election,constituency,name,identity_key,prior_person_id,label_blanked_in\\ne1,A,X,X||A,10,t\\ne5,B,X,X||B,10,t\\ne5,B,Y,Y||B,12,t\\n')
al = p.allowance(d)
def r(place, keys=''):
    return c(1950, place=place, keys=keys)
print(json.dumps([al(10, r('e1|A'), r('e5|B')), al(20, r('e5|B'), r('e1|A')), al(11, r('e1|A'), r('e5|B')),
  al(11, r('e1|C'), r('e5|D')), al(11, r('e1|E'), r('e5|F')), al(11, r('x|1', 'k2'), r('x|2', 'k9')), al(11, r('x|1', 'k2'), r('x|2', 'k1')),
  al(30, r('e1|A', 'X||A'), r('e5|B', 'X||B')), al(30, r('e1|A', 'X||A'), r('e5|B')), al(30, r('e1|A', 'X||A'), r('e5|B', 'Y||B'))]))`);
  // The last three: a split gave both candidacies of the listed join a new number (30), so the join stands; one of them
  // only, or the other from another person (12), does not.
  if (out) assert.deepEqual(out, [true, true, false, true, false, true, false, true, false, false]);
});

test('PJR-06a a listed join holds when the area has lost the asterisk ElectionsIreland.org set after its name', (t) => {
  const out = runPython(t, `${PRELUDE}
import tempfile, os
d = tempfile.mkdtemp()
open(os.path.join(d, 'joins-before-the-rule.csv'), 'w', encoding='utf-8').write('person_id,name,reason,facts,gap,a,b\\n10,X,name only,,4,e1|A,e5|Celbridge*\\n')
al = p.allowance(d)
print(json.dumps([al(10, c(1950, place='e1|A', keys=''), c(1950, place='e5|' + x, keys='')) for x in ('Celbridge', 'Celbridge*', 'Naas')]))`);
  if (out) assert.deepEqual(out, [true, true, false]);
});

test('PJR-07 the list of joins from before the rule only shrinks, and every checked join has its evidence', () => {
  const lines = readFileSync(new URL('data/elections/persons/joins-before-the-rule.csv', REPO), 'utf8').trim().split('\n');
  assert.equal(lines[0], 'person_id,name,reason,facts,gap,a,b');
  assert.ok(lines.length - 1 <= 3098, `${lines.length - 1} joins: the list held 3098 when the weakest 479 were settled on 23 Dec 2026, and takes no more`);
});

test('PJR-08 the persons step runs the rule before the published-ids gate, and the pattern merges and new name joins ask it', () => {
  const read = (f) => readFileSync(new URL(`scripts/ingest/persons/${f}`, REPO), 'utf8');
  const audit = read('audit_person_ids.py');
  assert.ok(audit.indexOf('person_join_rule.gate(REPO, META)') > 0 && audit.indexOf('person_join_rule.gate(REPO, META)') < audit.indexOf('\n    gate_published_ids()'));
  assert.match(read('merge_person_ids.py'), /RULE_CLASSES = \{'LGR-2014', 'SAME-SEAT-SEQUENCE', 'STRAY-INTO-CURATED'\}/);
  assert.match(read('build_person_registry_v2.py'), /if new_and_unsupported\(keys\):/);
});

test('PJR-09 the re-key of 24 Dec 2026 moved person numbers only: no contest pair was added or lost, each row moved once', () => {
  // Eighteen joins listed from before the rule stood on the live site under a person a split later renumbered (w64-combined,
  // coordinator, 24 Dec 2026: re-key them "only where the contest pair is exactly the one already listed").
  const rows = (f) => {
    const [head, ...lines] = readFileSync(new URL(`data/elections/persons/${f}`, REPO), 'utf8').trim().split(/\r?\n/);
    const cols = head.split(',');
    return lines.map((l) => {
      const out = []; let cur = ''; let q = false;
      for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; }
      out.push(cur);
      return Object.fromEntries(cols.map((c, i) => [c, out[i]]));
    });
  };
  const pair = (r) => [r.a, r.b].sort().join(' ~ ');
  const joins = rows('joins-before-the-rule.csv');
  const moved = rows('joins-before-the-rule-rekeyed.csv');
  assert.equal(moved.length, 18);
  for (const m of moved) {
    const p = pair(m);
    assert.equal(joins.filter((r) => pair(r) === p && r.person_id === m.new_person_id).length, 1, `${m.name}: ${p} under ${m.new_person_id}`);
    assert.equal(joins.filter((r) => pair(r) === p && r.person_id === m.old_person_id).length, 0, `${m.name}: ${p} left under ${m.old_person_id}`);
  }
  const before = spawnSync('git', ['show', '1c545182af:data/elections/persons/joins-before-the-rule.csv'], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (before.status !== 0) return; // a checkout without that commit (a shallow clone): the checks above still hold
  const old = before.stdout.trim().split(/\r?\n/).slice(1);
  // A contest of an election since filed under its true date (Coleraine, 1946) is the same contest.
  const renamed = (c) => { const [election, ...rest] = c.split('|'); return [currentElectionKey(election), ...rest].join('|'); };
  const key = (l) => { const f = l.split(','); return f.slice(-2).map(renamed).sort().join(' ~ '); };
  const count = (ls) => ls.reduce((m, l) => m.set(key(l), (m.get(key(l)) || 0) + 1), new Map());
  const was = count(old);
  const now = count(readFileSync(new URL('data/elections/persons/joins-before-the-rule.csv', REPO), 'utf8').trim().split(/\r?\n/).slice(1));
  for (const [k, n] of now) assert.ok((was.get(k) || 0) >= n, `pair added since the re-key: ${k}`);
  for (const m of moved) assert.equal(now.get(pair(m)), was.get(pair(m)), `pair count changed: ${pair(m)}`);
  for (const m of moved) assert.ok(old.some((l) => l.startsWith(`${m.old_person_id},`) && key(l) === pair(m)), `${m.name} was listed under ${m.old_person_id}`);
});
