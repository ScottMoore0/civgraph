// One id, one area (packages/maps-pipeline/src/area-ids.mjs, 8 Dec 2026). Counties of Ireland was
// joined from two files that both numbered from 1, so "Armagh" was written over Kildare.
//
//   node --test tests/unit/area-ids.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { areaIds, areaNameKey, describeClashes, idClashes } from '@civgraph/maps-pipeline/area-ids.mjs';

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

test('the county map knows each county by its name, and still answers to the old number', () => {
  const { layers } = JSON.parse(readFileSync(new URL('../../render/metadata/maps-test.json', import.meta.url), 'utf8'));
  const layer = layers.find((/** @type {{ id: string }} */ l) => l.id === 'counties-ireland-vector');
  assert.equal(layer.promoteId, 'COUNTY');
  assert.equal(layer.spatialIdProperty, 'OBJECTID');
  assert.equal(new Set(layer.categoricalValues.COUNTY).size, 32);
});
