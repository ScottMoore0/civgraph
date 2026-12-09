#!/usr/bin/env node
/**
 * Fetch a list of OpenDataNI resources, one file per resource id (resource-files.mjs), politely:
 * one request at a time, a pause of at least 2 s before each, the library's default User-Agent
 * (crawlHeaders), no retry on a refusal. A 401, 403, 429, certificate error or bot-check page
 * stops all further requests to that host; the rest of its rows are recorded as not requested.
 * Each kept file gets a `.sha256` sidecar, and every row a line in the manifest CSV.
 *
 *   node scripts/ingest/opendatani/fetch-resources.mjs --list <rows.tsv> --target <folder>
 *        [--manifest <file.csv>] [--r2-prefix <key prefix>] [--max-bytes <n>] [--pause-ms 2000]
 *
 * The list is a TSV with a header naming at least dataset, resource_id and url (title, format,
 * size and licence are used when present): the gap audit's B-odni-*.tsv lists qualify. A rerun
 * skips a row whose file and sidecar already agree.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, appendFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { crawlHeaders } from '@civgraph/config/node';
import { isPendingExport, planPaths, refusalOf } from './resource-files.mjs';

/** @typedef {import('./resource-files.mjs').OdniResource & { licence: string, size: number }} ListedResource */
/**
 * A row's outcome, set once: '' only while the row is being decided.
 * @typedef {'' | 'ok' | 'ok-size-differs' | 'held' | 'failed' | 'refused' | 'not-requested' | 'skipped-size'} FetchStatus
 */
/**
 * @typedef {object} ManifestRow
 * @property {string} dataset
 * @property {string} resource_id
 * @property {string} url
 * @property {string} local_path
 * @property {number} bytes
 * @property {string} sha256
 * @property {string} licence
 * @property {string} r2_key
 * @property {FetchStatus} status
 * @property {number} http_status
 * @property {string} error
 * @property {number} expected_size
 * @property {string} fetched_at
 */

export const MANIFEST_COLUMNS = /** @type {const} */ (['dataset', 'resource_id', 'url', 'local_path', 'bytes', 'sha256', 'licence', 'r2_key', 'status', 'http_status', 'error', 'expected_size', 'fetched_at']);
export const MIN_PAUSE_MS = 2000;

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {unknown} v */
const csvCell = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/**
 * The rows of a TSV list with a header line.
 * @param {string} text
 * @returns {ListedResource[]}
 */
export function parseList(text) {
  const [head = '', ...lines] = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const cols = head.split('\t');
  return lines.map((line) => {
    const cells = line.split('\t');
    /** @param {string} name */
    const get = (name) => { const i = cols.indexOf(name); return i < 0 ? '' : (cells[i] ?? '').trim(); };
    return { dataset: get('dataset'), resourceId: get('resource_id'), url: get('url'), title: get('title'), format: get('format'), licence: get('licence'), size: Number(get('size')) || 0 };
  });
}

/**
 * The sha256 of a file, streamed.
 * @param {string} file
 * @returns {Promise<string>}
 */
async function fileSha(file) {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(file)) h.update(/** @type {Buffer} */ (chunk));
  return h.digest('hex');
}

/**
 * @param {string} file
 * @returns {string}
 */
function sidecarSha(file) {
  const side = `${file}.sha256`;
  return existsSync(side) ? (readFileSync(side, 'utf8').split(/\s+/)[0] || '') : '';
}

/**
 * Fetch every resource into `target`, writing one manifest line per resource.
 * @param {ListedResource[]} resources
 * @param {{ target: string, manifest: string, r2Prefix?: string, maxBytes?: number, pauseMs?: number, log?: (line: string) => void }} options
 * @returns {Promise<ManifestRow[]>}
 */
export async function fetchResources(resources, { target, manifest, r2Prefix = '', maxBytes = 0, pauseMs = MIN_PAUSE_MS, log = console.log }) {
  const paths = planPaths(resources);
  if (!existsSync(manifest)) writeFileSync(manifest, `${MANIFEST_COLUMNS.join(',')}\n`);
  /** @type {Map<string, string>} host to the reason it refused */
  const refusedHosts = new Map();
  /** @type {ManifestRow[]} */
  const rows = [];
  let first = true;
  for (const r of resources) {
    const rel = /** @type {string} planPaths named every resource */ (paths.get(r.resourceId));
    const dest = path.join(target, ...rel.split('/'));
    /** @type {ManifestRow} */
    const row = { dataset: r.dataset, resource_id: r.resourceId, url: r.url, local_path: dest, bytes: 0, sha256: '', licence: r.licence, r2_key: r2Prefix ? `${r2Prefix}/${rel}` : '', status: '', http_status: 0, error: '', expected_size: r.size, fetched_at: '' };
    let host = '';
    try { host = new URL(r.url).host; } catch { row.status = 'failed'; row.error = 'not a URL'; }
    if (!row.status && refusedHosts.has(host)) { row.status = 'not-requested'; row.error = `${host} refused earlier (${refusedHosts.get(host)})`; }
    if (!row.status && maxBytes && r.size > maxBytes) { row.status = 'skipped-size'; row.error = `${r.size} bytes is over ${maxBytes}`; }
    if (!row.status && existsSync(dest) && sidecarSha(dest)) {
      const sha = await fileSha(dest);
      if (sha === sidecarSha(dest)) { row.status = 'held'; row.sha256 = sha; row.bytes = statSync(dest).size; }
    }
    if (!row.status) {
      if (!first) await sleep(pauseMs);
      first = false;
      await fetchOne(r, dest, row);
      // fetchOne set the outcome (the narrowing above does not see it)
      if (/** @type {FetchStatus} */ (row.status) === 'refused') refusedHosts.set(host, row.error);
    }
    row.fetched_at = new Date().toISOString();
    appendFileSync(manifest, `${MANIFEST_COLUMNS.map((c) => csvCell(row[c])).join(',')}\n`);
    log(`${row.status.padEnd(15)} ${String(row.bytes).padStart(11)} ${rel}${row.error ? `  ${row.error}` : ''}`);
    rows.push(row);
  }
  return rows;
}

/**
 * One plain GET into `dest` (via a .part file), filling in `row`.
 * @param {ListedResource} r
 * @param {string} dest
 * @param {ManifestRow} row
 */
async function fetchOne(r, dest, row) {
  mkdirSync(path.dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  /** @type {Response} */
  let res;
  try {
    res = await fetch(r.url, { headers: crawlHeaders({}, { url: r.url }), redirect: 'follow', signal: AbortSignal.timeout(60 * 60 * 1000) });
  } catch (e) {
    const err = /** @type {{ cause?: { code?: string }, code?: string, message?: string }} */ (e);
    const code = err.cause?.code || err.code || '';
    const refusal = refusalOf({ errorCode: code });
    row.status = refusal ? 'refused' : 'failed';
    row.error = refusal || `${code || 'network error'} ${err.message || ''}`.trim();
    return;
  }
  row.http_status = res.status;
  const contentType = res.headers.get('content-type') || '';
  if (!res.ok || !res.body) {
    const head = (await res.text().catch(() => '')).slice(0, 65536);
    const refusal = refusalOf({ status: res.status, contentType, format: r.format || '', head });
    row.status = refusal ? 'refused' : 'failed';
    row.error = refusal || `HTTP ${res.status}`;
    return;
  }
  const hash = createHash('sha256');
  let bytes = 0;
  const tap = new Transform({ transform(chunk, _enc, done) { hash.update(chunk); bytes += chunk.length; done(null, chunk); } });
  try {
    await pipeline(Readable.fromWeb(/** @type {import('node:stream/web').ReadableStream} */ (res.body)), tap, createWriteStream(part));
  } catch (e) {
    rmSync(part, { force: true });
    row.status = 'failed';
    row.error = `stream: ${/** @type {Error} */ (e).message}`;
    return;
  }
  if (/html/i.test(contentType) && !/html|web ?page/i.test(r.format || '')) {
    const head = readFileSync(part).subarray(0, 65536).toString('utf8');
    const refusal = refusalOf({ status: res.status, contentType, format: r.format || '', head });
    if (refusal) { rmSync(part, { force: true }); row.status = 'refused'; row.error = refusal; return; }
    row.error = `served as ${contentType}`;
  }
  if (bytes < 4096 && isPendingExport(readFileSync(part, 'utf8'))) {
    rmSync(part, { force: true });
    row.status = 'failed';
    row.error = 'hub export still being generated: fetch again later';
    return;
  }
  rmSync(dest, { force: true });
  renameSync(part, dest);
  row.bytes = bytes;
  row.sha256 = hash.digest('hex');
  writeFileSync(`${dest}.sha256`, `${row.sha256}  ${path.basename(dest)}\n`);
  row.status = r.size && r.size !== bytes ? 'ok-size-differs' : 'ok';
  if (row.status === 'ok-size-differs') row.error = [row.error, `portal size ${r.size}`].filter(Boolean).join('; ');
}

/**
 * @param {string[]} argv
 * @returns {Record<string, string>}
 */
function parseArgs(argv) {
  /** @type {Record<string, string>} */
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] || '';
    if (a.startsWith('--')) { out[a.slice(2)] = argv[i + 1] || ''; i += 1; }
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  if (!args['list'] || !args['target']) {
    console.error('usage: fetch-resources.mjs --list <rows.tsv> --target <folder> [--manifest <csv>] [--r2-prefix <prefix>] [--max-bytes <n>] [--pause-ms 2000]');
    process.exit(2);
  }
  const target = path.resolve(args['target']);
  mkdirSync(target, { recursive: true });
  const rows = await fetchResources(parseList(readFileSync(args['list'], 'utf8')), {
    target,
    manifest: args['manifest'] || path.join(target, '_manifest.csv'),
    r2Prefix: (args['r2-prefix'] || '').replace(/\/+$/, ''),
    maxBytes: Number(args['max-bytes']) || 0,
    pauseMs: Math.max(MIN_PAUSE_MS, Number(args['pause-ms']) || MIN_PAUSE_MS),
  });
  /** @type {Record<string, number>} */
  const counts = {};
  for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1;
  console.log(JSON.stringify({ rows: rows.length, counts, bytes: rows.reduce((n, r) => n + r.bytes, 0) }));
  process.exit(rows.some((r) => r.status === 'refused') ? 3 : 0);
}
