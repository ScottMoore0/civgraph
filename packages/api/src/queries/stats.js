/** Named queries: the headline record counts of /_api/stats (storage slice ST-6). */
import { T } from './tables.js';

/** Each figure's count, by the name build-site-stats.mjs gives it; each [] -> { n } */
export const STATS = Object.freeze({
  elections: `SELECT COUNT(*) AS n FROM ${T.elections}`,
  // The elections by type, as build-site-stats.mjs splits them (packages/core/src/
  // election-type-counts.mjs; owner, 13 Dec 2026): a recall petition apart though its kind is
  // "by-election"; referendums, party ballots and the 1801 union roll in the total only.
  generalElections: `SELECT COUNT(*) AS n FROM ${T.elections} WHERE contest_type = 'election' AND kind = 'general'`,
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
});
