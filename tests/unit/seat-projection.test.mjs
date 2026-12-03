/**
 * Seats from poll shares (packages/core/src/seat-projection.mjs, owner decision O-C): moved votes
 * under uniform and proportional swing, anchoring to the seats won, and the seeded simulation.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { OTHERS } from '@civgraph/core/poll-average.mjs';
import { weightLookup } from '@civgraph/core/stv-model.mjs';
import {
  anchoredSeats, baseModelSeats, groupShares, movedContest, normalDraw, projectSeats, quantile, seededRandom, simulateSeats,
} from '@civgraph/core/seat-projection.mjs';

const contest = (area, seats, cands, won = null) => ({ area, seats, candidates: cands.map(([party, votes]) => ({ party, votes })), won });
const even = weightLookup([{ '*': { '@same': 0.6, '@nt': 0.1, a: 0.1, b: 0.1, c: 0.1, d: 0.1 } }]);

test('group shares fold the parties the polls do not name into OTHERS', () => {
  const g = groupShares([contest('x', 1, [['a', 50], ['b', 30], ['c', 20]])], new Set(['a', 'b']));
  assert.deepEqual([...g], [['a', 50], ['b', 30], [OTHERS, 20]]);
});

test('uniform swing moves a party by the same points everywhere; proportional by the same ratio', () => {
  const named = new Set(['a', 'b']);
  const c = contest('x', 1, [['a', 600], ['a', 200], ['b', 200]]);
  const base = new Map([['a', 40], ['b', 60]]);
  const target = new Map([['a', 50], ['b', 50]]);
  const u = movedContest(c, named, base, target, 'uniform');
  assert.ok(Math.abs((u[0]?.votes ?? 0) - 675) < 1e-9 && Math.abs((u[1]?.votes ?? 0) - 225) < 1e-9 && Math.abs((u[2]?.votes ?? 0) - 100) < 1e-9, 'a: 80 -> 90 points, its candidates keep their parts');
  const p = movedContest(c, named, base, target, 'proportional');
  // a: 80 * 1.25 = 100, b: 20 * 50/60, scaled back to 1,000 votes
  const sum = 100 + 20 * (50 / 60);
  assert.ok(Math.abs((p[0]?.votes ?? 0) + (p[1]?.votes ?? 0) - (1000 * 100) / sum) < 1e-9);
  assert.equal(Math.round(p.reduce((s, k) => s + k.votes, 0)), 1000);
});

test('anchored seats: no change gives the seats won', () => {
  const won = new Map([['a', 2], ['b', 1]]);
  assert.deepEqual([...anchoredSeats(won, new Map([['a', 3]]), new Map([['a', 3]]), new Map())], [['a', 2], ['b', 1]]);
  assert.deepEqual([...anchoredSeats(won, new Map([['a', 2], ['b', 1]]), new Map([['a', 1], ['b', 1], ['c', 1]]), new Map())].sort(), [['a', 1], ['b', 1], ['c', 1]]);
});

test('projectSeats counts each contest again; anchoring starts from the seats won', () => {
  const contests = [
    contest('x', 3, [['a', 4000], ['a', 1000], ['b', 3000], ['c', 2000]], new Map([['a', 1], ['b', 1], ['c', 1]])),
    contest('y', 1, [['a', 300], ['b', 700]], new Map([['b', 1]])),
  ];
  const named = new Set(['a', 'b', 'c']);
  const base = groupShares(contests, named);
  const same = projectSeats(contests, base, { named, base, mode: 'uniform', weightsOf: even });
  assert.equal([...same.seats.values()].reduce((s, n) => s + n, 0), 4);
  const before = baseModelSeats(contests, even);
  const anchored = projectSeats(contests, base, { named, base, mode: 'uniform', weightsOf: even, anchor: true, before });
  assert.deepEqual([...anchored.seats].sort(), [['a', 1], ['b', 2], ['c', 1]]);
  const swung = projectSeats(contests, new Map([['a', 75], ['b', 15], ['c', 10]]), { named, base, mode: 'uniform', weightsOf: even });
  assert.equal(swung.contests[1]?.seats.get('a'), 1, 'a takes the single seat');
});

test('the generator is seeded and the normal draws look normal', () => {
  const a = seededRandom(7);
  const b = seededRandom(7);
  assert.equal(a(), b());
  const r = seededRandom(1);
  const xs = Array.from({ length: 4000 }, () => normalDraw(r));
  const mean = xs.reduce((s, v) => s + v, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((s, v) => s + (v - mean) ** 2, 0) / xs.length);
  assert.ok(Math.abs(mean) < 0.06 && Math.abs(sd - 1) < 0.06);
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(quantile([0, 10], 0.05), 0.5);
});

test('the simulation gives a median, a 90% interval and the chance of most seats, the same each time', () => {
  const contests = [
    contest('x', 3, [['a', 4000], ['a', 1000], ['b', 3000], ['c', 2000]], new Map([['a', 1], ['b', 1], ['c', 1]])),
    contest('y', 4, [['a', 3000], ['b', 2600], ['b', 1000], ['c', 2400], ['d', 1000]], new Map([['a', 1], ['b', 2], ['c', 1]])),
  ];
  const avg = { a: { share: 38, margin: 3 }, b: { share: 33, margin: 3 }, c: { share: 22, margin: 3 }, [OTHERS]: { share: 7, margin: 2 } };
  const one = simulateSeats(contests, avg, { mode: 'uniform', weightsOf: even, runs: 60, anchor: true });
  const two = simulateSeats(contests, avg, { mode: 'uniform', weightsOf: even, runs: 60, anchor: true });
  assert.deepEqual(one, two);
  assert.equal(one.seatsTotal, 7);
  assert.equal([...one.central.values()].reduce((s, n) => s + n, 0), 7);
  for (const r of Object.values(one.parties)) assert.ok(r.low <= r.median && r.median <= r.high && r.most >= 0 && r.most <= 1);
  const most = Object.values(one.parties).reduce((s, r) => s + r.most, 0);
  assert.ok(Math.abs(most - 1) < 1e-9);
});
