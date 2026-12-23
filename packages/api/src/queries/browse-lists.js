/**
 * Named queries of Browse's search (/_api/find) and its Elections and Maps lists (/_api/lists),
 * over browse_search, browse_search_terms and browse_list_rows (packages/loader/src/
 * ingest-browse-lists.mjs; Browse review phase 1, 28 Nov 2026).
 *
 * A search reads the records that have its words: each word is a prefix range of
 * browse_search_terms (term >= ?lo AND term < ?hi, on its primary key), never a scan of the
 * records. Every value reaches the database as a parameter; the builders take only counts and
 * column names from the handler's own lists.
 */

/**
 * The records with every one of `words` words (each a pair of placeholders, its range's low and
 * high ends), optionally of one type. A catalogue section is one more such range: the terms of a
 * section are the prefixes of its headings' (packages/core/src/browse-groups.mjs).
 * @param {string[][]} words  [[lo, hi], ...] placeholders, e.g. [['?3', '?4']]
 * @param {string | null} type  the type's placeholder, or null for every type
 */
const hits = (words, type) => [
  ...words.map(([lo, hi]) => `d.doc_id IN (SELECT doc_id FROM browse_search_terms WHERE term >= ${lo} AND term < ${hi})`),
  ...(type ? [`d.type = ${type}`] : []),
].join(' AND ');

export const FIND = Object.freeze({
  /**
   * [label, label prefix LIKE, ...word ranges, type?, limit, offset] -> { type, slug, label, detail,
   * yearFrom, yearTo }: the label itself first, then a label that starts with the words, then the
   * most prominent records.
   */
  page: (/** @type {string[][]} */ words, /** @type {string | null} */ type, /** @type {string} */ limit, /** @type {string} */ offset) =>
    `SELECT d.type, d.slug, d.label, d.detail, d.year_from AS yearFrom, d.year_to AS yearTo FROM browse_search d
     WHERE ${hits(words, type)}
     ORDER BY (d.label_norm = ?1) DESC, (d.label_norm LIKE ?2) DESC, d.boost DESC, d.ord LIMIT ${limit} OFFSET ${offset}`,
  /** [the sections row's id] -> { detail }: the sections document, one row by its key */
  sections: 'SELECT detail FROM browse_search WHERE doc_id = ?1',
  /** [...word ranges] -> { type, n }: how many records of each type have the words */
  counts: (/** @type {string[][]} */ words) =>
    `SELECT d.type, COUNT(*) AS n FROM browse_search d WHERE ${hits(words, null)} GROUP BY d.type ORDER BY d.type`,
});

export const GROUPS = Object.freeze({
  /**
   * A filter clause for an index list: the records of `type` whose section or kind terms fall in a
   * range (placeholders of its low and high ends, and of the type's prefix, its end and its length
   * plus one). The terms are read on browse_search_terms' own key. `broad`: the group holds a good
   * part of the list, so the list is walked in its order and tested ('+' keeps the slug index out),
   * which stops at the page's last row; else the group's records are fetched by slug.
   */
  filter: (/** @type {[string, string]} */ [lo, hi], /** @type {[string, string, string]} */ [from, to, cut], /** @type {boolean} */ broad) =>
    `${broad ? '+' : ''}slug IN (SELECT substr(doc_id, ${cut}) FROM browse_search_terms WHERE term >= ${lo} AND term < ${hi} AND doc_id >= ${from} AND doc_id < ${to})`,
});

export const LISTS = Object.freeze({
  /** [type, ...filter binds, limit, offset] -> { card } one page of a list */
  page: (/** @type {string} */ clause, /** @type {string} */ orderBy, /** @type {number} */ bindCount) =>
    `SELECT card FROM browse_list_rows WHERE type = ?1${clause} ORDER BY ${orderBy} LIMIT ?${bindCount + 1} OFFSET ?${bindCount + 2}`,
  /** [type, ...filter binds] -> { n } */
  count: (/** @type {string} */ clause) => `SELECT COUNT(*) AS n FROM browse_list_rows WHERE type = ?1${clause}`,
  /** [type, ...filter binds] -> { value, label, n }: one facet's options under the other filters */
  facet: (/** @type {string} */ column, /** @type {string} */ labelColumn, /** @type {string} */ clause) =>
    `SELECT ${column} AS value, MIN(${labelColumn}) AS label, COUNT(*) AS n FROM browse_list_rows WHERE type = ?1${clause} AND ${column} IS NOT NULL GROUP BY ${column} ORDER BY n DESC, value`,
  /** [type, ...filter binds] -> { min, max }: the years the rows span */
  years: (/** @type {string} */ clause) => `SELECT MIN(year_from) AS min, MAX(year_to) AS max FROM browse_list_rows WHERE type = ?1${clause}`,
  /** [type, ...filter binds, limit] -> the rows of a list as its CSV gives them */
  csv: (/** @type {string} */ clause, /** @type {string} */ orderBy, /** @type {number} */ bindCount) =>
    `SELECT slug, title, date, year_from AS yearFrom, year_to AS yearTo, body, grouping, scope, kind, entry, provider, card FROM browse_list_rows
     WHERE type = ?1${clause} ORDER BY ${orderBy} LIMIT ?${bindCount + 1}`,
});
