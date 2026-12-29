/**
 * The stages of an STV count by the owner's conventions of 28 Nov 2026 (packages/core/src/stv-stages.mjs,
 * and its use by election-domain.mjs summarizeCandidateRows and the main-like candidate summary):
 *   - excluded at the stage at whose END the candidate (or candidates together) were lowest, the
 *     stage before the one that passes their votes on, for a single and a bulk exclusion, whatever
 *     convention the source used (the NI feed's Occurred_On_Count, the 1973 council files' stage of
 *     the transfer, a Wikipedia column that stops);
 *   - elected at the stage the quota was reached (Bunting, Belfast East 2022: stage 1, the feed says 3),
 *     or the recorded stage for a candidate deemed elected without the quota;
 *   - a candidate still continuing when the seats were filled is not excluded (EONI labels them so);
 *   - padded counts (first preferences repeated at every count) change nothing;
 *   - a winner the NI feed does not mark takes its stage by the same rule, not the contest's last stage.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  continuingAtEnd, electedStage, exclusionStage, quotaReachedAt, stagesMove, votesOutAt,
} from '@civgraph/core/stv-stages.mjs';
import { buildMainLikeCandidateSummaryFromRawResults, summarizeCandidateRows, summarizeResult } from '@civgraph/core/election-domain.mjs';

/** Stage figures from totals (null: no figure at that stage). @param {Array<number | null>} totals */
const stages = (totals) => totals.map((total, i) => ({
  count: i + 1, total, transfers: i === 0 || total === null || totals[i - 1] === null ? 0 : total - /** @type {number} */ (totals[i - 1]),
})).filter((c) => c.total !== null);

test('elected at the stage the quota was reached, not the later stage that moves the surplus', () => {
  const bunting = stages([7253, 7253, 7253, 7209, 7209]);
  assert.equal(quotaReachedAt(bunting, 7209), 1);
  assert.equal(electedStage(3, bunting, 7209), 1);
  // Deemed elected under a last-vacancies rule, below the quota: the recorded stage stands.
  assert.equal(electedStage(5, stages([3000, 3400, 3500, 3600, 3640]), 7209), 5);
  // No quota known: the recorded stage.
  assert.equal(electedStage(3, bunting, null), 3);
  assert.equal(electedStage(null, stages([100]), null), null);
});

test('excluded at the stage at whose end they were lowest: single exclusions, every source convention', () => {
  // The NI feed: Occurred_On_Count 2, the votes go out at stage 3.
  const macneill = stages([72, 75.6, 0]);
  assert.equal(votesOutAt(macneill), 3);
  assert.equal(exclusionStage({ recorded: 2, counts: macneill, lastStage: 11 }), 2);
  // The 1973 council files record the stage of the transfer (3): still stage 2.
  assert.equal(exclusionStage({ recorded: 3, counts: macneill, lastStage: 6 }), 2);
  // A source that records every candidate at the last stage (Carrick Castle 2018).
  assert.equal(exclusionStage({ recorded: 11, counts: macneill, lastStage: 11 }), 2);
  // A Wikipedia column that stops: the last count with votes (4), when later counts exist.
  assert.equal(exclusionStage({ recorded: 4, counts: stages([500, 520, 530, 541]), lastStage: 9 }), 4);
  // Lowest after the first count: excluded at stage 1.
  assert.equal(exclusionStage({ recorded: null, counts: stages([40, 0]), lastStage: 5 }), 1);
  // Recorded at the last stage with nothing after it: not an exclusion.
  assert.equal(exclusionStage({ recorded: 3, counts: stages([500, 520, 530]), lastStage: 3 }), null);
});

test('a bulk exclusion: every candidate excluded together has the same stage, the one before their votes go out', () => {
  const e = stages([80, 82, 0]);
  const f = stages([40, 41, 0]);
  assert.equal(exclusionStage({ recorded: null, counts: e, lastStage: 6 }), 2);
  assert.equal(exclusionStage({ recorded: 3, counts: f, lastStage: 6 }), 2);
});

test('a candidate still holding votes when the count ended was continuing, not excluded; padded counts are no evidence', () => {
  assert.equal(continuingAtEnd(stages([2302, 2359.72, 3640]), 3), true);
  assert.equal(continuingAtEnd(stages([72, 75.6, 0]), 3), false);
  assert.equal(continuingAtEnd(stages([500, 520]), 3), false, 'no figure at the last stage');
  assert.equal(stagesMove([stages([100, 100, 100]), stages([90, 90, 90])]), false);
  assert.equal(stagesMove([stages([100, 100, 100]), stages([90, 95, 95])]), true);
});

/** A count row of the NI feed. */
const row = (id, name, count, total, transfers, status, occurred) => ({
  Candidate_Id: id, Firstname: name, Surname: '', Party_Name: 'X', Count_Number: String(count),
  Total_Votes: String(total), Transfers: String(transfers), Status: status, Occurred_On_Count: occurred ? String(occurred) : '',
});

/**
 * Quota 1001, 2 seats, 4 stages. A reaches the quota at stage 1 (the feed says 3: its surplus waits);
 * D and E are lowest together after stage 2 and go out together at stage 3 (a bulk exclusion: the
 * feed says 3 for D, 2 for E); B reaches the quota at stage 3; C is left over at stage 4, which the
 * feed labels Excluded.
 */
const FEED = [
  row('A', 'A', 1, 1100, 0, '', 3), row('A', 'A', 2, 1100, 0, '', 3), row('A', 'A', 3, 1100, 0, 'Elected', 3), row('A', 'A', 4, 1001, -99, 'Elected', 3),
  row('B', 'B', 1, 800, 0, '', 3), row('B', 'B', 2, 850, 50, '', 3), row('B', 'B', 3, 1010, 160, 'Elected', 3), row('B', 'B', 4, 1010, 0, 'Elected', 3),
  row('C', 'C', 1, 700, 0, '', 4), row('C', 'C', 2, 720, 20, '', 4), row('C', 'C', 3, 760, 40, '', 4), row('C', 'C', 4, 850, 90, 'Excluded', 4),
  row('D', 'D', 1, 120, 0, '', 3), row('D', 'D', 2, 120, 0, '', 3), row('D', 'D', 3, 0, -120, 'Excluded', 3),
  row('E', 'E', 1, 80, 0, '', 2), row('E', 'E', 2, 80, 0, 'Excluded', 2), row('E', 'E', 3, 0, -80, 'Excluded', 2),
];

test('the records: the NI feed read by the conventions (elected at the quota, a bulk exclusion, a left-over candidate)', () => {
  const by = Object.fromEntries(summarizeCandidateRows(FEED, { quota: 1001 }).map((c) => [c.id, c]));
  assert.equal(by.A.electedAt, 1);
  assert.equal(by.B.electedAt, 3);
  assert.deepEqual([by.D.excluded, by.D.excludedAt, by.E.excluded, by.E.excludedAt], [true, 2, true, 2]);
  assert.deepEqual([by.C.excluded, by.C.excludedAt, by.C.status], [false, null, 'Not Elected']);
  // summarizeResult hands the contest's quota on.
  const result = summarizeResult({ Constituency: { countInfo: { Quota: '1001', Number_Of_Seats: '2', Valid_Poll: '2800' }, countGroup: FEED } }, 'Test');
  assert.equal(result.candidates.find((c) => c.id === 'A')?.electedAt, 1);
  // Padded figures (the totals never move): the recorded stages stand.
  const padded = FEED.filter((r) => r.Count_Number !== '4' && r.Candidate_Id !== 'D' && r.Candidate_Id !== 'E').map((r) => ({ ...r, Total_Votes: r.Candidate_Id === 'A' ? '1100' : r.Candidate_Id === 'B' ? '800' : '700', Transfers: '0' }));
  const p = Object.fromEntries(summarizeCandidateRows(padded, { quota: 700 }).map((c) => [c.id, c]));
  assert.equal(p.A.electedAt, 3, 'padded totals say nothing about when the quota was reached');
});

test('a winner the feed does not mark: elected at the stage the quota was reached, else the last (the official sheets)', () => {
  /** The winners' stages, and their places, as the build reads them. @param {string} file */
  const winners = (file) => Object.fromEntries(summarizeResult(JSON.parse(readFileSync(new URL(`../../data/elections-source/data/elections/${file}.json`, import.meta.url), 'utf8')), 'Test')
    .candidates.filter((c) => c.elected).map((c) => [c.name, [c.electedAt, c.electedOrder]]));
  // The Electoral Office's sheet for 1979 credits John Hume with nothing after stage 3 (146,072.56; quota 143,060). It was 6, and third.
  assert.deepEqual(winners('european-parliament/1979-06-07/northern-ireland'), { 'Ian Paisley': [1, 1], 'John Hume': [3, 2], 'John Taylor': [6, 3] });
  // South Antrim 2003, the sheet that prints the stages: E(S1), E(S5), E(S6), E(S9), E(S11), E(S11).
  const southAntrim = winners('northern-ireland-assembly/2003-11-26/south-antrim');
  assert.deepEqual(Object.fromEntries(Object.entries(southAntrim).map(([name, [at]]) => [name.split(' ').at(-1), at])),
    { Burnside: 1, Clyde: 5, Girvan: 6, Wilson: 9, Burns: 11, Ford: 11 });
  // The winner is marked at each stage from then on, and the election itself is the same.
  const feed = FEED.map((r) => ({ ...r, Status: r.Candidate_Id === 'A' ? '' : r.Status, Occurred_On_Count: r.Candidate_Id === 'A' ? '' : r.Occurred_On_Count }));
  const a = summarizeResult({ Constituency: { countInfo: { Quota: '1001', Number_Of_Seats: '2', Valid_Poll: '2800' }, countGroup: feed } }, 'Test').candidates.find((c) => c.id === 'A');
  assert.deepEqual([a?.elected, a?.electedAt, a?.counts?.map((c) => c.status)], [true, 1, ['Elected', 'Elected', 'Elected', 'Elected']]);
  // With no quota given nothing says when it was reached: the last stage, as before.
  const none = summarizeResult({ Constituency: { countInfo: { Number_Of_Seats: '2', Valid_Poll: '2800' }, countGroup: feed } }, 'Test').candidates.find((c) => c.id === 'A');
  assert.equal(none?.electedAt, 4);
});

test('the main-like candidate summary (the map pane): excluded at the stage before their votes went out', () => {
  const info = { Quota: '1001', Number_Of_Seats: '2', Valid_Poll: '2800', Constituency_Name: 'Test' };
  const { rows } = buildMainLikeCandidateSummaryFromRawResults([{ constituency: 'Test', raw: { Constituency: { countInfo: info, countGroup: FEED } } }]);
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.equal(by.D?.excludedAt, 2);
  assert.equal(by.E?.excludedAt, 2);
  assert.equal(by.A?.electedAt, 1);
  assert.equal(by.D?.countDisplay, '2/4');
  assert.equal(by.C?.status, 'Not Elected');
});

/** The same contest as the API gives it (each candidate with its counts). */
const API = [
  { name: 'A', elected: true, electedAt: 3, counts: stages([1100, 1100, 1100, 1001]) },
  { name: 'B', elected: true, electedAt: 3, counts: stages([800, 850, 1010, 1010]) },
  { name: 'C', excluded: true, excludedAt: 4, status: 'Excluded', counts: stages([700, 720, 760, 850]) },
  { name: 'D', excluded: true, excludedAt: 3, counts: stages([120, 120, 0]) },
  { name: 'E', excluded: true, excludedAt: 2, counts: stages([80, 80, 0]) },
];

test('the map pane: headers say whose votes a stage passes on, statuses give the stage, in the body\'s word', async () => {
  const { contestStages } = await import('@civgraph/core/stv-stages.mjs');
  const { countWordOfElection, statusText, transferOutLabel } = await import('@civgraph/map/election/count-words.mjs');
  assert.equal(countWordOfElection({ bodySlug: 'northern-ireland-assembly' }), 'stage');
  assert.equal(countWordOfElection({ key: 'dail-eireann__2024-11-29' }), 'count');
  assert.equal(transferOutLabel({ exclusions: ['Duffy'] }), 'Exclusion of Duffy');
  assert.equal(transferOutLabel({ exclusions: ['Minehan', 'Phelan'] }), 'Exclusion of Minehan, Phelan', 'a bulk exclusion in one header');
  assert.equal(transferOutLabel({ surpluses: ['Lowry'] }), "Transfer of Lowry's surplus");
  assert.equal(transferOutLabel({}), '');
  const s = contestStages(API, { quota: 1001 });
  assert.deepEqual(s.map((x) => [x.electedAt, x.excludedAt, x.continuing]), [[1, null, false], [3, null, false], [null, null, true], [null, 2, false], [null, 2, false]]);
  assert.equal(statusText(/** @type {any} */ (s[0]), true, { word: 'stage', total: 4 }), 'Elected Stage 1');
  assert.equal(statusText(/** @type {any} */ (s[3]), false, { word: 'stage', total: 4 }), 'Excluded Stage 3 of 4');
  assert.equal(statusText(/** @type {any} */ (s[4]), false, { word: 'count', total: 4 }), 'Excluded Count 3 of 4');
  assert.equal(statusText(/** @type {any} */ (s[2]), false, { word: 'stage', total: 4 }), 'Not elected');
});

test('Browse: each STV outcome with its stage, in the body\'s word', async () => {
  const { stageOutcomes } = await import('../../site/browse/record-model.js');
  assert.deepEqual(stageOutcomes(API, { quota: 1001, bodySlug: 'northern-ireland-assembly' }),
    ['Elected Stage 1 · 1st elected', 'Elected Stage 3 · 2nd elected', 'Not elected', 'Excluded Stage 3 of 4', 'Excluded Stage 3 of 4']);
  assert.deepEqual(stageOutcomes(API, { quota: 1001, bodySlug: 'dail-eireann' }).slice(3), ['Excluded Count 3 of 4', 'Excluded Count 3 of 4']);
  // The university seats of 1918 (filed with the First Dáil): Queen's says Stage, Dublin University Count.
  assert.deepEqual(stageOutcomes(API, { quota: 1001, bodySlug: 'dail-eireann', contest: "Queen's University Belfast" }).slice(3), ['Excluded Stage 3 of 4', 'Excluded Stage 3 of 4']);
  assert.deepEqual(stageOutcomes(API, { quota: 1001, bodySlug: 'dail-eireann', contest: 'Dublin University' }).slice(3), ['Excluded Count 3 of 4', 'Excluded Count 3 of 4']);
});

test('a column that stops before the stage the source records: excluded at the last stage with votes', () => {
  // The presidential area sheets record the count that passes the votes on (last + 1).
  assert.equal(exclusionStage({ recorded: 2, counts: stages([50]), lastStage: 2 }), 1);
  assert.equal(exclusionStage({ recorded: 5, counts: stages([500, 520, 530]), lastStage: 9 }), 3);
});

test('the order of election: the source\'s where printed, else derived only where unambiguous', async () => {
  const { electionOrder, ordinalKey } = await import('@civgraph/core/stv-stages.mjs');
  const c = (electedAt, totals, extra = {}) => ({ elected: true, electedAt, counts: stages(totals), ...extra });
  // By the stage the quota was reached, then the larger total.
  assert.deepEqual(electionOrder([c(3, [900, 950, 1010]), c(1, [1200, 1001, 1001]), c(1, [1100, 1001, 1001]), { elected: false, counts: stages([500, 600, 700]) }], { quota: 1001 }).map((o) => o.order), [3, 1, 2, null]);
  // Level at one stage: no order for those two; the third is still third.
  assert.deepEqual(electionOrder([c(1, [1100, 1001]), c(1, [1100, 1001]), c(2, [800, 1002])], { quota: 1001 }).map((o) => o.order), [null, null, 3]);
  // The source's order where every elected candidate has one.
  assert.deepEqual(electionOrder([c(1, [1100, 1001], { sourceOrder: 2 }), c(1, [1200, 1001], { sourceOrder: 1 })], { quota: 1001 }), [{ order: 2, basis: 'source' }, { order: 1, basis: 'source' }]);
  // Padded figures, no quota, or one seat: none.
  assert.deepEqual(electionOrder([c(1, [1100, 1100]), c(2, [900, 900])], { quota: 1001 }).map((o) => o.order), [null, null]);
  assert.deepEqual(electionOrder([c(1, [1100, 1001]), c(2, [900, 1002])], {}).map((o) => o.order), [null, null]);
  assert.deepEqual(electionOrder([c(1, [1100, 1001])], { quota: 1001 }).map((o) => o.order), [null]);
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 111].map(ordinalKey), ['st', 'nd', 'rd', 'th', 'th', 'th', 'th', 'st', 'th']);
  // At build time the summary carries it (summarizeResult): Belfast East style, derived.
  const result = summarizeResult({ Constituency: { countInfo: { Quota: '1001', Number_Of_Seats: '2', Valid_Poll: '2800' }, countGroup: FEED } }, 'Test');
  assert.deepEqual(result.candidates.filter((x) => x.elected).map((x) => [x.id, x.electedOrder, x.electedOrderBasis]), [['A', 1, 'derived'], ['B', 2, 'derived']]);
});

test('the map pane and Browse: combined columns, the non-transferable note, the order and the Seanad panels\' values', async () => {
  const { countFiguresAsVotes, electedOrderText, nonTransferableNote, paperValueOfResult, transferOutLabel } = await import('@civgraph/map/election/count-words.mjs');
  assert.equal(transferOutLabel({ surpluses: ['Long', 'Bunting'] }), 'Transfer of the surpluses of Long, Bunting (combined in the source)');
  assert.equal(transferOutLabel({ surpluses: ['Long'], exclusions: ['Ross'] }), "Transfer of Long's surplus and exclusion of Ross (combined in the source)");
  assert.equal(nonTransferableNote({ bodySlug: 'northern-ireland-assembly' }, { votingSystem: 'stv-gregory' }).slice(0, 37), 'Papers with no further usable prefere');
  assert.match(nonTransferableNote({ key: 'seanad-eireann__2020-03-30' }, { votingSystem: 'stv-gregory' }), /recorded separately/);
  assert.match(nonTransferableNote({ key: 'dail-eireann__2024-11-29' }, { votingSystem: 'stv-hare' }), /not effective/);
  assert.equal(electedOrderText(2), '2nd elected');
  assert.equal(paperValueOfResult({ key: 'seanad-eireann__2020-03-30' }, { votingSystem: 'stv-gregory' }), 1000);
  const scaled = countFiguresAsVotes({ quota: 141751, validPoll: 1134000, electorate: 1200, nonTransferable: [{ count: 2, total: 2000, transfers: 2000 }] }, [{ firstPrefs: 120000, counts: [{ count: 1, total: 120000, transfers: null }] }], 1000);
  assert.deepEqual([scaled.result.quota, scaled.result.validPoll, scaled.result.electorate, scaled.result.nonTransferable[0].total, scaled.candidates[0].firstPrefs, scaled.candidates[0].counts[0].total, scaled.candidates[0].counts[0].transfers], [141.751, 1134, 1200, 2, 120, 120, null]);
  const { countFigures, electedOrders } = await import('../../site/browse/record-model.js');
  assert.deepEqual(countFigures({ bodySlug: 'seanad-eireann', votingSystem: 'stv-gregory' }), { paperValue: 1000, ntNote: 'seanad-panels' });
  assert.deepEqual(electedOrders([{ elected: true, electedOrder: 2, electedOrderBasis: 'source' }, { elected: true, electedOrder: 1, electedOrderBasis: 'source' }]), [{ order: 2, derived: false }, { order: 1, derived: false }]);
});
