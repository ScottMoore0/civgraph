/**
 * Browse's Elections and Maps lists, a page at a time (Browse review phase 1, 28 Nov 2026): the
 * Elections list was one 6 MB answer filtered in the browser, the Maps list a 2 MB file.
 *
 *   GET /_api/lists?type=elections|maps[&q=][&scope=][&group=][&body=|&category=][&kind=][&provider=]
 *                  [&show=][&from=&to=][&sort=&dir=][&limit=&offset=][&facets=1]
 *       -> { type, total, limit, offset, items: [card], applied: { filters, sort }, facets?, years? }
 *   GET /_api/lists?type=...&format=csv  -> the whole filtered list as CSV (at most 30,000 rows)
 *
 * Repeated values of a filter are ORed; filters are ANDed. With facets=1 each filter's options
 * come with their counts under every other filter (so the counts follow the filters), and the
 * years the filtered rows span. The filters, sorts and CSV columns of each type are LIST_SPECS
 * (./request.js); the SQL is named in packages/api/src/queries/browse-lists.js.
 */
import { cachedJson, jsonResponse, parseJson } from '../_records.js';
import { reportError } from '../_error.js';
import { binding, SITE } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { LISTS } from '../../queries/browse-lists.js';
import { toCsv } from '@civgraph/core/csv.mjs';
import { CSV_LIMIT, LIST_SPECS, listClause, listOrder, parseListRequest } from './request.js';

const VERSION = 'lists-1';

/** @param {import('../../types.js').ApiContext} context */
export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  // A whole list as CSV is the heavy answer: through the gate, and kept at the edge.
  const csv = url.searchParams.get('format') === 'csv';
  return cachedJson(context, VERSION, () => handle(context), { edgeTtl: 30 * 86400, gate: csv });
}

/** @param {import('../../types.js').ApiContext} context */
async function handle(context) {
  const url = new URL(context.request.url);
  const request = parseListRequest(url);
  if (!request) return jsonResponse({ error: `type must be one of ${Object.keys(LIST_SPECS).join(', ')}` }, 400);
  const spec = /** @type {import('./request.js').ListSpec} */ (LIST_SPECS[request.type]);
  // cachedJson calls this only when ELECTIONS_DB is bound
  const db = fromD1(/** @type {D1Database} */ (binding(context.env, 'ELECTIONS_DB')));
  try {
    const { clause, binds } = listClause(request);
    const all = [request.type, ...binds];
    const order = listOrder(request);
    if (request.csv) {
      const rows = /** @type {Record<string, unknown>[]} */ (await db.all(LISTS.csv(clause, order, all.length), [...all, CSV_LIMIT]));
      const lines = rows.map((row) => spec.csv.map(([, field]) => (field === 'url' ? `${SITE.origin}/browse/${request.type}/${encodeURIComponent(String(row['slug']))}` : row[field])));
      return new Response(toCsv(spec.csv.map(([header]) => header), lines), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="civgraph-${request.type}.csv"`,
          'Cache-Control': 'public, max-age=300',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }
    const [rows, count] = /** @type {[{ card: string }[], { n: number } | null]} */ (await Promise.all([
      db.all(LISTS.page(clause, order, all.length), [...all, request.limit, request.offset]),
      db.first(LISTS.count(clause), all),
    ]));
    /** @type {Record<string, unknown>} */
    const answer = {
      type: request.type,
      total: count?.n ?? rows.length,
      limit: request.limit,
      offset: request.offset,
      items: rows.map((row) => parseJson(row.card)),
      applied: { filters: Object.keys(request.filters), sort: request.sort || null },
    };
    if (request.facets) {
      const names = Object.keys(spec.facets);
      const [facetRows, years] = await Promise.all([
        Promise.all(names.map((name) => {
          const facet = /** @type {{ column: string, label: string }} */ (spec.facets[name]);
          const own = listClause(request, name);
          return db.all(LISTS.facet(facet.column, facet.label, own.clause), [request.type, ...own.binds]);
        })),
        (() => {
          const own = listClause(request, 'years');
          return db.first(LISTS.years(own.clause), [request.type, ...own.binds]);
        })(),
      ]);
      answer['facets'] = Object.fromEntries(names.map((name, i) => [name, /** @type {{ value: string, label: string, n: number }[]} */ (facetRows[i])
        .map((row) => ({ value: row.value, label: row.label, count: row.n }))]));
      answer['years'] = years || { min: null, max: null };
    }
    return jsonResponse(answer);
  } catch (error) {
    return jsonResponse({ error: 'list query failed', ...reportError(context.env, 'lists', error) }, 500);
  }
}
