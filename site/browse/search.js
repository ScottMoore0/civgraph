// Browse's search page and the search box's typeahead; moved verbatim from browse.js (refactor R8c, 5
// Dec 2026).
import { settle, SUGGESTIONS } from './state-machines.js';
import { escapeHtml } from '../pkg/core/src/html.js';
import { SOURCE_KINDS } from '../pkg/core/src/browse-groups.mjs';
import { findRecords, suggestRecords } from './browse-api.js';
import { parseSearchAddress, searchKindOf, searchKindValue, searchRoute, suggestionGroups } from './list-view.js';
import { foundRecordHtml, searchKindOptions, searchTabsHtml, suggestionsHtml } from './list-render.js';
import { searchHasSections, searchSectionHtml } from './sections-view.js';
import { loadSections } from './server-list.js';
import { announce, els, ENTITY_CONFIG, sectionTypes, state } from './context.js';
import { sectionName, setDocumentHead } from './head.js';
import { fetchProniSearch, PRONI_SEARCH_LIMIT, proniResultRow } from './proni.js';
import { changeSearch, ENTITY_TYPES, FORMATS, navigateTo, newViewSignal, renderLoadFailed, renderSeq } from './router.js';
import { countText, escapeAttr, formatNumber, normalizeArray } from './util.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').EntityConfig} EntityConfig
 */

// How long the typeahead waits after a key before it asks (Browse review C.5: about 150 ms).
export const SUGGEST_DELAY_MS = 150;
/** How many suggestions a search limited to one kind shows. */
const SUGGESTIONS_OF_A_KIND = 8;

/** What a kind of record is called on the search page and in the typeahead. @param {string} type */
function kindLabel(type) {
  return ENTITY_CONFIG[type]?.singular || ENTITY_TYPES.find((t) => t.id === type)?.singular || type;
}

/** The types the search page offers, in the site's order. */
function searchTypes() {
  return [
    ...sectionTypes().map((type) => ({ type, label: /** @type {EntityConfig} */ (ENTITY_CONFIG[type]).label })),
    ...ENTITY_TYPES.map((type) => ({ type: type.id, label: /** @type {string} */ (type.crumb) })),
  ];
}

const SEARCH_PAGE_SIZE = 20;

/**
 * The search page (#/search?q=&type=&page=): every record type found at once by /_api/find, with a
 * tab a type and the counts of each, and PRONI's archive catalogue as its own tab (Browse review
 * B1-B4: the index page used to run nine searches, five of them by downloading whole indexes).
 */
export async function renderSearchPage() {
  const token = renderSeq;
  const signal = newViewSignal();
  const search = parseSearchAddress(state.routeParams || new URLSearchParams());
  state.query = search.q;
  if (els.search && document.activeElement !== els.search) els.search.value = search.q;
  if (els.searchKind) els.searchKind.value = searchKindValue(search);
  els.hero.innerHTML = `
    <h1 class="browse-title">${search.q ? `Search: “${escapeHtml(search.q)}”` : 'Search'}</h1>`;
  setDocumentHead({ title: `${search.q ? `${search.q} – ` : ''}Search – ${sectionName()} – Civgraph` });
  if (search.q.replace(/\s+/g, '').length < 2) {
    els.results.innerHTML = '<p class="browse-empty">Type at least two letters in the search box.</p>';
    return;
  }
  els.results.innerHTML = '<div class="browse-loading">Searching…</div>';
  if (search.type === 'proni') {
    /** @type {BrowseItem | null} */
    let data = null;
    try { data = await fetchProniSearch(search.q, PRONI_SEARCH_LIMIT); } catch { data = null; }
    if (token !== renderSeq) return;
    const counts = await findRecords({ q: search.q, limit: 1 }, signal).then((a) => a.counts, () => ({}));
    if (token !== renderSeq) return;
    const rows = normalizeArray(data?.['results']);
    els.results.innerHTML = `
      ${searchTabsHtml(search.q, 'proni', counts, searchTypes(), FORMATS, searchRoute)}
      ${data ? (rows.length ? `<ul class="proni-child-list">${rows.map((r) => proniResultRow(/** @type {BrowseItem} */ (r))).join('')}</ul>
        <p class="browse-supporting-note">The first ${formatNumber(rows.length)} matches in PRONI's catalogue. <a href="#/proni" data-browse-link>Search PRONI records</a> to see them all.</p>`
        : '<p class="browse-empty">No PRONI records match.</p>') : '<p class="browse-empty">PRONI records could not be searched just now.</p>'}`;
    announce(`PRONI records: ${formatNumber(rows.length)} shown for ${search.q}.`);
    return;
  }
  /** @type {import('./browse-api.js').FindAnswer} */
  let answer;
  try {
    answer = await findRecords({ q: search.q, type: search.type, section: search.section || '', kind: search.kind || '', limit: SEARCH_PAGE_SIZE, offset: (search.page - 1) * SEARCH_PAGE_SIZE }, signal);
  } catch (error) {
    if (token !== renderSeq || signal.aborted) return;
    console.warn('Browse search failed.', error);
    renderLoadFailed({ label: 'Search', singular: 'Search', index: '', detailDir: null, layer: 'data' });
    return;
  }
  const sections = searchHasSections(search.type) ? await loadSections() : null;
  if (token !== renderSeq) return;
  const pages = Math.max(1, Math.ceil(answer.total / SEARCH_PAGE_SIZE));
  const pageLink = (/** @type {number} */ page, /** @type {string} */ rel, /** @type {string} */ text) => `<a href="${escapeAttr(searchRoute({ ...search, page }))}" rel="${rel}" data-browse-link>${escapeHtml(text)}</a>`;
  const status = answer.total
    ? `${formatNumber((search.page - 1) * SEARCH_PAGE_SIZE + 1)}–${formatNumber(Math.min(answer.total, search.page * SEARCH_PAGE_SIZE))} of ${countText(answer.total, 'record')}`
    : `No records match “${search.q}”${search.type ? ` among the ${kindLabel(search.type).toLowerCase()} records` : ''}.`;
  els.results.innerHTML = `
    ${searchTabsHtml(search.q, search.type, answer.counts, searchTypes(), FORMATS, searchRoute, search.section)}
    ${searchSectionHtml(sections, search.type, search.section || '')}
    ${answer.items.length ? `<ol class="browse-results-list" start="${(search.page - 1) * SEARCH_PAGE_SIZE + 1}">${answer.items.map((item) => foundRecordHtml(item, kindLabel(item.type), FORMATS)).join('')}</ol>` : ''}
    <nav class="cg-pager" aria-label="Pages of results">
      <p class="cg-pager__status" role="status">${escapeHtml(status)}</p>
      <p class="cg-pager__links">${search.page > 1 ? pageLink(search.page - 1, 'prev', 'Previous') : ''} ${search.page < pages ? pageLink(search.page + 1, 'next', 'Next') : ''}</p>
    </nav>
    ${!search.type ? `<p class="browse-supporting-note">PRONI's archive catalogue is searched on its own: <a href="${escapeAttr(searchRoute({ q: search.q, type: 'proni', page: 1 }))}" data-browse-link>search PRONI records for “${escapeHtml(search.q)}”</a>.</p>` : ''}`;
  announce(answer.total ? `${countText(answer.total, 'record')} found for ${search.q}.` : `Nothing found for ${search.q}.`);
}

// ---- The typeahead on the sidebar box (index page, search page, records): suggestions after two
// letters, grouped by kind; arrows move, Enter opens (or searches), Escape closes.

/** @type {HTMLElement | null} */
export const suggestBox = document.getElementById('browseSuggest');
let suggestRun = new AbortController();
export let suggestActive = -1;
/** Whether the typeahead is open (state-machines.js SUGGESTIONS). */
export const suggestions = SUGGESTIONS.start();

/** Whether the box searches everything here (not filtering a list). */
export function searchBoxSearches() {
  return state.isHome || Boolean(state.activeId) || ['search', 'entities', 'divisions'].includes(state.activeType);
}

export function closeSuggestions() {
  suggestRun.abort();
  suggestActive = -1;
  if (!suggestBox) return;
  settle(suggestions, 'closed');
  suggestBox.hidden = true;
  suggestBox.innerHTML = '';
  els.search?.setAttribute('aria-expanded', 'false');
  els.search?.removeAttribute('aria-activedescendant');
}

/** What the box's Kind select is set to: a type of record and, for sources, their kind. */
const chosenKind = () => searchKindOf(els.searchKind?.value || '');

/** Fill the box's Kind select (Phelim Birch's request; owner approval, 23 Dec 2026). */
export function fillSearchKinds() {
  if (els.searchKind) els.searchKind.innerHTML = searchKindOptions(searchTypes(), SOURCE_KINDS);
}

/**
 * The Kind select's change: on the search page the same words among the kind chosen, and the
 * section with them where that kind has sections. Elsewhere the next suggestions and Enter follow it:
 * the box is not in use, so nothing opens under it.
 */
export function changeSearchKind() {
  const q = els.search?.value.trim() || '';
  if (state.activeType !== 'search') { closeSuggestions(); return; }
  const { section = '' } = parseSearchAddress(state.routeParams || new URLSearchParams());
  changeSearch(searchRoute({ q: q || state.query, ...chosenKind(), section, page: 1 }), '#browseSearchKind');
}

/** The Section select's change: the same search in the section chosen. @param {string} section */
export function changeSearchSection(section) {
  const search = parseSearchAddress(state.routeParams || new URLSearchParams());
  changeSearch(searchRoute({ ...search, section, page: 1 }), '[data-search-section]');
}

/** @param {string} q */
export async function showSuggestions(q) {
  suggestRun.abort();
  suggestRun = new AbortController();
  const { signal } = suggestRun;
  if (!suggestBox || q.replace(/\s+/g, '').length < 2) { closeSuggestions(); return; }
  const kind = chosenKind();
  /** @type {import('./browse-api.js').FindAnswer} */
  let answer;
  try {
    // PRONI's catalogue has no suggestions: its search is its own.
    answer = kind.type === 'proni' ? { q, total: 0, counts: {}, limit: 0, offset: 0, items: [] }
      : kind.type ? await findRecords({ q, ...kind, limit: SUGGESTIONS_OF_A_KIND }, signal) : await suggestRecords(q, signal);
  } catch {
    if (!signal.aborted) closeSuggestions();
    return;
  }
  if (signal.aborted || els.search?.value.trim() !== q) return;
  suggestActive = -1;
  suggestBox.innerHTML = suggestionsHtml(q, suggestionGroups(answer.items, kind.type ? { perType: SUGGESTIONS_OF_A_KIND } : {}), kindLabel, FORMATS, searchRoute({ q, ...kind, page: 1 }));
  settle(suggestions, 'open');
  suggestBox.hidden = false;
  els.search?.setAttribute('aria-expanded', 'true');
}

/** @param {number} index */
export function moveSuggestion(index) {
  if (!suggestBox) return;
  const options = [...suggestBox.querySelectorAll('[role="option"]')];
  if (!options.length) return;
  suggestActive = (index + options.length) % options.length;
  options.forEach((option, i) => option.setAttribute('aria-selected', String(i === suggestActive)));
  const active = /** @type {HTMLElement} */ (options[suggestActive]);
  els.search?.setAttribute('aria-activedescendant', active.id);
  active.scrollIntoView({ block: 'nearest' });
}

/** @param {string} href */
export function openSuggestion(href) {
  closeSuggestions();
  navigateTo(href);
}

/** The box's Enter: the chosen suggestion, else the search page for its words. */
export function submitSearchBox() {
  const q = els.search?.value.trim() || '';
  const chosen = suggestActive >= 0 ? suggestBox?.querySelectorAll('[role="option"]')[suggestActive] : null;
  if (chosen) { openSuggestion(String(chosen.getAttribute('data-suggest-href'))); return; }
  if (q.replace(/\s+/g, '').length < 2) return;
  openSuggestion(searchRoute({ q, ...chosenKind(), page: 1 }));
}
