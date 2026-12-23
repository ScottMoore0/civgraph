/**
 * Named queries of the server-rendered record pages' loaders beyond their cards (Browse review
 * phase 2, 28 Nov 2026): an election's Browse card and its neighbours of the same body, its
 * contests with their electorates and turnouts and its elected members, a contest's counts, a
 * register entry's full record and a party's profile. Every value reaches the database as a parameter.
 */
import { T } from './tables.js';
import { PERSON_SLUG_COL } from './elections.js';

/** The neighbour of election ?1 of the same body and kind, before (<) or after (>) it. */
const neighbour = (/** @type {'<' | '>'} */ side) => {
  const order = side === '<' ? 'DESC' : 'ASC';
  return `SELECT n.slug, n.display_title AS title, n.date FROM ${T.elections} n JOIN ${T.elections} e ON e.key = ?1 `
    + `WHERE n.body_slug = e.body_slug AND n.kind IS e.kind AND n.key <> e.key AND (n.date ${side} e.date OR (n.date = e.date AND n.key ${side} e.key)) `
    + `ORDER BY n.date ${order}, n.key ${order} LIMIT 1`;
};

export const RECORD_PAGE_QUERIES = Object.freeze({
  /** [slug] -> { card }: an election's or a contest's Browse card (its party summary, totals, references) */
  electionCard: 'SELECT card FROM election_cards WHERE slug = ?1 LIMIT 1',
  /** [slug] -> { articles }: the academic articles whose figures agree with the whole election's (its Browse detail's agreeingArticles, w64-papers) */
  electionArticles: "SELECT json_extract(detail, '$.agreeingArticles') AS articles FROM election_details WHERE slug = ?1 LIMIT 1",
  /** [key] -> { slug, title, date }: the election of the same body and kind before this one */
  previousElection: neighbour('<'),
  /** [key] -> { slug, title, date }: the election of the same body and kind after this one */
  nextElection: neighbour('>'),
  /** [key] -> the election page's contests, with electorate and turnout */
  electionContests: 'SELECT seq, name, slug, seats_total AS seatsTotal, electorate, turnout_pct AS turnoutPct, winner_party AS winnerParty, winner_name AS winnerName FROM contests WHERE election_key = ?1 ORDER BY seq',
  /** [key] -> { seq, name, personId, personSlug, party, colour }: everyone the election returned, by contest */
  electionElected: `SELECT contest_seq AS seq, name, person_id AS personId, ${PERSON_SLUG_COL}, party_label AS party, colour FROM candidacies WHERE election_key = ?1 AND elected = 1 ORDER BY contest_seq, ord`,
  /** [key, seq] -> { ord, countNumber, totalVotes, transfers }: a contest's count-by-count totals, by candidacy */
  contestCounts: `SELECT candidacy_ord AS ord, count_number AS countNumber, total_votes AS totalVotes, transfers FROM ${T.counts} WHERE election_key = ?1 AND contest_seq = ?2 ORDER BY count_number, candidacy_ord`,
  /** [slug] -> { detail }: a register entry's whole record (its interests and sources) */
  registerDetail: 'SELECT detail FROM register_entries WHERE slug = ?1 LIMIT 1',
  /** [slug] -> { detail }: a source's whole record (its references, downloads, facts and related records) */
  sourceDetail: 'SELECT detail FROM sources WHERE slug = ?1 LIMIT 1',
  /** [slug] -> { profile }: a party's profile (its history, leaders, lineage, seats and votes by body, sources) */
  partyProfile: 'SELECT profile FROM party_cards WHERE slug = ?1',
});
