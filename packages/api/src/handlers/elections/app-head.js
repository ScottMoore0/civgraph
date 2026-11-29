/**
 * The Elections app's page titles before any script runs (plan step 1.3): the shell the app serves
 * at every /elections/ address (site/apps/elections/index.html) gets the <title> its view would
 * set, from the route (core elections-app-routes) and the names the records hold: the election's
 * title, the contest's, the body's, the person's or the area's. The app is not public yet: the
 * page keeps its noindex and gets no canonical (owner decision O1 pending), only its title.
 * Served by functions/elections/[[path]].js.
 */
import { binding } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { documentTitle, parseElectionsRoute, routeTitle } from '@civgraph/core/elections-app-routes.mjs';
import { resolveElectionSlugAlias } from '@civgraph/core/election-slug-aliases.js';
import { ELECTIONS_API, ELECTION_CARDS } from '../../queries/elections.js';
import { CARDS } from '../../queries/cards.js';
import { reportError } from '../_error.js';
import { previewFeatureOf, previewOn } from '../elections-preview/switch.js';

/** @typedef {import('@civgraph/storage/store.js').RecordStore} RecordStore */
/** @typedef {import('@civgraph/core/elections-app-routes.mjs').RouteNames} RouteNames */

/** The app is not public until the owner says so (the go-public patch turns this off). */
export const ELECTIONS_APP_NOINDEX = true;

const htmlEscape = (/** @type {unknown} */ value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** A string column of a row, or null. @param {Record<string, unknown> | null} row @param {string} col */
const text = (row, col) => (row && typeof row[col] === 'string' && row[col] ? /** @type {string} */ (row[col]) : null);

/**
 * The names a route's title needs, from the records.
 * @param {RecordStore} db @param {import('@civgraph/core/elections-app-routes.mjs').Route} route
 * @returns {Promise<RouteNames>}
 */
export async function routeNames(db, route) {
  if ((route.view === 'election' || route.view === 'contest') && route.election) {
    const wanted = resolveElectionSlugAlias(route.election) || route.election;
    const card = /** @type {Record<string, unknown> | null} */ (await db.first(ELECTION_CARDS.slugFor, [wanted]));
    const head = text(card, 'slug') ? /** @type {Record<string, unknown> | null} */ (await db.first(ELECTION_CARDS.head, [text(card, 'slug')])) : null;
    const election = text(head, 'title');
    if (route.view === 'election' || !route.contest || !text(head, 'key')) return { election };
    const contest = text(/** @type {Record<string, unknown> | null} */ (await db.first(ELECTIONS_API.contestNameBySlug, [text(head, 'key'), route.contest])), 'name');
    return { election, contest };
  }
  if (route.view === 'body' && route.body) return { body: text(/** @type {Record<string, unknown> | null} */ (await db.first(ELECTIONS_API.bodyName, [route.body])), 'body') };
  if (route.view === 'person' && route.person) return { person: text(/** @type {Record<string, unknown> | null} */ (await db.first(CARDS.bySlug('person_cards', 'title'), [route.person])), 'title') };
  if (route.view === 'area' && route.area) return { area: text(/** @type {Record<string, unknown> | null} */ (await db.first(ELECTIONS_API.areaName, [route.area.toLowerCase()])), 'name') };
  return {};
}

/**
 * The shell with the route's title written in (the <title>, and the share tags' titles where the
 * shell has them). String edits on our own file: a pattern that no longer matches leaves it as it was.
 * @param {string} html @param {string} title  the document title
 */
export function withTitle(html, title) {
  const t = htmlEscape(title);
  return html
    .replace(/<title>[^<]*<\/title>/i, `<title>${t}</title>`)
    .replace(/(<meta\s+property="og:title"\s+content=")[^"]*(")/i, `$1${t}$2`)
    .replace(/(<meta\s+name="twitter:title"\s+content=")[^"]*(")/i, `$1${t}$2`);
}

/**
 * GET /elections/…: the app shell with its page's title. A lookup that fails (no binding, a query
 * error) leaves the app's name: the page still loads, and the app sets the title as before.
 * @param {FunctionContext} context
 */
export async function serveElectionsShell(context) {
  const url = new URL(context.request.url);
  const assets = binding(context.env, 'ASSETS');
  const shellUrl = new URL('/apps/elections/', url.origin);
  const asset = assets?.fetch ? await assets.fetch(new Request(shellUrl)) : await fetch(shellUrl);
  const html = await asset.text();
  const route = parseElectionsRoute(url.pathname, url.search);
  // An unreleased feature's pages answer 404 unless its switch is on (the app then shows "Not found").
  const feature = previewFeatureOf(route.view);
  const hidden = !!feature && !previewOn(context.env, feature);
  /** @type {RouteNames} */
  let names = {};
  const bound = binding(context.env, 'ELECTIONS_DB');
  if (bound && route.view !== 'home' && !feature) {
    try {
      names = await routeNames(fromD1(bound), route);
    } catch (error) {
      reportError(context.env, 'elections-app-head', error);
    }
  }
  /** @type {Record<string, string>} */
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=3600' };
  if (ELECTIONS_APP_NOINDEX) headers['X-Robots-Tag'] = 'noindex, nofollow';
  // Never indexed while unreleased, whatever the app as a whole becomes.
  if (feature) headers['X-Robots-Tag'] = 'noindex, nofollow';
  if (hidden) {
    headers['Cache-Control'] = 'no-store';
    return new Response(withTitle(html, documentTitle(null)), { status: 404, headers });
  }
  return new Response(withTitle(html, documentTitle(routeTitle(route, names))), { status: asset.status === 200 ? 200 : asset.status, headers });
}
