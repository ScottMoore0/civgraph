/**
 * GET /_api/libraries/search: the combined Irish university libraries catalogue's search (FTS5
 * over the works of LIBRARY_DB), one result per work with its "Held by" list.
 *
 *   q, tag (A-H, comma-separated), format, lib (library ids, comma-separated: any of them),
 *   from, to, sort (relevance|year|title), dir (asc|desc), limit, offset
 *
 * Answers one more work than `limit` so the client knows there is a next page, and on the first
 * page (offset 0) the number of matching works, counted up to LIMITS.countCap, and the same count
 * for each library (the library filter left out of it, so each library's figure is what ticking it
 * would add). Every holder carries its link to the library's own record.
 */
import { binding } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { reportError } from '../_error.js';
import { LIBRARIES } from '../../queries/libraries.js';
import { buildFilters, buildLibraryMatch, groupWorks, LIMITS, readParams, sortKey } from './_query.js';

/** @typedef {import('@civgraph/types').ApiV1.LibrariesSearchResultsAnswer} LibrariesSearchAnswer */
/** @typedef {import('./_query.js').HoldingRow} HoldingRow */

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' };

/**
 * The statements one search runs: a page; on the first page a capped count, and one per library.
 * @param {import('./_query.js').LibraryParams} p
 * @param {string[]} libraries  every library id (lib_source), for the per-library counts
 */
export function searchPlan(p, libraries = []) {
  const match = buildLibraryMatch(p);
  const { where, binds } = buildFilters(p);
  const cap = LIMITS.countCap + 1;
  const dir = p.sort === 'relevance' ? 'ASC' : p.dir;
  const unfiltered = buildLibraryMatch({ ...p, libs: [] });
  return {
    page: { sql: LIBRARIES.searchMatched(where, sortKey(p.sort, p.dir), dir), params: [match, ...binds, p.limit + 1, p.offset] },
    count: p.offset ? null : { sql: LIBRARIES.countMatched(where), params: [match, ...binds, cap] },
    perLibrary: p.offset ? [] : libraries.map((id) => ({ id, sql: LIBRARIES.countMatched(where), params: [`${unfiltered} AND facets:src${id}`, ...binds, cap] })),
  };
}

/** A capped count's answer. @param {unknown[] | undefined} rows */
const counted = (rows) => {
  const n = Number(/** @type {{ n?: unknown } | undefined} */ (rows?.[0])?.n ?? 0);
  return { n: Math.min(n, LIMITS.countCap), capped: n > LIMITS.countCap };
};

/** @param {import('../../types.js').ApiContext} context */
export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const p = readParams(url.searchParams);
  const json = (/** @type {unknown} */ body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
  const bound = binding(context.env, 'LIBRARY_DB');
  if (!bound) return json({ error: 'LIBRARY_DB binding not configured' }, 503);
  const echo = { query: p.q, tags: p.tags, libraries: p.libs, from: p.from, to: p.to, sort: p.sort, offset: p.offset, limit: p.limit };
  try {
    // through the storage adapter (packages/storage/); the SQL is named in queries/libraries.js
    const db = fromD1(bound);
    const ids = p.offset ? [] : (/** @type {Array<{ id: unknown }>} */ (/** @type {unknown} */ (await db.all(LIBRARIES.sources, [])))).map((s) => String(s.id));
    const plan = searchPlan(p, ids);
    const statements = [plan.page, ...(plan.count ? [plan.count] : []), ...plan.perLibrary];
    const [rows, countRows, ...perRows] = await db.batch(statements);
    const works = groupWorks(/** @type {HoldingRow[]} */ (/** @type {unknown} */ (rows ?? [])), p.libs);
    const total = plan.count ? counted(countRows) : null;
    /** @type {LibrariesSearchAnswer} */
    const answer = {
      ...echo, results: works, count: works.length,
      total: total ? total.n : null, totalCapped: Boolean(total?.capped),
      libraryCounts: plan.perLibrary.map((l, i) => ({ library: l.id, ...counted(perRows[i]) })),
    };
    return json(answer);
  } catch (error) {
    return json({ ...echo, results: [], error: 'Search failed', ...reportError(context.env, 'libraries-search', error) }, 500);
  }
}
