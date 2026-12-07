/**
 * How many of those elected at a general election are women and men (owner's approval, 7 Dec 2026):
 *
 *   GET /_api/elections?view=elected-gender&key=<key|slug>
 *
 * Counted at request time by packages/core/src/elected-gender.mjs, which says when the figures are
 * given; held false, with no figures, for any other election. Totals only: nobody is named.
 */
import { electedGender, statuteCovers } from '@civgraph/core/elected-gender.mjs';
import genderStatutes from '@civgraph/registries/browser/gender-statutes.mjs';
import { ELECTIONS_API } from '../../queries/elections.js';

/**
 * @typedef {import('@civgraph/storage/store.js').RecordStore} RecordStore
 * @typedef {import('@civgraph/core/elected-gender.mjs').Elected} Elected
 * @typedef {import('@civgraph/core/elected-gender.mjs').Statute} Statute
 */

/**
 * @param {RecordStore} db @param {string | null} key
 * @returns the answer, or null for no such election
 */
export async function electedGenderAnswer(db, key) {
  const election = /** @type {{ key: string, date: string, title: string | null, counted: number } | null} */ (key ? await db.first(ELECTIONS_API.genderElection, [key]) : null);
  if (!election) return null;
  const none = { key: election.key, held: false, members: 0, counts: [], sources: [] };
  const barred = /** @type {readonly Statute[]} */ (genderStatutes).some((rule) => statuteCovers(rule, election));
  if (!election.counted || barred) return none;
  const [seats, elected] = await Promise.all([db.all(ELECTIONS_API.genderSeats, [election.key]), db.all(ELECTIONS_API.genderElected, [election.key])]);
  const figures = electedGender({ seats: /** @type {Array<{ seq: number, seats: number | null }>} */ (seats), elected: /** @type {Elected[]} */ (elected), barred });
  return figures ? { key: election.key, held: true, ...figures } : none;
}
