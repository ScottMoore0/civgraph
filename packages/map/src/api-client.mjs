/**
 * The map app's one API client (docs/ARCHITECTURE-RULES.md R4 and R5): every /_api address the map
 * app (packages/map/app/ and packages/map/src/) asks for, and a function per request it makes.
 *
 * Moved here from the call sites without changing behaviour (w55-rf-t3a, 15 Dec 2026): the same
 * addresses, spelled the same way, and the same request options. Each request function returns the
 * fetch Response untouched, so the caller keeps its own handling of a 404, a failed status or a
 * network error; only json() is typed, by the endpoint's v1 contract (ApiV1 in packages/types)
 * where the endpoint has one. fetch is read from the global object at call time, so a test that
 * stubs it sees every request.
 *
 * The election pane's loader (election/transport.mjs) and the catalogue's later requests
 * (catalogue/index.js) are built from the addresses here, and the build writes RUM_URL into the
 * page's inline beacon (scripts/lib/page-templates.mjs API_ADDRESSES). The Elections app
 * (site/apps/elections/) has its own client, lib/api.js.
 */

/** @typedef {import('../../types/index.js').ApiV1.SearchResultsAnswer} SearchResultsAnswer */
/** @typedef {import('../../types/index.js').ApiV1.SpatialFeaturesAnswer} SpatialFeaturesAnswer */
/** @typedef {import('../../types/index.js').ApiV1.SpatialBatchAnswer} SpatialBatchAnswer */
/** @typedef {import('../../types/index.js').ApiV1.CatalogueDocumentAnswer} CatalogueDocumentAnswer */
/** @typedef {import('../../types/index.js').ApiV1.CataloguePaneCoreAnswer} CataloguePaneCoreAnswer */
/** @typedef {import('../../types/index.js').ApiV1.PartiesListAnswer} PartiesListAnswer */
/** @typedef {import('../../types/index.js').ApiV1.PartiesRecordAnswer} PartiesRecordAnswer */
/** @typedef {import('../../types/index.js').ApiV1.PartiesMembersAnswer} PartiesMembersAnswer */
/** @typedef {import('../../types/index.js').ApiV1.PersonsRecordAnswer} PersonsRecordAnswer */
/** @typedef {import('../../types/index.js').ApiV1.PersonsListAnswer} PersonsListAnswer */

/**
 * A fetch Response whose json() resolves to the endpoint's answer (`{ json } & Response`, in that
 * order, so json() is the typed one). It is still a Response wherever one is expected.
 * @template T
 * @typedef {{ json(): Promise<T> } & Response} ApiResponse
 */

/**
 * Who is signed in, as /_api/auth/status and /_api/contributions/whoami give it (not records
 * answers, so not in v1: config/architecture.json C9 ignoreRoutes).
 * @typedef {{ auth?: { authenticated?: boolean, allowed?: boolean, loginUrl?: string | null, email?: string } }} AuthAnswer
 */
/**
 * What the review queue answers (/_api/contributions/submit).
 * @typedef {{ ok?: boolean, dryRun?: { errors?: string[] }, hint?: string, error?: string, submission?: { id?: string } }} ContributionSubmitAnswer
 */

// --- Layers -------------------------------------------------------------------------------------

/** The full render metadata (renderer/config.js METADATA_URL, the metadata service's default). */
export const LAYERS_URL = '/_api/layers';
/** The startup map index the app loads (packages/map/app/app.js). */
export const LAYERS_INDEX_URL = '/_api/layers?view=index';

// --- Feature search and the spatial index -------------------------------------------------------

/**
 * Feature search.
 * @param {string} query
 * @param {number} limit
 */
export function searchUrl(query, limit) {
  return `/_api/search?q=${encodeURIComponent(query)}&limit=${limit}`;
}

/**
 * @param {string} query
 * @param {number} limit
 * @returns {Promise<ApiResponse<SearchResultsAnswer>>}
 */
export function fetchSearch(query, limit) {
  return fetch(searchUrl(query, limit));
}

/**
 * One map's spatial index.
 * @param {string} mapId
 */
export function spatialUrl(mapId) {
  return `/_api/spatial?mapId=${encodeURIComponent(mapId)}`;
}

/**
 * @param {string} mapId
 * @returns {Promise<ApiResponse<SpatialFeaturesAnswer>>}
 */
export function fetchSpatial(mapId) {
  return fetch(spatialUrl(mapId));
}

/**
 * Several maps' spatial indexes in one request (packages/api/src/handlers/spatial.js MAX_BATCH_MAPS
 * caps how many).
 * @param {string[]} mapIds
 */
export function spatialBatchUrl(mapIds) {
  return `/_api/spatial?mapIds=${mapIds.map(encodeURIComponent).join(',')}`;
}

/**
 * @param {string[]} mapIds
 * @returns {Promise<ApiResponse<SpatialBatchAnswer>>}
 */
export function fetchSpatialBatch(mapIds) {
  return fetch(spatialBatchUrl(mapIds));
}

// --- The catalogue ------------------------------------------------------------------------------

/** The whole catalogue document (data-service.js). */
export const CATALOGUE_URL = '/_api/catalogue';
/** The catalogue pane without its contest index and its maps' notes: its first load (catalogue/flag.js). */
export const CATALOGUE_PANE_CORE_URL = '/_api/catalogue?view=pane-core';
/** The contest index, read on the first search. */
export const CATALOGUE_CONTESTS_URL = '/_api/catalogue?view=contests';
/** The maps' notes, read when a row is first opened. */
export const CATALOGUE_MAP_NOTES_URL = '/_api/catalogue?view=map-notes';
/** The maps' own descriptions and the rows' source lists, read when a map's Details page first opens. */
export const CATALOGUE_MAP_ABOUT_URL = '/_api/catalogue?view=map-about';
/** The places search index. */
export const CATALOGUE_PLACES_URL = '/_api/catalogue?view=places';
/** The people search index. */
export const CATALOGUE_PEOPLE_URL = '/_api/catalogue?view=people';

/** @returns {Promise<ApiResponse<CatalogueDocumentAnswer>>} */
export function fetchCatalogue() {
  return fetch(CATALOGUE_URL, { headers: { Accept: 'application/json' } });
}

/** @returns {Promise<ApiResponse<CataloguePaneCoreAnswer>>} */
export function fetchCataloguePaneCore() {
  return fetch(CATALOGUE_PANE_CORE_URL, { cache: 'no-cache' });
}

// --- Parties and persons ------------------------------------------------------------------------

/** @returns {Promise<ApiResponse<PartiesListAnswer>>} every party, as Browse lists them */
export function fetchParties() {
  return fetch('/_api/parties', { cache: 'default' });
}

/**
 * One party (404 when there is no such party).
 * @param {string} slug
 * @returns {Promise<ApiResponse<PartiesRecordAnswer>>}
 */
export function fetchParty(slug) {
  return fetch(`/_api/parties?slug=${encodeURIComponent(slug)}`, { cache: 'default' });
}

/**
 * A page of a party's members view.
 * @param {string} slug
 * @param {{ limit: number, offset?: number }} page  offset 0 is left out of the address
 * @returns {Promise<ApiResponse<PartiesMembersAnswer>>}
 */
export function fetchPartyMembers(slug, { limit, offset = 0 }) {
  const params = new URLSearchParams({ slug, view: 'members', limit: String(limit) });
  if (offset) params.set('offset', String(offset));
  return fetch(`/_api/parties?${params}`, { cache: 'default' });
}

/**
 * One person (404 when there is no such person).
 * @param {string} slug
 * @returns {Promise<ApiResponse<PersonsRecordAnswer>>}
 */
export function fetchPerson(slug) {
  return fetch(`/_api/persons?slug=${encodeURIComponent(slug)}`, { cache: 'default' });
}

/**
 * Persons by name.
 * @param {string} query
 * @param {number} limit
 * @returns {Promise<ApiResponse<PersonsListAnswer>>}
 */
export function fetchPersonSearch(query, limit) {
  return fetch(`/_api/persons?q=${encodeURIComponent(query)}&limit=${limit}`, { cache: 'default' });
}

/**
 * A page of the persons who stood under any of a party's names.
 * @param {string[]} partyNames
 * @param {{ limit: number, offset?: number }} page  offset 0 is left out of the address
 * @returns {Promise<ApiResponse<PersonsListAnswer>>}
 */
export function fetchPartyPersons(partyNames, { limit, offset = 0 }) {
  const params = new URLSearchParams();
  for (const name of partyNames) params.append('party', name);
  params.set('limit', String(limit));
  if (offset) params.set('offset', String(offset));
  return fetch(`/_api/persons?${params}`, { cache: 'default' });
}

// --- Elections (the election pane's loader, election/transport.mjs) ------------------------------

/** The election manifest from the elections API. */
export const ELECTIONS_MANIFEST_URL = '/_api/elections?view=manifest';

/**
 * An election's results bundle, lite.
 * @param {string} key
 */
export function electionBundleUrl(key) {
  return `/_api/elections?key=${encodeURIComponent(key)}&format=bundle&lite=1`;
}

/**
 * Where an election's results came from.
 * @param {string} key
 */
export function electionProvenanceUrl(key) {
  return `/_api/elections?key=${encodeURIComponent(key)}&view=provenance`;
}

/**
 * One constituency's count detail (seq as given, not encoded).
 * @param {string} key
 * @param {number | string} seq
 */
export function electionConstituencyUrl(key, seq) {
  return `/_api/elections?key=${encodeURIComponent(key)}&constituency=${seq}`;
}

/**
 * Where a contest's original sources come from (view=citations), or, with no seq, an election's
 * distinct sources.
 * @param {string} key
 * @param {number | string | null} [seq]
 */
export function electionCitationsUrl(key, seq = null) {
  const base = `/_api/elections?view=citations&key=${encodeURIComponent(key)}`;
  return seq === null || seq === undefined || seq === '' ? base : `${base}&constituency=${encodeURIComponent(String(seq))}`;
}

// --- Telemetry ----------------------------------------------------------------------------------

/** The real-user-monitoring beacon (POST only). */
export const RUM_URL = '/_api/rum';

// --- Contributors (sign-in and the review queue; behind Cloudflare Access, not in v1) ------------

/** @returns {Promise<ApiResponse<AuthAnswer>>} the public sign-in status (works signed out) */
export function fetchAuthStatus() {
  return fetch('/_api/auth/status', { credentials: 'same-origin' });
}

/** @returns {Promise<ApiResponse<AuthAnswer>>} who is signed in (inside the Access application) */
export function fetchContributorWhoami() {
  return fetch('/_api/contributions/whoami', { credentials: 'same-origin', redirect: 'manual' });
}

/**
 * Where to sign in, coming back to `returnTo`.
 * @param {string} returnTo
 */
export function contributionsLoginUrl(returnTo) {
  return `/_api/contributions/login?return=${encodeURIComponent(returnTo)}`;
}

/**
 * Send a suggestion to the review queue.
 * @param {Record<string, unknown>} submission
 * @returns {Promise<ApiResponse<ContributionSubmitAnswer>>}
 */
export function submitContribution(submission) {
  return fetch('/_api/contributions/submit', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(submission),
  });
}
