/**
 * The library catalogue search apps' search language (the Independent QUB Library Search,
 * site/apps/qub-catalogue/, and the Irish University Libraries Search, site/apps/library-search/):
 * the scope topics, the orders, the advanced fields, the search state they share, and how the
 * free text and the advanced fields fold into the API's q. The libraries endpoint reads QUB's
 * language (packages/api/src/handlers/libraries/_query.js), so both apps write it once, here.
 * Pure (no DOM, no fetch). Moved here from the QUB app's config.js and url-state.js on
 * 15 Dec 2026 (stream w55-rf-t5) with no change, so that no app imports another. Served at
 * /pkg/ui/search-app/catalogue-search.js (packages/served.json).
 */

/** Civgraph's scope topics, A to H (the server's list, qub/_query.js QUB_TAGS; the names come with the figures). */
export const TAG_LETTERS = Object.freeze(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);

/** The orders a search can take. */
export const SORTS = Object.freeze(['relevance', 'year', 'title']);

/**
 * The advanced search's fields: each searches one field of the record, as `field:"words"` in the
 * free text the API reads (qub/_query.js buildMatch). Its key is the address's parameter.
 */
export const ADVANCED = Object.freeze([
  { key: 'title', label: 'Title', field: 'title' },
  { key: 'author', label: 'Author', field: 'author' },
  { key: 'subject', label: 'Subject', field: 'subject' },
  { key: 'notes', label: 'Notes', field: 'notes' },
]);

/**
 * A catalogue search: the search box, the advanced fields, the topics, the formats, the years and
 * the order. The Libraries Search adds its libraries (site/apps/library-search/url-state.js).
 * @typedef {object} CatalogueSearchState
 * @property {string} q
 * @property {string} title
 * @property {string} author
 * @property {string} subject
 * @property {string} notes
 * @property {string[]} tags
 * @property {import('../../core/src/qub-formats.mjs').QubFormatGroup[]} formats
 * @property {string} from
 * @property {string} to
 * @property {'relevance' | 'year' | 'title'} sort
 * @property {'asc' | 'desc'} dir
 */

/**
 * The free text the API reads: the search box, then each advanced field as `field:"words"`
 * (packages/api/src/handlers/qub/_query.js buildMatch).
 * @param {CatalogueSearchState} s
 */
export function apiText(s) {
  const parts = [s.q];
  for (const a of ADVANCED) {
    const words = String(s[/** @type {'title' | 'author' | 'subject' | 'notes'} */ (a.key)] || '').replace(/"/g, ' ').replace(/\s+/g, ' ').trim();
    if (words) parts.push(`${a.field}:"${words}"`);
  }
  return parts.filter(Boolean).join(' ');
}

/** Does the search use an advanced field? @param {CatalogueSearchState} s */
export const hasAdvanced = (s) => ADVANCED.some((a) => Boolean(s[/** @type {'title' | 'author' | 'subject' | 'notes'} */ (a.key)]));
