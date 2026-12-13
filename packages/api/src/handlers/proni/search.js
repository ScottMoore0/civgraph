/**
 * PRONI catalogue search over Cloudflare D1 (SQLite + FTS5). Powers both the
 * Browse tab search box and the "Civgraph PRONI Search" app.
 *
 * GET /_api/proni/search
 *   q       free text with operators: "phrase", -exclude, +require,
 *           title: ref: date: description: text:  (field-scoped)
 *   title,description,ref,text,dates   per-field boxes (advanced search)
 *   from,to    year range (inclusive), matched against parsed start/end year
 *   letter     A-Z: reference begins with this letter
 *   sort       relevance|ref|title|date|level   dir=asc|desc
 *   limit,offset   infinite scroll
 *
 * FTS index covers ref,title,dates,description. The year range and the date order read the
 * Extracted Dates years: proni's own start_year/end_year once migration 0002 has run (the same
 * values, indexed, so no join to ext), ext's before it.
 */
import { buildMatch, buildFilters, letterPrefix } from './_query.js';
import { reportError } from '../_error.js';
import { binding } from '@civgraph/config';
import { blobStore } from '@civgraph/storage/blob-bindings.js';
import { CATALOGUE_IS_CLOSED, PRONI_DATASET, proniReader, yearsOnProni } from './_read.js';
import { PRONI } from '../../queries/proni.js';
import { markEdgeHit } from '../../rate-limit.js';
import { stamp, stopwatch } from './_timing.js';

const CACHE_VERSION = 'v10';
const MAX_LIMIT = 60;
const DEFAULT_LIMIT = 25;
const DESC_PREVIEW = 160; // trimmed list preview — full text is fetched on the record page

/** @typedef {import('@civgraph/types').ApiV1.ProniSearchResultsAnswer} ProniSearchResultsAnswer */
/**
 * A row of the search list (queries/proni.js searchCols).
 * @typedef {object} ProniSearchRow
 * @property {string} ref
 * @property {string} slug
 * @property {string | null} title
 * @property {string | null} level
 * @property {string | null} dates
 * @property {string | null} access
 * @property {string | null} digitalRecord
 * @property {string | null} parent
 * @property {string | null} parentSlug
 * @property {number | null} hasChildren
 * @property {string | null} fond
 * @property {number | null} startYear
 * @property {number | null} endYear
 * @property {string | null} descPreview
 * @property {number | null} descLen
 */

/** @type {Readonly<Record<string, string> & { relevance: string }>} */
const ORDER = {
  relevance: 'bm25(proni_fts)',
  ref: 'p.ref',
  title: 'p.title',
  date: 'ext.ext_start_year',
  level: 'p.level',
};
/**
 * The order keys once migration 0002 has run: the date from proni's own start_year.
 * @type {Readonly<Record<string, string> & { relevance: string, date: string }>}
 */
const ORDER_ON_PRONI = Object.freeze({ ...ORDER, date: 'p.start_year' });

// searchTop asks FTS5 for this many matches past the page, so a tie in score across the page's
// end is usually settled without the full query.
const TOP_SLACK = 25;
// The year walk reads at most WALK_FACTOR index entries per record up to the page's end (a match
// density of 1 in 200), and never more than WALK_MAX; past that the full query answers. Locally,
// 200 settled 7 of the 10 walked date searches tried (40 settled 5); a walk that does not settle
// costs at most its window (5,000 entries for a first page) on top of the full query.
const WALK_FACTOR = 200;
const WALK_MAX = 60000;


/**
 * @param {ProniSearchRow} r
 * @param {boolean} exact
 * @returns {ProniSearchResultsAnswer['results'][number]}
 */
function mapRow(r, exact) {
  const desc = r.descPreview || '';
  const truncated = (r.descLen || 0) > DESC_PREVIEW;
  return {
    ref: r.ref, slug: r.slug, title: r.title || r.ref, level: r.level || '',
    dates: r.dates || '', access: r.access || '', digitalRecord: r.digitalRecord || '',
    parent: r.parent || '', parentSlug: r.parentSlug || '', hasChildren: !!r.hasChildren,
    fond: r.fond || '', startYear: r.startYear ?? null, endYear: r.endYear ?? null,
    description: truncated ? desc.slice(0, DESC_PREVIEW) : desc,
    descTruncated: truncated,
    exact: !!exact,
    url: `/browse/#/proni/${encodeURIComponent(r.slug)}`,
  };
}

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600, s-maxage=86400', 'Access-Control-Allow-Origin': '*' };

/** @param {import('../../types.js').ApiContext} context */
export async function onRequestGet(context) {
  const watch = stopwatch();
  const cache = caches.default;
  const keyUrl = new URL(context.request.url);
  keyUrl.searchParams.set('_cv', `${CACHE_VERSION}-${PRONI_DATASET}`);
  const cacheKey = new Request(keyUrl.toString(), { method: 'GET' });
  const hit = await watch.time('edge', () => cache.match(cacheKey));
  if (hit) { markEdgeHit(context); return stamp(hit, 'edge', watch.entries()); }

  // Second tier: Workers KV is replicated to every edge, so a query answered
  // anywhere is fast everywhere (the per-PoP cache above only helps locally).
  // Feature-detected — no-op until a PRONI_KV binding is added. Read and written through the
  // blob store (packages/storage/src/blob.js).
  const kv = blobStore(context.env, 'PRONI_KV');
  const kvKey = `search:${CACHE_VERSION}-${PRONI_DATASET}:${keyUrl.search}`;
  if (kv) {
    const cached = await watch.time('kv', () => kv.text(kvKey));
    if (cached) {
      const resp = new Response(cached, { headers: JSON_HEADERS });
      context.waitUntil(cache.put(cacheKey, resp.clone()));
      return stamp(resp, 'kv', watch.entries());
    }
  }

  const resp = await watch.time('d1', () => handle(context));
  if (resp.status === 200) {
    context.waitUntil(cache.put(cacheKey, resp.clone()));
    if (kv) context.waitUntil(resp.clone().text().then((b) => kv.put(kvKey, b, { expirationTtl: 86400 })));
  }
  return stamp(resp, 'd1', watch.entries());
}

/** @param {import('../../types.js').ApiContext} context */
async function handle(context) {
  const url = new URL(context.request.url);
  const g = (/** @type {string} */ k) => (url.searchParams.get(k) || '').trim();
  const q = g('q');
  const fields = { title: g('title'), description: g('description'), ref: g('ref'), text: g('text'), dates: g('dates') };
  const from = parseInt(g('from'), 10); const to = parseInt(g('to'), 10);
  const letter = g('letter').slice(0, 1).toUpperCase();
  const sort = g('sort') || 'relevance';
  const dir = g('dir').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const limit = Math.min(parseInt(g('limit'), 10) || DEFAULT_LIMIT, MAX_LIMIT);
  const offset = Math.max(parseInt(g('offset'), 10) || 0, 0);

  const json = (/** @type {unknown} */ b, s = 200) => new Response(JSON.stringify(b), {
    status: s,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600, s-maxage=86400', 'Access-Control-Allow-Origin': '*' },
  });

  const bound = binding(context.env, 'PRONI_DB');
  if (!bound) return json({ results: [], error: 'PRONI_DB binding not configured' }, 503);

  const top = g('top') === '1'; // letter-browse: top-level records only, alphabetical
  const level = g('level'); const access = g('access');
  const match = buildMatch(q, fields);
  const hasFilters = letter || top || level || access || Number.isFinite(from) || Number.isFinite(to);
  if (!match && !hasFilters) return json({ query: q, results: [], count: 0 });

  const filters = { letter, from, to, top, level, access };
  // exact-ref fast path (page 1 only, no explicit sort)
  const exactRef = !offset && q && !/\s/.test(q) && !q.includes(':') && sort === 'relevance' ? q.toUpperCase() : null;

  try {
    // Read from a nearby D1 replica, with one retry on the primary (_read.js). Through the
    // storage adapter (packages/storage/); the SQL is named in queries/proni.js.
    const db = proniReader(bound);
    // proni's own years (migration 0002) matter only to a full-text search by date or in a range.
    const years = Boolean(match) && (sort === 'date' || Number.isFinite(from) || Number.isFinite(to)) && await yearsOnProni(db);
    const plan = searchPlan({ match, filters, sort, dir, limit, offset, years });
    const { exact, results } = await runSearch(db, plan, exactRef);
    /** @type {ReturnType<typeof mapRow>[]} */
    const out = [];
    /** @type {Set<string>} */
    const seen = new Set();
    for (const r of exact) { out.push(mapRow(r, true)); seen.add(r.ref); }
    for (const r of results) { if (!seen.has(r.ref)) out.push(mapRow(r, false)); }

    return json({ query: q, match, sort, dir, letter, from: from || null, to: to || null, offset, limit, count: out.length, results: out.slice(0, limit + 1) });
  } catch (error) {
    return json({ query: q, results: [], error: 'Search failed', ...reportError(context.env, 'proni-search', error) }, 500);
  }
}

/**
 * The statements one search runs: a `lead` that answers most pages cheaply and says when it has
 * (`settles`), with `full` (one pass over every match, the reference answer) when it has not; or
 * `full` alone.
 *   top   relevance with no filters: FTS5 ranks the matches and hands over the best (searchTop);
 *         settled unless a tie in score runs past what it handed over.
 *   walk  by date, once migration 0002 has run, with no level, access or top filter: the year
 *         index in order, kept where the full-text match holds (searchWalk); settled by a full page.
 * @typedef {{ sql: string, params: unknown[] }} Statement
 * @typedef {{ letter?: string, from?: number, to?: number, top?: boolean, level?: string, access?: string }} SearchFilters
 * @param {{ match: string | null, filters: SearchFilters, sort: string, dir: 'ASC' | 'DESC', limit: number, offset: number, years?: boolean }} o
 * @returns {{ lead: (Statement & { settles: 'top' | 'walk' }) | null, full: Statement, limit: number }}
 */
export function searchPlan({ match, filters, sort, dir, limit, offset, years = false }) {
  const { where, binds } = buildFilters({ ...filters, years: years ? 'proni' : 'ext' });
  const top = Boolean(filters.top);
  const order = years ? ORDER_ON_PRONI : ORDER;
  if (match) {
    // Ties broken by ref, so a page boundary never repeats or skips a record (data design 4.3, query 9).
    const key = top ? 'p.ref' : (sort === 'relevance' ? order.relevance : (Object.hasOwn(order, sort) ? order[sort] ?? 'p.ref' : 'p.ref'));
    const keyDir = top || sort === 'relevance' ? 'ASC' : dir;
    const full = { sql: PRONI.searchMatched(DESC_PREVIEW, where, key, keyDir, key === order.relevance), params: [match, ...binds, limit, offset] };
    if (key === order.relevance && !where.length) {
      return { lead: { settles: 'top', sql: PRONI.searchTop(DESC_PREVIEW), params: [match, limit, offset, TOP_SLACK] }, full, limit };
    }
    const walk = key === ORDER_ON_PRONI.date && walkable(filters, keyDir) ? walkStatement(match, filters, keyDir, limit, offset) : null;
    return { lead: walk, full, limit };
  }
  const sortKey = top ? 'p.ref ASC' : `${sort !== 'relevance' && Object.hasOwn(order, sort) ? order[sort] : 'p.ref'} ${dir}, p.ref`;
  return { lead: null, full: { sql: PRONI.searchFiltered(DESC_PREVIEW, where, sortKey), params: [...binds, limit, offset] }, limit };
}

/**
 * May a date-ordered search walk the year index? Not with a level, access or top-level filter
 * (the index does not hold them), nor oldest-first from a year (the walk would start among the
 * earliest records, which mostly end before it).
 * @param {SearchFilters} filters @param {'ASC' | 'DESC'} dir
 */
export function walkable(filters, dir) {
  return !filters.top && !filters.level && !filters.access && (dir === 'DESC' || !Number.isFinite(filters.from));
}

/**
 * searchWalk's statement: the window of the year index (from `to` downwards or upwards), the
 * full-text match, the letter and `from` over the window, then the page.
 * @param {string} match @param {SearchFilters} filters @param {'ASC' | 'DESC'} dir @param {number} limit @param {number} offset
 * @returns {Statement & { settles: 'walk' }}
 */
function walkStatement(match, filters, dir, limit, offset) {
  /** @type {string[]} */ const seek = [];
  /** @type {unknown[]} */ const seekBinds = [];
  /** @type {string[]} */ const where = [];
  /** @type {unknown[]} */ const binds = [];
  if (Number.isFinite(filters.to)) { seek.push('p.start_year <= ?'); seekBinds.push(filters.to); }
  const prefix = letterPrefix(filters.letter);
  if (prefix) { where.push('w.r LIKE ?'); binds.push(prefix); }
  if (Number.isFinite(filters.from)) { where.push('w.e >= ?'); binds.push(filters.from); }
  const window = Math.min(WALK_MAX, (offset + limit) * WALK_FACTOR);
  return { settles: 'walk', sql: PRONI.searchWalk(DESC_PREVIEW, dir, seek, where), params: [...seekBinds, window, match, ...binds, limit, offset] };
}

/**
 * Has a lead statement answered the page? `top`: every row it returned says it is complete (no
 * row: the page is past the last match). `walk`: the page is full.
 * @param {'top' | 'walk'} settles @param {ProniSearchRow[]} rows @param {number} limit
 */
export function leadSettles(settles, rows, limit) {
  if (settles === 'walk') return rows.length >= limit;
  return rows.every((r) => Number(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (r))['complete']) === 1)
    && (CATALOGUE_IS_CLOSED || rows.length >= limit);
}

/**
 * Run a search plan in one round trip (the exact-reference lookup rides in the same batch), and a
 * second only when the lead statement has not settled the page.
 * @param {import('@civgraph/storage/store.js').RecordStore} db
 * @param {ReturnType<typeof searchPlan>} plan
 * @param {string | null} exactRef
 * @returns {Promise<{ exact: ProniSearchRow[], results: ProniSearchRow[] }>}
 */
export async function runSearch(db, plan, exactRef) {
  const first = plan.lead || plan.full;
  const statements = exactRef ? [{ sql: PRONI.exactRef(DESC_PREVIEW), params: [exactRef] }, first] : [first];
  /** @type {ProniSearchRow[][]} */
  let rows;
  try {
    rows = /** @type {ProniSearchRow[][]} */ (/** @type {unknown} */ (await db.batch(statements)));
  } catch (error) {
    // The walk names its indexes (INDEXED BY): were migration 0002 rolled back under a running
    // isolate, the full query still answers.
    if (!plan.lead) throw error;
    return runSearch(db, { ...plan, lead: null }, exactRef);
  }
  const exact = exactRef ? rows[0] ?? [] : [];
  let results = rows[rows.length - 1] ?? [];
  if (plan.lead && !leadSettles(plan.lead.settles, results, plan.limit)) {
    results = /** @type {ProniSearchRow[]} */ (/** @type {unknown} */ (await db.all(plan.full.sql, plan.full.params)));
  }
  return { exact, results };
}
