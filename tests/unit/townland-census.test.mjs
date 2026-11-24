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

// Pass 2 (townland_census_grid.py, townland_census_pass2.py, townland_census_digits.py,
// townland_census_cross.py): the pure steps.

test('pass 2 rows: baselines cluster across a slope; a broken glyph or two joins its row', (t) => {
  const out = py(t, `
from townland_census_grid import baselines, residual_slope
# two printed rows 40 px apart, drifting 10 px over 2,000 px; a broken glyph near the first
comps = [(x, 1000 + x // 200 - 29, 15, 29) for x in range(0, 2000, 100)]
comps += [(x, 1040 + x // 200 - 29, 15, 29) for x in range(0, 2000, 100)]
comps += [(905, 1010 - 24, 12, 24)]
s = residual_slope(comps, 1000, 29.0)
print(json.dumps([round(s, 4), [n for _, n in baselines(comps, 29.0, s, 1000)]]))`);
  if (!out) return;
  assert.ok(Math.abs(out[0] - 0.005) <= 0.001);
  assert.deepEqual(out[1], [21, 20]);
});

test('pass 2 kinds: headings, sums, totals, towns and townlands from label and figures', (t) => {
  const out = py(t, `
from townland_census_pass2 import kind_of
def k(label, nfig, n, grouping='parish'):
    return kind_of({'label': label, 'label_raw': label, 'nfig': nfig, 'n': n}, grouping)
print(json.dumps([k('BALLYCOR P.:', 0, 0), k('Ballyeaston T.,', 12, 30), k('Total,', 13, 40), k('', 13, 40),
                  k('Ballyalbanagh,', 13, 40), k('Upper Glenariff Mountain, East', 0, 6),
                  k('36. AHOGHILL D.E.D.', 0, 0, 'ded'), k('(Toome, Lower, B.;', 0, 0, 'ded'),
                  k('Ballymena Union.', 0, 0, 'ded'), k('AHOGHILL D.', 0, 0, 'ded')]))`);
  if (!out) return;
  assert.deepEqual(out, ['parish', 'town', 'total', 'sum', 'townland', 'townland', 'ded', 'bp', 'union', 'district']);
});

test('pass 2 totals: the cheapest re-reading that meets a printed total, only when clearly cheapest', (t) => {
  const out = py(t, `
from townland_census_pass2 import fix_group
g = ['m1851', 'f1851', 'p1851']
def row(*sols):
    return {'sol': {'|'.join(g): [(lp, dict(zip(g, v))) for lp, v in sols]}}
members = [row((-0.1, (10, 12, 22)), (-6.0, (16, 12, 28))), row((-0.2, (30, 31, 61)), (-9.0, (30, 37, 67)))]
total = row((-0.1, (46, 43, 89)))
ch, loss, res = fix_group(members, total, g)
met = fix_group([row((-0.1, (10, 12, 22)))], row((0, (10, 12, 22))), g)
# two equally cheap ways: left unmet
amb = fix_group([row((0, (10, 12, 22)), (-5, (16, 12, 28))), row((0, (10, 12, 22)), (-5, (16, 12, 28)))],
                row((0, (26, 24, 50))), g)
print(json.dumps([ch, round(loss, 1), res, met, amb[0], amb[2]]))`);
  if (!out) return;
  assert.deepEqual(out[0], [[0, 1]]);
  assert.equal(out[1], 5.9);
  assert.deepEqual(out[2], {});
  assert.deepEqual(out[3], [[], 0, {}]);
  assert.equal(out[4], null);
  assert.deepEqual(out[5], { m1851: 6, p1851: 6 });
});

test('pass 2 digits: training labels from first-pass readings; values as digit strings', (t) => {
  const out = py(t, `
from townland_census_digits import label_text, value_str
print(json.dumps([label_text('1,234'), label_text('.'), label_text('12 3'), label_text('77a'), value_str(0), value_str(406)]))`);
  if (!out) return;
  assert.deepEqual(out, ['1234', '', null, null, '', '406']);
});

test('pass 2 cross-reading: values another volume prints for the same townland and year', (t) => {
  const out = py(t, `
from townland_census_cross import compare
v1851 = [{'kind': 'townland', 'townland_id': '7', 'page': 3, 'y': 100, 'values': {'p1851': 120, 'h1851': 20}}]
v1891 = [{'kind': 'townland', 'townland_id': '7', 'page': 9, 'y': 500, 'values': {'p1851': 126, 'h1851': 20}}]
props, agree = compare({'1851': v1851, '1891': v1891})
print(json.dumps([{k: {f: sorted(v) for f, v in d.items()} for k, d in [(str(k), d) for k, d in props['1851'].items()]},
                  agree[1851]]))`);
  if (!out) return;
  assert.deepEqual(out[0], { '(1, 3, 100)': { p1851: [126] } });
  assert.deepEqual(out[1], { persons: [0, 1], houses: [1, 1] });
});
