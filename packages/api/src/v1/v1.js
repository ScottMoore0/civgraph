/**
 * Version 1 of the public API: /api/v1/*.
 *
 * REFACTOR-PLAN.md item 5. Each route is the existing /_api route, delegated to unchanged
 * (packages/api/src/v1/delegate.js): the same handler module, the same parameters, the same
 * answer, byte for byte. /_api/* stays as it is, for good, as the alias the site's own pages
 * call; /api/v1/* is the address to publish and keep stable.
 *
 * THE CONTRACT. A v1 route's parameters and answer shape do not change incompatibly. Adding a
 * parameter, a view or a field is compatible; removing or renaming one, or changing a type or a
 * meaning, is a v2 (a new file beside this one, with its own table), and v1 keeps answering.
 * api-v1.test.mjs holds every route here to its legacy handler and every /_api
 * route file to a decision: in v1, or in EXCLUDED with a reason.
 *
 * Adding a route: import the handler module, add a row (legacy path, summary, parameters), and
 * the test, the index document and the router pick it up. A handler under a catch-all file
 * ([[path]].js) is `catchAll: true`, and the segments after the route reach it as params.path.
 */
import * as catalogue from '../handlers/catalogue/index.js';
import * as dataIndex from '../handlers/data-index/index.js';
import * as elections from '../handlers/elections/index.js';
import * as find from '../handlers/find/index.js';
import * as graph from '../handlers/graph/index.js';
import * as layers from '../handlers/layers/[[path]].js';
import * as lists from '../handlers/lists/index.js';
import * as parties from '../handlers/parties/index.js';
import * as persons from '../handlers/persons/index.js';
import * as proniCount from '../handlers/proni/count.js';
import * as proniExport from '../handlers/proni/export.js';
import * as proniNode from '../handlers/proni/node.js';
import * as proniSearch from '../handlers/proni/search.js';
import * as librariesExport from '../handlers/libraries/export.js';
import * as librariesRecord from '../handlers/libraries/record.js';
import * as librariesSearch from '../handlers/libraries/search.js';
import * as qubExport from '../handlers/qub/export.js';
import * as qubRecord from '../handlers/qub/record.js';
import * as qubSearch from '../handlers/qub/search.js';
import * as registerInterests from '../handlers/register-interests/index.js';
import * as search from '../handlers/search.js';
import * as sources from '../handlers/sources/index.js';
import * as speechesMeta from '../handlers/speeches/meta.js';
import * as speechesSearch from '../handlers/speeches/search.js';
import * as speechesSpeech from '../handlers/speeches/speech.js';
import * as spatial from '../handlers/spatial.js';
import * as stats from '../handlers/stats/index.js';
import * as votes from '../handlers/votes/index.js';
import { jsonAnswer, versionStatus } from './delegate.js';
import { CONTRACTS } from './contracts/v1.js';
import { openApiDocument } from './openapi.js';
import { API, SITE, binding } from '@civgraph/config';

export const VERSION = 'v1';
export const PREFIX = API.prefix(VERSION);
export const LEGACY_PREFIX = API.legacyPrefix;

/**
 * @typedef {object} V1Route
 * @property {HandlerModule} module  the /_api handler module
 * @property {string} legacy         its /_api path
 * @property {string} summary
 * @property {string[]} parameters   the query parameters it reads
 * @property {boolean} [catchAll]    a catch-all route: the segments after it reach the handler
 * @property {'LIBRARY_DB'} [needs]   the binding without which the route answers 404 and is left out of
 *                                   the index and the OpenAPI document (publishedRoutes)
 */
/**
 * A /_api handler module, as far as delegate() calls it.
 * @typedef {{ onRequestGet?: import('../types.js').ApiHandler, onRequest?: import('../types.js').ApiHandler }} HandlerModule
 */
/**
 * @param {HandlerModule} module
 * @param {string} legacy
 * @param {string} summary
 * @param {string[]} [parameters]
 * @param {{ catchAll?: boolean, needs?: 'LIBRARY_DB' }} [extra]
 * @returns {Readonly<V1Route>}
 */
const route = (module, legacy, summary, parameters = [], extra = {}) => Object.freeze({ module, legacy, summary, parameters, ...extra });

/** v1 route (path under /api/v1) -> its handler and legacy path. */
export const ROUTES = Object.freeze({
  elections: route(elections, '/_api/elections', 'Elections, contests, candidates and counts',
    ['body', 'key', 'slug', 'constituency', 'constituencyName', 'contest', 'format', 'lite', 'view', 'decade', 'q', 'limit', 'offset', 'person', 'place']),
  persons: route(persons, '/_api/persons', 'People: search, list and one record with candidacies and votes',
    ['slug', 'q', 'limit', 'offset', 'facets', 'view', 'body', 'decade', 'elected', 'party', 'sort', 'format']),
  parties: route(parties, '/_api/parties', 'Parties: the list, one party, its profile, its members, ballot-label folds',
    ['slug', 'view', 'limit', 'offset']),
  sources: route(sources, '/_api/sources', 'Catalogued sources and their citations',
    ['slug', 'q', 'limit', 'offset', 'provider', 'category', 'publicationStatus', 'view', 'sort', 'format']),
  'register-interests': route(registerInterests, '/_api/register-interests', 'Registers of members\' interests',
    ['slug', 'q', 'limit', 'offset', 'memberName', 'electedBody', 'category', 'view', 'sort', 'format']),
  votes: route(votes, '/_api/votes', 'Parliamentary divisions and how members voted',
    ['view', 'division', 'shard', 'person', 'party', 'body', 'term', 'year', 'limit', 'offset']),
  graph: route(graph, '/_api/graph', 'The semantic graph: entities and statements',
    ['entity', 'browse', 'slug', 'q', 'limit', 'offset', 'related', 'view']),
  stats: route(stats, '/_api/stats', 'Headline counts of the records'),
  find: route(find, '/_api/find', 'Browse search: every record type at once, by label and aliases, with counts by type',
    ['q', 'type', 'view', 'limit', 'offset']),
  lists: route(lists, '/_api/lists', 'Browse\'s Elections and Maps lists: a page, filtered, faceted and sorted, or the whole list as CSV',
    ['type', 'q', 'scope', 'group', 'body', 'category', 'kind', 'provider', 'show', 'from', 'to', 'sort', 'dir', 'limit', 'offset', 'facets', 'format']),
  catalogue: route(catalogue, '/_api/catalogue', 'The map catalogue',
    ['id', 'slug', 'category', 'visible', 'view']),
  layers: route(layers, '/_api/layers', 'Map layers: the full metadata, the startup index, each layer record and its duplicate-id sidecar',
    ['view'], { catchAll: true }),
  search: route(search, '/_api/search', 'Map features by name', ['q', 'limit']),
  spatial: route(spatial, '/_api/spatial', 'Map features of one map (or several, mapIds) in a bounding box', ['mapId', 'mapIds', 'bbox']),
  'data-index': route(dataIndex, '/_api/data-index', 'The published files on data.civgraph.net, by prefix',
    ['prefix', 'cursor', 'limit']),
  'proni/node': route(proniNode, '/_api/proni/node', 'PRONI eCatalogue: the fonds, or one node with its ancestors and children', ['ref']),
  'proni/search': route(proniSearch, '/_api/proni/search', 'PRONI eCatalogue full-text search',
    ['q', 'fields', 'letter', 'from', 'to', 'top', 'level', 'access', 'sort', 'dir', 'limit', 'offset']),
  'proni/count': route(proniCount, '/_api/proni/count', 'PRONI eCatalogue: the number of matches, by level',
    ['q', 'fields', 'letter', 'from', 'to', 'top', 'level', 'access']),
  'proni/export': route(proniExport, '/_api/proni/export', 'PRONI eCatalogue: matches as CSV',
    ['q', 'fields', 'letter', 'from', 'to', 'top', 'level', 'access']),
  // The Independent QUB Catalogue (27 Nov 2026): answers 503 where QUB_DB is not bound (bound in production since 27 Nov 2026).
  'qub/search': route(qubSearch, '/_api/qub/search', 'QUB Library catalogue search, by default within Civgraph scope',
    ['q', 'scope', 'tag', 'format', 'from', 'to', 'sort', 'dir', 'limit', 'offset']),
  'qub/record': route(qubRecord, '/_api/qub/record', 'QUB Library catalogue: one record with its QUB link, or the figures', ['id']),
  'qub/export': route(qubExport, '/_api/qub/export', 'QUB Library catalogue: matches as CSV (at most 50,000 rows)',
    ['q', 'scope', 'tag', 'format', 'from', 'to']),
  // The combined Irish university libraries catalogue (28 Nov 2026): answers 404, and is in neither the index nor the
  // OpenAPI document, where LIBRARY_DB is not bound (not bound anywhere yet; owner, 27 Dec 2026).
  'libraries/search': route(librariesSearch, '/_api/libraries/search', 'Irish university library catalogues (QUB, University of Galway, UL, DCU), within Civgraph scope: works with their Held by lists',
    ['q', 'tag', 'format', 'lib', 'from', 'to', 'sort', 'dir', 'limit', 'offset'], { needs: 'LIBRARY_DB' }),
  'libraries/record': route(librariesRecord, '/_api/libraries/record', 'Irish university library catalogues: one library record with its Held by list, or the figures', ['lib', 'id'], { needs: 'LIBRARY_DB' }),
  'libraries/export': route(librariesExport, '/_api/libraries/export', 'Irish university library catalogues: matches as CSV (at most 50,000 rows)',
    ['q', 'tag', 'format', 'lib', 'from', 'to'], { needs: 'LIBRARY_DB' }),
  // The Lawmakers app's speech search (28 Nov 2026): answers 503 for a chamber whose database is not bound (none is yet).
  'speeches/search': route(speechesSearch, '/_api/speeches/search', 'Speeches in one chamber: full-text search with speaker, party, language and year filters',
    ['body', 'q', 'speaker', 'party', 'lang', 'from', 'to', 'sort', 'limit', 'offset']),
  'speeches/speech': route(speechesSpeech, '/_api/speeches/speech', 'One speech in the context of its debate section', ['body', 'id']),
  'speeches/meta': route(speechesMeta, '/_api/speeches/meta', 'What a chamber’s speech search holds: figures, speakers, parties, years', ['body']),
});

/**
 * /_api route files deliberately NOT in the public versioned API, with why. The test fails on
 * any /_api route that is in neither list.
 */
export const EXCLUDED = Object.freeze({
  '/_api/auth/status': 'the signed-in contributor\'s session; part of the contribution workflow, not data',
  '/_api/contributions/*': 'the authenticated contribution workflow (submit, review, intake); writes, not a public data API',
  '/_api/rum': 'browser performance telemetry (POST); not data',
  '/_api/elections-preview/*': 'unreleased Elections features (polls, election night) behind switches that are off in production (owner, 29 Nov 2026); each joins v1 with its contract when the owner makes it public',
});

/**
 * The routes an environment serves: all of them but those whose database is not bound there
 * (`needs`). The index, the OpenAPI document and llms.txt name these and no others.
 * @param {object | null | undefined} [env]  the Function's env; none: a site with no such database
 * @returns {Readonly<Record<string, Readonly<V1Route>>>}
 */
export function publishedRoutes(env) {
  return Object.fromEntries(Object.entries(ROUTES).filter(([, r]) => !r.needs || binding(env, r.needs)));
}

/**
 * The /api/v1 index document: what v1 holds and where each route came from.
 * @param {object | null | undefined} [env]
 */
export function indexDocument(env) {
  return {
    api: SITE.name,
    version: VERSION,
    status: versionStatus(V1),
    compatibility: 'Routes, parameters and answer shapes in v1 change only compatibly (additions). An incompatible change is a new version; v1 keeps answering.',
    legacyPrefix: LEGACY_PREFIX,
    openapi: `${PREFIX}/openapi.json`,
    methods: ['GET', 'HEAD'],
    endpoints: Object.entries(publishedRoutes(env)).map(([path, r]) => ({
      path: `${PREFIX}/${path}`,
      legacy: r.legacy,
      summary: r.summary,
      parameters: r.parameters,
      ...(r.catchAll ? { subpaths: true } : {}),
    })),
  };
}

/**
 * The OpenAPI 3.1 document of v1: the route table and the contracts (contracts/v1.js).
 * @param {object | null | undefined} [env]
 */
export const openApi = (env) => openApiDocument({ version: VERSION, prefix: PREFIX, routes: publishedRoutes(env), contracts: CONTRACTS }, SITE);

export const V1 = Object.freeze({
  version: VERSION,
  prefix: PREFIX,
  legacyPrefix: LEGACY_PREFIX,
  routes: ROUTES,
  contracts: CONTRACTS,
  index: (/** @type {import('../types.js').ApiContext} */ context) => jsonAnswer(indexDocument(context.env)),
  /** Documents about the version, served at <prefix>/<name> before any route is matched. */
  documents: Object.freeze({ 'openapi.json': (/** @type {import('../types.js').ApiContext} */ context) => jsonAnswer(openApi(context.env)) }),
  /**
   * The version that replaces this one, once it exists ({ version, prefix, routes }); null
   * while v1 is current. With a successor, every v1 answer for a route the successor also
   * serves carries `Link: <successor path>; rel="successor-version"` (delegate.js).
   */
  successor: null,
  /** An HTTP date for a `Sunset` header: only by the owner's decision. null: no sunset. */
  sunset: null,
});
