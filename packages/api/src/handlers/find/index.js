/**
 * Browse's one search, over every record type (Browse review phase 1, 28 Nov 2026): it replaced
 * the index page's nine searches at once, five of which downloaded whole indexes into the browser.
 *
 *   GET /_api/find?q=<words>[&type=<type>][&limit=&offset=]
 *       -> { q, total, counts: { <type>: n }, type, limit, offset, items: [{ type, slug, label, detail, yearFrom, yearTo }] }
 *   GET /_api/find?q=<words>&section=<path>  -> only the records of a section of the catalogue
 *       ('statistics', 'statistics/census'): the maps, elections and sources it holds
 *   GET /_api/find?q=<words>&type=sources&kind=books|tables|sources  -> only the sources of a kind (the
 *       counts by type are then still those of every kind)
 *   GET /_api/find?q=<words>&view=suggest
 *       -> the same with the first 24 matches of every type, for the typeahead
 *   GET /_api/find?view=sections
 *       -> { schemaVersion, sections: [{ path, name, counts, headings }], kinds, categories }: the sections and
 *       their headings with how many records of each type they hold, the sources list's kinds, and
 *       where the categories it was filtered by before went (packages/loader/src/ingest-browse-lists.mjs)
 *
 * The words are looked up in browse_search_terms by prefix (every word must match), so a search
 * reads the records that have them, not the table; the label itself ranks first, then a label
 * that starts with the words, then the most prominent records (packages/api/src/queries/browse-lists.js).
 * Under 2 characters nothing is looked up. Each answer is kept at the edge for the dataset's life.
 */
import { cachedJson, jsonResponse, parseJson } from '../_records.js';
import { reportError } from '../_error.js';
import { binding } from '@civgraph/config';
import { groupTermRange, SECTIONS_DOC_ID } from '@civgraph/core/browse-groups.mjs';
import { fromD1 } from '@civgraph/storage/d1.js';
import { FIND } from '../../queries/browse-lists.js';
import { findWords } from '../lists/request.js';

const VERSION = 'find-2';
const MAX_LIMIT = 100;
const SUGGEST_LIMIT = 24;

/** @param {import('../../types.js').ApiContext} context */
export async function onRequestGet(context) {
  return cachedJson(context, VERSION, () => handle(context), { edgeTtl: 30 * 86400 });
}

/** @param {import('../../types.js').ApiContext} context */
async function handle(context) {
  const url = new URL(context.request.url);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
  const suggest = url.searchParams.get('view') === 'suggest';
  if (url.searchParams.get('view') === 'sections') return sections(context);
  const type = suggest ? '' : (url.searchParams.get('type') || '').trim();
  const section = suggest ? '' : (url.searchParams.get('section') || '').trim();
  const sectionRange = section ? groupTermRange('section', section) : null;
  const kind = type === 'sources' ? (url.searchParams.get('kind') || '').trim() : '';
  const kindRange = kind ? groupTermRange('kind', kind) : null;
  const limit = suggest ? SUGGEST_LIMIT : Math.max(1, Math.min(MAX_LIMIT, Number(url.searchParams.get('limit')) || 20));
  const offset = suggest ? 0 : Math.max(0, Math.floor(Number(url.searchParams.get('offset')) || 0));
  const empty = { q, total: 0, counts: {}, type: type || null, ...(section ? { section } : {}), ...(kind ? { kind } : {}), limit, offset, items: [] };
  // A section or kind that cannot be one (not a path of ids) holds nothing.
  const words = q.replace(/\s+/g, '').length >= 2 && (!section || sectionRange) && (!kind || kindRange) ? findWords(q) : null;
  if (!words) return jsonResponse(empty);
  // cachedJson calls this only when ELECTIONS_DB is bound
  const db = fromD1(/** @type {D1Database} */ (binding(context.env, 'ELECTIONS_DB')));
  try {
    /** @type {(string | number)[]} */
    const binds = [words.label, words.prefix];
    // The section last: the first range narrows the search, and its terms are many.
    const asked = [...words.ranges, ...(sectionRange ? [sectionRange] : [])];
    const place = (/** @type {[string, string]} */ [lo, hi]) => [`?${binds.push(lo)}`, `?${binds.push(hi)}`];
    const ranges = asked.map(place);
    const rangeBinds = binds.slice(2);
    if (kindRange) ranges.push(place(kindRange));
    const typed = type ? `?${binds.push(type)}` : null;
    const page = FIND.page(ranges, typed, `?${binds.push(limit)}`, `?${binds.push(offset)}`);
    // The counts query numbers its ranges from ?1.
    const countRanges = asked.map((_, i) => [`?${2 * i + 1}`, `?${2 * i + 2}`]);
    const [rows, counted, ofKind] = /** @type {[Record<string, unknown>[], { type: string, n: number }[], { type: string, n: number }[]]} */ (await Promise.all([
      db.all(page, binds),
      db.all(FIND.counts(countRanges), rangeBinds),
      kindRange ? db.all(FIND.counts([...countRanges, [`?${rangeBinds.length + 1}`, `?${rangeBinds.length + 2}`]]), [...rangeBinds, ...kindRange]) : [],
    ]));
    const counts = Object.fromEntries(counted.map((row) => [row.type, row.n]));
    const total = kindRange ? ofKind.reduce((sum, row) => sum + row.n, 0) : type ? Number(counts[type] || 0) : counted.reduce((sum, row) => sum + row.n, 0);
    return jsonResponse({ ...empty, total, counts, items: rows });
  } catch (error) {
    return jsonResponse({ error: 'search failed', ...reportError(context.env, 'find', error) }, 500);
  }
}

/** The sections document, as the loader wrote it. @param {import('../../types.js').ApiContext} context */
async function sections(context) {
  const db = fromD1(/** @type {D1Database} */ (binding(context.env, 'ELECTIONS_DB')));
  try {
    const row = /** @type {{ detail: string } | null} */ (await db.first(FIND.sections, [SECTIONS_DOC_ID]));
    const document = parseJson(row?.detail);
    // A database loaded before the sections has none: the page then shows its lists without them.
    return document ? jsonResponse(document) : jsonResponse({ schemaVersion: 1, sections: [], kinds: [], categories: {} });
  } catch (error) {
    return jsonResponse({ error: 'sections failed', ...reportError(context.env, 'find', error) }, 500);
  }
}
