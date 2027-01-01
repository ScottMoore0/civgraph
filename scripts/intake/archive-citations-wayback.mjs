#!/usr/bin/env node
// @ts-check
/**
 * Polite Wayback Machine citation availability checker & optional Save Page Now archiver.
 *
 * Dry-run by default: collects, normalizes, and deduplicates cited URLs and prints the planned
 * Wayback availability checks without touching the network or mutating git.
 *
 * Politeness: single-threaded, >= MIN_DELAY_MS pause between requests, `crawlHeaders()`,
 * stops immediately on HTTP 403/429 or bot challenge (`CrawlRefused`).
 *
 *   node scripts/intake/archive-citations-wayback.mjs --urls citations.txt
 *   node scripts/intake/archive-citations-wayback.mjs --input sources.json --live --out wayback-manifest.json
 *   node scripts/intake/archive-citations-wayback.mjs --url https://example.org/doc --live --save --out wayback.json
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { crawlHeaders } from '@civgraph/config/node';
import { CrawlRefused, isRefusal, looksLikeChallenge } from '@civgraph/intake/crawl-guard.mjs';
import { neverAsked } from '@civgraph/intake/source-watch.mjs';

export const MIN_DELAY_MS = 3000;
const TIMEOUT_MS = 30_000;
const WAYBACK_AVAIL = 'https://archive.org/wayback/available';
const WAYBACK_SAVE = 'https://web.archive.org/save/';

/** @typedef {'dry-run' | 'available' | 'missing' | 'saved' | 'save-failed' | 'barred' | 'error'} WaybackStatus */

/**
 * @typedef {object} WaybackEntry
 * @property {string} url
 * @property {WaybackStatus} status
 * @property {string | null} archiveUrl
 * @property {string | null} timestamp
 * @property {string} [note]
 */

/**
 * @typedef {object} WaybackDeps
 * @property {(url: string, init: { method: string, headers: Record<string, string>, redirect: 'follow', signal: AbortSignal }) => Promise<{ status: number, ok: boolean, headers?: { get: (name: string) => string | null }, text: () => Promise<string> }>} fetch
 * @property {(ms: number) => Promise<void>} sleep
 * @property {number} [delayMs]
 * @property {(line: string) => void} [log]
 */

/**
 * Extract unique, normalized https/http citation URLs from text, JSON, or JSONL.
 * @param {string} raw
 * @returns {string[]}
 */
export function extractCitationUrls(raw) {
  /** @type {Set<string>} */
  const found = new Set();
  const add = (/** @type {unknown} */ candidate) => {
    if (typeof candidate !== 'string') return;
    const trimmed = candidate.trim();
    if (!/^https?:\/\//i.test(trimmed)) return;
    try {
      const u = new URL(trimmed);
      u.hash = '';
      if (u.hostname === 'web.archive.org') return;
      found.add(u.href);
    } catch { /* ignore malformed URLs */ }
  };

  /** @param {unknown} node */
  const walk = (node) => {
    if (!node) return;
    if (typeof node === 'string') { add(node); return; }
    if (Array.isArray(node)) { for (const item of node) walk(item); return; }
    if (typeof node === 'object') {
      for (const [k, v] of Object.entries(/** @type {Record<string, unknown>} */ (node))) {
        if (/url|href|link/i.test(k) && typeof v === 'string') add(v);
        else if (typeof v === 'object') walk(v);
      }
    }
  };

  const trimmed = raw.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      walk(JSON.parse(trimmed));
      return [...found].sort();
    } catch {
      // May be JSONL
      for (const line of trimmed.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try { walk(JSON.parse(line)); } catch { add(line); }
      }
      return [...found].sort();
    }
  }
  for (const line of raw.split(/\r?\n/)) {
    for (const m of line.matchAll(/https?:\/\/[^\s"'<>)\]]+/gi)) add(m[0].replace(/[.,;:]+$/, ''));
  }
  return [...found].sort();
}

/**
 * Query Wayback Machine availability API for a single URL.
 * @param {string} url
 * @param {WaybackDeps} deps
 * @returns {Promise<WaybackEntry>}
 */
export async function checkWaybackAvailability(url, deps) {
  const endpoint = `${WAYBACK_AVAIL}?url=${encodeURIComponent(url)}`;
  deps.log?.(`GET ${endpoint}`);
  const res = await deps.fetch(endpoint, {
    method: 'GET',
    headers: crawlHeaders({ Accept: 'application/json' }, { url: endpoint }),
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (isRefusal(res.status)) throw new CrawlRefused(`Wayback HTTP ${res.status}`, res.status, endpoint);
  const body = await res.text();
  if (looksLikeChallenge(body)) throw new CrawlRefused('bot challenge from archive.org', res.status, endpoint);
  if (!res.ok) return { url, status: 'error', archiveUrl: null, timestamp: null, note: `HTTP ${res.status}` };
  const doc = /** @type {{ archived_snapshots?: { closest?: { available?: boolean, url?: string, timestamp?: string } } }} */ (JSON.parse(body));
  const closest = doc?.archived_snapshots?.closest;
  if (closest?.available && closest.url) {
    return { url, status: 'available', archiveUrl: closest.url, timestamp: closest.timestamp ?? null };
  }
  return { url, status: 'missing', archiveUrl: null, timestamp: null };
}

/**
 * Check Wayback availability (and optionally queue Save Page Now for missing URLs) politely.
 * Dry-run by default (`live: false`).
 * @param {readonly string[]} urls
 * @param {{ live?: boolean, save?: boolean, maxUrls?: number, generatedAt?: string }} options
 * @param {WaybackDeps} deps
 * @returns {Promise<{ generatedAt: string, live: boolean, save: boolean, checked: number, available: number, missing: number, saved: number, barred: number, entries: WaybackEntry[] }>}
 */
export async function archiveCitations(urls, { live = false, save = false, maxUrls = 100, generatedAt = new Date().toISOString() }, deps) {
  const unique = [...new Set(urls)].slice(0, Math.max(0, maxUrls));
  const delayMs = Math.max(MIN_DELAY_MS, deps.delayMs ?? MIN_DELAY_MS);
  /** @type {WaybackEntry[]} */
  const entries = [];
  let requests = 0;

  for (const url of unique) {
    let host = '';
    try { host = new URL(url).hostname; } catch {
      entries.push({ url, status: 'error', archiveUrl: null, timestamp: null, note: 'invalid URL' });
      continue;
    }
    if (neverAsked(host)) {
      entries.push({ url, status: 'barred', archiveUrl: null, timestamp: null, note: `${host} is on NEVER_ASKED` });
      continue;
    }
    if (!live) {
      entries.push({ url, status: 'dry-run', archiveUrl: null, timestamp: null, note: save ? 'would check availability and save if missing' : 'would check availability' });
      continue;
    }
    if (requests > 0) await deps.sleep(delayMs);
    requests += 1;
    const avail = await checkWaybackAvailability(url, deps);
    if (avail.status === 'missing' && save) {
      await deps.sleep(delayMs);
      requests += 1;
      const saveEndpoint = `${WAYBACK_SAVE}${url}`;
      deps.log?.(`GET ${saveEndpoint}`);
      const res = await deps.fetch(saveEndpoint, {
        method: 'GET',
        headers: crawlHeaders({ Accept: 'text/html,application/json' }, { url: saveEndpoint }),
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (isRefusal(res.status)) throw new CrawlRefused(`Wayback Save HTTP ${res.status}`, res.status, saveEndpoint);
      const body = await res.text();
      if (looksLikeChallenge(body)) throw new CrawlRefused('bot challenge from web.archive.org', res.status, saveEndpoint);
      const loc = res.headers?.get('content-location') ?? res.headers?.get('location') ?? null;
      if (res.ok) {
        const archiveUrl = loc ? (loc.startsWith('http') ? loc : `https://web.archive.org${loc}`) : `https://web.archive.org/web/*/${url}`;
        entries.push({ url, status: 'saved', archiveUrl, timestamp: generatedAt.replace(/\D/g, '').slice(0, 14) });
      } else {
        entries.push({ url, status: 'save-failed', archiveUrl: null, timestamp: null, note: `HTTP ${res.status}` });
      }
      continue;
    }
    entries.push(avail);
  }

  return {
    generatedAt,
    live,
    save,
    checked: entries.length,
    available: entries.filter((e) => e.status === 'available').length,
    missing: entries.filter((e) => e.status === 'missing').length,
    saved: entries.filter((e) => e.status === 'saved').length,
    barred: entries.filter((e) => e.status === 'barred').length,
    entries,
  };
}

/** @param {string[]} argv */
export async function runCli(argv) {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    options: {
      url: { type: 'string', multiple: true },
      urls: { type: 'string' },
      input: { type: 'string' },
      live: { type: 'boolean', default: false },
      save: { type: 'boolean', default: false },
      max: { type: 'string', default: '100' },
      delay: { type: 'string' },
      out: { type: 'string' },
      json: { type: 'boolean', default: false },
    },
  });

  /** @type {string[]} */
  const collected = [...(values.url ?? [])];
  for (const file of [values.urls, values.input].filter((f) => typeof f === 'string')) {
    if (!existsSync(file)) {
      console.error(`FAIL: input file not found: ${file}`);
      return 1;
    }
    collected.push(...extractCitationUrls(readFileSync(file, 'utf8')));
  }

  if (!collected.length) {
    console.error('Usage: archive-citations-wayback.mjs (--url <https://...> | --urls <file> | --input <json|jsonl>) [--live] [--save] [--max <n>] [--out <manifest.json>]');
    return 1;
  }

  try {
    const manifest = await archiveCitations(
      collected,
      { live: values.live, save: values.save, maxUrls: Number(values.max) },
      {
        fetch: (url, init) => fetch(url, init),
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        ...(values.delay ? { delayMs: Number(values.delay) } : {}),
        log: (line) => process.stderr.write(`${new Date().toISOString()} ${line}\n`),
      },
    );

    if (values.out) {
      mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true });
      writeFileSync(values.out, `${JSON.stringify(manifest, null, 2)}\n`);
    }
    if (values.json) {
      console.log(JSON.stringify(manifest, null, 2));
    } else {
      console.log(`wayback-citations (${manifest.live ? 'LIVE' : 'DRY-RUN'}${manifest.save ? '+SAVE' : ''}): ${manifest.checked} URL(s), ${manifest.available} available, ${manifest.missing} missing, ${manifest.saved} saved, ${manifest.barred} barred`);
      if (values.out) console.log(`Wrote ${values.out}`);
      else console.log('No manifest written (pass --out <file.json> to save).');
    }
    return 0;
  } catch (e) {
    if (e instanceof CrawlRefused) {
      console.error(`STOPPED: ${e.message} at ${e.url}. Nothing written; do not retry or work around it.`);
      return 2;
    }
    console.error(`FAILED: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await runCli(process.argv.slice(2));
}
