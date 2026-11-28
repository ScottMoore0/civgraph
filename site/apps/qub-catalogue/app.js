/**
 * The Independent QUB Library Search (/qub, /qub/<mms_id>): search the records of Queen's
 * University Belfast Library's catalogue within Civgraph's scope (a November 2026 snapshot), and
 * read a record with its link to QUB's own catalogue.
 *
 * The behaviour is the search apps' shared module (packages/ui/search-app/controller.js: the
 * router, the paged results with endless scroll, the sort-direction and disclosure buttons, copying,
 * the export button), the same the Independent PRONI Search runs. This file only wires this app's
 * config to it: the markup is views.js, the URL state url-state.js, the reads api.js, the states
 * state-machines.js, the fields and links config.js.
 */
import * as api from './api.js';
import { COPY_FLASH, RESULTS, VIEW } from './state-machines.js';
import { hasAdvanced, parseRoute, searchPath, searchQuery, yearsInverted } from './url-state.js';
import { exportBarHtml, formatFilters, recordPage, recordMissing, resultCard, resultsNav, setTagNames, statsLine, statusLine, tagFilters, tagName } from './views.js';
import { ADVANCED, APP_NAME, BASE } from './config.js';
import {
  bindDisclosure, bindExport, bindSortDirection, copyText, createCopyFlash, createPagedResults, createRouter, onClicks, setSortDirection,
} from '../../pkg/ui/search-app/controller.js';

/** @typedef {import('./url-state.js').SearchState} SearchState */

// The page's HTML (index.html) holds every element looked up here.
const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const $input = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (document.getElementById(id));
const el = {
  viewSearch: $('viewSearch'), viewRecord: $('viewRecord'), form: /** @type {HTMLFormElement} */ ($('searchForm')),
  q: $input('q'), clear: $('clearBtn'), advToggle: $('advToggle'), advanced: $('advanced'),
  tags: $('tagFilters'), formats: $('formatFilters'), from: $input('from'), to: $input('to'), yearError: $('yearError'),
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
/** The loaded results' ids, in order (the record page's previous/next), and the search's count. @type {string[]} */
let ids = [];
/** @type {number | null} */
let total = null;
let searchScrollY = 0;
/** The record on the page (a jump-menu link fires popstate on the same record). @type {string | null} */
let shownRecord = null;
/** @type {AbortController | null} */
let recordRun = null;

/* ============================== the form ============================== */

/** The search the form states. @returns {SearchState} */
function formState() {
  const ticked = (/** @type {HTMLElement} */ box, /** @type {string} */ name) => [...box.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => /** @type {HTMLInputElement} */ (i).value).sort();
  // Before the topic names arrive the topic boxes are not drawn yet: keep the address's topics.
  const tags = el.tags.querySelector('input[name="tag"]') ? ticked(el.tags, 'tag') : current.tags;
  /** @type {SearchState} */
  const s = {
    q: el.q.value.trim(), title: '', author: '', subject: '', notes: '', tags,
    formats: /** @type {SearchState['formats']} */ (ticked(el.formats, 'format')),
    from: el.from.value.trim(), to: el.to.value.trim(),
    sort: /** @type {SearchState['sort']} */ (el.sort.value), dir: el.dir.dataset['dir'] === 'desc' ? 'desc' : 'asc',
  };
  for (const a of ADVANCED) s[/** @type {'title' | 'author' | 'subject' | 'notes'} */ (a.key)] = $input(`f-${a.key}`).value.trim();
  return s;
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
  for (const box of [...el.tags.querySelectorAll('input[name="tag"]'), ...el.formats.querySelectorAll('input[name="format"]')]) {
    const input = /** @type {HTMLInputElement} */ (box);
    input.checked = (input.name === 'tag' ? s.tags : /** @type {string[]} */ (s.formats)).includes(input.value);
  }
  const inverted = yearsInverted(s);
  el.yearError.textContent = inverted ? `From (${s.from}) is later than To (${s.to}).` : '';
  el.yearError.hidden = !inverted;
  el.from.setAttribute('aria-invalid', String(inverted));
  el.to.setAttribute('aria-invalid', String(inverted));
}

/* ============================== results ============================== */

const paged = createPagedResults({
  machine: RESULTS.start(),
  sentinel: el.sentinel,
  fetchPage: (offset, runSignal) => api.searchPage(current, offset, runSignal),
  render(page, first) {
    if (first) {
      el.results.innerHTML = '';
      ids = [];
      total = page.total ?? null;
      el.status.textContent = statusLine(total, Boolean(page.capped));
    }
    el.results.insertAdjacentHTML('beforeend', page.rows.map(resultCard).join(''));
    ids.push(...page.rows.map((r) => r.mmsId));
  },
  onError(error) { el.status.textContent = `Search failed: ${error.message}`; },
  onLoading(loading) {
    el.results.setAttribute('aria-busy', String(loading));
    if (loading && !ids.length) el.status.textContent = 'Searching…';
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

/** @param {'search' | 'record'} name */
function showView(name) {
  view.to(name);
  el.viewSearch.hidden = name !== 'search';
  el.viewRecord.hidden = name !== 'record';
}

/** Show a record. @param {string} id @param {number} token the route's */
async function showRecord(id, token) {
  shownRecord = id;
  recordRun?.abort();
  recordRun = new AbortController();
  const run = recordRun;
  const back = searchPath(current);
  el.viewRecord.innerHTML = '<p class="qs-status qs-loading">Loading record…</p>';
  window.scrollTo(0, 0);
  try {
    const answer = await api.record(id, run.signal);
    if (run.signal.aborted || token !== router.token()) return;
    el.viewRecord.innerHTML = recordPage(answer, { back, nav: resultsNav(ids, id, total) });
    document.title = `${answer.item.title} – QUB catalogue record – Civgraph`;
  } catch (error) {
    if (run.signal.aborted || token !== router.token()) return;
    const status = /** @type {{ status?: number }} */ (error).status;
    el.viewRecord.innerHTML = status === 404 ? recordMissing(id, back) : `<p class="qs-status">${String(/** @type {Error} */ (error).message)}</p>`;
  }
  // An in-app move to a record puts focus on its title, so a screen reader starts there.
  if (token > 1) /** @type {HTMLElement | null} */ (el.viewRecord.querySelector('.qs-rec__title'))?.focus({ preventScroll: true });
}

/** Draw the view the address names. @param {number} token this route's (createRouter) */
function route(token) {
  const r = parseRoute(location.pathname, location.search);
  if (r.view === 'record') {
    if (view.state() === 'search') searchScrollY = window.scrollY;
    showView('record');
    if (shownRecord !== r.id) void showRecord(r.id, token);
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
    ids = [];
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
el.clearFilters.addEventListener('click', () => searchFor({ ...formState(), tags: [], formats: [], from: '', to: '' }), { signal });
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

el.formats.innerHTML = formatFilters(current.formats);
api.stats(signal).then((s) => {
  setTagNames(s.tags);
  el.stats.innerHTML = statsLine(s);
  el.tags.innerHTML = tagFilters(s.tags, current.tags);
  for (const chip of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.qs-chip[data-tag]'))) chip.textContent = tagName(String(chip.dataset['tag']));
}).catch(() => {
  if (signal.aborted) return;
  el.stats.textContent = 'The catalogue’s figures are not available.';
  el.tags.textContent = 'The topics are not available.';
});

router.run();
