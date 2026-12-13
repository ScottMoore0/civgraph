/**
 * Named queries: the PRONI eCatalogue (D1 civgraph-proni, binding PRONI_DB): records, their
 * full-text index (proni_fts, FTS5) and Extracted Dates (ext) (storage slice ST-6). The filter
 * clauses and the FTS match text come from packages/api/src/handlers/proni/_query.js (buildFilters,
 * buildMatch); the builders here assemble the statements around them. `matched` says whether a
 * full-text match leads the parameters.
 */

/** The search list's columns: a trimmed description preview of `preview` characters. */
const searchCols = (/** @type {number} */ preview) => `p.ref, p.slug, p.title, p.level, p.dates, p.parent,
  p.parent_slug AS parentSlug, p.has_children AS hasChildren, p.fond,
  p.access, p.digital_record AS digitalRecord, ext.ext_start_year AS startYear, ext.ext_end_year AS endYear,
  substr(p.description,1,${preview + 1}) AS descPreview, length(p.description) AS descLen`;

const EXPORT_COLS = 'p.ref, p.title, p.level, p.dates, p.access, p.digital_record, p.parent, '
  + 'ext.ext_display, ext.ext_start_year, ext.ext_end_year, ext.ext_circa, ext.ext_estimated, ext.ext_bound, ext.ext_undated, '
  + 'p.description';

const CHILD_COLS = 'ref, slug, title, level, dates, has_children AS hasChildren';
// proni.* columns are qualified because the item query LEFT JOINs the Extracted Dates
// "Additional Data" table (ext), which also has a `ref` column.
const ITEM_COLS = 'proni.ref, proni.slug, proni.title, proni.level, proni.dates, proni.description, '
  + 'proni.access, proni.digital_record AS digitalRecord, proni.has_children AS hasChildren, proni.fond, '
  + 'ext.ext_display, ext.ext_start_year, ext.ext_end_year, ext.ext_circa, ext.ext_estimated, ext.ext_bound, ext.ext_undated';

/** ' AND <filters>' after a full-text match, or '' */
const andWhere = (/** @type {string[]} */ where) => (where.length ? ' AND ' + where.join(' AND ') : '');

// A child's sort key within its parent (PRONI.node): the reference after the parent prefix,
// numeric parts numerically (…/2 before …/10) and letter suffixes (56C) breaking ties as text.

export const PRONI = Object.freeze({
  /** [match?, ...filters] -> { level, n }: /_api/proni/count?breakdown=1 */
  levelCounts: (/** @type {boolean} */ matched, /** @type {string} */ joinExt, /** @type {string[]} */ where) => (matched
    ? `SELECT p.level AS level, COUNT(*) AS n FROM proni_fts f JOIN proni p ON p.rowid = f.rowid${joinExt} WHERE proni_fts MATCH ?${andWhere(where)} GROUP BY p.level ORDER BY p.level`
    : `SELECT p.level AS level, COUNT(*) AS n FROM proni p${joinExt} WHERE ${where.join(' AND ')} GROUP BY p.level ORDER BY p.level`),
  /** [match?, ...filters] -> { n } */
  count: (/** @type {boolean} */ matched, /** @type {string} */ joinExt, /** @type {string[]} */ where) => (matched
    ? `SELECT COUNT(*) AS n FROM proni_fts f JOIN proni p ON p.rowid = f.rowid${joinExt} WHERE proni_fts MATCH ?${andWhere(where)}`
    : `SELECT COUNT(*) AS n FROM proni p${joinExt} WHERE ${where.join(' AND ')}`),
  /**
   * [match] -> { n }: the count with no filters, straight from the full-text index. Every indexed
   * document is a record (the index is filled from proni's own rows and nothing is ever deleted;
   * LANDING/proni-app has the check), so the join to proni that count() makes cannot drop a row.
   */
  countMatchOnly: 'SELECT COUNT(*) AS n FROM proni_fts WHERE proni_fts MATCH ?',
  /**
   * [...year filters] -> { n }: a year-range count with no other filter, from the Extracted Dates
   * index alone (ext_years_ref covers it). ext holds one row per record, keyed by its reference.
   */
  countYearsOnly: (/** @type {string[]} */ where) => `SELECT COUNT(*) AS n FROM ext WHERE ${where.join(' AND ')}`,
  /** [match?, ...filters, limit, offset] -> the CSV export's columns, by ref */
  exportPage: (/** @type {boolean} */ matched, /** @type {string[]} */ where) => (matched
    ? `SELECT ${EXPORT_COLS} FROM proni_fts f JOIN proni p ON p.rowid = f.rowid LEFT JOIN ext ON ext.ref = p.ref WHERE proni_fts MATCH ?${andWhere(where)} ORDER BY p.ref LIMIT ? OFFSET ?`
    : `SELECT ${EXPORT_COLS} FROM proni p LEFT JOIN ext ON ext.ref = p.ref WHERE ${where.join(' AND ')} ORDER BY p.ref LIMIT ? OFFSET ?`),
  /** [REF] -> the search columns of the record with exactly this reference */
  exactRef: (/** @type {number} */ preview) => `SELECT ${searchCols(preview)} FROM proni p LEFT JOIN ext ON ext.ref = p.ref WHERE p.ref = ?1 LIMIT 1`,
  /**
   * [match, ...filters, limit, offset] -> search columns (and rank when ranked by relevance), in
   * order of `key` `dir` then reference. Two passes: the inner query orders the matches on their
   * sort keys alone and keeps one page of row ids; only that page reads the wide columns (the
   * description preview above all) and the Extracted Dates. One pass read them for every match.
   */
  searchMatched: (/** @type {number} */ preview, /** @type {string[]} */ where, /** @type {string} */ key, /** @type {'ASC' | 'DESC'} */ dir, /** @type {boolean} */ withRank) => {
    const ext = /\bext\./.test(`${key} ${where.join(' ')}`) ? ' LEFT JOIN ext ON ext.ref = p.ref' : '';
    return `SELECT ${searchCols(preview)}${withRank ? ', h.k AS rank' : ''}
             FROM (SELECT p.rowid AS rid, ${key} AS k, p.ref AS r
                     FROM proni_fts f JOIN proni p ON p.rowid = f.rowid${ext}
                    WHERE proni_fts MATCH ?${andWhere(where)}
                    ORDER BY k ${dir}, r LIMIT ? OFFSET ?) h
             JOIN proni p ON p.rowid = h.rid LEFT JOIN ext ON ext.ref = p.ref
             ORDER BY h.k ${dir}, h.r`;
  },
  /**
   * [match, limit, offset, slack] -> search columns, rank and `complete`, by relevance then
   * reference, with no filters. FTS5 ranks the matches itself (ORDER BY rank, its bm25) and hands
   * over only the best offset + limit + slack of them, so each match is scored once, inside the
   * index, and D1 reads only the rows handed over: the cut-off form this replaces scored every
   * match twice and read each of them three times (366,538 rows for "belfast", local D1). FTS5
   * breaks a tie in score by row id, not by reference, so the page is ordered here by score then
   * reference among the matches at or under the (offset + limit)th score, and `complete` says
   * whether those were all handed over: fewer than asked for came (every match did), or the last
   * one scored worse than the cut-off. A page that is not complete is asked again of
   * searchMatched (handlers/proni/search.js runSearch).
   */
  searchTop: (/** @type {number} */ preview) => `WITH t AS MATERIALIZED (
               SELECT rowid AS rid, rank AS k FROM proni_fts WHERE proni_fts MATCH ?1 ORDER BY rank LIMIT ?2 + ?3 + ?4),
             c AS (SELECT (SELECT k FROM t ORDER BY k LIMIT 1 OFFSET ?2 + ?3 - 1) AS cut, COUNT(*) AS n, MAX(k) AS worst FROM t)
             SELECT ${searchCols(preview)}, t.k AS rank, (c.n < ?2 + ?3 + ?4 OR c.worst > c.cut) AS complete
               FROM t CROSS JOIN c JOIN proni p ON p.rowid = t.rid LEFT JOIN ext ON ext.ref = p.ref
              WHERE t.k <= coalesce(c.cut, 1e300)
              ORDER BY t.k, p.ref LIMIT ?2 OFFSET ?3`,
  /**
   * [...seek, window, match, ...filters, limit, offset] -> search columns, by start
   * year (`dir`) then reference: a date-ordered search that walks the year index (proni_years_asc
   * or proni_years_desc, migration 0002) in order and keeps the entries the full-text match holds,
   * instead of joining every match to its record and sorting them all ("belfast" by date: 488,648
   * rows read before, about 122,400 now, local D1). The walk reads at most `window` index
   * entries (from the seek point, `seek` being 'p.start_year <= ?' or nothing), so a full page is
   * the true page (the window is a prefix of the order); a short one may only mean the window
   * ended, and the handler then asks searchMatched (runSearch). `filters` are over the window's
   * columns: w.r (reference), w.e (end year).
   */
  searchWalk: (/** @type {number} */ preview, /** @type {'ASC' | 'DESC'} */ dir, /** @type {string[]} */ seek, /** @type {string[]} */ filters) => `SELECT ${searchCols(preview)}
             FROM (SELECT w.rid, w.k, w.r
                     FROM (SELECT p.rowid AS rid, p.start_year AS k, p.ref AS r, p.end_year AS e
                             FROM proni p INDEXED BY ${dir === 'ASC' ? 'proni_years_asc' : 'proni_years_desc'}${seek.length ? ` WHERE ${seek.join(' AND ')}` : ''}
                            ORDER BY p.start_year ${dir}, p.ref LIMIT ?) w
                    WHERE w.rid IN (SELECT rowid FROM proni_fts WHERE proni_fts MATCH ?)${andWhere(filters)}
                    ORDER BY w.k ${dir}, w.r LIMIT ? OFFSET ?) h
             JOIN proni p ON p.rowid = h.rid LEFT JOIN ext ON ext.ref = p.ref
             ORDER BY h.k ${dir}, h.r`,
  /**
   * [] -> { n }: 2 once migration 0002 has run (proni.start_year/end_year hold the Extracted Dates
   * years and the walk's indexes exist; the migration builds the indexes last). Asked once per
   * isolate (handlers/proni/_read.js yearsOnProni).
   */
  yearsReady: "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'index' AND name IN ('proni_years_asc', 'proni_years_desc')",
  /** [...filters, limit, offset] -> search columns */
  searchFiltered: (/** @type {number} */ preview, /** @type {string[]} */ where, /** @type {string} */ order) => `SELECT ${searchCols(preview)} FROM proni p LEFT JOIN ext ON ext.ref = p.ref
             WHERE ${where.join(' AND ')}
             ORDER BY ${order} LIMIT ? OFFSET ?`,
  /** [] -> the top-level records */
  roots: `SELECT ${CHILD_COLS}, fond FROM proni WHERE parent = '' ORDER BY ref`,
  /** [ref] -> one record with its Extracted Dates */
  item: `SELECT ${ITEM_COLS} FROM proni LEFT JOIN ext ON ext.ref = proni.ref WHERE proni.ref = ?1 LIMIT 1`,
  /**
   * [ref, parent, segmentInt, segment, childLimit, ...ancestor refs] -> at most one row: the record
   * (ITEM_COLS) with, in the same statement, what the browse node needs around it: `childrenJson`
   * (its children, the first childLimit of them, or all when childLimit is -1, each with its
   * natural-order key `k`, `s`: the segment after the parent as a number, written as text so no
   * digit is lost, and as text), the sibling navigation (`navFirst`, `navLast`, `navPrev`,
   * `navNext`, `navTotal`, `navPosition`), `childCount`, and `ancestorsJson`. One query where the
   * record page used to run eleven (the item, the children, six sibling queries, the ancestors and
   * the child count, plus the head's own item lookup); the parts read the same rows they did as
   * separate statements. The keys come back with the children, so the order does not depend on
   * how json_group_array meets the rows (node.js sorts by them).
   */
  node: (/** @type {number} */ ancestorCount) => {
    const seg = "substr(s.ref, CASE WHEN ?2 = '' THEN 1 ELSE length(?2) + 2 END)";
    const key = `CAST(${seg} AS INTEGER)`;
    const kseg = 'substr(c.ref, length(?1) + 2)';
    const sib = (/** @type {string} */ cond, /** @type {string} */ dir) => `(SELECT s.ref FROM proni s WHERE s.parent = ?2${cond} ORDER BY ${key} ${dir}, ${seg} ${dir} LIMIT 1)`;
    const anc = Array.from({ length: ancestorCount }, (_, i) => `?${i + 6}`).join(',');
    return `SELECT ${ITEM_COLS},
      (SELECT json_group_array(json_object('ref', c.ref, 'slug', c.slug, 'title', c.title, 'level', c.level, 'dates', c.dates, 'hasChildren', c.has_children, 'k', CAST(c.k AS TEXT), 's', c.s))
         FROM (SELECT c.ref, c.slug, c.title, c.level, c.dates, c.has_children, CAST(${kseg} AS INTEGER) AS k, ${kseg} AS s
                 FROM proni c WHERE c.parent = ?1 ORDER BY k, s LIMIT ?5) c) AS childrenJson,
      ${sib('', 'ASC')} AS navFirst,
      ${sib('', 'DESC')} AS navLast,
      ${sib(` AND (${key}, ${seg}) < (?3, ?4)`, 'DESC')} AS navPrev,
      ${sib(` AND (${key}, ${seg}) > (?3, ?4)`, 'ASC')} AS navNext,
      (SELECT COUNT(*) FROM proni s WHERE s.parent = ?2) AS navTotal,
      (SELECT COUNT(*) FROM proni s WHERE s.parent = ?2 AND (${key}, ${seg}) <= (?3, ?4)) AS navPosition,
      CASE WHEN ?5 >= 0 THEN (SELECT COUNT(*) FROM proni c WHERE c.parent = ?1) END AS childCount,
      ${ancestorCount ? `(SELECT json_group_array(json_object('ref', a.ref, 'slug', a.slug, 'title', a.title)) FROM proni a WHERE a.ref IN (${anc}))` : "'[]'"} AS ancestorsJson
      FROM proni LEFT JOIN ext ON ext.ref = proni.ref WHERE proni.ref = ?1 LIMIT 1`;
  },
});
