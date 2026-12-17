// One id, one area (packages/maps-pipeline/src/area-ids.mjs, 8 Dec 2026). Counties of Ireland was
// joined from two files that both numbered from 1, so "Armagh" was written over Kildare.
//
//   node --test area-ids.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { areaIds, areaNameKey, describeClashes, idClashes } from '@civgraph/maps-pipeline/area-ids.mjs';
import { followFeatureIdRedirect } from '@civgraph/map/src/app/url-compat.mjs';
import { COMPACT_LAYER_FIELDS, compactLayer } from '@civgraph/core/layer-index.js';

/** @type {{ layers: Array<{ id: string, featureIdRedirects?: Record<string, string>, [field: string]: unknown }> }} */
const render = JSON.parse(readFileSync(new URL('../../render/metadata/maps-test.json', import.meta.url), 'utf8'));

test('an id that covers two counties is a clash', () => {
  const rows = [{ id: 3, name: 'KILDARE' }, { id: 3, name: 'ARMAGH' }, { id: 9, name: 'CORK' }];
  assert.deepEqual(idClashes(rows), [{ id: '3', names: ['KILDARE', 'ARMAGH'] }]);
  assert.equal(describeClashes(idClashes(rows)), '3 is KILDARE and ARMAGH');
});

test('an area in several pieces, or spelt two ways, is not a clash', () => {
  assert.deepEqual(idClashes([
    { id: 1, name: 'ARDS' }, { id: 1, name: 'ARDS' },
    { id: 2, name: 'Dún na nGall' }, { id: 2, name: 'DUN NA  NGALL' },
    { id: 4, name: "Ballyboy's" }, { id: '4', name: 'Ballyboy’s' },
    { id: null, name: 'DOCK' }, { id: null, name: 'CASTLE' },
    { id: 5, name: null }, { id: 5, name: 'Howth' }
  ]), []);
  assert.equal(areaNameKey('Wicklow Urban (Abbey)'), 'wicklow-urban-abbey');
});

test('only an area whose id clashes or is missing gets a new id', () => {
  assert.deepEqual(areaIds([
    { id: 3327, name: 'DOUGLAS', code: '18086' },
    { id: 3327, name: 'BLACKROCK', code: '18086' },
    { id: null, name: 'DOCK', code: '20004' },
    { id: 12, name: 'COBH', code: '1' },
    { id: 12, name: 'Cobh', code: '1' }
  ]), ['3327-douglas', '3327-blackrock', '20004-dock', '12', '12']);
  assert.throws(() => areaIds([{ id: null, name: 'DOCK' }]), /No area id/);
  assert.throws(() => areaIds([{ id: 1, name: 'A' }, { id: 1, name: '7' }]), /No area id/);
});

test('a map with no id at all numbers its areas by row, so two of one name stay two', () => {
  assert.deepEqual(areaIds([
    { id: null, name: 'RATHCOONEY', code: 0 },
    { id: null, name: "St. MARY'S", code: 1 },
    { id: null, name: 'RATHCOONEY', code: 2 }
  ]), ['0-rathcooney', '1-st-mary-s', '2-rathcooney']);
});

test('the county map knows each county by its name, and still answers to the old number', () => {
  const layer = render.layers.find((/** @type {{ id: string }} */ l) => l.id === 'counties-ireland-vector');
  assert.equal(layer.promoteId, 'COUNTY');
  assert.equal(layer.spatialIdProperty, 'OBJECTID');
  assert.equal(new Set(layer.categoricalValues.COUNTY).size, 32);
});

// Retired area ids (R13): an id a map published, whose area was then joined into another, answers as
// the id it became. The ledger (data/database/retired-feature-ids.json) and each layer's
// featureIdRedirects (the render metadata, which the map app follows) must say the same thing.
const ledger = JSON.parse(readFileSync(new URL('../../data/database/retired-feature-ids.json', import.meta.url), 'utf8'));
const layersById = new Map(render.layers.map((layer) => [layer.id, layer]));

test('followFeatureIdRedirect follows a retired id, a chain, and leaves the rest', () => {
  const redirects = { a: 'b', b: 'c', 'x-1': '7' };
  assert.equal(followFeatureIdRedirect(redirects, 'a'), 'c');
  assert.equal(followFeatureIdRedirect(redirects, 'x-1'), '7');
  assert.equal(followFeatureIdRedirect(redirects, 'c'), 'c');
  assert.equal(followFeatureIdRedirect(redirects, 875), '875');
  assert.equal(followFeatureIdRedirect(null, 'a'), 'a');
  assert.equal(followFeatureIdRedirect({}, ''), '');
});

test('followFeatureIdRedirect gives a looping id back unchanged', () => {
  assert.equal(followFeatureIdRedirect({ a: 'b', b: 'a' }, 'a'), 'a');
  assert.equal(followFeatureIdRedirect({ a: 'a' }, 'a'), 'a');
  assert.equal(followFeatureIdRedirect({ a: '' }, 'a'), 'a');
});

test('every retired area id is a redirect of its layer, to an id that is not itself retired', () => {
  assert.ok(Array.isArray(ledger.rows) && ledger.rows.length > 0);
  const seen = new Set();
  for (const row of ledger.rows) {
    for (const field of ['layer', 'id', 'to', 'retired', 'reason', 'approval']) assert.ok(row[field], `${row.id}: ${field}`);
    assert.match(row.retired, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(!seen.has(`${row.layer} ${row.id}`), `${row.layer} ${row.id} is listed twice`);
    seen.add(`${row.layer} ${row.id}`);
    const layer = layersById.get(row.layer);
    assert.ok(layer, `${row.layer} is a layer of the render metadata`);
    assert.equal(layer.featureIdRedirects?.[row.id], row.to, `${row.layer}: ${row.id} redirects to ${row.to}`);
    assert.equal(followFeatureIdRedirect(layer.featureIdRedirects, row.id), row.to, `${row.id} ends at ${row.to}`);
  }
});

test('every featureIdRedirects entry of a layer has a ledger row, and reaches the map app', () => {
  const listed = new Set(ledger.rows.map((/** @type {{ layer: string, id: string }} */ row) => `${row.layer} ${row.id}`));
  for (const layer of render.layers) {
    for (const id of Object.keys(layer.featureIdRedirects || {})) {
      assert.ok(listed.has(`${layer.id} ${id}`), `${layer.id}: ${id} is retired without a ledger row`);
    }
    if (layer.featureIdRedirects) assert.deepEqual(compactLayer(layer)['featureIdRedirects'], layer.featureIdRedirects);
  }
  assert.ok(COMPACT_LAYER_FIELDS.includes('featureIdRedirects'));
});
