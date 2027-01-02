// @ts-check
/**
 * Script-layer bridge for the optional offline native Rust CLI (`tools/civgraph-fast/`).
 *
 * Re-exports the core binary runner and records/graph helpers from `@civgraph/loader/civgraph-fast.mjs`
 * (zero duplication, R1+R2) and adds script-layer `scan` and `sitemap-fingerprint` helpers.
 *
 * Offline dev and CI `check` job ONLY — never required by Cloudflare Pages (`npm run build:site`).
 * When the compiled binary is absent (or disabled via `CIVGRAPH_FAST_BIN=0`), every helper returns
 * `null` or invokes its pure-Node `fallback`, keeping 100% pure-Node compatibility.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, SITE } from '@civgraph/config/node';
import { FINGERPRINT_SOURCES, partSql, readsVotes } from '@civgraph/loader/record-fingerprints.mjs';
import {
  civgraphFastHealth,
  exportRecordsSchemaSpec,
  findCivgraphFast,
  findMainWorktreeRoot,
  graphBuildFast,
  isCivgraphFastAvailable,
  recordsStableOrderFast,
  recordsValidateFast,
  runCivgraphFast,
  withCivgraphFast,
  withTempDir,
} from '@civgraph/loader/civgraph-fast.mjs';
import { ENTITY_PAGE_TYPE_IDS } from '@civgraph/ui/page-types.mjs';

export {
  civgraphFastHealth,
  exportRecordsSchemaSpec,
  findCivgraphFast,
  findMainWorktreeRoot,
  graphBuildFast,
  isCivgraphFastAvailable,
  recordsStableOrderFast,
  recordsValidateFast,
  runCivgraphFast,
  withCivgraphFast,
};

/**
 * @typedef {import('@civgraph/loader/civgraph-fast.mjs').FastHealth} FastHealth
 * @typedef {import('@civgraph/loader/civgraph-fast.mjs').FastStableOrderReport} FastStableOrderReport
 * @typedef {import('@civgraph/loader/civgraph-fast.mjs').FastTableChecksum} FastTableChecksum
 * @typedef {import('@civgraph/loader/civgraph-fast.mjs').FastHashMismatch} FastHashMismatch
 * @typedef {import('@civgraph/loader/civgraph-fast.mjs').FastValidateReport} FastValidateReport
 * @typedef {import('@civgraph/loader/civgraph-fast.mjs').FastGraphBuildReport} FastGraphBuildReport
 * @typedef {{ what: string, at: number, line: number, text: string }} FastPlaceHit
 * @typedef {{ file: string, problems: string[], hits: FastPlaceHit[] }} FastFilePlaceFindings
 * @typedef {{ files_scanned: number, files_with_problems: number, problem_count: number, findings: FastFilePlaceFindings[] }} FastPlacesReport
 * @typedef {{ checked: number, sampled: number, no_local_source: number, offenders: string[], unpopulated: string[], known_unpopulated: string[] }} FastFgbPromoteIdReport
 * @typedef {{ same: number, writtenDown: number, noLocal: number, known: string[], faults: string[] }} FastSourceCacheReport
 * @typedef {{ id: string, recorded: string, actual: string, message: string }} FastTileMismatch
 * @typedef {{ checked: number, skipped: number, aliases: number, unrecorded: string[], baselineUnrecorded: number, mismatched: FastTileMismatch[] }} FastTilesReport
 * @typedef {{ path: string, bytes: number }} FastOversizedFile
 * @typedef {{ missingManifest: boolean, entityCount: number, statementCount: number, referenceCount: number, registerRecordCount: number, declaredInterestCount: number, carlaId: string | null, carlaStatementShardUrl: string | null, errorsBeforeExports: string[], oversizedFiles: FastOversizedFile[] }} FastSemanticGraphReport
 * @typedef {{ fingerprints: Record<string, string>, listFingerprint: string | null, emptyFingerprint: string }} FastTypeFingerprint
 * @typedef {{ types: Record<string, FastTypeFingerprint | null> }} FastSitemapFingerprintReport
 */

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
 * @param {{ root?: string | undefined, dirs?: string[] | undefined, files?: string[] | undefined, bin?: string | null | undefined }} [options]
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
 * @param {{ root?: string | undefined, metadata?: string | undefined, sample?: number | undefined, bin?: string | null | undefined }} [options]
 * @returns {FastFgbPromoteIdReport | null}
 */
export function scanFgbPromoteIdFast(options = {}) {
  const root = options.root ?? REPO_ROOT;
  const args = ['scan', 'fgb-promote-id', '--root', root];
  if (options.metadata) args.push('--metadata', path.resolve(root, options.metadata));
  if (options.sample !== undefined) args.push('--sample', String(options.sample));
  return runCivgraphFast(args, { cwd: root, ...(options.bin !== undefined ? { bin: options.bin } : {}) });
}

/**
 * Accelerated `scan source-cache` (parity with `scripts/publish/verify-source-cache-parity.mjs --recorded`).
 * @param {{ root?: string | undefined, sourceRoot?: string | undefined, ids?: string[] | undefined, dataOrigin?: string | undefined, maps?: string | undefined, checksums?: string | undefined, differences?: string | undefined, render?: string | undefined, bin?: string | null | undefined }} [options]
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
 * @param {{ root?: string | undefined, sourceRoot?: string | undefined, metadata?: string | undefined, baseline?: string | undefined, bin?: string | null | undefined }} [options]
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
 * Accelerated `scan semantic-graph` (parity with `scripts/check/rules/semantic-graph.mjs`).
 * @param {{ root?: string | undefined, graphDir?: string | undefined, browseDir?: string | undefined, maxFileBytes?: number | undefined, bin?: string | null | undefined }} [options]
 * @returns {FastSemanticGraphReport | null}
 */
export function scanSemanticGraphFast(options = {}) {
  const args = ['scan', 'semantic-graph', '--root', options.root ?? REPO_ROOT];
  if (options.graphDir) args.push('--graph-dir', options.graphDir);
  if (options.browseDir) args.push('--browse-dir', options.browseDir);
  if (options.maxFileBytes !== undefined) args.push('--max-file-bytes', String(options.maxFileBytes));
  try {
    return runCivgraphFast(args, options.bin !== undefined ? { bin: options.bin } : {});
  } catch (error) {
    // Graceful pure-Node fallback if an older binary on disk predates `scan semantic-graph`.
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes("unrecognized subcommand 'semantic-graph'")) return null;
    throw error;
  }
}

/**
 * Accelerated `records sitemap-fingerprint` (exact parity with `packages/loader/src/record-fingerprints.mjs`).
 * @param {{ db: string, types?: string[] | undefined, slugs?: Record<string, string[]> | undefined, bin?: string | null | undefined }} options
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
