/**
 * Shared query handler for the browse indexes held in D1.
 *
 * Three indexes moved out of static shards for the same reason, so they get one
 * implementation rather than three near-identical ones. The leading underscore keeps this
 * file out of the route table; only the thin endpoints beside it are routed.
 *
 *   /_api/persons             browse_persons             11,960
 *   /_api/register-interests  browse_register_interests   5,064
 *   /_api/sources             browse_sources             40,327
 *
 * WHY THEY MOVED. All three were sharded because a single file breached Cloudflare Pages'
 * 25 MB per-file limit -- a scaling response that kept them deployable without changing
 * what they are: blobs you scan. Browse (site/browse/util.js) resolves a deep link with
 * findItem(data.items, id), so opening ONE source at #/sources/<slug> required all 51 MB
 * first. For persons the same shape failed outright on 2026-08-23: the reader still
 * expected `payload.items` after the index became a manifest, silently resolved to [],
 * and every person link on the site stopped working with no error.
 *
 * A scanned blob cannot tell a miss from an empty index. These endpoints can: a lookup
 * that finds nothing returns 404, and that distinction is the point.
 */
import { reportError } from './_error.js';
import { cachedJson } from './_records.js';
import { binding } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { CARDS } from '../queries/cards.js';
import { FIND, GROUPS } from '../queries/browse-lists.js';
import { groupTermRange, SECTIONS_DOC_ID } from '@civgraph/core/browse-groups.mjs';
import { foldSearchText } from '@civgraph/core/format.js';
import { toCsv } from '@civgraph/core/csv.mjs';
import { SITE } from '@civgraph/config';

/** @typedef {import('../types.js').ApiContext} ApiContext */
/** @typedef {import('@civgraph/storage/store.js').RecordStore} RecordStore */
/** @typedef {{ record: string, slug?: string }} CardRow a row of an index table: its record JSON (the record column, or `card AS record`) and slug */
/** @typedef {Record<string, unknown>} BrowseRecord one record of an index, parsed */
/**
 * What a record view (options.views) is handed.
 * @typedef {object} ViewContext
 * @property {RecordStore} db
 * @property {URL} url
 * @property {string | null} slug the record's stored slug
 * @property {BrowseRecord} record
 * @property {(body: unknown, status?: number) => Response} json the index's JSON answer, cacheable when 200
 */

/** A group of more records than this is a good part of its list (GROUPS.filter `broad`). */
const BROAD_GROUP = 4000;
const MAX_LIMIT = 200;
const DEFAULT_LIMIT = 50;
/** Most rows a list's CSV holds (format=csv; Browse review phase 1, 28 Nov 2026). */
export const CSV_ROWS = 5000;

/**
 * A record's list of names (its parties, its publishers) as one CSV field: "Sinn Féin; SDLP".
 * @param {unknown} value  strings, or objects with a name
 */
export const listNames = (value) => (Array.isArray(value)
  ? value.map((x) => (x && typeof x === 'object' ? /** @type {{ name?: unknown }} */ (x).name : x)).filter(Boolean).join('; ')
  : String(value ?? ''));

const json = (/** @type {unknown} */ body, status = 200, cacheable = true, version = '') => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheable && status === 200
      ? 'public, max-age=3600, s-maxage=86400'
      : 'no-store',
    'Access-Control-Allow-Origin': '*',
    'X-Browse-Index-Version': version,
  },
});

/** @returns {BrowseRecord | null} */
const parse = (/** @type {CardRow | null} */ row) => {
  if (!row) return null;
  try { return JSON.parse(row.record); } catch { return null; }
};

const hasRecord = (/** @type {CardRow | null} */ row) => Boolean(row && row.record);

const clampLimit = (/** @type {string | null} */ raw) => {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_LIMIT;
  return Math.min(Math.floor(value), MAX_LIMIT);
};

/**
 * How many records of a type each section and kind holds, from the sections document: one row by its key.
 * @param {RecordStore} db @param {string} type  the records' type in the search index
 * @returns {Promise<{ section: Record<string, number>, kind: Record<string, number> } | null>}
 */
async function groupSizes(db, type) {
  const row = /** @type {{ detail: string } | null} */ (await db.first(FIND.sections, [SECTIONS_DOC_ID]));
  if (!row) return null;
  /** @typedef {{ path: string, counts: Record<string, number>, headings: Counted[] }} Counted */
  const document = /** @type {{ sections: Counted[], kinds: { id: string, count: number }[] }} */ (JSON.parse(row.detail));
  /** @type {Record<string, number>} */
  const section = {};
  const walk = (/** @type {Counted[]} */ list) => { for (const s of list) { section[s.path] = s.counts[type] || 0; walk(s.headings); } };
  walk(document.sections);
  return { section, kind: Object.fromEntries(document.kinds.map((k) => [k.id, k.count])) };
}

/**
 * @param {object} options
 * @param {string} options.table   physical table name
 * @param {string} options.key     response key for the collection, e.g. "persons"
 * @param {string} options.version cache version; bump on RESPONSE SHAPE changes, not data
 * @param {Record<string,string>} [options.filters] query param -> column, for exact match
 * @param {Record<string,string>} [options.listFilters] query param -> column holding
 *   '|a|b|' (several values per record), matched as LIKE '%|value|%'
 * @param {Record<string,string|{column:string,dir:string}>} [options.sorts] sort key ->
 *   column for ORDER BY (ascending unless ?dir=desc, or the declared dir when none is given)
 * @param {Record<string, 'section' | 'kind'>} [options.groups] query param -> the group of the search
 *   index it filters by (packages/core/src/browse-groups.mjs): a catalogue section or a kind, one value
 * @param {((url: URL, bind: (v: unknown) => string, options: {fallback: boolean}) => {param: string, sql: string}[]) | null} [options.where]
 *   extra conditions an entity builds itself (persons: a party, through person_card_parties).
 *   `fallback` is true when the table lacks a column or a side table the list expects (the code
 *   deployed before the records load): build the condition from the record itself then.
 * @param {boolean} [options.facets]  serve precomputed facet options at ?facets=1
 * @param {string} [options.recordColumn] the column holding the record JSON ('card' in the
 *   records tables, 'record' in the legacy browse_* ones)
 * @param {string} [options.aliasTable]   old addresses -> slug (default `${table}_aliases`)
 * @param {string} [options.facetsTable]  the one-row facet table (default `${table}_facets`)
 * @param {Record<string, (ctx: ViewContext) => Promise<Response>>} [options.views]
 *   extra ?view=<name> answers for one record (?slug=), e.g. a person's candidacies
 * @param {[string, (record: BrowseRecord) => unknown][] | null} [options.csv]  the columns of the list as
 *   CSV (?format=csv: the filtered, sorted list, at most CSV_ROWS rows, each with its address)
 *
 * A list response says which filters and which sort it applied (`applied`), so a client can
 * tell a filter this deployment does not know -- or a table not yet re-imported with its
 * column -- from one that matched nothing, and fall back rather than show the wrong list.
 * @returns {import('../types.js').ApiHandler}
 */
export function browseIndexHandler({
  table, key, version, filters = {}, listFilters = {}, groups = {}, sorts = {}, where: extraWhere = null, facets = false,
  recordColumn = 'record', aliasTable = `${table}_aliases`, facetsTable = `${table}_facets`, views = {}, csv = null,
}) {
  const RECORD = recordColumn === 'record' ? 'record' : `${recordColumn} AS record`;
  /** @param {ApiContext} context */
  return async function onRequestGet(context) {
    // Cached by code version and dataset version (packages/api/src/handlers/_records.js): a load
    // invalidates every response without a purge.
    return cachedJson(context, version, () => handle(context));
  };

  /** @param {ApiContext} context */
  async function handle(context) {
    const url = new URL(context.request.url);
    const slug = url.searchParams.get('slug');
    const query = (url.searchParams.get('q') || '').trim();
    const asCsv = Boolean(csv) && url.searchParams.get('format') === 'csv';
    const limit = asCsv ? CSV_ROWS : clampLimit(url.searchParams.get('limit'));
    const offset = asCsv ? 0 : Math.max(0, Number(url.searchParams.get('offset')) || 0);

    const binding_ = binding(context.env, 'ELECTIONS_DB');
    if (!binding_) return json({ error: 'ELECTIONS_DB binding not configured' }, 503, false, version);
    // through the storage adapter (packages/storage/); the SQL is named in queries/cards.js
    /** @type {RecordStore} */
    const db = fromD1(binding_);

    try {
      // One record. The operation the shards were worst at, and the one worth being
      // exact about: a miss is 404, not an empty list, so a caller can tell "no such
      // record" from "the index failed to load".
      //
      // Three ways, because the client's key is not always the stored slug: app.js
      // strips a "name:" prefix when deriving an entity key, so it asks for
      // "simon-harris" while the row is "name-simon-harris". Matching slug alone would
      // 404 every person and send the client back to scanning shards -- working
      // visibly while doing the exact thing this endpoint exists to stop.
      if (slug) {
        // Ordered, so a slug that is also another record's id or key resolves the same way on
        // every load: the record whose slug it is, then whose id, then source order.
        const row = /** @type {CardRow | null} */ (await db.first(CARDS.bySlug(table, RECORD), [slug]));
        let record = hasRecord(row) ? parse(row) : null;
        let foundSlug = row?.slug || null;
        // An old address (previousSlugs: a person's earlier id, a source merged into
        // another) resolves to the record it now belongs to. Before the table is imported
        // with its aliases the lookup fails, and the miss stays a 404.
        if (!record) {
          try {
            const aliased = /** @type {CardRow | null} */ (await db.first(CARDS.byAlias(table, RECORD, aliasTable), [slug]));
            record = parse(aliased);
            foundSlug = aliased?.slug || null;
          } catch { /* no aliases table yet */ }
        }
        if (!record) return json({ error: 'not found', slug }, 404, false, version);
        const view = url.searchParams.get('view');
        if (view) {
          if (!Object.prototype.hasOwnProperty.call(views, view)) return json({ error: `unknown view ${view}` }, 400, false, version);
          return /** @type {(ctx: ViewContext) => Promise<Response>} */ (views[view])({ db, url, slug: foundSlug, record, json: (body, status = 200) => json(body, status, status === 200, version) });
        }
        return json({ [key.replace(/s$/, '')]: record, record }, 200, true, version);
      }

      // Facet options for the filter dropdowns, precomputed at import. Browse used to
      // derive these by scanning the whole loaded list; server-side that would be a
      // SELECT DISTINCT per facet per request.
      if (facets && url.searchParams.get('facets') === '1') {
        const row = /** @type {{ facets: string | null } | null} */ (await db.first(CARDS.facets(facetsTable)));
        let parsed = {};
        try { parsed = JSON.parse(row?.facets || '{}'); } catch { parsed = {}; }
        return json({ facets: parsed }, 200, true, version);
      }

      // Exact-match filters, declared per entity. Repeated params are ORed, because a
      // party or a body is known by several names across a century and accepting one
      // would silently undercount.
      const runList = async (/** @type {boolean} */ useColumns) => {
        /** @type {string[]} */
        const where = [];
        /** @type {unknown[]} */
        const binds = [];
        /** @type {string[]} */
        const applied = [];
        /** Append a bind and return its 1-based placeholder, so the two cannot drift. */
        const bind = (/** @type {unknown} */ value) => `?${binds.push(value)}`;
        const valuesOf = (/** @type {string} */ param) => url.searchParams.getAll(param).map((v) => v.trim()).filter(Boolean);

        if (useColumns) {
          for (const [param, column] of Object.entries(filters)) {
            const values = valuesOf(param);
            if (!values.length) continue;
            where.push(`${column} IN (${values.map(bind).join(', ')})`);
            applied.push(param);
          }
          for (const [param, column] of Object.entries(listFilters)) {
            const values = valuesOf(param);
            if (!values.length) continue;
            where.push(`(${values.map((value) => `${column} LIKE ${bind(`%|${value}|%`)}`).join(' OR ')})`);
            applied.push(param);
          }
        }
        // A section or a kind, by its terms in the search index.
        const asked = useColumns ? Object.entries(groups).map(([param, group]) => ({ param, group, id: valuesOf(param)[0] || '' })).filter(({ id }) => id) : [];
        const sizes = asked.length ? await groupSizes(db, key) : null;
        for (const { param, group, id } of asked) {
          const range = groupTermRange(group, id);
          if (range) {
            const [from, to] = [`${key}:`, `${key};`];
            where.push(GROUPS.filter([bind(range[0]), bind(range[1])], [bind(from), bind(to), bind(from.length + 1)], (sizes?.[group][id] || 0) > BROAD_GROUP));
          } else where.push('0');
          applied.push(param);
        }
        for (const clause of extraWhere ? extraWhere(url, bind, { fallback: !useColumns }) : []) {
          where.push(clause.sql);
          applied.push(clause.param);
        }

        // search_norm, not title_norm: Browse's filter (site/browse/util.js) looks at ~32 fields including
        // aliases, categories and party names. Matching the title alone would return
        // fewer results than the client did and report nothing about the difference.
        // Folded like the column (as packages/loader/src/browse-columns.mjs folds it) and matched word by word, so
        // "Micheal Martin" finds "Micheál Martin" and word order does not matter.
        const words = foldSearchText(query).split(/\s+/).filter(Boolean).slice(0, 8);
        for (const word of words) where.push(`search_norm LIKE ${bind(`%${word}%`)}`);

        // ORDER BY. `ord` is the default and preserves the source index's order, which
        // browse relies on; a named sort must be one this entity declared, so an unknown
        // ?sort= cannot inject SQL or silently reorder into nonsense.
        const sortKey = url.searchParams.get('sort') || '';
        const declared = useColumns && Object.prototype.hasOwnProperty.call(sorts, sortKey) ? sorts[sortKey] : null;
        const sortColumn = declared ? (typeof declared === 'string' ? declared : declared.column) : null;
        const dirParam = (url.searchParams.get('dir') || '').toLowerCase();
        const descending = dirParam ? dirParam === 'desc' : (typeof declared === 'object' && declared?.dir === 'desc');
        // NULLS LAST both ways: a record with no date should not head the list.
        const orderBy = sortColumn
          ? `CASE WHEN ${sortColumn} IS NULL OR ${sortColumn} = '' THEN 1 ELSE 0 END, ${sortColumn} ${descending ? 'DESC' : 'ASC'}, ord`
          : 'ord';

        const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
        // The COUNT runs with the filter binds only; the page adds limit/offset after them,
        // so the two statements deliberately do not share a bind list.
        const pageBinds = [...binds, limit, offset];
        // One group and nothing else: its size is known already, so its records are not counted again.
        const known = asked.length === 1 && where.length === 1 ? sizes?.[/** @type {'section' | 'kind'} */ (asked[0]?.group)][asked[0]?.id || ''] : undefined;
        const [rows, total] = /** @type {[CardRow[], { n: number } | null]} */ (await Promise.all([
          db.all(CARDS.page(table, RECORD, clause, orderBy, binds.length), pageBinds),
          known === undefined ? db.first(CARDS.count(table, clause), binds) : { n: known },
        ]));
        const records = rows.map(parse).filter(Boolean);
        return {
          [key]: records,
          total: total?.n ?? records.length,
          count: records.length,
          limit,
          offset,
          applied: { filters: applied, sort: sortColumn ? sortKey : null },
        };
      };

      if (asCsv && csv) {
        let answer;
        try { answer = await runList(true); } catch (error) {
          if (!/no such (column|table)/i.test(String(/** @type {Error} */ (error)?.message || error))) throw error;
          answer = await runList(false);
        }
        const records = /** @type {BrowseRecord[]} */ (answer[key]);
        const rows = records.map((record) => [...csv.map(([, read]) => read(record)), `${SITE.origin}/browse/${key}/${encodeURIComponent(String(record['slug'] || ''))}`]);
        return new Response(toCsv([...csv.map(([header]) => header), 'Address'], rows), {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="civgraph-${key}.csv"`,
            'Cache-Control': 'public, max-age=3600',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }
      try {
        return json(await runList(true), 200, true, version);
      } catch (error) {
        // The code was deployed before the table was re-imported with a new column, or before
        // a side table it reads was loaded (the publish pushes, then imports). Answer without the
        // column filters and sorts, with the entity's fallback conditions, and say so through
        // `applied`, rather than fail the whole list.
        if (!/no such (column|table)/i.test(String(/** @type {Error} */ (error)?.message || error))) throw error;
        return json(await runList(false), 200, false, version);
      }
    } catch (error) {
      return json({ error: `${key} query failed`, ...reportError(context.env, key, error) }, 500, false, version);
    }
  }
}
