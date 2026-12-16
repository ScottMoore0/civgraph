// The journal-articles party facts import (scripts/ingest/facts/import_journal_parties.py; owner's go of
// 12 Dec 2026): re-running takes its own citations off first (a record left with none was its own), a
// citation an article page already gives is not added twice, it never takes a fact the journal-offices step
// cites, and the shape of what it committed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve('.');
const IMPORTER = path.join(ROOT, 'scripts', 'ingest', 'facts', 'import_journal_parties.py');
const hasPython = spawnSync('python', ['--version']).status === 0;
const skip = !hasPython && 'python is not installed';
const readJson = (/** @type {string} */ rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));

/** Run Python with the importer loaded (its main() does not run) and return the JSON it prints. @param {string} code */
function py(code) {
  const r = spawnSync('python', ['-c', `import json, runpy, sys\nm = runpy.run_path(sys.argv[1])\n${code}`, IMPORTER], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test("strip: its own citations come off; a record left with none was its own, a record never cited stays", { skip }, () => {
  const recs = [
    { id: 'held', citations: [{ fact: 'x#1' }, { title: 'E&F', page: '54' }] },
    { id: 'mine', citations: [{ fact: 'x#2' }] },
    { id: 'uncited', citations: [] },
  ];
  const out = py(`print(json.dumps(m['strip'](${JSON.stringify(recs)}, {'x#1', 'x#2'})))`);
  assert.deepEqual(out.map((r) => r.id), ['held', 'uncited']);
  assert.deepEqual(out[0].citations, [{ title: 'E&F', page: '54' }]);
});

test('add_citations: an article page the record already cites is not added again', { skip }, () => {
  const out = py(`r = {'citations': [{'title': 'A', 'page': '3'}]}
n = m['add_citations'](r, [{'title': 'A', 'page': '3', 'fact': 'f#1'}, {'title': 'A', 'page': '4', 'fact': 'f#2'}, {'title': 'A', 'page': '4', 'fact': 'f#3'}])
print(json.dumps([n, r['citations']]))`);
  assert.equal(out[0], 1);
  assert.deepEqual(out[1].map((c) => c.page), ['3', '4']);
});

test('ids: a tenure by its start, its "in post by" or its end; an affiliation by its start or its end', { skip }, () => {
  const out = py(`print(json.dumps([
  m['tenure_key']({'officeId': 'o', 'personId': '1', 'start': '2011-01-26', 'end': None}),
  m['tenure_key']({'officeId': 'o', 'personId': '1', 'start': None, 'startBy': '2009', 'end': None}),
  m['affiliation_id']({'personId': '1', 'partyId': 'p', 'start': None, 'end': '1994-05-13', 'kind': 'party'}),
  m['affiliation_id']({'personId': '1', 'partyId': 'p', 'start': '1994-06-15', 'end': None, 'kind': 'whip'})]))`);
  assert.deepEqual(out, ['o:1:2011-01-26', 'o:1:by-2009', '1:p:to-1994-05-13:party', '1:p:1994-06-15:whip']);
});

test("the tables never take a fact the journal-offices step cites, nor one fact both as taken and as a conflict", { skip }, () => {
  const out = py(`used, _ = m['journal_offices_facts']()
taken = [f for e in m['EVENTS'] for f in e[3]] + [f for t in m['TENURES'] for f in t['facts']] + [f for fs in m['AGREE'].values() for f in fs] + [f for x in m['AFFILIATIONS'] for f in x[7]]
print(json.dumps([sorted(set(taken) & used), sorted(set(taken) & set(m['CONFLICTS'])), sorted(set(taken) & set(m['UNSETTLED'])),
  sorted(set(m['RESOLVED']) & set(m['CONFLICTS']))]))`);
  // the Democratic Socialist Party's merger with Labour, unsettled on 12 Dec 2026 (April against 1 May 1990),
  // was settled by research on 15 Dec 2026 (w55-parties): agreed in April, in effect on 1 May
  assert.deepEqual(out, [[], [], [], []]);
});

test('research (w55-parties, w56-parties): every source is a dated web or press citation; a date it sets or adds rests on two publishers', { skip }, () => {
  const out = py(`web = m['WEB']
pubs = lambda keys: sorted({web[k]['publisher'] for k in keys})
print(json.dumps({
  'bad': [k for k, c in web.items() if not (k.startswith(('w55:', 'w56:')) and c.get('url') and c.get('accessed'))],
  'set': [[t.get('id') or t['office'], pubs(t['web'])] for t in m['RESEARCHED_TENURES'] if t.get('set')],
  'new': [[t['office'], t['person'], pubs(t['web'])] for t in m['RESEARCHED_NEW_TENURES']]}))`);
  assert.deepEqual(out.bad, []);
  for (const [what, publishers] of [...out.set, ...out.new.map((/** @type {string[]} */ n) => [n[0], n.at(-1)])]) {
    assert.ok(publishers.length >= 2, `${what}: ${publishers.join(', ')}`);
  }
});

test('committed: every event, tenure and affiliation it wrote is cited to an article by DOI, on a party and office Civgraph holds', () => {
  const parties = new Set(readJson('data/elections/parties/party_registry.json').entities.map((/** @type {{id: string}} */ e) => e.id));
  const offices = new Set(readJson('data/offices/offices.json').offices.map((/** @type {{id: string}} */ o) => o.id));
  const fromJournal = (/** @type {{citations: Array<{url?: string, fact?: string}>}} */ r) => r.citations.some((c) => c.fact && c.url?.startsWith('https://doi.org/'));
  const events = readJson('data/elections/parties/party-events.json').events.filter(fromJournal);
  assert.ok(events.length >= 70, `${events.length} journal-cited events`);
  for (const e of events) {
    assert.ok(parties.has(e.partyId), e.id);
    for (const r of e.relatedParties || []) assert.ok(parties.has(r.partyId), `${e.id}: ${r.partyId}`);
  }
  const tenures = readJson('data/offices/tenures/journal-parties.json').tenures;
  assert.equal(tenures.length, 15);
  // nine from the articles; six, the Progressive Unionist leaders from 2002, from research cited to its sources (David
  // Ervine w55-parties, the five after him w56-parties); the journal-stage5-offices step, run after this one, cites
  // its articles on four of them too
  const fromResearch = (/** @type {{citations: Array<{fact?: string}>}} */ r) => r.citations.filter((c) => /^w5[56]:/.test(c.fact ?? '')).length >= 2;
  const pup = tenures.filter((/** @type {{officeId: string}} */ t) => t.officeId === 'pup-leader');
  assert.deepEqual(pup.map((/** @type {{personId: string, start: string, end: string | null}} */ t) => [t.personId, t.start, t.end]).sort((/** @type {string[]} */ a, /** @type {string[]} */ b) => a[1].localeCompare(b[1])), [
    ['43118', '2002-04-13', '2007-01-08'], ['95738', '2007-01-22', '2010-06'], ['41035', '2010-06', '2010-10-16'],
    ['91884', '2010-10-16', '2011-06'], ['101355', '2011-10-15', '2023-06'], ['38454', '2023-06', null]]);
  assert.ok(pup.every(fromResearch), 'each researched leader, on at least two research citations');
  assert.equal(pup.find((/** @type {{personId: string}} */ t) => t.personId === '41035').note, 'Interim leader.');
  assert.deepEqual(tenures.filter((/** @type {any} */ t) => !pup.includes(t) && !fromJournal(t)).map((/** @type {{id: string}} */ t) => t.id), []);
  for (const t of tenures) {
    assert.ok(offices.has(t.officeId), t.id);
    assert.ok(fromJournal(t) || fromResearch(t), t.id);
    assert.ok(!(t.end && t.stillInPostOn), t.id);
  }
  for (const a of readJson('data/elections/persons/affiliations.json').affiliations.filter(fromJournal)) {
    assert.ok(parties.has(a.partyId), a.id);
    assert.ok(a.start || a.end, a.id);
  }
});
