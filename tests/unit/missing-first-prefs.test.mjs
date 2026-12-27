// A contest some of whose first preferences no source gives: the unknown figures stay unknown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { countSheet } from '../../site/apps/elections/lib/count.js';
import { partyRows } from '../../site/apps/elections/views/election.js';

const { buildCandidateSummary, buildMainLikeCandidateSummaryFromRawResults, buildMainLikePartySummaryFromRawResults, buildPartySummary, summarizeResult } = await import('@civgraph/core/election-domain.mjs');
const { validVotes } = await import('@civgraph/core/election-poll.mjs');
const { missingFirstPrefs, partyHadNoPoll } = await import('@civgraph/core/unopposed.mjs');

/** @param {Array<[string, string, string, string?]>} rows name, party, votes, status @param {object} [info] */
const file = (rows, info = {}) => ({ Constituency: {
  countInfo: { Constituency_Name: 'Area D', Number_Of_Seats: '1', ...info },
  countGroup: rows.map(([name, party, votes, status = ''], i) => ({
    Candidate_Id: `T${i}`, Firstname: name.split(' ')[0], Surname: name.split(' ')[1], Party_Name: party, Count_Number: '1',
    Candidate_First_Pref_Votes: votes, Total_Votes: votes, Transfers: '', Status: status, Occurred_On_Count: status ? '1' : '' })),
} });
const partial = file([['Ann Bell', 'Alliance', '1689', 'Elected'], ['Tom Orr', 'UUP', ''], ['Sam Low', 'DUP', '']]);

test('the known votes are not a valid poll, and no lead or majority is worked out from them', () => {
  const result = summarizeResult(partial, 'Area D');
  assert.deepEqual([result.validPoll, result.totalVotes, result.majority, result.majorityPct, result.leadingName, result.leadingVotes, result.leadingPct],
    [null, null, null, null, null, null, null]);
  assert.deepEqual([result.winnerName, result.winnerParty], ['Ann Bell', 'Alliance']);
  assert.equal(validVotes(result), 0);
});

test('a valid poll the source prints stands, and the known shares are of it', () => {
  const result = summarizeResult(file([['Ann Bell', 'Alliance', '1689', 'Elected'], ['Tom Orr', 'UUP', ''], ['Sam Low', 'DUP', '']], { Valid_Poll: '3378' }), 'Area D');
  assert.deepEqual([result.validPoll, result.majority], [3378, null]);
  assert.deepEqual(buildCandidateSummary([result]).map((c) => c.firstPrefPct), [50, null, null]);
  assert.deepEqual(buildPartySummary([result]).map((p) => [p.party, p.votes, p.share, p.votesNotRecorded ?? 0]),
    [['Alliance', 1689, 50, 0], ['DUP', 0, null, 1], ['UUP', 0, null, 1]]);
});

test('with no valid poll nobody has a share, and a party without votes was still polled', () => {
  const rows = buildPartySummary([summarizeResult(partial, 'Area D')]);
  assert.deepEqual(rows.map((p) => p.share), [null, null, null]);
  const winnerUnknown = buildPartySummary([summarizeResult(file([['Ann Bell', 'Alliance', '', 'Elected'], ['Tom Orr', 'UUP', '77']]), 'Area D')]);
  assert.equal(partyHadNoPoll(winnerUnknown[0]), false);
});

test('the election-wide candidate table has no figure for them, not 0', () => {
  const { rows, totals } = buildMainLikeCandidateSummaryFromRawResults([{ raw: partial, constituency: 'Area D' }]);
  assert.deepEqual(rows.map((c) => [c.name, c.firstPrefs, c.firstPrefPct]).sort(), [['Ann Bell', 1689, null], ['Sam Low', null, null], ['Tom Orr', null, null]]);
  assert.equal(totals.validPoll, 0);
});

test('the winner is the one the source says was elected, not the known candidate with most votes', () => {
  const led = file([['Tom Orr', 'UUP', '1309'], ['Ann Bell', 'Alliance', '', 'Elected'], ['Sam Low', 'DUP', '177']], { Quota: '1400' });
  led.Constituency.countGroup[1].Occurred_On_Count = '2';
  const rows = buildMainLikeCandidateSummaryFromRawResults([{ raw: led, constituency: 'Area D' }]).rows.filter((c) => c.elected);
  assert.deepEqual(rows.map((c) => [c.name, c.countDisplay]), [['Ann Bell', '']]);
  assert.deepEqual(buildMainLikePartySummaryFromRawResults([{ raw: led, constituency: 'Area D' }]).rows.filter((p) => p.seats).map((p) => p.party), ['Alliance']);
});

test('a complete contest, a recorded 0 and an unopposed return are as before', () => {
  const full = summarizeResult(file([['Ann Bell', 'Alliance', '300', 'Elected'], ['Tom Orr', 'UUP', '100'], ['Sam Low', 'DUP', '0']]), 'Area D');
  assert.deepEqual([full.validPoll, full.majority, full.leadingName, full.leadingPct], [400, 200, 'Ann Bell', 75]);
  assert.deepEqual(missingFirstPrefs([{ firstPrefs: null, elected: true }], 1), []);
  assert.deepEqual(missingFirstPrefs([{ firstPrefs: null, unopposed: true }, { firstPrefs: 20 }], 1), []);
});

test('the Elections app adds up no valid poll from the known votes, and gives a party short of votes no change', () => {
  const rows = [{ id: 'a', name: 'A', party: 'X', elected: 1, firstPrefs: 1689, status: 'Elected' }, { id: 'b', name: 'B', party: 'Y', elected: 0, firstPrefs: null, status: 'Not Elected' }, { id: 'c', name: 'C', party: 'Z', elected: 0, firstPrefs: null, status: 'Not Elected' }];
  assert.equal(countSheet(rows, { seatsTotal: 1, quota: 1648 }).validPoll, null);
  assert.equal(countSheet(rows.map((r) => ({ ...r, firstPrefs: r.firstPrefs ?? 10 })), { seatsTotal: 1, quota: 1648 }).validPoll, 1709);
  const row = { party: 'X', seats: 1, stood: 2, votes: 1689, share: null, votesNotRecorded: 1, colour: '#000000' };
  assert.equal(partyRows([row], [{ party: 'X', seats: 1, share: 40 }], { votes: true, prevVotes: true })[0]?.shareChange, null);
});
