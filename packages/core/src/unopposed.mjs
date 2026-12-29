/**
 * Seats returned without a poll (QA H4, 11 Nov 2026), in one small module with no imports so
 * the server-rendered record pages (packages/ui) can use it without loading election-domain.mjs.
 * Browse (site/browse/detail.js, elections.js) imports candidateReturnWithoutPoll through /pkg/.
 *
 * How the data says it: a contest file's candidate carries `unopposed: true`; every built
 * candidacy (election bundle, records database `candidacies.status`, Browse) carries the status
 * "Elected unopposed" with no votes (first preferences null, or 0 in 252 older rows). The Dail's
 * Ceann Comhairle is "Elected (auto returned)" / `autoReturnedCeannComhairle`: also no poll for
 * that seat, though the constituency's other seats were contested.
 */

/** @param {unknown} value */
const votesOf = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/**
 * How a candidate was returned without a poll, or null when a poll was held for the seat.
 * @param {Record<string, unknown> | null | undefined} candidate
 * @returns {'unopposed' | 'auto-returned' | null}
 */
export function candidateReturnWithoutPoll(candidate) {
  if (!candidate) return null;
  const status = String(candidate['status'] ?? candidate['Status'] ?? '');
  if (candidate['autoReturnedCeannComhairle'] === true || /auto[- ]?returned/i.test(status)) return 'auto-returned';
  if (candidate['unopposed'] === true || candidate['unopposed'] === 1 || /unopposed/i.test(status)) return 'unopposed';
  return null;
}

/** The result of a seat returned without a poll, on every contest page (the records', Browse's and the Elections app's). */
export const NO_POLL_OUTCOME = Object.freeze({ unopposed: 'Returned unopposed', 'auto-returned': 'Returned automatically' });

/**
 * The candidates of a polled contest whose first preferences (votes, under first past the post) no
 * source gives: unknown, never 0. None in a contest with no vote recorded and no more candidates
 * than seats, which had no poll. While any is missing the known votes do not add up to a valid
 * poll, and nobody is known to have led.
 * @template {{ [field: string]: unknown }} T
 * @param {ReadonlyArray<T>} candidates
 * @param {unknown} seats  the contest's seats
 * @returns {T[]}
 */
export function missingFirstPrefs(candidates, seats) {
  const given = (/** @type {T} */ c) => c['firstPrefs'] ?? c['votes'];
  if (!candidates.some((c) => votesOf(given(c)) > 0) && !(votesOf(seats) > 0 && candidates.length > votesOf(seats))) return [];
  return candidates.filter((c) => (given(c) === null || given(c) === undefined || given(c) === '') && !candidateReturnWithoutPoll(c));
}

/**
 * Whether a party's votes in a seats-and-votes row are not all known: some candidate of it was
 * polled and no source gives the votes (`votesNotRecorded`, buildPartySummary).
 * @param {{ votesNotRecorded?: unknown } | null | undefined} row
 */
export function partyVotesNotRecorded(row) {
  return votesOf(row?.votesNotRecorded) > 0;
}

/**
 * The value of a contest file's countInfo `Candidates_Recorded` (and of a built contest's or
 * summary row's `candidatesRecorded`) when its sources name only the members elected: the losing
 * candidates and the votes are not known, but a poll was held (the Seanad's 1938-97 panels and its
 * by-elections). Such a contest is never "returned unopposed".
 */
export const WINNERS_ONLY = 'winners';

/**
 * True for a contest, or a row of an election summary, whose sources name only the winners.
 * @param {{ candidatesRecorded?: unknown, countInfo?: { Candidates_Recorded?: unknown } | null } | null | undefined} result
 */
export function isWinnersOnlyRecord(result) {
  return result?.candidatesRecorded === WINNERS_ONLY || result?.countInfo?.Candidates_Recorded === WINNERS_ONLY;
}

/**
 * The value of countInfo `Candidates_Recorded` (and of `candidatesRecorded`) for a seat filed at
 * the Union (owner decision #5, 30 Nov 2026: "the 1801 Union seats as "no poll""): the members a
 * seat had on 1 January 1801, when the Irish House of Commons was merged into that of the United
 * Kingdom. Nobody was elected and no poll was held, so the contest is uncontested and a page says
 * "no poll", never "returned unopposed".
 */
export const UNION_ROLL = 'union';

/**
 * True for a contest, or a row of an election summary, that is a seat filed at the Union.
 * @param {{ candidatesRecorded?: unknown, countInfo?: { Candidates_Recorded?: unknown } | null } | null | undefined} result
 */
export function isUnionRollRecord(result) {
  return result?.candidatesRecorded === UNION_ROLL || result?.countInfo?.Candidates_Recorded === UNION_ROLL;
}

/** What a page writes for a seat filed at the Union, in place of "returned unopposed". */
export const UNION_NO_POLL_TEXT = 'no poll (members at the Union)';

/**
 * True for a candidate returned unopposed.
 * @param {Record<string, unknown> | null | undefined} candidate
 */
export function isUnopposedCandidate(candidate) {
  return candidateReturnWithoutPoll(candidate) === 'unopposed';
}

/**
 * True for a contest in which no poll was held: every candidate returned unopposed, or the
 * contest marked uncontested with no vote recorded, or a seat filed at the Union
 * (isUnionRollRecord). Its valid poll and turnout are not 0, they
 * do not exist.
 * @param {{ contestStatus?: unknown, candidatesRecorded?: unknown, countInfo?: { Candidates_Recorded?: unknown } | null, candidates?: Array<Record<string, unknown>> } | null | undefined} result
 */
export function isUncontestedResult(result) {
  if (isUnionRollRecord(result)) return true;
  const candidates = Array.isArray(result?.candidates) ? result.candidates : [];
  if (candidates.length && candidates.every((candidate) => isUnopposedCandidate(candidate))) return true;
  return String(result?.contestStatus || '') === 'uncontested'
    && !candidates.some((candidate) => votesOf(candidate['firstPrefs'] ?? candidate['votes'] ?? candidate['finalVotes']) > 0);
}

/**
 * True when no vote is recorded for any of a party's candidates in a seats-and-votes row: every
 * one returned unopposed (`unopposedSeats`, buildPartySummary), or a row with seats and no votes
 * at all (built before rows carried `unopposedSeats`). Its votes and share are not 0, there are
 * none, and a table shows a dash. `votes` may be given as `firstPrefs`. A party whose votes are
 * missing from the sources (partyVotesNotRecorded) went to a poll.
 * @param {{ votes?: unknown, firstPrefs?: unknown, seats?: unknown, stood?: unknown, unopposedSeats?: unknown, votesNotRecorded?: unknown } | null | undefined} row
 */
export function partyHadNoPoll(row) {
  if (votesOf(row?.votes ?? row?.firstPrefs) > 0 || partyVotesNotRecorded(row)) return false;
  const unopposed = votesOf(row?.unopposedSeats);
  return unopposed > 0 ? votesOf(row?.stood || unopposed) <= unopposed : votesOf(row?.seats) > 0;
}

/** The note a seats-and-votes table carries when some seat in it was returned unopposed. */
export const UNOPPOSED_SEATS_NOTE = 'Seats returned unopposed count as seats but add no votes: votes and shares are of the contests that went to a poll.';

/**
 * Whether a contest went to a poll (one rule for every page; Elections arch audit, owner-approved
 * 11 Nov 2026):
 *   'unopposed'     no poll was held: isUncontestedResult() (every candidate returned unopposed,
 *                   or the contest marked uncontested with no vote recorded, or a seat filed at
 *                   the Union, which a page words as UNION_NO_POLL_TEXT);
 *   'polled'        a vote is recorded, or the contest lists the ballots that decided it
 *                   (`ballots`, repeated-ballots.mjs), whether or not the source gives figures;
 *   'not-recorded'  no vote is recorded and the contest is not known to be unopposed: the votes
 *                   are missing from the sources, not zero, and a page says "votes not recorded".
 * @typedef {'unopposed' | 'polled' | 'not-recorded'} PollStatus
 * @param {{ contestStatus?: unknown, validPoll?: unknown, ballots?: unknown, candidatesRecorded?: unknown, candidates?: Array<Record<string, unknown>> } | null | undefined} result
 * @returns {PollStatus}
 */
export function contestPollStatus(result) {
  if (Array.isArray(result?.ballots) && result.ballots.length) return 'polled';
  if (isUncontestedResult(result)) return 'unopposed';
  const candidates = Array.isArray(result?.candidates) ? result.candidates : [];
  const polled = votesOf(result?.validPoll) > 0
    || candidates.some((candidate) => votesOf(candidate['firstPrefs'] ?? candidate['votes'] ?? candidate['finalVotes']) > 0);
  return polled ? 'polled' : 'not-recorded';
}

/**
 * The same rule read from a row of an election summary, which has one line per contest and no
 * candidates (validPoll, leadingVotes, candidateCount, seatsTotal; the summaries write 0, not
 * null, for a contest without a poll). With no vote recorded, a contest that had no more
 * candidates than seats returned every candidate without a poll: unopposed. Over the records
 * build this agrees with contestPollStatus() for every contest
 * (unit test elections-app-unopposed.test.mjs). A row whose sources name only the winners
 * (isWinnersOnlyRecord) was polled, but its votes are not known; a seat filed at the Union
 * (isUnionRollRecord) had no poll. A row says `votesPartlyRecorded` where only some candidates'
 * votes are in the sources: polled, with no valid poll and nobody known to have led; and `ballots`
 * where repeated ballots decided it: polled, with no valid poll.
 * @param {{ validPoll?: unknown, leadingVotes?: unknown, ballots?: unknown, votesPartlyRecorded?: unknown, candidateCount?: unknown, seatsTotal?: unknown, candidatesRecorded?: unknown } | null | undefined} row
 * @returns {PollStatus}
 */
export function summaryPollStatus(row) {
  if (votesOf(row?.validPoll) > 0 || votesOf(row?.leadingVotes) > 0 || votesOf(row?.ballots) > 0 || row?.votesPartlyRecorded === true) return 'polled';
  if (isUnionRollRecord(row)) return 'unopposed';
  if (isWinnersOnlyRecord(row)) return 'not-recorded';
  const candidates = votesOf(row?.candidateCount);
  const seats = votesOf(row?.seatsTotal);
  return candidates > 0 && seats > 0 && candidates <= seats ? 'unopposed' : 'not-recorded';
}

/** What a page writes for a contest's poll status, where a table cell or a map label needs words. */
export const POLL_STATUS_TEXT = Object.freeze({ unopposed: 'returned unopposed', polled: 'polled', 'not-recorded': 'votes not recorded' });
