/**
 * The seat-sum gate (Elections review of 28 Nov 2026, phase 0.2): for every election,
 *
 *   Σ party-table seats = Σ candidacies marked elected = Σ contest seats,
 *
 * every candidacy carries a party id, and no party is listed twice in the party table. It would
 * have caught September 1927's 161 seats for a 153-seat Dáil (the table summed from the raw rows).
 * A party-list row (the 1996 Forum) counts the members it returned (seatsWonBy below).
 *
 * A contest whose sources name fewer winners than seats is a known shortfall, not a failure of the
 * table: `seatSumIssues` reports it as `short`, and the records test compares the shortfalls with
 * its baseline, which only shrinks. Pure.
 */

/**
 * @typedef {object} SeatSumContest
 * @property {string} name
 * @property {number | null} seats      seats to fill, as the contest records them
 * @property {Array<{ elected?: boolean | number | null, seats?: number | null, partyId?: string | null }>} candidates
 */
/**
 * @typedef {object} SeatSumElection
 * @property {string} key
 * @property {Array<{ party: string, partyId?: string | null, seats?: number | null }>} partySummary
 * @property {SeatSumContest[]} contests
 * @property {boolean} [partyInternal]  a party's own ballot: no party table
 */
/**
 * @typedef {object} SeatSumReport
 * @property {string} key
 * @property {number} seats         Σ contest seats (a contest without a seat count counts its elected)
 * @property {number} elected       Σ seats won by the candidacies marked elected
 * @property {number} partySeats    Σ party-table seats
 * @property {number} missingPartyIds  candidacies with no party id
 * @property {string[]} duplicateParties  party ids or names listed twice in the party table
 * @property {Array<{ name: string, seats: number, elected: number }>} short  contests with fewer winners named than seats
 * @property {Array<{ name: string, seats: number, elected: number }>} over   contests with more winners than seats
 * @property {boolean} ok           the party table adds up and no party is listed twice
 */

/**
 * The seats a result row won: a party list's allocated seats (the 1996 Forum's rows are lists,
 * `seats` the members it returned), else one for an elected candidate, none otherwise.
 * @param {{ elected?: unknown, seats?: unknown } | null | undefined} candidate
 * @returns {number}
 */
export function seatsWonBy(candidate) {
  if (!candidate?.elected) return 0;
  const seats = Number(candidate.seats);
  return Number.isFinite(seats) && seats > 0 ? seats : 1;
}

/**
 * Σ seatsWonBy over a contest's rows.
 * @param {ReadonlyArray<{ elected?: unknown, seats?: unknown } | null | undefined>} candidates
 * @returns {number}
 */
export function seatsWonByAll(candidates) {
  let sum = 0;
  for (const candidate of candidates) sum += seatsWonBy(candidate);
  return sum;
}

/**
 * @param {SeatSumElection} election
 * @returns {SeatSumReport}
 */
export function seatSumIssues(election) {
  let seats = 0;
  let elected = 0;
  let missingPartyIds = 0;
  /** @type {SeatSumReport['short']} */
  const short = [];
  /** @type {SeatSumReport['over']} */
  const over = [];
  for (const contest of election.contests) {
    const won = seatsWonByAll(contest.candidates);
    missingPartyIds += contest.candidates.filter((c) => !c.partyId).length;
    const want = typeof contest.seats === 'number' && contest.seats > 0 ? contest.seats : won;
    seats += want;
    elected += won;
    if (won < want) short.push({ name: contest.name, seats: want, elected: won });
    if (won > want) over.push({ name: contest.name, seats: want, elected: won });
  }
  const partySeats = election.partySummary.reduce((sum, row) => sum + (Number(row.seats) || 0), 0);
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const duplicateParties = [];
  for (const row of election.partySummary) {
    for (const key of [row.partyId ? `id:${row.partyId}` : null, `name:${row.party}`]) {
      if (!key) continue;
      if (seen.has(key)) duplicateParties.push(key.replace(/^(id|name):/, ''));
      seen.add(key);
    }
  }
  const ok = (election.partyInternal || partySeats === elected) && !duplicateParties.length && !over.length;
  return { key: election.key, seats, elected, partySeats, missingPartyIds, duplicateParties, short, over, ok };
}
