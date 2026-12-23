// Phelim Birch's Munster electoral divisions 1986, 1994 and 1997 (eds-munster-1986, -1994, -1997):
// the tiles draw one area a division, 1,182, from the download's 1,200 pieces
// (scripts/ingest/idb-phelim/munster_eds_1986_97_areas.py). Until 23 Dec 2026 they joined pieces
// by English name and county alone (1,179), which made one area of each of three pairs of
// different divisions; the owner approved separating them (23 Dec 2026, item 1d). Each area keeps
// the id (civ_fid) it had, and the three divided off take 1179 to 1181.
//
//   node --test munster-eds-1986-97-areas.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { repoPath } from '@civgraph/config/node';
import { OLD_PMTILES_PREFIX } from '@civgraph/core/layer-renames.mjs';

const YEARS = ['1986', '1994', '1997'];
const AREAS = 1182;
/** @param {string} rel */
const readJson = (rel) => JSON.parse(readFileSync(repoPath(rel), 'utf8'));
/** The three pairs: each id with its English name and county. */
const PAIRS = [
  { name: 'CLONEA', county: 'WATERFORD', ids: ['258', '1179'] },
  { name: 'CULLEN', county: 'CORK', ids: ['1037', '1180'] },
  { name: 'BEALANAGEARY', county: 'CORK', ids: ['1087', '1181'] }
];

test('each layer\'s label points are one a division: 1,182, from the 23 Dec source', () => {
  const record = readJson('data/database/label-points.json').layers;
  for (const year of YEARS) {
    const entry = record[`eds-munster-${year}-vector`];
    assert.equal(entry.features, AREAS, year);
    assert.equal(entry.source, `render/source-cache/vector-intake/eds-munster-${year}-2026-12-23.fgb`, year);
  }
});

test('the layers read the rebuilt tiles and label points, under new keys', () => {
  const layers = readJson('render/metadata/maps-test.json').layers;
  for (const year of YEARS) {
    const layer = layers.find((/** @type {{ id: string }} */ l) => l.id === `eds-munster-${year}-vector`);
    assert.ok(layer, year);
    assert.equal(layer.promoteId, 'civ_fid');
    assert.match(layer.tileUrl, new RegExp(`/eds-munster-${year}-vector-2026-12-23\\.pmtiles$`));
    assert.equal(layer.tilePackage.r2Key, `${OLD_PMTILES_PREFIX}eds-munster-${year}-vector-2026-12-23.pmtiles`);
    assert.match(layer.labelPointsUrl, new RegExp(`/eds-munster-${year}-vector-2026-12-23\\.labels\\.geojson$`));
  }
});

test('the feature index has one entry an area, with the ids 0 to 1181, and tells each pair apart', () => {
  for (const year of YEARS) {
    /** @type {{ name: string, id: string }[]} */
    const entries = readJson(`data/database/spatial-index/eds-munster-${year}.json`);
    assert.equal(entries.length, AREAS, year);
    assert.deepEqual(entries.map((e) => Number(e.id)).sort((a, b) => a - b), [...Array(AREAS).keys()], year);
    assert.equal(new Set(entries.map((e) => e.name)).size, AREAS, `${year}: every name is told apart`);
    const byId = new Map(entries.map((e) => [e.id, e.name]));
    for (const pair of PAIRS) {
      const names = pair.ids.map((id) => byId.get(id));
      for (const name of names) assert.ok(name?.startsWith(`${pair.name} (${pair.county}`), `${year} ${pair.name}: ${name}`);
      assert.notEqual(names[0], names[1], `${year} ${pair.name}`);
    }
  }
});

test('the catalogue counts 1,182 areas for each map', () => {
  const counts = readJson('data/database/map-feature-counts.json');
  const table = counts.counts || counts;
  for (const year of YEARS) assert.equal(table[`eds-munster-${year}`], AREAS, year);
});
