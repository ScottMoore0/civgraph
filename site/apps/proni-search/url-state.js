/**
 * The Independent PRONI Search's URL state (architecture rule R8: one pure, tested parse and
 * serialise per view), over the search apps' shared codec (packages/ui/search-app/url-state.js).
 * /proni?q=… is the search, kept in the address with history.replaceState as it changes, so a
 * reload or a shared link opens the same search; /proni/<reference> is a record and keeps its own
 * address. Defaults are left out, so the plain /proni is the empty search page. ?ecat= (the
 * eCatalogue guide) is not part of the search.
 */
import { parseState, serializeState } from '../../pkg/ui/search-app/url-state.js';

/** The sort keys of the search (search.js ORDER). */
export const SORTS = Object.freeze(['relevance', 'ref', 'title', 'date', 'level']);
const LETTERS = Object.freeze(['', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']);

/**
 * The address's fields: /proni?q=…&title=…&description=…&ref=…&dates=…&level=…&access=…&from=…
 * &to=…&sort=…&dir=…&letter=…&all=1, each the API's own parameter where it has one.
 * @type {import('../../pkg/ui/search-app/url-state.js').UrlFields}
 */
export const FIELDS = Object.freeze({
  q: { kind: 'text', param: 'q', max: 500 },
  title: { kind: 'text', param: 'title', max: 200 },
  description: { kind: 'text', param: 'description', max: 200 },
  ref: { kind: 'text', param: 'ref', max: 200 },
  dates: { kind: 'text', param: 'dates', max: 100 },
  level: { kind: 'text', param: 'level', max: 60 },
  access: { kind: 'text', param: 'access', max: 60 },
  from: { kind: 'year', param: 'from' },
  to: { kind: 'year', param: 'to' },
  sort: { kind: 'enum', param: 'sort', values: SORTS, default: 'relevance' },
  dir: { kind: 'enum', param: 'dir', values: ['desc', 'asc'], default: 'desc' },
  letter: { kind: 'enum', param: 'letter', values: LETTERS, default: '' },
  all: { kind: 'enum', param: 'all', values: ['', '1'], default: '' },
});

/**
 * @typedef {object} ProniSearchState
 * @property {string} q
 * @property {string} title
 * @property {string} description
 * @property {string} ref
 * @property {string} dates
 * @property {string} level
 * @property {string} access
 * @property {string} from  a year, or ''
 * @property {string} to    a year, or ''
 * @property {'relevance' | 'ref' | 'title' | 'date' | 'level'} sort
 * @property {'desc' | 'asc'} dir
 * @property {string} letter  A-Z, or ''
 * @property {'' | '1'} all   the A-Z bar's "All": every top-level record
 */

/** A search state from a query string. @param {string} search location.search @returns {ProniSearchState} */
export const parseSearch = (search) => /** @type {ProniSearchState} */ (/** @type {unknown} */ (parseState(FIELDS, search)));

/** The query string of a search ('' or '?…'), defaults left out. @param {ProniSearchState} s */
export const searchQuery = (s) => serializeState(FIELDS, /** @type {Record<string, string | string[]>} */ (/** @type {unknown} */ (s)));

/**
 * The address of the search page for a state: /proni and its query.
 * @param {ProniSearchState} s
 */
export const searchPath = (s) => `/proni${searchQuery(s)}`;

/**
 * A year as a date input's value: the From box takes the first day of the year, the To box the
 * last (the app reads only the year back). '' for no year.
 * @param {string} year @param {'from' | 'to'} side
 */
export function yearToDateInput(year, side) {
  if (!/^\d{1,4}$/.test(year)) return '';
  return `${year.padStart(4, '0')}-${side === 'from' ? '01-01' : '12-31'}`;
}
