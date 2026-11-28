/**
 * The search apps' shared state machines (architecture rule R7): the tables the Independent PRONI
 * Search (site/apps/proni-search/) and the Independent QUB Library Search (site/apps/qub-catalogue/)
 * both run, as factories that take each app's machine name, so each app's machines keep their own
 * name in an error and in the tests, and the table is written once. Served to the browser at
 * /pkg/ui/src/search-app/state-machines.js (packages/served.json).
 *
 * tests/unit/search-app.test.mjs walks every forbidden move of each table; each app's own test walks
 * its machines (tests/unit/ui-state-machines.test.mjs for PRONI, tests/unit/qub-app.test.mjs).
 */
import { defineMachine, defineToggle } from '../../../core/src/state-machine.mjs';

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
export const resultsMachine = (name) => defineMachine({
  name,
  initial: /** @type {ResultsState} */ ('idle'),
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
export function viewMachine(name, views) {
  /** @type {Record<V, V[]>} */
  const transitions = /** @type {Record<V, V[]>} */ ({});
  for (const v of views) transitions[v] = [...views];
  return defineMachine({ name, initial: views[0], transitions });
}

/** The record dialog: closed or open. @param {string} name */
export const modalMachine = (name) => defineToggle(name, ['closed', 'open']);

/**
 * The "Copied" confirmation of a copy button: idle, or copied until its timer ends. A copy while
 * one shows restarts the timer and leaves the state alone.
 * @param {string} name
 */
export const copyFlashMachine = (name) => defineToggle(name, ['idle', 'copied']);

/** A disclosure (advanced search, the filter panel on a phone): closed or open. @param {string} name */
export const disclosureMachine = (name) => defineToggle(name, ['closed', 'open']);
