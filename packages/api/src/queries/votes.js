/** Named queries: divisions, their votes, and the per-person and per-party vote documents (storage slice ST-6). */

export const VOTES = Object.freeze({
  /** [shard] -> { division_id, record } */
  shardDivisions: 'SELECT division_id, record FROM divisions WHERE shard = ?1 ORDER BY ord, division_id',
  /** [shard] -> { division_id, entry } */
  shardVotes: 'SELECT v.division_id, v.entry FROM division_votes v JOIN divisions d ON d.division_id = v.division_id WHERE d.shard = ?1 ORDER BY v.division_id, v.ord',
  /** [divisionId] -> { division_id, record } */
  division: 'SELECT division_id, record FROM divisions WHERE division_id = ?1',
  /** [divisionId] -> { entry } */
  divisionVotes: 'SELECT entry FROM division_votes WHERE division_id = ?1 ORDER BY ord',
  /** [personId] -> { record } */
  person: 'SELECT record FROM vote_persons WHERE person_id = ?1',
  /** [slug] -> { record } */
  party: 'SELECT record FROM vote_parties WHERE slug = ?1',
  /** [body, fromDate, toDate, limit, offset] -> a page of one body's divisions, newest first (the Lawmakers app's list) */
  list: "SELECT division_id AS id, date, number, title, json_extract(record, '$.question') AS question, "
    + "json_extract(record, '$.result') AS result, json_extract(record, '$.ayes') AS ayes, json_extract(record, '$.noes') AS noes, "
    + "json_extract(record, '$.citations') AS citations "
    + 'FROM divisions WHERE body = ?1 AND date >= ?2 AND date <= ?3 ORDER BY date DESC, division_id DESC LIMIT ?4 OFFSET ?5',
  /** [body, fromDate, toDate] -> { n } */
  listCount: 'SELECT count(*) AS n FROM divisions WHERE body = ?1 AND date >= ?2 AND date <= ?3',
  /**
   * [personId] -> { body, year, n }: how many divisions a person voted in, by body and year (their
   * votes page: the chamber and year filters, the total, and whether a page is past the end)
   */
  personFacets: 'SELECT d.body AS body, substr(d.date, 1, 4) AS year, count(*) AS n '
    + 'FROM division_votes v JOIN divisions d ON d.division_id = v.division_id WHERE v.person_id = ?1 '
    + 'GROUP BY d.body, substr(d.date, 1, 4) ORDER BY year DESC, body',
  /**
   * [personId, body ('' for every body), fromDate, toDate, limit, offset] -> one page of a person's votes,
   * newest first, each with its division: title, question, result, totals and source as recorded, and
   * the member's vote, whether they told it, and the party it is filed under
   * (/browse/persons/<slug>/votes)
   */
  personPage: "SELECT d.division_id AS id, d.body, d.date, d.number, d.title, json_extract(d.record, '$.question') AS question, "
    + "json_extract(d.record, '$.result') AS result, json_extract(d.record, '$.ayes') AS ayes, json_extract(d.record, '$.noes') AS noes, "
    + "json_extract(d.record, '$.abstain') AS abstain, json_extract(d.record, '$.source') AS source, "
    + "json_extract(d.record, '$.sourceUrl') AS sourceUrl, v.vote, json_extract(v.entry, '$[3]') AS teller, v.party "
    + 'FROM division_votes v JOIN divisions d ON d.division_id = v.division_id '
    + "WHERE v.person_id = ?1 AND (?2 = '' OR d.body = ?2) AND d.date >= ?3 AND d.date <= ?4 "
    + 'ORDER BY d.date DESC, d.division_id DESC LIMIT ?5 OFFSET ?6',
  /** [body] -> { year, n } the body's divisions per year */
  listYears: 'SELECT substr(date, 1, 4) AS year, count(*) AS n FROM divisions WHERE body = ?1 GROUP BY substr(date, 1, 4) ORDER BY year',
});
