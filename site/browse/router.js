// Browse's router: init, the page-wide listeners, the route parser and the renderer of the view on
// screen, the addresses it shows, and the server-paged tables of the Elections and Maps lists; moved
// verbatim from browse.js (refactor R8c, 5 Dec 2026).
import { settle } from './state-machines.js';
import { escapeHtml } from '../pkg/core/src/html.js';
import { statisticOfSourceSlug } from '../pkg/core/src/statistic-source-slug.mjs';
import { slugify } from '../pkg/core/src/format.js';
import { PAGE_TYPE_IDS, PAGE_TYPES } from '../pkg/ui/src/page-types.mjs';
import { listCsvAddress, listPage } from './browse-api.js';
import { changeList, LIST_VIEWS, listAddressParams, listApiQuery, parseListAddress, searchRoute } from './list-view.js';
import { listControlsHtml, listPagerHtml, listTableHtml } from './list-render.js';
import {
  announce, DATA_ROOT, els, ENTITY_CONFIG, inSection, LIST_PAGE_SIZE, pageLifetime, PATH_ROUTE_TYPES,
  pathRouteParts, present, sectionTypes, state,
} from './context.js';
import {
  bindObjectArrayControls, closeContributorModal, closeInlineEditor, contributorLoginUrl,
  handleContributorAction, refreshAuth, renderContributorPanel, submitContributorForm,
} from './contributor.js';
import { loadIndex, loadJson } from './data.js';
import { renderDetail } from './detail.js';
import { loadElectionRecord } from './elections.js';
import { renderEntityRoute } from './entity.js';
import { sectionName, setDocumentHead } from './head.js';
import { FILTER_FIELDS_ID } from './filter-panel.js';
import { announceList, filterPanelOpen, LIST_FILTERS, LIST_SORTS, renderList } from './lists.js';
import { handleFeatureLoadMore, renderFeatureGroups } from './maps.js';
import { loadListTotals, renderPortalLanding, setHero, setPortalHero } from './portal.js';
import { initPrintedLabels } from './printed-labels.js';
import { renderProniRoute, scheduleProniSearch } from './proni.js';
import {
  changeSearchKind, changeSearchSection, closeSuggestions, fillSearchKinds, moveSuggestion, openSuggestion, renderSearchPage, searchBoxSearches, showSuggestions,
  submitSearchBox, SUGGEST_DELAY_MS, suggestActive, suggestBox, suggestions,
} from './search.js';
import { D1_INDEXES, fetchIndexRecord, RECORD_NOT_FOUND, renderServerList } from './server-list.js';
import { escapeAttr, findItem, formatDate, formatNumber, normalizeArray } from './util.js';
import { renderDivisionRoute } from './votes.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').EntityConfig} EntityConfig
 */
/**
 * @template {Event} [E=Event]
 * @typedef {import('./browse-types.js').ElementEvent<E>} ElementEvent
 */

export async function init() {
  markHome(parseRoute().isHome);
  state.manifest = await loadJson(`${DATA_ROOT}/index.json`);
  fillSearchKinds();
  bindEvents();
  initPrintedLabels();
  renderContributorPanel();
  renderGroups();
  applyRoute();
  loadListTotals();
  // Who is signed in is asked after the page has rendered, not before: the two requests took
  // about 340 ms on every first load. A contributor's record page is drawn again with their
  // tools once the answer arrives.
  refreshAuth().then(() => {
    if (state.auth?.allowed && state.currentDetail) renderCurrent();
  });
  window.addEventListener('hashchange', applyRoute, { signal: pageLifetime.signal });
  // Back and Forward between the entries navigateTo pushes change the path, not only the hash,
  // and browsers fire no hashchange for that; popstate always fires. applyRoute ignores a
  // repeat of the address it last rendered, so the two events never render twice.
  window.addEventListener('popstate', applyRoute, { signal: pageLifetime.signal });
  watchRecordLinks();
}

/** @type {string | null} */
let lastRoutedAddress = null;
// Counts navigations, so a render can tell whether a newer one has begun since it started.
let routeNavigation = 0;

// Every navigation, search or filter change starts a new render. A render that finishes after
// a newer one has started must not write: a slow record opened just before the reader moved
// on used to land on top of the new view (the address said Elections, the page showed a map).
// Each async render takes the counter on entry and returns after any await if it has moved.
export let renderSeq = 0;

function bindEvents() {
  // A quarter-second pause before searching, as the PRONI box already did: each key used to
  // send its own /_api request (seven for "Paisley") or re-render 200 cards.
  /** @type {number | null} */
  let searchTimer = null;
  els.search?.addEventListener('input', () => {
    clearTimeout(/** @type {number | undefined} clearTimeout ignores null as it does undefined */ (searchTimer));
    // On the index page, the search page and a record the box searches everything: suggestions
    // as the reader types, the search page on Enter (Browse review B2-B4). On a list it filters it.
    if (searchBoxSearches()) {
      const q = els.search.value.trim();
      searchTimer = setTimeout(() => { showSuggestions(q); }, SUGGEST_DELAY_MS);
      return;
    }
    searchTimer = setTimeout(() => {
      state.query = els.search.value.trim();
      // On the PRONI page the sidebar box searches PRONI, the only search that page has; it
      // used to re-render the page and move the cursor into the PRONI box after one letter.
      if (!state.isHome && state.activeType === 'proni' && !state.activeId) {
        const box = /** @type {HTMLInputElement | null} */ (document.getElementById('proni-search-input'));
        if (box) box.value = state.query;
        scheduleProniSearch(state.query);
        return;
      }
      if (tableList && tableList.type === state.activeType && !state.activeId) {
        changeTableList({ q: state.query });
        return;
      }
      state.listShown = LIST_PAGE_SIZE;   // T2-09: a new query starts at page one
      syncListAddress();
      renderCurrent();
    }, 250);
  });
  els.search?.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
    if (!searchBoxSearches()) return;
    const open = suggestions.state() === 'open';
    if (event.key === 'ArrowDown' && open) { event.preventDefault(); moveSuggestion(suggestActive + 1); }
    else if (event.key === 'ArrowUp' && open) { event.preventDefault(); moveSuggestion(suggestActive - 1); }
    else if (event.key === 'Escape' && open) { event.preventDefault(); closeSuggestions(); }
    else if (event.key === 'Enter') { event.preventDefault(); clearTimeout(/** @type {number | undefined} */ (searchTimer)); submitSearchBox(); }
  });
  // A suggestion is chosen with the pointer before the box loses focus (mousedown, not click).
  suggestBox?.addEventListener('mousedown', (event) => {
    const option = /** @type {Element | null} */ (event.target)?.closest?.('[role="option"]');
    if (!option) return;
    event.preventDefault();
    openSuggestion(String(option.getAttribute('data-suggest-href')));
  });
  els.searchKind?.addEventListener('change', changeSearchKind);
  els.search?.addEventListener('blur', () => { setTimeout(closeSuggestions, 150); });

  // Where the reader had scrolled to, per address, so Back returns them to the same card. Not
  // while a navigation is rendering: the page shrinks to "Loading" and the clamped position
  // would overwrite the one being restored.
  let scrollPending = false;
  window.addEventListener('scroll', () => {
    if (scrollPending || state.router.state() === 'routing') return;
    scrollPending = true;
    setTimeout(() => {
      scrollPending = false;
      if (state.router.state() === 'routing') return;
      try { sessionStorage.setItem(`browse-scroll:${currentAddress()}`, String(Math.round(window.scrollY))); } catch { /* storage blocked */ }
    }, 150);
  }, { passive: true, signal: pageLifetime.signal });

  document.addEventListener('click', (/** @type {MouseEvent} */ rawEvent) => { const event = /** @type {ElementEvent<MouseEvent>} */ (rawEvent);
    // A phone's "Filters" button: the state outlives the list being drawn again (filterPanelOpen).
    const filtersToggle = event.target.closest('[data-filters-toggle]');
    if (filtersToggle) {
      const open = state.filterPanel.to(state.filterPanel.state() === 'open' ? 'closed' : 'open') === 'open';
      filtersToggle.setAttribute('aria-expanded', String(open));
      document.getElementById(FILTER_FIELDS_ID)?.toggleAttribute('data-open', open);
      return;
    }

    // The Elections and Maps tables: a filter button or a page link changes the list in place
    // (no new history entry, as the other filters), a column heading sorts it.
    const listLink = event.target.closest('[data-list-link]');
    if (listLink && tableList && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      const href = String(listLink.getAttribute('href') || '');
      const params = new URLSearchParams(href.split('?')[1] || '');
      state.routeParams = params;
      history.replaceState(history.state, '', `${pathRouteParts() ? SHELL_PATH : location.pathname}${location.search}${href}`);
      lastRoutedAddress = currentAddress();
      const rel = listLink.getAttribute('rel');
      renderCurrent().then(() => {
        if (rel) { els.results.querySelector('.browse-list-table')?.scrollIntoView({ block: 'start' }); /** @type {HTMLElement | null} */ (els.results.querySelector(`[data-list-link][rel="${rel}"]`))?.focus({ preventScroll: true }); }
        else /** @type {HTMLElement | null} */ (els.results.querySelector('.cg-segmented [aria-current="true"]'))?.focus({ preventScroll: true });
      });
      return;
    }
    const sortColumn = event.target.closest('[data-list-sort-col]');
    if (sortColumn && tableList) {
      event.preventDefault();
      const sort = String(sortColumn.dataset['listSortCol']);
      changeTableList({ sort });
      return;
    }
    const tokenRemove = event.target.closest('[data-list-token-remove]');
    if (tokenRemove && tableList) {
      event.preventDefault();
      const spec = String(tokenRemove.getAttribute('data-list-token-remove') || '');
      if (spec === 'q') {
        if (els.search) els.search.value = '';
        changeTableList({ q: '' });
      } else if (spec === 'from') {
        changeTableList({ years: [null, tableList.address.to] });
      } else if (spec === 'to') {
        changeTableList({ years: [tableList.address.from, null] });
      } else if (spec.startsWith('filter:')) {
        changeTableList({ filter: [spec.slice('filter:'.length), ''] });
      }
      return;
    }

    if (event.target.closest('[data-list-clear]') && tableList) {
      event.preventDefault();
      const prevParams = new URLSearchParams(state.routeParams?.toString() || '');
      const prevSearch = els.search ? els.search.value : '';
      const prevHref = `${pathRouteParts() ? SHELL_PATH : location.pathname}${location.search}${location.hash}`;
      if (els.search) els.search.value = '';
      changeTableList({ clear: true });
      void import('/assets/ui/toast.js').then((mod) => {
        mod.showUndoToast({
          message: 'Filters cleared.',
          undoLabel: 'Undo',
          undoneMessage: 'Filters restored.',
          onUndo: () => {
            state.routeParams = prevParams;
            if (els.search) els.search.value = prevSearch;
            history.replaceState(history.state, '', prevHref);
            lastRoutedAddress = currentAddress();
            void renderCurrent();
          },
        });
      });
      return;
    }

    // Append the next page from D1. Separate from the in-memory path below because it
    // fetches rather than slicing an array that is already present.
    const serverMore = event.target.closest('[data-server-load-more]');
    if (serverMore) {
      event.preventDefault();
      serverMore.disabled = true;
      serverMore.textContent = 'Loading...';
      const before = cardCount();
      state.listShown += LIST_PAGE_SIZE;
      syncListAddress();
      renderServerList(state.serverList.type || state.activeType, { append: true }).then(() => focusCard(before));
      return;
    }

    // T2-09: append the next page of a section listing.
    const listMore = event.target.closest('[data-list-load-more]');
    if (listMore) {
      event.preventDefault();
      const before = cardCount();
      state.listShown += LIST_PAGE_SIZE;
      syncListAddress();
      // Re-render through the closure the listing registered, so this works for
      // every listing type without a switch on state.activeType.
      Promise.resolve(state.lastListRender?.()).then(() => focusCard(before));
      return;
    }

    if (event.target.closest('[data-browse-retry]')) {
      event.preventDefault();
      renderCurrent();
      return;
    }

    const loadMore = event.target.closest('[data-feature-load-more]');
    if (loadMore) {
      event.preventDefault();
      handleFeatureLoadMore(loadMore);
      return;
    }

    const descToggle = event.target.closest('[data-proni-desc-toggle]');
    if (descToggle) {
      event.preventDefault();
      const section = descToggle.closest('[data-proni-desc]');
      if (section) {
        const expanded = section.getAttribute('data-expanded') === 'true';
        section.setAttribute('data-expanded', String(!expanded));
        descToggle.setAttribute('aria-expanded', String(!expanded));
        descToggle.textContent = expanded ? 'Show more' : 'Show less';
      }
      return;
    }

    const link = event.target.closest('[data-browse-link]');
    if (link) {
      const href = present(link.getAttribute('href'), 'href');
      // A record link's href is its page (shareableRecordLinks): a modified or middle click opens
      // it in a new tab or window as the browser would, rather than in this one.
      if (!href.startsWith('#') && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
      event.preventDefault();
      const path = /^\/browse\/([^/?#]+)\/([^?#]+)(?:\?([^#]*))?$/.exec(href);
      navigateTo(path ? `#/${path[1]}/${path[2]}${path[3] ? `?${path[3]}` : ''}` : href.replace(/^.*#/, '#'));
      return;
    }

    const clearRegisterFilters = event.target.closest('[data-register-clear-filters]');
    if (clearRegisterFilters) {
      event.preventDefault();
      const prev = { ...state.registerInterestControls.filters };
      state.registerInterestControls.filters = {};
      rerenderList();
      void import('/assets/ui/toast.js').then((mod) => {
        mod.showUndoToast({
          message: 'Filters cleared.',
          undoLabel: 'Undo',
          undoneMessage: 'Filters restored.',
          onUndo: () => { state.registerInterestControls.filters = prev; rerenderList(); },
        });
      });
      return;
    }

    // A section of the catalogue, over the sources list or in its contents: filters in place, as the selects do.
    const sourceSection = event.target.closest('[data-source-section]');
    if (sourceSection && state.activeType === 'sources' && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      state.sourceFilters['section'] = sourceSection.dataset['sourceSection'] || '';
      rerenderList();
      return;
    }

    const clearSourceFilters = event.target.closest('[data-source-clear-filters]');
    if (clearSourceFilters) {
      event.preventDefault();
      const prev = { ...state.sourceFilters };
      for (const key of Object.keys(state.sourceFilters)) state.sourceFilters[key] = '';
      rerenderList();
      void import('/assets/ui/toast.js').then((mod) => {
        mod.showUndoToast({
          message: 'Catalogue filters cleared.',
          undoLabel: 'Undo',
          undoneMessage: 'Catalogue filters restored.',
          onUndo: () => {
            for (const [k, v] of Object.entries(prev)) state.sourceFilters[k] = v;
            rerenderList();
          },
        });
      });
      return;
    }

    const clearListFilters = event.target.closest('[data-list-clear-filters]');
    if (clearListFilters) {
      event.preventDefault();
      const activeType = state.activeType;
      const prev = { ...(state.listFilters[activeType] || {}) };
      state.listFilters[activeType] = {};
      rerenderList();
      void import('/assets/ui/toast.js').then((mod) => {
        mod.showUndoToast({
          message: 'Filters cleared.',
          undoLabel: 'Undo',
          undoneMessage: 'Filters restored.',
          onUndo: () => { state.listFilters[activeType] = prev; rerenderList(); },
        });
      });
      return;
    }

    const ballotLabels = event.target.closest('[data-ballot-labels]');
    if (ballotLabels) {
      event.preventDefault();
      state.ballotLabels.to(ballotLabelsShown() ? 'hidden' : 'shown');
      rerenderList();
      return;
    }

    const councilCommittees = event.target.closest('[data-council-committees]');
    if (councilCommittees) {
      event.preventDefault();
      state.councilCommittees.to(councilCommitteesShown() ? 'hidden' : 'shown');
      rerenderList();
      return;
    }

    const login = event.target.closest('[data-contributor-login]');
    if (login) {
      // The address may have changed since the link was drawn.
      login.setAttribute('href', contributorLoginUrl());
      return;
    }

    const contributorAction = event.target.closest('[data-contributor-action]');
    if (contributorAction) {
      event.preventDefault();
      handleContributorAction(contributorAction.dataset['contributorAction']);
      return;
    }

    if (event.target.closest('[data-contributor-close]')) {
      if (els.contributorEditor && state.contributorEditor.state() === 'shown') {
        closeInlineEditor();
        return;
      }
      closeContributorModal();
    }
  }, { signal: pageLifetime.signal });

  document.addEventListener('change', (/** @type {Event} */ rawEvent) => { const event = /** @type {ElementEvent} */ (rawEvent);
    const searchSection = event.target.closest('[data-search-section]');
    if (searchSection) {
      changeSearchSection(searchSection.value || '');
      return;
    }

    const sourceFilter = event.target.closest('[data-source-filter]');
    if (sourceFilter) {
      const key = sourceFilter.dataset['sourceFilter'];
      // Changing a facet invalidates the accumulated pages, so renderCurrent() re-requests
      // from offset 0 rather than appending to a list built under the old filter.
      if (key && key in state.sourceFilters) state.sourceFilters[key] = sourceFilter.value || '';
      rerenderList();
      return;
    }

    const listParam = event.target.closest('[data-list-param]');
    if (listParam && tableList) {
      changeTableList({ filter: [String(listParam.dataset['listParam']), listParam.value || ''] });
      return;
    }
    const listYear = event.target.closest('[data-list-year]');
    if (listYear && tableList) {
      const year = (/** @type {string} */ end) => {
        const box = /** @type {HTMLInputElement | null} */ (els.results.querySelector(`[data-list-year="${end}"]`));
        return /^\d{3,4}$/.test(box?.value.trim() || '') ? Number(box?.value) : null;
      };
      changeTableList({ years: [year('from'), year('to')] });
      return;
    }
    const listSize = event.target.closest('[data-list-size]');
    if (listSize && tableList) {
      changeTableList({ size: Number(listSize.value) });
      return;
    }

    const listSort = event.target.closest('[data-list-sort]');
    if (listSort) {
      state.listSort[state.activeType] = listSort.value || '';
      rerenderList();
      return;
    }

    const listFilter = event.target.closest('[data-list-filter]');
    if (listFilter) {
      const key = String(listFilter.dataset['listFilter']); // matched by [data-list-filter], so a string
      const filters = { ...(state.listFilters[state.activeType] || {}) };
      if (listFilter.value) filters[key] = listFilter.value;
      else delete filters[key];
      state.listFilters[state.activeType] = filters;
      rerenderList();
      return;
    }

    const registerSort = event.target.closest('[data-register-sort]');
    if (registerSort) {
      state.registerInterestControls.sortKey = registerSort.value || 'date';
      rerenderList();
      return;
    }

    const registerDirection = event.target.closest('[data-register-direction]');
    if (registerDirection) {
      state.registerInterestControls.sortDir = registerDirection.value === 'asc' ? 'asc' : 'desc';
      rerenderList();
      return;
    }

    const filter = event.target.closest('[data-register-filter]');
    if (!filter) return;
    const key = filter.dataset['registerFilter'];
    if (!key) return;
    const value = filter.value || '';
    if (value) {
      state.registerInterestControls.filters[key] = value;
    } else {
      delete state.registerInterestControls.filters[key];
    }
    rerenderList();
  }, { signal: pageLifetime.signal });

  els.contributorForm?.addEventListener('submit', submitContributorForm);
  // Bound once, here, for the lifetime of the page. See bindObjectArrayControls.
  if (els.contributorForm) bindObjectArrayControls();
}

function applyRoute() {
  // An old or hand-written #/<type>/<slug> address of a record with a page of its own becomes
  // that page's path, in place (no reload, no extra history entry): a shared /browse/#/... link
  // keeps working, and what the reader then copies is the address that previews as the record.
  // Since phase 2 the record's page is the server's, so the address is loaded rather than rendered here.
  if (RECORD_LINK.test(location.hash)) {
    const next = addressForRoute(location.hash);
    if (next.split('?')[0] !== location.pathname) {
      location.replace(next);
      return;
    }
    history.replaceState(history.state, '', next);
  }
  // Leaving a path-style record page through an in-app #/ link: show the address as the
  // ordinary /browse/#/... one, so it does not read as the record it left. Same document, no
  // reload; Back still returns to the record, whose path then routes again.
  if (pathRouteParts() && /^#\//.test(location.hash)) {
    history.replaceState(history.state, '', `${SHELL_PATH}${location.hash}`);
  }
  const address = currentAddress();
  if (address === lastRoutedAddress) return;
  const firstRoute = lastRoutedAddress === null;
  lastRoutedAddress = address;
  const route = parseRoute();
  // The index page asked with words (/browse/?q=, #/?q=) is the search page for them, at its own
  // address, so a search can be shared, bookmarked and returned to (Browse review B3).
  const homeQuery = route.isHome ? String(route.params.get('q') || '').trim() : '';
  if (homeQuery) {
    history.replaceState(history.state, '', `${location.pathname}${searchRoute({ q: homeQuery, type: '', page: 1 })}`);
    lastRoutedAddress = null;
    applyRoute();
    return;
  }
  closeSuggestions();
  state.isHome = route.isHome;
  state.activeType = route.type;
  state.activeId = route.id;
  state.selectedFeatureMap = route.params.get('map');
  state.routeParams = route.params;
  if (route.params.has('q')) {
    state.query = String(route.params.get('q')).trim(); // has('q'), so a string
    if (els.search) els.search.value = state.query;
  }
  // A list's depth, sort and filters come from its address, so Back, a reload or a shared
  // link shows the same list (T2-09: without a depth in the address, page one).
  state.listShown = Math.max(LIST_PAGE_SIZE, Math.min(5000, Number(route.params.get('shown')) || LIST_PAGE_SIZE));
  if (!route.id) readListControls(route.type, route.params);
  settle(state.filterPanel, 'closed');
  labelSearchBox();
  renderGroups();
  // Only the latest navigation moves the router: an earlier render that finishes or fails
  // after a newer one began is stale.
  const navigation = ++routeNavigation;
  state.router.to('routing');
  renderCurrent().then(
    () => { if (navigation === routeNavigation) afterRouteRender(address, { firstRoute, isList: !route.id && !route.isHome }); },
    (error) => { if (navigation === routeNavigation) state.router.to('failed'); console.error(error); }
  );
}

/**
 * The sidebar box says what it searches: everything on the index page and on a record, the list
 * on a list ("Filter elections…"); it used to say "Search maps, elections, people…" while it
 * filtered one section (Browse review B2).
 */
function labelSearchBox() {
  if (!els.search) return;
  const config = ENTITY_CONFIG[state.activeType];
  const listing = !state.isHome && !state.activeId && config && state.activeType !== 'proni';
  const text = listing ? `Filter ${config.label.toLowerCase()}…` : 'Search maps, elections, people…';
  els.search.placeholder = text;
  els.search.setAttribute('aria-label', listing ? `Filter ${config.label.toLowerCase()}` : 'Search all of Browse');
  // The Kind select is for the search of everything; a list has its own filters.
  const kind = els.searchKind?.closest('label');
  if (kind) kind.hidden = !searchBoxSearches();
  if (els.searchKind && state.activeType !== 'search') els.searchKind.value = '';
}

/** Whether the parties list shows the ballot-paper labels. */
export function ballotLabelsShown() {
  return state.ballotLabels.state() === 'shown';
}

/** Whether the offices list shows the councils' committees. */
export function councilCommitteesShown() {
  return state.councilCommittees.state() === 'shown';
}

function currentAddress() {
  return `${location.pathname}${location.search}${location.hash}`;
}

/** Sort and filters of the two server-side lists, from ?sort, ?dir and ?f.<facet> in the address. @param {string} type @param {URLSearchParams} params */
function readListControls(type, params) {
  if (LIST_FILTERS[type]) {
    /** @type {Record<string, string>} */
    const filters = {};
    for (const filter of LIST_FILTERS[type]) {
      const value = params.get(`f.${filter.key}`);
      if (value) filters[filter.key] = value;
    }
    state.listFilters[type] = filters;
  }
  if (type === 'parties') settle(state.ballotLabels, params.get('labels') === '1' ? 'shown' : 'hidden');
  if (type === 'offices') settle(state.councilCommittees, params.get('committees') === '1' ? 'shown' : 'hidden');
  if (LIST_SORTS[type]) {
    const sort = params.get('sort') || '';
    state.listSort[type] = LIST_SORTS[type].some((option) => option.key === sort) ? sort : '';
  }
  if (type === 'sources') {
    state.sourceFilters = /** @type {typeof state.sourceFilters} */ (Object.fromEntries(Object.keys(state.sourceFilters).map((key) => [key, params.get(`f.${key}`) || ''])));
  }
  if (type === 'register-interests') {
    /** @type {Record<string, string>} */
    const filters = {};
    for (const [key, value] of params) if (key.startsWith('f.') && value) filters[key.slice(2)] = value;
    state.registerInterestControls = {
      ...state.registerInterestControls,
      sortKey: params.get('sort') || 'date',
      sortDir: params.get('dir') === 'asc' ? 'asc' : 'desc',
      filters
    };
  }
}

/**
 * Write the current list's search, depth, sort and filters into the address without a new
 * history entry, so the list can be bookmarked, shared, reloaded or returned to with Back.
 */
export function syncListAddress() {
  if (state.isHome || state.activeId || pathRouteParts() || !ENTITY_CONFIG[state.activeType]) return;
  const params = new URLSearchParams();
  if (state.query) params.set('q', state.query);
  if (state.listShown > LIST_PAGE_SIZE) params.set('shown', String(state.listShown));
  if (state.activeType === 'sources') {
    for (const [key, value] of Object.entries(state.sourceFilters)) if (value) params.set(`f.${key}`, value);
  }
  for (const [key, value] of Object.entries(state.listFilters[state.activeType] || {})) if (value) params.set(`f.${key}`, value);
  if (state.activeType === 'parties' && ballotLabelsShown()) params.set('labels', '1');
  if (state.activeType === 'offices' && councilCommitteesShown()) params.set('committees', '1');
  if (LIST_SORTS[state.activeType] && state.listSort[state.activeType]) params.set('sort', /** @type {string} */ (state.listSort[state.activeType]));
  if (state.activeType === 'register-interests') {
    const controls = state.registerInterestControls;
    if (controls.sortKey && controls.sortKey !== 'date') params.set('sort', controls.sortKey);
    if (controls.sortDir === 'asc') params.set('dir', 'asc');
    for (const [key, value] of Object.entries(controls.filters)) if (value) params.set(`f.${key}`, value);
  }
  const query = params.toString();
  const hash = `#/${state.activeType}${query ? `?${query}` : ''}`;
  if (location.hash === hash) return;
  history.replaceState(history.state, '', `${location.pathname}${location.search}${hash}`);
  lastRoutedAddress = currentAddress();
}

/**
 * After a navigation: a list returns to where the reader left it; anything else starts at the
 * top with focus on its heading, so keyboard and screen-reader users land on the new page
 * rather than on <body> half-way down the old one. The first page load leaves focus alone.
 * @param {string} address
 * @param {{ firstRoute: boolean, isList: boolean }} options
 */
function afterRouteRender(address, { firstRoute, isList }) {
  if (address !== lastRoutedAddress && address !== currentAddress()) return;
  state.router.to('rendered');
  let saved = null;
  try { saved = sessionStorage.getItem(`browse-scroll:${currentAddress()}`); } catch { /* storage blocked */ }
  window.scrollTo(0, isList && saved !== null ? Number(saved) || 0 : 0);
  if (firstRoute) return;
  const heading = els.hero.querySelector('h1') || els.results.querySelector('h1, h2');
  if (heading) {
    heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
  }
}

/** Re-render a list after a filter or sort change: page one, address updated, focus kept. */
async function rerenderList() {
  state.listShown = LIST_PAGE_SIZE;
  syncListAddress();
  const key = focusKeyFor(document.activeElement);
  await renderCurrent();
  const target = key ? /** @type {HTMLElement | null} */ (document.querySelector(key)) : null;
  (target || firstFilterControl())?.focus({ preventScroll: true });
}

/** The first of a list's controls on screen (on a phone its "Filters" button): where Clear leaves the focus. */
function firstFilterControl() {
  const controls = /** @type {NodeListOf<HTMLElement>} */ (els.results.querySelectorAll('.browse-controls button, .browse-controls select'));
  return [...controls].find((control) => control.offsetParent !== null);
}

/** @param {Element | null} element */
function focusKeyFor(element) {
  for (const attr of ['data-source-filter', 'data-source-section', 'data-register-filter', 'data-register-sort', 'data-register-direction', 'data-list-filter', 'data-list-sort', 'data-ballot-labels']) {
    if (element?.hasAttribute?.(attr)) return `[${attr}="${CSS.escape(/** @type {string} it has the attribute */ (element.getAttribute(attr)))}"]`;
  }
  return null;
}

function cardCount() {
  return els.results.querySelectorAll('.browse-card').length;
}

/** After "Show more", move focus to the first card that was added. @param {number} index */
function focusCard(index) {
  const card = els.results.querySelectorAll('.browse-card')[index];
  /** @type {HTMLElement | null} */ (card?.querySelector('a, button'))?.focus({ preventScroll: true });
}
// The shell this document was loaded as (/browse/, /records/, /catalogue/): where a list or the
// landing view opened from a record's path goes. A record's path is always served the /browse/ shell.
const SHELL_PATH = pathRouteParts() ? '/browse/' : location.pathname;

/**
 * The address the app shows for a #/... route: a record of a type with its own page is that
 * page's path (with the route's query, e.g. ?graph=1); anything else stays a hash on this shell
 * (/browse/, /records/, /catalogue/), or on /browse/ when the page is a record's path.
 * @param {string} route  '#/persons/gerry-adams-27771', '#/elections?q=1946', '#/'
 * @returns {string}
 */
function addressForRoute(route) {
  const raw = String(route || '').replace(/^.*?#\/?/, '');
  const [routePath, query = ''] = /** @type {[string, string?]} */ (raw.split('?'));
  const parts = routePath.split('/').filter(Boolean);
  const type = parts[0] === 'people' ? 'persons' : parts[0];
  if (type && parts.length > 1 && PATH_ROUTE_TYPES.has(type)) {
    let id = parts.slice(1).join('/');
    try { id = decodeURIComponent(id); } catch { /* keep it as written */ }
    return recordAddress(type, id, query);
  }
  return `${pathRouteParts() ? SHELL_PATH : `${location.pathname}${location.search}`}#/${raw}`;
}

/**
 * Draw the search page again for a changed filter: its address in place of this one, as a list's
 * filters do, and the focus left on the control.
 * @param {string} route  '#/search?...' @param {string} control  a selector of the control
 */
export async function changeSearch(route, control) {
  state.routeParams = new URLSearchParams(route.split('?')[1] || '');
  history.replaceState(history.state, '', addressForRoute(route));
  lastRoutedAddress = currentAddress();
  await renderCurrent();
  /** @type {HTMLElement | null} */ (document.querySelector(control))?.focus({ preventScroll: true });
}

/** Whether an address is a record's own page. @param {string} address */
function isRecordPath(address) {
  const match = /^\/browse\/([^/?#]+)\/[^?#]/.exec(address);
  return Boolean(match && PATH_ROUTE_TYPES.has(/** @type {string} */ (match[1])));
}

/** A record's own page: /browse/<type>/<slug>[?query]. @param {string} type @param {string} slug @param {string} [query] */
function recordAddress(type, slug, query = '') {
  return `/browse/${type}/${encodeURIComponent(slug)}${query ? `?${query}` : ''}`;
}

/**
 * Go to an in-app route as a new history entry (or in place of this one), showing it at the
 * address addressForRoute gives, and render it. pushState fires neither hashchange nor popstate,
 * so the route is applied here; applyRoute ignores an address it has already rendered.
 * @param {string} route
 * @param {{ replace?: boolean }} [options]
 */
export function navigateTo(route, { replace = false } = {}) {
  const next = addressForRoute(route);
  // A record's page is rendered by the server (Browse review phase 2): go there, unless it is the
  // page already shown (whose shell is this app, when server rendering is off).
  if (isRecordPath(next) && next.split('?')[0] !== location.pathname) {
    if (replace) location.replace(next);
    else location.assign(next);
    return;
  }
  if (next !== currentAddress()) {
    if (replace) history.replaceState(history.state, '', next);
    else history.pushState(null, '', next);
  }
  applyRoute();
}

// In-app record links are written as #/<type>/<slug> all over this file; the ones whose type has
// a page get that page's path as their href, so "Copy link address", a middle-click and a new tab
// give the shareable address too. A click is still handled in the app (the click handler).
const RECORD_LINK = new RegExp(`^#/(?:people|${PAGE_TYPE_IDS.join('|')})/.`);
// The page types Browse has no list of its own for (constituencies, bodies, publishers, places): their
// records are server-rendered pages with a server-rendered list (/browse/<type>/), reached from search.
export const ENTITY_TYPES = PAGE_TYPES.filter((type) => type.entity);
/** @param {ParentNode} root */
function shareableRecordLinks(root) {
  for (const link of /** @type {NodeListOf<HTMLAnchorElement>} */ (root.querySelectorAll('a[data-browse-link][href^="#/"]'))) {
    const href = link.getAttribute('href') || '';
    // A record with a page gets its path; on a record's own path page every other in-app link gets
    // the shell's path too, so it does not read /browse/persons/<slug>#/divisions/... when copied
    // or opened in a new tab (Browse review H1).
    if (RECORD_LINK.test(href) || pathRouteParts()) link.setAttribute('href', addressForRoute(href));
  }
}

function watchRecordLinks() {
  shareableRecordLinks(document);
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        const element = /** @type {Element} */ (node);
        if (element.matches('a[data-browse-link]')) shareableRecordLinks(/** @type {ParentNode} */ (element.parentNode || document));
        else shareableRecordLinks(element);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
}

function parseRoute() {
  const pathParts = pathRouteParts();
  // On a path-style page the path is the route until an in-app link sets a #/ hash; a plain
  // fragment such as the skip link's #main-content is not a route there.
  const useHash = !pathParts || /^#\//.test(location.hash);
  const rawHash = useHash ? location.hash.replace(/^#\/?/, '') : '';
  // A list keeps its search, depth, sort and filters after a ? inside the hash (syncListAddress).
  const [hashPath, hashQuery = ''] = /** @type {[string, string?]} */ (rawHash.split('?'));
  const hash = decodeURIComponent(hashPath);
  const parts = useHash ? hash.split('/').filter(Boolean) : pathParts;
  const params = new URLSearchParams(location.search);
  for (const [key, value] of new URLSearchParams(hashQuery)) params.set(key, value);
  // The fallback type is the first one this section owns, not always 'maps' -- on
  // /catalogue/ that would land the reader in a section the page does not show.
  const fallback = sectionTypes()[0] || 'maps';
  // The search page's own ?type= is the kind of record it shows, not the route's type.
  if (parts[0] === 'search') return { isHome: false, type: 'search', id: null, params };
  const hasExplicitType = params.has('type') || parts.length > 0;
  if (!hasExplicitType) {
    return { isHome: true, type: fallback, id: null, params };
  }
  let type = params.get('type') || parts[0] || fallback;
  let id = params.get('id') || parts[1] || null;
  if (type === 'people') type = 'persons';
  if (type === 'entities') return { isHome: false, type, id, params };
  if (type === 'divisions') return { isHome: false, type, id: parts.slice(1).join('/') || params.get('id') || null, params };
  // A deep link to the other layer still resolves rather than 404ing, so shared URLs keep
  // working; only the directory and the default view are scoped.
  if (!ENTITY_CONFIG[type]) type = fallback;
  // A retired election or source slug is not resolved here: the API answers it with a 301 to the
  // current one, and renderCurrent then shows the record's own address (adoptRecordAddress).
  return { isHome: false, type, id, params };
}

/** The index page lays its search box over its directory rather than beside it (browse.css). @param {boolean} isHome */
const markHome = (isHome) => { document.documentElement.toggleAttribute('data-browse-home', isHome); };

export function renderGroups() {
  const counts = state.manifest?.counts || {};
  // The index page is the sections' own directory (portal.js), so it has no second list of them.
  markHome(state.isHome);
  els.groups.hidden = state.isHome;
  els.groups.innerHTML = (state.manifest?.groups || []).filter((group) => inSection(group.id)).map((group) => {
    const count = countForGroup(group.id, counts);
    const active = !state.isHome && group.id === state.activeType ? ' browse-group-link--active' : '';
    return `
      <a href="#/${group.id}" class="browse-group-link${active}" data-browse-link${active ? ' aria-current="page"' : ''}>
        <span class="browse-group-link__name">${escapeHtml(group.label)}</span>
        <span class="browse-count">${formatNumber(count)}</span>
      </a>
    `;
  }).join('');
  // On a phone the sections are one scrolling row: bring the current one into view.
  const active = /** @type {HTMLElement | null} */ (els.groups.querySelector('.browse-group-link--active'));
  if (active && els.groups.scrollWidth > els.groups.clientWidth) els.groups.scrollLeft = Math.max(0, active.offsetLeft - 16);
}

/** @param {string} id @param {Record<string, number>} counts */
function countForGroup(id, counts) {
  if (state.listTotals && Object.hasOwn(state.listTotals, id)) return state.listTotals[id] || 0;
  if (id === 'features') return counts['featureGroups'] || counts['features'] || 0;
  return counts[id] || 0;
}

async function renderCurrent() {
  const token = ++renderSeq;
  // T2-09: the depth of a listing (state.listShown) is set by applyRoute from the address and
  // reset to page one by every search, filter or sort change, not here: a re-render from
  // Back must keep the depth the reader had reached.
  state.lastListRender = null;
  if (state.isHome) {
    state.currentDetail = null;
    setPortalHero();
    renderPortalLanding();
    return;
  }
  if (state.activeType === 'entities') {
    await renderEntityRoute(state.activeId);
    return;
  }
  if (state.activeType === 'proni') {
    await renderProniRoute(state.activeId);
    return;
  }
  if (state.activeType === 'divisions') {
    await renderDivisionRoute(state.activeId);
    return;
  }
  if (state.activeType === 'search') {
    state.currentDetail = null;
    await renderSearchPage();
    return;
  }
  const config = /** @type {EntityConfig} */ (ENTITY_CONFIG[state.activeType]);
  state.currentDetail = null;
  // While a record loads, its page keeps the title it arrived with (the server writes the
  // record's own): the list's head in between made the tab read "Persons – Browse" and back
  // (Browse review H3).
  if (state.activeId) {
    els.hero.innerHTML = `<p class="browse-kicker">${escapeHtml(config.singular)}</p><h1 class="browse-title">Loading…</h1>`;
  } else setHero(config, null);
  // The Elections and Maps lists are tables paged by the server (/_api/lists): no index is read.
  if (!state.activeId && LIST_VIEWS[state.activeType]) {
    await renderTableList(state.activeType);
    return;
  }
  els.results.innerHTML = '<div class="browse-loading">Loading browse data...</div>';

  // A DEEP LINK TO ONE RECORD SHOULD NOT COST THE WHOLE INDEX.
  //
  // findItem() searches an in-memory list, so opening #/sources/<slug> used to require
  // loadIndex() first -- 51 MB across nine shards to read one record. persons and
  // register-interests had the same shape for the same reason: each was sharded only
  // because a single file breached Cloudflare Pages' 25 MB per-file limit.
  //
  // Those three now live in D1, so ask for the one record. Falls through to the index if
  // the endpoint is unavailable, so a Functions outage degrades rather than breaks -- and
  // the fallback is deliberately second, because it is the slow path.
  if (state.activeId && D1_INDEXES.has(state.activeType)) {
    const item = await fetchIndexRecord(state.activeType, state.activeId);
    if (token !== renderSeq) return;
    // A stale or mistyped link used to fall through to the whole list (24,772 people) with no
    // word that the record was missing.
    if (item === RECORD_NOT_FOUND) {
      // A census statistic's old source page is its one page now.
      const statistic = state.activeType === 'sources' ? statisticOfSourceSlug(state.activeId) : null;
      if (statistic) { location.replace(`/browse/maps/${encodeURIComponent(statistic)}`); return; }
      renderNotFound(config, state.activeId);
      return;
    }
    if (item) {
      // Reached by an old address (a source merged into another, a retired election's source):
      // the address becomes the record's own, so a copied link is the current one.
      adoptRecordAddress(state.activeType, item);
      await renderDetail(state.activeType, item);
      return;
    }
  }

  // LIST VIEW FROM D1 for the three large indexes. Everything below this point still
  // works from a loaded index, which is correct for the small ones: maps, elections,
  // parties and features are a reasonable download and the client filters them locally.
  if (D1_INDEXES.has(state.activeType)) {
    await renderServerList(state.activeType);
    return;
  }

  // An election or one constituency's result opens from its own file: elections.json (54 MB,
  // every contest) is only needed for the list.
  if (state.activeId && state.activeType === 'elections') {
    const record = await loadElectionRecord(state.activeId);
    if (token !== renderSeq) return;
    // A retired council round of several by-elections (13 Dec 2026): the list of them, as the
    // Browse page Function sends /browse/elections/<that slug>.
    if (record && typeof record === 'object' && 'movedToList' in record) {
      location.replace(`/browse/${record['movedToList']}`);
      return;
    }
    if (record === RECORD_NOT_FOUND) {
      renderNotFound(config, state.activeId);
      return;
    }
    if (!record) {
      renderLoadFailed(config);
      return;
    }
    // A retired slug: the API answered with a 301 to the current one (followed by fetch).
    adoptRecordAddress('elections', record);
    await renderDetail('elections', record);
    return;
  }

  // A small index read whole (maps, features, parties, offices): a list, or the record found in it.
  let data;
  try {
    data = await loadIndex(state.activeType);
  } catch (error) {
    if (token !== renderSeq) return;
    console.warn(`Browse ${state.activeType} could not be loaded.`, error);
    renderLoadFailed(config);
    return;
  }
  if (token !== renderSeq) return;
  if (state.activeType === 'features') {
    await renderFeatureGroups(data);
    return;
  }
  if (state.activeId) {
    const item = findItem(data.items || [], state.activeId);
    if (!item) {
      renderNotFound(config, state.activeId);
      return;
    }
    // Reached by an old address (a party label folded into its party, #/parties/uup-farmer):
    // the address becomes the record's own, as the D1 indexes do above.
    adoptRecordAddress(state.activeType, item);
    await renderDetail(state.activeType, item);
    return;
  }
  renderList(state.activeType, data.items || []);
}

/**
 * Whether a record opened at `asked` lives at another slug now, so the address should become its
 * own. An election or source the server found under another slug was asked for by a retired one
 * (packages/core/src/election-slug-aliases.js: the API answers it with a 301, which fetch
 * follows) or by its key; any other record, by an old address it lists in previousSlugs.
 * @param {string} type
 * @param {string | null} asked
 * @param {BrowseItem} item
 */
function recordMovedFrom(type, asked, item) {
  const current = String(item?.['slug'] || '');
  let wanted = String(asked || '');
  try { wanted = decodeURIComponent(wanted); } catch { /* keep it as written */ }
  wanted = wanted.toLowerCase();
  if (!current || !wanted || current.toLowerCase() === wanted) return false;
  if (type === 'elections' || type === 'sources') return true;
  return normalizeArray(item['previousSlugs']).some((slug) => String(slug).toLowerCase() === wanted);
}

/**
 * Show the record's own address in place of the old one it was reached by (no new history entry),
 * keeping the address's query.
 * @param {string} type
 * @param {BrowseItem} item
 */
function adoptRecordAddress(type, item) {
  if (!recordMovedFrom(type, state.activeId, item)) return;
  const query = pathRouteParts() ? location.search : (location.hash.split('?')[1] ? `?${location.hash.split('?')[1]}` : '');
  state.activeId = String(item['slug']);
  history.replaceState(history.state, '', addressForRoute(`#/${type}/${encodeURIComponent(state.activeId)}${query}`));
  lastRoutedAddress = currentAddress();
}

/** A record that does not exist: say so, link back to its list, and offer a search for the slug. @param {EntityConfig} config @param {string | null} id */
export function renderNotFound(config, id) {
  const words = decodeURIComponent(String(id || '')).replace(/[-_]+/g, ' ').replace(/\b\d{3,}\b/g, '').replace(/\s+/g, ' ').trim();
  els.hero.innerHTML = `
    <p class="browse-kicker">${escapeHtml(sectionName())}</p>
    <h1 class="browse-title" tabindex="-1">${escapeHtml(config.singular)} not found</h1>
  `;
  els.results.innerHTML = `
    <div class="browse-empty">
      <p>No ${escapeHtml(config.singular.toLowerCase())} has the address “${escapeHtml(String(id || ''))}”. The link may be out of date.</p>
      <p><a href="#/${escapeAttr(state.activeType)}" data-browse-link>All ${escapeHtml(config.label.toLowerCase())}</a>${words ? ` · <a href="#/${escapeAttr(state.activeType)}?q=${encodeURIComponent(words)}" data-browse-link>Search for “${escapeHtml(words)}”</a>` : ''}</p>
    </div>`;
  setDocumentHead({ title: `${config.singular} not found – Civgraph` });
  announce(`${config.singular} not found.`);
}

/**
 * A list or record whose data could not be loaded (after one retry): say so and offer to try
 * again, rather than download a whole index in its place (Browse review B1).
 * @param {EntityConfig} config
 */
export function renderLoadFailed(config) {
  els.results.innerHTML = `
    <div class="browse-empty" role="status">
      <p>${escapeHtml(config.label)} could not be loaded just now.</p>
      <p><button type="button" class="browse-btn" data-browse-retry>Try again</button></p>
    </div>`;
  announce(`${config.label} could not be loaded.`);
}

// ---- Phase 1: one search, its typeahead, and the server-paged lists (Browse review, 28 Nov 2026)

/** The formatters the list and search renderers write with. @type {import('./list-render.js').Formats} */
export const FORMATS = { number: (n) => formatNumber(n), date: (d) => formatDate(d) };

/**
 * The view on screen's lifetime (R8): each navigation aborts the last view's requests, so a slow
 * answer for a page the reader has left changes nothing.
 */
let viewLifetime = new AbortController();
export function newViewSignal() {
  viewLifetime.abort();
  viewLifetime = new AbortController();
  return viewLifetime.signal;
}

/** The list on screen (renderTableList), for its controls. @type {{ type: string, address: import('./list-view.js').ListAddress } | null} */
let tableList = null;

/**
 * The Elections or Maps list as a table, a page at a time from /_api/lists (Browse review E1-E3):
 * sortable columns, the catalogue's Where buttons, filters whose counts follow the other filters,
 * a year range, rows a page and the list as CSV.
 * @param {string} type
 */
async function renderTableList(type) {
  const token = renderSeq;
  const signal = newViewSignal();
  const config = /** @type {EntityConfig} */ (ENTITY_CONFIG[type]);
  const address = parseListAddress(type, state.routeParams || new URLSearchParams(), slugify);
  state.query = address.q;
  if (els.search && document.activeElement !== els.search) els.search.value = address.q;
  tableList = { type, address };
  showListAddress(type, address);
  if (!els.results.querySelector('.browse-list-table')) els.results.innerHTML = '<div class="browse-loading">Loading browse data...</div>';
  const query = listApiQuery(type, address);
  /** @type {import('./browse-api.js').ListAnswer} */
  let answer;
  try {
    answer = await listPage(query, signal);
  } catch (error) {
    if (token !== renderSeq || signal.aborted) return;
    console.warn(`Browse ${type} list could not be loaded.`, error);
    renderLoadFailed(config);
    return;
  }
  if (token !== renderSeq) return;
  els.results.innerHTML = `
    ${listControlsHtml(type, address, answer, FORMATS, filterPanelOpen())}
    ${listTableHtml(type, address, answer, FORMATS)}
    ${listPagerHtml(type, address, answer, FORMATS, listCsvAddress(query))}`;
  state.lastListRender = () => renderTableList(type);
  announceList(config, answer.total);
}

/**
 * Show a list's state in the address without a new history entry (filters, sort and page are
 * kept for Back, a reload and a shared link, as the other lists do).
 * @param {string} type @param {import('./list-view.js').ListAddress} address
 */
function showListAddress(type, address) {
  const query = listAddressParams(type, address).toString();
  const hash = `#/${type}${query ? `?${query}` : ''}`;
  if (location.hash === hash) return;
  history.replaceState(history.state, '', `${pathRouteParts() ? SHELL_PATH : location.pathname}${location.search}${hash}`);
  lastRoutedAddress = currentAddress();
}

/**
 * Apply one change to the list on screen and draw it again (no new history entry).
 * @param {Parameters<typeof changeList>[2]} change
 */
function changeTableList(change) {
  if (!tableList) return;
  const next = changeList(tableList.type, tableList.address, change);
  const query = listAddressParams(tableList.type, next).toString();
  state.routeParams = new URLSearchParams(query);
  state.query = next.q;
  history.replaceState(history.state, '', `${pathRouteParts() ? SHELL_PATH : location.pathname}${location.search}#/${tableList.type}${query ? `?${query}` : ''}`);
  lastRoutedAddress = currentAddress();
  // The control that made the change keeps the focus once the list is drawn again.
  const active = document.activeElement;
  const key = ['data-list-param', 'data-list-year', 'data-list-size', 'data-list-sort-col']
    .map((name) => (active?.hasAttribute?.(name) ? `[${name}="${CSS.escape(String(active.getAttribute(name)))}"]` : ''))
    .find(Boolean);
  const cleared = active?.hasAttribute?.('data-list-clear');
  renderCurrent().then(() => {
    const target = key ? /** @type {HTMLElement | null} */ (els.results.querySelector(key)) : cleared ? firstFilterControl() : null;
    target?.focus({ preventScroll: true });
  });
}
