/**
 * The Elections app's page heads before any script runs (plan step 1.3): the shell the app serves
 * at every /elections/ address (site/apps/elections/index.html) gets the <title> its view would
 * set, from the route (core elections-app-routes) and the names the records hold: the election's
 * title, the contest's, the body's, the person's or the area's; and the page's description, its
 * canonical address and its share tags' description and address (w46-elections-ready). The
 * app's pages are canonical, not Browse's (owner decision O1, 28 Nov 2026).
 *
 * The app is public (owner's approval; the go-public change set, docs/tasks/elections-go-public.patch):
 * its answers carry no noindex, and the head fills the shell's canonical link and share tags and
 * adds the page's structured data (JSON-LD).
 * Served by functions/elections/[[path]].js.
 */
import { SITE, binding } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { documentTitle, parseElectionsRoute, routeDescription, routePath, routeTitle } from '@civgraph/core/elections-app-routes.mjs';
import { resolveElectionSlugAlias } from '@civgraph/core/election-slug-aliases.js';
import { ELECTIONS_API, ELECTION_CARDS } from '../../queries/elections.js';
import { CARDS } from '../../queries/cards.js';
import { reportError } from '../_error.js';
import { blobStore } from '@civgraph/storage/blob-bindings.js';
import { lookupHtml, lookupQuery } from '@civgraph/core/place-lookup.mjs';
import { lookupAnswer } from './lookup.js';
import { previewFeatureOf, previewOn } from '../elections-preview/switch.js';

/** @typedef {import('@civgraph/storage/store.js').RecordStore} RecordStore */
/** @typedef {import('@civgraph/core/elections-app-routes.mjs').RouteNames} RouteNames */
/**
 * The names a route's head needs, and for an election or a contest its own slug (an old slug or
 * a key asked for is answered at the current one), date and body.
 * @typedef {RouteNames & { slug?: string | null, date?: string | null, organizer?: string | null }} HeadNames
 */
/**
 * A page's head: title, description, canonical address and structured data (null for none).
 * @typedef {{ title: string, description: string, canonical: string, jsonLd: Record<string, unknown> | null }} Head
 */

/** The app is public (owner's approval): no noindex on its pages. */
export const ELECTIONS_APP_NOINDEX = false;

const htmlEscape = (/** @type {unknown} */ value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** A string column of a row, or null. @param {Record<string, unknown> | null} row @param {string} col */
const text = (row, col) => (row && typeof row[col] === 'string' && row[col] ? /** @type {string} */ (row[col]) : null);

/**
 * The names a route's title needs, from the records.
 * @param {RecordStore} db @param {import('@civgraph/core/elections-app-routes.mjs').Route} route
 * @returns {Promise<HeadNames>}
 */
export async function routeNames(db, route) {
  if ((route.view === 'election' || route.view === 'contest') && route.election) {
    const wanted = resolveElectionSlugAlias(route.election) || route.election;
    const card = /** @type {Record<string, unknown> | null} */ (await db.first(ELECTION_CARDS.slugFor, [wanted]));
    const slug = text(card, 'slug');
    const head = slug ? /** @type {Record<string, unknown> | null} */ (await db.first(ELECTION_CARDS.head, [slug])) : null;
    const election = text(head, 'title');
    const facts = { slug: election ? slug : null, date: text(head, 'date'), organizer: text(head, 'body') };
    if (route.view === 'election' || !route.contest || !text(head, 'key')) return { election, ...facts };
    const contest = text(/** @type {Record<string, unknown> | null} */ (await db.first(ELECTIONS_API.contestNameBySlug, [text(head, 'key'), route.contest])), 'name');
    return { election, contest, ...facts };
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
 * A route's head (pure): its title, its description (core routeDescription), its canonical
 * address under /elections/ (core routePath, at the election's own slug where one was found), and,
 * when `structured`, schema.org data for an election or a contest page (an Event, as Browse's
 * election pages give, packages/ui/src/templates/records/election.js) or the home page (a
 * WebSite).
 * @param {import('@civgraph/core/elections-app-routes.mjs').Route} route @param {HeadNames} names
 * @param {{ origin: string, structured: boolean, title?: string | null }} opts  title: the page's own, where it is not the route's (the lookup's place)
 * @returns {Head}
 */
export function routeHead(route, names, { origin, structured, title = null }) {
  const pageTitle = title ?? routeTitle(route, names);
  const canonical = `${origin}${routePath(route, names.slug || null)}`;
  const description = routeDescription(route, names);
  /** @type {Record<string, unknown> | null} */
  let jsonLd = null;
  if (structured && route.view === 'home') jsonLd = { '@context': 'https://schema.org', '@type': 'WebSite', name: documentTitle(null), url: canonical, description };
  if (structured && (route.view === 'election' || route.view === 'contest') && names.election && pageTitle) {
    jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: pageTitle,
      url: canonical,
      description,
      ...(names.date ? { startDate: names.date } : {}),
      ...(route.view === 'contest' && names.contest ? { location: { '@type': 'Place', name: names.contest } } : {}),
      ...(names.organizer ? { organizer: { '@type': 'Organization', name: names.organizer } } : {}),
    };
  }
  return { title: documentTitle(pageTitle), description, canonical, jsonLd };
}

/**
 * The shell with a page's head written in: its title (withTitle), its description in the
 * description and share tags, its canonical address in the canonical link and og:url, and its
 * structured data before </head>. String edits on our own file: a tag the shell does not have is
 * not added (the hidden app's shell has no canonical or share tags), and a pattern that no longer
 * matches leaves it as it was.
 * @param {string} html @param {Head} head
 */
export function withHead(html, head) {
  const d = htmlEscape(head.description);
  const c = htmlEscape(head.canonical);
  const out = withTitle(html, head.title)
    .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/i, `$1${d}$2`)
    .replace(/(<meta\s+property="og:description"\s+content=")[^"]*(")/i, `$1${d}$2`)
    .replace(/(<meta\s+name="twitter:description"\s+content=")[^"]*(")/i, `$1${d}$2`)
    .replace(/(<link\s+rel="canonical"\s+href=")[^"]*(")/i, `$1${c}$2`)
    .replace(/(<meta\s+property="og:url"\s+content=")[^"]*(")/i, `$1${c}$2`);
  if (!head.jsonLd) return out;
  // JSON in a <script> must not be able to close it: escape every "<" (as the shell template does).
  const ld = `<script type="application/ld+json">${JSON.stringify(head.jsonLd).replace(/</g, '\\u003c')}</script>`;
  return out.replace(/<\/head>/i, () => `${ld}\n</head>`);
}

/**
 * GET /elections/…: the app shell with its page's head (routeHead, withHead). A lookup that fails (no binding, a query
 * error) leaves the app's name: the page still loads, and the app sets the title as before.
 * @param {FunctionContext} context
 */
export async function serveElectionsShell(context) {
  const url = new URL(context.request.url);
  // The place lookup keeps no more of a postcode than its sector: an address with a full postcode
  // (a form sent without JavaScript) goes to the same page with the sector only.
  const reduced = lookupRedirect(url);
  if (reduced) return reduced;
  // A retired council round of several by-elections (13 Dec 2026): the Browse list of them, as
  // its Browse page does.
  const early = parseElectionsRoute(url.pathname, url.search);
  if (early.view === 'moved' && early.href) return Response.redirect(new URL(early.href, url.origin).toString(), 301);
  const assets = binding(context.env, 'ASSETS');
  const shellUrl = new URL('/apps/elections/', url.origin);
  const asset = assets?.fetch ? await assets.fetch(new Request(shellUrl)) : await fetch(shellUrl);
  const html = await asset.text();
  const route = early;
  // An unreleased feature's pages answer 404 unless its switch is on (the app then shows "Not found").
  const feature = previewFeatureOf(route.view);
  const hidden = !!feature && !previewOn(context.env, feature);
  /** @type {HeadNames} */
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
  let page = html;
  let title = routeTitle(route, names);
  if (route.view === 'lookup') {
    const done = await lookupPage(context, url, bound);
    page = withView(page, done.body);
    if (done.place) title = `${done.place} – ${title}`;
  }
  const head = routeHead(route, names, { origin: SITE.origin, structured: !ELECTIONS_APP_NOINDEX, title });
  return new Response(withHead(page, head), { status: asset.status === 200 ? 200 : asset.status, headers });
}

/**
 * The place lookup's page, written into the shell so it reads without JavaScript (owner O-B,
 * 29 Nov 2026): the form, and the answer to the address's q= or place=. The app's view takes the
 * same page over (site/apps/elections/views/lookup.js).
 * @param {FunctionContext} context @param {URL} url
 * @param {Parameters<typeof fromD1>[0] | null | undefined} bound  the ELECTIONS_DB binding
 * @returns {Promise<{ body: string, place: string | null }>}
 */
export async function lookupPage(context, url, bound) {
  const bucket = blobStore(context.env, 'MAPS_BUCKET');
  const asked = url.searchParams.has('q') || url.searchParams.has('place');
  const query = lookupQuery(url.searchParams.get('q') || '');
  if (!bound || !bucket) return { body: lookupHtml(null, { unavailable: asked, query }), place: null };
  try {
    const answer = asked ? await lookupAnswer(fromD1(bound), bucket, { q: url.searchParams.get('q'), place: url.searchParams.get('place') }) : null;
    if (asked && !answer) return { body: lookupHtml(null, { unavailable: true, query }), place: null };
    return { body: lookupHtml(answer), place: answer?.place?.name || null };
  } catch (error) {
    reportError(context.env, 'elections-lookup-page', error);
    return { body: lookupHtml(null, { unavailable: true, query }), place: null };
  }
}

/**
 * A 302 to the lookup page with q= cut to what the lookup uses (a postcode's sector, spaces
 * folded), or null when q= is already that or the address is not the lookup.
 * @param {URL} url
 * @returns {Response | null}
 */
export function lookupRedirect(url) {
  if (parseElectionsRoute(url.pathname, url.search).view !== 'lookup' || !url.searchParams.has('q')) return null;
  const q = url.searchParams.get('q') || '';
  const kept = lookupQuery(q);
  if (kept === q) return null;
  const target = new URL(url);
  target.searchParams.set('q', kept);
  return new Response(null, { status: 302, headers: { Location: target.pathname + target.search, 'Cache-Control': 'no-store' } });
}

/**
 * The shell with a page's HTML in place of its loading line (the app's view container). A
 * pattern that no longer matches leaves the shell as it was.
 * @param {string} shell @param {string} body
 */
export function withView(shell, body) {
  return shell.replace(/(<div id="el-view"[^>]*>)[\s\S]*?(<\/div>\s*<\/main>)/, (_, open, close) => `${open.replace('>', ' data-ssr="lookup">')}${body}${close}`);
}
