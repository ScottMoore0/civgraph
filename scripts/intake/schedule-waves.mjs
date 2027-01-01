#!/usr/bin/env node
// @ts-check
/**
 * Gap-driven extraction wave scheduler CLI (`packages/intake/src/gap-scheduler.mjs`).
 * Reads `gaps.json`, `sources.json`, and `leads.jsonl` read-only and prints (or writes via `--out`)
 * a ranked JSON or Markdown wave plan. Never mutates private holdings or leads files.
 *
 *   node scripts/intake/schedule-waves.mjs [--gaps gaps.json] [--sources sources.json] [--leads leads.jsonl]
 *                                          [--waves 5] [--wave-size 10] [--format markdown|json] [--out plan.md]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { parseLeadsJsonl } from '@civgraph/intake/discovery.mjs';
import { buildWavePlan, formatWavePlanMarkdown } from '@civgraph/intake/gap-scheduler.mjs';
import { readMaster } from '../lib/holdings.mjs';

/** @param {string[]} argv */
export function runCli(argv) {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    options: {
      gaps: { type: 'string' },
      sources: { type: 'string' },
      leads: { type: 'string' },
      waves: { type: 'string', default: '5' },
      'wave-size': { type: 'string', default: '10' },
      format: { type: 'string', default: 'markdown' },
      out: { type: 'string' },
    },
  });

  if (values.format !== 'markdown' && values.format !== 'json') {
    console.error(`FAIL: --format must be "markdown" or "json", got "${values.format}"`);
    return 2;
  }

  /** @type {unknown} */
  let gaps = [];
  if (values.gaps) {
    if (!existsSync(values.gaps)) {
      console.error(`FAIL: gaps file not found: ${values.gaps}`);
      return 1;
    }
    gaps = JSON.parse(readFileSync(values.gaps, 'utf8'));
  }

  /** @type {Record<string, unknown>[]} */
  let sources = [];
  /** @type {string | undefined} */
  let defaultLeadsFile;
  if (values.sources) {
    if (!existsSync(values.sources)) {
      console.error(`FAIL: sources file not found: ${values.sources}`);
      return 1;
    }
    const doc = JSON.parse(readFileSync(values.sources, 'utf8'));
    sources = Array.isArray(doc) ? doc : (Array.isArray(doc.sources) ? doc.sources : []);
    if (typeof doc.leadsFile === 'string') defaultLeadsFile = doc.leadsFile;
  } else {
    const held = readMaster();
    if (held) {
      sources = /** @type {Record<string, unknown>[]} */ (/** @type {unknown} */ (held.master.sources));
      defaultLeadsFile = held.master.leadsFile;
    }
  }

  /** @type {Record<string, unknown>[]} */
  let leads = [];
  const leadsPath = values.leads ?? (defaultLeadsFile && existsSync(defaultLeadsFile) ? defaultLeadsFile : undefined);
  if (leadsPath) {
    if (!existsSync(leadsPath)) {
      console.error(`FAIL: leads file not found: ${leadsPath}`);
      return 1;
    }
    leads = parseLeadsJsonl(readFileSync(leadsPath, 'utf8'));
  }

  const plan = buildWavePlan({
    gaps,
    sources,
    leads,
    maxWaves: Number(values.waves),
    waveSize: Number(values['wave-size']),
  });

  const rendered = values.format === 'json'
    ? `${JSON.stringify(plan, null, 2)}\n`
    : `${formatWavePlanMarkdown(plan)}\n`;

  if (values.out) {
    mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true });
    writeFileSync(values.out, rendered);
    console.log(`Wrote ${values.out}: ${plan.ranked.length} batch(es) across ${plan.waves.length} wave(s)`);
  } else {
    process.stdout.write(rendered);
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runCli(process.argv.slice(2));
}
