// @ts-check
/**
 * Thin Node bridge for the optional offline native Rust CLI (`tools/civgraph-fast/`).
 *
 * Offline dev and CI `check` job ONLY — never required by Cloudflare Pages (`npm run build:site`).
 * When the compiled binary is absent (or disabled via `CIVGRAPH_FAST_BIN=0`), every helper returns
 * `null` or invokes its pure-Node `fallback`, keeping 100% pure-Node compatibility.
 *
 * Zero schema duplication (R2): SQLite table schemas (`@civgraph/schema`) and fingerprint specs
 * (`@civgraph/loader/record-fingerprints.mjs`) are serialized dynamically at call time.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO_ROOT, SITE } from '@civgraph/config/node';
import { TABLES } from '@civgraph/schema';
import { FINGERPRINT_SOURCES, partSql, readsVotes } from '@civgraph/loader/record-fingerprints.mjs';
import { ENTITY_PAGE_TYPE_IDS } from '@civgraph/ui/page-types.mjs';

const BIN_NAME = process.platform === 'win32' ? 'civgraph-fast.exe' : 'civgraph-fast';
const DEFAULT_BIN = path.join(REPO_ROOT, 'tools', 'civgraph-fast', 'target', 'release', BIN_NAME);

/**
 * @typedef {{ ok: boolean, name: string, version: string, threads: number, sqlite_version: string }} FastHealth
 * @typedef {{ what: string, at: number, line: number, text: string }} FastPlaceHit
 * @typedef {{ file: string, problems: string[], hits: FastPlaceHit[] }} FastFilePlaceFindings
 * @typedef {{ files_scanned: number, files_with_problems: number, problem_count: number, findings: FastFilePlaceFindings[] }} FastPlacesReport
 * @typedef {{ checked: number, sampled: number, no_local_source: number, offenders: string[], unpopulated: string[], known_unpopulated: string[] }} FastFgbPromoteIdReport
 * @typedef {{ same: number, writtenDown: number, noLocal: number, known: string[], faults: string[] }} FastSourceCacheReport
 * @typedef {{ id: string, recorded: string, actual: string, message: string }} FastTileMismatch
 * @typedef {{ checked: number, skipped: number, aliases: number, unrecorded: string[], baselineUnrecorded: number, mismatched: FastTileMismatch[] }} FastTilesReport
 * @typedef {{ results: Record<string, { changed: number, seeded: boolean }> }} FastStableOrderReport
 * @typedef {{ n: number, s: number }} FastTableChecksum
 * @typedef {{ table: string, rowid: number, expected_hash: string, actual_hash: string, expected_n: number, actual_n: number }} FastHashMismatch
 * @typedef {{ ok: boolean, integrity: string, tables: Record<string, FastTableChecksum>, datasetMismatches: string[], hashMismatches: FastHashMismatch[] }} FastValidateReport
 * @typedef {{ fingerprints: Record<string, string>, listFingerprint: string | null, emptyFingerprint: string }} FastTypeFingerprint
 * @typedef {{ types: Record<string, FastTypeFingerprint | null> }} FastSitemapFingerprintReport
 * @typedef {{ mode: string, counts: { graph_entities: number, graph_browse_keys: number, graph_statements: number, graph_reverse: number, graph_source_statements: number } }} FastGraphBuildReport
 */

/**
 * Resolve the path to the compiled `civgraph-fast` binary, or `null` when unavailable/disabled.
 * Respects `CIVGRAPH_FAST_BIN` env override (`0` / `false` / `off` disables acceleration).
 * @param {string | undefined} [envOverride]
 * @returns {string | null}
 */
export function findCivgraphFast(envOverride = process.env['CIVGRAPH_FAST_BIN']) {
  if (envOverride !== undefined) {
    const trimmed = envOverride.trim();
    if (!trimmed || /^(?:0|false|off|none)$/i.test(trimmed)) return null;
    return existsSync(trimmed) ? trimmed : null;
  }
  return existsSync(DEFAULT_BIN) ? DEFAULT_BIN : null;
}

/**
 * Run `civgraph-fast` with arguments and parse its JSON stdout.
 * Returns `null` when the binary is absent.
 * @template T
 * @param {string[]} args
 * @param {{ bin?: string | null, cwd?: string, input?: string, maxBuffer?: number }} [options]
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
 * @param {{ bin?: string | null }} [options]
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
 * @param {{ bin?: string | null }} [options]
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
 * @param {{ bin?: string | null }} [options]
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
function withTempDir(fn) {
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
 * Serialize `FINGERPRINT_SOURCES` from `@civgraph/loader/record-fingerprints.mjs` into the JSON spec
 * read by `civgraph-fast records sitemap-fingerprint`.
 * @param {Record<string, string[]>} [slugs]
 */
export function exportFingerprintSpec(slugs = {}) {
  const entitySet = new Set(ENTITY_PAGE_TYPE_IDS);
  const sources = Object.entries(FINGERPRINT_SOURCES).map(([type, src]) => {
    const isEntity = entitySet.has(type);
    const listPart = { table: 'browse_entities', key: "'list'", where: 'x.type = ?' };
    return {
      type,
      keysSql: src.keys ?? null,
      keysHasParam: Boolean(src.keys?.includes('?')),
      isEntity,
      listSql: isEntity ? partSql(listPart) : null,
      parts: src.parts.map((part) => {
        const sql = partSql(part);
        return {
          sql,
          hasParam: sql.includes('?'),
          by: part.by ?? null,
          readsVotes: readsVotes({ parts: [part] }),
        };
      }),
    };
  });
  return { sources, slugs };
}

/**
 * Accelerated `scan places` (parity with `scripts/check/rules/public-record-places.mjs`).
 * @param {{ root?: string, dirs?: string[], files?: string[], bin?: string | null }} [options]
 * @returns {FastPlacesReport | null}
 */
export function scanPlacesFast(options = {}) {
  const bin = options.bin === undefined ? findCivgraphFast() : options.bin;
  if (!bin) return null;
  const args = ['scan', 'places', '--root', options.root ?? REPO_ROOT];
  for (const dir of options.dirs ?? []) args.push('--dir', dir);
  if (options.files?.length) {
    args.push('--files-from', '-', '--nul-delimited');
    return runCivgraphFast(args, { bin, input: options.files.join('\0') });
  }
  return runCivgraphFast(args, { bin });
}

/**
 * Accelerated `scan fgb-promote-id` (parity with `scripts/check/rules/vector-promote-id.mjs`).
 * @param {{ root?: string, metadata?: string, sample?: number, bin?: string | null }} [options]
 * @returns {FastFgbPromoteIdReport | null}
 */
export function scanFgbPromoteIdFast(options = {}) {
  const args = ['scan', 'fgb-promote-id', '--root', options.root ?? REPO_ROOT];
  if (options.metadata) args.push('--metadata', options.metadata);
  if (options.sample !== undefined) args.push('--sample', String(options.sample));
  return runCivgraphFast(args, options.bin !== undefined ? { bin: options.bin } : {});
}

/**
 * Accelerated `scan source-cache` (parity with `scripts/publish/verify-source-cache-parity.mjs --recorded`).
 * @param {{ root?: string, sourceRoot?: string, ids?: string[], dataOrigin?: string, maps?: string, checksums?: string, differences?: string, render?: string, bin?: string | null }} [options]
 * @returns {FastSourceCacheReport | null}
 */
export function scanSourceCacheFast(options = {}) {
  const args = [
    'scan', 'source-cache',
    '--root', options.root ?? REPO_ROOT,
    '--data-origin', options.dataOrigin ?? SITE.dataOrigin,
  ];
  if (options.sourceRoot) args.push('--source-root', options.sourceRoot);
  if (options.ids?.length) args.push('--ids', options.ids.join(','));
  if (options.maps) args.push('--maps', options.maps);
  if (options.checksums) args.push('--checksums', options.checksums);
  if (options.differences) args.push('--differences', options.differences);
  if (options.render) args.push('--render', options.render);
  return runCivgraphFast(args, options.bin !== undefined ? { bin: options.bin } : {});
}

/**
 * Accelerated `scan tiles` (parity with `scripts/check/rules/tile-content-hash.mjs`).
 * @param {{ root?: string, sourceRoot?: string, metadata?: string, baseline?: string, bin?: string | null }} [options]
 * @returns {FastTilesReport | null}
 */
export function scanTilesFast(options = {}) {
  const args = ['scan', 'tiles', '--root', options.root ?? REPO_ROOT];
  if (options.sourceRoot) args.push('--source-root', options.sourceRoot);
  if (options.metadata) args.push('--metadata', options.metadata);
  if (options.baseline) args.push('--baseline', options.baseline);
  return runCivgraphFast(args, options.bin !== undefined ? { bin: options.bin } : {});
}

/**
 * Accelerated `records stable-order` (exact parity with `packages/loader/src/stable-order.mjs`).
 * @param {{ db: string, seed: string, tables?: import('@civgraph/schema').TableSpec[], bin?: string | null }} options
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
 * @param {{ db: string, tables?: import('@civgraph/schema').TableSpec[], verifyHashes?: boolean, skipIntegrity?: boolean, bin?: string | null }} options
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
 * Accelerated `records sitemap-fingerprint` (exact parity with `packages/loader/src/record-fingerprints.mjs`).
 * @param {{ db: string, types?: string[], slugs?: Record<string, string[]>, bin?: string | null }} options
 * @returns {FastSitemapFingerprintReport | null}
 */
export function recordsSitemapFingerprintFast(options) {
  const bin = options.bin === undefined ? findCivgraphFast() : options.bin;
  if (!bin) return null;
  return withTempDir((dir) => {
    const specFile = path.join(dir, 'fingerprint-spec.json');
    writeFileSync(specFile, JSON.stringify(exportFingerprintSpec(options.slugs)));
    const args = ['records', 'sitemap-fingerprint', '--db', options.db, '--spec', specFile];
    if (options.types?.length) args.push('--types', options.types.join(','));
    return runCivgraphFast(args, { bin });
  });
}

/**
 * Accelerated `graph-build` (parallel Browse shards or graph shards -> SQLite `graph_*` tables).
 * @param {{ input?: string, fromGraphDir?: string, outputDb: string, registryDir?: string, excludeSources?: string[], notAParty?: string[], bin?: string | null }} options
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
