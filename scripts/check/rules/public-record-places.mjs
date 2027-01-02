#!/usr/bin/env node
// @ts-check
/**
 * No public record names a local drive, a drive audit or a local folder (owner, 25 Dec 2026).
 * What counts is in scripts/lib/local-places.mjs. Reads, whole:
 *   - every tracked text file the records are built from or the site serves as data (ROOTS);
 *   - the records as built (Browse, the elections, their summaries and their sources), where a build
 *     is present: a phrase a build script writes itself is in no tracked data file. A worktree's link
 *     to the shared snapshot is another tree's build, so what it says is a warning here, not a fault.
 *
 *   node scripts/check/rules/public-record-places.mjs            check
 *   node scripts/check/rules/public-record-places.mjs --tracked  leave the build out
 */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { REPO_ROOT, recordPaths } from '@civgraph/config/node';
import { findCivgraphFast, scanPlacesFast } from '../../lib/civgraph-fast.mjs';
import { localPlacesIn, mayNameLocalPlace } from '../../lib/local-places.mjs';

export const ROOTS = ['data', 'render/metadata', 'site', 'packages/registries/src/browser', 'tests'];
const TEXT = /\.(?:json|jsonl|ndjson|geojson|csv|tsv|txt|md|html|xml|svg)$/;
const JSON_TEXT = /\.(?:json|jsonl|ndjson|geojson)$/;

/**
 * @typedef {{ idx: number, abs: string, label: string, kind: 'tracked' | 'built', own: boolean }} ScanTask
 * @typedef {{ trackedCount: number, ownBuiltCount: number, problems: Array<{ idx: number, lines: string[] }>, snapshot: number }} ScanResult
 */

/**
 * What a file says that it may not.
 * @param {string} file
 * @param {string} text
 * @returns {string[]}
 */
export function placeProblems(file, text) {
  return localPlacesIn(text, { json: JSON_TEXT.test(file) }).map((p) => {
    const line = text.slice(0, p.at).split('\n').length;
    return `${file}:${line}: names ${p.what} ("${p.text}")`;
  });
}

/**
 * Scan a batch of files synchronously (used both by workers and for small in-process runs).
 * Reads raw bytes and runs the pure-ASCII prefilter on latin1 first to avoid UTF-8 decoding
 * clean files; any potential hit is decoded as UTF-8 for exact line/column matching.
 * @param {ScanTask[]} tasks
 * @returns {ScanResult}
 */
function scanBatch(tasks) {
  let trackedCount = 0;
  let ownBuiltCount = 0;
  let snapshot = 0;
  /** @type {Array<{ idx: number, lines: string[] }>} */
  const problems = [];
  for (const task of tasks) {
    let raw;
    try {
      raw = readFileSync(task.abs);
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') continue;
      throw error;
    }
    if (task.kind === 'tracked') trackedCount += 1;
    else if (task.own) ownBuiltCount += 1;
    const isJson = JSON_TEXT.test(task.label);
    if (!mayNameLocalPlace(raw.toString('latin1'), { json: isJson })) continue;
    const hits = placeProblems(task.label, raw.toString('utf8'));
    if (!hits.length) continue;
    if (task.kind === 'tracked' || task.own) problems.push({ idx: task.idx, lines: hits });
    else snapshot += 1;
  }
  return { trackedCount, ownBuiltCount, problems, snapshot };
}

/** The tracked text files under ROOTS (missing files are filtered on read to avoid extra stat calls). @returns {string[]} */
function tracked() {
  return execFileSync('git', ['ls-files', '-z', '--', ...ROOTS], { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 1 << 28 })
    .split('\0').filter((f) => TEXT.test(f));
}

/** The directories of the records build that are present, and whether each is this tree's own. @returns {{ dir: string, own: boolean }[]} */
function builtDirs() {
  const p = recordPaths();
  return [p.BROWSE_DIR, p.ELECTION_BUNDLE_DIR, p.ELECTION_SUMMARY_DIR, p.PROVENANCE_PART_DIR, p.PROVENANCE_SHARD_DIR]
    .filter((dir) => existsSync(dir))
    .map((dir) => ({ dir, own: !lstatSync(dir).isSymbolicLink() }));
}

/** The files of the records build that is present, and whether they are this tree's own. @returns {{ file: string, own: boolean }[]} */
function built() {
  return builtDirs().flatMap(({ dir, own }) => readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => TEXT.test(f))
    .map((f) => ({ file: path.join(dir, f), own })));
}

/**
 * Scan tasks across worker_threads with round-robin balancing (so large GeoJSON/JSON directories
 * spread evenly across workers), restoring deterministic task order and always terminating workers.
 * @param {ScanTask[]} tasks
 * @returns {Promise<{ trackedCount: number, ownBuiltCount: number, problems: string[], snapshot: number }>}
 */
async function scanParallel(tasks) {
  const workerCount = Math.min(Math.max(1, availableParallelism()), 16, Math.ceil(tasks.length / 250));
  if (workerCount <= 1 || tasks.length < 500) {
    const r = scanBatch(tasks);
    return { trackedCount: r.trackedCount, ownBuiltCount: r.ownBuiltCount, snapshot: r.snapshot, problems: r.problems.flatMap((p) => p.lines) };
  }
  /** @type {ScanTask[][]} */
  const chunks = Array.from({ length: workerCount }, () => []);
  for (let i = 0; i < tasks.length; i += 1) /** @type {ScanTask[]} */ (chunks[i % workerCount]).push(/** @type {ScanTask} */ (tasks[i]));
  const scriptUrl = new URL(import.meta.url);
  /** @type {Worker[]} */
  const workers = [];
  try {
    const results = await Promise.all(chunks.map((chunk) => new Promise((resolve, reject) => {
      const worker = new Worker(scriptUrl, { workerData: chunk });
      workers.push(worker);
      /** @type {ScanResult | null} */
      let result = null;
      worker.on('message', (msg) => { result = /** @type {ScanResult} */ (msg); });
      worker.on('error', reject);
      worker.on('exit', (code) => {
        if (code !== 0) reject(new Error(`public-record-places worker exited ${code}`));
        else resolve(result ?? { trackedCount: 0, ownBuiltCount: 0, problems: [], snapshot: 0 });
      });
    })));
    let trackedCount = 0;
    let ownBuiltCount = 0;
    let snapshot = 0;
    /** @type {Array<{ idx: number, lines: string[] }>} */
    const grouped = [];
    for (const r of /** @type {ScanResult[]} */ (results)) {
      trackedCount += r.trackedCount;
      ownBuiltCount += r.ownBuiltCount;
      snapshot += r.snapshot;
      grouped.push(...r.problems);
    }
    grouped.sort((a, b) => a.idx - b.idx);
    return { trackedCount, ownBuiltCount, snapshot, problems: grouped.flatMap((p) => p.lines) };
  } finally {
    await Promise.allSettled(workers.map((w) => w.terminate()));
  }
}

async function main() {
  const files = tracked();
  const trackedOnly = process.argv.includes('--tracked');
  let trackedCount = 0;
  let ownBuiltCount = 0;
  /** @type {string[]} */
  let problems = [];
  let snapshot = 0;

  if (findCivgraphFast()) {
    const trackedRes = files.length ? scanPlacesFast({ root: REPO_ROOT, files }) : null;
    const dirs = trackedOnly ? [] : builtDirs();
    const ownDirs = dirs.filter((d) => d.own).map((d) => d.dir);
    const snapshotDirs = dirs.filter((d) => !d.own).map((d) => d.dir);
    const ownRes = ownDirs.length ? scanPlacesFast({ root: REPO_ROOT, dirs: ownDirs }) : null;
    const snapRes = snapshotDirs.length ? scanPlacesFast({ root: REPO_ROOT, dirs: snapshotDirs }) : null;
    trackedCount = trackedRes?.files_scanned ?? 0;
    ownBuiltCount = ownRes?.files_scanned ?? 0;
    problems = [
      ...(trackedRes?.findings.flatMap((f) => f.problems) ?? []),
      ...(ownRes?.findings.flatMap((f) => f.problems) ?? []),
    ];
    snapshot = snapRes?.files_with_problems ?? 0;
  } else {
    const build = trackedOnly ? [] : built();
    /** @type {ScanTask[]} */
    const tasks = [
      ...files.map((f, idx) => ({ idx, abs: path.join(REPO_ROOT, f), label: f, kind: /** @type {const} */ ('tracked'), own: true })),
      ...build.map(({ file, own }, i) => ({ idx: files.length + i, abs: file, label: path.relative(REPO_ROOT, file).replace(/\\/g, '/'), kind: /** @type {const} */ ('built'), own })),
    ];
    ({ trackedCount, ownBuiltCount, problems, snapshot } = await scanParallel(tasks));
  }
  if (snapshot) console.warn(`WARN: ${snapshot} files of the shared records snapshot name a local place; the next records build replaces them.`);
  if (problems.length) {
    for (const p of problems.slice(0, 40)) console.error(`FAIL: ${p}`);
    if (problems.length > 40) console.error(`... and ${problems.length - 40} more`);
    console.error('A public record never names a local drive or folder: say what the source is, not where a copy is. If only built files are named, build them again.');
    process.exit(1);
  }
  console.log(`public-record-places OK: ${trackedCount} data files${ownBuiltCount ? ` and ${ownBuiltCount} built record files` : ' (no records build of this tree here)'} name no local drive or folder`);
}

if (!isMainThread && parentPort) {
  parentPort.postMessage(scanBatch(/** @type {ScanTask[]} */ (workerData)));
} else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
