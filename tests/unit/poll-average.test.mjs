/**
 * The polling average (packages/core/src/poll-average.mjs, owner decision O-C): weights by age and
 * sample, pollsters averaged first, OTHERS as the remainder, and the 90% margin.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { OTHERS, POLL_AVERAGE_DEFAULTS, averageSeries, daysBetween, pollAverage, pollWeight } from '@civgraph/core/poll-average.mjs';

const poll = (id, pollster, fieldworkEnd, figures, sample = 1000) => ({ id, pollster, fieldworkEnd, sample, figures });

test('a poll halves its weight every half-life and leaves the window', () => {
  const p = poll('a', 'x', '2026-01-01', { a: 30 });
  assert.equal(daysBetween('2026-01-01', '2026-01-31'), 30);
  assert.equal(pollWeight(p, '2026-01-01', POLL_AVERAGE_DEFAULTS), 1);
  assert.ok(Math.abs(pollWeight(p, '2026-01-31', POLL_AVERAGE_DEFAULTS) - 0.5) < 1e-12);
  assert.equal(pollWeight(p, '2025-12-31', POLL_AVERAGE_DEFAULTS), 0, 'not yet ended');
  assert.equal(pollWeight(p, '2026-06-01', POLL_AVERAGE_DEFAULTS), 0, 'outside the window');
  assert.ok(Math.abs(pollWeight({ ...p, sample: 4000 }, '2026-01-01', POLL_AVERAGE_DEFAULTS) - Math.sqrt(3)) < 1e-12, 'samples are capped');
  assert.equal(pollWeight({ ...p, sample: null }, '2026-01-01', POLL_AVERAGE_DEFAULTS), 1, 'no sample counts as 1,000');
});

test('pollsters are averaged first, so a frequent pollster does not outvote a rare one', () => {
  const polls = [
    poll('x1', 'x', '2026-03-01', { a: 30, b: 20 }),
    poll('x2', 'x', '2026-03-01', { a: 30, b: 20 }),
    poll('x3', 'x', '2026-03-01', { a: 30, b: 20 }),
    poll('y1', 'y', '2026-03-01', { a: 20, b: 30 }),
  ];
  const avg = pollAverage(polls, ['a', 'b', OTHERS], { asOf: '2026-03-01' });
  assert.ok(avg);
  assert.equal(avg.polls, 4);
  assert.equal(avg.pollsters, 2);
  assert.ok(Math.abs((avg.parties.a?.share ?? 0) - 25) < 1e-9);
  assert.ok(Math.abs((avg.parties[OTHERS]?.share ?? 0) - 50) < 1e-9, 'others are the remainder');
  assert.ok((avg.parties.a?.margin ?? 0) > 5, 'the spread between pollsters widens the margin');
  assert.ok((avg.parties.a?.low ?? 0) < 25 && (avg.parties.a?.high ?? 0) > 25);
});

test('a party a poll does not name is averaged over the polls that do; polls without figures are ignored', () => {
  const polls = [
    poll('x1', 'x', '2026-03-01', { a: 30, c: 4 }),
    poll('y1', 'y', '2026-03-01', { a: 30 }),
    poll('z1', 'z', '2026-03-01', null),
  ];
  const avg = pollAverage(polls, ['a', 'c'], { asOf: '2026-03-10' });
  assert.equal(avg?.polls, 2);
  assert.equal(avg?.parties.c?.share, 4);
  assert.equal(avg?.parties.c?.polls, 1);
  assert.equal(pollAverage([poll('z1', 'z', '2026-03-01', null)], ['a'], { asOf: '2026-03-10' }), null);
});

test('a newer poll counts for more within one pollster', () => {
  const polls = [poll('x1', 'x', '2026-01-01', { a: 20 }), poll('x2', 'x', '2026-01-31', { a: 30 })];
  const avg = pollAverage(polls, ['a'], { asOf: '2026-01-31' });
  // weights 0.5 and 1
  assert.ok(Math.abs((avg?.parties.a?.share ?? 0) - (20 * 0.5 + 30) / 1.5) < 1e-9);
  assert.ok((avg?.parties.a?.margin ?? 0) > 2, 'one pollster: the sampling error alone, about 2.3 points at 1,000');
});

test('the series has one average per day a poll ended', () => {
  const polls = [poll('x1', 'x', '2026-01-01', { a: 20 }), poll('y1', 'y', '2026-01-05', { a: 30 }), poll('y0', 'y', '2026-01-05', null)];
  const s = averageSeries(polls, ['a']);
  assert.deepEqual(s.map((a) => a.asOf), ['2026-01-01', '2026-01-05']);
  assert.equal(s[0]?.parties.a?.share, 20);
});
