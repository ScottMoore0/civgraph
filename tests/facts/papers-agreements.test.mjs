// The citations of the stage-6 papers (scripts/ingest/facts/import_papers_agreements.py): a paper is never cited
// for a term its own date lies more than 40 years from, for a namesake by given name, or against a row that was
// read again and settled by hand. The committed citations carry no date of the fact, so the date rule is tested on
// rows made here, and the committed files against the settled rows.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const DIR = 'data/offices/tenures/';
const hasPython = spawnSync('python', ['--version']).status === 0;
const skip = !hasPython && 'python is not installed';
/** @type {any[]} */
const tenures = readdirSync(DIR).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(DIR + f, 'utf8')).tenures ?? []);

/** Run Python with the importer loaded as m and return the JSON it prints. @param {string} code */
function py(code) {
  const r = spawnSync('python', ['-c', `import json, sys\nsys.path.insert(0, 'scripts/ingest/facts')\nimport import_papers_agreements as m\n${code}`], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('a paper dated more than 40 years outside the term it would support is refused', { skip }, () => {
  const out = py(`
t = lambda start=None, by=None, end=None, still=None: {'start': start, 'startBy': by, 'end': end, 'stillInPostOn': still}
row = lambda **k: {'start': '', 'end': '', 'date': '', 'as_at': '', **k}
print(json.dumps({
  'sidney': m.within(t(by='1690'), row(start='1565', end='1571')),
  'before': m.within(t(by='1690'), row(as_at='1649')),
  'near': m.within(t(by='1690'), row(as_at='1650')),
  'after': m.within(t(start='1805-09-21'), row(start='1905-03')),
  'open end': m.within(t(start='1755'), row(as_at='1795')),
  'only an end': m.within(t(end='1695'), row(as_at='1594-08-28')),
  'ended': m.within(t(start='1969-05', end='1971-03'), row(as_at='1972')),
  'own term misses the year': m.within(t(by='1799-01'), row(start='1761', end='1770')),
  'own term takes it in': m.within(t(by='1769'), row(start='1761', end='1770')),
  'no date': m.within(t(by='1690'), row()),
}))`);
  assert.deepEqual(out, { sidney: false, before: false, near: true, after: false, 'open end': true, 'only an end': false, ended: false,
    'own term misses the year': false, 'own term takes it in': true, 'no date': true });
});

test('a title or a given name alone is no match; a surname nearly alike beside the given name is', { skip }, () => {
  const out = py(`print(json.dumps([m.name_agrees(a, b) for a, b in [
    ('Duke of Richmond', 'charles-powlett-2nd-duke-of-bolton'), ('Thomas Howard, Earl of Surrey', 'archbishop-thomas-jones'), ('Walter Long', 'walter-carey'),
    ('Duke of Bedford', 'john-russell-6th-duke-of-bedford'), ('H. E. Duke', 'henry-edward-duke'), ('Sir Audley Mervyn', 'sir-audley-mervin'), ("O'Kelly, Sean", 'sean-t-okelly')]]))`);
  assert.deepEqual(out, [false, false, false, true, true, true, true]);
});

test('every row settled by hand stands on the term it was settled on, and nowhere else', { skip }, () => {
  /** @type {Record<string, [string | null, string]>} */
  const decided = py('print(json.dumps(m.DECIDED))');
  assert.ok(Object.keys(decided).length >= 15);
  for (const [fact, [tenure, why]] of Object.entries(decided)) {
    const on = tenures.filter((t) => t.citations.some((/** @type {any} */ c) => c.fact === `${fact}@w64-papers`)).map((t) => t.id);
    assert.deepEqual(on, tenure ? [tenure] : [], `${fact}: ${why}`);
  }
});

test('the four viceroys of 1594 to 1821 have two works or more each, and what those disagree on is not given', () => {
  const lords = tenures.filter((t) => +t.personId >= 949001 && +t.personId <= 949004);
  assert.deepEqual(lords.map((t) => [t.personId, t.start, t.startBy ?? null, t.end, t.stillInPostOn ?? null]).sort(), [
    ['949001', '1807-04', null, '1813-08', null], ['949002', '1813', null, null, '1817'], ['949003', null, '1818', '1821', null], ['949004', '1594-08-11', null, '1597-05-22', null]]);
  for (const t of lords) assert.ok(new Set(t.citations.map((/** @type {any} */ c) => c.title)).size >= 2, t.id);
});
