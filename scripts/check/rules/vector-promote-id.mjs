#!/usr/bin/env node
/**
 * No tiled polygon/line layer may ship without a promoteId.
 *
 * WHY THIS MATTERS
 *
 * A polygon or line clipped across a tile boundary arrives as several features. Without
 * a promoteId MapLibre treats each fragment as its own feature, so hover highlights one
 * piece of a county, selection returns a fragment, and any per-feature statistic is
 * computed over a fragment rather than the feature. Points cannot split, so they are
 * exempt -- which is the whole distinction this validator draws.
 *
 * build-test-pmtiles.mjs injects `civ_fid` (the source FID) into every polygon/line
 * archive precisely so a promoteId is always available, and
 * promote-test-converted-layers.mjs ranks it last so a natural key wins. Three layers
 * still slipped through with no promoteId at all, and nothing reported it:
 *
 *   bedrock-geology-11000000-ireland-roini-itm
 *   community-scale-coastal-flood-extents-high-end-future-scenario
 *   community-scale-coastal-flood-extents-mid-range-future-scenario
 *
 * Verified 2026-08-23 by reading the published archives over HTTP: all three DO carry
 * civ_fid, in the tile metadata and in the tiles. So the archives were correct and only
 * the metadata record was wrong -- no rebuild, a metadata fix.
 *
 * MEASURED SCOPE, because the raw number is misleading: 116 vector layers had no
 * promoteId, and 113 of them are points. Counting points made a 3-layer defect look like
 * a 116-layer one.
 *
 * A promoteId must also be POPULATED. ded-1930-04-01 and ded-1939-04-01 named OBJECTID, which is
 * null on every one of their features, so MapLibre had no id at all to join tile pieces on
 * (fixed 2026-11-01: civ_fid). For every layer whose source FlatGeobuf is on this machine, the
 * validator reads the first SAMPLE features and fails when the promoteId property is missing or
 * empty on any of them. civ_fid is exempt: build-test-pmtiles injects it as the row number, so
 * it is never in the source file. Layers without a local source are counted, not checked.
 *
 * Offline, so it belongs to `check:` rather than `verify:`.
 *
 *   node scripts/check/rules/vector-promote-id.mjs [--sample N] [--report-only]
 */
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { ByteBuffer } from 'flatbuffers';
import { magicbytes, SIZE_PREFIX_LEN } from 'flatgeobuf/lib/mjs/constants.js';
import { Feature } from 'flatgeobuf/lib/mjs/flat-geobuf/feature.js';
import { parseProperties } from 'flatgeobuf/lib/mjs/generic/feature.js';
import { fromByteBuffer as headerFromByteBuffer } from 'flatgeobuf/lib/mjs/header-meta.js';
import { calcTreeSize } from 'flatgeobuf/lib/mjs/packedrtree.js';
import { scanFgbPromoteIdFast } from '../../lib/civgraph-fast.mjs';

const RENDER = 'render/metadata/maps-test.json';
const SPLITTABLE = new Set(['polygon', 'multipolygon', 'line', 'linestring', 'multilinestring']);

/**
 * @typedef {{ key: string, sourceFile: string, promoteId: string }} SampleJob
 * @typedef {{ key: string, seen: number, empty: number, error?: string }} SampleOutcome
 * @typedef {{ id: string, sourceType?: string, geometryType?: string, promoteId?: string, sourceFile?: string }} RenderLayer
 */

/**
 * Read exactly `length` bytes from `fd` at `position` into `buf` at `offset`, returning bytes read.
 * @param {number} fd
 * @param {Buffer} buf
 * @param {number} offset
 * @param {number} length
 * @param {number} position
 */
function readAt(fd, buf, offset, length, position) {
  let total = 0;
  while (total < length) {
    const n = readSync(fd, buf, offset + total, length - total, position + total);
    if (n === 0) break;
    total += n;
  }
  return total;
}

/**
 * Inspect the first `sampleLimit` features of a FlatGeobuf file for a populated `promoteId`
 * property without decoding geometries or reading the spatial R-tree index.
 * @param {string} sourceFile
 * @param {string} promoteId
 * @param {number} sampleLimit
 * @returns {{ seen: number, empty: number }}
 */
export function sampleFgbPromoteId(sourceFile, promoteId, sampleLimit) {
  const fd = openSync(sourceFile, 'r');
  try {
    const fileSize = fstatSync(fd).size;
    const headPrefix = Buffer.allocUnsafe(magicbytes.length + SIZE_PREFIX_LEN);
    if (readAt(fd, headPrefix, 0, headPrefix.length, 0) < headPrefix.length) {
      throw new Error('Not a FlatGeobuf file');
    }
    if (headPrefix[0] !== magicbytes[0] || headPrefix[1] !== magicbytes[1] || headPrefix[2] !== magicbytes[2]) {
      throw new Error('Not a FlatGeobuf file');
    }
    const headerLen = headPrefix.readUInt32LE(magicbytes.length);
    const headerBuf = Buffer.allocUnsafe(SIZE_PREFIX_LEN + headerLen);
    headPrefix.copy(headerBuf, 0, magicbytes.length, magicbytes.length + SIZE_PREFIX_LEN);
    if (readAt(fd, headerBuf, SIZE_PREFIX_LEN, headerLen, magicbytes.length + SIZE_PREFIX_LEN) < headerLen) {
      throw new Error('Truncated FlatGeobuf header');
    }
    const header = headerFromByteBuffer(new ByteBuffer(headerBuf));
    let pos = magicbytes.length + SIZE_PREFIX_LEN + headerLen;
    if (header.indexNodeSize > 0) pos += calcTreeSize(header.featuresCount, header.indexNodeSize);

    const hasColumn = (header.columns ?? []).some((col) => col.name === promoteId);
    const sizeBuf = Buffer.allocUnsafe(SIZE_PREFIX_LEN);
    let featBuf = Buffer.allocUnsafe(64 * 1024);
    let seen = 0;
    let empty = 0;

    while (seen < sampleLimit && pos < fileSize) {
      const nSize = readAt(fd, sizeBuf, 0, SIZE_PREFIX_LEN, pos);
      if (nSize === 0) break;
      if (nSize < SIZE_PREFIX_LEN) throw new Error('Truncated FlatGeobuf feature size');
      const featureLen = sizeBuf.readUInt32LE(0);
      if (pos + SIZE_PREFIX_LEN + featureLen > fileSize) throw new Error('Truncated FlatGeobuf feature');
      if (!hasColumn) {
        empty += 1;
        seen += 1;
        pos += SIZE_PREFIX_LEN + featureLen;
        continue;
      }
      const need = SIZE_PREFIX_LEN + featureLen;
      if (featBuf.length < need) featBuf = Buffer.allocUnsafe(Math.max(need, featBuf.length * 2));
      sizeBuf.copy(featBuf, 0, 0, SIZE_PREFIX_LEN);
      if (readAt(fd, featBuf, SIZE_PREFIX_LEN, featureLen, pos + SIZE_PREFIX_LEN) < featureLen) {
        throw new Error('Truncated FlatGeobuf feature');
      }
      const feature = Feature.getSizePrefixedRootAsFeature(new ByteBuffer(featBuf.subarray(0, need)));
      const props = /** @type {Record<string, unknown>} */ (parseProperties(feature, header.columns ?? []));
      const value = props[promoteId];
      if (value === null || value === undefined || value === '') empty += 1;
      seen += 1;
      pos += need;
    }
    return { seen, empty };
  } finally {
    closeSync(fd);
  }
}

/**
 * Run a batch of unique (sourceFile, promoteId) jobs synchronously.
 * @param {SampleJob[]} jobs
 * @param {number} sampleLimit
 * @returns {SampleOutcome[]}
 */
function runJobs(jobs, sampleLimit) {
  return jobs.map((job) => {
    try {
      const { seen, empty } = sampleFgbPromoteId(job.sourceFile, job.promoteId, sampleLimit);
      return { key: job.key, seen, empty };
    } catch (error) {
      return { key: job.key, seen: 0, empty: 0, error: /** @type {Error} */ (error).message };
    }
  });
}

/**
 * Run unique sampling jobs across worker_threads, always terminating every worker.
 * @param {SampleJob[]} jobs
 * @param {number} sampleLimit
 * @returns {Promise<Map<string, SampleOutcome>>}
 */
async function runJobsParallel(jobs, sampleLimit) {
  /** @type {Map<string, SampleOutcome>} */
  const byKey = new Map();
  if (!jobs.length) return byKey;
  const workerCount = Math.min(Math.max(1, availableParallelism()), 12, Math.ceil(jobs.length / 4));
  if (workerCount <= 1 || jobs.length < 8) {
    for (const outcome of runJobs(jobs, sampleLimit)) byKey.set(outcome.key, outcome);
    return byKey;
  }
  const chunkSize = Math.ceil(jobs.length / workerCount);
  /** @type {SampleJob[][]} */
  const chunks = [];
  for (let i = 0; i < jobs.length; i += chunkSize) chunks.push(jobs.slice(i, i + chunkSize));
  const scriptUrl = new URL(import.meta.url);
  /** @type {Worker[]} */
  const workers = [];
  try {
    const batches = await Promise.all(chunks.map((chunk) => new Promise((resolve, reject) => {
      const worker = new Worker(scriptUrl, { workerData: { jobs: chunk, sampleLimit } });
      workers.push(worker);
      /** @type {SampleOutcome[] | null} */
      let result = null;
      worker.on('message', (msg) => { result = /** @type {SampleOutcome[]} */ (msg); });
      worker.on('error', reject);
      worker.on('exit', (code) => {
        if (code !== 0) reject(new Error(`vector-promote-id worker exited ${code}`));
        else resolve(result ?? []);
      });
    })));
    for (const batch of /** @type {SampleOutcome[][]} */ (batches)) {
      for (const outcome of batch) byKey.set(outcome.key, outcome);
    }
    return byKey;
  } finally {
    await Promise.allSettled(workers.map((w) => w.terminate()));
  }
}

async function main() {
  // Populated: the promoteId names a property every sampled source feature carries.
  const argAt = process.argv.indexOf('--sample');
  const SAMPLE = argAt >= 0 ? Number(process.argv[argAt + 1]) || 500 : 500;
  const REPORT_ONLY = process.argv.includes('--report-only');

  /** @type {string[]} */
  let offenders = [];
  /** @type {string[]} */
  let unpopulated = [];
  /** @type {string[]} */
  let knownUnpopulated = [];
  let checked = 0;
  let sampled = 0;
  let noLocalSource = 0;

  const fast = scanFgbPromoteIdFast({ root: process.cwd(), metadata: RENDER, sample: SAMPLE });
  if (fast) {
    checked = fast.checked;
    sampled = fast.sampled;
    noLocalSource = fast.no_local_source;
    offenders = fast.offenders;
    unpopulated = fast.unpopulated;
    knownUnpopulated = fast.known_unpopulated;
  } else {
    const render = /** @type {{ layers?: RenderLayer[] }} */ (JSON.parse(readFileSync(RENDER, 'utf8')));

    for (const layer of render.layers || []) {
      if (layer.sourceType !== 'pmtiles' && layer.sourceType !== 'mvt') continue;
      if (!SPLITTABLE.has(String(layer.geometryType || '').toLowerCase())) continue;
      checked += 1;
      if (!layer.promoteId) offenders.push(layer.id);
    }

    // Layers flagged when this check was added (2026-11-01) and left for a later batch: reported as
    // warnings, so the check fails only on a NEW layer with an unpopulated promoteId. Remove an id here
    // once its layer is switched to a populated key.
    const KNOWN_UNPOPULATED = new Set([
      'dcc-journey-times-across-dublin-city-from-dublin-city-council-traffic-departments-trips-system-vector',
      'dcc-noise-maps-from-traffic-sources-in-dublin-city-council-vector',
      'settlements-2015-craigavon-vector',
      'tii-national-road-network-vector',
    ]);
    /** @type {Array<{ layer: RenderLayer, key: string }>} */
    const candidates = [];
    /** @type {Map<string, SampleJob>} */
    const uniqueJobs = new Map();
    for (const layer of render.layers || []) {
      if (layer.sourceType !== 'pmtiles' && layer.sourceType !== 'mvt') continue;
      if (!SPLITTABLE.has(String(layer.geometryType || '').toLowerCase())) continue;
      if (!layer.promoteId || layer.promoteId === 'civ_fid') continue;
      if (!layer.sourceFile || !/\.fgb$/i.test(layer.sourceFile) || !existsSync(layer.sourceFile)) { noLocalSource += 1; continue; }
      sampled += 1;
      const key = `${layer.sourceFile}\0${layer.promoteId}`;
      candidates.push({ layer, key });
      if (!uniqueJobs.has(key)) uniqueJobs.set(key, { key, sourceFile: layer.sourceFile, promoteId: layer.promoteId });
    }

    const outcomes = await runJobsParallel([...uniqueJobs.values()], SAMPLE);

    for (const { layer, key } of candidates) {
      const outcome = outcomes.get(key);
      if (!outcome || outcome.error) {
        unpopulated.push(`${layer.id}: could not read ${layer.sourceFile} (${outcome?.error ?? 'unknown error'})`);
        continue;
      }
      if (outcome.seen && outcome.empty) {
        (KNOWN_UNPOPULATED.has(layer.id) ? knownUnpopulated : unpopulated).push(
          `${layer.id}: promoteId ${layer.promoteId} is empty on ${outcome.empty} of the first ${outcome.seen} source features`
        );
      }
    }
  }
  if (knownUnpopulated.length) {
    console.warn(`WARN: ${knownUnpopulated.length} known layer(s) still have a promoteId their source features do not carry (KNOWN_UNPOPULATED):`);
    for (const line of knownUnpopulated) console.warn(`  - ${line}`);
  }
  if (unpopulated.length) {
    console.error(`${REPORT_ONLY ? 'REPORT' : 'FAIL'}: ${unpopulated.length} tiled polygon/line layer(s) have a promoteId their features do not carry.`);
    for (const line of unpopulated) console.error(`  - ${line}`);
    console.error('');
    console.error('  Switch them to a populated unique key (civ_fid, which the archives carry) and rebuild');
    console.error('  their feature indexes (build-test-feature-indexes.mjs --ids <id> with featureIndexIdFromFid).');
    if (!REPORT_ONLY) process.exit(1);
  }

  if (offenders.length) {
    console.error(`FAIL: ${offenders.length} tiled polygon/line layer(s) have no promoteId.`);
    for (const id of offenders.slice(0, 20)) console.error(`  - ${id}`);
    if (offenders.length > 20) console.error(`  ... and ${offenders.length - 20} more`);
    console.error('');
    console.error('  Features that cross a tile boundary will split into fragments: per-fragment');
    console.error('  hover, selection and statistics.');
    console.error('');
    console.error('  build-test-pmtiles.mjs injects civ_fid into every polygon/line archive, so the');
    console.error('  usual fix is promoteId: "civ_fid". CONFIRM the archive actually declares it');
    console.error('  before setting that -- a promoteId naming a field the tiles do not carry is');
    console.error('  no better than none, and it hides the problem instead of reporting it.');
    process.exit(1);
  }

  console.log(`PASS: all ${checked} tiled polygon/line layer(s) carry a promoteId; ${sampled} checked as populated against their local source (${noLocalSource} have no local source).`);
}

if (!isMainThread && parentPort) {
  const { jobs, sampleLimit } = /** @type {{ jobs: SampleJob[], sampleLimit: number }} */ (workerData);
  parentPort.postMessage(runJobs(jobs, sampleLimit));
} else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
