/**
 * The STV seat model (packages/core/src/stv-model.mjs, Elections fix plan 1.1): transfer events
 * from count sheets in both source styles, the fitted weights, the count, and the back-test.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ANY_DONOR, NOT_TRANSFERRED, SAME, backtestContest, droopQuota, fitDonor, fitTransfers, quotaSeats, seatsByParty,
  seatsMisallocated, simulateStv, transferEvents, weightLookup,
} from '../../packages/core/src/stv-model.mjs';

const counts = (/** @type {Array<[number | null, number | null]>} */ rows) => rows.map(([total, transfers], i) => ({ count: i + 1, total, transfers }));

test('the Droop quota', () => {
  assert.equal(droopQuota(43248, 5), 7209); // Belfast East 2022
  assert.equal(droopQuota(100, 1), 51);
});

test('events from a sheet that records each transfer (Northern Ireland style)', () => {
  // A's surplus of 100 at count 2: B (same party) 60, C 30, 10 not transferred.
  const ev = transferEvents([
    { party: 'x', counts: counts([[600, 0], [500, -100]]) },
    { party: 'x', counts: counts([[200, 0], [260, 60]]) },
    { party: 'y', counts: counts([[150, 0], [180, 30]]) },
  ], { quota: 500 });
  assert.equal(ev.length, 1);
  assert.equal(ev[0]?.donor, 'x');
  assert.deepEqual(ev[0]?.available, [SAME, 'y']);
  assert.ok(Math.abs((ev[0]?.shares[SAME] ?? 0) - 0.6) < 1e-9);
  assert.ok(Math.abs((ev[0]?.shares.y ?? 0) - 0.3) < 1e-9);
  assert.ok(Math.abs((ev[0]?.shares[NOT_TRANSFERRED] ?? 0) - 0.1) < 1e-9);
});

test('events from a sheet whose columns stop (Wikipedia style): the stopped candidate is the donor', () => {
  // Dáil 2020 Meath West, count 2: Guirke (SF, 12,652, quota 10,377) stops at count 1; his surplus
  // of 2,275 is shared at count 2.
  const ev = transferEvents([
    { party: 'sf', counts: counts([[12652, 0]]) },
    { party: 'aontu', counts: counts([[7322, 0], [8249, 927]]) },
    { party: 'ff', counts: counts([[6742, 0], [6926, 184]]) },
    { party: 'fg', counts: counts([[5499, 0], [5604, 105]]) },
    { party: 'sd', counts: counts([[2376, 0], [2931, 555]]) },
  ], { quota: 10377 });
  assert.equal(ev.length, 1);
  assert.equal(ev[0]?.donor, 'sf');
  assert.ok(Math.abs((ev[0]?.shares.aontu ?? 0) - 927 / 2275) < 1e-9);
  assert.ok(Math.abs((ev[0]?.shares[NOT_TRANSFERRED] ?? 0) - (2275 - 1771) / 2275) < 1e-9);
});

test('a count that passes on two parties\' votes at once says nothing, nor one that receives more than went out', () => {
  assert.deepEqual(transferEvents([
    { party: 'a', counts: counts([[50, 0], [0, -50]]) },
    { party: 'b', counts: counts([[40, 0], [0, -40]]) },
    { party: 'c', counts: counts([[300, 0], [380, 80]]) },
  ]), []);
  assert.deepEqual(transferEvents([
    { party: 'a', counts: counts([[50, 0], [0, -50]]) },
    { party: 'c', counts: counts([[300, 0], [400, 100]]) },
  ]), []);
});

test('the fitted weights reproduce the shares a donor gave, whatever else was in the count', () => {
  // x gives 60% to its own, 30% to y, 10% not transferred; when y is absent its 30% goes the same way.
  const both = { donor: 'x', available: [SAME, 'y'], shares: { [SAME]: 0.6, y: 0.3, [NOT_TRANSFERRED]: 0.1 } };
  const w = fitDonor([both, both, both], { floor: 0 });
  const share = (/** @type {string} */ k) => (w[k] ?? 0) / ((w[SAME] ?? 0) + (w.y ?? 0) + (w[NOT_TRANSFERRED] ?? 0));
  assert.ok(Math.abs(share(SAME) - 0.6) < 1e-6);
  assert.ok(Math.abs(share('y') - 0.3) < 1e-6);
  const all = fitTransfers([both]);
  assert.ok(all[ANY_DONOR] && all.x, 'the pooled donor and each donor party');
});

test('the count: surpluses, exclusions and the last vacancies', () => {
  // Three seats; A has a surplus that goes to its running mate B; D and E are excluded.
  const cands = [{ party: 'a', votes: 4000 }, { party: 'a', votes: 1000 }, { party: 'b', votes: 2200 }, { party: 'c', votes: 1500 }, { party: 'd', votes: 900 }];
  const sticky = weightLookup([{ [ANY_DONOR]: { [SAME]: 0.9, [NOT_TRANSFERRED]: 0.05, a: 0.01, b: 0.01, c: 0.01, d: 0.01 } }]);
  const elected = simulateStv(cands, 3, sticky);
  assert.deepEqual([...seatsByParty(cands, elected)].sort(), [['a', 2], ['b', 1]]);
  // With transfers that leave the party, the second seat of a goes elsewhere.
  const leaky = weightLookup([{ [ANY_DONOR]: { [SAME]: 0.01, [NOT_TRANSFERRED]: 0.05, c: 0.9, b: 0.02, a: 0.01, d: 0.01 } }]);
  assert.deepEqual([...seatsByParty(cands, simulateStv(cands, 3, leaky))].sort(), [['a', 1], ['b', 1], ['c', 1]]);
  // No votes, no seats; as many candidates as seats, all elected.
  assert.deepEqual(simulateStv([{ party: 'a', votes: 0 }], 1, sticky), []);
  assert.equal(simulateStv(cands.slice(0, 3), 3, sticky).length, 3);
});

test('quotas of first preferences, as the app used them before the model', () => {
  assert.deepEqual([...quotaSeats(new Map([['A', 40], ['B', 35], ['C', 25]]), 1)], [['A', 1]]);
  assert.deepEqual([...quotaSeats(new Map([['A', 40], ['B', 35], ['C', 25]]), 5)].sort(), [['A', 2], ['B', 2], ['C', 1]]);
});

test('the back-test counts the seats each estimate gives to the wrong party', () => {
  assert.equal(seatsMisallocated(new Map([['a', 2], ['b', 1]]), new Map([['a', 1], ['b', 1], ['c', 1]])), 1);
  // a wins its second seat on transfers (from its own surplus, b's and d's); quotas of first
  // preferences give that seat to c, the largest remainder.
  const cands = [{ party: 'a', votes: 2700, elected: true }, { party: 'a', votes: 1300, elected: true }, { party: 'b', votes: 2600, elected: true }, { party: 'c', votes: 2000, elected: false }, { party: 'd', votes: 1400, elected: false }];
  const sticky = weightLookup([{ [ANY_DONOR]: { [SAME]: 0.9, a: 0.8, [NOT_TRANSFERRED]: 0.1 } }]);
  const r = backtestContest(cands, 3, sticky);
  assert.equal(r.seats, 3);
  assert.equal(r.model, 0);
  assert.equal(r.firstPreferences, 1, 'quotas give c the seat a won on transfers');
});
