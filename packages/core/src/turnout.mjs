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

/**
 * Whether one ballot paper is one vote in a contest's figures, for adding up an election's poll:
 * as ballotIsOneVote, and a party list too (the 1996 Forum, one vote for a list whatever the seats).
 * @param {{ seats?: unknown, votingSystem?: unknown }} contest
 * @param {readonly string[]} transferSystems
 * @returns {boolean}
 */
export function paperIsOneVote(contest, transferSystems) {
  return ballotIsOneVote(contest, transferSystems) || /^party-list/.test(String(contest.votingSystem || ''));
}

/**
 * @typedef {{ electorate?: unknown, totalPoll?: unknown, validPoll?: unknown, oneVote: boolean }} PolledContest
 * @typedef {{ pct: number, basis: 'total-poll' | 'valid-poll', votes: number, electorate: number }} ElectionTurnout
 */

/**
 * An election's turnout: the votes cast over the electorate, added up across its contests
 * (w47-elections-bugs, 6 Dec 2026). Given only where every contest that went to a poll has both
 * figures: on the total poll where every one has it, else on the valid poll where every one has
 * that and a paper is one vote (spoilt papers left out, so a little low); the two are never mixed.
 * Contests returned unopposed had no poll and are left out by the caller; one whose votes are not
 * on file is passed in, and so leaves the election without a figure. `with` counts the contests
 * that have both figures.
 * @param {PolledContest[]} contests  every contest that went to a poll
 * @returns {{ overall: ElectionTurnout | null, with: number, of: number }}
 */
export function electionTurnout(contests) {
  /** @param {PolledContest} c @returns {number | null} */
  const total = (c) => {
    const poll = positive(c.totalPoll);
    const valid = positive(c.validPoll);
    if (poll === null) return null;
    // One vote a paper: the poll is at least the valid votes. Several votes a paper: the votes
    // outnumber the papers, and a "total poll" as large as the votes is not a count of papers.
    return valid === null || (c.oneVote ? poll >= valid : poll < valid) ? poll : null;
  };
  /** @param {PolledContest} c @returns {number | null} */
  const valid = (c) => (c.oneVote ? positive(c.validPoll) : null);
  /** @param {PolledContest} c @param {number | null} votes */
  const usable = (c, votes) => votes !== null && votes <= (positive(c.electorate) ?? 0);
  const have = contests.filter((c) => usable(c, total(c)) || usable(c, valid(c))).length;
  /** @param {(c: PolledContest) => number | null} votesOf @param {ElectionTurnout['basis']} basis @returns {ElectionTurnout | null} */
  const add = (votesOf, basis) => {
    if (!contests.length || !contests.every((c) => usable(c, votesOf(c)))) return null;
    const votes = contests.reduce((s, c) => s + (votesOf(c) ?? 0), 0);
    const electorate = contests.reduce((s, c) => s + (positive(c.electorate) ?? 0), 0);
    return { pct: pctOf(votes, electorate), basis, votes, electorate };
  };
  return { overall: add(total, 'total-poll') ?? add(valid, 'valid-poll'), with: have, of: contests.length };
}
