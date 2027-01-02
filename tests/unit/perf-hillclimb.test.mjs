/**
 * Unit tests for the Civgraph Performance Hillclimbing Leaderboard model,
 * Markdown renderer, and committed config/perf-leaderboard.json schema.
 *
 *   node --test tests/unit/perf-hillclimb.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ARENA_IDS,
  REGRESSION_PRIORITY_BOOST,
  computePriorityScore,
  evaluateMeasurement,
  formatMetricValue,
  partitionLeaderboard,
  rankLeaderboard,
  renderLeaderboardMarkdown,
  validateLeaderboardConfig,
} from '@civgraph/core/perf-leaderboard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONFIG_PATH = path.join(ROOT, 'config', 'perf-leaderboard.json');

/** @param {Partial<import('@civgraph/core/perf-leaderboard.mjs').LeaderboardItem>} [overrides] */
function makeItem(overrides = {}) {
  return /** @type {import('@civgraph/core/perf-leaderboard.mjs').LeaderboardItem} */ ({
    id: 'sample-metric',
    arena: 'browser-frontend',
    title: 'Sample metric',
    metric: 'bytes',
    unit: 'B',
    direction: 'lower_is_better',
    baseline: 1000,
    current: 1000,
    best: 1000,
    target: 500,
    regressionTolerancePct: 5,
    impact: 8,
    frequency: 10,
    effort: 2,
    risk: 2,
    status: 'queued',
    nextAction: 'Trim payload',
    probe: { kind: 'file-bytes', path: 'build/main.css' },
    ...overrides,
  });
}

test('computePriorityScore uses (impact * frequency) / (effort * risk) rounded to 2 decimals + regression boost', () => {
  const normal = makeItem({ impact: 10, frequency: 10, effort: 3, risk: 2, status: 'queued' });
  assert.equal(computePriorityScore(normal), 16.67);

  const regressed = makeItem({ impact: 10, frequency: 10, effort: 3, risk: 2, status: 'regression' });
  assert.equal(computePriorityScore(regressed), 16.67 + REGRESSION_PRIORITY_BOOST);

  assert.throws(() => computePriorityScore(makeItem({ effort: 0 })), RangeError);
  assert.throws(() => computePriorityScore(makeItem({ risk: -1 })), RangeError);
});

test('evaluateMeasurement ratchets best on improvement and computes baseline/prev-best percentages', () => {
  const item = makeItem({ baseline: 1000, current: 900, best: 900, target: 500, status: 'climbed' });
  const ev = evaluateMeasurement(item, 720, '2027-01-02T02:00:00.000Z');

  assert.equal(ev.outcome, 'improved');
  assert.equal(ev.improved, true);
  assert.equal(ev.regressed, false);
  assert.equal(ev.saturated, false);
  assert.equal(ev.item.best, 720);
  assert.equal(ev.item.current, 720);
  assert.equal(ev.item.status, 'climbed');
  assert.equal(ev.improvedVsBaselinePct, 28);
  assert.equal(ev.improvedVsPrevBestPct, 20);
  // original item was not mutated
  assert.equal(item.best, 900);
});

test('evaluateMeasurement allows noise within tolerance without regressing or changing best', () => {
  const item = makeItem({ baseline: 1000, current: 800, best: 800, target: 500, regressionTolerancePct: 5, status: 'climbed' });
  // 800 * 1.05 = 840
  const ev = evaluateMeasurement(item, 840);
  assert.equal(ev.outcome, 'unchanged');
  assert.equal(ev.regressed, false);
  assert.equal(ev.improved, false);
  assert.equal(ev.item.best, 800);
  assert.equal(ev.item.current, 840);
  assert.equal(ev.item.status, 'climbed');
});

test('evaluateMeasurement triggers regression beyond tolerance and calculates exact regressionPct & delta', () => {
  const item = makeItem({ baseline: 1000, current: 800, best: 800, target: 500, regressionTolerancePct: 5, status: 'climbed' });
  const ev = evaluateMeasurement(item, 880);

  assert.equal(ev.outcome, 'regressed');
  assert.equal(ev.regressed, true);
  assert.equal(ev.item.status, 'regression');
  assert.equal(ev.item.best, 800);
  assert.equal(ev.item.current, 880);
  assert.equal(ev.deltaFromBest, 80);
  assert.equal(ev.regressionPct, 10);
  assert.ok(ev.priorityScore > REGRESSION_PRIORITY_BOOST);
});

test('evaluateMeasurement marks saturated when target is reached and supports higher_is_better', () => {
  const lower = makeItem({ baseline: 1000, current: 600, best: 600, target: 500 });
  const sat = evaluateMeasurement(lower, 480);
  assert.equal(sat.outcome, 'saturated');
  assert.equal(sat.saturated, true);
  assert.equal(sat.item.status, 'saturated');
  assert.equal(sat.item.best, 480);

  const higher = makeItem({
    direction: 'higher_is_better',
    baseline: 50,
    current: 70,
    best: 70,
    target: 95,
    regressionTolerancePct: 5,
    status: 'climbed',
  });
  const up = evaluateMeasurement(higher, 84);
  assert.equal(up.outcome, 'improved');
  assert.equal(up.item.best, 84);
  assert.equal(up.improvedVsPrevBestPct, 20);

  const drop = evaluateMeasurement(higher, 60);
  assert.equal(drop.outcome, 'regressed');
  assert.equal(drop.regressed, true);
  assert.equal(drop.item.status, 'regression');
  assert.equal(drop.regressionPct, 14.29);
});

test('evaluateMeasurement recovers a previously regressed item once back within tolerance', () => {
  const regressed = makeItem({ baseline: 1000, current: 950, best: 800, target: 500, regressionTolerancePct: 5, status: 'regression' });
  const recovered = evaluateMeasurement(regressed, 820);
  assert.equal(recovered.regressed, false);
  assert.equal(recovered.item.status, 'climbed');
});

test('rankLeaderboard pins regressions first by severity, then queued/in-progress by score, then climbed/saturated', () => {
  const items = [
    makeItem({ id: 'climbed-high', status: 'climbed', impact: 10, frequency: 10, effort: 1, risk: 1 }),
    makeItem({ id: 'queued-low', status: 'queued', impact: 4, frequency: 4, effort: 2, risk: 2 }),
    makeItem({ id: 'queued-high', status: 'queued', impact: 10, frequency: 10, effort: 1, risk: 1 }),
    makeItem({ id: 'reg-mild', status: 'regression', best: 100, current: 112, impact: 10, frequency: 10, effort: 1, risk: 1 }),
    makeItem({ id: 'reg-severe', status: 'regression', best: 100, current: 140, impact: 2, frequency: 2, effort: 5, risk: 5 }),
    makeItem({ id: 'saturated-ok', status: 'saturated', impact: 9, frequency: 9, effort: 1, risk: 1 }),
  ];

  const ranked = rankLeaderboard(items);
  assert.deepEqual(
    ranked.map((i) => i.id),
    ['reg-severe', 'reg-mild', 'queued-high', 'queued-low', 'climbed-high', 'saturated-ok'],
  );
  assert.deepEqual(ranked.map((i) => i.rank), [1, 2, 3, 4, 5, 6]);

  const parts = partitionLeaderboard(items);
  assert.equal(parts.alerts.length, 2);
  assert.equal(parts.queue.length, 2);
  assert.equal(parts.watchlist.length, 2);
});

test('renderLeaderboardMarkdown includes doc-status banner, all 4 sections, and red alert banner on regression', () => {
  const cleanBoard = {
    schemaVersion: 1,
    updatedAt: '2027-01-02T01:30:00.000Z',
    items: [
      makeItem({ id: 'q-one', status: 'queued', stageRef: 'Stage 1 w104' }),
      makeItem({ id: 'w-one', status: 'climbed', baseline: 1200, current: 900, best: 900 }),
    ],
  };
  const cleanMd = renderLeaderboardMarkdown(cleanBoard);
  const headLines = cleanMd.split('\n').slice(0, 14);
  assert.ok(headLines.some((line) => /^>\s*\*\*Status:/.test(line)), 'doc-status banner within first 14 lines');
  assert.match(cleanMd, /## 1\. Active Regression Alerts/);
  assert.match(cleanMd, /0 active regressions/);
  assert.match(cleanMd, /## 2\. Top-Ranked Hillclimbing Queue/);
  assert.match(cleanMd, /## 3\. Regression Watchlist/);
  assert.match(cleanMd, /## 4\. 6-Arena Summary & Methodology/);
  assert.match(cleanMd, /npm run perf:check/);

  const alertBoard = {
    ...cleanBoard,
    items: [
      ...cleanBoard.items,
      makeItem({ id: 'reg-alert', status: 'regression', best: 100, current: 130 }),
    ],
  };
  const alertMd = renderLeaderboardMarkdown(alertBoard);
  assert.match(alertMd, /\[!CAUTION\]/);
  assert.match(alertMd, /1 ACTIVE PERFORMANCE REGRESSION/);
  assert.match(alertMd, /`reg-alert`/);
});

test('formatMetricValue formats bytes, seconds, ms, and counts cleanly', () => {
  assert.equal(formatMetricValue(699, 'B'), '699 B');
  assert.equal(formatMetricValue(37760, 'B'), '36.9 KB');
  assert.equal(formatMetricValue(4683260, 'B'), '4.47 MB');
  assert.equal(formatMetricValue(192.1, 's'), '192.1s');
  assert.equal(formatMetricValue(6.59, 's'), '6.59s');
  assert.equal(formatMetricValue(6181, 'files'), '6,181 files');
});

test('committed config/perf-leaderboard.json is valid and spans all 6 performance arenas', () => {
  const raw = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
  const result = validateLeaderboardConfig(raw);
  assert.equal(result.ok, true, `config validation errors: ${result.errors.join('; ')}`);
  assert.ok(raw.items.length >= 22, `expected at least 22 items, got ${raw.items.length}`);

  const arenasPresent = new Set(raw.items.map((/** @type {{ arena: string }} */ i) => i.arena));
  for (const arenaId of ARENA_IDS) {
    assert.ok(arenasPresent.has(arenaId), `missing arena ${arenaId} in config/perf-leaderboard.json`);
  }
});
