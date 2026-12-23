/**
 * Named queries: the server-rendered record pages (packages/api/src/pages/browse-page.js heads and
 * packages/ui/src/templates/records/*; storage slice ST-6). The card lookups by slug or alias are
 * CARDS.bySlug/byAlias (cards.js), shared with the Browse index.
 */
import { T } from './tables.js';
import { OWN_CITATION, PERSON_SLUG_COL } from './elections.js';

export const ELECTION_PAGES = Object.freeze({
  /** [slug] -> { card }: a grouped local-election year's Browse card */
  groupedYear: 'SELECT card FROM election_cards WHERE slug = ?1 LIMIT 1',
  /**
   * [slug] -> { slug, title, description }: a polling day held only as council statistics (1934,
   * 1955, 1960; core council-statistics.mjs pollDayRounds), or an election held only as party
   * totals (the Cork Corporation's, 1929-1967; core party-totals.mjs, w62-1901-cork), each of
   * which has a detail but no r_elections row
   */
  statisticsOnlyDay: "SELECT slug, json_extract(detail, '$.title') AS title, json_extract(detail, '$.description') AS description "
    + "FROM election_details WHERE slug = ?1 AND (json_extract(detail, '$.statisticsOnly') = 1 OR json_extract(detail, '$.partyTotalsOnly') = 1) LIMIT 1",
  /**
   * [slug] -> the election a page slug belongs to: its key or slug, or the longest slug that
   * prefixes it. A prefix test by substr, not LIKE: D1 refuses a LIKE whose pattern is a column.
   */
  electionOfSlug: `SELECT key, slug, display_title AS title, body, date, voting_system AS votingSystem, meta FROM ${T.elections} `
    + "WHERE key = ?1 OR slug = ?1 OR substr(?1, 1, LENGTH(slug) + 1) = slug || '-' "
    + 'ORDER BY LENGTH(key) DESC, key LIMIT 1',
  /** [key, contestSlug] -> the contest's head facts */
  contestOfSlug: 'SELECT seq, name, slug, electorate, turnout_pct AS turnoutPct, seats_total AS seatsTotal, quota FROM contests WHERE election_key = ?1 AND slug = ?2 ORDER BY seq LIMIT 1',
  /** [key, seq] -> { name, party, elected } by first preferences */
  contestWinners: 'SELECT name, party_label AS party, elected FROM candidacies WHERE election_key = ?1 AND contest_seq = ?2 ORDER BY first_prefs DESC, ord',
  /** [key] -> the election page's election row */
  election: `SELECT key, slug, display_title AS title, body, date, kind, voting_system AS votingSystem, meta FROM ${T.elections} WHERE key = ?1`,
  /** [key, seq] -> the contest page's contest row */
  contest: 'SELECT seq, name, slug, seats_total AS seatsTotal, electorate, quota, turnout_pct AS turnoutPct, source_file AS sourceFile, meta FROM contests WHERE election_key = ?1 AND seq = ?2',
  /**
   * [key, seq] -> the contest page's candidates, with the stages each was elected or excluded at
   * and the order of election the build recorded (its meta), which the page's STV outcomes read
   * (core contest-outcomes.mjs)
   */
  candidates: `SELECT ord, name, person_id AS personId, ${PERSON_SLUG_COL}, party_label AS party, party_as_printed AS partyAsPrinted, name_as_printed AS nameAsPrinted, colour, first_prefs AS firstPrefs, final_votes AS finalVotes, elected, status, `
    + "elected_at AS electedAt, excluded, excluded_at AS excludedAt, json_extract(meta, '$.electedOrder') AS electedOrder, json_extract(meta, '$.electedOrderBasis') AS electedOrderBasis "
    + 'FROM candidacies WHERE election_key = ?1 AND contest_seq = ?2 ORDER BY first_prefs DESC, ord',
  /** [sourceFile] -> { title, publisher, url, host, kind }: a contest's own citations (elections.js OWN_CITATION) */
  citations: "SELECT title, publisher, url, host, kind FROM citations ci WHERE subject_type = 'contest' AND subject_key = ?1 AND " + OWN_CITATION + ' ORDER BY ord',
  /** [key] -> the election page's contest list */
  contests: 'SELECT seq, name, slug, seats_total AS seatsTotal, winner_party AS winnerParty, winner_name AS winnerName FROM contests WHERE election_key = ?1 ORDER BY seq',
});

export const RECORD_PAGES = Object.freeze({
  /** [slug] -> { slug, card, detail }: a party, following a retired slug */
  party: 'SELECT slug, card, detail FROM party_cards WHERE slug = ?1 OR slug = (SELECT slug FROM party_aliases WHERE alias = ?1) ORDER BY (slug = ?1) DESC LIMIT 1',
  /** [slug] -> { detail, card } */
  office: 'SELECT detail, card FROM office_cards WHERE slug = ?1 ORDER BY ord LIMIT 1',
  /** [] -> { slug }: whether map_cards holds anything */
  anyMap: 'SELECT slug FROM map_cards LIMIT 1',
});
