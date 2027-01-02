/**
 * Pure domain model for the Civgraph Performance Hillclimbing Leaderboard.
 *
 * Zero I/O, zero external dependencies, deterministic scoring and regression
 * evaluation across all 6 performance arenas. Shared by scripts/bench/hillclimb.mjs
 * and verified by tests/unit/perf-hillclimb.test.mjs (architecture rules R2, R11, R12).
 */

/** @typedef {'build-records' | 'check-ci' | 'browser-frontend' | 'edge-d1-r2' | 'gis-tiles' | 'disk-host'} PerfArenaId */
/** @typedef {'lower_is_better' | 'higher_is_better'} MetricDirection */
/** @typedef {'queued' | 'in-progress' | 'climbed' | 'saturated' | 'regression'} LeaderboardStatus */
/** @typedef {'improved' | 'unchanged' | 'regressed' | 'saturated'} MeasurementOutcome */

/**
 * @typedef {object} PerfArena
 * @property {PerfArenaId} id
 * @property {number} order
 * @property {string} name
 * @property {string} focus
 */

/**
 * @typedef {object} PerfProbe
 * @property {string} kind
 * @property {string} [path]
 * @property {readonly string[]} [paths]
 * @property {string} [dir]
 * @property {readonly string[]} [dirs]
 * @property {string} [suffix]
 * @property {string} [key]
 * @property {readonly string[]} [keys]
 * @property {string} [command]
 * @property {boolean} [normalizeEol]
 * @property {boolean} [fullOnly]
 */

/**
 * @typedef {object} LeaderboardItem
 * @property {string} id
 * @property {PerfArenaId} arena
 * @property {string} title
 * @property {string} metric
 * @property {string} unit
 * @property {MetricDirection} direction
 * @property {number} baseline
 * @property {number} current
 * @property {number} best
 * @property {number} target
 * @property {number} regressionTolerancePct
 * @property {number} impact
 * @property {number} frequency
 * @property {number} effort
 * @property {number} risk
 * @property {LeaderboardStatus} status
 * @property {string} nextAction
 * @property {string} [stageRef]
 * @property {string} [sourceNote]
 * @property {string} [lastMeasuredAt]
 * @property {PerfProbe} probe
 */

/**
 * @typedef {LeaderboardItem & { rank: number, priorityScore: number, baseScore: number, regressionPct: number, improvedVsBaselinePct: number, limit: number }} RankedLeaderboardItem
 */

/**
 * @typedef {object} LeaderboardConfig
 * @property {number} schemaVersion
 * @property {string} updatedAt
 * @property {string} [description]
 * @property {readonly LeaderboardItem[]} items
 */

/**
 * @typedef {object} MeasurementEvaluation
 * @property {LeaderboardItem} item
 * @property {MeasurementOutcome} outcome
 * @property {boolean} improved
 * @property {boolean} regressed
 * @property {boolean} saturated
 * @property {number} previousBest
 * @property {number} previousCurrent
 * @property {number} measuredValue
 * @property {number} deltaFromBest
 * @property {number} regressionPct
 * @property {number} improvedVsBaselinePct
 * @property {number} improvedVsPrevBestPct
 * @property {number} limit
 * @property {number} priorityScore
 */

/** @type {readonly PerfArena[]} */
export const ARENAS = Object.freeze([
  Object.freeze({
    id: 'build-records',
    order: 1,
    name: 'Build & Records Pipeline',
    focus: 'CPU, RAM, SQLite ingest, transforms, and temp disk during records & site builds',
  }),
  Object.freeze({
    id: 'check-ci',
    order: 2,
    name: 'Check & CI Velocity',
    focus: 'check:fast wall-time, strict linting, typechecking, and static scanners',
  }),
  Object.freeze({
    id: 'browser-frontend',
    order: 3,
    name: 'Browser & Frontend Lightness',
    focus: 'Cold load bytes, startup JSON parse cost, CSS/JS budgets, and paint speed',
  }),
  Object.freeze({
    id: 'edge-d1-r2',
    order: 4,
    name: 'Cloudflare Edge & D1/R2 Efficiency',
    focus: 'D1 query plan safety, Pages file budgets, and runtime i18n payload size',
  }),
  Object.freeze({
    id: 'gis-tiles',
    order: 5,
    name: 'GIS, Tiles & Spatial Assets',
    focus: 'PMTiles metadata JSON footprint and map/feature thumbnail asset efficiency',
  }),
  Object.freeze({
    id: 'disk-host',
    order: 6,
    name: 'Local Disk, Worktrees & Host Hygiene',
    focus: 'Active worktree proliferation, git object pack/loose churn, and snapshot disk use',
  }),
]);

/** @type {Readonly<Record<PerfArenaId, PerfArena>>} */
export const ARENA_BY_ID = Object.freeze(
  /** @type {Record<PerfArenaId, PerfArena>} */ (
    Object.fromEntries(ARENAS.map((arena) => [arena.id, arena]))
  ),
);

/** @type {readonly PerfArenaId[]} */
export const ARENA_IDS = Object.freeze(ARENAS.map((arena) => arena.id));

/** @type {readonly MetricDirection[]} */
export const METRIC_DIRECTIONS = Object.freeze(['lower_is_better', 'higher_is_better']);

/** @type {readonly LeaderboardStatus[]} */
export const LEADERBOARD_STATUSES = Object.freeze([
  'queued',
  'in-progress',
  'climbed',
  'saturated',
  'regression',
]);

/** Automatic priority boost applied to any item in `regression` status. */
export const REGRESSION_PRIORITY_BOOST = 1000;

/**
 * Round a finite number to 2 decimal places.
 * @param {number} value
 * @returns {number}
 */
export function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Compute the objective deterministic priority score for a leaderboard item:
 * `round((impact * frequency) / (effort * risk), 2)` plus `+1000` when `status === 'regression'`.
 * @param {Pick<LeaderboardItem, 'impact' | 'frequency' | 'effort' | 'risk' | 'status'>} item
 * @returns {number}
 */
export function computePriorityScore(item) {
  const { impact, frequency, effort, risk, status } = item;
  if (!Number.isFinite(impact) || impact <= 0) throw new RangeError(`invalid impact: ${impact}`);
  if (!Number.isFinite(frequency) || frequency <= 0) throw new RangeError(`invalid frequency: ${frequency}`);
  if (!Number.isFinite(effort) || effort <= 0) throw new RangeError(`invalid effort: ${effort}`);
  if (!Number.isFinite(risk) || risk <= 0) throw new RangeError(`invalid risk: ${risk}`);
  const base = round2((impact * frequency) / (effort * risk));
  return status === 'regression' ? round2(base + REGRESSION_PRIORITY_BOOST) : base;
}

/**
 * Compute the regression threshold beyond `best` allowed by `regressionTolerancePct`.
 * @param {number} best
 * @param {MetricDirection} direction
 * @param {number} regressionTolerancePct
 * @returns {number}
 */
export function regressionLimit(best, direction, regressionTolerancePct) {
  const factor = regressionTolerancePct / 100;
  return direction === 'lower_is_better'
    ? best * (1 + factor)
    : best * (1 - factor);
}

/**
 * Percentage improvement of `value` relative to `reference` (positive means better).
 * @param {number} reference
 * @param {number} value
 * @param {MetricDirection} direction
 * @returns {number}
 */
export function percentImprovement(reference, value, direction) {
  if (reference === value) return 0;
  if (reference === 0) {
    const better = direction === 'lower_is_better' ? value < 0 : value > 0;
    return better ? 100 : -100;
  }
  const diff = direction === 'lower_is_better' ? reference - value : value - reference;
  return round2((diff / Math.abs(reference)) * 100);
}

/**
 * Percentage regression of `value` worse than `best` (0 when not worse than `best`).
 * @param {number} best
 * @param {number} value
 * @param {MetricDirection} direction
 * @returns {number}
 */
export function percentRegression(best, value, direction) {
  const worse = direction === 'lower_is_better' ? value > best : value < best;
  if (!worse) return 0;
  if (best === 0) return round2(Math.abs(value) * 100);
  const diff = direction === 'lower_is_better' ? value - best : best - value;
  return round2((diff / Math.abs(best)) * 100);
}

/**
 * Evaluate a new live measurement against an item's `best`, `target`, and tolerance.
 * Pure: returns a new updated item alongside detailed evaluation metrics.
 *
 * @param {LeaderboardItem} item
 * @param {number} measuredValue
 * @param {string} [measuredAt]
 * @returns {MeasurementEvaluation}
 */
export function evaluateMeasurement(item, measuredValue, measuredAt) {
  if (!Number.isFinite(measuredValue)) {
    throw new RangeError(`measuredValue must be finite for ${item.id}: ${measuredValue}`);
  }
  const lower = item.direction === 'lower_is_better';
  const previousBest = item.best;
  const previousCurrent = item.current;
  const limit = regressionLimit(previousBest, item.direction, item.regressionTolerancePct);

  const improved = lower ? measuredValue < previousBest : measuredValue > previousBest;
  const regressed = lower
    ? measuredValue > limit + 1e-12
    : measuredValue < limit - 1e-12;
  const saturated = lower
    ? measuredValue <= item.target
    : measuredValue >= item.target;

  const nextBest = improved ? measuredValue : previousBest;
  const deltaFromBest = round2(measuredValue - previousBest);
  const regressionPct = regressed ? percentRegression(previousBest, measuredValue, item.direction) : 0;
  const improvedVsBaselinePct = percentImprovement(item.baseline, measuredValue, item.direction);
  const improvedVsPrevBestPct = percentImprovement(previousBest, measuredValue, item.direction);

  /** @type {LeaderboardStatus} */
  let nextStatus = item.status;
  /** @type {MeasurementOutcome} */
  let outcome = 'unchanged';

  if (regressed) {
    nextStatus = 'regression';
    outcome = 'regressed';
  } else if (saturated) {
    nextStatus = 'saturated';
    outcome = 'saturated';
  } else if (improved) {
    nextStatus = 'climbed';
    outcome = 'improved';
  } else if (item.status === 'regression') {
    const betterThanBaseline = lower ? nextBest < item.baseline : nextBest > item.baseline;
    nextStatus = betterThanBaseline ? 'climbed' : 'queued';
    outcome = 'unchanged';
  }

  /** @type {LeaderboardItem} */
  const nextItem = {
    ...item,
    current: measuredValue,
    best: nextBest,
    status: nextStatus,
    ...(measuredAt !== undefined ? { lastMeasuredAt: measuredAt } : {}),
  };

  const priorityScore = computePriorityScore(nextItem);

  return {
    item: nextItem,
    outcome,
    improved,
    regressed,
    saturated,
    previousBest,
    previousCurrent,
    measuredValue,
    deltaFromBest,
    regressionPct,
    improvedVsBaselinePct,
    improvedVsPrevBestPct,
    limit: round2(limit),
    priorityScore,
  };
}

/**
 * Sorting tier for leaderboard status:
 * 0 = regression (always pinned to top), 1 = active queue, 2 = climbed/saturated watchlist.
 * @param {LeaderboardStatus} status
 * @returns {number}
 */
function statusTier(status) {
  if (status === 'regression') return 0;
  if (status === 'queued' || status === 'in-progress') return 1;
  return 2;
}

/**
 * Sort leaderboard items cleanly:
 * 1. `regression` first by regression severity desc, then priority score desc
 * 2. active `queued` / `in-progress` next by priority score desc, then impact desc
 * 3. `climbed` / `saturated` last (tracked on the Regression Watchlist) by priority score desc
 *
 * @param {readonly LeaderboardItem[]} items
 * @returns {RankedLeaderboardItem[]}
 */
export function rankLeaderboard(items) {
  const enriched = items.map((item) => {
    const baseScore = computePriorityScore({ ...item, status: 'queued' });
    const priorityScore = computePriorityScore(item);
    const regPct = item.status === 'regression'
      ? percentRegression(item.best, item.current, item.direction)
      : 0;
    const improvedVsBaselinePct = percentImprovement(item.baseline, item.current, item.direction);
    const limit = round2(regressionLimit(item.best, item.direction, item.regressionTolerancePct));
    return {
      ...item,
      rank: 0,
      baseScore,
      priorityScore,
      regressionPct: regPct,
      improvedVsBaselinePct,
      limit,
    };
  });

  enriched.sort((a, b) => {
    const tierDiff = statusTier(a.status) - statusTier(b.status);
    if (tierDiff !== 0) return tierDiff;
    if (a.status === 'regression' && b.status === 'regression') {
      if (b.regressionPct !== a.regressionPct) return b.regressionPct - a.regressionPct;
    }
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    if (b.impact !== a.impact) return b.impact - a.impact;
    return a.id.localeCompare(b.id);
  });

  return enriched.map((item, idx) => ({ ...item, rank: idx + 1 }));
}

/**
 * Partition ranked items into alerts, active hillclimbing queue, and regression watchlist.
 * @param {readonly LeaderboardItem[]} items
 * @returns {{ ranked: RankedLeaderboardItem[], alerts: RankedLeaderboardItem[], queue: RankedLeaderboardItem[], watchlist: RankedLeaderboardItem[] }}
 */
export function partitionLeaderboard(items) {
  const ranked = rankLeaderboard(items);
  return {
    ranked,
    alerts: ranked.filter((item) => item.status === 'regression'),
    queue: ranked.filter((item) => item.status === 'queued' || item.status === 'in-progress'),
    watchlist: ranked.filter((item) => item.status === 'climbed' || item.status === 'saturated'),
  };
}

/**
 * Validate a LeaderboardConfig object structurally and numerically.
 * @param {unknown} raw
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateLeaderboardConfig(raw) {
  /** @type {string[]} */
  const errors = [];
  if (!raw || typeof raw !== 'object') {
    return { ok: false, errors: ['config must be an object'] };
  }
  const board = /** @type {Record<string, unknown>} */ (raw);
  if (board['schemaVersion'] !== 1) errors.push('schemaVersion must be 1');
  if (typeof board['updatedAt'] !== 'string' || !board['updatedAt'].trim()) {
    errors.push('updatedAt must be a non-empty ISO timestamp string');
  }
  if (!Array.isArray(board['items']) || board['items'].length === 0) {
    errors.push('items must be a non-empty array');
    return { ok: false, errors };
  }

  /** @type {Set<string>} */
  const seenIds = new Set();
  for (let i = 0; i < board['items'].length; i++) {
    const entry = /** @type {Record<string, unknown>} */ (board['items'][i]);
    const label = typeof entry?.['id'] === 'string' ? entry['id'] : `items[${i}]`;
    if (typeof entry?.['id'] !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(entry['id'])) {
      errors.push(`${label}: id must be kebab-case`);
    } else if (seenIds.has(entry['id'])) {
      errors.push(`${label}: duplicate id`);
    } else {
      seenIds.add(entry['id']);
    }
    if (!ARENA_IDS.includes(/** @type {PerfArenaId} */ (entry?.['arena']))) {
      errors.push(`${label}: unknown arena "${String(entry?.['arena'])}"`);
    }
    if (!METRIC_DIRECTIONS.includes(/** @type {MetricDirection} */ (entry?.['direction']))) {
      errors.push(`${label}: invalid direction "${String(entry?.['direction'])}"`);
    }
    if (!LEADERBOARD_STATUSES.includes(/** @type {LeaderboardStatus} */ (entry?.['status']))) {
      errors.push(`${label}: invalid status "${String(entry?.['status'])}"`);
    }
    for (const field of ['title', 'metric', 'unit', 'nextAction']) {
      if (typeof entry?.[field] !== 'string' || !String(entry[field]).trim()) {
        errors.push(`${label}: ${field} must be a non-empty string`);
      }
    }
    for (const field of ['baseline', 'current', 'best', 'target']) {
      if (typeof entry?.[field] !== 'number' || !Number.isFinite(entry[field])) {
        errors.push(`${label}: ${field} must be a finite number`);
      }
    }
    const tol = entry?.['regressionTolerancePct'];
    if (typeof tol !== 'number' || !Number.isFinite(tol) || tol < 0) {
      errors.push(`${label}: regressionTolerancePct must be a finite number >= 0`);
    }
    for (const field of ['impact', 'frequency', 'effort', 'risk']) {
      const n = entry?.[field];
      if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > 10) {
        errors.push(`${label}: ${field} must be in (0, 10]`);
      }
    }
    const probe = /** @type {Record<string, unknown> | undefined} */ (entry?.['probe']);
    if (!probe || typeof probe !== 'object' || typeof probe['kind'] !== 'string' || !probe['kind'].trim()) {
      errors.push(`${label}: probe.kind must be a non-empty string`);
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Group integer digits with commas without relying on locale APIs (R10).
 * @param {number} n
 * @returns {string}
 */
function groupThousands(n) {
  const neg = n < 0 ? '-' : '';
  const parts = String(Math.abs(n)).split('.');
  const intPart = (parts[0] ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return parts.length > 1 ? `${neg}${intPart}.${parts[1]}` : `${neg}${intPart}`;
}

/**
 * Format a metric value with its unit cleanly and deterministically (no locale literals).
 * @param {number} value
 * @param {string} unit
 * @returns {string}
 */
export function formatMetricValue(value, unit) {
  if (!Number.isFinite(value)) return 'n/a';
  if (unit === 'B') {
    const abs = Math.abs(value);
    if (abs >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(2)} MB`;
    if (abs >= 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${Math.round(value)} B`;
  }
  if (unit === 's') {
    return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)}s`;
  }
  if (unit === 'ms') {
    return `${groupThousands(Math.round(value))} ms`;
  }
  const formatted = Number.isInteger(value) ? groupThousands(value) : groupThousands(round2(value));
  return `${formatted} ${unit}`;
}

/**
 * Format a signed percentage delta (e.g. `+12.5%`, `-7.1%`, `0%`).
 * @param {number} pct
 * @returns {string}
 */
export function formatSignedPct(pct) {
  if (!Number.isFinite(pct) || pct === 0) return '0%';
  const rounded = round2(pct);
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
}

/**
 * Escape pipe characters for Markdown table cells.
 * @param {string} text
 * @returns {string}
 */
function escCell(text) {
  return String(text).replaceAll('|', '\\|').replace(/\r?\n/g, ' ');
}

/**
 * Render `docs/PERF-LEADERBOARD.md` from a LeaderboardConfig.
 * Includes the `> **Status:` banner required by `check:doc-status` within the first 14 lines.
 *
 * @param {LeaderboardConfig} board
 * @returns {string}
 */
export function renderLeaderboardMarkdown(board) {
  const { ranked, alerts, queue, watchlist } = partitionLeaderboard(board.items);
  const dateStamp = board.updatedAt.slice(0, 10);
  const lines = [
    '# Civgraph Performance Hillclimbing Leaderboard',
    '',
    `> **Status: current, ${dateStamp}.** Generated from \`config/perf-leaderboard.json\` by \`npm run perf:bench -- --record\`.`,
    '> Every metric is grounded in real measurements from this repository and continuously checked for regressions via `npm run perf:check`.',
    '',
    `Last updated: \`${board.updatedAt}\` | Tracked metrics: **${ranked.length}** across **${ARENAS.length}** arenas | Active regressions: **${alerts.length}** | Active queue: **${queue.length}** | Climbed/Guarded: **${watchlist.length}**`,
    '',
    '## 1. Active Regression Alerts',
    '',
  ];

  if (alerts.length === 0) {
    lines.push(
      '> [!TIP]',
      '> **0 active regressions.** Every guarded metric is at or better than its ratcheted `best` within tolerance.',
      '',
    );
  } else {
    lines.push(
      '> [!CAUTION]',
      `> **${alerts.length} ACTIVE PERFORMANCE REGRESSION${alerts.length === 1 ? '' : 'S'} DETECTED!** Regressed items receive a \`+${REGRESSION_PRIORITY_BOOST}\` priority boost and must be fixed before new hillclimbing work.`,
      '',
      '| Rank | ID | Arena | Current | Best | Ceiling | Regression | Score | Immediate Action |',
      '| ---: | :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- |',
    );
    for (const item of alerts) {
      const arena = ARENA_BY_ID[item.arena];
      lines.push(
        `| ${item.rank} | \`${item.id}\` | ${escCell(arena.name)} | ${formatMetricValue(item.current, item.unit)} | ${formatMetricValue(item.best, item.unit)} | ${formatMetricValue(item.limit, item.unit)} | +${item.regressionPct}% | **${item.priorityScore.toFixed(2)}** | ${escCell(item.nextAction)} |`,
      );
    }
    lines.push('');
  }

  lines.push(
    '## 2. Top-Ranked Hillclimbing Queue',
    '',
    'Sorted deterministically by `priorityScore = round((impact * frequency) / (effort * risk), 2)`. Attack #1, re-measure with `npm run perf:bench -- --record`, ratchet `best`, and advance.',
    '',
    '| Rank | ID | Arena | Metric | Baseline | Current | Best | Target | I/F/E/R | Score | Concrete Next Action |',
    '| ---: | :--- | :--- | :--- | ---: | ---: | ---: | ---: | :---: | ---: | :--- |',
  );

  for (const item of queue) {
    const arena = ARENA_BY_ID[item.arena];
    const ifer = `${item.impact}/${item.frequency}/${item.effort}/${item.risk}`;
    lines.push(
      `| ${item.rank} | \`${item.id}\` | A${arena.order} ${escCell(arena.name)} | ${escCell(item.metric)} | ${formatMetricValue(item.baseline, item.unit)} | ${formatMetricValue(item.current, item.unit)} | ${formatMetricValue(item.best, item.unit)} | ${formatMetricValue(item.target, item.unit)} | ${ifer} | **${item.priorityScore.toFixed(2)}** | ${escCell(item.nextAction)} |`,
    );
  }
  lines.push('');

  lines.push(
    '## 3. Regression Watchlist (Climbed & Guarded Metrics)',
    '',
    'Every previously optimised metric and budgeted Stage 1 (`w104`) / Stage 2 (`w105`) target is continuously guarded against rot. Any drift past `best * (1 + tolerance)` promotes the item to **Active Regression Alerts** and fails `npm run perf:check`.',
    '',
    '### Climbed & Saturated Metrics',
    '',
  );

  if (watchlist.length === 0) {
    lines.push('_No items in `climbed` or `saturated` status yet._', '');
  } else {
    lines.push(
      '| ID | Arena | Status | Baseline | Current | Best | Ceiling (Tol) | Target | vs Baseline | Next Step |',
      '| :--- | :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |',
    );
    for (const item of watchlist) {
      const arena = ARENA_BY_ID[item.arena];
      lines.push(
        `| \`${item.id}\` | A${arena.order} ${escCell(arena.name)} | \`${item.status}\` | ${formatMetricValue(item.baseline, item.unit)} | ${formatMetricValue(item.current, item.unit)} | ${formatMetricValue(item.best, item.unit)} | ${formatMetricValue(item.limit, item.unit)} (${item.regressionTolerancePct}%) | ${formatMetricValue(item.target, item.unit)} | ${formatSignedPct(item.improvedVsBaselinePct)} | ${escCell(item.nextAction)} |`,
      );
    }
    lines.push('');
  }

  const stageGuarded = ranked.filter((item) => Boolean(item.stageRef));
  if (stageGuarded.length > 0) {
    lines.push(
      '### Stage 1 (`w104`) & Stage 2 (`w105`) Ratchet Targets',
      '',
      '| ID | Stage | Status | Baseline | Current | Best | Ceiling (Tol) | Target |',
      '| :--- | :--- | :---: | ---: | ---: | ---: | ---: | ---: |',
    );
    for (const item of stageGuarded) {
      lines.push(
        `| \`${item.id}\` | ${escCell(item.stageRef ?? '')} | \`${item.status}\` | ${formatMetricValue(item.baseline, item.unit)} | ${formatMetricValue(item.current, item.unit)} | ${formatMetricValue(item.best, item.unit)} | ${formatMetricValue(item.limit, item.unit)} (${item.regressionTolerancePct}%) | ${formatMetricValue(item.target, item.unit)} |`,
      );
    }
    lines.push('');
  }

  lines.push(
    '## 4. 6-Arena Summary & Methodology',
    '',
    '| # | Arena | Focus | Total | Alerts | Queued | Climbed/Saturated | Top Item |',
    '| :---: | :--- | :--- | ---: | ---: | ---: | ---: | :--- |',
  );

  for (const arena of ARENAS) {
    const inArena = ranked.filter((item) => item.arena === arena.id);
    const arenaAlerts = inArena.filter((item) => item.status === 'regression').length;
    const arenaQueued = inArena.filter((item) => item.status === 'queued' || item.status === 'in-progress').length;
    const arenaWatch = inArena.filter((item) => item.status === 'climbed' || item.status === 'saturated').length;
    const top = inArena[0];
    const topLabel = top ? `\`${top.id}\` (${top.priorityScore.toFixed(2)})` : '—';
    lines.push(
      `| A${arena.order} | ${escCell(arena.name)} | ${escCell(arena.focus)} | ${inArena.length} | ${arenaAlerts} | ${arenaQueued} | ${arenaWatch} | ${topLabel} |`,
    );
  }

  lines.push(
    '',
    '### Scoring & Ratchet Rules',
    '',
    '- **Priority score:** `round((impact * frequency) / (effort * risk), 2)` with inputs in `(0, 10]`.',
    `- **Regression boost:** any item whose measured value exceeds \`best * (1 + regressionTolerancePct / 100)\` (for \`lower_is_better\`) is marked \`regression\` and receives \`+${REGRESSION_PRIORITY_BOOST}\`, pinning it to #1.`,
    '- **Ratchet:** every genuine improvement updates `best = current`, marks `climbed` (or `saturated` once `current <= target`), and tightens the regression ceiling automatically.',
    '',
    '### Commands',
    '',
    '- `npm run perf:leaderboard` — print the live ranked leaderboard and regression summary to stdout.',
    '- `npm run perf:bench` — run fast deterministic probes, log a snapshot to `tmp/bench/history.jsonl`, and report deltas/regressions.',
    '- `npm run perf:bench -- --record` — run probes, update `config/perf-leaderboard.json`, and regenerate `docs/PERF-LEADERBOARD.md`.',
    '- `npm run perf:bench -- --full` (or `--only <id,...>`) — also run opt-in timed build probes.',
    '- `npm run perf:check` — fast non-mutating regression gate; exits non-zero if any guarded metric regresses.',
    '',
  );

  return lines.join('\n');
}
