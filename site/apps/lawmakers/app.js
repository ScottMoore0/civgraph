/**
 * Lawmakers (/lawmakers/): the legislatures that have made law for Ireland and Northern Ireland, a
 * page for each (what Civgraph holds and under what rights, terms, members, divisions, word
 * counts) and, where the text may be published, a speech search with each speech in its debate.
 * The word counts (words.js, Words in parliament until 9 Dec 2026) chart words and phrases by year,
 * chamber and party, for every chamber at /lawmakers/words or one at /lawmakers/<chamber>/words.
 *
 * This file only wires: the addresses are route.js, the reads api.js, the markup views.js, the
 * derivations lib.js, the states state-machines.js, the legislatures config.js. Each view gets an
 * AbortController that the next navigation aborts (rule R8): its listeners, requests and paging
 * stop with it, and an answer that arrives after it was left draws nothing.
 */
import * as api from './api.js';
import { APP_NAME, legislature } from './config.js';
import { ROUTE, RESULTS } from './state-machines.js';
import { chamberPath, emptySearch, isAppHref, legacySearch, parseRoute, parseSearch, robotsFor, searchAsks, searchPath, searchQuery, wordsPath } from './route.js';
import { chamberTerms, highlightTerms, termsFrom } from './lib.js';
import { escapeHtml } from '../../pkg/core/src/html.js';
import {
  chamberPage, divisionsHtml, homePage, membersHtml, missingPage, resultHtml, searchPage, speechPage, statusText, termsHtml,
} from './views.js';
import { wordsPage } from './words-view.js';
import { mountWords } from './words.js';

/** @typedef {import('./config.js').Legislature} Legislature */
/** @typedef {import('./route.js').SearchState} SearchState */

const root = /** @type {HTMLElement} */ (document.getElementById('lm-view'));
const life = new AbortController();
const routeRun = ROUTE.start();
/** The view on screen: aborted when the reader leaves it. */
let view = new AbortController();
let first = true;
/** Each chamber's speech figures and filter lists, once loaded. @type {Map<string, Promise<api.MetaAnswer>>} */
const metas = new Map();

/** @param {string} body */
function metaOf(body) {
  if (!metas.has(body)) {
    const p = api.speechMeta(body, life.signal);
    p.catch(() => metas.delete(body));
    metas.set(body, p);
  }
  return /** @type {Promise<api.MetaAnswer>} */ (metas.get(body));
}

/** @param {unknown} error */
const message = (error) => String(/** @type {Error} */ (error)?.message || error);
/** @param {string} slot @returns {HTMLElement | null} */
const slot = (slot) => root.querySelector(`[data-lm-slot="${slot}"]`);
/** @param {HTMLElement | null} el @param {string} text */
const failed = (el, text) => { if (el) el.innerHTML = `<p class="cg-notice cg-notice--danger">${escapeHtml(text)}</p>`; };

/* ============================== a chamber ============================== */

/** @param {Legislature} l @param {number} offset @param {AbortSignal} signal */
async function loadMembers(l, offset, signal) {
  const el = slot('members');
  if (!el || !l.personsBody) return;
  try {
    const answer = await api.members(l.personsBody, offset, signal);
    if (!signal.aborted) el.innerHTML = String(membersHtml(answer, l));
  } catch (error) { if (!signal.aborted) failed(el, `The members could not be loaded: ${message(error)}`); }
}

/** @param {Legislature} l @param {string} year @param {number} offset @param {AbortSignal} signal */
async function loadDivisions(l, year, offset, signal) {
  const el = slot('divisions');
  if (!el || !l.votes) return;
  el.setAttribute('aria-busy', 'true');
  try {
    const answer = await api.divisions(l.votes, year, offset, signal);
    if (!signal.aborted) el.innerHTML = String(divisionsHtml(answer, l));
  } catch (error) { if (!signal.aborted) failed(el, `The divisions could not be loaded: ${message(error)}`); }
  el.removeAttribute('aria-busy');
}

/** @param {Legislature} l @param {AbortSignal} signal */
async function loadTerms(l, signal) {
  const el = slot('terms');
  if (!el || !l.electionsBody) return;
  try {
    // the registry's numbered terms where it holds the chamber, joined to the elections that returned them
    const [answer, registry] = await Promise.all([api.elections(l.electionsBody, signal), l.votes ? api.terms(l.votes, signal) : Promise.resolve(null)]);
    if (!signal.aborted) el.innerHTML = String(termsHtml(chamberTerms(registry?.terms, termsFrom(answer.elections)), l));
  } catch (error) { if (!signal.aborted) failed(el, `The terms could not be loaded: ${message(error)}`); }
}

/** @param {Legislature} l @param {string} year @param {AbortSignal} signal */
function showChamber(l, year, signal) {
  root.innerHTML = String(chamberPage(l));
  let divisionsYear = year;
  void loadTerms(l, signal);
  void loadMembers(l, 0, signal);
  void loadDivisions(l, divisionsYear, 0, signal);
  root.addEventListener('click', (e) => {
    const button = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-lm-page]'));
    if (!button || button.hasAttribute('disabled')) return;
    const offset = Number(button.getAttribute('data-offset') || 0);
    if (button.getAttribute('data-lm-page') === 'members') void loadMembers(l, offset, signal);
    else void loadDivisions(l, divisionsYear, offset, signal);
    button.closest('section')?.scrollIntoView({ block: 'start' });
  }, { signal });
  root.addEventListener('change', (e) => {
    const select = /** @type {HTMLSelectElement} */ (e.target);
    if (!select.matches('[data-lm-year]')) return;
    divisionsYear = select.value;
    history.replaceState(null, '', `${chamberPath(l.id, divisionsYear)}#lm-divisions`);
    void loadDivisions(l, divisionsYear, 0, signal).then(() => /** @type {HTMLElement | null} */ (root.querySelector('[data-lm-year]'))?.focus());
  }, { signal });
  // The chamber page's speech form opens the search in the app.
  root.querySelector('[data-lm-search]')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = String(new FormData(/** @type {HTMLFormElement} */ (e.target)).get('q') || '').trim();
    void navigate(searchPath(l.id, { ...emptySearch(), q }));
  }, { signal });
  // The chamber page's words form opens its word counts in the app.
  root.querySelector('[data-lm-words]')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = String(new FormData(/** @type {HTMLFormElement} */ (e.target)).get('q') || '').trim();
    void navigate(wordsPath(l.id, q));
  }, { signal });
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  return l.name;
}

/* ============================== word counts ============================== */

/**
 * The word counts: every chamber (l null) or one chamber's. words.js runs them; it stops when the
 * signal aborts.
 * @param {Legislature | null} l @param {AbortSignal} signal
 */
function showWords(l, signal) {
  if (l && !l.words) return null;
  root.innerHTML = String(wordsPage(l));
  mountWords({ chamber: l ? l.words : null, signal });
  return l ? `Words in ${l.theName}` : 'Words in parliament';
}

/* ============================== speech search ============================== */

/** @param {Legislature} l @param {SearchState} s @param {AbortSignal} signal */
async function showSearch(l, s, signal) {
  if (!l.speeches) { root.innerHTML = String(missingPage(location.pathname)); return null; }
  const body = l.speeches;
  /** @type {api.MetaAnswer | null} */
  let meta = null;
  try { meta = await metaOf(body); } catch (error) {
    if (signal.aborted) return '';
    root.innerHTML = String(searchPage(l, s, null));
    failed(/** @type {HTMLElement} */ (root.querySelector('[data-lm-status]')), `The speech search is not available here: ${message(error)}`);
    return `Speeches in ${l.theName}`;
  }
  if (signal.aborted) return '';
  root.innerHTML = String(searchPage(l, s, meta));
  const form = /** @type {HTMLFormElement} */ (root.querySelector('[data-lm-search-form]'));
  const status = /** @type {HTMLElement} */ (root.querySelector('[data-lm-status]'));
  const list = /** @type {HTMLElement} */ (root.querySelector('[data-lm-results]'));
  const more = /** @type {HTMLElement} */ (root.querySelector('[data-lm-more]'));
  const formState = () => {
    const f = new FormData(form);
    const g = (/** @type {string} */ k) => String(f.get(k) || '').trim();
    return parseSearch(`?${new URLSearchParams({ q: g('q'), speaker: g('speaker'), party: g('party'), speech: g('speech'), from: g('from'), to: g('to'), sort: g('sort') })}`);
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); void navigate(searchPath(l.id, formState()), { replace: false, keepScroll: true }); }, { signal });
  form.addEventListener('change', (e) => {
    if (/** @type {HTMLElement} */ (e.target).matches('select, input[type="number"]')) void navigate(searchPath(l.id, formState()), { replace: true, keepScroll: true });
  }, { signal });
  if (!searchAsks(s)) {
    status.textContent = 'Type some words, or choose a speaker or a party.';
    return `Speeches in ${l.theName}`;
  }
  const results = RESULTS.start();
  const query = searchQuery(s);
  let offset = 0;
  const page = async () => {
    results.to('loading');
    list.setAttribute('aria-busy', 'true');
    if (!offset) status.textContent = 'Searching…';
    more.innerHTML = '';
    try {
      const answer = await api.searchSpeeches(body, s, offset, signal);
      if (signal.aborted) return;
      const rows = answer.results.slice(0, answer.limit);
      if (!offset) status.textContent = statusText(answer);
      list.insertAdjacentHTML('beforeend', rows.map((r) => String(resultHtml(r, query))).join(''));
      offset += rows.length;
      const hasMore = answer.results.length > answer.limit;
      results.to(hasMore ? 'idle' : 'done');
      if (hasMore) more.innerHTML = '<button type="button" class="cg-button" data-lm-more-button>More speeches</button>';
    } catch (error) {
      if (signal.aborted) return;
      results.to('failed');
      failed(status, `The search failed: ${message(error)}`);
    } finally {
      list.removeAttribute('aria-busy');
    }
  };
  more.addEventListener('click', (e) => {
    if (!/** @type {Element} */ (e.target).closest('[data-lm-more-button]') || results.state() !== 'idle') return;
    void page().then(() => /** @type {HTMLElement | null} */ (list.querySelector('.lm-result:nth-last-child(20) a'))?.focus());
  }, { signal });
  await page();
  return s.q ? `“${s.q.replace(/"/g, "")}”: speeches in ${l.theName}` : `Speeches in ${l.theName}`;
}

/** @param {Legislature} l @param {string} id @param {AbortSignal} signal */
async function showSpeech(l, id, signal) {
  if (!l.speeches) { root.innerHTML = String(missingPage(location.pathname)); return null; }
  const s = parseSearch(location.search, interfaceRuntime());
  const answer = await api.speech(l.speeches, id, signal);
  if (signal.aborted) return '';
  root.innerHTML = String(speechPage(l, answer, highlightTerms(s.q), searchPath(l.id, s)));
  const mine = /** @type {HTMLElement | null} */ (root.querySelector('.lm-speech--this'));
  mine?.scrollIntoView({ block: 'center' });
  mine?.focus({ preventScroll: true });
  return `${answer.title || 'Debate'}, ${answer.date} – ${l.short}`;
}

/* ============================== routing ============================== */

/** The page's robots tag, from robotsFor: set, changed or removed. @param {string} content */
function setRobots(content) {
  let tag = /** @type {HTMLMetaElement | null} */ (document.head.querySelector('meta[name="robots"][data-lawmakers]'));
  if (!content) { tag?.remove(); return; }
  if (!tag) {
    tag = document.createElement('meta');
    tag.name = 'robots';
    tag.dataset['lawmakers'] = '';
    document.head.append(tag);
  }
  tag.content = content;
}

/** Whether the site's interface-language runtime (preview only) is on this page: ?lang= is then its. */
function interfaceRuntime() {
  return Boolean(/** @type {{ civgraphI18n?: unknown }} */ (window).civgraphI18n || document.querySelector('script[data-i18n-runtime]'));
}

/** @param {{ keepScroll?: boolean }} [opts] */
async function render({ keepScroll = false } = {}) {
  view.abort();
  const mine = new AbortController();
  view = mine;
  routeRun.to('loading');
  const runtime = interfaceRuntime();
  const route = parseRoute(location.pathname, location.search, runtime);
  // An old link's ?lang= for the speeches' language: the address becomes ?speech= (route.js).
  if ((route.view === 'search' || route.view === 'speech') && legacySearch(location.search, runtime)) {
    history.replaceState(null, '', `${location.pathname}${searchQuery(parseSearch(location.search))}${location.hash}`);
  }
  setRobots(robotsFor(route));
  root.setAttribute('aria-busy', 'true');
  try {
    /** @type {string | null} */
    let title = APP_NAME;
    if (route.view === 'home') root.innerHTML = String(homePage());
    else if (route.view === 'missing') title = null;
    else if (route.view === 'words') title = showWords(route.chamber === null ? null : legislature(route.chamber) || null, mine.signal);
    else {
      const l = /** @type {Legislature} */ (legislature(route.chamber));
      if (route.view === 'chamber') title = showChamber(l, route.year, mine.signal);
      else if (route.view === 'search') title = await showSearch(l, route.search, mine.signal);
      else title = await showSpeech(l, route.id, mine.signal);
    }
    if (mine.signal.aborted) return;
    if (title === null) {
      root.innerHTML = String(missingPage(location.pathname));
      document.title = `Not found – ${APP_NAME} – Civgraph`;
      routeRun.to('not-found');
    } else {
      document.title = title === APP_NAME ? `${APP_NAME} – Civgraph` : `${title} – ${APP_NAME} – Civgraph`;
      routeRun.to('rendered');
    }
  } catch (error) {
    if (mine.signal.aborted) return;
    const status = /** @type {{ status?: number }} */ (error)?.status;
    root.innerHTML = status === 404 ? String(missingPage(location.pathname))
      : `<h1>Something went wrong</h1><p class="cg-notice cg-notice--danger">${escapeHtml(message(error))}</p>`;
    routeRun.to(status === 404 ? 'not-found' : 'failed');
  } finally {
    if (!mine.signal.aborted) root.removeAttribute('aria-busy');
  }
  if (!first && !keepScroll && !location.hash) {
    const h1 = /** @type {HTMLElement | null} */ (root.querySelector('h1'));
    if (h1 && !root.querySelector('.lm-speech--this')) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
  }
  first = false;
}

/**
 * Go to an app address without a page load.
 * @param {string} href @param {{ replace?: boolean, keepScroll?: boolean }} [opts]
 */
function navigate(href, { replace = false, keepScroll = false } = {}) {
  if (replace) history.replaceState(null, '', href);
  else history.pushState(null, '', href);
  if (!keepScroll) window.scrollTo(0, 0);
  return render({ keepScroll });
}

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const a = /** @type {HTMLAnchorElement | null} */ (event.target instanceof Element ? event.target.closest('a[href]') : null);
  if (!a || a.getAttribute('target') || a.hasAttribute('download')) return;
  const href = a.getAttribute('href') || '';
  if (href.startsWith('#') || !isAppHref(href, location.origin)) return;
  event.preventDefault();
  const to = new URL(href, location.href);
  void navigate(to.pathname + to.search + to.hash);
}, { signal: life.signal });
window.addEventListener('popstate', () => { void render(); }, { signal: life.signal });

void render();
