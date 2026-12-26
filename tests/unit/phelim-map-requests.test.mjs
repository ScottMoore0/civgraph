// The maps Phelim Birch asked for on 24 December 2026 (approved by the owner on 26 December): each is drawn
// from its publisher's own file (scripts/ingest/idb-phelim/phelim_map_requests.py), with the names, sources
// and label fields of their descriptions document, and the maps they replace still open at their addresses.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { repoPath } from '@civgraph/config/node';
import { BARONY_PLACE_ALIASES } from '@civgraph/core/barony-place-aliases.js';
import { resolveEntitySlugAlias } from '@civgraph/core/entity-slug-aliases.js';

const readJson = (/** @type {string} */ rel) => JSON.parse(readFileSync(repoPath(rel), 'utf8'));
/** @typedef {{ id: string, name: string, labelProperty?: string, licence?: string, licenceReview?: string, provider: string[] }} MapRecord */
/** @typedef {{ id: string, labelProperty: string | null, promoteId: string, tileUrl: string, labelPointsUrl?: string, tilePackage: { sourceSha256: string } }} Layer */
/** @type {MapRecord[]} */
const maps = readJson('data/database/maps.json').maps;
/** @type {Layer[]} */
const layers = readJson('render/metadata/maps-test.json').layers;
const counts = readJson('data/database/map-feature-counts.json').counts;
const catalogue = readJson('data/catalogue/catalogue.json');
const about = readJson('data/catalogue/map-about.json');

/** @type {Array<{ id: string, name?: string, count: number, label: string | null, key: string }>} */
const REQUESTED = [
  { id: 'baronies-all-island', name: 'Baronies', count: 328, label: 'NAME_EN', key: 'OSM_ID' },
  { id: 'baronies-roi', name: 'Baronies (Republic of Ireland) (Ungeneralised)', count: 281, label: 'ENG_NAME_VALUE', key: 'BDY_ID' },
  { id: 'baronies-roi-20m', name: 'Baronies (Republic of Ireland) (Generalised 20m)', count: 280, label: 'ENGLISH', key: 'BY_ID' },
  { id: 'baronies-ni', name: 'Baronies (Northern Ireland)', count: 59, label: 'BAR_NAME', key: 'BAR_NAME' },
  { id: 'civil-parishes-all-island', name: 'Civil Parishes', count: 2509, label: 'NAME_EN', key: 'OSM_ID' },
  { id: 'civil-parishes-roi', name: 'Civil Parishes (Republic of Ireland)', count: 2556, label: 'ENG_NAME_VALUE', key: 'BDY_ID' },
  { id: 'civil-parishes-ni', name: 'Civil Parishes (Northern Ireland)', count: 275, label: 'PARISH', key: 'PARISH' },
  { id: 'env-noise-belfast-international-airport-lden', count: 20, label: null, key: 'civ_fid' },
  { id: 'translink-bus-stops-2026-11', count: 17275, label: 'CommonName', key: 'AtcoCode' },
];

for (const { id, name, count, label, key } of REQUESTED) {
  test(`${id}: record, tiles and count agree`, () => {
    const map = /** @type {MapRecord} */ (maps.find((m) => m.id === id));
    const layer = /** @type {Layer} */ (layers.find((l) => l.id === `${id}-vector`));
    if (name) assert.equal(map.name, name);
    assert.equal(map.labelProperty ?? null, label);
    assert.equal(layer.labelProperty, label);
    assert.equal(layer.promoteId, key);
    assert.ok(layer.tileUrl.endsWith(`/${id}-vector-2026-12-26.pmtiles`), layer.tileUrl);
    assert.match(layer.tilePackage.sourceSha256, /^[0-9a-f]{64}$/);
    assert.equal(counts[id], count);
    assert.equal(catalogue.maps[id].features, count);
  });
}

test('the maps they replace, and their parts, open the new ones', () => {
  for (const [old, now] of /** @type {const} */ ([
    ['baronies-all-ireland-ungeneralised', 'baronies-all-island'], ['baronies-all-ireland', 'baronies-all-island'],
    ['baronies', 'baronies-all-island'], ['roi-baronies', 'baronies-roi-20m'],
    ['civil-parishes-by-province', 'civil-parishes-all-island'], ['civil-parishes', 'civil-parishes-all-island'],
    ['civil-parishes-connacht', 'civil-parishes-all-island'], ['civil-parishes-leinster', 'civil-parishes-all-island'],
    ['civil-parishes-munster', 'civil-parishes-all-island'], ['civil-parishes-ulster', 'civil-parishes-all-island'],
  ])) assert.equal(catalogue.mapLinks[old]?.map, now, old);
});

test('the bus stops of November 2026 are the row\'s map, with the earlier dates as its versions', () => {
  const row = catalogue.series.find((/** @type {{ id: string }} */ s) => s.id === 'rail-and-public-transport-bus');
  const member = (/** @type {string} */ id) => row.members.find((/** @type {{ id: string }} */ m) => m.id === id);
  assert.equal(member('translink-bus-stops-2026-11').version, 'November 2026');
  for (const id of ['translink-bus-stops-2026', 'translink-bus-stops-2024']) {
    assert.equal(member(id).of, 'translink-bus-stops-2026-11');
    assert.equal(catalogue.maps[id].unit, 'Bus Stops');
  }
});

test('the Northern Ireland pair, which came with no licence, shows none', () => {
  for (const id of ['baronies-ni', 'civil-parishes-ni']) {
    const map = /** @type {MapRecord} */ (maps.find((m) => m.id === id));
    assert.equal(map.licence, undefined);
    assert.ok(map.licenceReview);
    assert.equal(catalogue.maps[id].licence, undefined, id);
    // Credited to OSNI, in OSNI's own words; never said to be under the Open Government Licence (owner, 26 Dec 2026).
    assert.deepEqual(map.provider, ['Land & Property Services (OSNI)']);
    const shown = JSON.stringify([map.references, about.maps[id]]);
    assert.match(shown, /share it on request, with the understanding that it is not an official product/, id);
    assert.doesNotMatch(shown, /OGL|Open Government/, id);
  }
});

test('every Browse page of the old barony map leads to a barony of the new one', () => {
  const ids = (/** @type {string} */ layer) => readJson(`render/metadata/feature-indexes/${layer}.json`).items
    .map((/** @type {{ id: string | number }} */ item) => String(item.id).replace('-', ''));
  const idOf = (/** @type {string} */ slug) => slug.slice(slug.lastIndexOf('-') + 1);
  const now = new Set(ids('baronies-all-island-vector'));
  assert.deepEqual(BARONY_PLACE_ALIASES.map(([old]) => idOf(old)), ids('baronies-all-ireland-ungeneralised-vector'), 'each old page once');
  for (const [old, slug] of BARONY_PLACE_ALIASES) {
    assert.ok(now.has(idOf(slug)), slug);
    assert.equal(resolveEntitySlugAlias('places', old), slug);
    assert.equal(resolveEntitySlugAlias('places', slug), slug, 'one step, no chain');
  }
});
