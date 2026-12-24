/**
 * May a map's tiles be built from this file? Only from its download, byte for byte, or from a file
 * whose difference from the download is written down (owner, 23 Dec 2026: two noise maps drew one
 * airport's contour for months, because the working copy the tiles are built from was another file).
 *
 * data/database/download-checksums.json holds what R2 says of each download: its size and ETag
 * (scripts/publish/download-checksums.mjs --write). config/tile-source-differences.json holds the
 * written differences: each names the exact file accepted (its SHA-256) and says why it differs, so
 * a file swapped later is refused all the same. Pure; tiles/pmtiles.mjs reads and applies.
 */
import { isObject } from './etag.mjs';

/** @typedef {{ bytes: number, etag: string }} DownloadChecksum */
/** @typedef {{ source: string, why: string }} WrittenDifference */
/** @typedef {'same' | 'written-down' | 'no-download' | 'refused'} SourceState */
/** @typedef {{ id: string, files?: { fgb?: unknown } | undefined, variants?: CatalogueEntry[] }} CatalogueEntry */

/**
 * The FlatGeobuf download of each map and variant, by id, as a full address.
 * @param {{ maps: CatalogueEntry[] }} catalogue
 * @param {string} dataOrigin
 * @returns {Map<string, string>}
 */
export function fgbDownloads(catalogue, dataOrigin) {
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const map of catalogue.maps) {
    for (const entry of [map, ...(map.variants || [])]) {
      const fgb = entry.files?.fgb;
      if (typeof fgb === 'string') out.set(entry.id, /^https?:/.test(fgb) ? fgb : `${dataOrigin}/${fgb.replace(/^\/+/, '')}`);
    }
  }
  return out;
}

/**
 * @param {object} input
 * @param {string} input.layerId
 * @param {Uint8Array} input.bytes      the source file
 * @param {string} input.sha256         its SHA-256
 * @param {string | undefined} input.download  the address of the map's download
 * @param {DownloadChecksum | undefined} input.checksum  what is recorded of it
 * @param {WrittenDifference | undefined} input.written
 * @returns {{ state: SourceState, why: string }}
 */
export function sourceVerdict({ layerId, bytes, sha256, download, checksum, written }) {
  if (!download) return { state: 'no-download', why: 'the map has no FlatGeobuf download to compare with' };
  if (checksum && isObject(bytes, checksum)) return { state: 'same', why: `the source is the download ${download}` };
  if (written && written.source === sha256) return { state: 'written-down', why: written.why };
  if (!checksum && !written) return { state: 'refused', why: `no checksum is recorded for ${download}: node scripts/publish/download-checksums.mjs --write` };
  const line = `"${layerId}": { "source": "${sha256}", "why": "..." }`;
  return {
    state: 'refused',
    why: `the source file (${bytes.length} bytes) is not the map's download, ${download} (${checksum ? `${checksum.bytes} bytes` : 'no checksum recorded'})${written ? ', nor the file its written difference names' : ''}. Build from the download, or, if the source is meant to differ, say why in config/tile-source-differences.json: ${line}`,
  };
}
