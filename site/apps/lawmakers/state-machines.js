/**
 * The Lawmakers app's state machines (architecture rule R7), tables over the shared helper
 * (assets/ui/state/machine.js). app.js runs them; the unit test lawmakers-app.test.mjs walks every
 * forbidden move.
 */
import { defineMachine, defineToggle } from '../../assets/ui/state/machine.js';
import { resultsSpec } from '../../pkg/ui/search-app/state-machines.js';

/**
 * The app's current route (app.js render()). A navigation starts loading from any state, also
 * while a view is still loading: the newer view supersedes it (its AbortController is aborted),
 * so the older one settles nothing.
 *   loading -> rendered | not-found | failed    the view drew, found nothing at the address, or threw
 */
export const ROUTE = defineMachine({
  name: 'lawmakers route',
  initial: 'idle',
  transitions: {
    idle: ['loading'],
    loading: ['loading', 'rendered', 'not-found', 'failed'],
    rendered: ['loading'],
    'not-found': ['loading'],
    failed: ['loading'],
  },
});

/**
 * The speech search's results, page by page (the search apps' shared table):
 *   idle -> loading -> idle (more may follow) | done (the last page) | failed; a new search -> idle.
 */
export const RESULTS = defineMachine(resultsSpec('lawmakers speech results'));

/**
 * A word-count chart's year tooltip (words.js; Words in parliament's until it moved here, 9 Dec 2026):
 * hidden until a pointer or arrow key picks a year, hidden when the pointer leaves.
 */
export const TOOLTIP = defineToggle('words chart tooltip', ['hidden', 'shown']);
