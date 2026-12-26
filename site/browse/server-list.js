// Browse's lists paged from D1 (/_api index answers): records, pages, facets, the list as CSV; moved
// verbatim from browse.js (refactor R8c, 5 Dec 2026).
import { catalogueSections, PARTY_NAMES_URL, indexFacetsUrl, indexUrl, recordUrl } from './browse-api.js';
import { els, ENTITY_CONFIG, LIST_PAGE_SIZE, state } from './context.js';
import { loadJson, loadJsonRetry } from './data.js';
import {
  announceList, listCountText, listSortOption, loadPersonFacets, PERSON_SORTS_BEFORE_APPLIED, renderCard,
  renderListFilterControls, renderSourceControls,
} from './lists.js';
import { renderRegisterInterestControls } from './register-interests.js';
import { renderLoadFailed, renderSeq, syncListAddress } from './router.js';
import { sourceDirectoryHtml, withoutOldCategory } from './sections-view.js';
import { escapeAttr, formatNumber, normalizeArray } from './util.js';
/**
 * @typedef {import('./browse-types.js').EntityConfig} EntityConfig
 * @typedef {import('./browse-types.js').Json} Json
 * @typedef {import('./browse-types.js').PersonFacets} PersonFacets
 * @typedef {import('./browse-types.js').IndexPageRequest} IndexPageRequest
 */

// Browse indexes that have a D1 endpoint. The rest are still read as static files,
// which is correct: features, maps, elections and parties are small enough that a whole
// index is a reasonable download and the client filters it locally.
export const D1_INDEXES = new Set(['persons', 'sources', 'register-interests']);

/**
 * One record from D1, or null to fall back to the static index.
 *
 * Returns null on ANY failure -- a 404, a 500, an outage -- because the caller's fallback
 * is correct in all three cases. Distinguishing them here would only let the page fail
 * where it could instead be slow.
 */
// Returned by fetchIndexRecord when the API answers 404: the record does not exist, which is
// different from the API being unreachable (null), where the static index is the fallback.
export const RECORD_NOT_FOUND = Symbol('record not found');

/**
 * @param {string} type
 * @param {string} id
 */
export async function fetchIndexRecord(type, id) {
  try {
    const response = await fetch(recordUrl(type, id));
    if (response.status === 404) return RECORD_NOT_FOUND;
    if (!response.ok) return null;
    const payload = await response.json();
    return payload.record || null;
  } catch {
    return null;
  }
}

/**
 * One PAGE of an index, from D1.
 *
 * The list view used to load the whole index and filter, sort and slice it in the
 * browser. For sources that is 51 MB before the first card renders. The query, the
 * facet filters, the sort and the paging now all happen in SQL, so the client receives
 * only the page it is about to draw.
 *
 * Returns null on any failure, so the caller can fall back to the static index. That
 * fallback is what keeps a Functions outage slow rather than broken.
 * @param {string} type
 * @param {IndexPageRequest} request
 */
async function fetchIndexPage(type, request) {
  const params = indexPageParams(request);
  try {
    const payload = await loadJsonRetry(indexUrl(type, params));
    const items = payload[type] || payload.records || null;
    if (!Array.isArray(items)) return null;
    return { items, total: Number(payload.total) || 0, applied: payload.applied || null };
  } catch {
    return null;
  }
}

/**
 * A D1 list's request as /_api/<type> parameters.
 * @param {IndexPageRequest} request
 */
function indexPageParams({ query, sort, dir, filters, offset, limit }) {
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (sort) params.set('sort', sort);
  if (dir) params.set('dir', dir);
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  for (const [key, value] of Object.entries(filters || {})) {
    for (const one of Array.isArray(value) ? value : [value]) if (one) params.append(key, one);
  }
  return params;
}

/**
 * Facet dropdown options, precomputed at import and fetched once per type.
 * @param {string} type
 */
async function fetchIndexFacets(type) {
  if (state.serverFacets.has(type)) return state.serverFacets.get(type);
  /** @type {Record<string, Json>} */
  let facets = {};
  try {
    const response = await fetch(indexFacetsUrl(type));
    if (response.ok) facets = (await response.json()).facets || {};
  } catch { /* fall back to no options */ }
  state.serverFacets.set(type, facets);
  return facets;
}

/**
 * The catalogue's sections, asked once; without them (the request failed, or a database from before
 * them) the lists and the search work as they did, with no sections to choose.
 */
export async function loadSections() {
  try { state.sections ||= await catalogueSections(); } catch { /* no sections to choose */ }
  return state.sections;
}

/**
 * Render a listing from D1 rather than from a loaded index.
 *
 * Pages ACCUMULATE: "Show more" fetches the next page and appends, so the rendered list
 * only ever grows, which is what the existing renderListPage()/lastListRender() pair
 * already expects. `append` is false whenever the query, sort or filters change, because
 * those make the previously fetched pages meaningless.
 * @param {string} type
 * @param {{ append?: boolean }} [options]
 */
export async function renderServerList(type, { append = false } = {}) {
  const config = /** @type {EntityConfig} */ (ENTITY_CONFIG[type]);
  const isRegister = type === 'register-interests';
  const isSources = type === 'sources';
  const isPersons = type === 'persons';
  const controls = state.registerInterestControls;
  const token = renderSeq;
  if (!append) els.results.innerHTML = '<div class="browse-loading">Loading browse data...</div>';
  const personFacets = isPersons ? await loadPersonFacets() : null;
  const sections = isSources ? await loadSections() : null;
  if (token !== renderSeq) return;
  // An address with an old category (?f.category=Tables) becomes that of the group that took its place.
  if (sections) {
    const filters = withoutOldCategory(state.sourceFilters, sections.categories);
    if (filters !== state.sourceFilters) {
      state.sourceFilters = /** @type {typeof state.sourceFilters} */ (filters);
      syncListAddress();
    }
  }
  const personSort = isPersons ? listSortOption('persons') : null;
  const request = {
    query: state.query,
    sort: isRegister ? controls.sortKey : personSort?.key || '',
    dir: isRegister ? controls.sortDir : personSort?.dir || '',
    filters: isRegister ? controls.filters : isSources ? state.sourceFilters : isPersons ? personApiFilters(personFacets) : {},
    offset: append ? state.serverList.items.length : 0,
    limit: LIST_PAGE_SIZE,
  };

  let page = await fetchIndexPage(type, request);
  if (token !== renderSeq) return;
  // A People filter or sort the API did not apply -- it predates them, or its table has not
  // been re-imported with their columns -- would show the wrong list under the right heading.
  // The whole index is read and filtered here instead: slower, never wrong.
  if (page && isPersons && !personRequestHonoured(page.applied, request)) page = null;
  // Back to a list the reader had paged into: fetch the pages they had, 200 at a time.
  while (page && !append && page.items.length < Math.min(state.listShown, page.total)) {
    const next = await fetchIndexPage(type, { ...request, offset: page.items.length });
    if (token !== renderSeq) return;
    if (!next?.items?.length) break;
    page.items = [...page.items, ...next.items];
  }
  if (!page) {
    // The endpoint failed twice (fetchIndexPage asks once more). The whole static index is not
    // read in its place: it is tens of megabytes (Browse review B1).
    renderLoadFailed(config);
    return;
  }

  state.serverList = {
    type,
    items: append ? [...state.serverList.items, ...page.items] : page.items,
    total: page.total,
  };

  const items = state.serverList.items;
  const remaining = page.total - items.length;
  const more = remaining > 0
    ? `<div class="browse-load-more">
         <button type="button" class="browse-btn" data-server-load-more>
           Show ${formatNumber(Math.min(LIST_PAGE_SIZE, remaining))} more
         </button>
         <p class="browse-description">Showing ${formatNumber(items.length)} of ${formatNumber(page.total)}.</p>
       </div>`
    : '';

  const facets = (isRegister || isSources) ? await fetchIndexFacets(type) : null;
  if (token !== renderSeq) return;
  // page.total is the count AFTER filtering. The unfiltered total comes from the browse
  // manifest, so the summary can still read "120 of 40,327" rather than "120 of 120" --
  // which would hide the fact that a filter is doing anything.
  const unfiltered = (state.manifest?.counts || {})[type] || page.total;
  const status = listCountText(page.total, unfiltered);
  els.results.innerHTML = `
    ${isRegister ? renderRegisterInterestControls(null, status, facets) : ''}
    ${isSources ? renderSourceControls(status, facets, sections) : ''}
    ${isSources && !state.query && !Object.values(state.sourceFilters).some(Boolean) ? sourceDirectoryHtml(sections, formatNumber) : ''}
    ${isPersons ? renderListFilterControls('persons', null, status, personFacets?.facets || {}) : ''}
    <div class="browse-grid">${items.map((item) => renderCard(type, item, config)).join('')}</div>
    ${more}
    ${page.total ? `<p class="browse-list-download"><a class="browse-btn" href="${escapeAttr(indexCsvAddress(type, request))}" download>${page.total > INDEX_CSV_ROWS ? `Download this list (CSV, the first ${formatNumber(INDEX_CSV_ROWS)} rows)` : 'Download this list (CSV)'}</a></p>` : ''}
  `;
  state.lastListRender = () => renderServerList(type);
  announceList(config, page.total);
}

/** Most rows a D1 list's CSV holds (packages/api/src/handlers/_browse-index.js CSV_ROWS). */
const INDEX_CSV_ROWS = 5000;

/**
 * The address of a D1 list's whole filtered, sorted list as CSV (Browse review E3).
 * @param {string} type @param {IndexPageRequest} request
 */
function indexCsvAddress(type, request) {
  const params = indexPageParams(request);
  params.delete('limit');
  params.delete('offset');
  params.set('format', 'csv');
  return indexUrl(type, params);
}

/**
 * The People filters as /_api/persons parameters. A party is sent as its record's key
 * (persons-facets.json), so its people are those counted under it, whatever their labels say.
 * @param {PersonFacets | null} personFacets
 */
function personApiFilters(personFacets) {
  /** @type {Record<string, Json>} */
  const filters = {};
  for (const [key, value] of Object.entries(state.listFilters['persons'] || {})) {
    if (!value) continue;
    filters[key] = key === 'party' ? (personFacets?.partyNames?.get(value) || [value]) : value;
  }
  return filters;
}

/**
 * Whether a page from /_api/persons applied every filter and the sort it was asked for.
 * @param {Json} applied
 * @param {IndexPageRequest} request
 */
function personRequestHonoured(applied, request) {
  const asked = Object.keys(request.filters || {});
  const sort = request.sort || '';
  if (applied) {
    return asked.every((key) => normalizeArray(applied.filters).includes(key)) && (!sort || applied.sort === sort);
  }
  // persons-4, before `applied`: it sorted by name and by first or last year, and matched a
  // party only on its own (the search, other filters and sort were then ignored).
  if (!asked.length) return !sort || PERSON_SORTS_BEFORE_APPLIED.has(sort);
  return asked.length === 1 && asked[0] === 'party' && !sort && !request.query;
}

/**
 * Every name a party is known by, folded, to its slug (data/browse/party-names.json, about
 * 40 KB): party names in a person's elections, a contest's candidates and an election's party
 * table were plain text, though each party has a page.
 */
export async function loadPartyNames() {
  if (!state.partyNames) {
    state.partyNames = loadJson(PARTY_NAMES_URL).then((payload) => payload.items || {}).catch(() => ({}));
  }
  state.partyNames = await state.partyNames;
  return state.partyNames;
}
