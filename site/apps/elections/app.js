/**
 * Civgraph Elections: the app shell. Routes (lib/route.js) load their view module on demand, so
 * the first view loads only the shell, the shared helpers and its own module; the pivot tables'
 * DuckDB and the maps' MapLibre load only on those tools. The page's first inline script
 * (index.template.html) asks for the first view's modules together, and tells the reader when this
 * script, or a view, does not load.
 */
import { isAppHref, parseRoute } from './lib/route.js';
import { APP_NAME, documentTitle } from '../../pkg/core/src/elections-app-routes.mjs';
import { esc } from './lib/format.js';
import { createViewScope, failureHtml, isStaleModuleError } from './lib/lifecycle.js';
import { announce, announcement, moveFocus, watchScrollAreas } from './lib/a11y.js';
import { ROUTE, TOOLS_MENU, settle } from './state-machines.js';

/**
 * A view module: `render` draws into the root and returns the page title.
 * @typedef {import('./lib/route.js').Route} Route
 * @typedef {{ signal: AbortSignal, stale: () => boolean, onDispose: (cleanup: () => void) => void, navigate: typeof navigate }} ViewContext
 * @typedef {{ render: (root: HTMLElement, route: Route, ctx: ViewContext) => Promise<string> }} ViewModule
 */

/** @type {Record<string, () => Promise<ViewModule>>} */
const VIEWS = {
  home: () => import('./views/home.js'),
  body: () => import('./views/home.js'),
  election: () => import('./views/election.js'),
  contest: () => import('./views/contest.js'),
  pivot: () => import('./views/pivot.js'),
  map: () => import('./views/map.js'),
  compare: () => import('./views/compare.js'),
  swing: () => import('./views/swing.js'),
  notional: () => import('./views/notional.js'),
  methods: () => import('./views/methods.js'),
  data: () => import('./views/data.js'),
  lookup: () => import('./views/lookup.js'),
  byelections: () => import('./views/byelections.js'),
  control: () => import('./views/control.js'),
  area: () => import('./views/area.js'),
  person: () => import('./views/person.js'),
  records: () => import('./views/records.js'),
  'voters-religion': () => import('./views/voters-religion.js'),
  // Not public (owner, 29 Nov 2026): no tab links them, and the server answers 404 for their pages
  // and data unless their switches are on (packages/api/src/handlers/elections-preview/switch.js).
  polls: () => import('./views/polls.js'),
  live: () => import('./views/live.js'),
};
/** @type {Record<string, string>} */
const TAB_OF = { home: 'home', body: 'home', election: 'home', contest: 'home', pivot: 'pivot', map: 'map', compare: 'compare', swing: 'swing', notional: 'notional', methods: 'methods', byelections: 'byelections', control: 'control', data: 'data', lookup: 'lookup', area: 'home', person: 'home', records: 'records', 'voters-religion': 'voters-religion', polls: '', live: '' };
/** Which top-level group each tab belongs to (the bar has four groups plus home). */
const GROUP_OF = { home: 'home', lookup: 'explore', byelections: 'explore', control: 'explore', records: 'explore', 'voters-religion': 'explore', pivot: 'analyse', compare: 'analyse', swing: 'analyse', notional: 'analyse', map: 'analyse', data: 'data', methods: 'data' };

const root = /** @type {HTMLElement} */ (document.getElementById('el-view'));
/** The page's own help with loading (lib/lifecycle.js PageHelp). */
const help = /** @type {{ civgraphElections?: import('./lib/lifecycle.js').PageHelp }} */ (window).civgraphElections;

/**
 * The tools menu on a phone: the tab bar folds behind a button naming the current view (the CSS
 * shows the button only on a narrow screen; without this script the bar shows as before).
 */
const toolsButton = /** @type {HTMLButtonElement | null} */ (document.querySelector('.el-tools-toggle'));
const toolsBar = document.getElementById('el-tools');
const toolsMenu = TOOLS_MENU.start();
const navGroups = [...document.querySelectorAll('#el-tools details.el-navgroup')];
/** @param {'open' | 'closed'} want */
const setTools = (want) => {
  settle(toolsMenu, want);
  toolsButton?.setAttribute('aria-expanded', String(want === 'open'));
  toolsBar?.toggleAttribute('data-open', want === 'open');
  // The phone sheet shows every group and its links; on desktop the dropdowns start closed.
  for (const g of navGroups) /** @type {HTMLDetailsElement} */ (g).open = want === 'open';
};
/** Close every open desktop dropdown except `keep`. */
const closeGroups = (/** @type {Element | null} */ keep = null) => {
  for (const g of navGroups) if (g !== keep) /** @type {HTMLDetailsElement} */ (g).open = false;
};
if (toolsButton && toolsBar) {
  toolsButton.hidden = false;
  // The shell's own button and bar live as long as the page: their listeners stay.
  toolsButton.addEventListener('click', () => setTools(toolsMenu.state() === 'open' ? 'closed' : 'open'));
  toolsBar.addEventListener('keydown', (e) => { if (e.key === 'Escape' && toolsMenu.state() === 'open') { setTools('closed'); toolsButton.focus(); } });
  // Dropdowns: one open at a time; Escape closes; a click outside closes.
  for (const g of navGroups) {
    g.addEventListener('toggle', () => {
      // While the phone sheet is open every group stays open; on desktop one dropdown at a time.
      if (/** @type {HTMLDetailsElement} */ (g).open && !toolsBar?.hasAttribute('data-open')) closeGroups(g);
    });
  }
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('#el-tools, .el-tools-toggle')) {
      if (!toolsBar?.hasAttribute('data-open')) closeGroups();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const open = navGroups.find((g) => /** @type {HTMLDetailsElement} */ (g).open);
    if (open) { /** @type {HTMLDetailsElement} */ (open).open = false; /** @type {HTMLElement | null} */ (open.querySelector('summary'))?.focus(); }
  });
}
/** EL-01: the route's state (state-machines.js ROUTE). */
const routeRun = ROUTE.start();
/** The view on screen (or loading): leaving it disposes its listeners, maps and holders. */
let scope = createViewScope();

/** The first view is not announced and keeps the page's own focus; every later one is (lib/a11y.js). */
let first = true;

/**
 * Render the current URL's view. After the first, the new view is announced briefly and focus
 * moves to its h1, or back to the control a form change re-rendered (keepScroll).
 * @param {{ keepScroll?: boolean }} [opts]
 */
async function render({ keepScroll = false } = {}) {
  const active = document.activeElement;
  const activeId = active instanceof HTMLElement && active.id && root.contains(active) ? active.id : null;
  const settle = (/** @type {string} */ title) => {
    if (!first) { announce(announcement(title)); moveFocus(root, { keepScroll, activeId }); }
    first = false;
  };
  scope.dispose();
  const mine = createViewScope();
  scope = mine;
  routeRun.to('loading');
  root.dataset['route'] = 'loading';
  const route = parseRoute(location.pathname, location.search);
  // A retired council round of several by-elections (13 Dec 2026): the Browse list of them, where
  // the server sends this address too. Browse is another page, so this one is left, not routed.
  if (route.view === 'moved' && route.href) {
    // eslint-disable-next-line no-restricted-properties -- the target is Browse, outside the app's router
    location.replace(route.href);
    return;
  }
  const activeTab = TAB_OF[route.view] || 'home';
  let activeLabel = '';
  for (const a of document.querySelectorAll('.cg-tabs__bar a')) {
    if (a.getAttribute('data-tab') === activeTab) {
      a.setAttribute('aria-current', 'page');
      activeLabel = a.textContent || '';
    } else a.removeAttribute('aria-current');
  }
  const now = document.querySelector('[data-tools-now]');
  if (now) now.textContent = activeLabel || 'Elections';
  const activeGroup = GROUP_OF[/** @type {keyof typeof GROUP_OF} */ (activeTab)] || 'home';
  for (const g of navGroups) {
    const on = g.getAttribute('data-nav-group') === activeGroup;
    g.toggleAttribute('data-active', on);
    /** @type {HTMLDetailsElement} */ (g).open = false;
  }
  setTools('closed');
  root.setAttribute('aria-busy', 'true');
  help?.slow(true);
  try {
    const mod = await /** @type {() => Promise<ViewModule>} */ (VIEWS[route.view])();
    if (mine.stale()) return;
    const title = await mod.render(root, route, { signal: mine.signal, stale: mine.stale, onDispose: mine.onDispose, navigate });
    if (mine.stale()) return;
    // The same title the server wrote for this address before any script ran (core elections-app-routes).
    document.title = documentTitle(title);
    setCanonical();
    root.dataset['route'] = routeRun.to('rendered');
    // Party chips link to the party's Browse page (el-places, lib/party-links.js).
    import('./lib/party-links.js').then((m) => m.linkPartyChips(root, mine.stale)).catch(() => {});
    watchScrollAreas(root, mine.signal);
    settle(title || APP_NAME);
  } catch (err) {
    if (mine.stale()) return;
    // A module that did not load stays failed until the page reloads: that is tried once, at this
    // address, before the reader is asked to.
    if (isStaleModuleError(err) && help?.reloadOnce()) return;
    const status = /** @type {{ status?: number } | null} */ (err)?.status;
    root.innerHTML = status === 404
      ? '<h1>Not found</h1><p>There is no election or contest at this address. <a href="/elections/">All elections</a>.</p>'
      : failureHtml(err, esc);
    // The panel's button ([data-reload], wired by the page's first script) reloads the page: after a
    // deploy, the way to the new modules (fix 3).
    document.title = APP_NAME;
    root.dataset['route'] = routeRun.to(status === 404 ? 'not-found' : 'failed');
    settle(root.querySelector('h1')?.textContent || '');
    console.error(err);
  } finally {
    if (!mine.stale()) { root.removeAttribute('aria-busy'); help?.slow(false); }
  }
}

/**
 * The canonical address and og:url of the view: the page's own canonical origin (index.html) and
 * the view's path, without the query (tool state).
 */
function setCanonical() {
  const link = document.querySelector('link[rel="canonical"]');
  if (!link) return;
  const href = new URL(location.pathname, link.getAttribute('href') || location.origin).href;
  link.setAttribute('href', href);
  document.querySelector('meta[property="og:url"]')?.setAttribute('content', href);
}

/** Go to an app URL without a page load (replace: keep history clean for state changes). */
/** @param {string} href @param {{ replace?: boolean, keepScroll?: boolean }} [opts] */
export function navigate(href, { replace = false, keepScroll = false } = {}) {
  if (replace) history.replaceState(null, '', href);
  else history.pushState(null, '', href);
  if (!keepScroll) window.scrollTo(0, 0);
  return render({ keepScroll });
}

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const a = /** @type {HTMLElement | null} */ (event.target instanceof Element ? event.target.closest('a[href]') : null);
  if (!a || a.getAttribute('target') || a.hasAttribute('download')) return;
  const href = a.getAttribute('href') || '';
  if (!isAppHref(href, location.origin)) return;
  event.preventDefault();
  // The hash stays: a figure's method link names its section of the methods page (#swing).
  const to = new URL(href, location.href);
  navigate(to.pathname + to.search + to.hash);
});
window.addEventListener('popstate', () => render());

render();
