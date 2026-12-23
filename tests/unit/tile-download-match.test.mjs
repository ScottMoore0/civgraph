// Tiles against downloads (packages/maps-pipeline/src/tile-download-match.mjs): the comparison
// scripts/publish/verify-tiles-match-downloads.mjs runs over every tiled layer. The first case is
// the fault it was written for: until 23 Dec 2026 the Belfast Agglomeration noise map drew a
// 7-area Belfast City Airport contour while its download held the 70,419 areas of the agglomeration.
//
//   node --test tile-download-match.test.mjs (in the unit tests folder)
import assert from 'node:assert/strict';
import test from 'node:test';
import { compareTilesWithDownload, fgbHeaderLength, readFgbHeader, readPmtilesHeader, tilestatsCount } from '@civgraph/maps-pipeline/tile-download-match.mjs';

const AGGLOMERATION = { extent: /** @type {[number, number, number, number]} */ ([-6.108, 54.486, -5.606, 54.745]), count: 70419, crs: 4326 };

test('the noise maps fault: a 7-area airport contour against the agglomeration download fails on count and extent', () => {
  const faults = compareTilesWithDownload({ tiles: { extent: [-5.99, 54.53, -5.73, 54.71], count: 7 }, download: AGGLOMERATION });
  assert.equal(faults.length, 2);
  assert.match(faults[0], /^count: the tiles hold 7 features, the download 70419/);
  assert.match(faults[1], /^extent:/);
});

test('the rebuilt tiles match: same count, extent within tile quantisation', () => {
  assert.deepEqual(compareTilesWithDownload({ tiles: { extent: [-6.10795, 54.48594, -5.60595, 54.7449], count: 70419 }, download: AGGLOMERATION }), []);
});

test('an archive without tilestats is compared on extent only', () => {
  assert.deepEqual(compareTilesWithDownload({ tiles: { extent: AGGLOMERATION.extent, count: null }, download: AGGLOMERATION }), []);
});

test('a download not in longitude and latitude is compared on count only', () => {
  const download = { extent: /** @type {[number, number, number, number]} */ ([300000, 350000, 380000, 400000]), count: 7, crs: 29902 };
  assert.deepEqual(compareTilesWithDownload({ tiles: { extent: [-6, 54, -5, 55], count: 7 }, download }), []);
});

test('tilestats counts are summed over layers, read through GDAL\'s json wrapper, and null when absent', () => {
  assert.equal(tilestatsCount({ tilestats: { layers: [{ count: 3 }, { count: 4 }] } }), 7);
  assert.equal(tilestatsCount({ json: JSON.stringify({ tilestats: { layers: [{ count: 9 }] } }) }), 9);
  assert.equal(tilestatsCount({ name: 'x' }), null);
});

test('a FlatGeobuf header: count, envelope and CRS read from its FlatBuffers table', () => {
  // A header with envelope [-6, 54, -5, 55], features_count 12 and crs { code: 4326 }, laid out
  // as flatc lays it out: root offset, vtable, table, then the vectors and the crs table.
  const header = buildFgbHeader([-6, 54, -5, 55], 12n, 4326);
  const file = new Uint8Array(12 + header.length);
  file.set([0x66, 0x67, 0x62, 0x03, 0x66, 0x67, 0x62, 0x00]);
  new DataView(file.buffer).setUint32(8, header.length, true);
  file.set(header, 12);
  assert.equal(fgbHeaderLength(file), file.length);
  assert.deepEqual(readFgbHeader(file), { count: 12, extent: [-6, 54, -5, 55], crs: 4326 });
  assert.equal(fgbHeaderLength(new Uint8Array(12)), null);
});

test('a PMTiles header: bounds in degrees, and where its metadata is', () => {
  const header = new Uint8Array(127);
  header.set([...'PMTiles'].map((c) => c.charCodeAt(0)));
  header[7] = 3;
  const view = new DataView(header.buffer);
  view.setBigUint64(24, 500n, true);
  view.setBigUint64(32, 80n, true);
  header[97] = 2;
  [-6.108, 54.486, -5.606, 54.745].forEach((v, i) => view.setInt32(102 + 4 * i, Math.round(v * 1e7), true));
  const read = readPmtilesHeader(header);
  assert.deepEqual(read.extent.map((v) => Number(v.toFixed(3))), [-6.108, 54.486, -5.606, 54.745]);
  assert.deepEqual([read.metadataOffset, read.metadataLength, read.compression], [500, 80, 2]);
});

/**
 * A minimal FlatGeobuf Header table: field 1 envelope ([double]), field 8 features_count (ulong),
 * field 10 crs (table, field 1 code int).
 * @param {number[]} envelope @param {bigint} count @param {number} code
 */
function buildFgbHeader(envelope, count, code) {
  const buf = new ArrayBuffer(256);
  const v = new DataView(buf);
  // root offset -> table at 40; vtable at 12: 11 fields => size 4 + 2*11 = 26
  v.setUint32(0, 40, true);
  const vt = 12;
  v.setUint16(vt, 26, true);
  v.setUint16(vt + 2, 24, true);
  v.setUint16(vt + 4 + 2 * 1, 4, true); // envelope: uoffset at table+4
  v.setUint16(vt + 4 + 2 * 8, 8, true); // features_count at table+8
  v.setUint16(vt + 4 + 2 * 10, 16, true); // crs: uoffset at table+16
  const table = 40;
  v.setInt32(table, table - vt, true);
  const vector = 72;
  v.setUint32(table + 4, vector - (table + 4), true);
  v.setBigUint64(table + 8, count, true);
  const crsTable = 120;
  v.setUint32(table + 16, crsTable - (table + 16), true);
  v.setUint32(vector, envelope.length, true);
  envelope.forEach((value, i) => v.setFloat64(vector + 4 + 8 * i, value, true));
  // crs table: vtable at 108 (size 4 + 2*2 = 8), code (field 1) at crsTable+4
  const crsVt = 108;
  v.setUint16(crsVt, 8, true);
  v.setUint16(crsVt + 2, 8, true);
  v.setUint16(crsVt + 4 + 2 * 1, 4, true);
  v.setInt32(crsTable, crsTable - crsVt, true);
  v.setInt32(crsTable + 4, code, true);
  return new Uint8Array(buf, 0, 136);
}
