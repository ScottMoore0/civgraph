/**
 * Browse's Elections and Maps lists as tables, paged by the server (/_api/lists; Browse review
 * phase 1, 28 Nov 2026): what each list filters, sorts and shows, and the one function each way
 * between a list's address (#/elections?scope=...&page=2) and its state (rule R8), and from the
 * state to the API's parameters. Pure, so the browse-list-view unit test holds it; browse.js draws.
 *
 * An address written before (?f.body=Dáil Éireann, ?f.decade=1990s, ?f.results=elections,
 * ?f.category=Townlands, ?shown=400) still opens the list it named.
 */
import { searchHasSections } from './sections-view.js';

/**
 * A filter of a list: its parameter, its label, and how it is drawn (chips: the catalogue's
 * Where buttons; select: a list of options with counts). `fallback` is its value when the address
 * gives none (the Elections list shows elections, not their 22,500 results, unless asked); `all`
 * the value that asks for every row.
 * @typedef {{ param: string, label: string, control: 'chips' | 'select', fallback?: string, all?: string, allLabel?: string }} ListFilterSpec
 */
/**
 * A column of a list's table: its label, the sort it sets (if any), and whether it is a number.
 * @typedef {{ key: string, label: string, sort?: string, numeric?: boolean }} ListColumn
 */
/**
 * @typedef {{ filters: ListFilterSpec[], columns: ListColumn[], noun: [string, string] }} ListViewSpec
 */

/** @type {Readonly<Record<string, ListViewSpec>>} */
export const LIST_VIEWS = Object.freeze({
  elections: {
    filters: [
      { param: 'scope', label: 'Where', control: 'chips' },
      { param: 'group', label: 'Group', control: 'select' },
      { param: 'body', label: 'Body', control: 'select' },
      { param: 'kind', label: 'Type', control: 'select' },
      { param: 'show', label: 'Show', control: 'select', fallback: 'election', all: 'all', allLabel: 'Elections and their results' },
    ],
    columns: [
      { key: 'date', label: 'Date', sort: 'date' },
      { key: 'title', label: 'Election', sort: 'title' },
      { key: 'body', label: 'Body', sort: 'body' },
      { key: 'scope', label: 'Where' },
      { key: 'size', label: 'Constituencies', numeric: true },
      { key: 'map', label: 'Map' },
    ],
    noun: ['election', 'elections'],
  },
  maps: {
    filters: [
      { param: 'scope', label: 'Where', control: 'chips' },
      { param: 'group', label: 'Shelf', control: 'select' },
      { param: 'category', label: 'Category', control: 'select' },
      { param: 'provider', label: 'Publisher', control: 'select' },
      { param: 'show', label: 'Show', control: 'select' },
    ],
    columns: [
      { key: 'title', label: 'Map', sort: 'title' },
      { key: 'years', label: 'Years', sort: 'date' },
      { key: 'category', label: 'Category', sort: 'category' },
      { key: 'provider', label: 'Publisher' },
      { key: 'map', label: 'Map' },
    ],
    noun: ['map', 'maps'],
  },
});

/** Rows a page may show, the first the default. */
export const PAGE_SIZES = Object.freeze([50, 100, 200]);

/**
 * A list's state: its words, its filters (one value each), its year range, sort and page.
 * @typedef {{ q: string, filters: Record<string, string>, from: number | null, to: number | null,
 *   sort: string, dir: '' | 'asc' | 'desc', page: number, size: number }} ListAddress
 */

/** @param {string | null} v */
const yearOf = (v) => (/^\d{3,4}$/.test(String(v ?? '').trim()) ? Number(v) : null);

/**
 * A list's state from its address's parameters.
 * @param {string} type  'elections' | 'maps'
 * @param {URLSearchParams} params
 * @param {(text: string) => string} slugify  the site's slug of a body's name (an old ?f.body= gives its name)
 * @returns {ListAddress}
 */
export function parseListAddress(type, params, slugify) {
  const view = LIST_VIEWS[type];
  /** @type {Record<string, string>} */
  const filters = {};
  for (const filter of view?.filters || []) {
    const value = (params.get(filter.param) || '').trim();
    if (value) filters[filter.param] = value;
  }
  // The addresses of the lists read whole (before 28 Nov 2026).
  if (type === 'elections') {
    const body = (params.get('f.body') || '').trim();
    if (body && !filters['body']) filters['body'] = slugify(body);
    const kind = (params.get('f.kind') || '').trim();
    if (kind && !filters['kind']) filters['kind'] = kind;
    const results = params.get('f.results');
    if (results && !filters['show']) filters['show'] = results === 'results' ? 'result' : results === 'elections' ? 'election' : 'all';
    // An old address without f.results listed elections and their results together.
    if (!results && !filters['show'] && [...params.keys()].some((key) => key.startsWith('f.'))) filters['show'] = 'all';
  }
  if (type === 'maps') {
    const category = (params.get('f.category') || '').trim();
    if (category && !filters['category']) filters['category'] = category;
  }
  let from = yearOf(params.get('from'));
  let to = yearOf(params.get('to'));
  const decade = /^(\d{3})0s$/.exec(params.get('f.decade') || '');
  if (decade && from === null && to === null) {
    from = Number(decade[1]) * 10;
    to = from + 9;
  }
  if (from !== null && to !== null && from > to) [from, to] = [to, from];
  const sort = view?.columns.some((column) => column.sort === params.get('sort')) ? String(params.get('sort')) : '';
  const dir = params.get('dir') === 'asc' || params.get('dir') === 'desc' ? /** @type {'asc' | 'desc'} */ (params.get('dir')) : '';
  const size = PAGE_SIZES.includes(Number(params.get('size'))) ? Number(params.get('size')) : /** @type {number} */ (PAGE_SIZES[0]);
  // ?shown=400 (the old "Show more" depth) opens the page that holds its last row.
  const shown = Number(params.get('shown')) || 0;
  const page = Math.max(1, Math.floor(Number(params.get('page')) || (shown ? Math.ceil(shown / size) : 1)));
  return { q: (params.get('q') || '').trim(), filters, from, to, sort, dir, page, size };
}

/**
 * A list's address parameters for its state: only what differs from the list's defaults, in a
 * fixed order, so one list has one address.
 * @param {string} type
 * @param {ListAddress} address
 * @returns {URLSearchParams}
 */
export function listAddressParams(type, address) {
  const params = new URLSearchParams();
  if (address.q) params.set('q', address.q);
  for (const filter of LIST_VIEWS[type]?.filters || []) {
    const value = address.filters[filter.param];
    if (value && value !== filter.fallback) params.set(filter.param, value);
  }
  if (address.from !== null) params.set('from', String(address.from));
  if (address.to !== null) params.set('to', String(address.to));
  if (address.sort) params.set('sort', address.sort);
  if (address.dir) params.set('dir', address.dir);
  if (address.size !== PAGE_SIZES[0]) params.set('size', String(address.size));
  if (address.page > 1) params.set('page', String(address.page));
  return params;
}

/**
 * The /_api/lists parameters of a list's state: its page, with the facets.
 * @param {string} type
 * @param {ListAddress} address
 * @returns {URLSearchParams}
 */
export function listApiQuery(type, address) {
  const params = new URLSearchParams({ type });
  if (address.q) params.set('q', address.q);
  for (const filter of LIST_VIEWS[type]?.filters || []) {
    const value = address.filters[filter.param] || filter.fallback || '';
    if (value && value !== filter.all) params.set(filter.param, value);
  }
  if (address.from !== null) params.set('from', String(address.from));
  if (address.to !== null) params.set('to', String(address.to));
  if (address.sort) params.set('sort', address.sort);
  if (address.dir) params.set('dir', address.dir);
  params.set('limit', String(address.size));
  params.set('offset', String((address.page - 1) * address.size));
  params.set('facets', '1');
  return params;
}

/**
 * The state after one change: a filter set or cleared, a sort, a page; any change but a page
 * goes back to page 1, and a sort on the column already sorted turns its direction.
 * @param {string} type
 * @param {ListAddress} address
 * @param {{ filter?: [string, string], years?: [number | null, number | null], sort?: string, page?: number, size?: number, q?: string, clear?: boolean }} change
 * @returns {ListAddress}
 */
export function changeList(type, address, change) {
  const next = { ...address, filters: { ...address.filters }, page: 1 };
  if (change.clear) {
    next.filters = {};
    next.from = null;
    next.to = null;
    next.q = '';
  }
  if (change.filter) {
    const [param, value] = change.filter;
    if (value) next.filters[param] = value;
    else delete next.filters[param];
  }
  if (change.years) [next.from, next.to] = change.years;
  if (change.q !== undefined) next.q = change.q;
  if (change.size) next.size = PAGE_SIZES.includes(change.size) ? change.size : next.size;
  if (change.sort !== undefined) {
    const column = LIST_VIEWS[type]?.columns.find((c) => c.sort === change.sort);
    if (change.sort === address.sort && column) {
      next.dir = (address.dir || defaultDir(change.sort)) === 'asc' ? 'desc' : 'asc';
    } else {
      next.sort = column ? change.sort : '';
      next.dir = '';
    }
  }
  if (change.page) next.page = Math.max(1, change.page);
  return next;
}

/**
 * The direction a sort starts in: newest first for dates, A to Z for names.
 * @param {string} sort
 * @returns {'asc' | 'desc'}
 */
export function defaultDir(sort) {
  return sort === 'date' ? 'desc' : 'asc';
}

/**
 * "Showing 51–100 of 2,737 elections"
 * @param {number} page @param {number} size @param {number} total @param {[string, string]} noun
 * @param {(n: number) => string} format
 */
export function pageStatus(page, size, total, noun, format = String) {
  if (!total) return `No ${noun[1]}`;
  const first = (page - 1) * size + 1;
  const last = Math.min(total, page * size);
  return `Showing ${format(first)}–${format(last)} of ${format(total)} ${total === 1 ? noun[0] : noun[1]}`;
}

/**
 * How many filters are set beyond the list's defaults (the "Clear filters" button's count).
 * @param {string} type
 * @param {ListAddress} address
 */
export function activeFilterCount(type, address) {
  const set = (LIST_VIEWS[type]?.filters || []).filter((f) => address.filters[f.param] && address.filters[f.param] !== f.fallback).length;
  return set + (address.from !== null || address.to !== null ? 1 : 0) + (address.q ? 1 : 0);
}

/**
 * A search: its words, the type of record it is limited to ('' for every type), the kind of source
 * (books, tables, sources) where that type is sources, the section of the catalogue, and the page.
 * @typedef {{ q: string, type: string, kind?: string, section?: string, page: number }} SearchAddress
 */

/**
 * The search page's state (#/search?q=...&type=sources&kind=books&section=statistics&page=2) and back.
 * @param {URLSearchParams} params
 * @returns {SearchAddress}
 */
export function parseSearchAddress(params) {
  const type = (params.get('type') || '').trim();
  const kind = type === 'sources' ? (params.get('kind') || '').trim() : '';
  const section = searchHasSections(type) ? (params.get('section') || '').trim() : '';
  return { q: (params.get('q') || '').trim(), type, ...(kind ? { kind } : {}), ...(section ? { section } : {}), page: Math.max(1, Math.floor(Number(params.get('page')) || 1)) };
}

/** What the search box's Kind select holds for a search: its type, with the kind of source after a '/'. @param {{ type: string, kind?: string }} search */
export const searchKindValue = ({ type, kind }) => (kind ? `${type}/${kind}` : type);
/** The type and kind of a value of that select. @param {string} value @returns {{ type: string, kind: string }} */
export function searchKindOf(value) {
  const [type = '', kind = ''] = value.split('/');
  return { type, kind };
}

/**
 * A search's route. A kind of source and a section are left out where the type has none.
 * @param {SearchAddress} search
 * @returns {string} the route, '#/search?...'
 */
export function searchRoute({ q, type, kind, section, page }) {
  const params = new URLSearchParams({ q });
  if (type) params.set('type', type);
  if (kind && type === 'sources') params.set('kind', kind);
  if (section && searchHasSections(type)) params.set('section', section);
  if (page > 1) params.set('page', String(page));
  return `#/search?${params}`;
}

/**
 * The typeahead's groups: the found records grouped by type in the order their types first come,
 * at most `perType` of a type and `max` in all.
 * @template {{ type: string }} R
 * @param {R[]} items
 * @param {{ perType?: number, max?: number }} [options]
 * @returns {{ type: string, items: R[] }[]}
 */
export function suggestionGroups(items, { perType = 3, max = 8 } = {}) {
  /** @type {Map<string, R[]>} */
  const byType = new Map();
  let shown = 0;
  for (const item of items) {
    if (shown >= max) break;
    const list = byType.get(item.type) || [];
    if (list.length >= perType) continue;
    list.push(item);
    byType.set(item.type, list);
    shown += 1;
  }
  return [...byType].map(([type, list]) => ({ type, items: list }));
}

/**
 * The Browse address of a list the API answered with (/_api/lists?type=elections&..., where an
 * old record address now answers: a retired council round, 13 Dec 2026), else null.
 * @param {string | null | undefined} url
 * @returns {string | null}
 */
export function listAddressOfApiUrl(url) {
  const [pathPart = '', query = ''] = String(url || '').replace(/^[a-z][\w+.-]*:\/\/[^/]+/i, '').split('#')[0]?.split('?') ?? [];
  if (!/\/(?:_api|api\/v1)\/lists\/?$/.test(pathPart)) return null;
  const params = new URLSearchParams(query);
  const type = params.get('type') || '';
  if (!LIST_VIEWS[type]) return null;
  params.delete('type');
  return `#/${type}?${params.toString().replace(/\+/g, '%20')}`;
}
