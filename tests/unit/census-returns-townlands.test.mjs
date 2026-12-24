// Which townland a place in the 1901 and 1911 census returns is (scripts/ingest/census/returns_townlands.py): by the
// division the townland lies in on the map, its name with its telling word (East, Upper), and the number print gives it.
// Every case is one the old joins had wrong or must keep (w65-returns-joins, 24 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../../scripts/ingest/census/', import.meta.url));

/**
 * The townland each place is joined to.
 * @param {import('node:test').TestContext} t
 * @param {Record<string, [string, string[], number]>} places name, divisions, people
 * @param {Record<string, [string, string[]]>} townlands name, the divisions it lies in
 * @param {Record<string, number>} printed people by townland
 * @param {[string, string, number][]} [towns] division, letters, people
 */
function join(t, places, townlands, printed, towns = []) {
  const code = `import sys, json
sys.path.insert(0, ${JSON.stringify(DIR)})
from returns_townlands import join
p, t, n, v = json.loads(sys.stdin.read())
print(json.dumps(join({k: tuple(x) for k, x in p.items()}, {k: (a, b, []) for k, (a, b) in t.items()}, n, {(c, w): m for c, w, m in v})))`;
  const res = spawnSync(process.env.CIVGRAPH_PYTHON || 'python', ['-c', code], { encoding: 'utf8', input: JSON.stringify([places, townlands, printed, towns]) });
  if (res.error) return t.skip(`no python (${res.error.message})`);
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

test('Crossbane is not Crossdall, whatever the printed series calls it', (t) => {
  assert.deepEqual(join(t,
    { a: ['Crossdall', ['AH06024'], 108], b: ['Crossbane', ['AH06011'], 96] },
    { 8255: ['CROSSDALL', ['AH06024']], 8854: ['CROSSBANE', ['AH06011']] }, { 8255: 108, 8854: 96 }), { a: '8255', b: '8854' });
});

test('Derryreel lies in two parishes: its two parts are one townland, and Derryreel West is no other', (t) => {
  const map = { 4072: ['DERRYREEL', ['DL04004']] };
  assert.deepEqual(join(t, { a: ['Derryreel', ['DL04004'], 145], b: ['Derryreel West', ['DL04004'], 159] }, map, { 4072: 304 }), { a: '4072', b: '4072' });
  // Where print has the first part alone, so does the townland.
  assert.deepEqual(join(t, { a: ['Derryreel', ['DL04004'], 145], b: ['Derryreel West', ['DL04004'], 159] }, map, { 4072: 145 }), { a: '4072' });
});

test('East and West are two townlands, not a slip of the pen', (t) => {
  const map = { 1: ['KINARD EAST', ['KY1']], 2: ['KINARD WEST', ['KY1']] };
  assert.deepEqual(join(t, { a: ['Kinard East', ['KY1'], 35], b: ['Kinard, W.', ['KY1'], 51] }, map, {}), { a: '1', b: '2' });
  assert.deepEqual(join(t, { a: ['Kinard East', ['KY1'], 35] }, { 2: map[2] }, {}), {});
});

test('a town is not the townland of its name', (t) => {
  const map = { 1: ['BRUFF', ['LK1']], 2: ['NEWTOWN', ['LK1']] };
  assert.deepEqual(join(t, { a: ['Bruff', ['LK1'], 58], b: ['Bruff Town', ['LK1'], 651], c: ['New Town', ['LK1'], 9] }, map, { 1: 58 }), { a: '1', c: '2' });
  // Filed without the word, with just the people print gives the town.
  assert.deepEqual(join(t, { a: ['Bruff', ['LK1'], 651] }, map, { 1: 58 }, [['LK1', 'BRUFF', 651]]), {});
  // Town and townland filed as one: the count is neither's.
  assert.deepEqual(join(t, { a: ['Bruff', ['LK1'], 709] }, map, { 1: 58 }, [['LK1', 'BRUFF', 651]]), {});
});

test('a townland is joined only in its own division, and a slip only where no better name is', (t) => {
  assert.deepEqual(join(t, { a: ['Philipstown', ['LH2'], 65] }, { 1: ['PHILIPSTOWN', ['LH1']], 2: ['PHILIPSTOWN', ['LH2']] }, {}), { a: '2' });
  assert.deepEqual(join(t, { a: ['Aghnagap', ['MN1'], 19], b: ['Coolicke', ['MN1'], 6] }, { 1: ['AGHNAHA', ['MN1']], 2: ['COOLICK', ['MN1']] }, {}), { b: '2' });
  // A slip that print contradicts is another place.
  assert.deepEqual(join(t, { a: ['Coolicke', ['MN1'], 60] }, { 2: ['COOLICK', ['MN1']] }, { 2: 6 }), {});
  assert.deepEqual(join(t, { a: ['Moneyluck', ['AM1'], 118], b: ['Moneyleck', ['AM1'], 82] }, { 1: ['MONEYLECK', ['AM1']] }, {}), { b: '1' });
});

test('a name further off is taken by print alone: the very number, and no other place with it', (t) => {
  assert.deepEqual(join(t, { a: ['Aughnagap', ['MN1'], 19] }, { 1: ['AGHNAHA', ['MN1']] }, { 1: 19 }), { a: '1' });
  assert.deepEqual(join(t, { a: ['Aughnagap', ['MN1'], 19] }, { 1: ['AGHNAHA', ['MN1']] }, { 1: 24 }), {});
});

test('a townland filed in two parts, one of them misspelt: together they are the printed number', (t) => {
  const map = { 1: ['SMORANE', ['CK1']] };
  assert.deepEqual(join(t, { a: ['Smorane', ['CK1'], 33], b: ['Amorane', ['CK1'], 31] }, map, { 1: 64 }), { a: '1', b: '1' });
  assert.deepEqual(join(t, { a: ['Smorane', ['CK1'], 33], b: ['Amorane', ['CK1'], 31] }, map, { 1: 33 }), { a: '1' });
});

test('two townlands of one name in a division: print says which, and a count of both is neither', (t) => {
  const map = { 1: ['BALLISNAHYNY', ['MO1']], 2: ['BALLISNAHYNY', ['MO1']] };
  assert.deepEqual(join(t, { a: ['Ballisnahyny', ['MO1'], 43] }, map, { 1: 33, 2: 43 }), { a: '2' });
  assert.deepEqual(join(t, { a: ['Ballisnahyny', ['MO1'], 76] }, map, { 1: 33, 2: 43 }), {});
  // Cappagh, Kerry, 1911: 95 people are the 91 and the 4 of two townlands, however near 91 they are.
  assert.deepEqual(join(t, { a: ['Ballisnahyny', ['MO1'], 95] }, map, { 1: 91, 2: 4 }), {});
  assert.deepEqual(join(t, { a: ['Ballisnahyny', ['MO1'], 91], b: ['Ballisnahyny', ['MO1'], 4] }, map, { 1: 91, 2: 4 }), { a: '1', b: '2' });
});
