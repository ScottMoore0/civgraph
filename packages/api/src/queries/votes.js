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
    + "json_extract(record, '$.result') AS result, json_extract(record, '$.ayes') AS ayes, json_extract(record, '$.noes') AS noes "
    + 'FROM divisions WHERE body = ?1 AND date >= ?2 AND date <= ?3 ORDER BY date DESC, division_id DESC LIMIT ?4 OFFSET ?5',
  /** [body, fromDate, toDate] -> { n } */
  listCount: 'SELECT count(*) AS n FROM divisions WHERE body = ?1 AND date >= ?2 AND date <= ?3',
  /** [body] -> { year, n } the body's divisions per year */
  listYears: 'SELECT substr(date, 1, 4) AS year, count(*) AS n FROM divisions WHERE body = ?1 GROUP BY substr(date, 1, 4) ORDER BY year',
});
