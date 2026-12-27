/**
 * Do a map's tiles cover the area recorded for the map? No network: the area of each archive is
 * kept in data/database/tile-extents.json when it is built, or read once from the archive itself
 * (scripts/check/rules/tile-extents.mjs --record), and set against the layer's `bounds`.
 *
 * The other half, the tiles against the download, needs the network (tile-download-match.mjs).
 */
import { closeSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { extentGap, readPmtilesHeader, tilestatsCount } from './tile-download-match.mjs';

/** @typedef {import('./tile-download-match.mjs').Extent} Extent */
/** @typedef {{ extent: Extent, count: number | null }} ArchiveFacts */
/** @typedef {Record<string, ArchiveFacts>} ArchiveRecord by the archive's file name */
/** @typedef {{ id: string, sourceType?: string, tileUrl?: string, bounds?: unknown, aliasOf?: string, cloneOf?: string, aliasTargetLayerId?: string }} TiledLayer */

export const EXTENTS_FILE = 'data/database/tile-extents.json';
/** The share of the span a side may be out: the tolerance of the comparison with the download. */
const TOLERANCE = 0.05;
/** And at least this much (about 100 metres): a map of one point has no span to take a share of. */
const LEAST_DEGREES = 0.001;

/** The file name of a layer's archive. @param {string} url */
export const archiveName = (url) => /** @type {string} */ (String(url).split(/[?#]/)[0]).split(/[\\/]/).pop() || '';

/** Whether a layer draws an archive of its own. @param {TiledLayer} layer */
export const hasOwnArchive = (layer) => layer.sourceType === 'pmtiles' && Boolean(layer.tileUrl) && !layer.aliasOf && !layer.cloneOf && !layer.aliasTargetLayerId;

/**
 * A layer's `bounds` ([[south, west], [north, east]]) as an extent, or null.
 * @param {unknown} bounds
 * @returns {Extent | null}
 */
export function boundsExtent(bounds) {
  const flat = Array.isArray(bounds) ? bounds.flat() : [];
  if (flat.length !== 4 || !flat.every(Number.isFinite)) return null;
  const [south, west, north, east] = /** @type {[number, number, number, number]} */ (flat);
  return [west, south, east, north];
}

/**
 * The fault of a map's tiles against the area recorded for it, or null.
 * @param {Extent} tiles @param {Extent} recorded
 * @returns {string | null}
 */
export function extentFault(tiles, recorded) {
  const furthest = Math.max(...tiles.map((v, i) => Math.abs(v - /** @type {number} */ (recorded[i]))));
  const gap = extentGap(tiles, recorded);
  if (gap <= TOLERANCE || furthest <= LEAST_DEGREES) return null;
  const text = (/** @type {Extent} */ e) => e.map((v) => v.toFixed(3)).join(',');
  return `the tiles cover ${text(tiles)}, the map is recorded as ${text(recorded)} (${Math.round(gap * 100)}% of the span apart)`;
}

/**
 * What is wrong, over every layer that draws its own archive.
 * @param {TiledLayer[]} layers @param {ArchiveRecord} record
 * @returns {{ checked: number, faults: string[], unrecorded: string[], unused: string[] }}
 */
export function checkExtents(layers, record) {
  /** @type {string[]} */
  const faults = [];
  /** @type {string[]} */
  const unrecorded = [];
  const used = new Set();
  let checked = 0;
  for (const layer of layers) {
    if (!hasOwnArchive(layer)) continue;
    const name = archiveName(String(layer.tileUrl));
    used.add(name);
    const facts = record[name];
    const recorded = boundsExtent(layer.bounds);
    if (!recorded) { faults.push(`${layer.id}: no area is recorded for the map (bounds)`); continue; }
    if (!facts) { unrecorded.push(layer.id); continue; }
    checked += 1;
    const fault = extentFault(facts.extent, recorded);
    if (fault) faults.push(`${layer.id}: ${fault}`);
  }
  return { checked, faults, unrecorded, unused: Object.keys(record).filter((name) => !used.has(name)) };
}

/**
 * An archive's area and count, from its first bytes and its metadata.
 * @param {(offset: number, length: number) => Uint8Array | Promise<Uint8Array>} read
 * @returns {Promise<ArchiveFacts>}
 */
export async function archiveFacts(read) {
  const header = readPmtilesHeader(await read(0, 127));
  const raw = await read(header.metadataOffset, header.metadataLength);
  const text = new TextDecoder().decode(header.compression === 2 ? gunzipSync(raw) : raw);
  return { extent: header.extent, count: tilestatsCount(JSON.parse(text)) };
}

/** The same of a file on disk. @param {string} file */
export async function localArchiveFacts(file) {
  const fd = openSync(file, 'r');
  try {
    return await archiveFacts((offset, length) => {
      const bytes = new Uint8Array(length);
      readSync(fd, bytes, 0, length, offset);
      return bytes;
    });
  } finally { closeSync(fd); }
}

/** @param {string} [file] @returns {{ _note: string, archives: ArchiveRecord }} */
export const readExtents = (file = EXTENTS_FILE) => JSON.parse(readFileSync(file, 'utf8'));

/**
 * The record as text: one archive a line, in order, so two branches that add maps rarely conflict.
 * @param {{ _note: string, archives: ArchiveRecord }} doc
 */
export function extentsText({ _note, archives }) {
  const lines = Object.keys(archives).sort().map((name) => `  ${JSON.stringify(name)}: ${JSON.stringify(archives[name])}`);
  return `{\n "_note": ${JSON.stringify(_note)},\n "archives": {\n${lines.join(',\n')}\n }\n}\n`;
}

/** @param {{ _note: string, archives: ArchiveRecord }} doc @param {string} [file] */
export const writeExtents = (doc, file = EXTENTS_FILE) => writeFileSync(file, extentsText(doc));
