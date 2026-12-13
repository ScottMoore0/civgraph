/** Named queries: the headline record counts of /_api/stats (storage slice ST-6). */
import { T } from './tables.js';

/**
 * Each figure's count, by the name build-site-stats.mjs gives it (elections there is
 * countedElections here; elections here is the election files); each [] -> { n }
 */
export const STATS = Object.freeze({
  elections: `SELECT COUNT(*) AS n FROM ${T.elections}`,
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
  countedElections: `SELECT (SELECT COUNT(*) FROM ${T.elections}) + COUNT(*) - COALESCE(SUM(json_array_length(card, '$.roundKeys')), 0) AS n
    FROM election_cards
    WHERE (key GLOB 'ni-local__[0-9][0-9][0-9][0-9]' OR key GLOB 'ireland-local__[0-9][0-9][0-9][0-9]')
      AND json_extract(card, '$.roundKeys') IS NOT NULL`,
});
