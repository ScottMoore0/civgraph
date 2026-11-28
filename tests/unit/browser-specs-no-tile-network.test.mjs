// Every browser spec takes `test` and `expect` from tests/browser/helpers/no-tile-network.cjs, which
// answers the base map's tile hosts with a blank tile and fails a test on any tile request that
// reaches a real server (28 Nov 2026: about 36 of the 51 specs fetched tile.openstreetmap.org).
//
//   node --test tests/unit/browser-specs-no-tile-network.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { basemapHosts } from '../../packages/map/src/renderer/basemap.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SPEC_DIRS = ['tests/browser', 'tests/catalogue'];
const specs = SPEC_DIRS.flatMap((dir) => readdirSync(path.join(ROOT, dir))
  .filter((name) => name.endsWith('.spec.cjs'))
  .map((name) => `${dir}/${name}`));

test('the browser suites have specs', () => {
  assert.ok(specs.length >= 40, `${specs.length} specs`);
});

test('no spec imports @playwright/test directly', () => {
  const direct = specs.filter((rel) => /require\(\s*['"]@playwright\/test['"]\s*\)|from\s+['"]@playwright\/test['"]/.test(readFileSync(path.join(ROOT, rel), 'utf8')));
  assert.deepEqual(direct, [], 'take test and expect from tests/browser/helpers/no-tile-network.cjs');
});

test('every spec takes test from the shared helper', () => {
  const missing = specs.filter((rel) => !/require\(\s*['"][./]+(browser\/)?helpers\/no-tile-network\.cjs['"]\s*\)/.test(readFileSync(path.join(ROOT, rel), 'utf8')));
  assert.deepEqual(missing, []);
});

test('the helper treats every base map host as a tile host', () => {
  const require = createRequire(import.meta.url);
  const { TILE_LIKE_HOST } = require('../browser/helpers/no-tile-network.cjs');
  // The guard's pattern catches a tile host the code does not name (yet): these are examples.
  for (const host of ['tile.openstreetmap.org', 'a.tile.opentopomap.org', 'tile-b.openstreetmap.fr', 'basemap.nationalmap.gov',
    'tiles.openfreemap.org', 'tiles.arcgis.com', 'basemaps.cartocdn.com', 'server.arcgisonline.com', 'tiles.stadiamaps.com']) {
    assert.match(host, TILE_LIKE_HOST, host);
  }
  for (const host of basemapHosts()) assert.match(host, TILE_LIKE_HOST, `${host} (basemapHosts) looks like a tile host`);
  for (const host of ['127.0.0.1', 'data.civgraph.net', 'nominatim.openstreetmap.org', 'photon.komoot.io', 'api.postcodes.io']) {
    assert.doesNotMatch(host, TILE_LIKE_HOST, host);
  }
});
