/**
 * The Elections app's reads of the records API. The app calls /_api/elections, the alias the
 * site's own pages use (packages/api/src/v1/v1.js: /_api stays for good; /api/v1 runs the same
 * handlers). Answers are cached for the page's life. Pivot tables never come through here: they
 * read the build-time extracts (lib/duck.js), never live D1.
 *
 * The answer types are generated from the v1 contracts (packages/api/src/v1/contracts/v1.js ->
 * packages/types/generated/api-v1.d.ts, npm run build:types), not written here: what the app
 * reads is what the contract promises (tests/functions/api-v1-contracts.test.mjs holds it).
 *
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsIndexAnswer} IndexAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsIndexOfBodyAnswer} IndexOfBodyAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsDetailAnswer} DetailAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsSummaryAnswer} SummaryAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsContestsAnswer} ContestsAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsContestBySlugAnswer} ContestAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsCitationsContestAnswer} CitationsAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsCitationsAnswer} ElectionCitationsAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsProvenanceAnswer} ProvenanceAnswer
 * @typedef {IndexAnswer['elections'][number]} ElectionRow    one election of the index
 * @typedef {DetailAnswer['item']} ElectionDetail             an election's Browse detail item
 * @typedef {NonNullable<ElectionDetail['partySummary']>[number]} PartyRow
 * @typedef {SummaryAnswer['results'][number]} SummaryRow    one contest's row of an election summary
 * @typedef {CitationsAnswer['citations'][number]} Citation  one original source of a contest
 */

import { contestNames } from '../../../pkg/registries/src/browser/election-type-names.mjs';

/** The elections API. The page's first inline script asks it too (index.template.html, which the build writes this into). */
export const ELECTIONS_URL = '/_api/elections';
/** A map layer's record (lib/maplibre.js layerRecord). @param {string} layerId */
export const layerUrl = (layerId) => `/_api/layers/${encodeURIComponent(layerId)}`;
/** @type {Map<string, Promise<unknown>>} */
const cache = new Map();

/**
 * One spelling for one thing in the titles the app shows: the sources' "bye-election" (the
 * Oireachtas spelling, kept in the records) reads "by-election", as Browse already shows it
 * (D5 of the review of 28 Nov 2026; benchmark of 29 Nov 2026, fix 8). Every string under a key
 * ending in "title" (displayTitle, electionTitle, title), at any depth; other fields are left
 * alone. Pure: returns the value it was given, changed in place.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function readerTitles(value) {
  if (Array.isArray(value)) { for (const v of value) readerTitles(v); return value; }
  if (value && typeof value === 'object') {
    const o = /** @type {Record<string, unknown>} */ (value);
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'string') { if (/title$/i.test(k) && /bye-election/i.test(v)) o[k] = v.replace(/\b([Bb])ye-election/g, '$1y-election'); }
      else if (v && typeof v === 'object') readerTitles(v);
    }
  }
  return value;
}

/** The fields that hold a contest's name. */
const NAME_FIELDS = new Set(['constituency', 'resultName', 'contest', 'contestName', 'name']);
/** A contest name of the registry inside a title ("2009 Dublin South-Central by-election"), longest first. */
const IN_TITLE = new RegExp(`(?<!\\w)(?:${Object.keys(contestNames).sort((a, b) => b.length - a.length).map((n) => n.replace(/[()]/g, '\\$&')).join('|')})(?!\\w)`, 'g');
/** An election's or contest's title with its contest names as the app writes them. @param {string} title */
export const readerTitle = (title) => title.replace(IN_TITLE, (m) => contestNames[m] || m);

/**
 * A contest's name with the hyphen or accent its record lacks (the election-types registry's
 * contestNames: "Carlow Kilkenny" reads "Carlow-Kilkenny"), in an answer's name and title fields,
 * at any depth. A slug, key or address is never touched. Returns the value it was given, changed
 * in place.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function readerNames(value) {
  if (Array.isArray(value)) { for (const v of value) readerNames(v); return value; }
  if (value && typeof value === 'object') {
    const o = /** @type {Record<string, unknown>} */ (value);
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'string') {
        if (NAME_FIELDS.has(k)) { if (Object.hasOwn(contestNames, v)) o[k] = contestNames[v]; } else if (/title$/i.test(k)) o[k] = readerTitle(v);
      } else if (v && typeof v === 'object') readerNames(v);
    }
  }
  return value;
}

/** GET a JSON answer of the elections API, once per URL. */
/** @param {Record<string, string | number | null | undefined>} params @returns {Promise<unknown>} */
export function getJson(params) {
  return fetchOnce(ELECTIONS_URL, params);
}

/** GET a JSON answer of a records route, once per URL (the cache above). */
/** @param {string} base @param {Record<string, string | number | null | undefined>} params @returns {Promise<unknown>} */
function fetchOnce(base, params) {
  const qs = new URLSearchParams(/** @type {[string, string][]} */ (Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]))).toString();
  const url = qs ? `${base}?${qs}` : base;
  if (!cache.has(url)) {
    cache.set(url, earlyAnswer(url).then((early) => early ?? fetchAgain(url))
      .then((answer) => readerNames(readerTitles(answer)))
      .catch((err) => { cache.delete(url); throw err; }));
  }
  return /** @type {Promise<unknown>} */ (cache.get(url));
}

/**
 * The answer the page asked for before the app's scripts came (the first inline script of
 * index.template.html), taken once; null when it did not ask, or the read failed.
 * @param {string} url @returns {Promise<unknown>}
 */
async function earlyAnswer(url) {
  const early = /** @type {{ civgraphElections?: import('./lifecycle.js').PageHelp }} */ (globalThis).civgraphElections?.early;
  const answer = early?.[url];
  if (!early || !answer) return null;
  delete early[url];
  return answer;
}

/**
 * GET a JSON answer, asked for once more when the network failed or a gateway error came back
 * (reading changes nothing, so a second try is safe).
 * @param {string} url @param {boolean} [again]
 * @returns {Promise<unknown>}
 */
async function fetchAgain(url, again = true) {
  /** @type {Response | null} */
  let res = null;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch (err) {
    if (!again) throw err;
  }
  if (again && (!res || [502, 503, 504].includes(res.status))) {
    await new Promise((resolve) => { setTimeout(resolve, 500); });
    return fetchAgain(url, false);
  }
  if (!res?.ok) throw Object.assign(new Error(`${res?.status} ${url}`), { status: res?.status });
  return res.json();
}

/**
 * A value, or a 404 error (the app shell shows "Not found").
 * @template T
 * @param {T | null | undefined} value
 * @param {string} what
 * @returns {T}
 */
export function must(value, what) {
  if (value === null || value === undefined) throw Object.assign(new Error(`${what} not found`), { status: 404 });
  return value;
}

/** Every election (key, body, bodySlug, displayTitle, kind, votingSystem, contestStatus, date, year, layerId, ...). @returns {Promise<ElectionRow[]>} */
export const electionIndex = () => getJson({}).then((j) => /** @type {IndexAnswer} */ (j).elections || []);
/** One body's elections, the same columns (much smaller than the whole index). @returns {Promise<ElectionRow[]>} */
export const bodyElections = (/** @type {string} */ bodySlug) => getJson({ body: bodySlug }).then((j) => /** @type {IndexOfBodyAnswer} */ (j).elections || []);
/** One election's Browse detail item: partySummary, totals, previousKey, resultEntries, references. @returns {Promise<ElectionDetail>} */
export const electionDetail = (/** @type {string} */ key) => getJson({ view: 'detail', key }).then((j) => /** @type {DetailAnswer} */ (j).item);
/** One election's summary: a results row per contest (winner, leading candidate, turnout, seats, valid poll). @returns {Promise<SummaryAnswer>} */
export const electionSummary = (/** @type {string} */ key) => /** @type {Promise<SummaryAnswer>} */ (getJson({ view: 'summary', key }));
/** One election's contests as Browse items (each with its map feature: featureName, matched). @returns {Promise<ContestsAnswer>} */
export const electionContests = (/** @type {string} */ key) => /** @type {Promise<ContestsAnswer>} */ (getJson({ view: 'contests', key }));
/** One contest with candidates (counts in each), count rows and the feature match. @returns {Promise<ContestAnswer>} */
export const contestResult = (/** @type {string} */ key, /** @type {string} */ contestSlug) => /** @type {Promise<ContestAnswer>} */ (getJson({ key, contest: contestSlug }));
/**
 * One contest's citations (view=citations&key=&constituency=<seq>, the original sources of QA H5),
 * each with title, publisher, url, archiveUrl, kind, basis, checked (0/1), scope, match and
 * checkNote (which figures the source was checked for).
 * @returns {Promise<CitationsAnswer>}
 */
export const contestCitations = (/** @type {string} */ key, /** @type {number} */ seq) => /** @type {Promise<CitationsAnswer>} */ (getJson({ view: 'citations', key, constituency: seq }));
/**
 * The election literature about one election as a whole (view=citations&key=, field literature;
 * w40-leaflets): manifestos and other items an archive holds, linked. [] when there are none.
 * @returns {Promise<NonNullable<ElectionCitationsAnswer['literature']>>}
 */
export const electionLiterature = (/** @type {string} */ key) => getJson({ view: 'citations', key })
  .then((j) => /** @type {ElectionCitationsAnswer} */ (j).literature || []);
/** One election's provenance shard (status and primary source per contest). @returns {Promise<ProvenanceAnswer>} */
export const electionProvenance = (/** @type {string} */ key) => /** @type {Promise<ProvenanceAnswer>} */ (getJson({ view: 'provenance', key }));
/** How many of those elected at a general election are women and men (view=elected-gender). @returns {Promise<ElectedGenderAnswer>} */
export const electionElectedGender = (/** @type {string} */ key) => /** @type {Promise<ElectedGenderAnswer>} */ (getJson({ view: 'elected-gender', key }));

/** A general election's sitting members who lost, and those who did not stand (view=outgoing). @returns {Promise<OutgoingAnswer>} */
export const electionOutgoing = (/** @type {string} */ key) => /** @type {Promise<OutgoingAnswer>} */ (getJson({ view: 'outgoing', key }));
/** A national contest's results by area (view=areas): the presidential elections by constituency. */
export const areaResults = (/** @type {string} */ key) => /** @type {Promise<import('./area-results.js').AreaResults>} */ (getJson({ view: 'areas', key }));
/**
 * One election's bundle without its count groups (format=bundle&lite=1, the bundle variant of v1):
 * every contest with its candidates, their first preferences, whether elected and their totals at
 * each count, and the contest's valid poll, ballots cast and spoilt ballots. The results map reads
 * it (lib/map-modes.js bundleAreas); v1 promises its top level, and the contests are typed by
 * core's ContestResult.
 * @returns {Promise<ApiV1Bundle>}
 */
export const electionBundle = (/** @type {string} */ key) => /** @type {Promise<ApiV1Bundle>} */ (getJson({ key, format: 'bundle', lite: 1 }));
/**
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsBundleAnswer
 *   & { results?: import('../../../pkg/core/src/election-domain.mjs').ContestResult[] }} ApiV1Bundle
 */

/** el-context (14 Nov 2026): the static files of the census context and the widget's licences. */
/** @type {Map<string, Promise<unknown>>} */
const files = new Map();
/**
 * A static JSON file of the app, once per page (not the records API: the census figures and the
 * widget's licences are build outputs committed with the app).
 * @param {string} path
 * @returns {Promise<unknown>}
 */
export function appFile(path) {
  if (!files.has(path)) {
    files.set(path, fetch(path, { headers: { Accept: 'application/json' } }).then(async (res) => {
      if (!res.ok) throw Object.assign(new Error(`${res.status} ${path}`), { status: res.status });
      return res.json();
    }).catch((err) => { files.delete(path); throw err; }));
  }
  return /** @type {Promise<unknown>} */ (files.get(path));
}
/** The census figures of the area context (census/ni-areas.json, scripts/build/elections-app/census-context.mjs). */
export const censusAreas = () => appFile('/apps/elections/census/ni-areas.json');
/** The licences the widget names (embed/licences.json, scripts/build/elections-app/embed-licences.mjs). */
export const embedLicences = () => appFile('/apps/elections/embed/licences.json');

// ------------------------------------------------------------------ places, people and parties
// (el-places, 14 Nov 2026): the area pages, the search, the person page and the party links. The
// persons and parties answers come from their own routes of the same records API.

/**
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsAreaIndexAnswer} AreaIndexAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsAreaHistoryAnswer} AreaHistoryAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsOutgoingAnswer} OutgoingAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsElectedGenderAnswer} ElectedGenderAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.PersonsListAnswer} PersonsListAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.PersonsRecordAnswer} PersonRecordAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.PersonsCandidaciesAnswer} PersonCandidaciesAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.PartiesListAnswer} PartiesListAnswer
 * @typedef {import('../../../packages/types/index.js').ApiV1.PartiesNamesAnswer} PartyNamesAnswer
 * @typedef {AreaIndexAnswer['areas'][number]} AreaRow           one place of the area index
 * @typedef {AreaHistoryAnswer['contests'][number]} AreaContest  one contest of an area's history
 * @typedef {AreaContest['candidates'][number]} AreaCandidate
 * @typedef {PersonsListAnswer['persons'][number]} PersonCard
 * @typedef {PartiesListAnswer['items'][number]} PartyCard
 */

/** A records route other than elections (persons, parties), read the same way. */
/** @param {'persons' | 'parties'} route @param {Record<string, string | number | null | undefined>} params */
const getRoute = (route, params) => fetchOnce(`/_api/${route}`, params);

/** Every place contests were held: a contest slug within a body (the place search). @returns {Promise<AreaRow[]>} */
export const areaIndex = () => getJson({ view: 'area-index' }).then((j) => /** @type {AreaIndexAnswer} */ (j).areas || []);
/** Every contest held under one contest slug, in every body, oldest first, with candidates. @returns {Promise<AreaHistoryAnswer>} */
export const areaHistory = (/** @type {string} */ slug) => /** @type {Promise<AreaHistoryAnswer>} */ (getJson({ view: 'area-history', slug }));
/** People whose record matches the words (the persons API folds accents), most seats won first. @returns {Promise<PersonCard[]>} */
export const personSearch = (/** @type {string} */ q, limit = 40) => getRoute('persons', { q, limit, sort: 'elected' }).then((j) => /** @type {PersonsListAnswer} */ (j).persons || []);
/** One person's record (the Browse card: parties, elections with shares, relatives). @returns {Promise<PersonRecordAnswer>} */
export const personRecord = (/** @type {string} */ slug) => /** @type {Promise<PersonRecordAnswer>} */ (getRoute('persons', { slug }));
/** Every candidacy of one person, in date order, with its contest's slug. @returns {Promise<PersonCandidaciesAnswer>} */
export const personCandidacies = (/** @type {string} */ slug) => /** @type {Promise<PersonCandidaciesAnswer>} */ (getRoute('persons', { slug, view: 'candidacies' }));
/** Every party (about 600). @returns {Promise<PartyCard[]>} */
export const partyList = () => getRoute('parties', {}).then((j) => /** @type {PartiesListAnswer} */ (j).items || []);
/** Every name a party is known by, folded, to its slug (about 40 KB). @returns {Promise<Record<string, string>>} */
export const partyNames = () => getRoute('parties', { view: 'names' }).then((j) => /** @type {PartyNamesAnswer} */ (j).items || {});

// ------------------------------------------------------------------ open data and the place lookup
// (owner decisions O-A and O-B, 29 Nov 2026): the release's index and the place lookup, from the
// same records API (the files themselves are on the public bucket, config.js OPEN_DATA_PREFIX).

/**
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsOpenDataAnswer} OpenDataIndex
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsLookupAnswer} LookupAnswer
 */
/** The open data release: licence, attribution, bulk files and every election's files (relative to baseUrl). @returns {Promise<OpenDataIndex>} */
export const openDataIndex = () => /** @type {Promise<OpenDataIndex>} */ (getJson({ view: 'open-data' }));
/**
 * The place lookup: the places a postcode district or sector, townland or ED name finds, and the
 * contests of the one place shown (q is already reduced to a sector by core lookupQuery).
 * @param {{ q?: string, place?: string }} ask
 * @returns {Promise<LookupAnswer>}
 */
export const placeLookup = (ask) => /** @type {Promise<LookupAnswer>} */ (getJson({ view: 'lookup', q: ask.q, place: ask.place }));

// ------------------------------------------------------------------ unreleased features
// (owner, 29 Nov 2026: "Build it, but do not put it public"). Each route answers 404 unless its
// server-side switch is on (packages/api/src/handlers/elections-preview/switch.js), and the view
// then shows "Not found". Not cached: the live counts change on the night.

/** GET a preview route's JSON, never cached. @param {string} url */
async function previewJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${url}`), { status: res.status });
  return res.json();
}
/** The polls of one jurisdiction, with their sources and its base election. @returns {Promise<import('./polls.js').PollsAnswer>} */
export const previewPolls = (/** @type {string} */ j) => /** @type {Promise<import('./polls.js').PollsAnswer>} */ (previewJson(`/_api/elections-preview/polls?j=${encodeURIComponent(j)}`));
/** The elections in the live store (key, title, state, updated). @returns {Promise<{ ok: boolean, elections: Array<{ key: string, title: string, state: string, updated: string }> }>} */
export const liveElections = () => /** @type {Promise<{ ok: boolean, elections: Array<{ key: string, title: string, state: string, updated: string }> }>} */ (previewJson('/_api/elections-preview/live'));
/** One election's live document. @returns {Promise<{ ok: boolean, election: import('../../../pkg/core/src/live-count.mjs').LiveElection }>} */
export const liveElection = (/** @type {string} */ key) => /** @type {Promise<{ ok: boolean, election: import('../../../pkg/core/src/live-count.mjs').LiveElection }>} */ (previewJson(`/_api/elections-preview/live?e=${encodeURIComponent(key)}`));
/**
 * The operator's entry: a batch of events for one election, at the version last read (the route
 * refuses a stale one). Answers the route's JSON whatever its status (the form shows its error).
 * @param {string} key @param {number} version @param {ReadonlyArray<import('../../../pkg/core/src/live-count.mjs').LiveEvent>} events
 * @returns {Promise<{ ok: boolean, error?: string, version?: number, status: number }>}
 */
export async function postLiveEvents(key, version, events) {
  const res = await fetch('/_api/contributions/live-count', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, cache: 'no-store',
    body: JSON.stringify({ election: key, version, events }),
  });
  /** @type {{ ok?: boolean, error?: string, version?: number }} */
  let body = {};
  try { body = await res.json(); } catch { body = { ok: false, error: `${res.status}` }; }
  return { ok: !!body.ok, ...(body.error ? { error: body.error } : {}), ...(typeof body.version === 'number' ? { version: body.version } : {}), status: res.status };
}
