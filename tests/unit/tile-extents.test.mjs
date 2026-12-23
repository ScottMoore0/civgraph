// A map's tiles against the area recorded for it (packages/maps-pipeline/src/tile-extents.mjs), no
// network. The faults are the ones of 23 Dec 2026: two noise maps drew one airport's contour, and
// Mineral Resources one of its 22 layers, while every other check passed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { archiveFacts, boundsExtent, checkExtents, extentFault, extentsText, readExtents } from '@civgraph/maps-pipeline/tile-extents.mjs';

const AIRPORT = [-5.991, 54.53, -5.735, 54.71];
const layer = (id, [w, s, e, n], more = {}) => ({ id, sourceType: 'pmtiles', tileUrl: `https://data.example.test/x/${id}-test.pmtiles`, bounds: [[s, w], [n, e]], ...more });
const only = (id, bounds, extent, count = 7) => checkExtents([layer(id, bounds)], { [`${id}-test.pmtiles`]: { extent, count } });

test('the two noise maps and Mineral Resources, as they were drawn, fail', () => {
  assert.match(only('env-noise-major-roads-lden', [-7.667, 54.096, -5.559, 55.194], AIRPORT).faults.join(), /major-roads-lden: the tiles cover -5\.991.*80% of the span/);
  assert.equal(only('env-noise-agglomeration-lden', [-6.108, 54.486, -5.606, 54.745], AIRPORT).faults.length, 1);
  assert.equal(only('gsni-mineral-resources', [-8.171, 54.023, -5.429, 55.313], [-6.998, 54.246, -5.603, 55.159], 89).faults.length, 1);
});

test('the same maps as repaired pass, as does a map whose recorded area is a little rounded', () => {
  assert.deepEqual(only('env-noise-agglomeration-lden', [-6.108, 54.486, -5.606, 54.745], [-6.10795, 54.48594, -5.60595, 54.7449]).faults, []);
  assert.equal(extentFault([-10.663, 51.389, -5.427, 55.447], [-10.75, 51.35, -5.35, 55.55]), null, 'Civil Parishes');
});

test('a map of a single point passes, and a point in another place does not', () => {
  assert.equal(extentFault([-6.26, 53.35, -6.26, 53.35], [-6.2600001, 53.35, -6.26, 53.3500001]), null);
  assert.match(String(extentFault([-6.26, 53.35, -6.26, 53.35], [-8.47, 51.9, -8.47, 51.9])), /the tiles cover/);
});

test('an archive with no record, a map with no area and a record no map uses are each said', () => {
  const layers = [layer('new', [0, 1, 2, 3]), layer('bare', [0, 1, 2, 3], { bounds: null }), layer('twin', [0, 1, 2, 3], { aliasOf: 'new' })];
  const result = checkExtents(layers, { 'old.pmtiles': { extent: [0, 1, 2, 3], count: 1 } });
  assert.deepEqual(result.unrecorded, ['new']);
  assert.match(result.faults.join(), /bare: no area is recorded/);
  assert.deepEqual(result.unused, ['old.pmtiles']);
});

test('an archive\'s area and count are read from its header and its compressed metadata', async () => {
  const metadata = gzipSync(JSON.stringify({ tilestats: { layers: [{ count: 9 }] } }));
  const file = new Uint8Array(200 + metadata.length);
  file.set([...'PMTiles'].map((c) => c.charCodeAt(0)));
  const view = new DataView(file.buffer);
  view.setBigUint64(24, 200n, true);
  view.setBigUint64(32, BigInt(metadata.length), true);
  file[97] = 2;
  [-6, 54, -5, 55].forEach((v, i) => view.setInt32(102 + 4 * i, v * 1e7, true));
  file.set(metadata, 200);
  assert.deepEqual(await archiveFacts((at, n) => file.subarray(at, at + n)), { extent: [-6, 54, -5, 55], count: 9 });
});

test('the committed record is written as the tools write it, one archive a line', () => {
  const file = 'data/database/tile-extents.json';
  assert.equal(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), extentsText(readExtents(file)));
  assert.equal(boundsExtent([[1, 2], [3]]), null);
});
