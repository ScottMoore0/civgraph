/**
 * Named queries: the combined Irish university libraries catalogue (binding LIBRARY_DB, D1
 * library-catalogue; not bound until the owner approves it, LANDING.md of w29-libraries). Built
 * by scripts/records/library/build_app_db.py; its schema is scripts/records/library/library-schema.sql:
 *
 *   lib_source    one row per library (its "Held by" order, names, credit, figures)
 *   lib_rec       one row per library record, as the library catalogued it, with its link to
 *                 the library's own catalogue and the work it belongs to (the holding table)
 *   lib_work      one row per work (records of one publication, clustered by combine.py): what
 *                 the search matches, filters and sorts on
 *   lib_work_fts  FTS5 over the works' title, author, subjects, notes and facets
 *
 * `facets` holds the filter tokens ('scopein', 'src<library>', 'tag<a-h>'), so the library and
 * topic filters are part of the full-text match. The match text and the year and format filters
 * come from packages/api/src/handlers/libraries/_query.js; the builders here assemble the
 * statements around them. A page of works comes back as one row per holding (the work's every
 * library record, in "Held by" order), for the handler to group.
 */

/** A holding's columns in a search page or the export (r: lib_rec, s: lib_source, w: lib_work). */
const HOLDING_COLS = 'h.rid AS work, w.work_key AS workKey, w.tags AS workTags, r.source, r.mms_id AS mmsId, r.title, r.author, '
  + 'r.imprint, r.year, r.format, r.holding_url AS holdingUrl';

const EXPORT_COLS = 'w.work_key, w.sources, r.source, r.mms_id, r.title, r.author, r.imprint, r.year, r.format, r.language, '
  + 'r.shelf, r.subjects, r.tags, r.scope_reason, r.holding_url';

const ITEM_COLS = 'r.source, r.mms_id AS mmsId, r.work, r.title, r.author, r.imprint, r.year, r.date_text AS dateText, r.format, '
  + 'r.language, r.shelf, r.subjects, r.scope, r.tags, r.scope_reason AS scopeReason, r.scope_method AS scopeMethod, r.detail, '
  + 'r.holding_url AS holdingUrl';

/** ' AND <filters>' after a full-text match, or '' */
const andWhere = (/** @type {string[]} */ where) => (where.length ? ' AND ' + where.join(' AND ') : '');

export const LIBRARIES = Object.freeze({
  /**
   * [match, ...filters, limit, offset] -> one row per holding of a page of works, in order of
   * `key` `dir` then the work, each work's holdings in "Held by" order. The inner query orders the
   * matching works on their keys alone and keeps one page of work ids.
   */
  searchMatched: (/** @type {string[]} */ where, /** @type {string} */ key, /** @type {'ASC' | 'DESC'} */ dir) => `SELECT ${HOLDING_COLS}
             FROM (SELECT q.rowid AS rid, ${key} AS k
                     FROM lib_work_fts f JOIN lib_work q ON q.rowid = f.rowid
                    WHERE lib_work_fts MATCH ?${andWhere(where)}
                    ORDER BY k ${dir}, q.rowid LIMIT ? OFFSET ?) h
             JOIN lib_work w ON w.rowid = h.rid
             JOIN lib_rec r ON r.work = h.rid
             JOIN lib_source s ON s.id = r.source
             ORDER BY h.k ${dir}, h.rid, s.position`,
  /** [match, ...filters, cap] -> { n } how many works match, counted up to `cap` + 1 */
  countMatched: (/** @type {string[]} */ where) => `SELECT COUNT(*) AS n FROM (SELECT 1 FROM lib_work_fts f JOIN lib_work q ON q.rowid = f.rowid
             WHERE lib_work_fts MATCH ?${andWhere(where)} LIMIT ?)`,
  /** [match, ...filters, limit, offset] -> the CSV export's columns, a page of works at a time, by work then "Held by" order */
  exportPage: (/** @type {string[]} */ where) => `SELECT ${EXPORT_COLS}
             FROM (SELECT q.rowid AS rid FROM lib_work_fts f JOIN lib_work q ON q.rowid = f.rowid
                    WHERE lib_work_fts MATCH ?${andWhere(where)} ORDER BY q.rowid LIMIT ? OFFSET ?) h
             JOIN lib_work w ON w.rowid = h.rid
             JOIN lib_rec r ON r.work = h.rid
             JOIN lib_source s ON s.id = r.source
             ORDER BY h.rid, s.position`,
  /** [source, mmsId] -> one library record with its detail JSON */
  item: `SELECT ${ITEM_COLS} FROM lib_rec r WHERE r.source = ?1 AND r.mms_id = ?2 LIMIT 1`,
  /** [work] -> the work's every library record, in "Held by" order */
  holders: `SELECT r.source, r.mms_id AS mmsId, r.title, r.imprint, r.holding_url AS holdingUrl
             FROM lib_rec r JOIN lib_source s ON s.id = r.source WHERE r.work = ?1 ORDER BY s.position, r.mms_id`,
  /** [] -> the libraries, in "Held by" order */
  sources: `SELECT id, position, name, short, library, catalogue_url AS catalogueUrl, snapshot, credit, records,
             catalogue_total AS catalogueTotal FROM lib_source ORDER BY position`,
  /** [] -> { key, n } the figures: 'records', 'works', 'works:multi', 'records:<id>', 'works:<id>', 'tag:A'..'tag:H' */
  stats: 'SELECT key, n FROM lib_stats ORDER BY key',
});
