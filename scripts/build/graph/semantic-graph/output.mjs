// Writing graph outputs: only files whose content changed are rewritten, stale ones removed, the lookup index digested.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { BUILD_DIR, GRAPH_DIR } from '@civgraph/loader/paths.mjs';
import { OUTPUT_DIR, GENERATED_AT, gzipAsync, gunzipAsync, LOOKUP_BUCKETS } from './context.mjs';
import { compactObject } from './records.mjs';
/** @typedef {import('./types.mjs').SlugSummary} SlugSummary */
/** @typedef {import('./types.mjs').RelatedIndex} RelatedIndex */

/**
 * Which of `count` files a key lives in: FNV-1a over the key's UTF-16 code units. browse.js
 * (lookupBucket) and scripts/build/build-browse-indexes.mjs have the same function; all three must
 * agree, or a record page looks in the wrong file and finds nothing.
 * @param {unknown} key
 * @param {number} count
 */
export function lookupBucket(key, count) {
  let hash = 0x811c9dc5;
  const text = String(key);
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % count;
}

/**
 * The lookups a record page makes, in small files (indexes/lookup/).
 *
 * A Browse record page used to download about 56 MB to show its facts: the record-to-entity
 * map for its type (up to 14 MB), the subject-to-shard map (20 MB) and the four parts of the
 * slug index (28 MB), each one whole, to read one key from each. Every map is now split by a
 * hash of its key, which the page computes for itself, so it reads only the piece that holds
 * the key:
 *
 *   lookup/browse/<n>.json   "persons:<slug>" and the record's other keys -> entity id
 *   lookup/entity/<n>.json   entity id -> its summary (label, types, slug, Browse record), with
 *                            the shard numbers of its statements (st), the statements that
 *                            point at it (rv) and the statements it is the source of (ss)
 *   lookup/slug/<n>.json     entity page slug -> entity id
 *
 * lookup.json says how many pieces there are, the URL patterns, and `version`, a digest of the
 * index files, which browse.js appends to each URL so a rebuilt graph is never mixed with a
 * cached copy of the old one. The whole-file maps are still written, for the validator and for
 * a browse.js that predates this.
 * @param {object} indexes
 * @param {Record<string, string>} indexes.browseMapping  Browse key -> entity id
 * @param {[string, SlugSummary][]} indexes.entitySummaries  entity id -> its summary
 * @param {Record<string, string>} indexes.bySlug  entity page slug -> entity id
 * @param {Record<string, number>} indexes.subjectShardIndex  entity id -> the shard of its statements
 * @param {RelatedIndex} indexes.reverseIndex  the statements whose value it is
 * @param {RelatedIndex} indexes.sourceIndex  the statements that cite it
 */
export async function writeLookupIndex({ browseMapping, entitySummaries, bySlug, subjectShardIndex, reverseIndex, sourceIndex }) {
  const dir = path.join(OUTPUT_DIR, 'indexes', 'lookup');
  /** @param {keyof typeof LOOKUP_BUCKETS} kind @param {[string, unknown][]} entries */
  const write = async (kind, entries) => {
    const count = LOOKUP_BUCKETS[kind];
    /** @type {Record<string, unknown>[]} */
    const buckets = Array.from({ length: count }, () => ({}));
    for (const [key, value] of entries) /** @type {Record<string, unknown>} */ (buckets[lookupBucket(key, count)])[key] = value;
    await fs.mkdir(path.join(dir, kind), { recursive: true });
    // Pre-register every bucket's index digest in exact deterministic bucket order, then issue
    // disk writes in bounded concurrent batches so NTFS I/O overlaps across buckets.
    const prepared = [];
    for (let index = 0; index < count; index += 1) {
      const filePath = path.join(dir, kind, `${String(index).padStart(4, '0')}.json`);
      const text = `${JSON.stringify({ schemaVersion: 1, generatedAt: GENERATED_AT, items: buckets[index] })}\n`;
      const resolved = path.resolve(filePath);
      const stripped = withoutStamp(text);
      noteIndexContent(resolved, stripped);
      prepared.push({ filePath, text, stripped });
    }
    const CONCURRENCY = 32;
    for (let i = 0; i < prepared.length; i += CONCURRENCY) {
      await Promise.all(prepared.slice(i, i + CONCURRENCY).map((p) => writeIfChanged(p.filePath, p.text, { skipIndexDigest: true, stripped: p.stripped })));
    }
  };
  await write('browse', Object.entries(browseMapping));
  await write('entity', entitySummaries.map(([entityId, summary]) => [entityId, compactObject({
    ...summary,
    st: subjectShardIndex[entityId],
    rv: reverseIndex.entityToShardIndex[entityId],
    ss: sourceIndex.entityToShardIndex[entityId]
  })]));
  await write('slug', Object.entries(bySlug));

  indexDigestValue = indexDigest.digest('hex').slice(0, 12);
  const url = '/data/graph/indexes/lookup.json';
  const doc = {
    schemaVersion: 1,
    generatedAt: GENERATED_AT,
    version: indexDigestValue,
    hash: 'fnv-1a 32-bit over UTF-16 code units, modulo the bucket count',
    buckets: LOOKUP_BUCKETS,
    bucketPad: 4,
    urls: {
      browse: '/data/graph/indexes/lookup/browse/{bucket}.json',
      entity: '/data/graph/indexes/lookup/entity/{bucket}.json',
      slug: '/data/graph/indexes/lookup/slug/{bucket}.json'
    },
    // Shard numbers in the entity lookup become URLs by these patterns, {n} padded to `pad`.
    shards: {
      statements: { url: '/data/graph/indexes/statements-by-subject-shards/statements-by-subject-{n}.json', pad: 4 },
      reverse: { url: `/data/graph/indexes/${reverseIndex.prefix}-shards/${reverseIndex.prefix}-{n}.json`, pad: 3 },
      sourceStatements: { url: `/data/graph/indexes/${sourceIndex.prefix}-shards/${sourceIndex.prefix}-{n}.json`, pad: 3 }
    }
  };
  await writeJson(path.join(OUTPUT_DIR, 'indexes', 'lookup.json'), doc);
  return { url, version: indexDigestValue, doc };
}

/**
 * @param {string} filePath
 * @param {unknown} payload
 * @returns {Promise<number>} the uncompressed size in bytes
 */
export async function writeGzipJson(filePath, payload) {
  const text = `${JSON.stringify(payload, null, 2)}\n`;
  await writeGzipText(filePath, text);
  return Buffer.byteLength(text);
}

/**
 * @param {string} filePath
 * @param {string} text
 */
export async function writeGzipText(filePath, text) {
  await writeIfChanged(filePath, text, { gzipped: true });
}

// The output is no longer wiped before a build: files are rewritten only when their content
// changes (writeIfChanged), and removeUnwrittenOutputs() deletes, after the build, whatever this
// build did not write, so nothing stale survives.
/** @type {Set<string>} */
const previousOutputs = new Set();
/** @type {Set<string>} */
export const writtenOutputs = new Set();
export let keptUnchanged = 0;

/**
 * What each output held when this build last wrote or kept it: its size and modification time
 * (nanoseconds) and the digest of its (uncompressed) text. A file still of that size and time holds
 * that text, so an unchanged output is known by the digest of the new text alone, without reading
 * and unzipping the old one (about 3.8 GB, wave 45). A file whose time could be shared by a later
 * write (git's racy rule) is not recorded: one written within the last few seconds on a file system
 * whose clock counts whole milliseconds or coarser. Where times carry finer digits (NTFS keeps
 * 100 ns, ext4 1 ns), a later write shows a different time, so a file this build has just written
 * is recorded too, and the next build need not read it back. No file is recorded when the build
 * has no build folder (CIVGRAPH_BUILD_DIR=legacy).
 * @typedef {{ size: string, mtime: string, digest: string }} OutputDigest
 */
const DIGESTS = BUILD_DIR ? path.join(BUILD_DIR, 'graph-output-digests.json') : null;
const RACY_MS = 5000;
/** @type {Map<string, OutputDigest>} */
let digestsBefore = new Map();
/** @type {Map<string, OutputDigest>} */
const digestsNow = new Map();
const sha1 = (/** @type {string} */ text) => crypto.createHash('sha1').update(text).digest('hex');

/**
 * Note what `resolved` holds now (`digest` of its text), unless a later write could share its time (OutputDigest).
 * @param {string} resolved
 * @param {string} digest
 */
async function noteDigest(resolved, digest) {
  const st = await fs.stat(resolved, { bigint: true });
  const fineClock = st.mtimeNs % 1000000n !== 0n;
  if (fineClock || Date.now() - Number(st.mtimeMs) > RACY_MS) digestsNow.set(resolved, { size: String(st.size), mtime: String(st.mtimeNs), digest });
}

/**
 * @param {string} dir
 * @param {Set<string>} out
 * @returns {Promise<Set<string>>} out, with every file under dir added
 */
async function listFiles(dir, out) {
  let entries = [];
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await listFiles(full, out); else out.add(path.resolve(full));
  }
  return out;
}

export async function resetOutputDirectory() {
  const resolved = path.resolve(OUTPUT_DIR);
  const expected = path.resolve(GRAPH_DIR);
  if (resolved !== expected) throw new Error(`Refusing to reset unexpected graph output path: ${resolved}`);
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  await listFiles(OUTPUT_DIR, previousOutputs);
  if (DIGESTS) {
    try { digestsBefore = new Map(Object.entries(JSON.parse(await fs.readFile(DIGESTS, 'utf8')))); } catch { digestsBefore = new Map(); }
  }
}

export async function removeUnwrittenOutputs() {
  let removed = 0;
  for (const file of previousOutputs) {
    if (writtenOutputs.has(file)) continue;
    await fs.rm(file, { force: true });
    removed += 1;
  }
  if (DIGESTS) {
    const entries = [...digestsNow].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    await fs.writeFile(DIGESTS, `${JSON.stringify(Object.fromEntries(entries))}
`);
  }
  return removed;
}

/** @param {string} text */
const withoutStamp = (text) => text.replace(/"generatedAt":\s*"[^"]*"/g, '"generatedAt":""');

// A digest of everything written under indexes/, apart from build stamps: the lookup head's
// `version` (writeLookupIndex). browse.js puts it on every lookup and shard URL, so a rebuild
// that changes a shard is a new URL rather than a day-old copy from the browser's cache (the
// graph is served with max-age=86400); a rebuild that changes nothing keeps every URL.
const indexDigest = crypto.createHash('sha1');
/** @type {string | null} */
let indexDigestValue = null;
/**
 * @param {string} resolved
 * @param {string} text  the content without its build stamps
 */
function noteIndexContent(resolved, text) {
  if (indexDigestValue !== null) return;
  const relative = path.relative(path.join(OUTPUT_DIR, 'indexes'), resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return;
  indexDigest.update(`${relative.split(path.sep).join('/')}\n`);
  indexDigest.update(text);
}

/** Write `text` (gzipped when `gzipped`), unless the file already holds the same content apart
 * from its generatedAt stamp, in which case it is kept, stamp and all.
 * @param {string} filePath
 * @param {string} text
 * @param {{ gzipped?: boolean, skipIndexDigest?: boolean, stripped?: string }} [options]
 */
export async function writeIfChanged(filePath, text, { gzipped = false, skipIndexDigest = false, stripped: preStripped } = {}) {
  const resolved = path.resolve(filePath);
  writtenOutputs.add(resolved);
  const stripped = preStripped ?? withoutStamp(text);
  if (!skipIndexDigest) noteIndexContent(resolved, stripped);
  // Of the text without its stamps, so a new commit's stamp alone still finds the file unchanged.
  const digest = DIGESTS ? sha1(stripped) : '';
  if (previousOutputs.has(resolved)) {
    // The file still holds the text last recorded for it, by its size and time (OutputDigest): then
    // the digests alone say whether the text is the same, and a changed file is not read back.
    const before = digestsBefore.get(resolved);
    let recorded = false;
    if (before) {
      try {
        const st = await fs.stat(resolved, { bigint: true });
        recorded = String(st.size) === before.size && String(st.mtimeNs) === before.mtime;
      } catch {
        // gone: write it afresh
      }
    }
    if (before && recorded && before.digest === digest) {
      keptUnchanged += 1;
      digestsNow.set(resolved, before);
      return;
    }
    if (!recorded) {
      try {
        const raw = await fs.readFile(resolved);
        const old = gzipped ? (await gunzipAsync(raw)).toString('utf8') : raw.toString('utf8');
        if (old === text || withoutStamp(old) === stripped) {
          keptUnchanged += 1;
          if (DIGESTS) await noteDigest(resolved, digest);
          return;
        }
      } catch {
        // unreadable or not gzip: write it afresh
      }
    }
  }
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  await fs.writeFile(resolved, gzipped ? await gzipAsync(Buffer.from(text)) : text);
  if (DIGESTS) await noteDigest(resolved, digest);
}

/** @param {string} filePath */
export async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

/**
 * @param {string} filePath
 * @param {unknown} data
 * @param {{ pretty?: boolean }} [options]
 */
export async function writeJson(filePath, data, options = {}) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const pretty = options.pretty !== false;
  await writeIfChanged(filePath, `${JSON.stringify(data, null, pretty ? 2 : 0)}\n`);
}
