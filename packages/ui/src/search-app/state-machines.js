/**
 * The search apps' shared state-machine tables (architecture rule R7): the tables the Independent
 * PRONI Search (site/apps/proni-search/) and the Independent QUB Library Search
 * (site/apps/qub-catalogue/) both run, written once. Each app makes its machines from them with
 * the shared helper (assets/ui/state/machine.js) in its own state-machines.js, under its own
 * machine name, so an error and the tests still name the app. Pure data: served to the browser at
 * /pkg/ui/src/search-app/state-machines.js (packages/served.json).
 *
 * tests/unit/search-app.test.mjs walks every forbidden move of each table; each app's own test walks
 * its machines (tests/unit/ui-state-machines.test.mjs for PRONI, tests/unit/qub-app.test.mjs).
 */

/** @typedef {'idle' | 'loading' | 'done' | 'failed'} ResultsState */

/**
 * The current query's results, page by page (UI-03).
 *   idle -> loading       a page is requested (the first, or the next on scroll)
 *   loading -> idle       a full page came, so more may follow; or the request failed and the
 *                         next scroll tries again
 *   loading -> done       the last page; idle -> done: nothing to search for
 *   loading -> failed     the API answered with an error
 *   any -> idle           a new query (reset), even while a page is loading: that request is
 *                         then stale (its run token is behind) and moves nothing
 * @param {string} name
 */
export const resultsSpec = (name) => ({
  name,
  initial: /** @type {ResultsState} */ ('idle'),
  /** @type {Record<ResultsState, ResultsState[]>} */
  transitions: {
    idle: ['idle', 'loading', 'done'],
    loading: ['idle', 'done', 'failed'],
    done: ['idle'],
    failed: ['idle'],
  },
});

/**
 * Which view is shown (UI-04): the router can reach any view from any other, the same one included.
 * @template {string} V
 * @param {string} name
 * @param {[V, ...V[]]} views  the first is the initial view
 */
export function viewSpec(name, views) {
  /** @type {Record<V, V[]>} */
  const transitions = /** @type {Record<V, V[]>} */ ({});
  for (const v of views) transitions[v] = [...views];
  return { name, initial: views[0], transitions };
}

/** The record dialog's two states, for defineToggle: closed (initial) or open. @type {['closed', 'open']} */
export const MODAL_STATES = ['closed', 'open'];

/**
 * The "Copied" confirmation of a copy button, for defineToggle: idle, or copied until its timer
 * ends. A copy while one shows restarts the timer and leaves the state alone.
 * @type {['idle', 'copied']}
 */
export const COPY_FLASH_STATES = ['idle', 'copied'];

/** A disclosure (advanced search, the filter panel on a phone), for defineToggle. @type {['closed', 'open']} */
export const DISCLOSURE_STATES = ['closed', 'open'];
