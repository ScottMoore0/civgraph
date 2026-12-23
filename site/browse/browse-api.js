/**
 * Browse's one API client (architecture rule R4): every /_api address Browse asks for.
 *
 * The search and list answers (/_api/find, /_api/lists; Browse review phase 1, 28 Nov 2026) have a
 * function each: a request is asked once more after a moment when it fails with a 5xx or does not
 * arrive, and takes the view's AbortSignal, so a stale answer is never drawn (R8). Their shapes are
 * the v1 contracts' (packages/api/src/v1/contracts/v1.js find and lists).
 *
 * The record pages' addresses, and the contributor's requests, moved here from their call sites on
 * 16 Dec 2026 (w56-refactor, T3b), spelled as they were: each caller keeps its own loader
 * (data.js loadJson, loadJsonRetry, fetchJsonOrNull) and its own handling of a failed answer.
 * browse-api-client.test.mjs holds every address.
 */

/** How long a failed request waits before it is asked once more. */
const RETRY_DELAY_MS = 800;

/** A value of an answer: parsed JSON, read field by field. @typedef {ReturnType<JSON['parse']>} Json */
/**
 * A record found by /_api/find.
 * @typedef {{ type: string, slug: string, label: string, detail: string | null, yearFrom: number | null, yearTo: number | null }} FoundRecord
 */
/**
 * An answer of /_api/find.
 * @typedef {{ q: string, total: number, counts: Record<string, number>, type?: string | null, limit: number, offset: number, items: FoundRecord[] }} FindAnswer
 */
/**
 * A facet's option: its value, its label and how many rows have it under the other filters.
 * @typedef {{ value: string, label: string, count: number }} FacetOption
 */
/**
 * An answer of /_api/lists.
 * @typedef {{ type: string, total: number, limit: number, offset: number, items: Record<string, Json>[],
 *   applied: { filters: string[], sort: string | null }, facets?: Record<string, FacetOption[]>, years?: { min: number | null, max: number | null } }} ListAnswer
 */

/**
 * A section of the catalogue or a heading under it, with how many records of each type it holds.
 * @typedef {{ path: string, name: string, counts: Record<string, number>, headings: BrowseSection[] }} BrowseSection
 */
/**
 * The answer of /_api/find?view=sections: the sections, the kinds of source, and the section and
 * kind each category the sources list was filtered by before went to.
 * @typedef {{ sections: BrowseSection[], kinds: { id: string, name: string, count: number }[], categories: Record<string, { section: string, kind: string }> }} SectionsAnswer
 */

/**
 * A JSON answer, asked once more on a 5xx or a failed request; a 4xx is final.
 * @param {string} url
 * @param {AbortSignal} [signal]
 * @returns {Promise<Json>}
 */
export async function requestJson(url, signal) {
  const once = async () => {
    const response = await fetch(url, signal ? { signal } : {});
    if (!response.ok) throw Object.assign(new Error(`${response.status} for ${url}`), { status: response.status });
    return response.json();
  };
  try {
    return await once();
  } catch (error) {
    const status = /** @type {{ status?: number }} */ (error).status;
    if (signal?.aborted || (status && status < 500)) throw error;
    await new Promise((resolve) => { setTimeout(resolve, RETRY_DELAY_MS); });
    if (signal?.aborted) throw error;
    return once();
  }
}

/**
 * Records of every type (or one, `type`; or one section of the catalogue; or one kind of source)
 * whose label or aliases have the words.
 * @param {{ q: string, type?: string, section?: string, kind?: string, limit?: number, offset?: number }} request
 * @param {AbortSignal} [signal]
 * @returns {Promise<FindAnswer>}
 */
export function findRecords({ q, type = '', section = '', kind = '', limit = 20, offset = 0 }, signal) {
  const params = new URLSearchParams({ q, limit: String(limit), offset: String(offset) });
  if (type) params.set('type', type);
  if (section) params.set('section', section);
  if (kind) params.set('kind', kind);
  return requestJson(`/_api/find?${params}`, signal);
}

/** The catalogue's sections, as Browse groups and filters by them. @returns {Promise<SectionsAnswer>} */
export const catalogueSections = () => requestJson('/_api/find?view=sections');

/**
 * The typeahead's records: the first of every type, with each type's count.
 * @param {string} q
 * @param {AbortSignal} [signal]
 * @returns {Promise<FindAnswer>}
 */
export function suggestRecords(q, signal) {
  return requestJson(`/_api/find?${new URLSearchParams({ q, view: 'suggest' })}`, signal);
}

/**
 * One page of the Elections or Maps list, with its facets.
 * @param {URLSearchParams} query  the list's parameters (list-view.js apiQuery)
 * @param {AbortSignal} [signal]
 * @returns {Promise<ListAnswer>}
 */
export function listPage(query, signal) {
  return requestJson(`/_api/lists?${query}`, signal);
}

/**
 * The address of the whole filtered list as CSV.
 * @param {URLSearchParams} query
 */
export function listCsvAddress(query) {
  const params = new URLSearchParams(query);
  for (const key of ['limit', 'offset', 'facets']) params.delete(key);
  params.set('format', 'csv');
  return `/_api/lists?${params}`;
}

// --- Records of a type (elections, persons, parties, sources ...) --------------------------------

/** One record of a type, by its slug or id. @param {string} type @param {string} id */
export const recordUrl = (type, id) => `/_api/${type}?slug=${encodeURIComponent(id)}`;
/** A record's detail (its type's recordApi route). @param {string} type @param {string} slug */
export const recordDetailUrl = (type, slug) => `/_api/${type}?slug=${encodeURIComponent(slug)}&view=detail`;
/** A page of a type's list, or the list as CSV. @param {string} type @param {URLSearchParams} params */
export const indexUrl = (type, params) => `/_api/${type}?${params}`;
/** A type's filter options. @param {string} type */
export const indexFacetsUrl = (type) => `/_api/${type}?facets=1`;

// --- Elections ----------------------------------------------------------------------------------

/** An election's detail item. @param {string} slug */
export const electionDetailUrl = (slug) => `/_api/elections?view=detail&key=${encodeURIComponent(slug)}`;
/** An election's detail item, or a contest's entry with its election. @param {string} slug */
export const electionRecordUrl = (slug) => `/_api/elections?view=record&slug=${encodeURIComponent(slug)}`;
/** An election's results by area. @param {string} key */
export const electionAreasUrl = (key) => `/_api/elections?view=areas&key=${encodeURIComponent(key)}`;
/** One contest's result by its name (or the election's contests, when no one contest has it). @param {string} key @param {string} name */
export const contestByNameUrl = (key, name) => `/_api/elections?key=${encodeURIComponent(key)}&constituencyName=${encodeURIComponent(name)}`;
/** One contest's result by its number in the election. @param {string} key @param {number} seq */
export const contestBySeqUrl = (key, seq) => `/_api/elections?key=${encodeURIComponent(key)}&constituency=${seq}`;
/** An election's sources. @param {string} key */
export const electionCitationsUrl = (key) => `/_api/elections?view=citations&key=${encodeURIComponent(key)}`;
/** One contest's sources. @param {string} key @param {string} name */
export const contestCitationsUrl = (key, name) => `/_api/elections?view=citations&key=${encodeURIComponent(key)}&constituencyName=${encodeURIComponent(name)}`;
/** The sources of a person's candidacies. @param {string} id */
export const personCitationsUrl = (id) => `/_api/elections?view=citations&person=${encodeURIComponent(id)}`;

// --- Parties and persons ------------------------------------------------------------------------

/** Every party. */
export const PARTIES_URL = '/_api/parties';
/** Every name a party is known by, folded, to its slug. */
export const PARTY_NAMES_URL = '/_api/parties?view=names';
/** One party. @param {string} slug */
export const partyUrl = (slug) => `/_api/parties?slug=${encodeURIComponent(slug)}`;
/** A party's profile. @param {string} slug */
export const partyProfileUrl = (slug) => `/_api/parties?slug=${encodeURIComponent(slug)}&view=profile`;
/** The People list's filter options. */
export const PERSON_FACETS_URL = '/_api/persons?facets=1';

// --- Votes --------------------------------------------------------------------------------------

/** The index of divisions. */
export const VOTES_INDEX_URL = '/_api/votes?view=index';
/** A person's votes. @param {string} id */
export const personVotesUrl = (id) => `/_api/votes?person=${encodeURIComponent(id)}`;
/** A party's votes. @param {string} slug */
export const partyVotesUrl = (slug) => `/_api/votes?party=${encodeURIComponent(slug)}`;
/** One division. @param {string} id */
export const divisionUrl = (id) => `/_api/votes?division=${encodeURIComponent(id)}`;

// --- The graph ----------------------------------------------------------------------------------

/** The entity a record's Browse keys name, and its statements. @param {URLSearchParams} params  `browse`, once a key */
export const graphByBrowseKeysUrl = (params) => `/_api/graph?${params}`;
/** An entity and its statements. @param {string} id */
export const graphEntityUrl = (id) => `/_api/graph?entity=${encodeURIComponent(id)}`;
/** What names an entity: the statements of other entities and the sources. @param {string} id */
export const graphRelatedUrl = (id) => `/_api/graph?entity=${encodeURIComponent(id)}&related=1`;
/** An entity by its readable slug. @param {string} slug */
export const graphSlugUrl = (slug) => `/_api/graph?slug=${encodeURIComponent(slug)}`;
/** Entities by name. @param {string} query */
export const graphSearchUrl = (query) => `/_api/graph?q=${encodeURIComponent(query)}&limit=200`;

// --- PRONI --------------------------------------------------------------------------------------

/** PRONI's top-level records. */
export const PRONI_ROOTS_URL = '/_api/proni/node';
/** One PRONI record, with its ancestors and children. @param {string} ref */
export const proniNodeUrl = (ref) => `/_api/proni/node?ref=${encodeURIComponent(ref)}`;
/** A PRONI search. @param {string} query @param {number} limit */
export const proniSearchUrl = (query, limit) => `/_api/proni/search?q=${encodeURIComponent(query)}&limit=${limit}`;

// --- Contributors (sign-in and the review queue; behind Cloudflare Access, not in v1) ------------

/** Where to sign in, coming back to `returnTo`. @param {string} returnTo */
export const contributionsLoginUrl = (returnTo) => `/_api/contributions/login?return=${encodeURIComponent(returnTo)}`;
/** The public sign-in status (works signed out). */
export const fetchAuthStatus = () => fetch('/_api/auth/status', { credentials: 'same-origin' });
/** Who is signed in (inside the Access application). */
export const fetchContributorWhoami = () => fetch('/_api/contributions/whoami', { credentials: 'same-origin', redirect: 'manual' });
/** The fields a contributor may edit. */
export const fetchContributionSchema = () => fetch('/_api/contributions/schema', { credentials: 'same-origin' });
/** One map's catalogue entry, as an edit form opens on it. @param {string} id */
export const fetchCatalogueEntry = (id) => fetch(`/_api/catalogue?id=${encodeURIComponent(id)}`, { credentials: 'same-origin' });
/** Send a proposed edit to the review queue. @param {Record<string, unknown>} payload */
export const submitContribution = (payload) => fetch('/_api/contributions/submit', {
  method: 'POST',
  credentials: 'same-origin',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
});
