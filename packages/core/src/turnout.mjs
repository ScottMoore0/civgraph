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
 * `status` is the contest's poll status (unopposed.mjs); without one it went to a poll.
 * @typedef {{ electorate?: unknown, totalPoll?: unknown, validPoll?: unknown, spoiled?: unknown, oneVote: boolean, status?: import('./unopposed.mjs').PollStatus }} PolledContest
 * @typedef {{ pct: number, basis: 'total-poll' | 'valid-poll', votes: number, electorate: number }} ElectionTurnout
 * @typedef {{ electorate: number | null, totalPoll: number | null, spoiled: number | null, overall: ElectionTurnout | null, with: number, of: number }} ElectionPoll
 */

/**
 * An election's poll, added up across its contests: the one rule for the app's turnout, the
 * records build's national totals and the map's tables (w47-elections-bugs and w47-data-merge,
 * 6 Dec 2026). Contests returned unopposed had no poll and are left out; one whose votes are not on
 * file is counted, and so leaves the election without a turnout. The electorate, the total poll and
 * the spoilt papers are each given only where every counted contest has the figure (1951's Dáil,
 * short of one electorate, showed 77.44%); spoilt papers of 0 are a figure.
 * The turnout is the votes cast over the electorate: on the total poll where every contest has it,
 * else on the valid poll where every one has that and a paper is one vote (spoilt papers left out,
 * so a little low); the two are never mixed. `with` counts the contests that have both figures,
 * `of` the contests counted.
 * @param {PolledContest[]} all
 * @returns {ElectionPoll}
 */
export function electionPoll(all) {
  const contests = all.filter((c) => c.status !== 'unopposed');
  /** @param {PolledContest} c @param {number | null} votes */
  const within = (c, votes) => votes === null || votes <= (positive(c.electorate) ?? Infinity) ? votes : null;
  /** @param {PolledContest} c @returns {number | null} */
  const total = (c) => {
    const poll = positive(c.totalPoll);
    const valid = positive(c.validPoll);
    if (poll === null) return null;
    // One vote a paper: the poll is at least the valid votes. Several votes a paper: the votes
    // outnumber the papers, and a "total poll" as large as the votes is not a count of papers.
    return valid === null || (c.oneVote ? poll >= valid : poll < valid) ? within(c, poll) : null;
  };
  /** @param {PolledContest} c @returns {number | null} */
  const valid = (c) => (c.oneVote ? within(c, positive(c.validPoll)) : null);
  /** @param {PolledContest} c @returns {number | null} */
  const spoilt = (c) => (c.spoiled === null || c.spoiled === undefined || c.spoiled === '' || !(Number(c.spoiled) >= 0) ? null : Number(c.spoiled));
  /** @param {(c: PolledContest) => number | null} figure @returns {number | null} */
  const sum = (figure) => {
    const values = contests.map(figure);
    return values.length && values.every((v) => v !== null) ? values.reduce((/** @type {number} */ s, v) => s + (v ?? 0), 0) : null;
  };
  const electorate = sum((c) => positive(c.electorate));
  /** @param {number | null} votes @param {ElectionTurnout['basis']} basis @returns {ElectionTurnout | null} */
  const turnout = (votes, basis) => (votes === null || electorate === null ? null : { pct: pctOf(votes, electorate), basis, votes, electorate });
  const totalPoll = sum(total);
  return {
    electorate,
    totalPoll,
    spoiled: sum(spoilt),
    overall: turnout(totalPoll, 'total-poll') ?? turnout(sum(valid), 'valid-poll'),
    with: contests.filter((c) => positive(c.electorate) !== null && (total(c) !== null || valid(c) !== null)).length,
    of: contests.length,
  };
}

/**
 * An election's turnout alone (electionPoll).
 * @param {PolledContest[]} contests
 * @returns {Pick<ElectionPoll, 'overall' | 'with' | 'of'>}
 */
export function electionTurnout(contests) {
  const { overall, with: have, of } = electionPoll(contests);
  return { overall, with: have, of };
}
