// @ts-check
/**
 * Thin Node bridge for the optional offline native Rust CLI (`tools/civgraph-fast/`).
 *
 * Offline dev, records build, and CI `check` job ONLY — never required by Cloudflare Pages
 * (`npm run build:site`). When the compiled binary is absent (or disabled via `CIVGRAPH_FAST_BIN=0`),
 * every helper returns `null` or invokes its pure-Node `fallback`, keeping 100% pure-Node compatibility.
 *
 * Lives in `@civgraph/loader` so both `packages/loader/` and `scripts/` share one single binary
 * runner and schema serializer with zero duplication (R1 + R2).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { TABLES } from '@civgraph/schema';

const BIN_NAME = process.platform === 'win32' ? 'civgraph-fast.exe' : 'civgraph-fast';
const BIN_REL = path.join('tools', 'civgraph-fast', 'target', 'release', BIN_NAME);
const DEFAULT_BIN = path.join(REPO_ROOT, BIN_REL);

/**
 * @typedef {{ ok: boolean, name: string, version: string, threads: number, sqlite_version: string }} FastHealth
 * @typedef {{ results: Record<string, { changed: number, seeded: boolean }> }} FastStableOrderReport
 * @typedef {{ n: number, s: number }} FastTableChecksum
 * @typedef {{ table: string, rowid: number, expected_hash: string, actual_hash: string, expected_n: number, actual_n: number }} FastHashMismatch
 * @typedef {{ ok: boolean, integrity: string, tables: Record<string, FastTableChecksum>, datasetMismatches: string[], hashMismatches: FastHashMismatch[] }} FastValidateReport
 * @typedef {{ mode: string, counts: { graph_entities: number, graph_browse_keys: number, graph_statements: number, graph_reverse: number, graph_source_statements: number } }} FastGraphBuildReport
 */

/**
 * Resolve the main repository checkout root when `repoRoot` is a linked git worktree
 * (where `.git` is a file containing `gitdir: <main>/.git/worktrees/<name>`).
 * Uses pure `fs.readFileSync` with zero subprocess overhead.
 * @param {string} [repoRoot]
 * @returns {string | null}
 */
export function findMainWorktreeRoot(repoRoot = REPO_ROOT) {
  let content;
  try {
    content = readFileSync(path.join(repoRoot, '.git'), 'utf8');
  } catch {
    return null;
  }
  const match = /^gitdir:\s*(.+)$/m.exec(content);
  if (!match?.[1]) return null;
  const gitDir = path.resolve(repoRoot, match[1].trim());
  const commonDirFile = path.join(gitDir, 'commondir');
  try {
    const commonRel = readFileSync(commonDirFile, 'utf8').trim();
    if (commonRel) return path.dirname(path.resolve(gitDir, commonRel));
  } catch {
    // Fall back to standard `<main>/.git/worktrees/<name>` layout below.
  }
  if (path.basename(path.dirname(gitDir)) === 'worktrees') {
    return path.dirname(path.dirname(path.dirname(gitDir)));
  }
  return null;
}

/** @type {string | null | undefined} */
let cachedMainBin;

/**
 * Resolve the path to the compiled `civgraph-fast` binary, or `null` when unavailable/disabled.
 * Checks `<REPO_ROOT>/tools/civgraph-fast/target/release/<bin>`, then (for linked git worktrees)
 * `<main>/tools/civgraph-fast/target/release/<bin>`.
 * Respects `CIVGRAPH_FAST_BIN` env override (`0` / `false` / `off` / `none` disables acceleration).
 * @param {string | undefined} [envOverride]
 * @param {string} [repoRoot]
 * @returns {string | null}
 */
export function findCivgraphFast(envOverride = process.env['CIVGRAPH_FAST_BIN'], repoRoot = REPO_ROOT) {
  if (envOverride !== undefined) {
    const trimmed = envOverride.trim();
    if (!trimmed || /^(?:0|false|off|none)$/i.test(trimmed)) return null;
    return existsSync(trimmed) ? trimmed : null;
  }
  const localBin = repoRoot === REPO_ROOT ? DEFAULT_BIN : path.join(repoRoot, BIN_REL);
  if (existsSync(localBin)) return localBin;
  if (repoRoot === REPO_ROOT) {
    if (cachedMainBin === undefined) {
      const mainRoot = findMainWorktreeRoot(REPO_ROOT);
      cachedMainBin = mainRoot ? path.join(mainRoot, BIN_REL) : null;
    }
    return cachedMainBin && existsSync(cachedMainBin) ? cachedMainBin : null;
  }
  const mainRoot = findMainWorktreeRoot(repoRoot);
  if (!mainRoot) return null;
  const mainBin = path.join(mainRoot, BIN_REL);
  return existsSync(mainBin) ? mainBin : null;
}

/**
 * Run `civgraph-fast` with arguments and parse its JSON stdout.
 * Returns `null` when the binary is absent.
 * @template T
 * @param {string[]} args
 * @param {{ bin?: string | null | undefined, cwd?: string | undefined, input?: string | undefined, maxBuffer?: number | undefined }} [options]
 * @returns {T | null}
 */
export function runCivgraphFast(args, options = {}) {
  const bin = options.bin === undefined ? findCivgraphFast() : options.bin;
  if (!bin) return null;
  const stdout = execFileSync(bin, args, {
    cwd: options.cwd ?? REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: options.maxBuffer ?? 256 * 1024 * 1024,
    ...(options.input !== undefined ? { input: options.input } : {}),
  });
  return /** @type {T} */ (JSON.parse(stdout));
}

/**
 * Check `civgraph-fast` binary health and version. Returns `null` when unavailable or unhealthy.
 * @param {{ bin?: string | null | undefined }} [options]
 * @returns {FastHealth | null}
 */
export function civgraphFastHealth(options = {}) {
  try {
    const res = runCivgraphFast(['health'], options);
    return res && res.ok === true ? /** @type {FastHealth} */ (res) : null;
  } catch {
    return null;
  }
}

/**
 * Whether a healthy `civgraph-fast` binary is available right now.
 * @param {{ bin?: string | null | undefined }} [options]
 * @returns {boolean}
 */
export function isCivgraphFastAvailable(options = {}) {
  return civgraphFastHealth(options) !== null;
}

/**
 * Invoke `fast()` when `civgraph-fast` is available, otherwise invoke `fallback()` seamlessly.
 * @template T
 * @param {(bin: string) => T} fast
 * @param {() => T} fallback
 * @param {{ bin?: string | null | undefined }} [options]
 * @returns {T}
 */
export function withCivgraphFast(fast, fallback, options = {}) {
  const bin = options.bin === undefined ? findCivgraphFast() : options.bin;
  if (!bin) return fallback();
  return fast(bin);
}

/**
 * Run a callback with a temporary directory cleaned up afterwards.
 * @template T
 * @param {(dir: string) => T} fn
 * @returns {T}
 */
export function withTempDir(fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'civgraph-fast-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Serialize `@civgraph/schema` `TABLES` into the JSON spec read by `civgraph-fast records`.
 * Keeps the schema single-sourced in `@civgraph/schema` (R2).
 * @param {import('@civgraph/schema').TableSpec[]} [tables]
 */
export function exportRecordsSchemaSpec(tables = TABLES) {
  return {
    tables: tables.map((t) => ({
      name: t.name,
      pk: t.pk,
      columns: t.columns,
      hashed: t.hashed,
      stableOrder: t.stableOrder ?? null,
      volatileJson: t.volatileJson
        ? {
          column: t.volatileJson.column,
          defaultKeys: t.volatileJson.keys({}),
          byName: { 'graph/manifest.json': t.volatileJson.keys({ name: 'graph/manifest.json' }) },
        }
        : null,
    })),
  };
}

/**
 * Accelerated `records stable-order` (exact parity with `packages/loader/src/stable-order.mjs`).
 * @param {{ db: string, seed: string, tables?: import('@civgraph/schema').TableSpec[] | undefined, bin?: string | null | undefined }} options
 * @returns {FastStableOrderReport | null}
 */
export function recordsStableOrderFast(options) {
  const bin = options.bin === undefined ? findCivgraphFast() : options.bin;
  if (!bin) return null;
  return withTempDir((dir) => {
    const specFile = path.join(dir, 'schema-spec.json');
    writeFileSync(specFile, JSON.stringify(exportRecordsSchemaSpec(options.tables)));
    const args = ['records', 'stable-order', '--db', options.db, '--seed', options.seed, '--spec', specFile];
    return runCivgraphFast(args, { bin });
  });
}

/**
 * Accelerated `records validate` (parallel SQLite integrity, table checksums & row_hash verification).
 * @param {{ db: string, tables?: import('@civgraph/schema').TableSpec[] | undefined, verifyHashes?: boolean | undefined, skipIntegrity?: boolean | undefined, bin?: string | null | undefined }} options
 * @returns {FastValidateReport | null}
 */
export function recordsValidateFast(options) {
  const bin = options.bin === undefined ? findCivgraphFast() : options.bin;
  if (!bin) return null;
  return withTempDir((dir) => {
    const specFile = path.join(dir, 'schema-spec.json');
    writeFileSync(specFile, JSON.stringify(exportRecordsSchemaSpec(options.tables)));
    const args = ['records', 'validate', '--db', options.db, '--spec', specFile];
    if (options.verifyHashes) args.push('--verify-hashes');
    if (options.skipIntegrity) args.push('--skip-integrity');
    return runCivgraphFast(args, { bin });
  });
}

/**
 * Accelerated `graph-build` (parallel Browse shards or graph shards -> SQLite `graph_*` tables).
 * @param {{ input?: string | undefined, fromGraphDir?: string | undefined, outputDb: string, registryDir?: string | undefined, excludeSources?: string[] | undefined, notAParty?: string[] | undefined, bin?: string | null | undefined }} options
 * @returns {FastGraphBuildReport | null}
 */
export function graphBuildFast(options) {
  const bin = options.bin === undefined ? findCivgraphFast() : options.bin;
  if (!bin) return null;
  return withTempDir((dir) => {
    const args = ['graph-build', '--output-db', options.outputDb];
    if (options.input) args.push('--input', options.input);
    if (options.fromGraphDir) args.push('--from-graph-dir', options.fromGraphDir);
    if (options.registryDir) args.push('--registry-dir', options.registryDir);
    if (options.excludeSources) {
      const f = path.join(dir, 'exclude-sources.json');
      writeFileSync(f, JSON.stringify(options.excludeSources));
      args.push('--exclude-sources', f);
    }
    if (options.notAParty) {
      const f = path.join(dir, 'not-a-party.json');
      writeFileSync(f, JSON.stringify(options.notAParty));
      args.push('--not-a-party', f);
    }
    return runCivgraphFast(args, { bin });
  });
}
