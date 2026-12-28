// The spatial index's entries, one per unit (packages/maps-pipeline/src/spatial-index.mjs), and the
// rebuilt maps' files (scripts/build/build-spatial-index.mjs, config/spatial-index-sources.json):
// 28 Nov 2026, Wards 1993 listed 568 entries for 582 wards, the lost May 2026 tool having kept one
// entry per name.
//
//   node --test spatial-index-entries.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  areaOfUnits, geometryBbox, groupUnits, interiorPoint, pointInGeometry, pythonJson, replaceMapEntries, unionBboxes, unitEntries
} from '@civgraph/maps-pipeline/spatial-index.mjs';
import { featureBoundsFromSpatial } from '@civgraph/map/src/app/feature-bounds.mjs';

const square = (x, y, size = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]] });
const feature = (properties, geometry) => ({ properties, geometry });

test('a geometry\'s box, and the union of boxes', () => {
  assert.deepEqual(geometryBbox(square(1, 2, 3)), [1, 2, 4, 5]);
  assert.deepEqual(geometryBbox({ type: 'MultiPolygon', coordinates: [square(0, 0).coordinates, square(5, 5).coordinates] }), [0, 0, 6, 6]);
  assert.equal(geometryBbox(null), null);
  assert.deepEqual(unionBboxes([[0, 0, 1, 1], null, [2, -1, 3, 0.5]]), [0, -1, 3, 1]);
  assert.equal(unionBboxes([]), null);
});

test('points in polygons, holes left out, and a point inside a concave polygon', () => {
  const holed = { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]] };
  assert.equal(pointInGeometry([1, 1], holed), true);
  assert.equal(pointInGeometry([5, 5], holed), false);
  assert.equal(pointInGeometry([11, 5], holed), false);
  // A C shape: its box's centre is outside it.
  const c = { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 2], [2, 2], [2, 8], [10, 8], [10, 10], [0, 10], [0, 0]]] };
  const p = interiorPoint(c);
  assert.ok(p && pointInGeometry(p, c), `interior point ${p}`);
  assert.equal(interiorPoint(null), null);
});

test('units: features grouped by id, parts\' boxes joined, unnamed and id-less features left out', () => {
  const units = groupUnits([
    feature({ ID: 7, NAME: 'KILLOUGH' }, square(0, 0)),
    feature({ ID: 7, NAME: 'KILLOUGH' }, square(5, 5, 0.01)),
    feature({ ID: 8, NAME: '  GLEBE ' }, square(20, 20)),
    feature({ ID: '', NAME: 'NO ID' }, square(1, 1)),
    feature({ ID: 9, NAME: '' }, square(1, 1))
  ], { idField: 'ID', nameField: 'NAME' });
  assert.deepEqual(units.map((u) => [u.id, u.name, u.bbox]), [['7', 'KILLOUGH', [0, 0, 5.01, 5.01]], ['8', 'GLEBE', [20, 20, 21, 21]]]);
});

test('a shared name takes its qualifier, or its id when the qualifier does not tell the units apart', () => {
  const units = groupUnits([
    feature({ ID: 1, NAME: 'CENTRAL' }, square(0, 0)),
    feature({ ID: 2, NAME: 'Central' }, square(10, 0)),
    feature({ ID: 3, NAME: 'GLEBE' }, square(20, 0)),
    feature({ ID: 4, NAME: 'GLEBE' }, square(30, 0)),
    feature({ ID: 5, NAME: 'KILLOUGH' }, square(40, 0))
  ], { idField: 'ID', nameField: 'NAME' });
  const council = { 1: 'BELFAST', 2: 'LARNE', 3: 'DERRY', 4: 'DERRY', 5: 'DOWN' };
  const entries = unitEntries('wards-1993', units, (u) => council[u.id]);
  assert.deepEqual(entries.map((e) => e.name), ['CENTRAL (BELFAST)', 'Central (LARNE)', 'GLEBE (DERRY, 3)', 'GLEBE (DERRY, 4)', 'KILLOUGH']);
  assert.deepEqual(entries[0], { name: 'CENTRAL (BELFAST)', mapId: 'wards-1993', bbox: [0, 0, 1, 1], id: '1' });
  assert.deepEqual(unitEntries('m', units.slice(0, 2)).map((e) => e.name), ['CENTRAL (1)', 'Central (2)']);
});

test('a unit\'s area by a point inside its largest part', () => {
  const units = groupUnits([feature({ ID: 1, NAME: 'A' }, square(1, 1)), feature({ ID: 2, NAME: 'B' }, square(12, 1)), feature({ ID: 3, NAME: 'C' }, square(50, 50))], { idField: 'ID', nameField: 'NAME' });
  const areas = [{ name: 'WEST', geometry: square(0, 0, 10) }, { name: 'EAST', geometry: square(10, 0, 10) }];
  assert.deepEqual([...areaOfUnits(units, areas)], [['1', 'WEST'], ['2', 'EAST'], ['3', null]]);
});

test('one map\'s entries are replaced where they stood, the others kept in order', () => {
  const list = [{ mapId: 'a', n: 1 }, { mapId: 'b', n: 1 }, { mapId: 'b', n: 2 }, { mapId: 'c', n: 1 }];
  assert.deepEqual(replaceMapEntries(list, 'b', [{ mapId: 'b', n: 9 }]), [{ mapId: 'a', n: 1 }, { mapId: 'b', n: 9 }, { mapId: 'c', n: 1 }]);
  assert.deepEqual(replaceMapEntries(list, 'z', [{ mapId: 'z', n: 1 }]).at(-1), { mapId: 'z', n: 1 });
});

test('Python-style JSON, as _names.json and _manifest.json are written', () => {
  assert.equal(pythonJson([{ name: 'Ceanannas Mór', mapId: 'x', n: 1.5, b: [1, 2] }]), '[{"name": "Ceanannas Mór", "mapId": "x", "n": 1.5, "b": [1, 2]}]');
  const manifest = readFileSync(new URL('../../data/database/spatial-index/_manifest.json', import.meta.url), 'utf8');
  assert.equal(pythonJson(JSON.parse(manifest)), manifest, 'the manifest round-trips byte for byte');
});

// The rebuilt index: every map config/spatial-index-sources.json lists has one entry per unit,
// each with an id, names unique, and the same entries in the names index and spatial-index.json.
const sources = JSON.parse(readFileSync(new URL('../../config/spatial-index-sources.json', import.meta.url), 'utf8')).maps;
const names = JSON.parse(readFileSync(new URL('../../data/database/spatial-index/_names.json', import.meta.url), 'utf8'));
const full = JSON.parse(readFileSync(new URL('../../data/database/spatial-index.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../../data/database/spatial-index/_manifest.json', import.meta.url), 'utf8'));

for (const { mapId } of sources) {
  test(`${mapId}: one entry per unit, each with an id and a name of its own, in every index file`, () => {
    const entries = JSON.parse(readFileSync(new URL(`../../data/database/spatial-index/${mapId}.json`, import.meta.url), 'utf8'));
    assert.ok(entries.length > 0);
    assert.ok(entries.every((e) => e.mapId === mapId && e.id && e.name && e.bbox?.length === 4), 'every entry has its map, id, name and box');
    assert.equal(new Set(entries.map((e) => e.id)).size, entries.length, 'ids unique');
    assert.equal(new Set(entries.map((e) => e.name.toLowerCase())).size, entries.length, 'names unique');
    assert.deepEqual(names.filter((e) => e.mapId === mapId), entries.map(({ name, id }) => ({ name, mapId, id })));
    assert.deepEqual(full.features.filter((e) => e.mapId === mapId), entries);
    assert.equal(manifest.maps.find((m) => m.id === mapId)?.featureCount, entries.length);
    // Every entry frames, by its id and by its name (feature links and search results).
    for (const e of entries) {
      assert.deepEqual(featureBoundsFromSpatial(entries, mapId, e.id, null), e.bbox, `${e.name} by id`);
      assert.deepEqual(featureBoundsFromSpatial(entries, mapId, null, e.name), e.bbox, `${e.name} by name`);
    }
  });
}

test('Wards 1993: all 582 wards, the 14 once lost among them', () => {
  const entries = JSON.parse(readFileSync(new URL('../../data/database/spatial-index/wards-1993.json', import.meta.url), 'utf8'));
  assert.equal(entries.length, 582);
  const central = entries.filter((e) => /^CENTRAL \(/.test(e.name)).map((e) => e.name).sort();
  assert.deepEqual(central, ['CENTRAL (ARDS)', 'CENTRAL (COLERAINE)', 'CENTRAL (LARNE)']);
  // KILLOUGH's box is the ward's, not the 40 m fragment the old index kept.
  const killough = entries.find((e) => e.name === 'KILLOUGH');
  assert.ok(killough && killough.bbox[2] - killough.bbox[0] > 0.01, JSON.stringify(killough));
});

test('each rebuilt map\'s render layer finds a feature by the index\'s id (promoteId or spatialIdProperty)', () => {
  const layers = JSON.parse(readFileSync(new URL('../../render/metadata/maps-test.json', import.meta.url), 'utf8')).layers;
  for (const { mapId, idField } of sources) {
    const own = layers.filter((l) => l.sourceMapId === mapId && l.id === `${mapId}-vector`);
    assert.equal(own.length, 1, `${mapId}-vector`);
    const [layer] = own;
    assert.ok(layer.promoteId === idField || layer.spatialIdProperty === idField, `${layer.id}: promoteId ${layer.promoteId}, spatialIdProperty ${layer.spatialIdProperty}, index id ${idField}`);
  }
});

test('Settlements 2011: all 824 are found by name, and named on the "here" list', () => {
  assert.equal(names.filter((e) => e.mapId === 'roi-settlements-2011').length, 824);
  const places = JSON.parse(readFileSync(new URL('../../data/catalogue/places.json', import.meta.url), 'utf8'));
  const at = places.maps.indexOf('roi-settlements-2011');
  assert.equal(places.places.filter((p) => p[1] === at).length, 824);
});
