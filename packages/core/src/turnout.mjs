/**
 * A contest's turnout and where it comes from (Elections plan 2.11, 29 Nov 2026): the source's
 * figure, else the total poll over the electorate, else the valid poll over the electorate where
 * each ballot is one vote (a single seat, or a transferable vote), so the valid poll counts
 * ballots. Spoilt ballots are not in the valid poll, so that turnout is a floor. A figure over
 * 100% is not a turnout and gives none. Pure; unit test turnout.test.mjs.
 */

/**
 * 'source': as the source gives it; 'total-poll' and 'valid-poll': worked out from that poll and
 * the electorate.
 * @typedef {'source' | 'total-poll' | 'valid-poll'} TurnoutBasis
 */

/** @param {unknown} v @returns {number | null} */
const positive = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** @param {number} poll @param {number} electorate */
const pctOf = (poll, electorate) => (100 * poll) / electorate;

/**
 * @param {{ turnoutPct?: unknown, electorate?: unknown, totalPoll?: unknown, validPoll?: unknown } | null | undefined} contest
 * @param {{ oneVote: boolean }} options  each elector's ballot is one vote: a single seat, or a transferable vote
 * @returns {{ pct: number, basis: TurnoutBasis } | null}
 */
export function contestTurnout(contest, { oneVote }) {
  const electorate = positive(contest?.electorate);
  const totalPoll = positive(contest?.totalPoll);
  const validPoll = positive(contest?.validPoll);
  const given = positive(contest?.turnoutPct);
  if (given !== null) {
    // The records build fills turnoutPct from the total poll when the source gives no turnout
    // (election-domain summarizeResult): such a figure is worked out, not the source's.
    const worked = electorate !== null && totalPoll !== null && Math.abs(pctOf(totalPoll, electorate) - given) < 0.006;
    return given <= 100 ? { pct: given, basis: worked ? 'total-poll' : 'source' } : null;
  }
  if (electorate === null) return null;
  if (totalPoll !== null) {
    const pct = pctOf(totalPoll, electorate);
    return pct <= 100 ? { pct, basis: 'total-poll' } : null;
  }
  if (validPoll !== null && oneVote) {
    const pct = pctOf(validPoll, electorate);
    return pct <= 100 ? { pct, basis: 'valid-poll' } : null;
  }
  return null;
}

/**
 * Whether a contest's ballot is one vote: a single seat, or a system that transfers votes (the
 * election-types registry's votingSystemsWithTransfers), as the record pages' shares rule it.
 * @param {{ seats?: unknown, votingSystem?: unknown }} contest
 * @param {readonly string[]} transferSystems
 * @returns {boolean}
 */
export function ballotIsOneVote({ seats, votingSystem }, transferSystems) {
  return Number(seats) === 1 || transferSystems.includes(String(votingSystem || ''));
}
