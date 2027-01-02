/**
 * The polls page's steps (site/apps/elections/lib/polls.js, owner decision O-C): the base
 * election's contests from extract rows, seats by poll group, the trend's series, the average of
 * the real polls (private, CIVGRAPH_POLLS_DIR: skipped, saying so, without it), and every fixed
 * sentence keyed for translation (R10).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { POLL_STRINGS, averageInput, byGroup, fillWords, latestDay, projectionContests, seatsWon, trendSeries } from '../../site/apps/elections/lib/polls.js';
import { OTHERS, averageSeries, pollAverage } from '@civgraph/core/poll-average.mjs';
import { pollsDir, readPolls } from '../../scripts/build/elections-app/polls-data.mjs';
import { loadLanguageStrings } from '../../scripts/i18n/bundles.mjs';

const dir = pollsDir();

test('the base contests: candidates by party id, seats from the seats won', () => {
  const contests = projectionContests([
    { area: 'A', party_id: 'x', votes: 5000, seats: 1 },
    { area: 'A', party_id: 'x', votes: 1000, seats: 0 },
    { area: 'A', party_id: null, votes: 2000, seats: 1 },
    { area: 'B', party_id: 'y', votes: null, seats: 0 },
  ]);
  assert.equal(contests.length, 1, 'a contest with no seats on record is left out');
  assert.equal(contests[0]?.seats, 2);
  assert.deepEqual(contests[0]?.candidates.map((c) => c.party), ['x', 'x', '@none']);
  assert.deepEqual([...seatsWon(contests)], [['x', 1], ['@none', 1]]);
  assert.deepEqual([...byGroup(seatsWon(contests), ['x', OTHERS])], [['x', 1], [OTHERS, 1]]);
});

test('the trend: a line per party and the polls as dots (none for others)', () => {
  const polls = [{ id: 'p', jurisdiction: 'j', pollster: 'a', client: null, fieldworkStart: null, fieldworkEnd: '2026-01-01', published: null, sample: 1000, method: null, figures: { x: 30, [OTHERS]: 70 }, figuresFrom: 'pollster-report', citations: [], foundVia: null, note: null }];
  const s = trendSeries(averageSeries(averageInput(polls), ['x', OTHERS]), polls, ['x', OTHERS]);
  assert.deepEqual(s[0], { key: 'x', line: [['2026-01-01', 30]], dots: [['2026-01-01', 30]] });
  assert.deepEqual(s[1]?.dots, []);
  assert.equal(latestDay(polls), '2026-01-01');
  assert.equal(fillWords('{a} of {b} {c}', { a: 1, b: 2 }), '1 of 2 {c}');
});

test('the average of the polls held: shares add to 100 and every interval holds its share',
  { skip: dir ? false : 'CIVGRAPH_POLLS_DIR is not set (or has no polls.json): the private polls are not averaged in this run' }, () => {
  const data = readPolls(/** @type {string} */ (dir)).polls;
  for (const [j, jur] of Object.entries(data.jurisdictions)) {
    const polls = data.polls.filter((/** @type {{ jurisdiction: string }} */ p) => p.jurisdiction === j);
    const asOf = latestDay(polls);
    assert.ok(asOf, j);
    const avg = pollAverage(averageInput(polls), /** @type {{ parties: string[] }} */ (jur).parties, { asOf: /** @type {string} */ (asOf) });
    assert.ok(avg, j);
    const sum = Object.values(avg.parties).reduce((s, a) => s + a.share, 0);
    assert.ok(Math.abs(sum - 100) < 1e-6, `${j}: ${sum}`);
    for (const [k, a] of Object.entries(avg.parties)) assert.ok(a.low <= a.share && a.share <= a.high && a.margin > 0, `${j} ${k}`);
  }
});

test('every fixed sentence of the polls page is keyed for translation in en.json (R10)', () => {
  const en = loadLanguageStrings('en').strings;
  const english = new Set(Object.values(en));
  for (const s of POLL_STRINGS) assert.ok(english.has(s), `not keyed: ${s}`);
});
