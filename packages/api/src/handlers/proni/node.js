/**
 * PRONI browse node — serves the catalogue hierarchy from D1 (binding PRONI_DB),
 * so the browse UI never depends on static shard files.
 *
 *   GET /_api/proni/node            -> { roots: [...] }   (top-level fonds, for the landing)
 *   GET /_api/proni/node?ref=BG/1   -> { item, ancestors, children }  (one node)
 *
 * A node's children are `WHERE parent = ref`; its breadcrumb ancestors are the
 * cumulative '/'-prefixes of the reference (every one is a real record after the
 * container-title enrichment pass).
 */
import { binding } from '@civgraph/config';
import { PRONI } from '../../queries/proni.js';
import { markEdgeHit } from '../../rate-limit.js';
import { PRONI_DATASET, proniReader } from './_read.js';
import { stamp, stopwatch } from './_timing.js';

/** @typedef {import('@civgraph/storage/store.js').Row} Row */
/** @typedef {import('@civgraph/storage/store.js').RecordStore} RecordStore */

/** @param {string} ref */
function ancestorRefs(ref) {
  const parts = String(ref).split('/');
  const out = [];
  for (let i = 1; i < parts.length; i += 1) out.push(parts.slice(0, i).join('/'));
  return out;
}


/** @param {Row} r a child row (queries/proni.js CHILD_COLS) */
function mapChild(r) {
  return {
    ref: r['ref'], slug: r['slug'], title: r['title'] || r['ref'],
    level: r['level'] || '', dates: r['dates'] || '', hasChildren: !!r['hasChildren'],
  };
}

// The immediate parent of a reference is its '/'-prefix minus the last segment
// ('' for a top-level fond). Siblings are all records that share that parent.
/** @param {string} ref */
function parentRef(ref) {
  const anc = ancestorRefs(ref);
  return anc[anc.length - 1] ?? '';
}

// First / Previous / Next / Last navigation across siblings (same parent),
// in NATURAL numeric order of the last reference segment — so …/2 comes before
// …/10, not after it. The segment is the part of the reference after the parent
// prefix; the sort key is (CAST(segment AS INTEGER), segment) so numeric parts
// sort numerically and any letter suffixes (e.g. 56C) break ties as text.
/**
 * The children's order as SQL gave it (PRONI.node): the segment's number (as text, compared whole),
 * then the segment as text
 * in SQLite's binary order, which is code-point order (JavaScript's < compares UTF-16 units).
 * @param {{ k: string, s: string }} a @param {{ k: string, s: string }} b
 */
export function naturalOrder(a, b) {
  const ka = BigInt(a.k); const kb = BigInt(b.k);
  if (ka !== kb) return ka < kb ? -1 : 1;
  const x = [...String(a.s)].map((c) => /** @type {number} */ (c.codePointAt(0)));
  const y = [...String(b.s)].map((c) => /** @type {number} */ (c.codePointAt(0)));
  for (let i = 0; i < Math.min(x.length, y.length); i += 1) if (x[i] !== y[i]) return /** @type {number} */ (x[i]) - /** @type {number} */ (y[i]);
  return x.length - y.length;
}

/**
 * The parameters of PRONI.node: the record, its parent, its own segment as a number and as text
 * (the sibling sort key), the child limit (-1 for all) and its ancestors.
 * @param {string} ref @param {string[]} ancRefs @param {number} childLimit
 * @returns {unknown[]}
 */
export function nodeParams(ref, ancRefs, childLimit) {
  const parent = parentRef(ref);
  const curSeg = parent === '' ? ref : ref.slice(parent.length + 1);
  const curInt = parseInt(curSeg, 10) || 0;
  return [ref, parent, curInt, curSeg, childLimit, ...ancRefs];
}

/** @param {string} ref @param {Row[][]} rows the first, last, previous and next sibling, the count and the position */
function siblingNav(ref, rows) {
  const one = (/** @type {Row[] | undefined} */ r) => /** @type {Row} */ (r?.[0] || {});
  return {
    parent: parentRef(ref),
    first: one(rows[0])['ref'] || null,
    last: one(rows[1])['ref'] || null,
    prev: one(rows[2])['ref'] || null,
    next: one(rows[3])['ref'] || null,
    total: one(rows[4])['n'] || 0,
    position: one(rows[5])['n'] || 0,
  };
}

/**
 * One record with its ancestors, sibling navigation and children, in ONE batch: a round trip to
 * D1 each for the record, its children, its siblings and its ancestors was four. Null when there
 * is no such record. `childLimit` keeps the first so many children and adds `childCount` (the
 * server-rendered record page); without it every child comes back, as the API has always sent.
 * @param {RecordStore} db
 * @param {string} ref
 * @param {{ childLimit?: number }} [options]
 */
export async function loadNode(db, ref, { childLimit } = {}) {
  const ancRefs = ancestorRefs(ref);
  const limited = Number.isFinite(childLimit);
  const item = await db.first(PRONI.node(ancRefs.length), nodeParams(ref, ancRefs, limited ? Number(childLimit) : -1));
  if (!item) return null;
  const parsed = /** @type {Array<Row & { k: string, s: string }>} */ (JSON.parse(String(item['childrenJson'] || '[]')));
  const kids = parsed.sort(naturalOrder).map(({ k: _k, s: _s, ...child }) => /** @type {Row} */ (child));
  /** @type {Row[][]} */
  const navRows = [item['navFirst'], item['navLast'], item['navPrev'], item['navNext']].map((r) => (r == null ? [] : [{ ref: r }]));
  const nav = siblingNav(ref, [...navRows, [{ n: item['navTotal'] ?? 0 }], [{ n: item['navPosition'] ?? 0 }]]);
  const ancestorRows = /** @type {Row[]} */ (JSON.parse(String(item['ancestorsJson'] || '[]')));

  /** @type {Array<{ ref: unknown, slug: unknown, title: unknown }>} */
  let ancestors = [];
  if (ancRefs.length) {
    // order-free: keyed into a Map by ref and read back in ancestor order
    const byRef = new Map(ancestorRows.map((a) => [a['ref'], a]));
    ancestors = /** @type {Row[]} */ (ancRefs
      .map((r) => byRef.get(r))
      .filter(Boolean))
      .map((a) => ({ ref: a['ref'], slug: a['slug'], title: a['title'] || a['ref'] }));
  }

  return {
    item: {
      ref: item['ref'], slug: item['slug'], title: item['title'] || item['ref'],
      level: item['level'] || '', dates: item['dates'] || '',
      description: item['description'] || '', access: item['access'] || '',
      digitalRecord: item['digitalRecord'] || '',
      hasChildren: !!item['hasChildren'], fond: item['fond'] || '',
      // Civgraph "Additional Data" — Extracted Dates (null if the ext row is not
      // yet loaded / no match). ext_undated is 0/1 on a matched row, null if none.
      extractedDates: item['ext_undated'] != null ? {
        display: item['ext_display'] || '',
        startYear: item['ext_start_year'], endYear: item['ext_end_year'],
        circa: !!item['ext_circa'], estimated: !!item['ext_estimated'],
        bound: item['ext_bound'] || '', undated: !!item['ext_undated'],
      } : null,
    },
    ancestors,
    nav,
    children: kids.map(mapChild),
    ...(limited ? { childCount: Number(item['childCount'] || 0) } : {}),
  };
}

// Bump when the answer's shape changes; a re-import retires the cache through PRONI_DATASET
// (_read.js), which is folded into the key with it.
const CACHE_VERSION = 'v7';

// The PRONI data is a static snapshot, so responses are safe to edge-cache
// aggressively. Serve from Cloudflare's cache when warm; otherwise compute and
// store. Keyed by URL + CACHE_VERSION so a data change is a one-line bust.
/** @param {import('../../types.js').ApiContext} context */
export async function onRequestGet(context) {
  const watch = stopwatch();
  const cache = caches.default;
  const keyUrl = new URL(context.request.url);
  keyUrl.searchParams.set('_cv', `${CACHE_VERSION}-${PRONI_DATASET}`);
  const cacheKey = new Request(keyUrl.toString(), { method: 'GET' });
  const hit = await watch.time('edge', () => cache.match(cacheKey));
  if (hit) { markEdgeHit(context); return stamp(hit, 'edge', watch.entries()); }
  const resp = await watch.time('d1', () => handle(context));
  if (resp.status === 200) context.waitUntil(cache.put(cacheKey, resp.clone()));
  return stamp(resp, 'd1', watch.entries());
}

/** @param {import('../../types.js').ApiContext} context */
async function handle(context) {
  const url = new URL(context.request.url);
  const ref = (url.searchParams.get('ref') || '').trim();

  const json = (/** @type {unknown} */ body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
      'Access-Control-Allow-Origin': '*',
    },
  });

  const bound = binding(context.env, 'PRONI_DB');
  if (!bound) return json({ error: 'PRONI_DB binding not configured' }, 503);
  // Through the storage adapter (packages/storage/); the SQL is named in queries/proni.js. Reads
  // go to a nearby replica, with one retry on the primary, as search.js does.
  const db = proniReader(bound);

  try {
    if (!ref) {
      const results = await db.all(PRONI.roots);
      return json({ roots: results.map(mapChild), count: results.length });
    }

    const node = await loadNode(db, ref);
    if (!node) return json({ error: 'not found', ref }, 404);
    return json(node);
  } catch (error) {
    return json({ error: String(error && /** @type {Error} */ (error).message || error), ref }, 500);
  }
}
