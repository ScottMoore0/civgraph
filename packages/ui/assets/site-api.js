/**
 * Shared site UI API client (architecture rule R4: one door per package).
 *
 * Used by lazy-loaded shared UI components in packages/ui/assets/ (the Global Search Command
 * Palette and the Citation Source Drawer). Every address matches an existing v1 contract variant
 * in packages/api/src/v1/contracts/v1.js (architecture rule R5, check C9).
 */

/**
 * One item returned by /_api/find?view=suggest.
 * @typedef {object} FindSuggestItem
 * @property {string} type
 * @property {string} slug
 * @property {string} label
 * @property {string | null} [detail]
 * @property {number | null} [yearFrom]
 * @property {number | null} [yearTo]
 */

/**
 * Answer shape of /_api/find?view=suggest.
 * @typedef {object} FindSuggestAnswer
 * @property {string} q
 * @property {number} total
 * @property {Record<string, number>} counts
 * @property {number} limit
 * @property {number} offset
 * @property {FindSuggestItem[]} items
 */

/**
 * A source detail record returned by /_api/sources?slug=<slug>&view=detail.
 * @typedef {object} SourceDetailRecord
 * @property {string} [id]
 * @property {string} [slug]
 * @property {string} [title]
 * @property {string} [type]
 * @property {string | string[]} [provider]
 * @property {string} [url]
 * @property {string} [originalUrl]
 * @property {string} [archiveItemUrl]
 * @property {{ canonicalDatasetUrl?: string, waybackUrl?: string }} [viewport]
 * @property {string} [description]
 * @property {string} [shortCitation]
 * @property {string} [category]
 * @property {string} [date]
 * @property {string} [dateDisplay]
 * @property {string | { name?: string, status?: string, note?: string, url?: string } | null} [license]
 * @property {number} [referenceCount]
 * @property {Array<{ label?: string, url?: string, name?: string, type?: string, size?: number }>} [downloads]
 */

/**
 * Answer shape of /_api/sources?slug=<slug>&view=detail.
 * @typedef {object} SourceDetailAnswer
 * @property {number} [schemaVersion]
 * @property {SourceDetailRecord} [item]
 */

/**
 * Answer shape of /_api/sources?q=<q>&limit=<n>.
 * @typedef {object} SourceSearchAnswer
 * @property {SourceDetailRecord[]} [sources]
 * @property {number} [total]
 */

/**
 * Fetch JSON with an optional AbortSignal; returns null on non-OK status or network error.
 * @template T
 * @param {string} url
 * @param {AbortSignal} [signal]
 * @returns {Promise<T | null>}
 */
async function getJsonOrNull(url, signal) {
  try {
    const response = await fetch(url, signal ? { signal } : {});
    if (!response.ok) return null;
    return /** @type {Promise<T>} */ (response.json());
  } catch {
    return null;
  }
}

/**
 * Typeahead search across all Civgraph entity types (People, Elections, Maps, Places, Parties,
 * Offices, Sources).
 * @param {string} query
 * @param {AbortSignal} [signal]
 * @returns {Promise<FindSuggestAnswer | null>}
 */
export function suggestAll(query, signal) {
  const params = new URLSearchParams({ q: query, view: 'suggest' });
  return getJsonOrNull(`/_api/find?${params.toString()}`, signal);
}

/**
 * Full bibliographic record for one catalogued source by its Browse slug.
 * @param {string} slug
 * @param {AbortSignal} [signal]
 * @returns {Promise<SourceDetailAnswer | null>}
 */
export function fetchSourceDetail(slug, signal) {
  const params = new URLSearchParams({ slug, view: 'detail' });
  return getJsonOrNull(`/_api/sources?${params.toString()}`, signal);
}

/**
 * Search catalogued sources by text to resolve a citation to its Browse source record.
 * @param {string} query
 * @param {number} [limit]
 * @param {AbortSignal} [signal]
 * @returns {Promise<SourceSearchAnswer | null>}
 */
export function searchCataloguedSources(query, limit = 5, signal) {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  return getJsonOrNull(`/_api/sources?${params.toString()}`, signal);
}
