// Browse's page context: the record types (ENTITY_CONFIG), the section this page is scoped to, the
// shared state, the page's elements and the path-route rule; moved verbatim from browse.js (refactor
// R8c, 5 Dec 2026).
import { BALLOT_LABELS, COUNCIL_COMMITTEES, CONTRIBUTOR_EDITOR, CONTRIBUTOR_FORM, FILTER_PANEL, ROUTER } from './state-machines.js';
import { PARTIES_URL, electionDetailUrl, partyUrl } from './browse-api.js';
import { PAGE_TYPE_IDS } from '../pkg/ui/src/page-types.mjs';
/**
 * @typedef {import('./browse-types.js').EntityConfig} EntityConfig
 * @typedef {import('./browse-types.js').FeatureTable} FeatureTable
 * @typedef {import('./browse-types.js').Json} Json
 * @typedef {import('./browse-types.js').BrowseManifest} BrowseManifest
 * @typedef {import('./browse-types.js').ContributorAuth} ContributorAuth
 * @typedef {import('./browse-types.js').PersonFacets} PersonFacets
 */

export const DATA_ROOT = '/data/browse';
export const THUMBNAIL_ASSET_VERSION = '20260604-tight-admin-frame';
// `layer` is the Civgraph 1.0 layer each entity belongs to (docs/CIVGRAPH_1.0.md):
// 'source' is original material as published, 'data' is what has been derived from it.
// The same app serves /catalogue/ (source) and /records/ (data) and scopes itself by the
// section the shell page declares; /browse/ declares none and still shows everything, so
// no existing link breaks.
/** @type {Record<string, EntityConfig>} */
export const ENTITY_CONFIG = {
  maps: { label: 'Maps', singular: 'Map', index: 'maps.json', detailDir: 'maps', action: 'Open in interactive map', layer: 'data' },
  elections: { label: 'Elections', singular: 'Election', index: 'elections.json', detailDir: 'elections', detailApi: electionDetailUrl, action: 'Open election layer', layer: 'data' },
  features: { label: 'Features', singular: 'Feature group', index: 'features.json', detailDir: null, action: 'Open source map', layer: 'data' },
  parties: { label: 'Parties / Labels', singular: 'Party / label', index: 'parties.json', indexApi: PARTIES_URL, detailDir: 'parties', detailApi: partyUrl, layer: 'data' },
  persons: { label: 'Persons', singular: 'Person', index: 'persons.json', detailDir: null, action: 'Latest election on map', layer: 'data' },
  // Offices people held (ministries, mayoralties, party leaderships) and their holders, from the
  // facts model (docs/facts-model.md, scripts/build/build-office-pages.mjs). Their files are answered
  // from D1 (office_cards) by functions/data/browse.
  offices: { label: 'Offices', singular: 'Office', index: 'offices.json', detailDir: 'offices', layer: 'data' },
  'register-interests': { label: 'Register Interests', singular: 'Register interest', index: 'register-interests.json', detailDir: 'register-interests', recordApi: 'register-interests', layer: 'data' },
  sources: { label: 'Books / Tables / Sources', singular: 'Source', index: 'sources.json', detailDir: 'sources', recordApi: 'sources', layer: 'source' },
  proni: { label: 'PRONI Records', singular: 'PRONI record', index: 'proni.json', detailDir: 'proni', layer: 'source' }
};

// Which layer this page is scoped to: 'source', 'data', or null for the unscoped /browse/.
export const SECTION_LAYER = (() => {
  const v = document.documentElement.dataset['browseSection'];
  return v === 'source' || v === 'data' ? v : null;
})();

export const SECTION_COPY = {
  source: {
    title: 'Civgraph source catalogue',
    description: 'Original sources as published: books, tables, datasets, map downloads, source files and archival records, with their publisher, licence and files. This is the source layer — material as it was issued, before anything was derived from it.'
  },
  data: {
    title: 'Civgraph records',
    description: 'What has been derived from the sources: map layers, elections, boundary features, parties and labels, people, and register entries, linked to one another and back to the source each came from.'
  }
};

// Entity types visible in this section, in ENTITY_CONFIG order.
export function sectionTypes() {
  const all = Object.keys(ENTITY_CONFIG);
  if (!SECTION_LAYER) return all;
  return all.filter((type) => /** @type {EntityConfig} */ (ENTITY_CONFIG[type]).layer === SECTION_LAYER);
}

/** @param {string} type */
export function inSection(type) {
  return !SECTION_LAYER || ENTITY_CONFIG[type]?.layer === SECTION_LAYER;
}

// T2-09: section listings were capped at a hard 500 with a "narrow the search"
// notice and no way to page past it, so records 501+ of a section were reachable
// only by guessing a narrower query. 200 per page keeps the initial render cheap
// (these listings run to thousands of cards) and the button appends rather than
// replacing, so scroll position survives.
export const LIST_PAGE_SIZE = 200;
/**
 * The page's lifetime (R8): the listeners Browse puts on document and window are bound once, by
 * init(), and pass this signal; the views the router renders bind theirs to their own elements.
 */
export const pageLifetime = new AbortController();

export const state = {
  /** @type {BrowseManifest | null} */
  manifest: null,
  isHome: true,
  activeType: 'maps',
  /** The record on screen's id (a slug), or null on a listing. @type {string | null} */
  activeId: null,
  query: '',
  indexes: new Map(),
  details: new Map(),
  /** @type {Record<string, FeatureTable>} */
  featureTables: {},
  // T2-09: how many cards of the current listing are shown. Reset on every
  // navigation and every query change, so a filter never inherits a page depth
  // from the previous view.
  listShown: LIST_PAGE_SIZE,
  // Pages accumulated from D1 for the current listing, and the facet options for each
  // type. serverList is replaced (not appended) whenever the query, sort or filters
  // change, because the earlier pages no longer describe the same result set.
  /** @type {{ type: string | null, items: Json[], total: number }} */
  serverList: { type: null, items: [], total: 0 },
  serverFacets: new Map(),
  // Catalogue facets, in the shape the /_api/sources filters already accept. Empty string
  // means "All", which is also what the endpoint treats as absent.
  /** @type {Record<string, string>} */
  // `section` is a section of the catalogue or a heading under one (sections-view.js), `kind` books,
  // tables or sources; `category` is an old address's (withoutOldCategory).
  sourceFilters: { section: '', kind: '', provider: '', category: '', publicationStatus: '', license: '' },
  /** The catalogue's sections with their counts (/_api/find?view=sections), once loaded. @type {import('./browse-api.js').SectionsAnswer | null} */
  sections: null,
  // Filters of the lists read from a static index (LIST_FILTERS), per type: { body: 'Dáil Éireann' }.
  /** @type {Record<string, Record<string, string>>} */
  listFilters: {},
  // Parties: whether the one-off ballot-paper labels are listed (?labels=1).
  ballotLabels: BALLOT_LABELS.start(),
  councilCommittees: COUNCIL_COMMITTEES.start(),
  // A list's filters behind their button on a phone (filter-panel.js).
  filterPanel: FILTER_PANEL.start(),
  // Sort order of the People and Parties lists (LIST_SORTS key; '' is the list's own order).
  /** @type {Record<string, string>} */
  listSort: {},
  /** @type {PersonFacets | null} */
  personFacets: null,
  /** The Elections and Maps lists' default totals, from /_api/lists (loadListTotals). @type {Record<string, number> | null} */
  listTotals: null,
  graph: {
    // /_api/graph answers, by URL (loadGraphJson).
    responses: new Map()
  },
  /** The feature map the route asks for (?map=). @type {string | null} */
  selectedFeatureMap: null,
  /** @type {string | null} */
  loadedFeatureMap: null,
  /** @type {ContributorAuth | null} */
  auth: null,
  /** The record on screen, for the contributor's edit form. @type {{ type: string, item: Json } | null} */
  currentDetail: null,
  // Declared for the type check (noImplicitAny review, 8 Nov 2026): each was set on first use
  // before, and every read is a truthiness, ?. or === test, which null answers as a missing key did.
  /** The parsed route's parameters (applyRoute). @type {URLSearchParams | null} */
  routeParams: null,
  /** Re-renders the listing on screen ("Show more"), registered by each listing. @type {(() => void) | null} */
  lastListRender: null,
  /** The last listing announced to screen readers (announceList). @type {string | null} */
  lastListAnnouncement: null,
  /** What the PRONI search box asks (scheduleProniSearch). @type {string | null} */
  proniQuery: null,
  /** The edit form's values as opened, by field name, to tell whether it is dirty. @type {Record<string, string> | null} */
  editBaseline: null,
  /** The record the edit form is open on. @type {string | null} */
  editEntityId: null,
  /** The edit form's fields. @type {Json[] | null} */
  editFields: null,
  /** Ballot label -> party slug (/_api/parties?view=names), or the request for it. @type {Promise<Record<string, string>> | Record<string, string> | null} */
  partyNames: null,
  // Where the shared contributor form is (browse/state-machines.js CONTRIBUTOR_FORM).
  contributorForm: CONTRIBUTOR_FORM.start(),
  // Whether the inline editor (#contributorEditor) is shown (CONTRIBUTOR_EDITOR); its `hidden` follows.
  contributorEditor: CONTRIBUTOR_EDITOR.start(),
  // The router (ROUTER): scroll positions are not saved while a navigation is `routing`.
  router: ROUTER.start(),
  registerInterestControls: {
    sortKey: 'date',
    sortDir: 'desc',
    /** @type {Record<string, string>} */
    filters: {}
  }
};

/**
 * `value`, which the page's markup (or HTML this script has just written) always holds. A missing
 * one throws a TypeError, as reading a property of it did before.
 * @template T @param {T | null | undefined} value @param {string} what @returns {T}
 */
export function present(value, what) {
  if (value === null || value === undefined) throw new TypeError(`${what} is missing`);
  return value;
}

// The pages that load this script (browse/, records/ and catalogue/index.html) hold every one of
// these elements, so each is typed as present. The optional chaining some uses keep is harmless.
/** @template {HTMLElement} [T=HTMLElement] @param {string} id @returns {T} */
const byId = (id) => /** @type {T} */ (document.getElementById(id));
export const els = {
  announcer: byId('announcer'),
  groups: byId('browseGroups'),
  search: /** @type {HTMLInputElement} */ (byId('browseSearch')),
  /** The search box's Kind select, and the label it is in. */
  searchKind: /** @type {HTMLSelectElement} */ (byId('browseSearchKind')),
  hero: byId('browseHero'),
  results: byId('browseResults'),
  contributorPanel: byId('contributorPanel'),
  contributorModal: byId('contributorModal'),
  contributorForm: /** @type {HTMLFormElement} */ (byId('contributorForm')),
  contributorModalTitle: byId('contributorModalTitle'),
  contributorEditor: byId('contributorEditor'),
  contributorEditorTitle: byId('contributorEditorTitle'),
  contributorEditorSlot: byId('contributorEditorSlot')
};

// Path-style record URLs: /browse/<type>/<slug>, served by functions/browse/<type>/ with the
// record's own title, canonical link and link-preview tags (a hash is never sent to the server).
// Since 11 Nov 2026 (QA H1) the app navigates to them too: a record opened in the app shows its
// path in the address bar, so a copied or shared address previews as the record rather than as
// "Browse – Civgraph". Lists, the landing view and the types with no page of their own stay in
// the hash; an old #/<type>/<slug> address is rewritten to the path on arrival.
// They are the page-types registry's types (packages/ui/src/page-types.mjs).
export const PATH_ROUTE_TYPES = new Set(PAGE_TYPE_IDS);

export function pathRouteParts() {
  const match = /^\/browse\/([^/]+)\/(.+?)\/?$/.exec(location.pathname);
  if (!match || !PATH_ROUTE_TYPES.has(/** @type {string} */ (match[1]))) return null;
  try {
    return [match[1], decodeURIComponent(/** @type {string} */ (match[2]))];
  } catch {
    return [match[1], match[2]];
  }
}

/**
 * @param {string} message
 */
export function announce(message) {
  if (els.announcer) els.announcer.textContent = message;
}
