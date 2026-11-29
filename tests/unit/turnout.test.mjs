// A contest's turnout and its basis (packages/core/src/turnout.mjs; Elections plan 2.11).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ballotIsOneVote, contestTurnout } from '../../packages/core/src/turnout.mjs';

test('the source figure, else the total poll, else the valid poll where a ballot is one vote', () => {
  assert.deepEqual(contestTurnout({ turnoutPct: 71.2, electorate: 1000, totalPoll: 650 }, { oneVote: true }), { pct: 71.2, basis: 'source' });
  // A turnout the records build filled from the total poll is worked out, not the source's.
  assert.deepEqual(contestTurnout({ turnoutPct: 65, electorate: 1000, totalPoll: 650 }, { oneVote: true }), { pct: 65, basis: 'total-poll' });
  assert.deepEqual(contestTurnout({ electorate: 1000, totalPoll: 650, validPoll: 640 }, { oneVote: false }), { pct: 65, basis: 'total-poll' });
  // Stormont 1921, Antrim (7 seats, STV): electorate 93,566, valid poll 79,949, no total poll.
  const antrim = contestTurnout({ electorate: 93566, validPoll: 79949, turnoutPct: 0 }, { oneVote: true });
  assert.equal(antrim?.basis, 'valid-poll');
  assert.equal(Math.round((antrim?.pct ?? 0) * 100) / 100, 85.45);
});

test('no turnout without an electorate, from a block vote\'s valid poll, or over 100%', () => {
  assert.equal(contestTurnout({ validPoll: 500 }, { oneVote: true }), null);
  assert.equal(contestTurnout({ electorate: 1000, validPoll: 1500 }, { oneVote: false }), null);
  assert.equal(contestTurnout({ electorate: 1000, validPoll: 1500 }, { oneVote: true }), null);
  assert.equal(contestTurnout({ electorate: 1000, totalPoll: 1200 }, { oneVote: true }), null);
  assert.equal(contestTurnout(null, { oneVote: true }), null);
});

test('a ballot is one vote in a single seat or under a transferable vote', () => {
  const stv = ['stv-hare', 'stv-gregory'];
  assert.equal(ballotIsOneVote({ seats: 1, votingSystem: 'fptp' }, stv), true);
  assert.equal(ballotIsOneVote({ seats: 2, votingSystem: 'fptp' }, stv), false);
  assert.equal(ballotIsOneVote({ seats: 5, votingSystem: 'stv-gregory' }, stv), true);
});
