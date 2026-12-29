/**
 * An election decided by repeated ballots: the voters vote afresh each time, on fewer names (the
 * Seanad's by-elections of 1923 to 1929, a council's choice of its chairman). Not a count of one
 * vote: nothing passes from one ballot to the next, so there is no transfer, quota, first
 * preference, valid poll or share.
 *
 * The contest file says so in its countInfo: `Ballots`, one entry a ballot in order, each with
 * what the source gives: `number`, `votesEach` (the names each voter could mark), `papers`,
 * `purpose` ('place': the ballot settled which name went forward, not the seat) and `castingVote`
 * (the name the chair's vote went to). The votes stand in the count rows, Count_Number being the
 * ballot; a name not on a ballot has no row there, which is not the same as no votes; a row with no
 * Total_Votes is a name that was on the ballot, whose votes the source does not give.
 *
 * Pure (no I/O): unit test repeated-ballots.test.mjs.
 */

/** election-domain.mjs NO_PARTY_RECORDED, which imports this module. */
const NO_PARTY_RECORDED = 'No party recorded';

/** The voting system's id in the election-types registry. */
export const REPEATED_BALLOT = 'repeated-ballot';

/** @typedef {{ number: number, votesEach: number | null, papers: number | null, purpose: 'seat' | 'place', castingVote: string | null }} Ballot */

/** A positive whole number, or null. @param {unknown} v */
const whole = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

/**
 * The ballots a contest's countInfo lists, in order; null where it lists none (any other contest).
 * @param {unknown} info  the contest's countInfo, or an object with `Ballots` or `ballots`
 * @returns {Ballot[] | null}
 */
export function ballotsOf(info) {
  const from = /** @type {{ Ballots?: unknown, ballots?: unknown } | null | undefined} */ (info);
  const list = from?.Ballots ?? from?.ballots;
  if (!Array.isArray(list) || !list.length) return null;
  return list.map((entry, i) => {
    const b = /** @type {Record<string, unknown>} */ (entry || {});
    return {
      number: whole(b['number']) ?? i + 1,
      votesEach: whole(b['votesEach']),
      papers: whole(b['papers']),
      purpose: /** @type {Ballot['purpose']} */ (b['purpose'] === 'place' ? 'place' : 'seat'),
      castingVote: String(b['castingVote'] ?? '').trim() || null,
    };
  }).sort((a, b) => a.number - b.number);
}

/** The votes of a count row, or null where the source does not give them (12 December 1923, the first ballot). @param {{ total?: unknown }} k */
const votesIn = (k) => (k.total === null || k.total === undefined || k.total === '' || !Number.isFinite(Number(k.total)) ? null : Number(k.total));

/**
 * A candidate's votes at the last ballot their name was on: the ballot and the votes, or nulls.
 * @param {ReadonlyArray<{ count?: unknown, total?: unknown }> | null | undefined} counts
 * @returns {{ ballot: number | null, votes: number | null }}
 */
export function lastBallot(counts) {
  /** @type {{ ballot: number | null, votes: number | null }} */
  let last = { ballot: null, votes: null };
  for (const k of counts || []) {
    const ballot = Number(k?.count);
    if (!Number.isFinite(ballot) || (last.ballot !== null && ballot <= last.ballot)) continue;
    last = { ballot, votes: votesIn(k) };
  }
  return last;
}

/**
 * The candidates of such a contest: the final votes are those of the last ballot their name was
 * on (not their best), the winner is elected at the last ballot, and nobody has an order of
 * election or an exclusion.
 * @template {{ elected?: unknown, counts?: ReadonlyArray<{ count?: unknown, total?: unknown }> | undefined }} C
 * @param {readonly C[]} candidates
 * @param {readonly Ballot[]} ballots
 * @returns {C[]}  the same rows with their results as the ballots give them
 */
export function ballotCandidates(candidates, ballots) {
  const last = ballots.length ? /** @type {Ballot} */ (ballots[ballots.length - 1]).number : null;
  return candidates.map((c) => {
    const { electedOrder: _order, electedOrderBasis: _basis, ...rest } = /** @type {C & { electedOrder?: unknown, electedOrderBasis?: unknown }} */ (c);
    // arch-ok R6: elected and excluded are a candidate row's own fields, not status values
    return /** @type {C} */ (/** @type {unknown} */ ({ ...rest, finalVotes: lastBallot(c.counts).votes, electedAt: c.elected ? last : null, excluded: false, excludedAt: null }));
  });
}

/**
 * The candidates in the order a table lists them: the elected, then those who stayed longest, then
 * by the votes at that ballot.
 * @template T
 * @param {readonly T[]} rows
 * @param {(row: T) => { elected: boolean, counts: ReadonlyArray<{ count?: unknown, total?: unknown }> }} read
 * @returns {T[]}
 */
export function ballotOrder(rows, read) {
  const key = rows.map((row) => { const r = read(row); return { row, elected: r.elected ? 1 : 0, ...lastBallot(r.counts) }; });
  return key.sort((a, b) => b.elected - a.elected || (b.ballot ?? 0) - (a.ballot ?? 0) || (b.votes ?? -1) - (a.votes ?? -1)).map((k) => k.row);
}

/** The labels of a contest decided by repeated ballots (data/i18n/strings/elections.txt). */
export const BALLOT_TEXT = Object.freeze({
  heading: 'Ballots',
  column: 'Ballot {n}',
  count: '{n} ballots',
  absent: 'not on this ballot',
  purpose: 'Ballot for',
  seat: 'the seat',
  place: 'a place on the next ballot',
  votesEach: 'Names each voter could mark',
  papers: 'Ballot papers',
  votes: 'Votes in all',
  castingVote: 'Casting vote',
  notRecorded: 'not recorded',
});

/** Whether a party is recorded for any of the candidates: where none is, the table has no party column. @param {readonly unknown[]} parties */
export const anyParty = (parties) => parties.some((p) => String(p ?? '').trim() !== '' && String(p).trim() !== NO_PARTY_RECORDED);

/**
 * The table every page draws of such a contest: one column a ballot, one row a candidate, and under
 * them what the source says of each ballot. A name not on a ballot is never 0.
 * @template T
 * @param {readonly T[]} rows
 * @param {readonly Ballot[]} ballots
 * @param {(row: T) => { elected: boolean, counts: ReadonlyArray<{ count?: unknown, total?: unknown }> }} read
 * @returns {{ columns: string[], rows: Array<{ row: T, votes: Array<number | string | null> }>, facts: Array<{ label: string, cells: Array<string | number | null> }> }}
 *   a row's cell: the votes, null for a name not on that ballot, or BALLOT_TEXT.notRecorded; a fact's cell of null: the source does not give it for that ballot
 */
export function ballotTable(rows, ballots, read) {
  const body = ballotOrder(rows, read).map((row) => {
    const counts = read(row).counts;
    return {
      row,
      votes: ballots.map((b) => {
        const cell = counts.find((k) => Number(k?.count) === b.number);
        return cell ? votesIn(cell) ?? BALLOT_TEXT.notRecorded : null;
      }),
    };
  });
  /** @type {Array<{ label: string, cells: Array<string | number | null> }>} */
  const facts = [];
  if (ballots.some((b) => b.purpose === 'place')) facts.push({ label: BALLOT_TEXT.purpose, cells: ballots.map((b) => BALLOT_TEXT[b.purpose]) });
  if (ballots.some((b) => b.votesEach !== null)) facts.push({ label: BALLOT_TEXT.votesEach, cells: ballots.map((b) => b.votesEach) });
  if (ballots.some((b) => b.papers !== null)) facts.push({ label: BALLOT_TEXT.papers, cells: ballots.map((b) => b.papers) });
  // Added up only where every name on the ballot has its votes.
  facts.push({ label: BALLOT_TEXT.votes, cells: ballots.map((_, i) => (body.some((r) => typeof r.votes[i] === 'string') ? null : body.reduce((sum, r) => sum + Number(r.votes[i] ?? 0), 0))) });
  if (ballots.some((b) => b.castingVote)) facts.push({ label: BALLOT_TEXT.castingVote, cells: ballots.map((b) => b.castingVote ?? '') });
  return { columns: ballots.map((b) => BALLOT_TEXT.column.replace('{n}', String(b.number))), rows: body, facts };
}
