// Browse's shared JSDoc types (BrowseItem, Json, EntityConfig and the rest), moved verbatim from
// browse.js (refactor R8c, 5 Dec 2026). Type-only: modules name them with @typedef
// {import('./browse-types.js').X} X; nothing imports this at run time.
/**
 * An element of the page reached by a delegated listener or a selector: any HTML element, with
 * the form-control fields read where it is one.
 * @typedef {HTMLElement & Partial<Pick<HTMLInputElement, 'value' | 'checked' | 'disabled' | 'type' | 'placeholder'>>} UiElement
 */
/** An Error carrying the HTTP status and URL of the request that failed. @typedef {Error & { status?: number, url?: string }} HttpError */
/**
 * An event from a delegated listener, whose target is an element of the page.
 * @template {Event} [E=Event]
 * @typedef {E & { target: { closest(selectors: string): UiElement | null } & UiElement }} ElementEvent
 */
/**
 * A record, row or nested object of a Browse answer (/_api/* or data/browse/*.json), read field
 * by field with fallbacks. Its fields vary by record type and are not validated here, so each
 * is a parsed JSON value (Json). The /api/v1 contracts (packages/types ApiV1) type the same
 * fields `unknown`, which these readers cannot use without narrowing every read.
 * @typedef {Record<string, Json>} BrowseItem
 */
/**
 * One Browse record type's settings (ENTITY_CONFIG). `detailApi` builds the address of one
 * record's answer from its slug; `layer` is the Civgraph 1.0 layer the type belongs to.
 * @typedef {{
 *   label: string, singular: string, index: string, detailDir: string | null, layer: string,
 *   action?: string, listIndex?: string, listApi?: string, indexApi?: string, recordApi?: string,
 *   detailApi?: (slug: string) => string
 * }} EntityConfig
 */
/**
 * A facet of a list read whole from a static index (LIST_FILTERS): `value` reads an item's one
 * value, `values` the several a record has (each facet has one of the two); `optionLabel` names
 * an option.
 * @typedef {{ key: string, label: string, optionLabel?: (value: string) => string, order?: 'asc' | 'desc', allLabel?: string }
 *   & ({ value: (item: BrowseItem) => Json, values?: undefined } | { values: (item: BrowseItem) => Json[], value?: undefined })} ListFilter
 */
/**
 * A sort order of the People or Parties list (LIST_SORTS): `dir` is sent to /_api/persons,
 * `compare` sorts a list read whole.
 * @typedef {{ key: string, label: string, dir?: 'asc' | 'desc', compare?: (a: BrowseItem, b: BrowseItem) => number }} ListSort
 */
/** A PRONI catalogue node (loadProniNode): the record, with its ancestors (`path`) and `children`. @typedef {{ item: BrowseItem }} ProniNode */
/**
 * A map's sharded feature table on screen (renderMapFeaturesFromShards), by map id in
 * state.featureTables: where its pages are, its columns, and how many pages are loaded.
 * @typedef {{
 *   base: string, attrColumns: Json[], linkBySlug: Record<string, Json>, pageCount: Json, total: Json,
 *   loaded: number, nextPage: number
 * }} FeatureTable
 */
/**
 * A value parsed from a JSON answer (data/browse or /_api), as loadJson returns it: not
 * validated here, so read like any parsed JSON.
 * @typedef {ReturnType<JSON['parse']>} Json
 */
/**
 * data/browse/index.json: the record counts by type and the groups the Browse home lists.
 * @typedef {{ counts?: Record<string, number>, groups?: Array<{ id: string, label: string, description?: string }> }} BrowseManifest
 */
/**
 * Who is signed in (/_api/auth/status, then /_api/contributions/whoami).
 * @typedef {{ authenticated: boolean, allowed: boolean, loginUrl?: string, logoutUrl?: string, email?: string }} ContributorAuth
 */
/**
 * The People filter options (loadPersonFacets).
 * @typedef {{ facets: Record<string, Json[]>, partyBySpelling: Map<string, string>, partyNames: Map<string, string[]> }} PersonFacets
 */
/**
 * The graph's statements about one entity grouped by property (groupGraphStatements).
 * @typedef {{ propertyId: string, label: string, statements: Json[] }} GraphStatementGroup
 */
/**
 * Statements where an entity is the object, and those a source supports (/_api/graph?related=1).
 * @typedef {{ reverse: Json[], sourceStatements: Json[] }} GraphRelated
 */
/**
 * The v1 answers these calls read (packages/api/src/v1/contracts/v1.js, generated as packages/types ApiV1):
 * /_api/graph?entity=&related=1 (the entity variant; related is its modifier) and
 * /_api/elections?view=record&slug= (the record variant).
 * @typedef {import('../../packages/types/index.js').ApiV1.GraphEntityAnswer} ApiV1GraphEntity
 * @typedef {import('../../packages/types/index.js').ApiV1.ElectionsRecordAnswer} ApiV1ElectionsRecord
 */
/**
 * One editable field of a record, from /_api/contributions/schema; an object-array field lists
 * the attributes of each of its entries.
 * @typedef {{ name: string, type: string, attributes?: Array<{ name: string, type?: string, required?: boolean }> }} EditField
 */
/**
 * /_api/contributions/schema: the editable fields of each entity type.
 * @typedef {{ entityTypes?: Record<string, EditField[]> }} ContributorSchema
 */
/**
 * One field's proposed value in a metadata-edit patch: null clears the field.
 * @typedef {string | boolean | number[] | string[] | Array<Record<string, string | number>> | null} PatchValue
 */
/**
 * What renderServerList asks /_api/<type> for: the search, sort, filters and page.
 * @typedef {{ query: string, sort: string, dir: string, filters: Record<string, Json>, offset: number, limit: number }} IndexPageRequest
 */
/**
 * A table column's header: its label, or the label with a class for the column's cells.
 * @typedef {string | { label: string, className?: string }} TableHeader
 */
/** A table panel's options: `before` is HTML put above the table. @typedef {{ before?: string }} TableOptions */

// Nothing at run time: the typedefs above are this module's exports.
export {};
