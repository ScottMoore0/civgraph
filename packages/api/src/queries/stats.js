/** Named queries: the headline record counts of /_api/stats (storage slice ST-6). */
import { T } from './tables.js';
import { PARTY_TOTALS_BODIES } from '@civgraph/core/party-totals.mjs';

/** The round cards (ni-local__1949, ireland-local__1911), found by key through election_cards_key (qualified: json_each has a key column too). */
const ROUND_CARDS = `(election_cards.key GLOB 'ni-local__[0-9][0-9][0-9][0-9]' OR election_cards.key GLOB 'ireland-local__[0-9][0-9][0-9][0-9]')
      AND json_extract(election_cards.card, '$.roundKeys') IS NOT NULL`;

/**
 * The elections held as party totals only that the figure counts (owner, 22 Dec 2026,
 * w62-1901-cork; core party-totals.mjs countedPartyTotalsRounds): their cards, found by body
 * through election_cards_body, less those on a polling day of the Irish local elections already
 * counted (partyTotals.sameDayRound). They have no r_elections row.
 */
const PARTY_TOTALS_COUNTED = `(SELECT COUNT(*) FROM election_cards WHERE body_slug IN (${PARTY_TOTALS_BODIES.map((b) => `'${b}'`).join(', ')})
      AND json_extract(card, '$.partyTotalsOnly') = 1 AND json_extract(card, '$.partyTotals.sameDayRound') IS NULL)`;

/**
 * Each figure's count, by the name build-site-stats.mjs gives it (elections there is
 * countedElections here; elections here is the election files); each [] -> { n }
 */
export const STATS = Object.freeze({
  elections: `SELECT COUNT(*) AS n FROM ${T.elections}`,
  // The elections by type, as build-site-stats.mjs splits them (packages/core/src/
  // election-type-counts.mjs; owner, 13 Dec 2026): a recall petition apart though its kind is
  // "by-election"; referendums, party ballots and the 1801 union roll in the total only. The split
  // is of countedElections, so a round of council polls is one general election: the general files
  // not in a round card's roundKeys, plus one per round card (a by-election is never in a round).
  generalElections: `SELECT (SELECT COUNT(*) FROM ${T.elections} WHERE contest_type = 'election' AND kind = 'general'
      AND key NOT IN (SELECT r.value FROM election_cards, json_each(card, '$.roundKeys') AS r WHERE ${ROUND_CARDS}))
    + (SELECT COUNT(*) FROM election_cards WHERE ${ROUND_CARDS})
    + ${PARTY_TOTALS_COUNTED} AS n`,
  byElections: `SELECT COUNT(*) AS n FROM ${T.elections} WHERE contest_type = 'election' AND kind = 'by-election'`,
  recallPetitions: `SELECT COUNT(*) AS n FROM ${T.elections} WHERE contest_type = 'recall-petition'`,
  electionContests: 'SELECT COUNT(*) AS n FROM contests',
  candidacies: 'SELECT COUNT(*) AS n FROM candidacies',
  people: 'SELECT COUNT(*) AS n FROM person_cards',
  cataloguedSources: 'SELECT COUNT(*) AS n FROM sources',
  parties: 'SELECT COUNT(*) AS n FROM party_cards',
  registerEntries: 'SELECT COUNT(*) AS n FROM register_entries',
  divisions: 'SELECT COUNT(*) AS n FROM divisions',
  graphEntities: 'SELECT COUNT(*) AS n FROM graph_entities',
  // The elections as the site counts them (build-site-stats.mjs, owner 13 Dec 2026): each calendar
  // year's pre-1973 council polls are one election, their year's round. The election files, less
  // the polls each round card lists (roundKeys), plus one per round card. The round cards are
  // found by key (ni-local__1949, ireland-local__1911) through election_cards_key.
  // Since 22 Dec 2026, plus the elections held as party totals only on days of their own.
  countedElections: `SELECT (SELECT COUNT(*) FROM ${T.elections}) + COUNT(*) - COALESCE(SUM(json_array_length(card, '$.roundKeys')), 0) + ${PARTY_TOTALS_COUNTED} AS n
    FROM election_cards
    WHERE ${ROUND_CARDS}`,
});
