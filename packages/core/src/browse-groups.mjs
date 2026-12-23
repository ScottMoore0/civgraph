/**
 * How a Browse record's section and kind are kept in the search index (browse_search_terms), and
 * the range of terms that finds them: a section's term is a prefix of the terms of the headings
 * under it, as a word is a prefix of the words that start with it. Written by the loader
 * (packages/loader/src/ingest-browse-lists.mjs), read by /_api/find and /_api/sources.
 * searchTerms() gives letters and digits only, so no word a reader types can meet a '#' term. Pure.
 */

/** The prefix of each group's terms: '#s/statistics/census/', '#k/books/'. */
export const GROUP_TERM_PREFIXES = Object.freeze({ section: '#s/', kind: '#k/' });

/** The kinds of the Books / Tables / Sources list (its '#k/' terms), [id, name] in order: the words of its own title. */
export const SOURCE_KINDS = Object.freeze(/** @type {const} */ ([['books', 'Books'], ['tables', 'Tables'], ['sources', 'Sources']]));

/** A group's id as an address gives it: letters, digits and dashes, in parts. */
const GROUP_ID = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;

/**
 * The first term of a group and the first after its last ('0' is the character after '/'), or null
 * when the value cannot be a group's id.
 * @param {'section' | 'kind'} group
 * @param {string} id  'statistics', 'statistics/census', 'books'
 * @returns {[string, string] | null}
 */
export function groupTermRange(group, id) {
  if (id.length > 200 || !GROUP_ID.test(id)) return null;
  return [`${GROUP_TERM_PREFIXES[group]}${id}/`, `${GROUP_TERM_PREFIXES[group]}${id}0`];
}

/** The row of browse_search that holds the sections and their counts (its `detail`, as JSON). */
export const SECTIONS_DOC_ID = 'sections:all';
