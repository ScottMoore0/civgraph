// @ts-check
/**
 * Copies a file or folder and proves the copy: each file is hashed (SHA-256) as it is read, written
 * under a temporary name, read back from the new disk and hashed again before it takes its own
 * name. Only adds: a file already there with other contents is reported and left alone, and nothing
 * is deleted or moved. Never follows a link or junction, and never enters a folder whose name says
 * RESTRICTED, nor copies a saved sign-in (cookies, a session). A file OneDrive keeps online only is
 * skipped and reported, since reading it would download it. Safe to stop and run again: the manifest says what is already proved.
 *
 * Used by scripts/build/holdings-copy.mjs; r2-second-copy.mjs does the same for objects on R2. The manifest is the one of 23 Dec 2026, with the
 * source's time added: sha256, bytes, verified, source, copy, source_mtime_ms.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isRestricted, isSignIn } from './second-copies.mjs';

/** @typedef {{ from: string, to: string, bytes: number, mtimeMs: number }} FileJob */
/** @typedef {{ why: 'link' | 'restricted' | 'sign-in' | 'online-only' | 'unreadable', path: string }} Skipped */
/** @typedef {{ sha256: string, bytes: number, verified: string, source: string, copy: string, mtimeMs: number | null }} ManifestRow */
/** @typedef {{ outcome: 'copied' | 'already' | 'different' | 'failed', row?: ManifestRow, note?: string }} Outcome */

const HEADER = 'sha256\tbytes\tverified\tsource\tcopy\tsource_mtime_ms';
/** A copy in progress: never a name a source uses. */
export const PART = '.civgraph-part';
const slash = (/** @type {string} */ p) => p.replace(/\\/g, '/');

/**
 * Every file of a folder (or the one file), and what was left out.
 * @param {string} from @param {string} to
 * @returns {{ files: FileJob[], skipped: Skipped[] }}
 */
export function listFiles(from, to) {
  /** @type {FileJob[]} */
  const files = [];
  /** @type {Skipped[]} */
  const skipped = [];
  const visit = (/** @type {string} */ src, /** @type {string} */ dst) => {
    if (isRestricted(path.basename(src))) { skipped.push({ why: 'restricted', path: src }); return; }
    try {
      const stat = lstatSync(src);
      if (stat.isSymbolicLink()) { skipped.push({ why: 'link', path: src }); return; }
      if (stat.isDirectory()) {
        for (const name of readdirSync(src).sort()) visit(`${src}/${name}`, `${dst}/${name}`);
      } else if (stat.isFile() && isSignIn(path.basename(src))) {
        skipped.push({ why: 'sign-in', path: src });
      } else if (stat.isFile()) {
        // An online-only OneDrive file has a size and no blocks on the disk.
        if (stat.blocks === 0 && stat.size > 65536 && /\/onedrive[^/]*\//i.test(slash(src))) skipped.push({ why: 'online-only', path: src });
        else files.push({ from: src, to: dst, bytes: stat.size, mtimeMs: Math.round(stat.mtimeMs) });
      }
    } catch { skipped.push({ why: 'unreadable', path: src }); }
  };
  visit(slash(from).replace(/\/+$/, ''), slash(to));
  return { files, skipped };
}

/** @param {string} file @param {string} [writeTo] also write what is read here @returns {Promise<string>} the SHA-256 */
export async function sha256Of(file, writeTo) {
  const hash = createHash('sha256');
  const read = createReadStream(file, { highWaterMark: 1 << 22 });
  if (writeTo) {
    const tap = new Transform({ transform(chunk, _encoding, done) { hash.update(chunk); done(null, chunk); } });
    await pipeline(read, tap, createWriteStream(writeTo));
  } else {
    for await (const chunk of read) hash.update(chunk);
  }
  return hash.digest('hex');
}

/** @param {string} file @returns {Map<string, ManifestRow>} by the copy's path, lower case */
export function readManifest(file) {
  /** @type {Map<string, ManifestRow>} */
  const rows = new Map();
  if (!existsSync(file)) return rows;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/).slice(1)) {
    if (!line || line.startsWith('#')) continue;
    const [sha256 = '', bytes = '', verified = '', source = '', copy = '', mtime = ''] = line.split('\t');
    if (copy) rows.set(slash(copy).toLowerCase(), { sha256, bytes: Number(bytes), verified, source: slash(source), copy: slash(copy), mtimeMs: mtime ? Number(mtime) : null });
  }
  return rows;
}

/** @param {string} file @param {Map<string, ManifestRow>} rows @param {Skipped[]} skipped */
export function writeManifest(file, rows, skipped) {
  mkdirSync(path.dirname(file), { recursive: true });
  const lines = [...rows.values()].sort((a, b) => (a.copy < b.copy ? -1 : 1))
    .map((r) => [r.sha256, r.bytes, r.verified, r.source, r.copy, r.mtimeMs ?? ''].join('\t'));
  const left = skipped.map((s) => `#skipped ${s.why}\t\t\t${s.path}\t\t`);
  writeFileSync(`${file}${PART}`, `${[HEADER, ...lines, ...left].join('\n')}\n`);
  renameSync(`${file}${PART}`, file);
}

/**
 * One file: 'copied', 'already' (there and the same), 'different' (there with other contents: left
 * alone) or 'failed'.
 * @param {FileJob} job
 * @param {ManifestRow | undefined} known
 * @returns {Promise<Outcome>}
 */
export async function copyFile(job, known) {
  const row = (/** @type {string} */ sha256) => ({ sha256, bytes: job.bytes, verified: 'ok', source: job.from, copy: job.to, mtimeMs: job.mtimeMs });
  try {
    if (existsSync(job.to)) {
      const there = lstatSync(job.to);
      if (!there.isFile()) return { outcome: 'different', note: 'not a file' };
      if (known?.verified === 'ok' && known.mtimeMs === job.mtimeMs && known.bytes === job.bytes && there.size === job.bytes) return { outcome: 'already', row: known };
      if (there.size !== job.bytes) return { outcome: 'different', note: `${there.size} bytes there, ${job.bytes} in the source` };
      const [a, b] = [await sha256Of(job.from), await sha256Of(job.to)];
      return a === b ? { outcome: 'already', row: row(a) } : { outcome: 'different', note: 'the same size, other contents' };
    }
    mkdirSync(path.dirname(job.to), { recursive: true });
    const part = `${job.to}${PART}`;
    const read = await sha256Of(job.from, part);
    const after = statSync(job.from);
    if (after.size !== job.bytes || Math.round(after.mtimeMs) !== job.mtimeMs) return { outcome: 'failed', note: 'the source changed while it was copied' };
    if (await sha256Of(part) !== read) return { outcome: 'failed', note: 'the copy read back differently' };
    utimesSync(part, after.atime, after.mtime);
    if (existsSync(job.to)) return { outcome: 'different', note: 'another program wrote it meanwhile' };
    renameSync(part, job.to);
    return { outcome: 'copied', row: row(read) };
  } catch (error) {
    return { outcome: 'failed', note: String(/** @type {Error} */ (error)?.message || error) };
  }
}

/**
 * Copies every job of one source and keeps its manifest.
 * @param {{ from: string, to: string }[]} jobs
 * @param {{ manifest: string, workers?: number, saveEveryMs?: number, log?: (line: string) => void }} options
 */
export function copyAll(jobs, options) {
  const found = jobs.map((job) => listFiles(job.from, job.to));
  return runJobs({ files: found.flatMap((f) => f.files), skipped: found.flatMap((f) => f.skipped) }, copyFile, options);
}

/**
 * Runs `copyOne` over a list, a few at a time, and keeps the manifest as it goes.
 * @template {FileJob} J
 * @param {{ files: J[], skipped: Skipped[] }} found
 * @param {(job: J, known: ManifestRow | undefined) => Promise<Outcome>} copyOne
 * @param {{ manifest: string, workers?: number, saveEveryMs?: number, log?: (line: string) => void }} options
 */
export async function runJobs({ files, skipped }, copyOne, { manifest, workers = 4, saveEveryMs = 300_000, log = () => {} }) {
  const rows = readManifest(manifest);
  const queue = [...files];
  const total = queue.length;
  const count = { copied: 0, already: 0, different: 0, failed: 0 };
  /** @type {string[]} */
  const problems = [];
  let saved = Date.now();
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const key = job.to.toLowerCase();
      const { outcome, row, note } = await copyOne(job, rows.get(key));
      count[outcome] += 1;
      if (row) rows.set(key, row);
      else problems.push(`${outcome}: ${job.from} -> ${job.to} (${note})`);
      if (Date.now() - saved > saveEveryMs) {
        saved = Date.now();
        writeManifest(manifest, rows, skipped);
        log(`  ${total - queue.length} of ${total} files`);
      }
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
  if (total || rows.size) writeManifest(manifest, rows, skipped);
  const bytes = [...rows.values()].reduce((sum, r) => sum + r.bytes, 0);
  return { ...count, skipped, problems, files: rows.size, bytes };
}

/**
 * Reads every copy of a manifest again. Returns what is missing or no longer matches.
 * @param {string} manifest
 * @returns {Promise<{ files: number, bytes: number, problems: string[], roots: string[] }>}
 */
export async function verifyAll(manifest, workers = 4) {
  const rows = [...readManifest(manifest).values()];
  const queue = [...rows];
  /** @type {string[]} */
  const problems = [];
  await Promise.all(Array.from({ length: workers }, async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      try {
        if (await sha256Of(row.copy) !== row.sha256) problems.push(`does not match: ${row.copy}`);
      } catch { problems.push(`cannot be read: ${row.copy}`); }
    }
  }));
  return { files: rows.length, bytes: rows.reduce((sum, r) => sum + r.bytes, 0), problems: problems.sort(), roots: [...new Set(rows.map((r) => r.source))] };
}
