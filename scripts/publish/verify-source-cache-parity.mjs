#!/usr/bin/env node
/**
 * The source cache must hold the same bytes as the published download.
 *
 * THIS IS THE HOP THAT FAILED, and until now nothing checked it.
 *
 * On 2026-08-16 a contributor's corrected geometry was applied by replacing the
 * published download in R2 and nothing else. That file was verified sha256-identical to
 * what he submitted, three times, and he was told three times the fix was live.
 *
 * It was not. The map renders from PMTiles built from a THIRD copy of the geometry in
 * render/source-cache/vector-intake/, and that copy still held the pre-correction boundary
 * -- dated 29 May. The download was right, the catalogue was right, the cache tokens
 * were right, the tiles were faithfully built from the source they had, and the map drew
 * the old boundary for a day and a half. Antrim was 66087 vertices where it should have
 * been 66768.
 *
 * Every check added since guards a LATER hop. validate-tile-source-freshness compares
 * the source against the archive by mtime; validate-tile-content-hash compares them by
 * content. Both would have passed that day, because source and archive agreed with each
 * other. They were agreeing on the wrong thing.
 *
 * IT THEN MISSED THIRTEEN MORE. R2's ETag is the MD5 of a file uploaded in one part, so one
 * HEAD request and one local MD5 settle it. A file uploaded in several parts has another form
 * ("<md5>-<parts>"), which this check could not read: it called those maps unverifiable and
 * passed. The Republic's council maps of 1930 to 1980 were among them. Their working copies
 * held the contributor's files of May 2026, so the rebuilds of 23 August and 30 October drew
 * those and undid the shoreline he had corrected in July. Both forms are read now
 * (packages/maps-pipeline/src/etag.mjs), and the verdict is the tile build's own
 * (source-download.mjs): the download byte for byte, or the one file
 * config/tile-source-differences.json accepts and says why. "Could not check" fails.
 *
 * A working copy already known to be out of date is on that file's `stale` list. It is never
 * built from; the list only shrinks.
 *
 * Together with check:tile-content (the tiles were built from the working copy) this holds
 * what is drawn to what is published, for every map whose working copy is on this machine.
 *
 * THE HOP BEFORE THIS ONE IS NOT GUARDED, AND CANNOT BE FROM HERE.
 *
 * The pipeline has four hops. Three now have a check:
 *
 *   upstream provider -> published download    NOTHING
 *   published download -> source cache          this file
 *   source cache -> archive, by content         check:tile-content
 *   source cache -> archive, by timestamp       check:tile-freshness
 *
 * The first is unguarded and that is accepted rather than pending. Verifying it means
 * knowing what the provider actually supplied, which is a checksum recorded at INGEST --
 * information that does not exist for anything already published and cannot be
 * reconstructed after the fact. Re-downloading from the provider proves only that the
 * provider serves what it serves today, which is a different claim and quietly wrong
 * whenever a source has been revised upstream.
 *
 * The practical consequence: a corrupted or wrong file published to R2 will pass every
 * check in this repository, because everything downstream faithfully agrees with it.
 * What protects that hop is the review at the point of ingest, not automation.
 *
 * WORTH DOING FOR NEW INGESTS: record the provider's checksum, or failing that our own
 * hash of the file as received, in the catalogue entry at the time it is added. That
 * makes this hop checkable going forward without pretending to have checked the past.
 *
 *   npm run check:source-cache     against what is recorded of R2 (data/database/download-checksums.json);
 *                                  no network. Nothing to compare on a checkout without the files.
 *   npm run verify:source-cache    against R2 itself: one HEAD request a map
 *   ... -- --ids <map or layer id,...>  --source-root <the checkout that holds the files>
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SITE } from '@civgraph/config/node';
import { assertKnownFlags } from '@civgraph/maps-pipeline/safe-artefact-write.mjs';
import { fgbDownloads, sourceVerdict } from '@civgraph/maps-pipeline/source-download.mjs';
import { scanSourceCacheFast } from '../lib/civgraph-fast.mjs';

/** @typedef {import('@civgraph/maps-pipeline/source-download.mjs').DownloadChecksum} DownloadChecksum */
/** @typedef {import('@civgraph/maps-pipeline/source-download.mjs').WrittenDifference} WrittenDifference */
/** @typedef {{ id: string, sourceMapId?: string, sourceFile?: string, aliasOf?: string, cloneOf?: string }} DrawnLayer */

assertKnownFlags(['--ids', '--recorded', '--source-root']);
const CONCURRENCY = 8;
const RECORDED = process.argv.includes('--recorded');
/** @param {string} name */
const argValue = (name) => { const at = process.argv.indexOf(name); return at < 0 ? undefined : String(process.argv[at + 1] || ''); };
const ids = argValue('--ids');
const ONLY = new Set(String(ids || '').split(',').map((s) => s.trim()).filter(Boolean));
if (ids !== undefined && !ONLY.size) { console.error('FAIL: --ids was given with no map ids.'); process.exit(2); }
const SOURCE_ROOT = resolve(argValue('--source-root') || '.');

const count = { same: 0, writtenDown: 0, noLocal: 0 };
/** @type {string[]} */
const faults = [];
/** @type {string[]} */
const known = [];

const fast = RECORDED ? scanSourceCacheFast({
  root: process.cwd(),
  sourceRoot: SOURCE_ROOT,
  dataOrigin: SITE.dataOrigin,
  ...(ONLY.size ? { ids: [...ONLY] } : {}),
}) : null;

if (fast) {
  count.same = fast.same;
  count.writtenDown = fast.writtenDown;
  count.noLocal = fast.noLocal;
  known.push(...fast.known);
  faults.push(...fast.faults);
} else {
  const readJson = (/** @type {string} */ path) => JSON.parse(readFileSync(path, 'utf8'));

  const downloads = fgbDownloads(readJson('data/database/maps.json'), SITE.dataOrigin);
  /** @type {Record<string, DownloadChecksum>} */
  const checksums = readJson('data/database/download-checksums.json').downloads;
  /** @type {{ layers: Record<string, WrittenDifference>, stale?: Record<string, string> }} */
  const { layers: written, stale = {} } = readJson('config/tile-source-differences.json');
  /** @type {{ layers: DrawnLayer[] }} */
  const render = readJson('render/metadata/maps-test.json');

  const work = render.layers.flatMap((layer) => {
    const download = downloads.get(layer.sourceMapId || layer.id);
    if (!layer.sourceFile || layer.aliasOf || layer.cloneOf || !download) return [];
    if (ONLY.size && !ONLY.has(layer.id) && !ONLY.has(String(layer.sourceMapId))) return [];
    return [{ id: layer.id, download, local: resolve(SOURCE_ROOT, layer.sourceFile) }];
  });

  /** What R2 says of a download now. @param {string} url @returns {Promise<DownloadChecksum>} */
  async function asked(url) {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    const etag = res.headers.get('etag');
    if (!res.ok || !etag) throw new Error(res.ok ? 'no ETag returned' : `HTTP ${res.status}`);
    return { bytes: Number(res.headers.get('content-length')), etag: etag.replace(/^W\/|"/g, '') };
  }

  /** @param {{ id: string, download: string, local: string }} item */
  async function check({ id, download, local }) {
    if (!existsSync(local)) { count.noLocal += 1; return; }
    const bytes = readFileSync(local);
    let checksum;
    try { checksum = RECORDED ? checksums[download] : await asked(download); }
    catch (error) { faults.push(`${id}: ${download} could not be read: ${/** @type {Error} */ (error).message}`); return; }
    const { state, why } = sourceVerdict({
      layerId: id, bytes, sha256: createHash('sha256').update(bytes).digest('hex'), download, checksum, written: written[id]
    });
    if (state === 'refused' && stale[id]) { known.push(id); return; }
    if (state === 'refused') { faults.push(`${id}: ${why}`); return; }
    if (stale[id]) faults.push(`${id}: its working copy is no longer out of date. Take it off "stale" in config/tile-source-differences.json`);
    if (state === 'same') count.same += 1; else count.writtenDown += 1;
  }

  const queue = [...work];
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) await check(item);
  }));
}

if (known.length) console.log(`note: ${known.length} working copies are known to be out of date and are never built from: ${known.sort().join(', ')}`);
for (const fault of faults.sort()) console.error(`FAIL ${fault}`);
if (faults.length) {
  console.error('\nA map is drawn from its working copy. Put the download in the working copy\'s place under a new');
  console.error('dated name, point the layer\'s sourceFile at it, rebuild the tiles and upload them under a new name.');
  process.exitCode = 1;
}
console.log(`source-cache${faults.length ? '' : ' OK'}: ${count.same} working copies are the download, ${count.writtenDown} differ for a written reason, `
  + `${known.length} known out of date, ${faults.length} at fault; ${count.noLocal} have no working copy here`);
