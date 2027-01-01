#!/usr/bin/env node
// @ts-check
/**
 * Thin unified CLI dispatcher for the 6 Civgraph extraction factories.
 *
 * Usage:
 *   node scripts/intake/factory.mjs --list
 *   node scripts/intake/factory.mjs <factory> --config <recipe.json> [--out <batch-dir>] [--checkpoint <file>] [--resume] [--json]
 *
 * Factories:
 *   open-data-stats        Factory 1 — Config-driven open-data statistics (CSV / JSON-stat)
 *   printed-tables         Factory 2 — Hybrid printed table & directory extraction + cross-footing
 *   statutory-gazette      Factory 3 — Statutory CLML XML & Gazette notice parser
 *   cartographic-dissolve  Factory 4 — Deterministic townland-dissolve QA & Phelim submission
 *   entity-resolution      Factory 5 — Conservative entity resolution & anti-conflation workbench
 *   ia-mirror              Factory 6 — Internet Archive mirroring & duplicate-checked link-out planner
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  runCartographicDissolveFactory,
  runEntityResolutionFactory,
  runIaMirrorFactory,
  runOpenDataStatsFactory,
  runPrintedTablesFactory,
  runStatutoryGazetteFactory,
} from '@civgraph/intake/factories/index.mjs';

/**
 * @typedef {'open-data-stats' | 'printed-tables' | 'statutory-gazette' | 'cartographic-dissolve' | 'entity-resolution' | 'ia-mirror'} FactoryName
 * @typedef {(line: string) => void} Log
 */

/** @type {Readonly<Record<FactoryName, string>>} */
export const FACTORY_DESCRIPTIONS = Object.freeze({
  'open-data-stats': 'Config-driven open-data statistics (CSV / JSON-stat join, invariants, CSV + data-entries + batch.json)',
  'printed-tables': 'Hybrid printed table & directory extraction (page planner, schema + arithmetic cross-footing, review-queue.json)',
  'statutory-gazette': 'Statutory CLML XML & Gazette/Iris Oifigiúil notice parser (metadata, appointments, boundary transfers)',
  'cartographic-dissolve': 'Deterministic townland-dissolve matcher, acreage QA, and Rule #51 Phelim submission generator',
  'entity-resolution': 'Conservative 3-band entity resolution (auto-link deterministic IDs only, review-queue, reject-conflation)',
  'ia-mirror': 'Internet Archive mirroring planner with ScottMoore0 duplicate blocking and source-ledger link-out patch',
});

/**
 * @param {string[]} argv
 * @param {{ log?: Log, err?: Log, fetcher?: import('@civgraph/intake/factories/ia-mirror.mjs').IaFetcher }} [io]
 * @returns {Promise<number>}
 */
export async function main(argv, io = {}) {
  const log = io.log ?? console.log;
  const err = io.err ?? console.error;

  if (!argv.length || argv.includes('--help') || argv.includes('-h')) {
    log('Usage: node scripts/intake/factory.mjs <factory> --config <recipe.json> [--out <batch-dir>] [--checkpoint <file>] [--resume] [--json]');
    log('       node scripts/intake/factory.mjs --list');
    return 0;
  }
  if (argv.includes('--list')) {
    for (const [name, desc] of Object.entries(FACTORY_DESCRIPTIONS)) {
      log(`${name.padEnd(24)} ${desc}`);
    }
    return 0;
  }

  const factoryName = argv[0];
  if (!factoryName || !(factoryName in FACTORY_DESCRIPTIONS)) {
    err(`factory: unknown factory "${factoryName ?? ''}". Run with --list to see available factories.`);
    return 2;
  }

  /** @type {string | undefined} */
  let configPath;
  /** @type {string | undefined} */
  let outDir;
  /** @type {string | undefined} */
  let checkpointPath;
  let resume = false;
  let asJson = false;

  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--config') { configPath = argv[++i]; }
    else if (arg === '--out') { outDir = argv[++i]; }
    else if (arg === '--checkpoint') { checkpointPath = argv[++i]; }
    else if (arg === '--resume') { resume = true; }
    else if (arg === '--json') { asJson = true; }
    else {
      err(`factory: unknown argument "${arg}"`);
      return 2;
    }
  }

  if (!configPath) {
    err('factory: --config <recipe.json> is required');
    return 2;
  }

  const rawSpec = JSON.parse(readFileSync(path.resolve(configPath), 'utf8'));
  const resolvedCheckpoint = checkpointPath ?? (outDir ? path.join(outDir, 'state', 'checkpoint.json') : undefined);
  const runOpts = {
    ...(outDir ? { batchDir: outDir } : {}),
    ...(resolvedCheckpoint ? { checkpointPath: resolvedCheckpoint } : {}),
    resume,
  };

  /** @type {{ ok: boolean, manifest?: Record<string, unknown>, schemaErrors?: string[] }} */
  let result;
  switch (/** @type {FactoryName} */ (factoryName)) {
    case 'open-data-stats':
      result = runOpenDataStatsFactory(rawSpec, runOpts);
      break;
    case 'printed-tables':
      result = runPrintedTablesFactory(rawSpec, runOpts);
      break;
    case 'statutory-gazette':
      result = runStatutoryGazetteFactory(rawSpec, runOpts);
      break;
    case 'cartographic-dissolve':
      result = runCartographicDissolveFactory(rawSpec, runOpts);
      break;
    case 'entity-resolution':
      result = runEntityResolutionFactory(rawSpec, runOpts);
      break;
    case 'ia-mirror':
      result = await runIaMirrorFactory(rawSpec, {
        ...runOpts,
        ...(io.fetcher ? { fetcher: io.fetcher } : {}),
      });
      break;
  }

  if (asJson) {
    log(JSON.stringify(result, null, 2));
  } else {
    const batchId = String(result.manifest?.['id'] ?? 'unknown');
    log(`factory ${factoryName}: ${result.ok ? 'OK' : 'FLAGGED'} (batch ${batchId}${outDir ? `, wrote ${path.resolve(outDir)}` : ''})`);
  }
  return result.ok ? 0 : 1;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
