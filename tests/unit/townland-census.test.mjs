// The pure steps of the townland census series 1841-1911 (stream w23-townland-census):
// reading printed counts from OCR text, choosing a row's values so that its own arithmetic
// holds, fixing a run of rows against its printed total, and normalising names for matching
// (scripts/ingest/census/townland_census_lib.py).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const DIR = fileURLToPath(new URL('../../scripts/ingest/census/', import.meta.url));

/**
 * Runs Python with the census modules importable; skips when Python is missing.
 * @param {import('node:test').TestContext} t
 * @param {string} code
 * @returns {any}
 */
function py(t, code) {
  const python = process.env.CIVGRAPH_PYTHON || 'python';
  const res = spawnSync(python, ['-c', `import sys, json\nsys.path.insert(0, ${JSON.stringify(DIR)})\n${code}`], { encoding: 'utf8' });
  if (res.error) return t.skip(`no python (${res.error.message})`);
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

test('printed counts: commas, dots for none, runs of one digit rejected', (t) => {
  const out = py(t, `
from townland_census_lib import parse_count, single_token
print(json.dumps([parse_count('1,529'), parse_count('.'), parse_count(''), parse_count('. .'), parse_count('777777'),
                  single_token('58 15'), single_token('164,'), single_token(' . ')]))`);
  if (!out) return;
  assert.deepEqual(out, [1529, 0, null, 0, null, null, '164,', '.']);
});

test('cell candidates: agreeing passes outscore one pass; confusable variants are kept low', (t) => {
  const out = py(t, `
from townland_census_lib import cell_candidates
c = cell_candidates({'h': '232', 'f': '932'}, nglyph=3)
d = cell_candidates({'h': '151', 'f': '151', 'g': '151'}, nglyph=3)
print(json.dumps([c.get(232), c.get(932), c.get(282) is not None, d[151], cell_candidates({}, nglyph=0)]))`);
  if (!out) return;
  assert.equal(out[0], 1.5);
  assert.equal(out[1], 1.5);
  assert.equal(out[2], true);
  assert.equal(out[3], 3.3);
  assert.deepEqual(out[4], { 0: 1.5 });
});

test('a row: males + females = persons picks the consistent reading', (t) => {
  const out = py(t, `
from townland_census_lib import cell_candidates, solve_row
cands = {'m': cell_candidates({'h': '116', 'f': '116'}), 'f': cell_candidates({'h': '123', 'f': '123'}),
         'p': cell_candidates({'h': '289', 'f': '239'})}
s = solve_row(cands, [(('m', 'f'), 'p')])
print(json.dumps(s[0][1]))`);
  if (!out) return;
  assert.deepEqual(out, { m: 116, f: 123, p: 239 });
});

test('a run of rows: an alternative reading that meets the printed total is swapped in', (t) => {
  const out = py(t, `
from townland_census_lib import fix_segment
rows = [{'p': 100}, {'p': 932}]
alts = [[], [(1.0, {'p': 232})]]
new, swaps, resid = fix_segment(rows, alts, {'p': 332}, ['p'])
bad = fix_segment(rows, alts, {'p': 500}, ['p'])
print(json.dumps([new, swaps, resid, bad[2]]))`);
  if (!out) return;
  assert.deepEqual(out, [[{ p: 100 }, { p: 232 }], [[1, 0]], {}, { p: -532 }]);
});

test('one column of a run: the single smallest set of other readings that meets the total', (t) => {
  const out = py(t, `
from townland_census_lib import fix_column
print(json.dumps([fix_column([10, 932, 5], [[], [232, 982], [6, 8]], -700), fix_column([10, 20], [[11], [21]], 1)]))`);
  if (!out) return;
  assert.deepEqual(out, [{ 1: 232 }, null]);
});

test('1901 and 1911 italic lines: barony and parish, whole or split over two lines', (t) => {
  const out = py(t, `
from townland_census_parse import barony_parish
print(json.dumps([barony_parish('(Antrim, Lower, B.; Ahoghill P.)'), barony_parish('(Toome, Lower, B.;'),
                  barony_parish('Ahoghill P.)'), barony_parish('Ballymarlagh')]))`);
  if (!out) return;
  assert.deepEqual(out, [['Antrim Lower', 'Ahoghill'], ['Toome Lower', null], [null, 'Ahoghill'], [null, null]]);
});

test('names: qualifiers, abbreviations and OCR noise', (t) => {
  const out = py(t, `
from townland_census_lib import norm_name, name_similarity, clean_label
print(json.dumps([norm_name('Ballygill, Middle'), norm_name('BALLYGILL MIDDLE'), norm_name('Lisbreen Upr.'),
                  round(name_similarity('Doetfin', 'DEERFIN'), 2) >= 0.7, clean_label('Harryville T., (b) . . .'),
                  clean_label('Tullaghgarley, . :')]))`);
  if (!out) return;
  assert.equal(out[0], 'ballygill|middle');
  assert.equal(out[1], 'ballygill|middle');
  assert.equal(out[2], 'lisbreen|upper');
  assert.equal(out[3], true);
  assert.equal(out[4], 'Harryville T');
  assert.equal(out[5], 'Tullaghgarley');
});
