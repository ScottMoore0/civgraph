#!/usr/bin/env node
/**
 * Every tiled layer against the FlatGeobuf its map offers for download: the same number of
 * features, and the same extent (packages/maps-pipeline/src/tile-download-match.mjs says why and
 * how). Reads a few kilobytes of each by byte range from the data origin, so it is a verify:
 * step, not a check: (it needs the network).
 *
 *   node scripts/publish/verify-tiles-match-downloads.mjs [--ids a,b] [--json <file>]
 *
 * Exits 1 when a layer's tiles and download disagree and config/tile-download-mismatches.json
 * does not list it, or when a listed layer now agrees (take it off: the list only shrinks). Layers that reuse another layer's tiles
 * (aliases and clones), and maps with no FlatGeobuf download, are not compared; they are counted.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SITE } from '@civgraph/config/node';
import { compareTilesWithDownload, fgbHeaderLength, readFgbHeader, readPmtilesHeader, tilestatsCount } from '@civgraph/maps-pipeline/tile-download-match.mjs';
import { assertKnownFlags } from '@civgraph/maps-pipeline/safe-artefact-write.mjs';
import { readFileSync } from 'node:fs';
const readJson = (/** @type {string} */ path) => JSON.parse(readFileSync(path, 'utf8'));

assertKnownFlags(['--ids', '--json']);
const ROOT = resolve(process.cwd());
const argValue = (/** @type {string} */ name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] || '' : ''; };
const ONLY = new Set(argValue('--ids').split(',').map((s) => s.trim()).filter(Boolean));

/**
 * @typedef {{ id: string, sourceType?: string, tileUrl?: string, aliasOf?: string, cloneOf?: string,
 *   aliasTargetLayerId?: string, sourceMapId?: string }} TiledLayer
 * @typedef {{ id: string, files?: { fgb?: unknown } }} CatalogueEntry
 */
/** @type {{ layers: TiledLayer[] }} */
const metadata = readJson(resolve(ROOT, 'render/metadata/maps-test.json'));
/** @type {{ maps: Array<CatalogueEntry & { variants?: CatalogueEntry[] }> }} */
const catalogue = readJson(resolve(ROOT, 'data/database/maps.json'));
/** @type {{ layers: Record<string, string> }} */
const known = readJson(resolve(ROOT, 'config/tile-download-mismatches.json'));

/** The FlatGeobuf download of each map and variant, by id. */
/** @type {Map<string, string>} */
const downloads = new Map();
for (const map of catalogue.maps) {
  for (const entry of [map, ...(map.variants || [])]) {
    const fgb = entry.files?.fgb;
    if (typeof fgb === 'string') downloads.set(entry.id, fgb);
  }
}

/** @param {string} url @param {number} start @param {number} end inclusive */
async function range(url, start, end) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { Range: `bytes=${start}-${end}` } });
      if (res.status === 206 || res.status === 200) {
        const bytes = new Uint8Array(await res.arrayBuffer());
        return res.status === 200 ? bytes.subarray(start, end + 1) : bytes;
      }
      throw new Error(`HTTP ${res.status}`);
    } catch (error) {
      if (attempt >= 2) throw error;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
}

/** @param {string} url */
async function fgbSide(url) {
  let bytes = await range(url, 0, 65535);
  const length = fgbHeaderLength(bytes);
  if (length === null) throw new Error('the download is not a FlatGeobuf');
  if (length > bytes.length) bytes = await range(url, 0, length - 1);
  return readFgbHeader(bytes);
}

/** @param {string} url */
async function tileSide(url) {
  const header = readPmtilesHeader(await range(url, 0, 126));
  let raw = await range(url, header.metadataOffset, header.metadataOffset + header.metadataLength - 1);
  if (header.compression === 2) raw = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return { extent: header.extent, count: tilestatsCount(JSON.parse(new TextDecoder().decode(raw))) };
}

const layers = metadata.layers.filter((l) => l.sourceType === 'pmtiles' && typeof l.tileUrl === 'string' && /^https?:/.test(l.tileUrl)
  && (!ONLY.size || ONLY.has(l.id)));
const counted = { compared: 0, reused: 0, noDownload: 0, unreadable: 0 };
/** @type {Array<{ layer: string, download: string, tiles: string, faults: string[] }>} */
const failures = [];
/** @type {Array<{ layer: string, error: string }>} */
const unreadable = [];
const queue = [...layers];
async function worker() {
  for (let layer = queue.shift(); layer; layer = queue.shift()) {
    if (layer.aliasOf || layer.cloneOf || layer.aliasTargetLayerId) { counted.reused += 1; continue; }
    const fgb = downloads.get(String(layer.sourceMapId || ''));
    if (!fgb) { counted.noDownload += 1; continue; }
    const download = fgb.startsWith('http') ? fgb : `${SITE.dataOrigin}/${fgb.replace(/^\/+/, '')}`;
    try {
      const [tiles, file] = await Promise.all([tileSide(String(layer.tileUrl)), fgbSide(download)]);
      counted.compared += 1;
      const faults = compareTilesWithDownload({ tiles, download: file });
      if (faults.length) failures.push({ layer: layer.id, download, tiles: String(layer.tileUrl), faults });
    } catch (error) {
      counted.unreadable += 1;
      unreadable.push({ layer: layer.id, error: String(/** @type {Error} */ (error)?.message || error) });
    }
  }
}
await Promise.all(Array.from({ length: 8 }, worker));
failures.sort((a, b) => a.layer.localeCompare(b.layer));
unreadable.sort((a, b) => a.layer.localeCompare(b.layer));
const out = argValue('--json');
if (out) writeFileSync(out, `${JSON.stringify({ counted, failures, unreadable }, null, 1)}\n`);
console.log(`${layers.length} tiled layers: ${counted.compared} compared with their download, ${counted.reused} reuse another layer's tiles, ${counted.noDownload} have no FlatGeobuf download, ${counted.unreadable} could not be read.`);
const failed = new Set(failures.map((f) => f.layer));
const compared = new Set(layers.map((l) => l.id));
const fresh = failures.filter((f) => !(f.layer in known.layers));
const mended = Object.keys(known.layers).filter((id) => compared.has(id) && !failed.has(id) && !unreadable.some((u) => u.layer === id));
console.log(`${failures.length - fresh.length} known mismatches (config/tile-download-mismatches.json).`);
for (const f of fresh) console.error(`FAIL ${f.layer}: ${f.faults.join('; ')}`);
for (const id of mended) console.error(`FIXED ${id}: its tiles now match its download; take it off config/tile-download-mismatches.json.`);
for (const u of unreadable) console.error(`UNREAD ${u.layer}: ${u.error}`);
if (fresh.length || mended.length || unreadable.length) process.exitCode = 1;
