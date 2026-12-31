// scripts/build/timeline-changes.py and the divisions our project put into an edition's file after
// its author drew it (config/timeline-added-units.json). On 29 Dec 2026 seven of them read "first
// drawn in this edition" on the step to 1 Apr 1950, because the editions on either side had not got
// them yet, though each division had stood for years.
//
//   Run with node --test on this file. Needs python with geopandas (the first test is skipped without).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const REPO = new URL('../..', import.meta.url);

/** @param {import('node:test').TestContext} t @param {string} body */
function py(t, body) {
  const code = ['import json, runpy, warnings', "warnings.filterwarnings('ignore')",
    "m = runpy.run_path('scripts/build/timeline-changes.py')", body].join('\n');
  const res = spawnSync(process.env.CIVGRAPH_PYTHON || 'python', ['-c', code], { encoding: 'utf8', cwd: REPO });
  if (res.error) { t.skip(`no python (${res.error.message})`); return null; }
  if (res.status !== 0 && /No module named '(geopandas|pandas|shapely|pyogrio)'/.test(res.stderr)) { t.skip('no geopandas'); return null; }
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout.trim().split('\n').pop() || 'null');
}

test('timeline changes: a division added to one edition is not said to be first drawn or no longer drawn, nor makes a neighbour so', (t) => {
  const out = py(t, `
import geopandas as gpd, numpy as np, pandas as pd, shapely
sq = lambda x, y=0: shapely.box(x * 1000, y * 1000, x * 1000 + 1000, y * 1000 + 1000)
wide = shapely.box(0, 1000, 100000, 101000)
def orphans(units, compared, before, added):
    g = gpd.GeoDataFrame({'geometry': units}, crs='EPSG:2157')
    f = lambda x: np.array(x, dtype=bool)
    return m['drawn_once'](g, f(compared), f(before), f(added), wide.area * 2)
units = [wide, sq(1), sq(2), sq(3)]
print(json.dumps({
  'rows': m['added_units'](['BALLYKEEL', 'GLYNN', 'BALLYKEEL'], 'ded-1950-04-01').tolist(),
  'plain': orphans(units, [1, 0, 1, 1], [1, 0, 1, 1], [0, 0, 0, 0]),
  'added': orphans(units, [1, 0, 1, 1], [1, 0, 1, 1], [0, 1, 0, 0]),
  'neighbourNowCompared': orphans(units, [1, 1, 1, 1], [1, 0, 1, 1], [0, 0, 0, 0]),
  'cover': m['without_added'](pd.DataFrame({'i': [0, 1], 'other': [0, 1], 'area': [1.0, 1.0]}), np.array([False, False]), np.array([False, True]), np.array([1.0, 1.0])).tolist()}))`);
  if (out) assert.deepEqual(out, { rows: [false, true, true], plain: [1], added: [], neighbourNowCompared: [], cover: [true, false] });
});

test('timeline changes: no step on the site says a division we added is first drawn or no longer drawn', () => {
  const read = (/** @type {string} */ path) => JSON.parse(readFileSync(new URL(path, REPO), 'utf8'));
  const { maps } = read('config/timeline-added-units.json');
  const steps = read('data/timeline-changes/manifest.json').pairs;
  assert.ok(Object.keys(maps).length >= 7);
  for (const [id, names] of Object.entries(maps)) {
    const beside = steps.filter((/** @type {any} */ p) => p.path && (p.fromMapId === id || p.toMapId === id));
    assert.ok(beside.length, id);
    for (const step of beside) {
      const said = read(step.path).changes.filter((/** @type {any} */ c) => c.type === 'appeared' || c.type === 'disappeared').map((/** @type {any} */ c) => c.to || c.from);
      assert.deepEqual(said.filter((/** @type {string} */ n) => names.includes(n)), [], step.id);
    }
  }
});
