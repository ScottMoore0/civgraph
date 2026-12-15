#!/usr/bin/env node
/**
 * Election night's dry run through the server (owner decision O-D, 29 Nov 2026): an archived
 * election's count posted to the operators' route one count at a time, as the night would bring
 * them, so the whole write path (sign-in, checks, version, log, the live pages' refresh) can be
 * rehearsed. The page's own dry run (/elections/live/?replay=<key>) needs no server writes.
 *
 *   node scripts/ingest/live-count/replay.mjs --origin http://127.0.0.1:5191 \
 *     --archived northern-ireland-assembly__2022-05-05 [--key rehearsal-assembly-2022] [--every 2]
 *
 * The archived bundle is read from <origin>/_api/elections (format=bundle); the counts are posted
 * to <origin>/_api/contributions/live-count, which must accept the caller (locally: the dev
 * identity, CIVGRAPH_ALLOW_DEV_AUTH + CIVGRAPH_DEV_AUTH_EMAIL named in CIVGRAPH_LIVE_OPERATORS).
 * Run it against a local server only.
 */
import { replayEvents, setupFromBundle } from '@civgraph/core/live-count.mjs';

/**
 * The parts of an archived election bundle (the records API's format=bundle) this reads.
 * @typedef {{ key: string, displayTitle?: string | null, bodySlug?: string | null, layerId?: string | null,
 *   results?: import('@civgraph/core/live-count.mjs').BundleContest[] | null, previousKey?: string | null }} ArchivedBundle
 */

/** @param {string[]} argv */
function args(argv) {
  /** @type {Record<string, string>} */
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = /** @type {string} */ (argv[i]);
    if (a.startsWith('--') && argv[i + 1] !== undefined) { out[a.slice(2)] = /** @type {string} */ (argv[i + 1]); i += 1; }
  }
  return out;
}

const a = args(process.argv.slice(2));
const origin = String(a['origin'] || '').replace(/\/+$/, '');
const archived = String(a['archived'] || '');
if (!origin || !archived) {
  console.error('usage: replay.mjs --origin <local server> --archived <election key> [--key <live key>] [--every <seconds>]');
  process.exit(2);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) {
  console.error('replay.mjs posts to a local server only');
  process.exit(2);
}
const key = String(a['key'] || `rehearsal-${archived}`).replace(/[^a-z0-9_-]/g, '-').slice(0, 120);
const every = Math.max(0, Number(a['every'] ?? 1));
/** @param {string} k @returns {Promise<ArchivedBundle>} */
const bundleOf = async (k) => {
  const res = await fetch(`${origin}/_api/elections?key=${encodeURIComponent(k)}&format=bundle&lite=1`);
  if (!res.ok) throw new Error(`${k}: HTTP ${res.status}`);
  return /** @type {Promise<ArchivedBundle>} */ (res.json());
};
const bundle = await bundleOf(archived);
const previous = bundle.previousKey ? await bundleOf(bundle.previousKey).catch(() => null) : null;
let version = 0;
const post = async (/** @type {unknown[]} */ events) => {
  const res = await fetch(`${origin}/_api/contributions/live-count`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ election: key, version, events }) });
  const body = /** @type {{ error?: string, version: number }} */ (await res.json());
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${body.error}`);
  version = body.version;
};
await post([setupFromBundle(bundle, previous, key)]);
const events = replayEvents(bundle.results || []);
console.log(`${key}: set up (${(bundle.results || []).length} contests); posting ${events.length} counts`);
for (const [i, e] of events.entries()) {
  await post([e]);
  if ((i + 1) % 20 === 0 || i === events.length - 1) console.log(`  ${i + 1}/${events.length} (version ${version})`);
  if (every) await new Promise((resolve) => { setTimeout(resolve, every * 1000); });
}
console.log(`done: ${origin}/elections/live/?e=${key}`);
