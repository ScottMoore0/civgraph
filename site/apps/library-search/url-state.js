/**
 * The Irish University Libraries Search's URL state (architecture rule R8: one pure, tested
 * function pair per view), over the search apps' shared codec (packages/ui/search-app/url-state.js)
 * with this app's fields (config.js FIELDS). /libraries?… is the search, /libraries/sources the
 * libraries and their credits, /libraries/<library>/<mms_id> one library's record. Defaults are left
 * out of the address, so the plain /libraries is the default search: every title the app holds, by
 * relevance. The free text and the advanced fields fold into the API's q as QUB's do
 * (packages/ui/search-app/catalogue-search.js apiText).
 */
import { apiText, hasAdvanced } from '../../pkg/ui/search-app/catalogue-search.js';
import { parseState, serializeState } from '../../pkg/ui/search-app/url-state.js';
import { BASE, FIELDS, LIBRARY_ID } from './config.js';

export { apiText, hasAdvanced };

/**
 * @typedef {import('../../pkg/ui/search-app/catalogue-search.js').CatalogueSearchState & { libs: string[] }} SearchState
 * @typedef {{ view: 'search', search: SearchState } | { view: 'sources', search: SearchState }
 *   | { view: 'record', library: string, id: string, search: SearchState }} Route
 */

/** The library ids of the address's lib= text: sorted, each once, well formed. @param {string} text */
export const libraryIds = (text) => [...new Set(String(text || '').toLowerCase().split(/[\s,]+/).filter((v) => LIBRARY_ID.test(v)))].sort();

/** A search state from a query string. @param {string} search location.search @returns {SearchState} */
export function parseSearch(search) {
  const raw = /** @type {Record<string, unknown>} */ (parseState(FIELDS, search));
  return /** @type {SearchState} */ ({ ...raw, libs: libraryIds(String(raw['libs'] || '')) });
}

/** The state as the codec writes it (the libraries as one comma-separated text). @param {SearchState} s */
const forCodec = (s) => /** @type {Record<string, string | string[]>} */ (/** @type {unknown} */ ({ ...s, libs: [...s.libs].sort().join(',') }));

/**
 * Read an address.
 * @param {string} pathname
 * @param {string} search  location.search
 * @returns {Route}
 */
export function parseRoute(pathname, search) {
  const state = parseSearch(search);
  if (new RegExp(`^${BASE}/sources/?$`).test(pathname)) return { view: 'sources', search: state };
  const m = new RegExp(`^${BASE}/([a-z]{2,16})/(\\d+)/?$`).exec(pathname);
  return m ? { view: 'record', library: /** @type {string} */ (m[1]), id: /** @type {string} */ (m[2]), search: state } : { view: 'search', search: state };
}

/** The query string of the app's address for a search ('' or '?…'). @param {SearchState} s */
export const searchQuery = (s) => serializeState(FIELDS, forCodec(s));

/**
 * The API's parameters for a search ('' or '?…'): the free text with the advanced fields folded
 * in, the topics, the formats, the libraries, the years and the order.
 * @param {SearchState} s
 */
export const apiQuery = (s) => serializeState(FIELDS, { ...forCodec(s), q: apiText(s) }, ['q', 'tags', 'formats', 'libs', 'from', 'to', 'sort', 'dir']);

/** A record's key among the loaded results ("<library>/<mms_id>"), which is also its address under BASE. @param {string} library @param {string} id */
export const recordKey = (library, id) => `${library}/${id}`;

/** A record's address. @param {string} library @param {string} id */
export const recordPath = (library, id) => `${BASE}/${encodeURIComponent(library)}/${encodeURIComponent(id)}`;

/** The address of a record by its key. @param {string} key */
export const keyPath = (key) => `${BASE}/${key.split('/').map(encodeURIComponent).join('/')}`;

/** The sources page's address. */
export const SOURCES_PATH = `${BASE}/sources`;

/** The search page's address for a state. @param {SearchState} s */
export const searchPath = (s) => `${BASE}${searchQuery(s)}`;

/** Does the search narrow by a filter (a topic, a format, a library or a year)? @param {SearchState} s */
export const hasFilters = (s) => Boolean(s.tags.length || s.formats.length || s.libs.length || s.from || s.to);

/** Is the year range the wrong way round? @param {SearchState} s */
export const yearsInverted = (s) => Boolean(s.from && s.to && Number(s.from) > Number(s.to));
