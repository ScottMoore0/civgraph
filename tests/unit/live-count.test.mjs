/**
 * Election night (packages/core/src/live-count.mjs, owner decision O-D): the events that change the
 * live document, the seat totals and seat change, the key counts, and the dry run of an archived
 * count.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LiveEventError, applyLiveEvent, contestSlug, countEventsOf, keyCounts, replayEvents, seatChange, seatTotals, setupFromBundle,
} from '@civgraph/core/live-count.mjs';
import { LIVE_CONTEST, LIVE_ELECTION } from '@civgraph/core/live-count-machines.mjs';

/** A small archived election: two contests, counts with stages (NI style). */
const bundle = {
  key: 'x__2022-05-05', displayTitle: 'Sample election', bodySlug: 'sample', layerId: 'layer-1',
  results: [
    {
      constituency: 'North Down', featureName: 'NORTH DOWN', seatsTotal: 2, quota: 334, validPoll: 1000,
      candidates: [
        { name: 'A', party: 'P', colour: '#111111', elected: true, counts: [{ count: 1, total: 400 }, { count: 2, total: 334 }, { count: 3, total: 334 }] },
        { name: 'B', party: 'Q', elected: true, counts: [{ count: 1, total: 300 }, { count: 2, total: 330 }, { count: 3, total: 420 }] },
        { name: 'C', party: 'R', elected: false, counts: [{ count: 1, total: 200 }, { count: 2, total: 236 }, { count: 3, total: 0 }] },
        { name: 'D', party: 'Q', elected: false, counts: [{ count: 1, total: 100 }, { count: 2, total: 100 }, { count: 3, total: 246 }] },
      ],
    },
    {
      constituency: 'Strangford', seatsTotal: 1, quota: 501,
      candidates: [
        { name: 'E', party: 'R', elected: true, counts: [{ count: 1, total: 600 }] },
        { name: 'F', party: 'P', elected: false, counts: [{ count: 1, total: 400 }] },
      ],
    },
  ],
};
const previous = { displayTitle: 'Before', results: [
  { constituency: 'North Down', candidates: [{ name: 'a', party: 'P', elected: true }, { name: 'b', party: 'P', elected: true }] },
  { constituency: 'Strangford', candidates: [{ name: 'f', party: 'P', elected: true }] },
] };

test('the state tables: declared reopens to counting; frozen is final', () => {
  assert.equal(LIVE_CONTEST.can('declared', 'counting'), true);
  assert.equal(LIVE_CONTEST.can('declared', 'not-started'), false);
  assert.equal(LIVE_ELECTION.can('frozen', 'open'), false);
});

test('an archived contest becomes count events: elected at the quota, excluded where their total ends', () => {
  const ev = countEventsOf(/** @type {any} */ (bundle.results[0]));
  assert.deepEqual(ev.map((e) => [e.n, e.elected, e.excluded]), [[1, [0], []], [2, [], [2]], [3, [1], []]]);
  assert.equal(contestSlug('Fermanagh & South Tyrone'), 'fermanagh-and-south-tyrone');
  assert.deepEqual(replayEvents(/** @type {any} */ (bundle.results)).map((e) => `${e.contest}:${e.n}`), ['north-down:1', 'strangford:1', 'north-down:2', 'north-down:3']);
});

test('the dry run replays the archive to the seats actually won, with the seat change against the previous election', () => {
  let e = applyLiveEvent(null, setupFromBundle(/** @type {any} */ (bundle), /** @type {any} */ (previous), 'replay:x'), '2026-11-29T22:00:00Z');
  assert.equal(e.state, 'open');
  assert.deepEqual(e.order, ['north-down', 'strangford']);
  assert.deepEqual(e.contests['north-down']?.previous, { P: 2 });
  const events = replayEvents(/** @type {any} */ (bundle.results));
  e = applyLiveEvent(e, /** @type {any} */ (events[0]), 't1');
  assert.equal(e.contests['north-down']?.status, 'counting');
  const keys = keyCounts(e);
  assert.deepEqual(keys.map((k) => [k.contest, k.inName, k.outName, k.gap]), [['north-down', 'B', 'C', 100]]);
  for (const x of events.slice(1)) e = applyLiveEvent(e, /** @type {any} */ (x), 't2');
  const t = seatTotals(e);
  assert.deepEqual([t.filled, t.total, t.declared], [3, 3, 2]);
  assert.deepEqual([...t.seats].sort(), [['P', 1], ['Q', 1], ['R', 1]]);
  assert.deepEqual(seatChange(e), [
    { party: 'P', now: 1, before: 3, change: -2 },
    { party: 'Q', now: 1, before: 0, change: 1 },
    { party: 'R', now: 1, before: 0, change: 1 },
  ]);
  assert.deepEqual(keyCounts(e), [], 'nothing left counting');
});

test('refused events: before set-up, bad totals, a count out of order, too many elected, after the freeze', () => {
  assert.throws(() => applyLiveEvent(null, { op: 'freeze' }, 't'), LiveEventError);
  let e = applyLiveEvent(null, setupFromBundle(/** @type {any} */ (bundle), null, 'replay:x'), 't');
  assert.throws(() => applyLiveEvent(e, { op: 'count', contest: 'north-down', n: 1, totals: [1, 2] }, 't'), /needs 4 totals/);
  assert.throws(() => applyLiveEvent(e, { op: 'count', contest: 'north-down', n: 2, totals: [1, 2, 3, 4] }, 't'), /cannot come before count 1/);
  assert.throws(() => applyLiveEvent(e, { op: 'count', contest: 'north-down', n: 1, totals: [1, 2, 3, 4], elected: [0, 1, 2] }, 't'), /3 elected for 2 seats/);
  assert.throws(() => applyLiveEvent(e, { op: 'count', contest: 'nowhere', n: 1, totals: [] }, 't'), /no contest nowhere/);
  assert.throws(() => applyLiveEvent(e, { op: 'reopen', contest: 'north-down' }, 't'), /only a declared contest/);
  e = applyLiveEvent(e, { op: 'count', contest: 'north-down', n: 1, totals: [400, 300, 200, 100], elected: [0] }, 't');
  assert.throws(() => applyLiveEvent(e, setupFromBundle(/** @type {any} */ (bundle), null, 'replay:x'), 't'), /already has counts/);
  // A correction replaces the count and drops the ones after it.
  e = applyLiveEvent(e, { op: 'count', contest: 'north-down', n: 2, totals: [334, 330, 236, 100], excluded: [2] }, 't');
  e = applyLiveEvent(e, { op: 'count', contest: 'north-down', n: 1, totals: [401, 300, 199, 100], elected: [0] }, 't');
  assert.deepEqual(e.contests['north-down']?.counts.map((c) => c.n), [1]);
  e = applyLiveEvent(e, { op: 'declare', contest: 'strangford' }, 't');
  e = applyLiveEvent(e, { op: 'reopen', contest: 'strangford' }, 't');
  assert.equal(e.contests.strangford?.status, 'counting');
  const v = e.version;
  e = applyLiveEvent(e, { op: 'freeze' }, 't');
  assert.equal(e.version, v + 1);
  assert.throws(() => applyLiveEvent(e, { op: 'declare', contest: 'strangford' }, 't'), /frozen/);
  assert.throws(() => applyLiveEvent(e, { op: 'freeze' }, 't'), /is not a transition/);
});
