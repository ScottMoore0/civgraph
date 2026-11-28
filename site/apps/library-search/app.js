/**
 * The Irish University Libraries Search (/libraries, /libraries/sources,
 * /libraries/<library>/<mms_id>): one search over the records within Civgraph's scope of several
 * Irish university libraries' catalogues (QUB, University of Galway, UL, DCU; owner, 28 Nov 2026),
 * one result per title with the libraries that hold it, and each library's record with its link to
 * that library's own catalogue.
 *
 * The behaviour is the search apps' shared module (packages/ui/search-app/controller.js: the
 * router, the paged results with endless scroll, the sort-direction and disclosure buttons, copying,
 * the export button), the same the Independent QUB Library Search runs. This file only wires this
 * app's config to it: the markup is views.js, the URL state url-state.js, the reads api.js, the
 * states state-machines.js, the fields config.js.
 */
import * as api from './api.js';
import { COPY_FLASH, RESULTS, VIEW } from './state-machines.js';
import { hasAdvanced, parseRoute, recordKey, searchPath, searchQuery, yearsInverted } from './url-state.js';
import {
  exportBarHtml, formatFilters, libraryFilters, recordMissing, recordPage, resultCard, resultsNav, setLibraries, setTagNames, sourcesPage,
  statsLine, statusLine, tagFilters,
} from './views.js';
import { ADVANCED, APP_NAME, BASE } from './config.js';
import {
  bindDisclosure, bindExport, bindSortDirection, copyText, createCopyFlash, createPagedResults, createRouter, onClicks, setSortDirection,
} from '../../pkg/ui/search-app/controller.js';

/** @typedef {import('./url-state.js').SearchState} SearchState */
/** @typedef {import('./api.js').StatsAnswer} StatsAnswer */
/** @typedef {import('./api.js').LibraryCount} LibraryCount */

// The page's HTML (index.html) holds every element looked up here.
const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const $input = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (document.getElementById(id));
const el = {
  viewSearch: $('viewSearch'), viewRecord: $('viewRecord'), viewSources: $('viewSources'), form: /** @type {HTMLFormElement} */ ($('searchForm')),
  q: $input('q'), clear: $('clearBtn'), advToggle: $('advToggle'), advanced: $('advanced'),
  libs: $('libraryFilters'), tags: $('tagFilters'), formats: $('formatFilters'), from: $input('from'), to: $input('to'), yearError: $('yearError'),
  clearFilters: $('clearFilters'), filtersToggle: $('filtersToggle'), filtersPanel: $('filtersPanel'),
  sort: /** @type {HTMLSelectElement} */ ($('sort')), dir: $('dirBtn'),
  stats: $('stats'), status: $('status'), results: $('results'), sentinel: $('sentinel'), exportBar: $('exportBar'),
};
const DIR_PARTS = { labelSel: '.qs-sortdir__label', arrowSel: '.qs-sortdir__arrow' };

// The app's lifetime: every listener, the scroll observer, the timers and the requests are released when it ends.
const life = new AbortController();
const { signal } = life;

const view = VIEW.start();
/** The search the page shows. @type {SearchState} */
let current = parseRoute(location.pathname, location.search).search;
/** The address of the results on the page, so a return from a record keeps them (and the scroll). @type {string | null} */
let loadedKey = null;
/** The loaded results' record keys ("<library>/<mms_id>"), in order (the record page's previous/next), and the search's count. @type {string[]} */
let keys = [];
/** @type {number | null} */
let total = null;
let searchScrollY = 0;
/** The record on the page (a jump-menu link fires popstate on the same record). @type {string | null} */
let shownRecord = null;
/** @type {AbortController | null} */
let recordRun = null;
/** The figures, once they arrive (the libraries and topics). @type {StatsAnswer | null} */
let figures = null;
/** The current search's per-library counts. @type {LibraryCount[]} */
let counts = [];

/* ============================== the form ============================== */

/** The search the form states. @returns {SearchState} */
function formState() {
  const ticked = (/** @type {HTMLElement} */ box, /** @type {string} */ name) => [...box.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => /** @type {HTMLInputElement} */ (i).value).sort();
  // Before the figures arrive the topic and library boxes are not drawn yet: keep the address's.
  const tags = el.tags.querySelector('input[name="tag"]') ? ticked(el.tags, 'tag') : current.tags;
  const libs = el.libs.querySelector('input[name="lib"]') ? ticked(el.libs, 'lib') : current.libs;
  /** @type {SearchState} */
  const s = {
    q: el.q.value.trim(), title: '', author: '', subject: '', notes: '', tags, libs,
    formats: /** @type {SearchState['formats']} */ (ticked(el.formats, 'format')),
    from: el.from.value.trim(), to: el.to.value.trim(),
    sort: /** @type {SearchState['sort']} */ (el.sort.value), dir: el.dir.dataset['dir'] === 'desc' ? 'desc' : 'asc',
  };
  for (const a of ADVANCED) s[/** @type {'title' | 'author' | 'subject' | 'notes'} */ (a.key)] = $input(`f-${a.key}`).value.trim();
  return s;
}

/** Draw the library tick boxes (with the current search's counts, once known). */
function drawLibraries() {
  if (figures) el.libs.innerHTML = libraryFilters(figures.libraries, current.libs, counts);
}

/** Put a search into the form. @param {SearchState} s */
function fillForm(s) {
  el.q.value = s.q; el.clear.hidden = !s.q;
  for (const a of ADVANCED) $input(`f-${a.key}`).value = s[/** @type {'title' | 'author' | 'subject' | 'notes'} */ (a.key)];
  if (hasAdvanced(s) && el.advanced.hidden) el.advToggle.click();
  el.from.value = s.from; el.to.value = s.to;
  el.sort.value = s.sort;
  setSortDirection(el.dir, s.dir, DIR_PARTS);
  /** @type {HTMLButtonElement} */ (el.dir).disabled = s.sort === 'relevance'; // relevance has one order
  for (const box of [...el.tags.querySelectorAll('input[name="tag"]'), ...el.formats.querySelectorAll('input[name="format"]'), ...el.libs.querySelectorAll('input[name="lib"]')]) {
    const input = /** @type {HTMLInputElement} */ (box);
    const chosen = input.name === 'tag' ? s.tags : input.name === 'lib' ? s.libs : /** @type {string[]} */ (s.formats);
    input.checked = chosen.includes(input.value);
  }
  const inverted = yearsInverted(s);
  el.yearError.textContent = inverted ? `From (${s.from}) is later than To (${s.to}).` : '';
  el.yearError.hidden = !inverted;
  el.from.setAttribute('aria-invalid', String(inverted));
  el.to.setAttribute('aria-invalid', String(inverted));
}

/* ============================== the figures ============================== */

el.formats.innerHTML = formatFilters(current.formats);
/** The figures: the libraries (names, credits, counts) and the topics. Never rejects: a failure is said on the page. */
const figuresReady = api.stats(signal).then((s) => {
  figures = s;
  setTagNames(s.tags);
  setLibraries(s.libraries);
  el.stats.innerHTML = statsLine(s);
  el.tags.innerHTML = tagFilters(s.tags, current.tags);
  drawLibraries();
  if (view.state() === 'sources') showSources(router.token());
}).catch(() => {
  if (signal.aborted) return;
  el.stats.textContent = 'The figures are not available.';
  el.tags.textContent = 'The topics are not available.';
  el.libs.textContent = 'The libraries are not available.';
});

/* ============================== results ============================== */

const paged = createPagedResults({
  machine: RESULTS.start(),
  sentinel: el.sentinel,
  // the cards name the libraries, so a page is drawn once the figures (which list them) are in too; both load at once
  fetchPage: async (offset, runSignal) => (await Promise.all([api.searchPage(current, offset, runSignal), figuresReady]))[0],
  render(page, first) {
    if (first) {
      el.results.innerHTML = '';
      keys = [];
      total = page.total ?? null;
      el.status.textContent = statusLine(total, Boolean(page.capped));
      counts = /** @type {import('./api.js').SearchPage} */ (page).counts;
      drawLibraries();
    }
    el.results.insertAdjacentHTML('beforeend', page.rows.map(resultCard).join(''));
    keys.push(...page.rows.map((r) => recordKey(r.library, r.mmsId)));
  },
  onError(error) { el.status.textContent = `Search failed: ${error.message}`; },
  onLoading(loading) {
    el.results.setAttribute('aria-busy', String(loading));
    if (loading && !keys.length) el.status.textContent = 'Searching…';
  },
  isActive: () => view.state() === 'search',
  signal,
});

el.exportBar.innerHTML = exportBarHtml();
const exporter = bindExport(/** @type {HTMLButtonElement} */ ($('exportResults')), {
  href: () => (yearsInverted(current) ? null : api.exportUrl(current)),
  signal,
});

/* ============================== views ============================== */

/** @param {'search' | 'record' | 'sources'} name */
function showView(name) {
  view.to(name);
  el.viewSearch.hidden = name !== 'search';
  el.viewRecord.hidden = name !== 'record';
  el.viewSources.hidden = name !== 'sources';
}

/** Show one library's record. @param {string} library @param {string} id @param {number} token the route's */
async function showRecord(library, id, token) {
  shownRecord = recordKey(library, id);
  recordRun?.abort();
  recordRun = new AbortController();
  const run = recordRun;
  const back = searchPath(current);
  el.viewRecord.innerHTML = '<p class="qs-status qs-loading">Loading record…</p>';
  window.scrollTo(0, 0);
  try {
    const answer = await api.record(library, id, run.signal);
    if (run.signal.aborted || token !== router.token()) return;
    el.viewRecord.innerHTML = recordPage(answer, { back, nav: resultsNav(keys, recordKey(library, id), total) });
    document.title = `${answer.item.title} – ${answer.library.library} catalogue record – Civgraph`;
  } catch (error) {
    if (run.signal.aborted || token !== router.token()) return;
    const status = /** @type {{ status?: number }} */ (error).status;
    el.viewRecord.innerHTML = status === 404 ? recordMissing(library, id, back) : `<p class="qs-status">${String(/** @type {Error} */ (error).message)}</p>`;
  }
  // An in-app move to a record puts focus on its title, so a screen reader starts there.
  if (token > 1) /** @type {HTMLElement | null} */ (el.viewRecord.querySelector('.qs-rec__title'))?.focus({ preventScroll: true });
}

/** Show the libraries and their credits (from the figures). @param {number} token */
function showSources(token) {
  const back = searchPath(current);
  el.viewSources.innerHTML = figures ? sourcesPage(figures, back) : '<p class="qs-status qs-loading">Loading…</p>';
  document.title = `The libraries and their credits – ${APP_NAME}`;
  window.scrollTo(0, 0);
  if (token > 1) /** @type {HTMLElement | null} */ (el.viewSources.querySelector('.qs-rec__title'))?.focus({ preventScroll: true });
}

/** Draw the view the address names. @param {number} token this route's (createRouter) */
function route(token) {
  const r = parseRoute(location.pathname, location.search);
  if (r.view === 'record' || r.view === 'sources') {
    if (view.state() === 'search') searchScrollY = window.scrollY;
    showView(r.view);
    if (r.view === 'sources') { shownRecord = null; showSources(token); return; }
    if (shownRecord !== recordKey(r.library, r.id)) void showRecord(r.library, r.id, token);
    return;
  }
  shownRecord = null;
  recordRun?.abort();
  showView('search');
  document.title = APP_NAME;
  current = r.search;
  fillForm(current);
  exporter.refresh();
  const key = searchQuery(current);
  if (key === loadedKey && paged.state() !== 'failed') { window.scrollTo(0, searchScrollY); return; }
  loadedKey = key;
  searchScrollY = 0;
  if (yearsInverted(current)) {
    paged.stop();
    el.results.innerHTML = '';
    keys = [];
    el.status.textContent = 'Check the year range.';
    return;
  }
  void paged.reset();
}

const router = createRouter({ home: BASE, onRoute: route, signal });
/** Search for what the form states. @param {SearchState} [s] */
const searchFor = (s = formState()) => router.go(searchPath(s));

/* ============================== events ============================== */

el.form.addEventListener('submit', (e) => { e.preventDefault(); searchFor(); }, { signal });
// A tick box, the order or a year applies at once (the filters and the order sit outside the
// search band's form, tied to it by form="searchForm"); the words wait for Search (or Enter).
el.viewSearch.addEventListener('change', (e) => {
  const target = /** @type {HTMLElement} */ (e.target);
  if (target.matches('input[type="checkbox"], select, input[type="number"]')) searchFor();
}, { signal });
el.q.addEventListener('input', () => { el.clear.hidden = !el.q.value; }, { signal });
el.clear.addEventListener('click', () => { el.q.value = ''; el.clear.hidden = true; searchFor(); el.q.focus(); }, { signal });
el.clearFilters.addEventListener('click', () => searchFor({ ...formState(), tags: [], formats: [], libs: [], from: '', to: '' }), { signal });
bindSortDirection(el.dir, { ...DIR_PARTS, onChange: () => searchFor(), signal });
bindDisclosure(el.advToggle, el.advanced, { text: (open) => (open ? 'Advanced search ▴' : 'Advanced search ▾'), signal });
bindDisclosure(el.filtersToggle, el.filtersPanel, { signal });

const flashCopied = createCopyFlash(COPY_FLASH, signal);
onClicks(document, [
  { sel: '[data-copy]', run: (button) => {
    void copyText(String(button.getAttribute('data-copy')));
    flashCopied(button, 1400, () => {
      const old = button.innerHTML;
      button.textContent = '✓ Copied'; button.classList.add('is-copied');
      return () => { button.innerHTML = old; button.classList.remove('is-copied'); };
    });
  } },
  // The record page's jump menu scrolls and moves focus without a history entry.
  { sel: '[data-jump]', run: (link) => {
    const target = document.getElementById(String(link.getAttribute('data-jump')));
    target?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
  } },
  { sel: '[data-home]', plain: true, run: () => router.go(BASE) },
  { sel: '[data-go]', plain: true, run: (link) => router.go(link.getAttribute('data-go')) },
], signal);

router.run();
