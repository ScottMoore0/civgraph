/**
 * The Irish University Libraries Search's state machines (architecture rule R7): the search apps'
 * shared tables (packages/ui/search-app/state-machines.js) made with the shared helper
 * (assets/ui/state/machine.js) under this app's names. app.js runs them; the unit test
 * library-app.test.mjs walks every forbidden move.
 */
import { defineMachine, defineToggle } from '../../assets/ui/state/machine.js';
import { COPY_FLASH_STATES, resultsSpec, viewSpec } from '../../pkg/ui/search-app/state-machines.js';

/**
 * The current search's results, page by page (the shared table).
 *   idle -> loading    a page is requested (the first, or the next as the end of the list nears)
 *   loading -> idle    a full page came, so more may follow
 *   loading -> done    the last page
 *   loading -> failed  the API answered with an error
 *   any -> idle        a new search (the old request is then stale and moves nothing)
 */
export const RESULTS = defineMachine(resultsSpec('libraries results'));

/** Which view is shown: the search, a record, or the libraries and their credits. The router can reach any from any. */
export const VIEW = defineMachine(viewSpec('libraries view', ['search', 'record', 'sources']));

/** The "Copied" confirmation of the record page's copy button. */
export const COPY_FLASH = defineToggle('libraries copy confirmation', COPY_FLASH_STATES);
