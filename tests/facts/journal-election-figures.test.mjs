// The journal-articles election figures check (scripts/ingest/facts/check_journal_election_figures.py; the
// owner's go of 12 Dec 2026): how an article's party and candidate are matched to the held ones, how a
// printed share is compared, and the shape of what it wrote: agreeing citations only, each naming its
// article by DOI, never a changed figure.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve('.');
const CHECKER = path.join(ROOT, 'scripts', 'ingest', 'facts', 'check_journal_election_figures.py');
const hasPython = spawnSync('python', ['--version']).status === 0;
const skip = !hasPython && 'python is not installed';

/** Run Python with the checker loaded (its main() does not run) and return the JSON it prints. @param {string} code */
function py(code) {
  const r = spawnSync('python', ['-c', `import json, runpy, sys\nm = runpy.run_path(sys.argv[1])\n${code}`, CHECKER], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('parties: whole labels only; a joint or unknown label, independents and others are not compared', { skip }, () => {
  const out = py(`print(json.dumps([m['party_key'](p) for p in [
    'OUP', 'Official Unionist Party', "NI Women's Coalition", 'Republican Clubs', 'Pro-Treaty Sinn Féin',
    'Fianna Fáil, Fine Gael', 'Independent', 'Others', 'women candidates']]))`);
  assert.deepEqual(out, ['uup', 'uup', 'niwc', 'wp', 'sfpro', null, null, null, null]);
});

test('candidates: a middle name, a particle or a letter\'s spelling agrees; another forename does not', { skip }, () => {
  const out = py(`t = lambda n: m['tokens'](n)[0]
print(json.dumps([m['same_forename'](t(a), t(b)) for a, b in [
  ('Pearson Longbottom', 'Abraham Pearson Longbottom'), ('De Cobain', 'Edward de Cobain'), ('Gerard Callaghan', 'Gerrard Callaghan'),
  ('John Nolan', 'Joseph Nolan'), ('Henry Baldwin', 'Herbert Baldwin')]]))`);
  assert.deepEqual(out, [true, true, true, false, false]);
});

test('a share printed whole is compared to the half point; one printed to two places to the half hundredth', { skip }, () => {
  const out = py(`print(json.dumps([m['decimals'](x) for x in ['68.0', '68', '21.99', '0.5']]))`);
  assert.deepEqual(out, [0, 0, 2, 1]);
});

test('the committed records: agreeing citations of journal articles by DOI, for a contest or a whole election', () => {
  const doc = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/web-checked-sources.json'), 'utf8'));
  assert.ok(doc.batches.some((/** @type {{ id: string }} */ b) => b.id === 'journal-figures-2026-12-12'));
  const mine = doc.records.filter((/** @type {{ batch: string }} */ r) => r.batch === 'journal-figures-2026-12-12');
  assert.ok(mine.length > 0);
  const seen = new Set();
  for (const r of mine) {
    assert.equal(r.kind, 'academic');
    assert.equal(r.checked, true);
    assert.deepEqual(r.disagreements, []);
    assert.match(r.url, /^https:\/\/doi\.org\/10\./);
    assert.ok(r.title.includes(`doi:${r.url.slice('https://doi.org/'.length)}`), r.title);
    assert.ok(['this contest', 'this election'].includes(r.scope));
    assert.ok(r.compared.length > 0 && r.check.length < 700, r.file);
    const key = `${r.url} ${r.file} ${r.scope}`;
    assert.ok(!seen.has(key), key);
    seen.add(key);
  }
});

test('stage 5: the NI 2016 yearbook\'s set-aside Assembly rows are re-dated to 2017; other set-aside verdicts stay out', { skip }, () => {
  const out = py(`row = {'doi': '10.1080/07907184.2017.1375712', 'verdict': 'extraction error', 'date': '2016-05-05', 'status': 'conflict'}
r = m['redate'](dict(row))
print(json.dumps([r['date'], r['status'], r['verdict'], r['reason'], m['redate'](dict(row, doi='10.1080/07907184.2016.1255202')),
  m['redate'](dict(row, verdict='definitional')), sorted(m['SET_ASIDE'])[:2]]))`);
  assert.equal(out[0], '2017-03-02');
  assert.equal(out[1], 'new');
  assert.equal(out[2], 're-dated');
  assert.equal(out[3], 'northern-ireland-assembly__2017-03-02');
  assert.equal(out[4], null);
  assert.equal(out[5], null);
  assert.deepEqual(out[6], ['definitional', 'extraction error']);
});

test('stage 5: the yearbook\'s constituency rows stay 2016 without the seat count and the total poll; Stalford is Belfast South\'s', { skip }, () => {
  const out = py(`row = {'doi': '10.1080/07907184.2017.1375712', 'verdict': 'extraction error', 'date': '2016-05-05', 'status': 'conflict',
  'reason': 'northern-ireland-assembly__2016-05-05 (contest: Belfast East)'}
a = m['redate'](dict(row, fact_type='election_aggregate', fact_id='07907184.2017.1375712#144', seats='5', votes='37623', electorate='65740'))
c = m['redate'](dict(row, fact_type='election_candidate', fact_id='07907184.2017.1375712#155', constituency='Belfast North'))
print(json.dumps([a['date'], a['verdict'], a['seats'], a['votes'], a['electorate'], m['reason_key'](a['reason']), c['date'], c['constituency']]))`);
  assert.deepEqual(out, ['2016-05-05', 're-read', '', '', '65740', 'northern-ireland-assembly__2016-05-05', '2017-03-02', 'Belfast South']);
});

test('the committed stage-5 records: their own batch, agreeing citations only, none already in the stage-2/4 batch', () => {
  const doc = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/web-checked-sources.json'), 'utf8'));
  assert.ok(doc.batches.some((/** @type {{ id: string }} */ b) => b.id === 'journal-figures-2026-12-13'));
  const mine = doc.records.filter((/** @type {{ batch: string }} */ r) => r.batch === 'journal-figures-2026-12-13');
  assert.ok(mine.length > 0);
  const earlier = new Set(doc.records.filter((/** @type {{ batch: string }} */ r) => r.batch === 'journal-figures-2026-12-12')
    .map((/** @type {{ url: string, file: string, scope: string }} */ r) => `${r.url} ${r.file} ${r.scope}`));
  for (const r of mine) {
    assert.equal(r.kind, 'academic');
    assert.deepEqual(r.disagreements, []);
    assert.match(r.url, /^https:\/\/doi\.org\/10\./);
    assert.ok(!earlier.has(`${r.url} ${r.file} ${r.scope}`), r.file);
  }
});
