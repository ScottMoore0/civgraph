/**
 * Stand-ins for a map layer's files on data.civgraph.net, so a browser test that adds a layer does
 * not wait on the network (tests/catalogue/catalogue.spec.cjs N42, 28 Nov 2026: adding Counties
 * read a 35 MB FlatGeobuf and the layer's PMTiles archive from data.civgraph.net, and under
 * parallel load the 5-second wait for the layer ran out).
 *
 *   emptyPmtiles(options)   a valid PMTiles v3 archive with no tiles: the header, an empty root
 *                           directory and the metadata (its vector layers), uncompressed;
 *   fulfillBytes(route, b)  answers a request from those bytes, honouring a Range header (206), as
 *                           the PMTiles reader asks;
 *   emptyFlatGeobuf(props)  a FlatGeobuf of one small polygon with these properties.
 */
const { serialize } = require('flatgeobuf/lib/mjs/geojson.js');

/** @param {number} value @returns {number[]} an unsigned varint */
function varint(value) {
  const bytes = [];
  let v = value;
  while (v >= 0x80) { bytes.push((v & 0x7f) | 0x80); v = Math.floor(v / 128); }
  bytes.push(v);
  return bytes;
}

/**
 * @param {{ bounds?: [number, number, number, number], minzoom?: number, maxzoom?: number, vectorLayers?: string[] }} [options]
 * @returns {Buffer}
 */
function emptyPmtiles({ bounds = [-10.7, 51.3, -5.3, 55.5], minzoom = 0, maxzoom = 14, vectorLayers = ['layer'] } = {}) {
  const HEADER = 127;
  const root = Buffer.from(varint(0)); // a directory of no entries
  const metadata = Buffer.from(JSON.stringify({ vector_layers: vectorLayers.map((id) => ({ id, fields: {} })) }));
  const header = Buffer.alloc(HEADER);
  header.write('PMTiles', 0, 'ascii');
  header.writeUInt8(3, 7);
  const u64 = (/** @type {number} */ offset, /** @type {number} */ value) => header.writeBigUInt64LE(BigInt(value), offset);
  u64(8, HEADER); u64(16, root.length); // root directory
  u64(24, HEADER + root.length); u64(32, metadata.length); // metadata
  const end = HEADER + root.length + metadata.length;
  u64(40, end); u64(48, 0); // leaf directories
  u64(56, end); u64(64, 0); // tile data
  u64(72, 0); u64(80, 0); u64(88, 0); // addressed tiles, tile entries, tile contents
  header.writeUInt8(1, 96); // clustered
  header.writeUInt8(1, 97); // internal compression: none
  header.writeUInt8(1, 98); // tile compression: none
  header.writeUInt8(1, 99); // tile type: MVT
  header.writeUInt8(minzoom, 100);
  header.writeUInt8(maxzoom, 101);
  const e7 = (/** @type {number} */ deg) => Math.round(deg * 1e7);
  header.writeInt32LE(e7(bounds[0]), 102); header.writeInt32LE(e7(bounds[1]), 106);
  header.writeInt32LE(e7(bounds[2]), 110); header.writeInt32LE(e7(bounds[3]), 114);
  header.writeUInt8(minzoom, 118);
  header.writeInt32LE(e7((bounds[0] + bounds[2]) / 2), 119);
  header.writeInt32LE(e7((bounds[1] + bounds[3]) / 2), 123);
  return Buffer.concat([header, root, metadata]);
}

/**
 * @param {import('@playwright/test').Route} route
 * @param {Buffer} bytes
 * @param {string} [contentType]
 */
function fulfillBytes(route, bytes, contentType = 'application/octet-stream') {
  const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers()['range'] || '');
  const headers = { 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' };
  if (!range) return route.fulfill({ status: 200, contentType, headers, body: bytes });
  const start = Number(range[1]);
  const last = Math.min(range[2] ? Number(range[2]) : bytes.length - 1, bytes.length - 1);
  return route.fulfill({
    status: 206,
    contentType,
    headers: { ...headers, 'Content-Range': `bytes ${start}-${last}/${bytes.length}` },
    body: bytes.subarray(start, last + 1)
  });
}

/** @param {Record<string, string | number>} properties @returns {Buffer} */
function emptyFlatGeobuf(properties) {
  const ring = [[-7, 53], [-6.9, 53], [-6.9, 53.1], [-7, 53.1], [-7, 53]];
  return Buffer.from(serialize({ type: 'FeatureCollection', features: [{ type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [ring] } }] }));
}

module.exports = { emptyPmtiles, fulfillBytes, emptyFlatGeobuf };
