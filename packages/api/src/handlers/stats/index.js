/**
 * The headline record figures from D1, named as scripts/build/build-site-stats.mjs names them, so a
 * page can state them from the database (data design phase 2; the committed figures stay until
 * phase 4 moves the pages over).
 *
 *   GET /_api/stats -> { elections, generalElections, byElections, recallPetitions,
 *                        electionContests, candidacies, people, cataloguedSources,
 *                        parties, registerEntries, divisions, graphEntities, countedElections, version }
 *
 * elections is the election files; countedElections is the figure the site states as its
 * elections (build-site-stats.mjs), each calendar year's pre-1973 council polls counted once, as
 * their round. generalElections, byElections and recallPetitions split countedElections as the
 * About page does (a round one general election).
 */
import { cachedJson, datasetState, jsonResponse } from '../_records.js';
import { reportError } from '../_error.js';
import { binding } from '@civgraph/config';
import { fromD1 } from '@civgraph/storage/d1.js';
import { STATS } from '../../queries/stats.js';

const VERSION = 'stats-2'; // stats-2: countedElections (w53-council-rounds) and the elections by type (w53-display-fixes)

/** @param {import('../../types.js').ApiContext} context */
export async function onRequestGet(context) {
  return cachedJson(context, VERSION, async () => {
    // cachedJson calls this only when ELECTIONS_DB is bound
    const db = /** @type {D1Database} */ (binding(context.env, 'ELECTIONS_DB'));
    try {
      // through the storage adapter (packages/storage/): the same SQL over D1 or SQLite
      const store = fromD1(db);
      const entries = await Promise.all(Object.entries(STATS).map(async ([name, sql]) => [name, (await store.value(sql)) ?? 0]));
      const { version } = await datasetState(db);
      return jsonResponse({ ...Object.fromEntries(entries), version });
    } catch (error) {
      return jsonResponse({ error: 'stats query failed', ...reportError(context.env, 'stats', error) }, 500);
    }
  });
}
