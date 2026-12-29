/**
 * The data's known limits, each noted where it applies and nowhere else (EL2, owner 13 Nov 2026:
 * "noted in each instance where there is data with an issue or limitation, rather than a broad
 * blanket disclaimer"). The limits are listed in docs/tasks/elections-app-data-audit.md. Each note
 * here is decided from the data in front of the view, never from a list of contests:
 *
 *   winners        a contest whose sources name only the winners (countInfo Candidates_Recorded
 *                  "winners", carried into the contest's record as `candidatesRecorded`): a poll
 *                  was held, but its losers and votes are not known. Never "returned unopposed";
 *   losers         a polled contest with no more candidates than seats: its losing candidates are
 *                  not on file. A contest file that says its source printed only the members
 *                  elected (`losersNotPrinted: true`, carried into the contest's record by
 *                  scripts/build/build-test2-election-manifest.mjs) gets the firmer wording;
 *   votes          a polled contest where some candidates have no vote figure;
 *   transfers      a seat estimate from first preferences for a voting system whose count
 *                  transfers votes (the election-types registry's `transfers`);
 *   seats-hidden   for such a system no seat estimate is shown at all (owner, 28 Nov 2026, O2:
 *                  until a transfer-aware model exists); the votes and shares still are;
 *   review       an election whose results are under review (owner, 29 Nov 2026, O10: the
 *                  election-bodies registry's underReview, Northern Ireland's councils 1921-67);
 *   gender, incumbency, party, unopposed
 *                  the pivot table's notes, from counts of the rows behind the table on screen;
 *   coverage-votes, areas, stages, completeness, first-prefs-only
 *                  where an election is on file in part (owner, 6 Dec 2026, "Do 1-3", item 3),
 *                  counted from the page's own data: contests with no votes recorded, the
 *                  Republic's local electoral areas with results, an STV election's contests with
 *                  no stage-by-stage count, a pre-1973 council round's completeness line.
 *
 * The words are English and keyed for translation in data/i18n/strings/elections.txt (R10: the
 * language runtime translates each note by its wording, so a note is one text node, a sentence a
 * node). Pure (no DOM), with a unit test of its own (elections-app-limits).
 */
import { NO_PARTY_RECORDED } from '../../../pkg/core/src/election-domain.mjs';
import { votingSystemsWithTransfers } from '../../../pkg/registries/src/browser/election-type-names.mjs';
import { isUnionRollRecord, isWinnersOnlyRecord, summaryPollStatus } from '../../../pkg/core/src/unopposed.mjs';
import { UNDER_REVIEW_TEXT, electionUnderReview } from '../../../pkg/registries/src/browser/election-group-lists.mjs';
import { stagesRecorded } from '../../../pkg/core/src/stv-stages.mjs';

/** Every fixed sentence a note can use (each a key of data/i18n/strings/elections.txt). */
export const NOTE = Object.freeze({
  winnersOnly: 'Only the winners are on record: the other candidates and the votes are not known.',
  unionRoll: 'No poll: the members the seat had on 1 January 1801, when the Irish House of Commons was merged into that of the United Kingdom by the Act of Union.',
  losersNotPrinted: 'The source printed only the members elected, so the losing candidates are not known.',
  losersMissing: 'The losing candidates are not on file: the sources read so far name only the members elected.',
  electedVotesOnly: "The valid poll and the shares here count the elected members' votes alone, and no majority can be given.",
  noMajority: "No majority can be given without the runner-up's votes.",
  votesNotRecorded: 'not recorded',
  losersMarker: 'losing candidates not on file',
  transfers: 'Seats are shared out by quotas of first preferences: the transfers that decide many seats under this system are left out.',
  seatsHidden: 'Seat estimates are not shown for STV elections until transfers are modelled.',
  seatsHiddenUntested: "Seat estimates are not shown for this election: the transfer model is used only for bodies where, run again on the counts on record, it gives fewer seats to the wrong party than quotas of first preferences do.",
  transfersModelled: "Seats are estimated by counting each contest again, with each party's transfers shared out as that party's transfers went in the counts on record: an estimate, not a forecast.",
  genderNeverInferred: 'The rest are shown as not recorded: gender is never inferred from a name.',
  genderBreakdownHidden: 'A table by gender is shown only where nearly every candidacy in the selection has a recorded gender.',
  incumbencyDerived: 'Incumbency is worked out, not taken from a source: a candidate counts as an incumbent when the same person was elected to the same body at its previous general election or at a bye-election since.',
  partyAsPrinted: 'Party is the label on the ballot paper as recorded.',
  partyFolded: "Party counts the labels of one party under the party's name; a label that belongs to no party on file is shown as printed.",
  // Coverage (w46-elections-ready).
  noPoll: 'No votes were cast: every seat was filled without a poll.',
  sharesPolled: 'Shares are of the votes cast where there was a poll.',
  firstPrefsOnly: 'The sources Civgraph holds give the first preferences only: the later counts, and the transfers in them, are not on file.',
});

/** Sentences with a count in them ({n} of {total}): the singular and the plural wording. */
const COUNTED = Object.freeze({
  votesMissing: ['{n} candidate has no vote figure in the sources Civgraph holds.', '{n} candidates have no vote figure in the sources Civgraph holds.'],
  electionLosers: ["Party votes and shares leave out the losing candidates' votes in {n} contest, whose losers are not on file.", "Party votes and shares leave out the losing candidates' votes in {n} contests, whose losers are not on file."],
  genderRecorded: ['Gender is recorded for {n} of the {total} candidacies in this table.', 'Gender is recorded for {n} of the {total} candidacies in this table.'],
  incumbencyUnknown: ['Incumbency is unknown for {n} of the {total} candidacies in this table (no person link, or no earlier election of the body on file).', 'Incumbency is unknown for {n} of the {total} candidacies in this table (no person link, or no earlier election of the body on file).'],
  noParty: ['{n} of the {total} candidacies in this table has no party recorded.', '{n} of the {total} candidacies in this table have no party recorded.'],
  unopposed: ['{n} of the {total} candidacies in this table was returned unopposed: it counts in seats and candidates, but has no votes.', '{n} of the {total} candidacies in this table were returned unopposed: they count in seats and candidates, but have no votes.'],
  // Coverage (w46-elections-ready).
  contestsNoVotes: ['Votes are not recorded for {n} of the {total} contests: the sources Civgraph holds give only the members elected.', 'Votes are not recorded for {n} of the {total} contests: the sources Civgraph holds give only the members elected.'],
  contestsVotesUnknown: ['Votes are not recorded for {n} of the {total} contests in the sources Civgraph holds.', 'Votes are not recorded for {n} of the {total} contests in the sources Civgraph holds.'],
  contestsUnopposed: ['{n} of the {total} contests was returned unopposed, with no poll.', '{n} of the {total} contests were returned unopposed, with no poll.'],
  areasOf: ['Results for {n} of the {total} local electoral areas that voted in this election.', 'Results for {n} of the {total} local electoral areas that voted in this election.'],
  areasTotalUnknown: ['Results for {n} local electoral area. How many areas voted in this election is not on file.', 'Results for {n} local electoral areas. How many areas voted in this election is not on file.'],
  stagesMissing: ['{n} of the {total} contests with a poll has no stage-by-stage count in the sources Civgraph holds: its page gives the first preferences only, without transfers.', '{n} of the {total} contests with a poll have no stage-by-stage count in the sources Civgraph holds: their pages give the first preferences only, without transfers.'],
});

/** Every pattern a note can use (keys of data/i18n/strings/elections.txt), for the key test. */
export const COUNTED_PATTERNS = Object.freeze([...new Set(Object.values(COUNTED).flat())]);

/**
 * A counted sentence, its numbers formatted by `fmt`.
 * @param {keyof typeof COUNTED} id @param {number} n @param {(v: number) => string} fmt @param {number} [total]
 */
export function counted(id, n, fmt, total) {
  const [one, many] = /** @type {[string, string]} */ (COUNTED[id]);
  return (n === 1 ? one : many).replace('{n}', fmt(n)).replace('{total}', total === undefined ? '' : fmt(total));
}

/**
 * A data note: an id (the data-limit attribute, for tests and styling hooks) and its sentences.
 * @typedef {{ id: 'winners' | 'union' | 'losers' | 'votes' | 'transfers' | 'seats-hidden' | 'review' | 'gender' | 'incumbency' | 'party' | 'unopposed' | 'election-losers' | 'coverage-votes' | 'areas' | 'stages' | 'completeness' | 'first-prefs-only' | 'electorate', sentences: string[] }} Limit
 */

/** Whether a voting system's count transfers votes (registry `transfers`). @param {unknown} system */
export const countsTransfers = (system) => votingSystemsWithTransfers.includes(String(system || ''));

/** The polled kinds of count sheet (lib/count.js): votes were cast and recorded. */
const POLLED = new Set(['stages', 'single', 'order']);

/**
 * The notes of one contest page, from its count sheet and its record.
 * @param {{ kind: string, rows: Array<{ firstPrefs: number | null, unopposed: boolean, autoReturned: boolean }>, seats: number | null, validPoll: number | null }} sheet
 * @param {{ losersNotPrinted?: unknown, candidatesRecorded?: unknown }} [contest]
 * @returns {{ notes: Limit[], losersMissing: boolean, votesMissing: number }}
 */
export function contestLimits(sheet, contest = {}) {
  /** @type {Limit[]} */
  const notes = [];
  // Only the winners are on record: the losers and every vote are missing, and the note says so.
  if (winnersOnly(contest)) return { notes: [{ id: 'winners', sentences: [NOTE.winnersOnly] }], losersMissing: true, votesMissing: 0 };
  // A seat filed at the Union (owner decision #5): no poll, and the note says so.
  if (unionRoll(contest)) return { notes: [{ id: 'union', sentences: [NOTE.unionRoll] }], losersMissing: false, votesMissing: 0 };
  if (!POLLED.has(sheet.kind)) return { notes, losersMissing: false, votesMissing: 0 };
  const polled = sheet.rows.filter((r) => !r.unopposed && !r.autoReturned);
  const seats = sheet.seats || 0;
  const losersMissing = seats > 0 && sheet.rows.length > 0 && sheet.rows.length <= seats;
  if (losersMissing) {
    const sum = polled.reduce((s, r) => s + (r.firstPrefs || 0), 0);
    const electedOnly = sheet.validPoll !== null && Math.abs(sheet.validPoll - sum) < 0.5;
    notes.push({
      id: 'losers',
      sentences: [contest.losersNotPrinted === true ? NOTE.losersNotPrinted : NOTE.losersMissing, electedOnly ? NOTE.electedVotesOnly : NOTE.noMajority],
    });
  }
  const votesMissing = polled.filter((r) => r.firstPrefs === null).length;
  return { notes, losersMissing, votesMissing };
}

/**
 * Whether a contest's sources name only the winners (core's rule, packages/core/src/unopposed.mjs).
 * @param {{ candidatesRecorded?: unknown }} contest
 */
export const winnersOnly = (contest) => isWinnersOnlyRecord(contest);

/**
 * Whether a contest, or a row of an election summary, is a seat filed at the Union, 1 January
 * 1801 (core's rule): no poll.
 * @param {object} contest
 */
export const unionRoll = (contest) => isUnionRollRecord(/** @type {{ candidatesRecorded?: unknown }} */ (contest));

/** The note of a contest's candidates with no vote figure. @param {number} n @param {(v: number) => string} fmt @returns {Limit | null} */
export const votesMissingNote = (n, fmt) => (n > 0 ? { id: 'votes', sentences: [counted('votesMissing', n, fmt)] } : null);

/**
 * Whether a row of an election summary is a polled contest whose losing candidates are not on
 * file (no more candidates than seats).
 * @param {{ candidateCount?: unknown, seatsTotal?: unknown, validPoll?: unknown, leadingVotes?: unknown }} row
 */
export function summaryLosersMissing(row) {
  const candidates = Number(row.candidateCount) || 0;
  const seats = Number(row.seatsTotal) || 0;
  return summaryPollStatus(row) === 'polled' && candidates > 0 && seats > 0 && candidates <= seats;
}

/**
 * The swingometer's caveat beside its seat estimate, for a system that transfers votes: how the
 * transfer model estimates them, or, without the model, that transfers are left out.
 * @param {unknown} system @param {boolean} [modelled]  the transfer model gives the seats (lib/project.js stvModel)
 * @returns {Limit | null}
 */
export const swingLimit = (system, modelled = false) => (countsTransfers(system) ? { id: 'transfers', sentences: [modelled ? NOTE.transfersModelled : NOTE.transfers] } : null);

/**
 * Whether the swingometer and the notional results show seat estimates for an election counted by
 * `system`: always for a system with no transfers (first past the post); for STV (the
 * election-types registry's `transfers`) only with the transfer model (owner, 28 Nov 2026, O2:
 * quotas of first preferences alone are not shown; plan step 1.1: the model, where its body's
 * back-test beats them).
 * @param {unknown} system @param {boolean} [modelled]  lib/project.js stvModel gave a model
 */
export const seatEstimatesShown = (system, modelled = false) => !countsTransfers(system) || modelled;

/**
 * The note that takes the place of the seat estimates (seatEstimatesShown false), or null:
 * `untested` when the transfer table is there but the body's back-test does not support the model.
 * @param {unknown} system @param {boolean} [modelled] @param {boolean} [untested]
 * @returns {Limit | null}
 */
export const seatsHiddenLimit = (system, modelled = false, untested = false) => (seatEstimatesShown(system, modelled) ? null : { id: 'seats-hidden', sentences: [untested ? NOTE.seatsHiddenUntested : NOTE.seatsHidden] });

/**
 * The SQL of the counts behind the pivot table's notes, over the same rows and filters as the
 * table (`where` from lib/pivot.js whereSql).
 * @param {string} where
 */
export function pivotLimitsSql(where) {
  return `SELECT COUNT(*) AS total, COUNT(gender) AS gender, COUNT(*) FILTER (WHERE incumbent IS NULL) AS incumbent_unknown,
    COUNT(*) FILTER (WHERE party = '${NO_PARTY_RECORDED.replace(/'/g, "''")}' OR party IS NULL OR party = '') AS no_party,
    COUNT(*) FILTER (WHERE unopposed) AS unopposed FROM rows ${where}`;
}

/** Measures that read votes (an unopposed return has none). */
const VOTE_MEASURES = new Set(['votes', 'share', 'avg_share', 'transfers']);

/**
 * The pivot table's notes: each limit of a dimension, filter or measure the table uses, with the
 * counts of its own rows. A table that uses none of them has no notes.
 * @param {{ rows: string, cols: string, measure: string, filters: Record<string, string[]> }} settings
 * @param {{ total: number, gender: number, incumbent_unknown: number, no_party: number, unopposed: number }} counts
 * @param {(v: number) => string} fmt
 * @returns {Limit[]}
 */
export function pivotLimits(settings, counts, fmt) {
  const uses = (/** @type {string} */ d) => settings.rows === d || settings.cols === d || (settings.filters[d] || []).length > 0;
  const total = Number(counts.total) || 0;
  /** @type {Limit[]} */
  const out = [];
  if (!total) return out;
  if (uses('gender')) out.push({ id: 'gender', sentences: [counted('genderRecorded', Number(counts.gender) || 0, fmt, total), NOTE.genderNeverInferred] });
  if (uses('incumbent')) {
    const unknown = Number(counts.incumbent_unknown) || 0;
    out.push({ id: 'incumbency', sentences: [NOTE.incumbencyDerived, ...(unknown ? [counted('incumbencyUnknown', unknown, fmt, total)] : [])] });
  }
  if (uses('party') || uses('party_folded')) {
    const none = Number(counts.no_party) || 0;
    const said = [...(uses('party') ? [NOTE.partyAsPrinted] : []), ...(uses('party_folded') ? [NOTE.partyFolded] : [])];
    out.push({ id: 'party', sentences: [...said, ...(none ? [counted('noParty', none, fmt, total)] : [])] });
  }
  const unopposed = Number(counts.unopposed) || 0;
  if (VOTE_MEASURES.has(settings.measure) && unopposed) out.push({ id: 'unopposed', sentences: [counted('unopposed', unopposed, fmt, total)] });
  return out;
}

/**
 * The under-review note of an election's pages (owner, 29 Nov 2026, O10: Northern Ireland's
 * council results 1921-67, the election-bodies registry's underReview), or null.
 * @param {{ bodySlug?: unknown, date?: unknown }} election
 * @returns {Limit | null}
 */
export const underReviewLimit = (election) => (electionUnderReview(election.bodySlug, election.date) ? { id: 'review', sentences: [UNDER_REVIEW_TEXT.note] } : null);

/**
 * The notes of an election page where the election is on file in part (owner, 6 Dec 2026, "Do
 * 1-3", item 3), each counted from the page's own data, in this order:
 *   completeness    a pre-1973 Northern Ireland council round's line (data/elections/
 *                   round-completeness.json, carried in the detail as completenessNote);
 *   areas           the Republic's local elections (the detail's localElectoralAreas): results for
 *                   N of the M local electoral areas that voted, or for N where M is not on file;
 *                   nothing where every area has results;
 *   coverage-votes  contests with no votes recorded (only the members elected are known, as for
 *                   many Seanad panels, or the losing candidates too), contests returned unopposed, and what the shares are of;
 *   stages          for a system that transfers votes, the contests with a poll whose count is not
 *                   on record stage by stage (the summary rows' stagesRecorded 'missing').
 * @param {{ votingSystem?: unknown, completenessNote?: unknown, localElectoralAreas?: { total?: unknown } | null }} detail
 * @param {Array<{ stagesRecorded?: unknown, validPoll?: unknown, leadingVotes?: unknown, candidatesRecorded?: unknown, candidateCount?: unknown, seatsTotal?: unknown }>} results  the summary's rows
 * @param {(v: number) => string} fmt
 * @returns {Limit[]}
 */
export function electionCoverageLimits(detail, results, fmt) {
  /** @type {Limit[]} */
  const out = [];
  if (typeof detail.completenessNote === 'string' && detail.completenessNote.trim()) out.push({ id: 'completeness', sentences: [detail.completenessNote.trim()] });
  const total = results.length;
  if (detail.localElectoralAreas && total) {
    const areas = Number(detail.localElectoralAreas.total) || 0;
    if (!areas) out.push({ id: 'areas', sentences: [counted('areasTotalUnknown', total, fmt)] });
    else if (areas > total) out.push({ id: 'areas', sentences: [counted('areasOf', total, fmt, areas)] });
  }
  const status = results.map((r) => summaryPollStatus(/** @type {Parameters<typeof summaryPollStatus>[0]} */ (r)));
  const polled = status.filter((s) => s === 'polled').length;
  const unopposed = status.filter((s) => s === 'unopposed').length;
  const unvoted = results.filter((_, i) => status[i] === 'not-recorded');
  const noVotes = unvoted.length;
  // Where the losing candidates are on file, the sources give more than the members elected.
  const losersKnown = unvoted.some((r) => r.candidatesRecorded !== 'winners' && Number(r.seatsTotal) > 0 && Number(r.candidateCount) > Number(r.seatsTotal));
  if (total && polled < total) {
    if (!polled && !noVotes) out.push({ id: 'coverage-votes', sentences: [NOTE.noPoll] });
    else {
      out.push({ id: 'coverage-votes', sentences: [
        ...(noVotes ? [counted(losersKnown ? 'contestsVotesUnknown' : 'contestsNoVotes', noVotes, fmt, total)] : []),
        ...(unopposed ? [counted('contestsUnopposed', unopposed, fmt, total)] : []),
        ...(polled ? [NOTE.sharesPolled] : []),
      ] });
    }
  }
  if (countsTransfers(detail.votingSystem)) {
    const judged = results.filter((r) => r.stagesRecorded === 'recorded' || r.stagesRecorded === 'first-count' || r.stagesRecorded === 'missing');
    const missing = judged.filter((r) => r.stagesRecorded === 'missing').length;
    if (missing) out.push({ id: 'stages', sentences: [counted('stagesMissing', missing, fmt, judged.length)] });
  }
  return out;
}

/**
 * A contest's notes on its electorate from data/elections/electorate-notes.json (owner approval of
 * 23 Dec 2026, item 4: the lists of 1833-49 count people who had died or gone): the contestNotes
 * lines the election manifest marks with their note's id (packages/core/src/electorate-notes.mjs),
 * each a limit beside the figures. The contest's other notes are not shown here. Pure.
 * @param {unknown} notes  the contest's contestNotes
 * @returns {Limit[]}
 */
export function electorateNoteLimits(notes) {
  return (Array.isArray(notes) ? notes : [])
    .filter((n) => n && typeof n === 'object' && typeof n.note === 'string' && n.note && typeof n.text === 'string' && n.text.trim())
    .map((n) => /** @type {Limit} */ ({ id: 'electorate', sentences: [String(n.text).trim()] }));
}

/**
 * A contest's note where its count sheet gives one round of votes under a system that transfers
 * them, though the seats were not all filled on first preferences (core stagesRecorded 'missing'):
 * the later counts are not on file. Null otherwise.
 * @param {{ kind: string, rows: Array<{ firstPrefs: number | null, cells: Array<{ count: number, total: number | null, transfers: number | null }> }>, seats: number | null, quota: number | null }} sheet
 * @param {unknown} system
 * @returns {Limit | null}
 */
export function firstPrefsOnlyLimit(sheet, system) {
  if (sheet.kind !== 'single' || !countsTransfers(system) || !sheet.seats || sheet.rows.length <= sheet.seats) return null;
  const said = stagesRecorded(sheet.rows.map((r) => ({ firstPrefs: r.firstPrefs, counts: r.cells })), { seats: sheet.seats, quota: sheet.quota });
  return said === 'missing' ? { id: 'first-prefs-only', sentences: [NOTE.firstPrefsOnly] } : null;
}

/**
 * Whether a breakdown by gender may be drawn for a selection (owner, 29 Nov 2026, O6): at least
 * `minCoverage` of its candidacies have a recorded gender.
 * @param {{ total: number, gender: number }} counts  the selection's candidacies, and those with a gender
 * @param {number} minCoverage  config.js GENDER_BREAKDOWN.minCoverage
 */
export function genderBreakdownShown(counts, minCoverage) {
  const total = Number(counts.total) || 0;
  return total > 0 && (Number(counts.gender) || 0) / total >= minCoverage;
}

/**
 * The note standing in place of a breakdown by gender the selection's coverage does not allow:
 * how many candidacies have a recorded gender, and why no table is drawn.
 * @param {{ total: number, gender: number }} counts @param {(v: number) => string} fmt
 * @returns {Limit}
 */
export function genderHiddenLimit(counts, fmt) {
  return { id: 'gender', sentences: [counted('genderRecorded', Number(counts.gender) || 0, fmt, Number(counts.total) || 0), NOTE.genderBreakdownHidden, NOTE.genderNeverInferred] };
}

/**
 * A note as HTML: one sentence a span, so the language runtime translates each by its wording.
 * @param {Limit} limit @param {(s: string) => string} esc @param {string} [cls]  the element's classes
 * @param {string} [after]  HTML after the sentences, inside the note (a link to its method, lib/methods.js)
 */
export function limitHtml(limit, esc, cls = 'cg-notice', after = '') {
  return `<p class="${cls}" data-limit="${esc(limit.id)}">${limit.sentences.map((s) => `<span>${esc(s)}</span>`).join(' ')}${after ? ` ${after}` : ''}</p>`;
}
