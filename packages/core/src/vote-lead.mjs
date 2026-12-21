/**
 * The party with the most votes in a contest, or in a council's contests together (owner, 20 Dec
 * 2026: the map's "Most votes" colouring): every candidate's first preferences, or votes under
 * first past the post, added up by party. It is not `leadingParty`, the party of the one candidate
 * with most votes: two candidates of one party on 1,500 each lead one of another on 2,000.
 *
 * A party is counted as the results pane's party table counts it (buildPartySummary): by party id
 * where the records give one, else by label; Independents are one row, and so are candidates with
 * no label. Pure, no DOM: unit test vote-lead.test.mjs.
 */
import { NO_LABEL, isRegionalListPool, normalizeName } from './election-domain.mjs';
import { candidateReturnWithoutPoll, contestPollStatus } from './unopposed.mjs';

/**
 * @typedef {'one' | 'tie' | 'unopposed' | 'not-recorded' | 'incomplete'} VoteLeadKind
 *   one  one party has the most votes;  tie  parties level on the most votes;  unopposed  no poll
 *   was held;  not-recorded  a poll whose votes are not in the records;  incomplete  the votes of
 *   some candidates are missing, so no party is named
 * @typedef {{ kind: VoteLeadKind, parties: string[], votes: number, total: number }} VoteLead
 *   `parties` as the contest labels them, in name order on a tie; `total` all the votes counted
 * @typedef {{ party?: unknown, partyId?: unknown, firstPrefs?: unknown, votes?: unknown, [field: string]: unknown }} LeadCandidate
 * @typedef {{ candidates?: ReadonlyArray<LeadCandidate> | null, [field: string]: unknown }} LeadResult
 */

/** @param {VoteLeadKind} kind @returns {VoteLead} */
const none = (kind) => ({ kind, parties: [], votes: 0, total: 0 });

/**
 * The party or parties with the most votes over these contests (one contest, or a council's).
 * Contests returned unopposed add no votes; one contest whose votes are missing, wholly or for a
 * candidate, leaves the total incomplete.
 * @param {ReadonlyArray<LeadResult>} results
 * @returns {VoteLead}
 */
export function voteLead(results) {
  const contests = results.filter((result) => !isRegionalListPool(result));
  const status = (/** @type {LeadResult} */ result) => contestPollStatus(/** @type {Parameters<typeof contestPollStatus>[0]} */ (result));
  const polled = contests.filter((result) => status(result) === 'polled');
  const unrecorded = contests.some((result) => status(result) === 'not-recorded');
  if (!polled.length) return none(unrecorded || !contests.length ? 'not-recorded' : 'unopposed');
  if (unrecorded) return none('incomplete');
  /** @type {Map<string, { votes: number, labels: Map<string, number> }>} */
  const parties = new Map();
  let total = 0;
  for (const result of polled) {
    for (const candidate of result.candidates || []) {
      if (candidateReturnWithoutPoll(candidate)) continue;
      const given = candidate.firstPrefs ?? candidate.votes;
      const votes = given === null || given === undefined || given === '' ? NaN : Number(given);
      if (!Number.isFinite(votes)) return none('incomplete');
      const label = String(candidate.party || '').trim() || NO_LABEL;
      const key = candidate.partyId ? `id:${candidate.partyId}` : normalizeName(label) || label;
      const row = parties.get(key) || { votes: 0, labels: new Map() };
      row.votes += votes;
      row.labels.set(label, (row.labels.get(label) || 0) + votes);
      parties.set(key, row);
      total += votes;
    }
  }
  if (total <= 0) return none('not-recorded');
  const votes = Math.max(...[...parties.values()].map((row) => row.votes));
  const level = [...parties.values()].filter((row) => row.votes === votes)
    // A party printed under two labels goes by the one with more of its votes.
    .map((row) => /** @type {[string, number]} */ ([...row.labels].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0])[0])
    .sort((a, b) => a.localeCompare(b));
  return { kind: level.length > 1 ? 'tie' : 'one', parties: level, votes, total };
}

/** What an area's card writes where no party has the most votes. */
export const NO_VOTE_LEAD_TEXT = Object.freeze({ unopposed: 'returned unopposed', 'not-recorded': 'votes not recorded', incomplete: 'some votes not recorded' });
