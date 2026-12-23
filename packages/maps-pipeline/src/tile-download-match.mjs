/**
 * Does a tiled layer draw the file its map offers for download? (23 Dec 2026: the Major Roads and
 * Belfast Agglomeration noise maps drew one Belfast City Airport contour for months, from a file
 * that was not their download, and nothing noticed.)
 *
 * Two facts each side can give from a few kilobytes read by byte range: the extent (a PMTiles
 * header's bounds; a FlatGeobuf header's envelope) and the number of features (the archive's
 * tilestats; the FlatGeobuf header's count). Pure: the reads are scripts/publish/
 * verify-tiles-match-downloads.mjs's.
 */
const FGB_MAGIC = [0x66, 0x67, 0x62, 0x03];

/** @typedef {[number, number, number, number]} Extent  west, south, east, north */

/**
 * The length of the start of a FlatGeobuf that holds its header (magic, length, header).
 * @param {Uint8Array} start at least the first 12 bytes
 * @returns {number | null} null when it is not a FlatGeobuf
 */
export function fgbHeaderLength(start) {
  if (start.length < 12 || FGB_MAGIC.some((byte, i) => start[i] !== byte)) return null;
  return 12 + new DataView(start.buffer, start.byteOffset, start.byteLength).getUint32(8, true);
}

/**
 * A FlatGeobuf header's count, envelope and CRS code.
 * @param {Uint8Array} bytes the file's start, at least fgbHeaderLength bytes
 * @returns {{ count: number, extent: Extent | null, crs: number | null }}
 */
export function readFgbHeader(bytes) {
  const length = fgbHeaderLength(bytes);
  if (length === null || bytes.length < length) throw new Error('not a whole FlatGeobuf header');
  // The header is a FlatBuffers table (flatgeobuf's header.fbs): field 1 the envelope ([double]),
  // field 8 features_count (ulong), field 10 crs (a table whose field 1 is code, int).
  const view = new DataView(bytes.buffer, bytes.byteOffset + 12, length - 12);
  const root = view.getUint32(0, true);
  const fieldAt = (/** @type {number} */ table, /** @type {number} */ field) => {
    const vtable = table - view.getInt32(table, true);
    const size = view.getUint16(vtable, true);
    const at = 4 + 2 * field;
    const offset = at < size ? view.getUint16(vtable + at, true) : 0;
    return offset ? table + offset : 0;
  };
  /** @type {Extent | null} */
  let extent = null;
  const envAt = fieldAt(root, 1);
  if (envAt) {
    const vector = envAt + view.getUint32(envAt, true);
    if (view.getUint32(vector, true) >= 4) {
      const values = [0, 1, 2, 3].map((i) => view.getFloat64(vector + 4 + 8 * i, true));
      if (values.every(Number.isFinite)) extent = /** @type {Extent} */ (values);
    }
  }
  const countAt = fieldAt(root, 8);
  const count = countAt ? Number(view.getBigUint64(countAt, true)) : 0;
  let crs = null;
  const crsAt = fieldAt(root, 10);
  if (crsAt) {
    const table = crsAt + view.getUint32(crsAt, true);
    const codeAt = fieldAt(table, 1);
    crs = codeAt ? view.getInt32(codeAt, true) : null;
  }
  return { count, extent, crs };
}

/**
 * A PMTiles v3 header's bounds, and where its metadata is.
 * @param {Uint8Array} header the first 127 bytes
 * @returns {{ extent: Extent, metadataOffset: number, metadataLength: number, compression: number }}
 */
export function readPmtilesHeader(header) {
  if (header.length < 127 || String.fromCharCode(...header.subarray(0, 7)) !== 'PMTiles') throw new Error('not a PMTiles v3 archive');
  const view = new DataView(header.buffer, header.byteOffset, 127);
  const e7 = (/** @type {number} */ at) => view.getInt32(at, true) / 1e7;
  return {
    extent: [e7(102), e7(106), e7(110), e7(114)],
    metadataOffset: Number(view.getBigUint64(24, true)),
    metadataLength: Number(view.getBigUint64(32, true)),
    compression: header[97] ?? 0
  };
}

/**
 * The feature count an archive's metadata records (GDAL's tilestats; all layers summed), or null.
 * @param {unknown} metadata the parsed metadata JSON (GDAL may wrap it as { json: "..." })
 * @returns {number | null}
 */
export function tilestatsCount(metadata) {
  /** @type {{ json?: unknown, tilestats?: { layers?: unknown } } | null} */
  let doc = metadata && typeof metadata === 'object' ? /** @type {{ json?: unknown }} */ (metadata) : null;
  if (doc && typeof doc.json === 'string') {
    try { doc = { ...doc, ...JSON.parse(doc.json) }; } catch { return null; }
  }
  const layers = doc?.tilestats?.layers;
  if (!Array.isArray(layers) || !layers.length) return null;
  let total = 0;
  for (const layer of /** @type {Array<{ count?: unknown } | null>} */ (layers)) {
    const count = Number(layer?.count);
    if (!Number.isFinite(count)) return null;
    total += count;
  }
  return total;
}

/**
 * How far two extents disagree, as the largest gap of a side over the larger span (0 = the same).
 * @param {Extent} a
 * @param {Extent} b
 */
export function extentGap(a, b) {
  const span = Math.max(a[2] - a[0], a[3] - a[1], b[2] - b[0], b[3] - b[1], 1e-9);
  return Math.max(...a.map((value, i) => Math.abs(value - (b[i] ?? value)))) / span;
}

/**
 * The faults of one layer: its tiles against its download. An extent is compared only when the
 * download is in lon/lat (EPSG:4326, or no code with lon/lat values); `tolerance` is the share of
 * the span a side may move (simplification and tile quantisation move it a little).
 * @param {{ tiles: { extent: Extent, count: number | null }, download: { extent: Extent | null, count: number, crs: number | null } }} sides
 * @param {{ tolerance?: number }} [options]
 * @returns {string[]}
 */
export function compareTilesWithDownload({ tiles, download }, { tolerance = 0.05 } = {}) {
  /** @type {string[]} */
  const faults = [];
  if (tiles.count !== null && download.count > 0 && tiles.count !== download.count) {
    faults.push(`count: the tiles hold ${tiles.count} features, the download ${download.count}`);
  }
  const lonLat = download.extent && (download.crs === 4326 || (download.crs === null && download.extent.every((v, i) => Math.abs(v) <= (i % 2 ? 90 : 180))));
  if (download.extent && lonLat) {
    const gap = extentGap(tiles.extent, download.extent);
    if (gap > tolerance) {
      faults.push(`extent: the tiles cover ${tiles.extent.map((v) => v.toFixed(3)).join(',')}, the download ${download.extent.map((v) => v.toFixed(3)).join(',')} (${Math.round(gap * 100)}% of the span apart)`);
    }
  }
  return faults;
}
