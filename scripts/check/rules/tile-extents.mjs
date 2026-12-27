#!/usr/bin/env node
/**
 * Every map's tiles cover the area recorded for the map (packages/maps-pipeline/src/tile-extents.mjs
 * says why and how). Offline: it reads data/database/tile-extents.json and the layer metadata.
 *
 *   node scripts/check/rules/tile-extents.mjs                     the check (npm run check:tile-extents)
 *   node scripts/check/rules/tile-extents.mjs --record [--ids a]  read the archives that are not in the
 *                                                                 record yet (the built file if it is
 *                                                                 here, else the first kilobytes of the
 *                                                                 one on data.civgraph.net), and drop
 *                                                                 those no map draws
 *
 * Exits 1 on a fault, and on a map whose archive is not in the record: the tile build adds what it
 * builds, so that is an archive given a new name since (run --record).
 */
import { existsSync, readFileSync } from 'node:fs';
import { assertKnownFlags } from '@civgraph/maps-pipeline/safe-artefact-write.mjs';
import { archiveFacts, archiveName, checkExtents, hasOwnArchive, localArchiveFacts, readExtents, writeExtents } from '@civgraph/maps-pipeline/tile-extents.mjs';

/** @typedef {import('@civgraph/maps-pipeline/tile-extents.mjs').TiledLayer} TiledLayer */

assertKnownFlags(['--record', '--ids']);
const at = process.argv.indexOf('--ids');
const only = new Set(at < 0 ? [] : String(process.argv[at + 1] || '').split(',').map((s) => s.trim()).filter(Boolean));
if (at >= 0 && !only.size) { console.error('FAIL: --ids was given with no layer ids.'); process.exit(2); }
/** @type {{ layers: TiledLayer[] }} */
const { layers } = JSON.parse(readFileSync('render/metadata/maps-test.json', 'utf8'));
const doc = readExtents();

if (process.argv.includes('--record')) {
  const todo = layers.filter((l) => hasOwnArchive(l) && (only.size ? only.has(l.id) : !doc.archives[archiveName(String(l.tileUrl))]));
  /** @type {string[]} */
  const unread = [];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let layer = todo.shift(); layer; layer = todo.shift()) {
      const url = String(layer.tileUrl);
      const local = `render/pmtiles/generated/${archiveName(url)}`;
      try {
        doc.archives[archiveName(url)] = existsSync(local) ? await localArchiveFacts(local) : await archiveFacts(async (offset, length) => {
          const res = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
          if (res.status !== 206) throw new Error(`HTTP ${res.status}`);
          return new Uint8Array(await res.arrayBuffer());
        });
      } catch (error) { unread.push(`${layer.id}: ${String(/** @type {Error} */ (error)?.message || error)}`); }
    }
  }));
  if (!only.size) for (const name of checkExtents(layers, doc.archives).unused) delete doc.archives[name];
  writeExtents(doc);
  for (const u of unread) console.error(`UNREAD ${u}`);
  console.log(`tile-extents: ${Object.keys(doc.archives).length} archives recorded`);
  if (unread.length) process.exitCode = 1;
}

const { checked, faults, unrecorded, unused } = checkExtents(layers, doc.archives);
for (const f of faults) console.error(`FAIL ${f}`);
if (unrecorded.length) console.error(`FAIL ${unrecorded.length} maps' tile archives are not in data/database/tile-extents.json (${unrecorded.slice(0, 5).join(', ')}): node scripts/check/rules/tile-extents.mjs --record`);
if (unused.length) console.log(`note: ${unused.length} recorded archives are drawn by no map (--record drops them)`);
if (faults.length || unrecorded.length) process.exitCode = 1;
else console.log(`tile-extents OK: ${checked} maps' tiles cover the area recorded for them`);
