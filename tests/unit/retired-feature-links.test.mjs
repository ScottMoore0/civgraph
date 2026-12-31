// A link to an area by an id its map has retired selects the area by the id it became, under the area's
// own name (R13): Leix, once Laoighis, on the Republic's council maps up to 1957 (owner, 26 Dec 2026).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Test2MapLibreMainAdapter } from '@civgraph/map/app/maplibre-main-adapter.js';
import { repoPath } from '@civgraph/config/node';

/** @type {Array<{ id: string, featureIdRedirects?: Record<string, string>, categoricalValues?: { ENGLISH?: string[] } }>} */
const layers = JSON.parse(readFileSync(repoPath('render/metadata/maps-test.json'), 'utf8')).layers;
const OLD = 'LAOIGHIS COUNTY COUNCIL';
const NOW = 'LEIX COUNTY COUNCIL';

/**
 * A map with one layer loaded, on which an area is drawn once the view has been framed.
 * @param {string} mapId
 */
function mapWith(mapId) {
  const config = layers.find((layer) => layer.id === `${mapId}-vector`);
  const state = { testLayerId: `${mapId}-vector`, config, loadedIndices: new Set(), featureNames: new Map(), featureVisibility: new Map(), featureProperties: new Map(), featureGeometry: new Map() };
  /** @type {unknown[]} */
  const selected = [];
  let framed = false;
  const host = Object.assign(Object.create(Test2MapLibreMainAdapter.prototype), {
    layerStates: new Map([[mapId, state]]),
    renderer: { layers: new Map([[state.testLayerId, { config }]]) },
    map: { queryRenderedFeatures: () => (framed ? [{ id: NOW, properties: { ENGLISH: NOW } }] : []) },
    getQueryableLayerIds: () => ['fill'],
    normalizeRenderedFeature: (/** @type {{ id: string, properties: object }} */ f) => ({ ...f, featureName: f.id }),
    ensurePartialFeatureState() {},
    applyPartialFeatureFilter() {},
    fitToBounds() { framed = true; },
    async waitForMapRender() {},
    highlightFeature: (/** @type {string} */ _map, /** @type {unknown} */ id) => selected.push(id),
  });
  return { host, state, selected };
}

test('a saved link to the Laois council by its old name selects it on each of the nine maps', async () => {
  for (const year of [1930, 1931, 1941, 1942, 1944, 1950, 1953, 1955, 1957]) {
    const mapId = `local-authorities-${year}`;
    for (const [id, name] of [[OLD, OLD], [NOW, NOW]]) {
      const { host, state, selected } = mapWith(mapId);
      const { feature } = await host.loadSingleFeature({ id: mapId }, id, name, [-8, 52, -7, 53]);
      assert.deepEqual(selected, [NOW], `${year}: ${id}`);
      assert.deepEqual([feature.id, feature.name, feature.properties.name], [NOW, NOW, NOW], `${year}: ${id}`);
      assert.deepEqual([...state.featureNames], [[NOW, NOW]], `${year}: ${id}`);
      assert.equal(host.findRenderedFeature(mapId, id)?.id, NOW, `${year}: a feature page's address`);
    }
  }
});

test('from 1965, where the council is Laoighis, its name is no redirect', () => {
  for (const year of [1965, 1966, 1977, 1980]) {
    const layer = layers.find((l) => l.id === `local-authorities-${year}-vector`);
    assert.equal(layer?.featureIdRedirects, undefined, String(year));
    assert.ok(layer?.categoricalValues?.ENGLISH?.includes(OLD), String(year));
  }
});
