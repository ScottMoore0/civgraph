/**
 * An election's electorate, total poll and spoilt votes, added up from its full contest records
 * (candidates and all) by the Elections app's turnout rule, turnout.mjs electionPoll: contests
 * returned unopposed are left out, and a figure is given only where every other contest has it.
 * The records build's national totals and the map's tables read it. Pure; unit test
 * election-poll-totals.test.mjs.
 */
import { votingSystemsWithTransfers } from '@civgraph/registries/browser/election-type-names.mjs';
import { isRegionalListPool } from './election-domain.mjs';
import { electionPoll, paperIsOneVote } from './turnout.mjs';
import { contestPollStatus, missingFirstPrefs } from './unopposed.mjs';

/** @typedef {{ [field: string]: unknown }} ContestRecord */

/**
 * A contest's valid poll, or its first preferences added up (0, not known, while some are missing).
 * @param {ContestRecord | null | undefined} result
 * @returns {number}
 */
export function validVotes(result) {
  const valid = Number(result?.['validPoll']);
  if (valid > 0) return valid;
  const candidates = /** @type {Array<{ firstPrefs?: unknown }>} */ (Array.isArray(result?.['candidates']) ? result['candidates'] : []);
  if (missingFirstPrefs(candidates, result?.['seatsTotal']).length) return 0;
  return candidates.reduce((sum, c) => sum + (Number(c?.firstPrefs) > 0 ? Number(c.firstPrefs) : 0), 0);
}

/** Whether a contest's ballot paper is one vote (turnout.mjs paperIsOneVote). @param {ContestRecord | null | undefined} result */
const oneVote = (result) => paperIsOneVote({ seats: Number(result?.['seatsTotal']) || 0, votingSystem: result?.['votingSystem'] }, votingSystemsWithTransfers);

/**
 * Whether the valid votes of these contests count ballot papers, so can be set against the
 * electorate: no polled contest is known to have given a paper several votes (a block-vote council, a
 * two-member seat).
 * @param {Array<ContestRecord | null | undefined>} results
 * @returns {boolean}
 */
export function papersAreVotes(results) {
  return results.every((r) => !r?.['votingSystem'] || oneVote(r) || contestPollStatus(r) === 'unopposed');
}

/**
 * The contests whose ballots are counted: all but the 1996 Forum's regional pool, whose list
 * votes are the constituencies' ballots again (its electorate and poll are theirs, summed).
 * @param {Array<ContestRecord | null | undefined>} results
 * @returns {Array<ContestRecord | null | undefined>}
 */
export function pollCountedResults(results) {
  return results.filter((result) => !isRegionalListPool(result));
}

/**
 * @param {Array<ContestRecord | null | undefined>} results
 * @returns {import('./turnout.mjs').ElectionPoll}
 */
export function pollOfResults(results) {
  return electionPoll(pollCountedResults(results).map((result) => {
    const candidates = Array.isArray(result?.['candidates']) ? result['candidates'] : [];
    const seats = Number(result?.['seatsTotal']) || 0;
    // No more candidates on file than seats: the losers' votes are missing from the valid poll.
    const losersMissing = candidates.length > 0 && seats > 0 && candidates.length <= seats;
    return {
      electorate: result?.['electorate'],
      totalPoll: result?.['totalPoll'],
      validPoll: losersMissing ? null : validVotes(result),
      spoiled: result?.['spoiled'],
      status: contestPollStatus(result),
      oneVote: oneVote(result),
    };
  }));
}

/**
 * An election's overall totals (a bundle's mainLikeTotals) with the poll figures of its corrected
 * contests: the raw files' sums leave out the count sheets and the fixes laid over them. The raw
 * totals stand where no contest has votes (a recall petition, unopposed returns) or they give no
 * valid poll, except for the 1996 Forum: its raw files are party lists with no count rows, so they
 * give none, and its figures are its constituencies' with the regional pool counted once
 * (pollCountedResults). Its seats are then its contests' too, the pool's 20 included: the raw sums
 * gave the Forum 0 seats and no votes (w55-carried).
 * @template {{ validPoll: number, totalPoll: number | null, totalElectorate: number | null, totalSpoiled: number | null, totalSeats?: number }} T
 * @param {T} totals
 * @param {Array<ContestRecord | null | undefined>} results
 * @returns {T}
 */
export function withCompletePoll(totals, results) {
  const counted = pollCountedResults(results);
  const pooled = counted.length < results.length;
  const validPoll = counted.reduce((sum, r) => sum + validVotes(r), 0);
  if ((!(totals.validPoll > 0) && !pooled) || !validPoll) return totals;
  const poll = pollOfResults(counted);
  const seats = pooled && !(Number(totals.totalSeats) > 0)
    ? { totalSeats: results.reduce((sum, r) => sum + (Number(r?.['seatsTotal']) || 0), 0) }
    : {};
  return { ...totals, validPoll, totalPoll: poll.totalPoll, totalElectorate: poll.electorate, totalSpoiled: poll.spoiled, ...seats };
}
