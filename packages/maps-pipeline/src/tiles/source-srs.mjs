// Which coordinate system a source file is in, where the file itself does not say or says it wrongly.
// Both tile builders (pmtiles.mjs, vector-batch.mjs) ask here.

import { spawnSync } from 'node:child_process';

/** Files in degrees that name no coordinate system. */
const UNDECLARED_DEGREES = new Set([
  'pc-1995',
  'ni-townlands-1844',
  'ireland-island',
  'ni-1921',
  'roi-1938',
  'historic-bullaun-stones',
  'historic-crannog',
  'historic-ringfort-cashel',
  'historic-ringfort-rath',
  'historic-ringfort-unclassified',
  'historic-rock-scribing',
  'historic-standing-stones',
  'historic-wedge-tomb',
  'transport-lines-road-rail',
  'dcc-dcc-public-cycle-parking-stands'
]);

/**
 * The river water quality files came in two kinds under one name pattern: some hold Irish Grid
 * metres, some were converted to degrees. Every one was read as Irish Grid, so the seven in degrees
 * were drawn in the Atlantic, off Kerry, and looked as if they did not load (Phelim Birch, 6 Dec
 * 2026). The file's own extent says which it is.
 * @param {string} sourceMapId
 * @param {() => number[] | null} readExtent  [minX, minY, maxX, maxY], read only when it decides
 * @returns {string[]} ogr2ogr options
 */
export function sourceSrsOptions(sourceMapId, readExtent) {
  const id = String(sourceMapId || '').toLowerCase();
  if (UNDECLARED_DEGREES.has(id)) return ['-a_srs', 'EPSG:4326'];
  if (id.startsWith('wq-rwq-')) {
    const extent = readExtent();
    if (!extent) throw new Error(`${id}: its extent could not be read, so its coordinate system is not known.`);
    return ['-a_srs', extent.every((value) => Math.abs(value) <= 180) ? 'EPSG:4326' : 'EPSG:29903'];
  }
  return [];
}

/** The extent of a file's first layer, from ogrinfo. @param {string} path @returns {number[] | null} */
export function readSourceExtent(path) {
  const result = spawnSync('ogrinfo', ['-json', '-so', '-al', path], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.status !== 0) return null;
  const info = /** @type {{ layers?: { geometryFields?: { extent?: number[] }[] }[] }} */ (JSON.parse(result.stdout));
  return info.layers?.[0]?.geometryFields?.[0]?.extent || null;
}
