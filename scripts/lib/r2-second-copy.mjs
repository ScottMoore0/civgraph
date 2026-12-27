// @ts-check
/**
 * Second copies of what is only on R2 (Cloudflare), for scripts/build/holdings-copy.mjs --r2:
 * scripts/lib/verified-copy.mjs with an object in place of a file. An object is read in pieces, so
 * a 48 GB one needs no memory and a run that stops goes on from the last whole piece. It is proved
 * by its ETag (packages/maps-pipeline/src/etag.mjs), which is worked out from the bytes as they
 * arrive, then by reading the copy back from the disk. An object whose ETag cannot be worked out is
 * reported and not kept as proved. Only adds, and never writes to R2.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, lstatSync, mkdirSync, renameSync, statSync, truncateSync, utimesSync } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { candidatePartSizes, createDigester, parseEtag } from '@civgraph/maps-pipeline/etag.mjs';
import { isRestricted, isSignIn } from './second-copies.mjs';
import { PART, runJobs, sha256Of } from './verified-copy.mjs';

/** One read: big enough to be quick, small enough for four at a time in memory. */
export const PIECE = 16 * 1024 * 1024;

/** @typedef {Pick<import('@civgraph/storage/s3.mjs').S3BlobStore, 'getRange' | 'listAll'>} ObjectStore */
/** @typedef {import('./verified-copy.mjs').FileJob & { key: string, etag: string }} ObjectJob */
/** @typedef {import('./verified-copy.mjs').Outcome} Outcome */

/** A name Windows cannot keep as it is. @param {string} name */
const badName = (name) => !name || /[<>:"|?*\\\x00-\x1f]|[. ]$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name);

/**
 * Every object under a prefix as a copy to make, and what was left out: a name that cannot be a
 * file's, two names that differ only in capitals, a saved sign-in.
 * @param {ObjectStore} store @param {string} prefix @param {string} to
 */
export async function listObjects(store, prefix, to) {
  /** @type {ObjectJob[]} */
  const files = [];
  /** @type {import('./verified-copy.mjs').Skipped[]} */
  const skipped = [];
  const taken = new Set();
  for await (const { key, size, etag, uploaded } of store.listAll({ prefix })) {
    const inside = key.slice(prefix.length);
    if (!inside && key.endsWith('/')) continue; // a folder's own marker
    const names = (inside || path.posix.basename(key)).split('/');
    const at = `${to}/${names.join('/')}`;
    const from = `r2:${key}`;
    if (names.some(isRestricted)) skipped.push({ why: 'restricted', path: from });
    else if (isSignIn(names[names.length - 1] ?? '')) skipped.push({ why: 'sign-in', path: from });
    else if (names.some(badName) || taken.has(at.toLowerCase()) || size === null || !etag) skipped.push({ why: 'unreadable', path: from });
    else {
      taken.add(at.toLowerCase());
      files.push({ key, etag, from, to: at, bytes: size, mtimeMs: uploaded ? Date.parse(uploaded) : 0 });
    }
  }
  return { files, skipped };
}

/** What works out an object's ETag and SHA-256 as its bytes go by; null when its ETag is of no kind known. @param {ObjectJob} job */
function prover(job) {
  const etag = parseEtag(job.etag);
  if (!etag) return null;
  const partSizes = etag.parts === null ? [] : candidatePartSizes(job.bytes, etag.parts);
  if (etag.parts !== null && !partSizes.length) return null;
  const digester = createDigester({ md5: etag.parts === null, partSizes });
  const sha = createHash('sha256');
  return {
    /** @param {Uint8Array} bytes */
    update(bytes) { digester.update(bytes); sha.update(bytes); },
    done() {
      const got = digester.result();
      const same = etag.parts === null ? got.md5 === etag.md5 : Object.values(got.multipart ?? {}).includes(`${etag.md5}-${etag.parts}`);
      return { same, sha256: sha.digest('hex') };
    },
  };
}

/** @param {string} file @param {{ update: (bytes: Uint8Array) => void }} proof */
async function readInto(file, proof) {
  for await (const chunk of createReadStream(file, { highWaterMark: 1 << 22 })) proof.update(chunk);
}

/**
 * One object: the outcomes of verified-copy.mjs copyFile().
 * @param {ObjectStore} store @param {ObjectJob} job @param {import('./verified-copy.mjs').ManifestRow | undefined} known @param {number} [piece]
 * @returns {Promise<Outcome>}
 */
export async function copyObject(store, job, known, piece = PIECE) {
  const row = (/** @type {string} */ sha256) => ({ sha256, bytes: job.bytes, verified: 'ok', source: job.from, copy: job.to, mtimeMs: job.mtimeMs });
  try {
    const proof = prover(job);
    if (!proof) return { outcome: 'failed', note: `its ETag ${job.etag} cannot be worked out, so a copy could not be proved` };
    if (existsSync(job.to)) {
      const there = lstatSync(job.to);
      if (!there.isFile()) return { outcome: 'different', note: 'not a file' };
      if (known?.verified === 'ok' && known.mtimeMs === job.mtimeMs && known.bytes === job.bytes && there.size === job.bytes) return { outcome: 'already', row: known };
      if (there.size !== job.bytes) return { outcome: 'different', note: `${there.size} bytes there, ${job.bytes} on R2` };
      await readInto(job.to, proof);
      const { same, sha256 } = proof.done();
      return same ? { outcome: 'already', row: row(sha256) } : { outcome: 'different', note: 'the same size, other contents' };
    }
    mkdirSync(path.dirname(job.to), { recursive: true });
    const part = `${job.to}${PART}`;
    // Whole pieces of a run that stopped are kept; if they are of another version the ETag tells.
    let at = existsSync(part) ? Math.floor(Math.min(statSync(part).size, job.bytes) / piece) * piece : 0;
    const out = await open(part, at ? 'r+' : 'w');
    try {
      await out.truncate(at);
      if (at) await readInto(part, proof);
      while (at < job.bytes) {
        const bytes = await store.getRange(job.key, at, Math.min(piece, job.bytes - at), { ifMatch: job.etag });
        proof.update(bytes);
        for (let done = 0; done < bytes.length;) done += (await out.write(bytes, done, bytes.length - done, at + done)).bytesWritten;
        at += bytes.length;
      }
    } finally { await out.close(); }
    const { same, sha256 } = proof.done();
    if (!same || await sha256Of(part) !== sha256) {
      truncateSync(part, 0); // this program's own unfinished file: the next run starts it afresh
      return { outcome: 'failed', note: same ? 'the copy read back differently' : 'what arrived is not what the ETag names' };
    }
    if (job.mtimeMs) utimesSync(part, new Date(job.mtimeMs), new Date(job.mtimeMs));
    if (existsSync(job.to)) return { outcome: 'different', note: 'another program wrote it meanwhile' };
    renameSync(part, job.to);
    return { outcome: 'copied', row: row(sha256) };
  } catch (error) {
    return { outcome: 'failed', note: String(/** @type {Error} */ (error)?.message || error) };
  }
}

/**
 * Copies every object of the given lists and keeps the manifest.
 * @param {ObjectStore} store @param {{ files: ObjectJob[], skipped: import('./verified-copy.mjs').Skipped[] }} found
 * @param {{ manifest: string, workers?: number, saveEveryMs?: number, log?: (line: string) => void }} options
 */
export const copyObjects = (store, found, options) => runJobs(found, (job, known) => copyObject(store, job, known), options);
