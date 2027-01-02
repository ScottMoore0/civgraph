#!/usr/bin/env node
// @ts-check
/**
 * Civgraph Performance Hillclimbing Leaderboard CLI.
 *
 * Commands:
 *   node scripts/bench/hillclimb.mjs leaderboard
 *   node scripts/bench/hillclimb.mjs bench [--record] [--full] [--only id1,id2] [--json]
 *   node scripts/bench/hillclimb.mjs check [--only id1,id2]
 *
 * Wired in package.json as:
 *   npm run perf:leaderboard
 *   npm run perf:bench
 *   npm run perf:check
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT, recordPaths } from '@civgraph/config/node';
import {
  ARENA_BY_ID,
  ARENAS,
  evaluateMeasurement,
  formatMetricValue,
  formatSignedPct,
  partitionLeaderboard,
  renderLeaderboardMarkdown,
  round2,
  validateLeaderboardConfig,
} from '@civgraph/core/perf-leaderboard.mjs';

/** @typedef {import('@civgraph/core/perf-leaderboard.mjs').LeaderboardConfig} LeaderboardConfig */
/** @typedef {import('@civgraph/core/perf-leaderboard.mjs').LeaderboardItem} LeaderboardItem */
/** @typedef {import('@civgraph/core/perf-leaderboard.mjs').MeasurementEvaluation} MeasurementEvaluation */

/** @typedef {{ ok: true, value: number, detail: string } | { ok: false, skipped: true, reason: string }} ProbeResult */

export const CONFIG_REL_PATH = 'config/perf-leaderboard.json';
export const DOC_REL_PATH = 'docs/PERF-LEADERBOARD.md';
export const HISTORY_REL_PATH = 'tmp/bench/history.jsonl';

/**
 * Resolve a repository-relative path safely under `root`.
 * @param {string} root
 * @param {string} relPath
 * @returns {string}
 */
function resolveRepoFile(root, relPath) {
  return path.join(root, ...relPath.split('/'));
}

/**
 * Sum file bytes recursively under `dir`.
 * @param {string} dir
 * @returns {{ files: number, bytes: number }}
 */
function walkBytes(dir) {
  let files = 0;
  let bytes = 0;
  if (!existsSync(dir)) return { files, bytes };
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        files += 1;
        bytes += statSync(full).size;
      }
    }
  }
  return { files, bytes };
}

/**
 * Count SQL full-scan risk patterns across `.js` query files in `dir`.
 * @param {string} dir
 * @returns {{ total: number, files: number, detail: string }}
 */
export function scanApiSqlRisk(dir) {
  if (!existsSync(dir)) return { total: 0, files: 0, detail: 'missing directory' };
  let files = 0;
  let leadingWildcard = 0;
  let selectStar = 0;
  let lowerWhere = 0;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.js') && !name.endsWith('.mjs')) continue;
    files += 1;
    const text = readFileSync(path.join(dir, name), 'utf8');
    leadingWildcard += (text.match(/LIKE\s+['"]%|LIKE\s+['"]%['"]\s*\|\||GLOB\s+['"]\*/gi) ?? []).length;
    selectStar += (text.match(/\bSELECT\s+\*/gi) ?? []).length;
    lowerWhere += (text.match(/\bWHERE\b[\s\S]{0,200}\bLOWER\s*\(/gi) ?? []).length;
  }
  const total = leadingWildcard + selectStar + lowerWhere;
  return {
    total,
    files,
    detail: `${files} files (leadingWildcard=${leadingWildcard}, selectStar=${selectStar}, lowerWhere=${lowerWhere})`,
  };
}

/**
 * Load JSON from disk if present, returning null when absent or unreadable.
 * @param {string} absPath
 * @returns {Record<string, unknown> | null}
 */
function readJsonIfExists(absPath) {
  if (!existsSync(absPath)) return null;
  return /** @type {Record<string, unknown>} */ (JSON.parse(readFileSync(absPath, 'utf8')));
}

/**
 * Run a single item's probe inside `root`.
 * Never touches external drives; skips cleanly when optional gitignored artefacts are absent.
 *
 * @param {LeaderboardItem} item
 * @param {{ root?: string, full?: boolean, explicitOnly?: boolean }} [options]
 * @returns {ProbeResult}
 */
export function runProbe(item, options = {}) {
  const root = options.root ?? REPO_ROOT;
  const full = Boolean(options.full);
  const explicitOnly = Boolean(options.explicitOnly);
  const probe = item.probe;

  if (probe.fullOnly && !full && !explicitOnly) {
    return { ok: false, skipped: true, reason: 'opt-in timed probe (pass --full or --only)' };
  }

  if (probe.kind === 'file-bytes') {
    if (!probe.path) return { ok: false, skipped: true, reason: 'missing probe.path' };
    const abs = resolveRepoFile(root, probe.path);
    if (!existsSync(abs)) return { ok: false, skipped: true, reason: `absent built asset: ${probe.path}` };
    const bytes = probe.normalizeEol
      ? Buffer.byteLength(readFileSync(abs, 'utf8').replace(/\r\n/g, '\n'), 'utf8')
      : statSync(abs).size;
    return { ok: true, value: bytes, detail: probe.path };
  }

  if (probe.kind === 'files-bytes-sum') {
    const paths = probe.paths ?? [];
    if (paths.length === 0) return { ok: false, skipped: true, reason: 'empty probe.paths' };
    let total = 0;
    for (const rel of paths) {
      const abs = resolveRepoFile(root, rel);
      if (!existsSync(abs)) return { ok: false, skipped: true, reason: `absent built asset: ${rel}` };
      total += statSync(abs).size;
    }
    return { ok: true, value: total, detail: paths.join(' + ') };
  }

  if (probe.kind === 'largest-file-bytes') {
    if (!probe.dir) return { ok: false, skipped: true, reason: 'missing probe.dir' };
    const absDir = resolveRepoFile(root, probe.dir);
    if (!existsSync(absDir)) return { ok: false, skipped: true, reason: `absent built dir: ${probe.dir}` };
    const suffix = probe.suffix ?? '';
    let maxBytes = 0;
    let maxName = '';
    for (const entry of readdirSync(absDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (suffix && !entry.name.endsWith(suffix)) continue;
      const size = statSync(path.join(absDir, entry.name)).size;
      if (size > maxBytes) {
        maxBytes = size;
        maxName = entry.name;
      }
    }
    if (!maxName) return { ok: false, skipped: true, reason: `no matching files in ${probe.dir}` };
    return { ok: true, value: maxBytes, detail: `${probe.dir}/${maxName}` };
  }

  if (probe.kind === 'dir-bytes-sum') {
    const dirs = probe.dirs ?? [];
    if (dirs.length === 0) return { ok: false, skipped: true, reason: 'empty probe.dirs' };
    let totalBytes = 0;
    let totalFiles = 0;
    for (const rel of dirs) {
      const abs = resolveRepoFile(root, rel);
      if (!existsSync(abs)) return { ok: false, skipped: true, reason: `absent dir: ${rel}` };
      const stats = walkBytes(abs);
      totalBytes += stats.bytes;
      totalFiles += stats.files;
    }
    return { ok: true, value: totalBytes, detail: `${totalFiles} files across ${dirs.join(' + ')}` };
  }

  if (probe.kind === 'api-sql-scan-risk') {
    const relDir = probe.dir ?? 'packages/api/src/queries';
    const absDir = resolveRepoFile(root, relDir);
    if (!existsSync(absDir)) return { ok: false, skipped: true, reason: `absent dir: ${relDir}` };
    const res = scanApiSqlRisk(absDir);
    return { ok: true, value: res.total, detail: res.detail };
  }

  if (probe.kind === 'pages-dist-file-count') {
    const siteScript = resolveRepoFile(root, 'scripts/build/site.mjs');
    if (!existsSync(siteScript)) return { ok: false, skipped: true, reason: 'missing scripts/build/site.mjs' };
    const stdout = execFileSync(process.execPath, [siteScript, '--check'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 1 << 24,
    });
    const match = stdout.match(/Pages output \(dist\/\):\s*(\d+)\//);
    if (!match || !match[1]) {
      return { ok: false, skipped: true, reason: 'could not parse site.mjs --check output' };
    }
    return { ok: true, value: Number(match[1]), detail: 'scripts/build/site.mjs --check' };
  }

  if (probe.kind === 'git-worktree-count') {
    const stdout = execFileSync('git', ['worktree', 'list', '--porcelain'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 1 << 20,
    });
    const count = stdout.split(/\r?\n/).filter((line) => line.startsWith('worktree ')).length;
    return { ok: true, value: count, detail: 'git worktree list --porcelain' };
  }

  if (probe.kind === 'git-tracked-files') {
    const stdout = execFileSync('git', ['ls-files', '-z'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 1 << 26,
    });
    const count = stdout.split('\0').filter(Boolean).length;
    return { ok: true, value: count, detail: 'git ls-files' };
  }

  if (probe.kind === 'records-transform' || probe.kind === 'records-transform-sum') {
    const buildDir = recordPaths().BUILD_DIR;
    const transformsPath = buildDir ? path.join(buildDir, 'transforms.json') : null;
    const data = transformsPath ? readJsonIfExists(transformsPath) : null;
    const timings = /** @type {Record<string, unknown> | undefined} */ (data?.['timings']);
    if (!timings || typeof timings !== 'object') {
      return { ok: false, skipped: true, reason: 'local records transforms telemetry absent' };
    }
    const keys = probe.kind === 'records-transform'
      ? (probe.key ? [probe.key] : [])
      : (probe.keys ?? []);
    if (keys.length === 0) return { ok: false, skipped: true, reason: 'missing transform key(s)' };
    let totalMs = 0;
    for (const k of keys) {
      const ms = timings[k];
      if (typeof ms !== 'number' || !Number.isFinite(ms)) {
        return { ok: false, skipped: true, reason: `transform timing key missing: ${k}` };
      }
      totalMs += ms;
    }
    return { ok: true, value: round2(totalMs / 1000), detail: `transforms.json (${keys.join(' + ')})` };
  }

  if (probe.kind === 'check-timing' || probe.kind === 'check-timing-sum') {
    const timingsPath = resolveRepoFile(root, 'tmp/check-timings.json');
    const timings = readJsonIfExists(timingsPath);
    if (!timings) {
      return { ok: false, skipped: true, reason: 'local tmp/check-timings.json telemetry absent' };
    }
    const keys = probe.kind === 'check-timing'
      ? (probe.key ? [probe.key] : [])
      : (probe.keys ?? []);
    if (keys.length === 0) return { ok: false, skipped: true, reason: 'missing check timing key(s)' };
    let totalSec = 0;
    for (const k of keys) {
      const sec = timings[k];
      if (typeof sec !== 'number' || !Number.isFinite(sec)) {
        return { ok: false, skipped: true, reason: `check timing key missing: ${k}` };
      }
      totalSec += sec;
    }
    return { ok: true, value: round2(totalSec), detail: `tmp/check-timings.json (${keys.join(' + ')})` };
  }

  if (probe.kind === 'command-time') {
    if (!probe.command) return { ok: false, skipped: true, reason: 'missing probe.command' };
    const parts = probe.command.trim().split(/\s+/);
    const bin = parts[0];
    if (!bin) return { ok: false, skipped: true, reason: 'empty probe.command' };
    const cmdArgs = parts.slice(1);
    const resolvedBin = bin === 'npm'
      ? (process.platform === 'win32' ? 'npm.cmd' : 'npm')
      : (bin === 'node' ? process.execPath : bin);
    const start = performance.now();
    execFileSync(resolvedBin, cmdArgs, {
      cwd: root,
      stdio: 'ignore',
      shell: process.platform === 'win32' && bin === 'npm',
    });
    const elapsedSec = round2((performance.now() - start) / 1000);
    return { ok: true, value: elapsedSec, detail: `timed \`${probe.command}\`` };
  }

  return { ok: false, skipped: true, reason: `unknown probe kind: ${probe.kind}` };
}

/**
 * Load and validate `config/perf-leaderboard.json`.
 * @param {string} [root]
 * @returns {LeaderboardConfig}
 */
export function loadLeaderboard(root = REPO_ROOT) {
  const abs = resolveRepoFile(root, CONFIG_REL_PATH);
  const raw = JSON.parse(readFileSync(abs, 'utf8'));
  const check = validateLeaderboardConfig(raw);
  if (!check.ok) {
    throw new Error(`invalid ${CONFIG_REL_PATH}:\n  - ${check.errors.join('\n  - ')}`);
  }
  return /** @type {LeaderboardConfig} */ (raw);
}

/**
 * Print the formatted live leaderboard to stdout.
 * @param {LeaderboardConfig} board
 */
function printLeaderboard(board) {
  const { ranked, alerts, queue, watchlist } = partitionLeaderboard(board.items);
  console.log('Civgraph Performance Hillclimbing Leaderboard');
  console.log(`Updated: ${board.updatedAt} | Total: ${ranked.length} | Alerts: ${alerts.length} | Queue: ${queue.length} | Watchlist: ${watchlist.length}`);
  console.log('');

  if (alerts.length > 0) {
    console.log('ACTIVE REGRESSION ALERTS (+1000 priority boost):');
    for (const item of alerts) {
      console.log(
        `  #${String(item.rank).padStart(2)} [REGRESSION +${item.regressionPct}%] ${item.id.padEnd(32)} `
        + `cur=${formatMetricValue(item.current, item.unit)} best=${formatMetricValue(item.best, item.unit)} `
        + `ceil=${formatMetricValue(item.limit, item.unit)} score=${item.priorityScore.toFixed(2)}`,
      );
    }
    console.log('');
  } else {
    console.log('ACTIVE REGRESSION ALERTS: 0 (all guarded metrics within tolerance)');
    console.log('');
  }

  console.log('TOP-RANKED HILLCLIMBING QUEUE:');
  console.log('Rank  ID                               Arena  Current      Best         Target       Score   Next Action');
  for (const item of queue) {
    const arena = ARENA_BY_ID[item.arena];
    console.log(
      `${String(item.rank).padStart(4)}  ${item.id.padEnd(32)} A${String(arena.order).padEnd(5)} `
      + `${formatMetricValue(item.current, item.unit).padEnd(12)} `
      + `${formatMetricValue(item.best, item.unit).padEnd(12)} `
      + `${formatMetricValue(item.target, item.unit).padEnd(12)} `
      + `${item.priorityScore.toFixed(2).padStart(6)}  ${item.nextAction}`,
    );
  }
  console.log('');

  console.log('REGRESSION WATCHLIST (CLIMBED / SATURATED):');
  for (const item of watchlist) {
    const arena = ARENA_BY_ID[item.arena];
    console.log(
      `  [${item.status.padEnd(9)}] ${item.id.padEnd(30)} A${arena.order} `
      + `cur=${formatMetricValue(item.current, item.unit).padEnd(10)} `
      + `best=${formatMetricValue(item.best, item.unit).padEnd(10)} `
      + `ceil=${formatMetricValue(item.limit, item.unit).padEnd(10)} `
      + `vs-base=${formatSignedPct(item.improvedVsBaselinePct)}`,
    );
  }
  console.log('');

  console.log('6-ARENA SUMMARY:');
  for (const arena of ARENAS) {
    const inArena = ranked.filter((item) => item.arena === arena.id);
    const regCount = inArena.filter((item) => item.status === 'regression').length;
    const qCount = inArena.filter((item) => item.status === 'queued' || item.status === 'in-progress').length;
    const wCount = inArena.filter((item) => item.status === 'climbed' || item.status === 'saturated').length;
    console.log(`  A${arena.order} ${arena.name.padEnd(38)} total=${String(inArena.length).padStart(2)} alerts=${regCount} queued=${String(qCount).padStart(2)} guarded=${wCount}`);
  }
}

/**
 * Parse `--only id1,id2` into a Set (or null if absent).
 * @param {string[]} args
 * @returns {Set<string> | null}
 */
function parseOnly(args) {
  const idx = args.indexOf('--only');
  if (idx < 0) return null;
  const raw = args[idx + 1] ?? '';
  const ids = raw.split(',').map((s) => s.trim()).filter(Boolean);
  return ids.length > 0 ? new Set(ids) : null;
}

/**
 * Run probes across selected items, optionally logging history and recording updates.
 * @param {{ mode: 'bench' | 'check', record: boolean, full: boolean, json: boolean, only: Set<string> | null, root?: string }} opts
 * @returns {number} exit code (0 = clean, 1 = regression or error)
 */
export function runEvaluation(opts) {
  const root = opts.root ?? REPO_ROOT;
  const board = loadLeaderboard(root);
  const nowIso = new Date().toISOString();

  /** @type {LeaderboardItem[]} */
  const nextItems = [];
  /** @type {Array<{ id: string, status: string, value?: number, best: number, limit?: number, regressionPct?: number, improvedVsBaselinePct?: number, detail?: string, reason?: string }>} */
  const records = [];
  let measuredCount = 0;
  let skippedCount = 0;
  let improvedCount = 0;
  let regressionCount = 0;

  for (const item of board.items) {
    const selected = !opts.only || opts.only.has(item.id);
    if (!selected) {
      nextItems.push(item);
      continue;
    }

    const res = runProbe(item, {
      root,
      full: opts.full,
      explicitOnly: Boolean(opts.only && opts.only.has(item.id)),
    });

    if (!res.ok) {
      skippedCount += 1;
      nextItems.push(item);
      records.push({ id: item.id, status: 'SKIPPED', best: item.best, reason: res.reason });
      continue;
    }

    measuredCount += 1;
    const ev = evaluateMeasurement(item, res.value, nowIso);
    nextItems.push(ev.item);

    if (ev.regressed) regressionCount += 1;
    if (ev.improved) improvedCount += 1;

    const label = ev.regressed
      ? 'REGRESSION'
      : (ev.improved ? 'IMPROVED' : (ev.saturated ? 'SATURATED' : 'OK'));

    records.push({
      id: item.id,
      status: label,
      value: ev.measuredValue,
      best: ev.item.best,
      limit: ev.limit,
      regressionPct: ev.regressionPct,
      improvedVsBaselinePct: ev.improvedVsBaselinePct,
      detail: res.detail,
    });
  }

  if (opts.mode === 'bench') {
    const historyPath = resolveRepoFile(root, HISTORY_REL_PATH);
    mkdirSync(path.dirname(historyPath), { recursive: true });
    const snapshot = {
      timestamp: nowIso,
      mode: opts.record ? 'bench:record' : 'bench',
      measured: measuredCount,
      skipped: skippedCount,
      improved: improvedCount,
      regressions: regressionCount,
      results: records.filter((r) => r.status !== 'SKIPPED'),
    };
    appendFileSync(historyPath, `${JSON.stringify(snapshot)}\n`, 'utf8');
  }

  if (opts.mode === 'bench' && opts.record) {
    /** @type {LeaderboardConfig} */
    const updatedBoard = {
      ...board,
      updatedAt: nowIso,
      items: nextItems,
    };
    writeFileSync(resolveRepoFile(root, CONFIG_REL_PATH), `${JSON.stringify(updatedBoard, null, 2)}\n`, 'utf8');
    writeFileSync(resolveRepoFile(root, DOC_REL_PATH), renderLeaderboardMarkdown(updatedBoard), 'utf8');
  }

  if (opts.json) {
    console.log(JSON.stringify({
      timestamp: nowIso,
      mode: opts.mode,
      measured: measuredCount,
      skipped: skippedCount,
      improved: improvedCount,
      regressions: regressionCount,
      results: records,
    }, null, 2));
  } else {
    const heading = opts.mode === 'check'
      ? 'Civgraph Performance Regression Check (perf:check)'
      : `Civgraph Performance Benchmark (${opts.record ? 'recorded' : 'dry-run'})`;
    console.log(heading);
    for (const r of records) {
      const item = board.items.find((i) => i.id === r.id);
      const unit = item?.unit ?? '';
      if (r.status === 'SKIPPED') {
        console.log(`  [SKIP      ] ${r.id.padEnd(32)} ${r.reason ?? ''}`);
      } else if (r.status === 'REGRESSION') {
        console.log(
          `  [REGRESSION] ${r.id.padEnd(32)} cur=${formatMetricValue(r.value ?? 0, unit)} > ceil=${formatMetricValue(r.limit ?? 0, unit)} `
          + `(best=${formatMetricValue(r.best, unit)}, +${r.regressionPct ?? 0}%)`,
        );
      } else {
        console.log(
          `  [${r.status.padEnd(10)}] ${r.id.padEnd(32)} cur=${formatMetricValue(r.value ?? 0, unit).padEnd(12)} `
          + `best=${formatMetricValue(r.best, unit).padEnd(12)} ceil=${formatMetricValue(r.limit ?? 0, unit).padEnd(12)} (${r.detail ?? ''})`,
        );
      }
    }
    console.log('');
    console.log(
      `${regressionCount === 0 ? 'PASS' : 'FAIL'}: measured=${measuredCount}, skipped=${skippedCount}, improved=${improvedCount}, regressions=${regressionCount}`,
    );
    if (opts.mode === 'bench') {
      console.log(`History logged to ${HISTORY_REL_PATH}`);
      if (opts.record) {
        console.log(`Updated ${CONFIG_REL_PATH} and regenerated ${DOC_REL_PATH}`);
      }
    }
  }

  return regressionCount > 0 ? 1 : 0;
}

function main() {
  const args = process.argv.slice(2);
  const sub = args[0] ?? 'leaderboard';
  const rest = args.slice(1);
  const only = parseOnly(rest);

  if (sub === 'leaderboard') {
    const board = loadLeaderboard(REPO_ROOT);
    printLeaderboard(board);
    return 0;
  }
  if (sub === 'bench') {
    return runEvaluation({
      mode: 'bench',
      record: rest.includes('--record'),
      full: rest.includes('--full'),
      json: rest.includes('--json'),
      only,
    });
  }
  if (sub === 'check') {
    const docAbs = resolveRepoFile(REPO_ROOT, DOC_REL_PATH);
    if (!existsSync(docAbs)) {
      console.error(`FAIL: missing ${DOC_REL_PATH} (run \`npm run perf:bench -- --record\`)`);
      return 1;
    }
    return runEvaluation({
      mode: 'check',
      record: false,
      full: false,
      json: rest.includes('--json'),
      only,
    });
  }

  console.error(`Unknown subcommand "${sub}". Expected: leaderboard | bench | check`);
  return 1;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  try {
    process.exitCode = main();
  } catch (err) {
    console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}
