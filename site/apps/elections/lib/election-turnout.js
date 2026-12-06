/**
 * An election's turnout as its page gives it (w47-elections-bugs, 6 Dec 2026): the votes cast over
 * the electorate across every contest that went to a poll, saying which votes are counted; where
 * a contest lacks either figure, no overall turnout, but how many contests have them and the
 * median of the contests' turnouts. The rule is core's electionTurnout. Pure (no DOM): unit test
 * elections-app-benchmark-bugs.test.mjs. Words: data/i18n/strings/elections.txt.
 */
import { electionTurnout, paperIsOneVote } from '../../../pkg/core/src/turnout.mjs';
import { pagesOnlyContest, votingSystemsWithTransfers } from '../../../pkg/registries/src/browser/election-type-names.mjs';
import { summaryLosersMissing } from './limits.js';
import { fill } from './chart-data.js';
import { fmtInt, fmtPct, median, summaryPollStatus, turnoutOf } from './format.js';

/** @typedef {import('./api.js').SummaryRow} SummaryRow */

export const ELECTION_TURNOUT_TEXT = Object.freeze({
  total: '{pct}: {votes} votes cast, spoilt papers included, of an electorate of {electorate}',
  valid: '{pct}: {votes} valid votes of an electorate of {electorate} (spoilt papers are not counted, so the true turnout was a little higher)',
  contested: '{n} of {total} contests went to a poll; only those are counted',
  range: 'contests from {low} to {high}',
  partial: 'no overall figure: the votes and the electorate are on file for {n} of the {total} contests that went to a poll',
  separate: 'no overall figure: the panels and the universities have different electorates',
  medianOf: 'median of the {n} contests with a turnout: {pct}',
  oneOf: 'the one contest with a turnout: {pct}',
  none: 'not recorded',
  separateVotes: '{panels} for the panels, {others} for the universities',
  separateShares: 'No votes or shares by party are given: the panels are elected by members of the Oireachtas and of councils, the university seats by graduates, so their votes do not add up to one poll.',
});

/**
 * The valid votes of an election whose contests have separate electorates (the Seanad's panels and
 * university seats), each group's apart, or null for any other election.
 * @param {string} bodySlug @param {SummaryRow[]} results
 * @param {(row: SummaryRow) => number | null} votesOf  a contest's valid votes, one a paper
 * @returns {{ panels: number, others: number } | null}
 */
export function separatePolls(bodySlug, results, votesOf) {
  const panel = (/** @type {SummaryRow} */ r) => pagesOnlyContest(bodySlug, r.constituency);
  if (!results.some(panel) || results.every(panel)) return null;
  const sum = (/** @type {SummaryRow[]} */ rows) => rows.reduce((s, r) => s + (votesOf(r) || 0), 0);
  return { panels: sum(results.filter(panel)), others: sum(results.filter((r) => !panel(r))) };
}

/**
 * Each contest's own turnout: the source's, else worked out from its poll; never from the votes of
 * a contest whose losing candidates are not on file, nor where nobody voted.
 * @param {SummaryRow} row @param {unknown} votingSystem
 */
export const rowTurnout = (row, votingSystem) => (summaryPollStatus(row) === 'polled' ? turnoutOf(summaryLosersMissing(row) ? { ...row, validPoll: null } : row, votingSystem) : null);

/**
 * The turnout line of an election's header, as sentences to join.
 * @param {{ bodySlug: string, votingSystem?: string | undefined, resultEntries?: Array<{ resultName?: string | undefined, resultKind?: string | undefined }> | undefined }} detail
 * @param {SummaryRow[]} results
 * @returns {string[]}
 */
export function electionTurnoutText(detail, results) {
  const T = ELECTION_TURNOUT_TEXT;
  // The 1996 Forum's regional pool repeats the constituencies' poll: counted once.
  const pools = new Set((detail.resultEntries || []).filter((e) => e.resultKind === 'regional-list').map((e) => e.resultName));
  const rows = results.filter((r) => !(r.featureName && pools.has(r.featureName)));
  const polled = rows.filter((r) => summaryPollStatus(r) !== 'unopposed');
  const own = rows.map((r) => rowTurnout(r, detail.votingSystem)?.pct ?? null).filter((v) => v !== null);
  if (!own.length) return [T.none];
  const range = own.length > 1 ? [fill(T.range, { low: fmtPct(Math.min(...own)), high: fmtPct(Math.max(...own)) })] : [];
  // The Seanad: each elector of the panels votes in all five, and the universities' graduates are other electors.
  const separate = rows.some((r) => pagesOnlyContest(detail.bodySlug, r.constituency));
  const sum = electionTurnout(polled.map((r) => ({
    electorate: r.electorate, totalPoll: r.totalPoll, validPoll: summaryLosersMissing(r) ? null : r.validPoll,
    oneVote: paperIsOneVote({ seats: r.seatsTotal, votingSystem: detail.votingSystem }, votingSystemsWithTransfers),
  })));
  if (sum.overall && !separate) {
    const o = sum.overall;
    return [
      fill(o.basis === 'total-poll' ? T.total : T.valid, { pct: fmtPct(o.pct), votes: fmtInt(o.votes), electorate: fmtInt(o.electorate) }),
      ...(polled.length < rows.length ? [fill(T.contested, { n: fmtInt(polled.length), total: fmtInt(rows.length) })] : []),
      ...range,
    ];
  }
  return [
    separate ? T.separate : fill(T.partial, { n: fmtInt(sum.with), total: fmtInt(sum.of) }),
    own.length > 1 ? fill(T.medianOf, { n: fmtInt(own.length), pct: fmtPct(median(own)) }) : fill(T.oneOf, { pct: fmtPct(own[0]) }),
    ...range,
  ];
}
