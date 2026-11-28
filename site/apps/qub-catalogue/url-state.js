/**
 * The Independent QUB Library Search's URL state (architecture rule R8: one pure, tested function
 * pair per view), over the search apps' shared codec (packages/ui/search-app/url-state.js) with
 * this app's fields (config.js FIELDS). /qub?… is the search; /qub/<mms_id> a record. Defaults are
 * left out of the address, so the plain /qub is the default search: every record the app holds,
 * by relevance. An older address's scope= is ignored (the app holds only the records within
 * Civgraph's scope; owner, 27 Nov 2026).
 */
import { parseState, serializeState } from '../../pkg/ui/search-app/url-state.js';
import { ADVANCED, BASE, FIELDS } from './config.js';

/**
 * @typedef {object} SearchState
 * @property {string} q
 * @property {string} title
 * @property {string} author
 * @property {string} subject
 * @property {string} notes
 * @property {string[]} tags
 * @property {import('../../pkg/core/src/qub-formats.mjs').QubFormatGroup[]} formats
 * @property {string} from
 * @property {string} to
 * @property {'relevance' | 'year' | 'title'} sort
 * @property {'asc' | 'desc'} dir
 */
/** @typedef {{ view: 'search', search: SearchState } | { view: 'record', id: string, search: SearchState }} Route */

/** A search state from a query string. @param {string} search location.search @returns {SearchState} */
export const parseSearch = (search) => /** @type {SearchState} */ (/** @type {unknown} */ (parseState(FIELDS, search)));

/**
 * Read an address.
 * @param {string} pathname
 * @param {string} search  location.search
 * @returns {Route}
 */
export function parseRoute(pathname, search) {
  const state = parseSearch(search);
  const m = new RegExp(`^${BASE}/(\\d+)/?$`).exec(pathname);
  return m ? { view: 'record', id: /** @type {string} */ (m[1]), search: state } : { view: 'search', search: state };
}

/**
 * The query string of the app's address for a search ('' or '?…').
 * @param {SearchState} s
 */
export const searchQuery = (s) => serializeState(FIELDS, /** @type {Record<string, string | string[]>} */ (/** @type {unknown} */ (s)));

/**
 * The free text the API reads: the search box, then each advanced field as `field:"words"`
 * (packages/api/src/handlers/qub/_query.js buildMatch).
 * @param {SearchState} s
 */
export function apiText(s) {
  const parts = [s.q];
  for (const a of ADVANCED) {
    const words = String(s[/** @type {'title' | 'author' | 'subject' | 'notes'} */ (a.key)] || '').replace(/"/g, ' ').replace(/\s+/g, ' ').trim();
    if (words) parts.push(`${a.field}:"${words}"`);
  }
  return parts.filter(Boolean).join(' ');
}

/**
 * The API's parameters for a search ('' or '?…'): the free text with the advanced fields folded
 * in, the topics, the formats, the years and the order.
 * @param {SearchState} s
 */
export function apiQuery(s) {
  const text = apiText(s);
  return serializeState(FIELDS, /** @type {Record<string, string | string[]>} */ (/** @type {unknown} */ ({ ...s, q: text })), ['q', 'tags', 'formats', 'from', 'to', 'sort', 'dir']);
}

/** A record's address. @param {string} id */
export const recordPath = (id) => `${BASE}/${encodeURIComponent(id)}`;

/** The search page's address for a state. @param {SearchState} s */
export const searchPath = (s) => `${BASE}${searchQuery(s)}`;

/** Does the search narrow by a filter (a topic, a format or a year)? @param {SearchState} s */
export const hasFilters = (s) => Boolean(s.tags.length || s.formats.length || s.from || s.to);

/** Does the search use an advanced field? @param {SearchState} s */
export const hasAdvanced = (s) => ADVANCED.some((a) => Boolean(s[/** @type {'title' | 'author' | 'subject' | 'notes'} */ (a.key)]));

/** Is the year range the wrong way round? @param {SearchState} s */
export const yearsInverted = (s) => Boolean(s.from && s.to && Number(s.from) > Number(s.to));
