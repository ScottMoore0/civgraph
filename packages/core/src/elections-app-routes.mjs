/**
 * The Elections app's routes and page titles, shared by the app (site/apps/elections/lib/route.js
 * re-exports them, served at /pkg/) and the Pages Function that writes each route's <title>
 * into the shell before any script runs (functions/elections/[[path]].js, plan step 1.3: page
 * titles right without JavaScript). Pure: unit tests elections-app-lib and elections-app-head.
 *
 * The app is served at /elections/ and also answers at /apps/elections/ itself (the file's own
 * address), so both prefixes route.
 *
 *   /elections/                              home: bodies and recent elections
 *   /elections/body/<body-slug>/             one body's elections
 *   /elections/<election-slug>/              an election overview
 *   /elections/<election-slug>/<contest>/    a contest: count sheet, transfers, sources
 *   /elections/pivot/ map/ compare/ swing/ notional/   the tools (state in the query string)
 *   /elections/methods/                      how the worked-out figures are made
 *   /elections/byelections/ control/          the by-election tracker, council control
 *   /elections/data/[?key=]                  the open data: downloads (CC BY 4.0) and the API (owner O-A)
 *   /elections/lookup/[?q=|?place=]          a place's constituencies and winners over time (owner O-B)
 *   /elections/records/                      closest results and records (benchmark improvement 10)
 *   /elections/voters-religion/              religion of borough voters, 1832-84 (owner, 23 Dec 2026)
 *   /elections/area/<contest-slug>/[?body=]  every contest held under one name
 *   /elections/person/<person-slug>/         a person's candidacies across bodies
 *   /elections/polls/                        polls and projections        } not public (owner, 29 Nov
 *   /elections/live/[<contest>/|operator/]   election night (live counts) } 2026): 404 unless switched on
 *                                            (packages/api/src/handlers/elections-preview/switch.js)
 */
import { currentElectionKey } from './election-date-renames.mjs';
import { retiredRoundTarget } from './election-slug-aliases.js';

export const BASES = ['/elections', '/apps/elections'];
export const TOOLS = ['pivot', 'map', 'compare', 'swing', 'notional', 'methods', 'byelections', 'control', 'data', 'lookup', 'records', 'voters-religion', 'polls'];
/** The query parameters that name an election: the tools' e, vs, a and b, the data page's key. */
const ELECTION_PARAMS = ['e', 'vs', 'a', 'b', 'key'];

/**
 * A parsed app URL: the view and its path parts, and the query (each tool's state).
 * @typedef {{ view: string, election?: string, contest?: string, body?: string, area?: string, person?: string, href?: string, query: URLSearchParams }} Route
 */

/**
 * @param {string} pathname
 * @param {string} [search]
 * @returns {Route}
 */
export function parseElectionsRoute(pathname, search = '') {
  const query = new URLSearchParams(search);
  // An election named by an old key or slug (a corrected polling date): the tools look it up in
  // the index, which has only the current one, and would otherwise open on another election.
  for (const name of ELECTION_PARAMS) {
    const value = query.get(name);
    if (value) query.set(name, currentRoundKey(currentElectionKey(value)));
  }
  let rest = String(pathname || '/');
  for (const base of BASES) {
    if (rest === base || rest.startsWith(`${base}/`)) { rest = rest.slice(base.length); break; }
  }
  const parts = rest.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } }).filter((p) => p !== 'index.html');
  if (!parts.length) return { view: 'home', query };
  if (TOOLS.includes(/** @type {string} */ (parts[0]))) return { view: /** @type {string} */ (parts[0]), query };
  if (parts[0] === 'body' && parts[1]) return { view: 'body', body: parts[1], query };
  if (parts[0] === 'area' && parts[1]) return { view: 'area', area: parts[1], query };
  if (parts[0] === 'person' && parts[1]) return { view: 'person', person: parts[1], query };
  if (parts[0] === 'live') return parts[1] ? { view: 'live', contest: parts[1], query } : { view: 'live', query };
  // A retired council round (13 Dec 2026): its one by-election, or (view 'moved') the Browse list
  // of its by-elections, where the app sends the reader.
  const round = retiredRoundTarget(/** @type {string} */ (parts[0]));
  if (round && 'list' in round) return { view: 'moved', href: `/browse/${round.list}`, query };
  const election = currentRoundKey(currentElectionKey(/** @type {string} */ (parts[0])));
  if (parts.length === 1) return { view: 'election', election, query };
  return { view: 'contest', election, contest: /** @type {string} */ (parts[1]), query };
}

/**
 * The key or slug of the one by-election a retired council round answers with, in the form it was
 * given (a key stays a key); any other value comes back as it was.
 * @param {string} value
 */
function currentRoundKey(value) {
  const round = retiredRoundTarget(value);
  if (!round || !('key' in round)) return value;
  return value.includes('__') ? round.key : round.slug;
}

/** The app's name: the title of its home page, and the end of every other page's title. */
export const APP_NAME = 'Civgraph Elections';

/**
 * Each tool's title as the page names it before any choice in the tool is read (the views keep
 * these words, and add the election chosen where they have one).
 */
export const TOOL_TITLES = Object.freeze({
  pivot: 'Pivot tables',
  map: 'Results map',
  compare: 'Compare elections',
  swing: 'Swingometer',
  notional: 'Notional results',
  methods: 'How the figures are worked out',
  byelections: 'Bye-elections and vacancies',
  control: 'Council control',
  data: 'Data and API',
  lookup: 'Look up a place',
  records: 'Closest results and records',
  'voters-religion': 'Religion of borough voters, 1832–84',
  polls: 'Polls and projections',
});

/** The election-night page's title (/elections/live/). */
export const LIVE_TITLE = 'Election night';

/** The document title of a view's title: "<title> - Civgraph Elections", or the app's name. @param {string | null | undefined} title */
export const documentTitle = (title) => (title ? `${title} - ${APP_NAME}` : APP_NAME);

/** A contest page's title: "<contest> – <election>". @param {string} contest @param {string} election */
export const contestTitle = (contest, election) => `${contest} – ${election}`;

/**
 * The names a route's title needs, looked up by the caller: the election's title, the contest's,
 * the body's, the person's or the area's name. A name that cannot be found is null.
 * @typedef {{ election?: string | null, contest?: string | null, body?: string | null, person?: string | null, area?: string | null }} RouteNames
 */

/**
 * The title of a route's page, as the app's view names it once it has drawn (a tool's title
 * before any choice is read); null for the home page, or when a name the title needs is missing
 * (the app's name stands).
 * @param {Route} route @param {RouteNames} names
 * @returns {string | null}
 */
export function routeTitle(route, names) {
  if (Object.hasOwn(TOOL_TITLES, route.view)) return TOOL_TITLES[/** @type {keyof typeof TOOL_TITLES} */ (route.view)];
  if (route.view === 'live') return LIVE_TITLE;
  if (route.view === 'election') return names.election || null;
  if (route.view === 'contest') return names.contest && names.election ? contestTitle(names.contest, names.election) : (names.election || null);
  if (route.view === 'body') return names.body || null;
  if (route.view === 'person') return names.person || null;
  if (route.view === 'area') return names.area || null;
  return null;
}

/**
 * The app's own description: the home page's, and any page whose names the records do not hold
 * (site/apps/elections/index.template.html carries the same words).
 */
export const APP_DESCRIPTION = 'Election results for Ireland and Northern Ireland: seats, votes, full STV count sheets and transfers, pivot tables, maps and comparisons, each figure with its source.';

/**
 * Each record page's description, for search results and link previews (plan step 1.3, written
 * by the Pages Function before any script runs; w46-elections-ready). {election}, {contest},
 * {body}, {person} and {area} are the names the records hold. Keys of
 * data/i18n/strings/elections.txt.
 */
export const ROUTE_DESCRIPTIONS = Object.freeze({
  election: 'Results of the {election}: seats and votes by party, and each contest with its sources.',
  contest: '{contest} at the {election}: the candidates, their votes and the count, with the sources of each figure.',
  body: 'The elections of {body} on file at Civgraph, with their dates, seats and results.',
  person: '{person}: the candidacies on file at Civgraph, with votes and results.',
  area: 'The contests held as {area} on file at Civgraph, with candidates, votes and results.',
});

/**
 * The description of a route's page: the record page's own where the names it needs are held,
 * else the app's.
 * @param {Route} route @param {RouteNames} names
 * @returns {string}
 */
export function routeDescription(route, names) {
  const fill = (/** @type {string} */ pattern, /** @type {Record<string, string>} */ values) => pattern.replace(/\{(\w+)\}/g, (m, k) => values[k] ?? m);
  if (route.view === 'contest' && names.contest && names.election) return fill(ROUTE_DESCRIPTIONS.contest, { contest: names.contest, election: names.election });
  if ((route.view === 'election' || route.view === 'contest') && names.election) return fill(ROUTE_DESCRIPTIONS.election, { election: names.election });
  if (route.view === 'body' && names.body) return fill(ROUTE_DESCRIPTIONS.body, { body: names.body });
  if (route.view === 'person' && names.person) return fill(ROUTE_DESCRIPTIONS.person, { person: names.person });
  if (route.view === 'area' && names.area) return fill(ROUTE_DESCRIPTIONS.area, { area: names.area });
  return APP_DESCRIPTION;
}

/**
 * The path a route's page is known by (its canonical address): always under /elections/, never
 * the file address /apps/elections/, with no query (a tool's state), and with the election's
 * own slug where an old one or a key was asked for (`electionSlug`, from the records).
 * @param {Route} route @param {string | null} [electionSlug]
 * @returns {string}
 */
export function routePath(route, electionSlug = null) {
  const seg = (/** @type {string | undefined} */ s) => encodeURIComponent(String(s || ''));
  const base = BASES[0];
  if (route.view === 'home') return `${base}/`;
  if (TOOLS.includes(route.view)) return `${base}/${route.view}/`;
  if (route.view === 'live') return route.contest ? `${base}/live/${seg(route.contest)}/` : `${base}/live/`;
  if (route.view === 'body') return `${base}/body/${seg(route.body)}/`;
  if (route.view === 'area') return `${base}/area/${seg(route.area)}/`;
  if (route.view === 'person') return `${base}/person/${seg(route.person)}/`;
  if (route.view === 'moved') return String(route.href);
  const election = seg(electionSlug || route.election);
  if (route.view === 'contest') return `${base}/${election}/${seg(route.contest)}/`;
  return `${base}/${election}/`;
}
