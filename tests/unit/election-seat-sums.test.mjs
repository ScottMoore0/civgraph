// The seat-sum gate (packages/core/src/election-seat-sums.mjs) and the party table it checks
// (election-domain buildPartySummary): seats are the candidates marked elected, grouped by party id.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seatSumIssues } from '@civgraph/core/election-seat-sums.mjs';
import { buildPartySummary } from '@civgraph/core/election-domain.mjs';

const cand = (/** @type {string} */ party, /** @type {string} */ partyId, /** @type {boolean} */ elected, votes = 100) => ({ name: `${party} ${votes}`, party, partyId, partyName: partyId === 'irish-labour' ? 'Irish Labour' : party, elected, firstPrefs: votes });

test('the party table counts only the candidates marked elected, by party id, with the labels as printed', () => {
  const results = /** @type {any[]} */ ([
    { constituency: 'A', seatsTotal: 3, candidates: [cand('Irish Labour', 'irish-labour', true, 500), cand('Labour Party (Ireland)', 'irish-labour', true, 400), cand('Farmers', 'farmers', false, 300), cand('Independent', 'independent', false, 200)] },
  ]);
  const rows = buildPartySummary(results);
  const labour = rows.find((r) => r.partyId === 'irish-labour');
  assert.equal(rows.filter((r) => r.partyId === 'irish-labour').length, 1, 'one row for one party');
  assert.equal(labour?.party, 'Irish Labour');
  assert.deepEqual(labour?.labels, ['Irish Labour', 'Labour Party (Ireland)']);
  assert.equal(labour?.seats, 2);
  // Three seats, two winners named: the third seat is not handed to the best-placed loser.
  assert.equal(rows.reduce((s, r) => s + r.seats, 0), 2);
});

test('the gate: party seats = elected = seats, no party twice, every candidacy with a party id', () => {
  const good = seatSumIssues({ key: 'g', partySummary: [{ party: 'X', partyId: 'x', seats: 2 }, { party: 'Y', partyId: 'y', seats: 1 }],
    contests: [{ name: 'A', seats: 3, candidates: [{ elected: true, partyId: 'x' }, { elected: true, partyId: 'x' }, { elected: 1, partyId: 'y' }, { elected: false, partyId: 'y' }] }] });
  assert.equal(good.ok, true);
  assert.deepEqual([good.seats, good.elected, good.partySeats, good.missingPartyIds], [3, 3, 3, 0]);
  assert.deepEqual(good.short, []);
});

test('the gate catches a party table summed from other rows (Dáil 1927-09: 161 for 153)', () => {
  const bad = seatSumIssues({ key: 'dail-eireann__1927-09-15', partySummary: [{ party: 'CnaG', seats: 63 }, { party: 'FF', seats: 59 }],
    contests: [{ name: 'A', seats: 120, candidates: Array.from({ length: 120 }, () => ({ elected: true, partyId: 'p' })) }] });
  assert.equal(bad.ok, false);
  assert.equal(bad.partySeats, 122);
});

test('the gate catches a party listed twice, by id or by name', () => {
  const twice = seatSumIssues({ key: 't', partySummary: [{ party: 'Irish Labour', partyId: 'irish-labour', seats: 1 }, { party: 'Labour Party (Ireland)', partyId: 'irish-labour', seats: 0 }],
    contests: [{ name: 'A', seats: 1, candidates: [{ elected: true, partyId: 'irish-labour' }] }] });
  assert.deepEqual(twice.duplicateParties, ['irish-labour']);
  assert.equal(twice.ok, false);
});

test('a contest naming fewer winners than seats is reported short, not failed; missing ids are counted', () => {
  const forum = seatSumIssues({ key: 'f', partySummary: [{ party: 'X', partyId: 'x', seats: 3 }],
    contests: [{ name: 'A', seats: 5, candidates: [{ elected: true, partyId: 'x' }, { elected: true, partyId: 'x' }, { elected: true }] }] });
  assert.equal(forum.ok, true);
  assert.deepEqual(forum.short, [{ name: 'A', seats: 5, elected: 3 }]);
  assert.equal(forum.missingPartyIds, 1);
});
