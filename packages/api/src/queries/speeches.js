/**
 * Named queries: the Lawmakers app's speech search (one database per chamber, SPEECHES_<BODY>_DB;
 * local SQLite files until the owner approves D1 databases, LANDING.md). Built by
 * scripts/records/speeches/build-speeches-db.py:
 *
 *   speeches         one row per speech and language, rowid in date order
 *   speeches_fts     FTS5 over text and facets (external content: speeches)
 *   speech_speakers, speech_parties, speech_years, speech_stats   the filters' lists and the figures
 *
 * The match text comes from packages/api/src/handlers/speeches/_query.js (buildMatch). Because
 * rowid order is date order, the year range is a rowid range on the index (from speech_years) and
 * the newest/oldest orders are the index's own rowid order.
 */

const ROW_COLS = 's.speech_id AS id, s.date, s.debate_title AS title, s.speaker_name AS speakerName, s.speaker_key AS speakerKey, '
  + 's.person_id AS personId, s.party, s.constituency, s.lang, s.n_words AS words, s.source_url AS sourceUrl';

/** The rowid bounds of a year range: ?from year (or the first), ?to year (or the last). */
const ROWID_RANGE = '(SELECT coalesce(min(first_rowid), 1) FROM speech_years WHERE year >= ?2) '
  + 'AND (SELECT coalesce(max(last_rowid), 0) FROM speech_years WHERE year <= ?3)';

const SNIPPET = "snippet(speeches_fts, 0, char(2), char(3), ' … ', 32) AS snippet";

export const SPEECHES = Object.freeze({
  /**
   * [match, fromYear, toYear, limit, offset] -> a page of matching speeches, newest or oldest first,
   * with a snippet ( and  around each match): the index's own rowid order, so a page
   * costs its rows whatever the number of matches.
   * @param {'newest' | 'oldest'} sort
   */
  byDate: (sort) => `SELECT ${ROW_COLS}, ${SNIPPET}
    FROM speeches_fts JOIN speeches s ON s.rowid = speeches_fts.rowid
    WHERE speeches_fts MATCH ?1 AND speeches_fts.rowid BETWEEN ${ROWID_RANGE}
    ORDER BY speeches_fts.rowid ${sort === 'oldest' ? 'ASC' : 'DESC'} LIMIT ?4 OFFSET ?5`,
  /**
   * [match, fromYear, toYear, limit, offset, window] -> a page by relevance (bm25), ranked among the
   * `window` most recent matches. Ranking every match of a common word reads its whole doclist
   * with positions (5 s for "minister" over the Seanad); the window keeps a page under 60 ms. The
   * rowid IN (page) lets the index seek the page's rows, not re-run the match for each.
   */
  byRelevance: `WITH hits AS (SELECT rowid AS rid, rank AS r FROM speeches_fts
      WHERE speeches_fts MATCH ?1 AND rowid BETWEEN ${ROWID_RANGE} ORDER BY rowid DESC LIMIT ?6),
    page AS (SELECT rid, r FROM hits ORDER BY r, rid DESC LIMIT ?4 OFFSET ?5)
    SELECT ${ROW_COLS}, ${SNIPPET}
    FROM page JOIN speeches_fts ON speeches_fts.rowid = page.rid JOIN speeches s ON s.rowid = page.rid
    WHERE speeches_fts MATCH ?1 AND speeches_fts.rowid IN (SELECT rid FROM page) ORDER BY page.r, page.rid DESC`,
  /** [match, fromYear, toYear, cap] -> { n } the matches, counted up to cap */
  count: `SELECT count(*) AS n FROM (SELECT 1 FROM speeches_fts WHERE speeches_fts MATCH ?1 AND speeches_fts.rowid BETWEEN ${ROWID_RANGE} LIMIT ?4)`,
  /** [speechId] -> the speech with its text, date and section */
  speech: `SELECT s.rowid AS rid, s.section, ${ROW_COLS}, s.role, s.text FROM speeches s WHERE s.speech_id = ?1`,
  /** [date, section, limit] -> the speeches of that debate section, in order, with their text */
  section: `SELECT s.rowid AS rid, ${ROW_COLS}, s.role, s.text FROM speeches s
    WHERE s.date = ?1 AND s.section IS ?2 ORDER BY s.rowid LIMIT ?3`,
  /** [] -> { key, value } the chamber's figures */
  stats: 'SELECT key, value FROM speech_stats',
  /** [] -> the speakers, most words first */
  speakers: 'SELECT speaker_key AS key, name, person_id AS personId, party, speeches, words, first_date AS first, last_date AS last '
    + 'FROM speech_speakers ORDER BY words DESC',
  /** [] -> the party labels, most words first */
  parties: 'SELECT party, speeches, words, first_date AS first, last_date AS last FROM speech_parties ORDER BY words DESC',
  /** [] -> speeches and words per year */
  years: 'SELECT year, speeches, words FROM speech_years ORDER BY year',
});
