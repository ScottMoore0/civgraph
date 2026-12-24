#!/usr/bin/env node
/**
 * What R2 says of every map's FlatGeobuf download, its size and ETag, for the tile build to hold its
 * source against without the network (packages/maps-pipeline/src/source-download.mjs). One HEAD
 * request to the data origin for each download; nothing is downloaded or uploaded.
 *
 *   node scripts/publish/download-checksums.mjs            compare the record with R2
 *   node scripts/publish/download-checksums.mjs --write    bring the record up to date
 *
 * Run --write after a new download is uploaded, before its tiles are built. Exits 1 when the record
 * and R2 differ (without --write), or when a download cannot be read.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { SITE } from '@civgraph/config/node';
import { assertKnownFlags } from '@civgraph/maps-pipeline/safe-artefact-write.mjs';
import { fgbDownloads } from '@civgraph/maps-pipeline/source-download.mjs';

/** @typedef {import('@civgraph/maps-pipeline/source-download.mjs').DownloadChecksum} DownloadChecksum */

assertKnownFlags(['--write']);
const FILE = 'data/database/download-checksums.json';
/** @type {{ _note: string, downloads: Record<string, DownloadChecksum> }} */
const doc = JSON.parse(readFileSync(FILE, 'utf8'));
const urls = [...new Set(fgbDownloads(JSON.parse(readFileSync('data/database/maps.json', 'utf8')), SITE.dataOrigin).values())].sort();
/** @type {Record<string, DownloadChecksum>} */
const found = {};
/** @type {string[]} */
const unread = [];
const queue = [...urls];
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let url = queue.shift(); url; url = queue.shift()) {
    try {
      const res = await fetch(url, { method: 'HEAD' });
      const etag = res.headers.get('etag');
      if (!res.ok || !etag) throw new Error(res.ok ? 'no ETag' : `HTTP ${res.status}`);
      found[url] = { bytes: Number(res.headers.get('content-length')), etag: etag.replace(/^W\/|"/g, '') };
    } catch (error) { unread.push(`${url}: ${String(/** @type {Error} */ (error)?.message || error)}`); }
  }
}));
const differ = urls.filter((u) => found[u] && JSON.stringify(found[u]) !== JSON.stringify(doc.downloads[u]));
const left = Object.keys(doc.downloads).filter((u) => !urls.includes(u));
for (const u of unread.sort()) console.error(`UNREAD ${u}`);
if (process.argv.includes('--write')) {
  // A download that could not be read keeps what was recorded of it.
  const next = Object.fromEntries(urls.flatMap((u) => { const c = found[u] ?? doc.downloads[u]; return c ? [[u, c]] : []; }));
  writeFileSync(FILE, `{\n "_note": ${JSON.stringify(doc._note)},\n "downloads": {\n${Object.entries(next).map(([u, c]) => `  ${JSON.stringify(u)}: ${JSON.stringify(c)}`).join(',\n')}\n }\n}\n`);
  console.log(`download-checksums: ${Object.keys(next).length} recorded, ${differ.length} new or changed, ${left.length} dropped`);
} else {
  for (const u of differ) console.error(`DIFFERS ${u}: ${doc.downloads[u] ? 'the file on R2 is not the one recorded' : 'not recorded'}`);
  console.log(`download-checksums: ${urls.length} downloads, ${differ.length} differ from the record`);
}
if (unread.length || (differ.length && !process.argv.includes('--write'))) process.exitCode = 1;
