// A unit cut into several of its own name, or several of one name joined, in the timeline changes
// (scripts/build/timeline-changes.py). Waterford city was extended on 1 April 1944 into Kilbarry and
// Waterford Rural: Phelim Birch's file draws each in two parts that keep the name, and the step
// read "No boundary changes.".
//
//   Run with node --test on this file. Needs python with shapely (skipped without python).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

import { TimelineChangeMethods } from '../../packages/map/src/app/timeline/changes.js';

const REPO = new URL('../..', import.meta.url);

/**
 * The same-name changes between two lists of [name, polygon expression] units.
 * @param {import('node:test').TestContext} t @param {string} from @param {string} to
 * @returns {{ type: string, text: string, ha: number }[] | null}
 */
function splits(t, from, to) {
  const code = `
import json, runpy, warnings
warnings.filterwarnings('ignore')
import numpy as np, shapely
from shapely import box, union_all
m = runpy.run_path('scripts/build/timeline-changes.py')
class Geometry:
    def __init__(self, g): self.values = np.array(g, dtype=object)
class Edition:
    def __init__(self, units): self.names, self.geometry = [n for n, _ in units], Geometry([g for _, g in units])
a, b = Edition(${from}), Edition(${to})
area = {(i, j): x.intersection(y).area for i, x in enumerate(a.geometry.values) for j, y in enumerate(b.geometry.values) if x.intersection(y).area > 1}
yes = lambda e: np.ones(len(e.names), dtype=bool)
out = m['same_name_splits'](a, b, area, a.names, b.names, yes(a), yes(b))
print(json.dumps([{'type': c['type'], 'text': m['describe'](c, 0), 'ha': round(c['geom'].area / 10000, 1)} for c in out]))`;
  const res = spawnSync(process.env['CIVGRAPH_PYTHON'] || 'python', ['-c', code], { encoding: 'utf8', cwd: REPO });
  if (res.error) { t.skip(`no python (${res.error.message})`); return null; }
  if (res.status !== 0 && /No module named '(geopandas|shapely|pyogrio|numpy)'/.test(res.stderr)) { t.skip('no shapely'); return null; }
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout.trim().split('\n').pop() || 'null');
}

const WHOLE = "[('KILBARRY', box(0, 0, 4000, 2000))]";
const HALVES = "[('KILBARRY', box(0, 0, 1000, 2000)), ('KILBARRY', box(1000, 0, 4000, 2000))]";

test('timeline changes: one unit cut into two of its own name is a division, and the other way a merger', (t) => {
  const cut = splits(t, WHOLE, HALVES);
  if (cut) assert.deepEqual(cut, [{ type: 'divided', text: 'KILBARRY divided into KILBARRY and KILBARRY', ha: 200 }]);
  const joined = splits(t, HALVES, WHOLE);
  if (joined) assert.deepEqual(joined, [{ type: 'merged', text: 'KILBARRY and KILBARRY merged to form KILBARRY', ha: 200 }]);
});

test('timeline changes: a new part that touches only a smaller new part is counted', (t) => {
  // Ballyfermot in 1971: H lies beyond a smaller part, not next to the largest one.
  const cut = splits(t, WHOLE, "[('KILBARRY', box(0, 0, 2000, 2000)), ('KILBARRY', box(2000, 0, 2800, 2000)), ('KILBARRY', box(2800, 0, 4000, 2000))]");
  if (cut) assert.deepEqual(cut, [{ type: 'divided', text: 'KILBARRY divided into KILBARRY, KILBARRY and KILBARRY', ha: 400 }]);
});

test('timeline changes: same-named parts that are not a division stay out of the list', (t) => {
  const cases = {
    'both editions have the two units, and the line between them moves': [HALVES, "[('KILBARRY', box(0, 0, 1500, 2000)), ('KILBARRY', box(1500, 0, 4000, 2000))]"],
    'an island one file draws as a unit of its own': [
      "[('KILBARRY', union_all([box(0, 0, 1000, 2000), box(1500, 0, 4000, 2000)]))]",
      "[('KILBARRY', box(0, 0, 1000, 2000)), ('KILBARRY', box(1500, 0, 4000, 2000))]"],
    'a unit drawn twice': [WHOLE, "[('KILBARRY', box(0, 0, 4000, 2000)), ('KILBARRY', box(0, 0, 4000, 2000))]"],
    'a sliver along the edge': [WHOLE, "[('KILBARRY', box(0, 0, 4000, 40)), ('KILBARRY', box(0, 40, 4000, 2000))]"],
    'a part under four hectares': [WHOLE, "[('KILBARRY', box(0, 0, 150, 150)), ('KILBARRY', box(0, 0, 4000, 2000).difference(box(0, 0, 150, 150)))]"],
    'a part under another name': [WHOLE, "[('KILBARRY', box(0, 0, 1000, 2000)), ('BALLYNAKILL', box(1000, 0, 4000, 2000))]"],
  };
  for (const [what, [from, to]] of Object.entries(cases)) {
    const out = splits(t, /** @type {string} */ (from), /** @type {string} */ (to));
    if (out) assert.deepEqual(out, [], what);
  }
});

test('timeline changes: the list on the map names both units', () => {
  const app = /** @type {{ describeTimelineChange(change: unknown): string }} */ (/** @type {unknown} */ (new TimelineChangeMethods()));
  const change = { type: 'divided', from: 'KILBARRY', to: 'KILBARRY, KILBARRY', fromNames: ['KILBARRY'], toNames: ['KILBARRY', 'KILBARRY'], sameName: true };
  assert.match(app.describeTimelineChange(change), /^(kilbarry) divided into \1 and \1$/i);
  assert.match(app.describeTimelineChange({ ...change, type: 'merged', from: change.to, to: change.from, fromNames: change.toNames, toNames: change.fromNames }), /^(kilbarry) and \1 merged to form \1$/i);
});
