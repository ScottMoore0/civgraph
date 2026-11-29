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
# re-readings that are likely misreadings of the digits: 3/8 (row 1), 1/7 (row 2)
members = [row((-0.1, (3, 10, 13)), (-6.0, (8, 10, 18))), row((-0.2, (30, 31, 61)), (-9.0, (30, 37, 67)))]
total = row((-0.1, (38, 41, 79)))
ch, loss, res = fix_group(members, total, g)
met = fix_group([row((-0.1, (10, 12, 22)))], row((0, (10, 12, 22))), g)
# two equally cheap ways: left unmet
amb = fix_group([row((0, (3, 10, 13)), (-5, (8, 10, 18))), row((0, (3, 10, 13)), (-5, (8, 10, 18)))],
                row((0, (11, 20, 31))), g)
print(json.dumps([ch, round(loss, 1), res, met, amb[0], amb[2]]))`);
  if (!out) return;
  assert.deepEqual(out[0], [[0, 1]]);
  // 5.9 nats of the reader + nothing for 3->8 and 13->18 + 1 a cell changed
  assert.equal(out[1], 7.9);
  assert.deepEqual(out[2], {});
  assert.deepEqual(out[3], [[], 0, {}]);
  assert.equal(out[4], null);
  assert.deepEqual(out[5], { m1851: 5, p1851: 5 });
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
  // every other volume's figure, agreeing (h1851 20) or not (p1851 126)
  assert.deepEqual(out[0], { '(1, 3, 100)': { p1851: [126], h1851: [20] } });
  assert.deepEqual(out[1], { persons: [0, 1], houses: [1, 1] });
});

test('pass 2 review: column boundaries snap to printed rules beside them; frames from rule fragments', (t) => {
  const out = py(t, `
from townland_census_grid import snap_to_rules, loose_blocks
xs = [400, 860, 1120, 2614, 2768, 3197]
vr = [(x, 600, 4600) for x in (400, 860, 1120, 2635, 2800, 3215)] + [(1500, 600, 700)]
tpl = [0, 460, 720, 900, 1100, 1300, 1500, 2214, 2368, 2797]
frag = [(x + 300, 600 + k * 500, 900 + k * 500) for x in tpl for k in range(8)]
lb = loose_blocks([{'top': 2500, 'bottom': 2900, 'rules': [300, 1020]}], frag, tpl, 5000)
print(json.dumps([snap_to_rules(xs, vr, 600, 4600), snap_to_rules(xs, vr[:3], 600, 4600), [lb[0]['top'], lb[0]['bottom'], len(lb[0]['rules'])]]))`);
  if (!out) return;
  assert.deepEqual(out, [[400, 860, 1120, 2635, 2800, 3215], [400, 860, 1120, 2614, 2768, 3197], [600, 4400, 10]]);
});

test('pass 2 review: phantom sums, small-figure sums, names drifting off their figures', (t) => {
  const out = py(t, `
from townland_census_pass2 import phantom, looks_like_sum, label_drift
lay = {'constraints': [[['hi1891', 'hu1891', 'hb1891'], 'h1891'], [['m1891', 'f1891'], 'p1891']]}
def row(**v):
    return {'nfig': 3, 'n': 9, 'ruled': 0, 'sol': {'g': [(0.0, v)]}}
stray = row(h1851=4, h1871=4)
house = row(hu1891=1, h1891=1)
tot = {'kind': 'total'}; tl = {'kind': 'townland'}
a, b = row(p1891=27, h1891=5, h1851=7, h1861=6), row(p1891=9, h1891=4, h1851=4, h1861=4)
fig = [{'base': 1000 + 50 * i} for i in range(20)]
words = [(350, 500, 1000 + 50 * i - 13 + 20 - 1, 1000 + 50 * i - 13 + 20 + 1, 'Name') for i in range(20)]
d = label_drift(fig, words, 29.0, 0.0, 1800.0)
flat = label_drift(fig, [(350, 500, 1000 + 50 * i - 14, 1000 + 50 * i - 12, 'Name') for i in range(20)], 29.0, 0.0, 1800.0)
print(json.dumps([phantom(stray, lay, (tot, None)), phantom(stray, lay, (tl, tl)), phantom(house, lay, (tot, None)),
                  looks_like_sum(b, [a], []), round(d(1500)), flat(1500)]))`);
  if (!out) return;
  assert.deepEqual(out, [true, false, false, false, 20, 0]);
});

test('pass 2: a volume with no column template borrows the layout\'s; too few training cells fall back', (t) => {
  const out = py(t, `
from townland_census_grid import borrowed_template, book_of
from townland_census_pass2 import training_plan
# two volumes of the layout at different render scales (pixels per point), one of a wrong width
others = [([0, 400, 1000], 4.0), ([0, 556, 1389], 5.556), ([0, 300], 4.0)]
print(json.dumps([borrowed_template(others, 4.2, 2), borrowed_template([], 4.2, 2),
                  book_of('D:/x/455_Area_Houses_and_population_Leinster_Ireland_1911_Wicklow-3e69.pdf'),
                  book_of('THE_CENSUS_OF_IRELAND_1851_-_Wicklow.pdf'),
                  [training_plan(0, True), training_plan(0, False), training_plan(120, True), training_plan(120, False),
                   training_plan(500, True)]]))`);
  if (!out) return;
  assert.deepEqual(out, [[0, 420, 1050], null, '455', '', ['base', 'none', 'base', 'train', 'train']]);
});

test('pass 2 NI review: a registrar\'s district total whose \'D.\' or \'Total\' was misread', (t) => {
  const out = py(t, `
from townland_census_pass2 import district_totals
def row(base, label, kind, nfig):
    return {'page': 26, 'base': base, 'unit': 30.0, 'label': label, 'kind': kind, 'nfig': nfig}
a = [row(2605, 'BELLARENA D', 'text', 0), row(2654, 'Tomr', 'townland', 11)]
b = [row(1359, 'COLERAINE D', 'townland', 11), row(1381, 'Torat on', 'text', 0)]
c = [row(1000, 'Ballykelly', 'text', 0), row(1050, 'Tamlaght', 'townland', 11)]
for rows in (a, b, c):
    district_totals(rows)
print(json.dumps([[r['kind'] for r in rows] for rows in (a, b, c)] + [b[0]['label']]))`);
  if (!out) return;
  assert.deepEqual(out, [['text', 'total'], ['total', 'blank'], ['text', 'townland'], 'COLERAINE D TOTAL']);
});

test('pass 2 review 27 Nov: a name\'s qualifier on the next line joins it; a stray row takes no label; a fully ruled page off scale', (t) => {
  const out = py(t, `
from townland_census_pass2 import join_labels
from townland_census_ocr import fit_columns
def row(base, label, nfig, n, raw=None):
    return {'page': 31, 'block': 0, 'base': base, 'unit': 29.0, 'label': label, 'label_raw': raw or label,
            'nfig': nfig, 'n': n}
q = join_labels([row(1943, 'Bally windelland', 0, 0, 'Bally windelland,'), row(1978, 'Lower, -', 9, 12)])
c = join_labels([row(2362, 'Ballyclogh, North', 0, 0, 'Ballyclogh, North,'), row(2403, 'Centre', 9, 12)])
n = join_labels([row(2000, 'Ballyagan', 0, 0, 'Ballyagan,'), row(2040, 'Barnish', 9, 12)])
s = join_labels([row(1268, 'ENNISKILLEN Rurat D.E.D.', 0, 0), row(1285, '', 0, 2), row(1317, '—Continued.', 0, 0)])
template = [0, 630, 912, 1055, 1200, 1345, 1492, 1640, 1787, 1934, 2081, 2230, 2378, 2524, 2670, 2952]
rules = [375, 990, 1259, 1400, 1536, 1672, 1809, 1947, 2085, 2224, 2366, 2508, 2650, 2791, 2935, 3211]
xs, m = fit_columns(rules, template)
print(json.dumps([[r['label'] for r in q], [r['label'] for r in c], len(n), [r['label'] for r in s], xs == rules, m]))`);
  if (!out) return;
  assert.deepEqual(out, [['Bally windelland Lower, -'], ['Ballyclogh, North Centre'], 2,
    ['ENNISKILLEN Rurat D.E.D.', '', '—Continued.'], true, 16]);
});

test('pass 2 review 28 Nov: a townland named Grange is no parish heading; a name drift of a whole row is the unwrapping slipping', (t) => {
  const out = py(t, `
from townland_census_pass2 import RE_PARISH_MARK, label_drift
marks = [bool(RE_PARISH_MARK.search(s)) for s in ('Grange Mountain', 'Grange of Layd', 'GRANGE OF LAYD', 'Carnavy, Grange')]
fig = [{'base': 1000 + 50 * i} for i in range(20)]
# every name sits 48 px (about one row) above its figures: read as no drift, not as a whole row off
words = [(350, 500, 1000 + 50 * i - 48 - 13 - 1, 1000 + 50 * i - 48 - 13 + 1, 'Name') for i in range(20)]
d = label_drift(fig, words, 29.0, 0.0, 1800.0)
print(json.dumps(marks + [abs(round(d(1500))) < 10]))`);
  if (!out) return;
  assert.deepEqual(out, [false, true, true, false, true]);
});

test('pass 2 review 28 Nov: a column fit reaching a column past the outermost rule is no fit', (t) => {
  const out = py(t, `
from townland_census_ocr import fit_columns
template = [0, 517, 761, 885, 1012, 1137, 1263, 1372, 1479, 1587, 1695, 1834, 1957, 2079, 2201, 2327, 2450, 2559, 2666, 2903]
rules = [374, 879, 1118, 1239, 1361, 1477, 1592, 1693, 1793, 1893, 1993, 2127, 2982, 3209]
xs, m = fit_columns(rules, template)
print(json.dumps([xs[0], xs[-1]]))`);
  if (!out) return;
  assert.deepEqual(out, [374, 3209]);
});

test('pass 2 review 28 Nov (cont.): broken column rules found as dark image columns fit the template', (t) => {
  const out = py(t, `
import numpy as np
from townland_census_grid import profile_rules
from townland_census_ocr import fit_columns
template = [0, 500, 736, 857, 978, 1099, 1222, 1331, 1436, 1542, 1651, 1795, 1924, 2053, 2182, 2315, 2444, 2558, 2670, 2905]
true = [356 + x + (0 if x < 1700 else int((x - 1700) * 0.045)) for x in template]
a = np.full((3000, 3400), 235, np.uint8)
rng = np.random.default_rng(1)
for x in true:
    a[:, x - 1:x + 2] = 20
    for y0 in rng.integers(0, 2900, 12):      # broken rules: gaps
        a[y0:y0 + 70, x - 1:x + 2] = 235
seen = profile_rules(a, 250, 3350, 500, 2900)
xs, m = fit_columns(seen, template)
print(json.dumps([len(seen), max(abs(p - q) for p, q in zip(xs, true))]))`);
  if (!out) return;
  assert.equal(out[0], 20);
  assert.ok(out[1] <= 3, `boundaries off by ${out[1]}`);
});

test('pass 2 review 28 Nov (cont.): several leading 1s the reader dropped are given back to meet a total', (t) => {
  const out = py(t, `
from townland_census_pass2 import leading_one_fix
read = [3, 11, 5, 20]
S = {(0, 3): -0.1, (0, 13): -2.0, (1, 11): -0.1, (1, 111): -12.0, (2, 5): -0.1, (2, 15): -2.5,
     (3, 20): -0.1, (3, 120): -14.0}
members = [{'sol': {'h1851': [(-0.1, {'h1851': v})]}, 'cells': {'h1851': i}} for i, v in enumerate(read)]
scorer = lambda pairs: [S.get(p, -30.0) for p in pairs]
got = leading_one_fix(members, ['h1851'], {'h1851': 20}, scorer)
none = leading_one_fix(members, ['h1851'], {'h1851': -10}, scorer)
print(json.dumps([sorted(new['h1851'] for _, new in got[0]), none]))`);
  if (!out) return;
  assert.deepEqual(out, [[13, 15], null]);
});

test('pass 2 review 28 Nov (cont.): a printed sum whose label was read as stray letters is a sum by its figures', (t) => {
  const out = py(t, `
from townland_census_pass2 import junk_label, looks_like_sum
rows = [{'cells': {}, 'sol': {'p1891': [(0, {'p1891': v})], 'h1891': [(0, {'h1891': h})]}} for v, h in [(120, 20), (80, 15), (40, 9)]]
import townland_census_pass2 as P2
P2.values_of = lambda r: {k: s[0][1][k] for k, s in r['sol'].items()}
tot = {'ruled': 0, 'sol': {'p1891': [(0, {'p1891': 240})], 'h1891': [(0, {'h1891': 44})]}}
print(json.dumps([junk_label('oe Met 2'), junk_label('ito'), junk_label('Moy'), junk_label('Rath'), junk_label('Ballyjamesduff Town'),
                  looks_like_sum(tot, rows, [])]))`);
  if (!out) return;
  assert.deepEqual(out, [true, true, true, false, false, true]);
});

test('pass 2 review 28 Nov (trust): re-readings are weighed as misreadings; totals and sums are never re-read', (t) => {
  const out = py(t, `
from townland_census_pass2 import digit_edit_cost, series_cost, rereading_cost, fix_group, targeted_fix, INF
import townland_census_pass2 as P2
ed = [digit_edit_cost(3, 13)[0], digit_edit_cost(0, 11)[0], digit_edit_cost(38, 88)[0], digit_edit_cost(8, 89)[0],
      digit_edit_cost(8, 38)[0], digit_edit_cost(1234, 5678)[0] == INF, digit_edit_cost(17, 11)[0]]
# Cordevlis South, Tullycorbet (Monaghan 1891): houses 8 in 1851 beside 9 in 1861 is no 89
vals = {'h1851': 8, 'h1861': 9, 'h1871': 7, 'p1851': 45}
s89 = series_cost(vals, 'h1851', 8, 89)
s13 = series_cost({'h1851': 3, 'h1861': 14, 'p1851': 70}, 'h1851', 3, 13)
lock = [rereading_cost({'kind': k, 'cells': {}}, 'h1851', 106, 166)[0] == INF for k in ('total', 'sum', 'townland')]
hand = rereading_cost({'kind': 'townland', 'hand': {'h1851': {}}}, 'h1851', 8, 18)[0] == INF
P2.values_of = lambda r: {k: s[0][1][k] for k, s in r['sol'].items() for k in s[0][1]}
xr = {'kind': 'townland', 'xvals': {'p1851': {52}}, 'sol': {'p1851': [(0, {'p1851': 52})]}}
cross = [rereading_cost(xr, 'p1851', 52, 152)[0] == INF, rereading_cost(xr, 'p1851', 152, 52)[1].get('cross')]
# a total that a second reading of the total itself would meet: left unmet
g = ['h1851']
def row(kind, *sols):
    return {'kind': kind, 'cells': {'h1851': 0}, 'sol': {'h1851': [(lp, {'h1851': v}) for lp, v in sols]}}
tot = row('total', (-0.1, 106), (-0.5, 166))
mem = [row('townland', (-0.1, 98)), row('townland', (-0.1, 68))]
fg = fix_group(mem, tot, g)
tf = targeted_fix(mem, tot, g, {'h1851': fg[2]['h1851']}, lambda pairs: [-0.1 for p in pairs])
print(json.dumps([ed[:5] + ed[5:], round(s89, 1), round(s13, 1), lock, hand, cross, fg[0], fg[2], tf[0]['kind'] if tf else None]))`);
  if (!out) return;
  assert.deepEqual(out[0], [0, 0, 0, 5, 3, true, 0]);
  assert.ok(out[1] > 5, 'houses 8 -> 89 beside 9 and 7 costs dearly');
  assert.ok(out[2] < 0, 'houses 3 -> 13 beside 14 fits better');
  assert.deepEqual(out[3], [true, true, false]);
  assert.equal(out[4], true);
  assert.deepEqual(out[5], [true, 'confirms']);
  assert.equal(out[6], null);
  assert.deepEqual(out[7], { h1851: -60 });
  // never the total; nor 98 -> 38 (9/3) or 68 -> 8, unlikely misreadings with no other year to fit
  assert.equal(out[8], null);
});

test('pass 2 review 28 Nov (trust): a misread sum is read again only when both totals it stands in confirm it', (t) => {
  const out = py(t, `
from townland_census_pass2 import confirm_sums, values_of
def row(kind, v, page=13, y=0):
    return {'kind': kind, 'page': page, 'base': y, 'label': kind, 'sol': {'h1851': [(0.0, {'h1851': v})]}}
def case(sub, child_off, parent_off):
    a, b, s, town, tot = row('townland', 1000, y=1), row('townland', 357, y=2), row('sum', sub, y=3), row('town', 143, y=4), row('total', 1500, y=5)
    c = {'level': 'parish-townlands', 'name': 'Connor', 'ok': False, 'off': child_off}
    p = {'level': 'parish-total', 'name': 'Connor', 'ok': False, 'off': parent_off}
    made = []
    confirm_sums([(c, [a, b], s), (p, [s, town], tot)], [['h1851']], made)
    return [values_of(s)['h1851'], c['ok'], p['ok'], c.get('status'), len(made)]
print(json.dumps([case(357, {'h1851': -1000}, {'h1851': 1000}),     # '1,357' read 357: both confirm
                  case(357, {'h1851': -1000}, {'h1851': 990}),      # the totals disagree: left
                  case(457, {'h1851': -900}, {'h1851': 900})]))     # 457 -> 1357 is no likely misreading`);
  if (!out) return;
  assert.deepEqual(out[0], [1357, true, true, 'met-by-rereading', 1]);
  assert.deepEqual(out[1], [357, false, false, null, 0]);
  assert.deepEqual(out[2], [457, false, false, null, 0]);
});

test('pass 2 review 28 Nov (trust): how far the digit reader may be overruled depends on the misreading', (t) => {
  const out = py(t, `
from townland_census_pass2 import ones_only, rereading_cost
caps = [rereading_cost({'kind': 'townland'}, 'p1871', a, b, {'p1861': 60, 'p1881': 62})[1].get('cap') for a, b in [(5, 15), (56, 66), (8, 58)]]
print(json.dumps([ones_only(3, 13), ones_only(1, 11), ones_only(2, 21), ones_only(2, 23), ones_only(56, 66), caps, ones_only(0, 1)]))`);
  if (!out) return;
  assert.deepEqual(out, [true, true, true, false, false, [9, 5, 2.5], false]);
});

test('pass 2 review 28 Nov (trust): a sum both totals confirm may differ by any likely digit confusion', (t) => {
  const out = py(t, `
from townland_census_pass2 import confirm_sums, values_of
def row(kind, v, y):
    return {'kind': kind, 'page': 22, 'base': y, 'label': kind, 'sol': {'p1861': [(0.0, {'p1861': v})]}}
s = row('sum', 9697, 3)
c = {'level': 'parish-townlands', 'name': 'Drumcree', 'ok': False, 'off': {'p1861': 90}}
p = {'level': 'parish-total', 'name': 'Drumcree', 'ok': False, 'off': {'p1861': -90}}
confirm_sums([(c, [row('townland', 9607, 1)], s), (p, [s, row('town', 393, 4)], row('total', 10000, 5))], [['p1861']], [])
print(json.dumps([values_of(s)['p1861'], c['ok'], p['ok']]))`);
  if (!out) return;
  assert.deepEqual(out, [9607, true, true]);
});

test('pass 2 review 28 Nov (evening): a townland row under a D.E.D. heading continues that D.E.D.', (t) => {
  const out = py(t, `
from townland_census_pass2 import continues_ded
labels = ['Carrownrush Townland', 'Aghacashel T\u2019land', 'Knockaree Slieveroe, or Siberia Townland',
          'D.E.D. ToraL', 'TOTAL', 'Clooneen', 'Roestown Townland ToraL']
print(json.dumps([continues_ded(l, l) for l in labels]))`);
  if (!out) return;
  assert.deepEqual(out, [true, true, true, false, false, false, false]);
});

test('pass 2 review 29 Nov: the 1901/1911 name column header lines are no rows', (t) => {
  const out = py(t, `
from townland_census_pass2 import RE_COLHEAD
labels = ['and Towns', 'Townlands,', 'Divisions,', 'District Electoral', 'and Towns.', 'Townland', 'Towns Park', 'Divisions Lower']
print(json.dumps([bool(RE_COLHEAD.match(l)) for l in labels]))`);
  if (!out) return;
  assert.deepEqual(out, [true, true, true, true, true, false, false, false]);
});

test('pass 2 review 29 Nov (footnote marks): brackets, x-height letters and superscripts beside figures are whited out', (t) => {
  // component boxes (x, y, w, h, area) measured on real 32 x 128 cells
  const out = py(t, `
import numpy as np
from townland_census_digits import mark_components, strip_marks
fig = [(63, 5, 14, 20, 162), (78, 21, 6, 10, 37), (86, 5, 13, 22, 130), (100, 5, 13, 22, 90), (115, 5, 12, 20, 126)]
cases = {
  # '(b)2,076' (Cork 1911 p.36): the brackets and the letter inside them
  'bracketed': [(30, 3, 8, 27, 87), (38, 5, 13, 20, 106), (56, 5, 6, 25, 62)] + fig,
  # 'e 3,824' (Galway 1891 p.24): a bare x-height letter before the figures
  'letter': [(42, 11, 10, 15, 85)] + fig,
  # '(f)349' (Antrim 1901 p.14): the italic f and the closing bracket print as one piece
  'merged': [(38, 4, 7, 27, 85), (46, 4, 22, 28, 215), (70, 5, 13, 21, 149), (84, 5, 14, 22, 140), (98, 5, 14, 22, 177)],
  # '(c)3,978' (Galway 1891 p.42): both brackets found, the '3,' (one tall piece with its comma) stays
  'closed': [(39, 5, 8, 25, 75), (71, 5, 17, 26, 163), (60, 6, 9, 25, 83), (89, 6, 12, 21, 123), (102, 6, 11, 22, 104), (114, 6, 12, 21, 139), (48, 11, 11, 15, 79)],
  # '11' with a speck under the second 1 (Fermanagh 1851 p.13): no trailing bracket
  'speck11': [(86, 3, 10, 21, 69), (100, 3, 9, 25, 79)],
  # '48' of a light face (Leitrim 1911 p.45): the 4's stem is no bracket
  'stem48': [(93, 6, 4, 21, 53), (103, 6, 12, 18, 64), (102, 20, 6, 7, 22)],
  # '3,069' in pieces (Leitrim 1851 p.14): not judged
  'pieces': [(50, 4, 6, 22, 59), (72, 5, 5, 21, 50), (80, 4, 7, 19, 47), (65, 6, 6, 20, 50), (101, 7, 6, 17, 40), (86, 12, 7, 14, 42)],
  # '(c) 21' (Wicklow 1891 p.23): the bracket, the c inside it and the closing bracket all go
  'inside': [(52, 7, 9, 25, 82), (73, 7, 10, 25, 87), (90, 7, 12, 20, 155), (104, 7, 11, 20, 111), (62, 12, 11, 15, 93)],
  # a raised glyph alone before the figures is left (a raised piece of a broken first figure
  # looks the same); a bracketed superscript goes with its brackets ('(a1) 25')
  'super': [(44, 6, 6, 9, 30)] + fig,
  'bracketed_super': [(20, 3, 8, 27, 87), (29, 11, 12, 14, 90), (42, 4, 5, 8, 25), (50, 3, 6, 27, 62)] + fig,
  # '(a)' alone (Cork 1911 p.36): a note mark and no figure
  'alone': [(14, 6, 7, 26, 69), (40, 6, 6, 26, 65), (23, 13, 13, 14, 94)],
  # after the figures only a bracket or a piece of a rule is cut away (the next column's mark):
  # a letter there is too like a piece of a broken last figure
  'trailing': fig[:-1] + [(121, 2, 5, 28, 60)],
  'trailing_letter': fig[:-1] + [(118, 11, 9, 13, 60)],
  # '(b) .' (Waterford 1891 p.28): the bracketed mark goes, the dot (no figure) stays
  'bracketed_dot': [(30, 3, 8, 27, 87), (38, 5, 13, 20, 106), (56, 5, 6, 25, 62), (100, 22, 5, 5, 25)],
  # '(a) .' (Donegal 1911 p.42): the mark goes, the dot (none) stays
  'alone_dot': [(35, 4, 6, 27, 71), (60, 5, 7, 26, 82), (43, 11, 14, 15, 105), (86, 21, 6, 5, 21)],
  # plain figures, and '11' (two thin ones) are never touched
  'plain': fig,
  'eleven': [(89, 5, 9, 21, 93), (104, 5, 9, 21, 93)],
  # a 5 broken in three (Tyrone 1891 p.17 '15'): interlocked pieces, no mark
  'broken5': [(89, 5, 9, 21, 93), (102, 5, 10, 11, 51), (106, 12, 7, 14, 45), (100, 17, 5, 8, 23)],
  # figures cut by the top of the box (a row cut too high): not judged
  'offbase': [(54, 0, 12, 21, 132), (75, 0, 10, 19, 88), (87, 0, 7, 20, 58), (94, 0, 18, 20, 193)],
}
res = {k: mark_components(v) for k, v in cases.items()}
# a leading 5 whose thin flag broke off as specks: its bowl looks like an x-height letter but has ink over it
ink = np.zeros((32, 128), np.uint8)
ink[13:26, 40:52] = 1            # the bowl
ink[5:8, 40:50] = 1              # specks of the flag over it
bowl = [(40, 13, 12, 13, 156), (63, 5, 14, 20, 162)]
res['flagless5_ink'] = mark_components(bowl, ink)
res['flagless5_noink'] = mark_components(bowl)
img = np.full((32, 128), 255, np.uint8)
img[13:26, 42:52] = 0            # 'e'
img[5:25, 63:77] = 0             # a figure
img[5:25, 86:99] = 0             # a figure
out = strip_marks(img)
res['strip'] = [int((out[:, 42:52] < 140).sum()), int((out[:, 63:99] < 140).sum()) == int((img[:, 63:99] < 140).sum())]
# the same cell on a dithered, shaded background: clots of the shading look like marks, left alone
shaded = img.copy()
for k in range(16):
    shaded[2 + (k % 4) * 7, 2 + k * 2] = 0
res['shaded'] = bool((strip_marks(shaded) == shaded).all())
print(json.dumps(res))`);
  if (!out) return;
  assert.deepEqual(out.bracketed, [0, 1, 2]);
  assert.deepEqual(out.letter, [0]);
  assert.deepEqual(out.merged, [0, 1]);
  assert.deepEqual(out.closed, [0, 2, 6]);
  assert.deepEqual(out.speck11, []);
  assert.deepEqual(out.stem48, []);
  assert.deepEqual(out.pieces, []);
  assert.deepEqual(out.inside, [0, 1, 4]);
  assert.deepEqual(out.super, []);
  assert.deepEqual(out.bracketed_super, [0, 1, 2, 3]);
  assert.deepEqual(out.alone, [0, 1, 2]);
  assert.deepEqual(out.alone_dot, [0, 1, 2]);
  assert.deepEqual(out.trailing, [4]);
  assert.deepEqual(out.trailing_letter, []);
  assert.deepEqual(out.bracketed_dot, [0, 1, 2]);
  assert.deepEqual(out.plain, []);
  assert.deepEqual(out.eleven, []);
  assert.deepEqual(out.broken5, []);
  assert.deepEqual(out.offbase, []);
  assert.deepEqual(out.flagless5_ink, []);
  assert.deepEqual(out.flagless5_noink, [0]);
  assert.deepEqual(out.strip, [0, true]);
  assert.equal(out.shaded, true);
});

test('pass 2 review 29 Nov: a name wrapped over two lines (second line set in) is one row, a centred heading is not', (t) => {
  const out = py(t, `
from townland_census_pass2 import wrapped
u = 30
text = {'label': 'Dristernan and', 'label_x': 353, 'unit': u}
second = {'label': 'Dredolt', 'label_x': 387, 'unit': u}
flush = {'label': 'Aghnahoo', 'label_x': 352, 'unit': u}
heading = {'label': 'Killeen Parish', 'label_x': 520, 'unit': u}
total = {'label': 'Total', 'label_x': 400, 'unit': u}
caps = {'label': 'CLONMANY D', 'label_x': 353, 'unit': u}
margin = {'label': 'Faithlegg Pe', 'label_x': 320, 'unit': u}
print(json.dumps([wrapped(text, second), wrapped(text, flush), wrapped(heading, flush), wrapped(text, total), wrapped(caps, second), wrapped(text, second, 352), wrapped(margin, second, 352)]))`);
  if (!out) return;
  assert.deepEqual(out, [true, false, false, false, false, true, false]);
});

test('pass 2 review 29 Nov: a registrar\'s district total whose small-capital TOTAL was misread is no townland', (t) => {
  const out = py(t, `
from townland_census_pass2 import RE_DIST_TOTAL, RE_TOTAL_SC
dist = ['HAM D. Tora', 'No, 2D. Torazt', 'TARBERT D. Tort', 'CLOGHEEN D. Torn', 'D. Toray', 'Ballyduff', 'Tonagh']
alone = ['TovaL', 'Tovar', 'TorvaL', 'TorTaL', 'Tora', 'Toar', 'Toman', 'Noman', 'YoTAL', 'Tora Townland', 'Toome', 'Tom', 'Torr']
print(json.dumps([[bool(RE_DIST_TOTAL.search(l)) for l in dist], [bool(RE_TOTAL_SC.match(l)) for l in alone]]))`);
  if (!out) return;
  assert.deepEqual(out[0], [true, true, true, true, true, false, false]);
  assert.deepEqual(out[1], [true, true, true, true, true, true, true, true, true, false, false, false, false]);
});

test('pass 2 review 29 Nov: a parish heading whose P.: or PARISH: was misread is still a heading', (t) => {
  const out = py(t, `
from townland_census_pass2 import RE_PARISH_MARK_LOOSE as R
heads = ['Macurratty Py:', 'Kiva Po:', 'KILCOLMANBANE P,,', 'BALLYMASCANLAN Pan.', 'WanD PaRIsu!', 'Terrarovenr Py:']
names = ['Ballycreen,', 'Pollwitch', 'Parkmore', 'Pound Park', 'Moneypoint', 'Kilcolman', 'Islands in Strangford Lough:']
print(json.dumps([[bool(R.search(l)) for l in heads], [bool(R.search(l)) for l in names]]))`);
  if (!out) return;
  assert.deepEqual(out[0], [true, true, true, true, true, true]);
  assert.deepEqual(out[1], [false, false, false, false, false, false, false]);
});
