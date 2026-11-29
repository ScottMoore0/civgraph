/**
 * The Elections app's routes: the shared module (packages/core/src/elections-app-routes.mjs, served
 * at /pkg/) holds them, so the app and the Pages Function that writes each page's title before any
 * script runs (functions/elections/[[path]].js) parse an address the same way. Pure: unit test
 * elections-app-lib.test.mjs.
 */
import { BASES } from '../../../pkg/core/src/elections-app-routes.mjs';

export { BASES, TOOLS, parseElectionsRoute as parseRoute } from '../../../pkg/core/src/elections-app-routes.mjs';

/** @typedef {import('../../../pkg/core/src/elections-app-routes.mjs').Route} Route */

/** Whether a link's href is one of the app's own routes (handled without a page load). */
/** @param {string} href @param {string} origin */
export function isAppHref(href, origin) {
  try {
    const u = new URL(href, origin);
    return u.origin === origin && BASES.some((b) => u.pathname === b || u.pathname.startsWith(`${b}/`));
  } catch {
    return false;
  }
}
