/**
 * The page-types registry (REG-7): the record types with a page of their own, at
 * /browse/<type>/<slug>. One declaration for everything that serves or links to those pages:
 *
 *   packages/api/src/pages/browse-page.js        BROWSE_PAGE_TYPES: the head, title and redirects of a record page
 *   packages/ui/src/templates/records/index.js  SSR_RECORD_TYPES: the types rendered on the server (`ssr`)
 *   site/browse/context.js           PATH_ROUTE_TYPES: the Browse app's records that navigate to their path
 *   scripts/build/build-sitemap.mjs  the record pages in the sitemaps
 *   the map app                      its links to a record's page (recordPagePath)
 *
 * The URLs are a public surface (docs/ARCHITECTURE-RULES.md R13): a type is only ever added.
 * Pure data, served to Browse at /pkg/ui/src/page-types.mjs (packages/served.json).
 */

/**
 * @typedef {object} PageType
 * @property {string} id           the type's path segment, /browse/<id>/<slug>, and its Browse index (data/browse/<id>.json)
 * @property {string} singular     what one record is called (a page title's middle part)
 * @property {string} [crumb]      a server-rendered page's breadcrumb: the type's list
 * @property {string} [table]      the D1 table its card rows are read from by slug
 * @property {string} [aliasTable] the D1 table of its retired slugs
 * @property {boolean} [ssr]       rendered on the server when the deployment turns it on (templates/records/index.js)
 * @property {boolean} [entity]    an entity page (Browse phases 2 and 3, 28 Nov 2026): its record is a row of D1
 *                                 browse_entities (type = id), read by slug, and /browse/<id>/ is its
 *                                 server-rendered list (templates/records/entity-list.js), not a Browse hash list
 */

/** In the order BROWSE_PAGE_TYPES has always listed them. @type {readonly PageType[]} */
export const PAGE_TYPES = Object.freeze([
  { id: 'persons', singular: 'Person', crumb: 'People', table: 'person_cards', aliasTable: 'person_aliases', ssr: true },
  { id: 'sources', singular: 'Source', crumb: 'Sources', table: 'sources', aliasTable: 'source_aliases', ssr: true },
  { id: 'register-interests', singular: 'Register interest', crumb: 'Register of interests', table: 'register_entries', aliasTable: 'register_entries_aliases', ssr: true },
  // From the records tables (data design phase 2): an election page is assembled from several
  // rows (packages/api/src/pages/election.js loadElectionPage), a party from party_cards.
  { id: 'elections', singular: 'Election', crumb: 'Elections', ssr: true },
  { id: 'maps', singular: 'Map', crumb: 'Maps', ssr: true },
  { id: 'parties', singular: 'Party / label', crumb: 'Parties', ssr: true },
  { id: 'offices', singular: 'Office', crumb: 'Offices', ssr: true },
  // The entity pages (Browse phases 2 and 3): rows of browse_entities, built by
  // packages/loader/src/ingest-browse-entities.mjs from the records tables and the registries.
  { id: 'constituencies', singular: 'Constituency', crumb: 'Constituencies', entity: true, ssr: true },
  { id: 'bodies', singular: 'Body', crumb: 'Bodies', entity: true, ssr: true },
  { id: 'publishers', singular: 'Publisher', crumb: 'Publishers', entity: true, ssr: true },
  { id: 'places', singular: 'Place', crumb: 'Places', entity: true, ssr: true },
].map((type) => Object.freeze(type)));

/**
 * The page type with this id, or null.
 * @param {unknown} id
 * @returns {PageType | null}
 */
export function pageType(id) {
  return PAGE_TYPES.find((type) => type.id === id) || null;
}

/** The entity page types' ids (`entity`), in registry order. */
export const ENTITY_PAGE_TYPE_IDS = Object.freeze(PAGE_TYPES.filter((type) => type.entity).map((type) => type.id));

/** The page types' ids, in registry order. */
export const PAGE_TYPE_IDS = Object.freeze(PAGE_TYPES.map((type) => type.id));

/**
 * The path of a record's page.
 * @param {string} type  a page type id
 * @param {string} slug
 * @returns {string}
 */
export function recordPagePath(type, slug) {
  return `/browse/${type}/${encodeURIComponent(slug)}`;
}
