// Every election's contests on the Elections app's map (/elections/map/): no two contests of an
// election have one area's key, so none is coloured with another's result. Two electoral areas named
// Athlone (Roscommon and Westmeath, 2009) had: joined by name, both showed Westmeath's.
// Read from the local records build's bundles, as the page gets them. Skipped without a build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { bundleAreas } from '../../site/apps/elections/lib/map-modes.js';

const DIR = path.join(REPO_ROOT, 'tmp/records/elections');
const skip = !existsSync(DIR) && 'no records build (npm run records:build)';

/** Contests the boundary map draws as one area, as their source counted them apart. Not elections: the page does not list them. */
const ONE_AREA = new Map([['ireland-referendum__1999-06-11-recognition-for-local-government', ['CORK COUNTY COUNCIL']]]);

test('no two contests of an election have one area of its map', { skip }, () => {
  let councils = 0;
  /** @type {string[]} */
  const byId = [];
  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.json'))) {
    const key = file.replace(/\.json$/, '');
    const bundle = JSON.parse(readFileSync(path.join(DIR, file), 'utf8'));
    if (!bundle.layerId || !Array.isArray(bundle.results)) continue;
    if (/local|council/.test(key.split('__')[0] || '') && bundle.results.some((/** @type {{ matched?: boolean }} */ r) => r.matched)) councils += 1;
    /** @type {Map<string, string[]>} */
    const contests = new Map();
    for (const a of bundleAreas(bundle)) {
      if (!a.feature) continue;
      for (const area of [a.feature, ...(a.parts || [])]) contests.set(area, [...(contests.get(area) || []), a.name]);
    }
    const shared = [...contests].filter(([, names]) => names.length > 1);
    assert.deepEqual(shared.map(([area]) => area), ONE_AREA.get(key) || [], `${key}: ${JSON.stringify(shared)}`);
    if (bundle.results.some((/** @type {{ featureNameShared?: boolean }} */ r) => r.featureNameShared)) byId.push(key);
  }
  assert.ok(councils > 200, `${councils} council elections read (259 on 26 Dec 2026)`);
  assert.ok(byId.includes('ireland-local__2009-06-05'), 'the two Athlones are found by id');
});
