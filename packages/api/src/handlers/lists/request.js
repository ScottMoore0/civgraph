/**
 * What a request to /_api/lists or /_api/find asks, and the SQL clauses it gives: pure, so the
 * browse-lists unit test holds them (architecture rule R12). The handlers beside it only wire.
 */
import { foldSearchText, searchTerms } from '@civgraph/core/format.js';

/**
 * A list's filters, facets, sorts and CSV columns, by the type's name.
 *
 * `filters`: request parameter -> the column it matches (repeated values are ORed); `facets`:
 * the options shown for each filter, counted under the other filters (column, and the column
 * naming an option); `sorts`: sort key -> column, with its default direction.
 * @typedef {{
 *   filters: Readonly<Record<string, string>>,
 *   facets: Readonly<Record<string, { column: string, label: string }>>,
 *   sorts: Readonly<Record<string, { column: string, dir: 'asc' | 'desc' }>>,
 *   csv: readonly (readonly [string, string])[]
 * }} ListSpec
 */

/** @type {Readonly<Record<string, ListSpec>>} */
export const LIST_SPECS = Object.freeze({
  elections: Object.freeze({
    filters: Object.freeze({ scope: 'scope', group: 'grouping', body: 'body_slug', kind: 'kind', show: 'entry' }),
    facets: Object.freeze({
      scope: { column: 'scope', label: 'scope' },
      group: { column: 'grouping', label: 'grouping' },
      body: { column: 'body_slug', label: 'body' },
      kind: { column: 'kind', label: 'kind' },
      show: { column: 'entry', label: 'entry' },
    }),
    sorts: Object.freeze({
      date: { column: 'date', dir: 'desc' },
      title: { column: 'title', dir: 'asc' },
      body: { column: 'body', dir: 'asc' },
    }),
    csv: Object.freeze([['Date', 'date'], ['Election', 'title'], ['Body', 'body'], ['Group', 'grouping'], ['Where', 'scope'], ['Type', 'kind'], ['Entry', 'entry'], ['Address', 'url']]),
  }),
  maps: Object.freeze({
    filters: Object.freeze({ scope: 'scope', group: 'grouping', category: 'body', provider: 'provider', show: 'entry' }),
    facets: Object.freeze({
      scope: { column: 'scope', label: 'scope' },
      group: { column: 'grouping', label: 'grouping' },
      category: { column: 'body', label: 'body' },
      provider: { column: 'provider', label: 'provider' },
      show: { column: 'entry', label: 'entry' },
    }),
    sorts: Object.freeze({
      date: { column: 'year_from', dir: 'desc' },
      title: { column: 'title', dir: 'asc' },
      category: { column: 'body', dir: 'asc' },
    }),
    csv: Object.freeze([['Map', 'title'], ['From', 'yearFrom'], ['To', 'yearTo'], ['Category', 'body'], ['Shelf', 'grouping'], ['Where', 'scope'], ['Publisher', 'provider'], ['Entry', 'entry'], ['Address', 'url']]),
  }),
});

/** Most rows a page holds; most rows a CSV holds. */
export const LIST_LIMIT = 200;
export const CSV_LIMIT = 30000;

/**
 * A list request: its type, filters (parameter -> values), year range, words, sort and page.
 * @typedef {{ type: string, filters: Record<string, string[]>, from: number | null, to: number | null,
 *   words: string[], sort: string, dir: 'asc' | 'desc' | '', limit: number, offset: number, facets: boolean, csv: boolean }} ListRequest
 */

/** @param {string | null} value */
const yearParam = (value) => (/^\d{3,4}$/.test(String(value ?? '').trim()) ? Number(value) : null);

/**
 * The request a URL makes of /_api/lists, or null when its type has no list.
 * @param {URL} url
 * @returns {ListRequest | null}
 */
export function parseListRequest(url) {
  const p = url.searchParams;
  const type = p.get('type') || '';
  const spec = Object.hasOwn(LIST_SPECS, type) ? LIST_SPECS[type] : null;
  if (!spec) return null;
  /** @type {Record<string, string[]>} */
  const filters = {};
  for (const param of Object.keys(spec.filters)) {
    const values = p.getAll(param).map((v) => v.trim()).filter(Boolean).slice(0, 20);
    if (values.length) filters[param] = values;
  }
  const sort = Object.hasOwn(spec.sorts, p.get('sort') || '') ? String(p.get('sort')) : '';
  const dir = p.get('dir') === 'asc' || p.get('dir') === 'desc' ? /** @type {'asc' | 'desc'} */ (p.get('dir')) : '';
  const csv = p.get('format') === 'csv';
  const limit = Math.max(1, Math.min(LIST_LIMIT, Number(p.get('limit')) || 50));
  return {
    type, filters, from: yearParam(p.get('from')), to: yearParam(p.get('to')),
    words: foldSearchText(p.get('q') || '').split(/\s+/).filter(Boolean).slice(0, 8),
    sort, dir, limit, offset: Math.max(0, Math.floor(Number(p.get('offset')) || 0)), facets: p.get('facets') === '1', csv,
  };
}

/**
 * The WHERE conditions after `type = ?1` for a request, leaving out one filter (a facet's own,
 * so its options are counted under the others), and their binds (from ?2).
 * @param {ListRequest} request
 * @param {string | null} [except]  a filter parameter to leave out
 * @returns {{ clause: string, binds: (string | number)[] }}
 */
export function listClause(request, except = null) {
  const spec = /** @type {ListSpec} */ (LIST_SPECS[request.type]);
  /** @type {(string | number)[]} */
  const binds = [request.type];
  const bind = (/** @type {string | number} */ v) => `?${binds.push(v)}`;
  const where = [];
  for (const [param, values] of Object.entries(request.filters)) {
    if (param === except) continue;
    where.push(`${spec.filters[param]} IN (${values.map(bind).join(', ')})`);
  }
  // A year range keeps the rows whose years meet it; an undated row is left out once one is set.
  if (request.from !== null && except !== 'years') where.push(`year_to >= ${bind(request.from)}`);
  if (request.to !== null && except !== 'years') where.push(`year_from <= ${bind(request.to)}`);
  for (const word of request.words) where.push(`search_norm LIKE ${bind(`%${word}%`)}`);
  return { clause: where.map((w) => ` AND ${w}`).join(''), binds: binds.slice(1) };
}

/**
 * The ORDER BY of a request: its sort's column in the direction asked (or the sort's own), with
 * rows lacking the value last; else the list's own order.
 * @param {ListRequest} request
 */
export function listOrder(request) {
  const spec = /** @type {ListSpec} */ (LIST_SPECS[request.type]);
  const sort = request.sort ? spec.sorts[request.sort] : null;
  if (!sort) return request.dir === 'asc' ? 'ord DESC, slug' : 'ord, slug';
  const dir = (request.dir || sort.dir).toUpperCase();
  return `${sort.column} IS NULL, ${sort.column} ${dir}, ord, slug`;
}

/**
 * The words of a search, ready for FIND: the folded text (for matching a whole label), its prefix
 * pattern, and each word's prefix range on browse_search_terms, the longest word first (it narrows
 * the most, and the database starts from it). Null when there is no word to look up.
 * @param {unknown} q
 * @returns {{ label: string, prefix: string, ranges: [string, string][] } | null}
 */
export function findWords(q) {
  const label = foldSearchText(q).replace(/\s+/g, ' ').trim();
  const words = searchTerms(q).slice(0, 6).sort((a, b) => b.length - a.length);
  if (!words.length) return null;
  return {
    label,
    prefix: `${label.replace(/[%_\\]/g, '')}%`,
    // A word is a prefix: every term from it up to the next string that is not one ("adam" to "adan").
    ranges: words.map((word) => [word, `${word.slice(0, -1)}${String.fromCharCode(word.charCodeAt(word.length - 1) + 1)}`]),
  };
}

/**
 * One CSV field: quoted when it holds a comma, quote or line break, and with a leading apostrophe
 * when it would start a spreadsheet formula (=, +, -, @).
 * @param {unknown} value
 */
export function csvField(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * A CSV document: a header row and the rows, CRLF line ends (RFC 4180).
 * @param {readonly string[]} headers
 * @param {readonly unknown[][]} rows
 */
export function toCsv(headers, rows) {
  return [headers, ...rows].map((row) => row.map(csvField).join(',')).join('\r\n') + '\r\n';
}
