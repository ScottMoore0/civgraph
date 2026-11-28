/**
 * Browse's one search, over every record type (Browse review phase 1, 28 Nov 2026): it replaced
 * the index page's nine searches at once, five of which downloaded whole indexes into the browser.
 *
 *   GET /_api/find?q=<words>[&type=<type>][&limit=&offset=]
 *       -> { q, total, counts: { <type>: n }, type, limit, offset, items: [{ type, slug, label, detail, yearFrom, yearTo }] }
 *   GET /_api/find?q=<words>&view=suggest
 *       -> the same with the first 24 matches of every type, for the typeahead
 *
 * The words are looked up in browse_search_terms by prefix (every word must match), so a search
 * reads the records that have them, not the table; the label itself ranks first, then a label
 * that starts with the words, then the most prominent records (packages/api/src/queries/browse-lists.js).
 * Under 2 characters nothing is looked up. Each answer is kept at the edge for the dataset's life.
 */
import { cachedJson, jsonResponse } from '../_records.js';
import { reportError } from '../_error.js';
import { binding } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { FIND } from '../../queries/browse-lists.js';
import { findWords } from '../lists/request.js';

const VERSION = 'find-1';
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
  const type = suggest ? '' : (url.searchParams.get('type') || '').trim();
  const limit = suggest ? SUGGEST_LIMIT : Math.max(1, Math.min(MAX_LIMIT, Number(url.searchParams.get('limit')) || 20));
  const offset = suggest ? 0 : Math.max(0, Math.floor(Number(url.searchParams.get('offset')) || 0));
  const empty = { q, total: 0, counts: {}, type: type || null, limit, offset, items: [] };
  const words = q.replace(/\s+/g, '').length >= 2 ? findWords(q) : null;
  if (!words) return jsonResponse(empty);
  // cachedJson calls this only when ELECTIONS_DB is bound
  const db = fromD1(/** @type {D1Database} */ (binding(context.env, 'ELECTIONS_DB')));
  try {
    /** @type {(string | number)[]} */
    const binds = [words.label, words.prefix];
    const ranges = words.ranges.map(([lo, hi]) => [`?${binds.push(lo)}`, `?${binds.push(hi)}`]);
    const rangeBinds = binds.slice(2);
    const typed = type ? `?${binds.push(type)}` : null;
    const page = FIND.page(ranges, typed, `?${binds.push(limit)}`, `?${binds.push(offset)}`);
    // The counts query numbers its ranges from ?1.
    const countRanges = words.ranges.map((_, i) => [`?${2 * i + 1}`, `?${2 * i + 2}`]);
    const [rows, counted] = /** @type {[Record<string, unknown>[], { type: string, n: number }[]]} */ (await Promise.all([
      db.all(page, binds),
      db.all(FIND.counts(countRanges), rangeBinds),
    ]));
    const counts = Object.fromEntries(counted.map((row) => [row.type, row.n]));
    const total = type ? Number(counts[type] || 0) : counted.reduce((sum, row) => sum + row.n, 0);
    return jsonResponse({ ...empty, total, counts, items: rows });
  } catch (error) {
    return jsonResponse({ error: 'search failed', ...reportError(context.env, 'find', error) }, 500);
  }
}
