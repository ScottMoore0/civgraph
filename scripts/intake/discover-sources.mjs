#!/usr/bin/env node
// @ts-check
/**
 * Multi-channel source discovery CLI (`packages/intake/src/discovery.mjs`).
 * Dry-run by default: prints planned channel queries without making network requests.
 *
 *   node scripts/intake/discover-sources.mjs --all
 *   node scripts/intake/discover-sources.mjs --channels ckan,pxstat-nisra --query "census"
 *   node scripts/intake/discover-sources.mjs --channels bibliography --bib path/to/bib.md --out leads.jsonl
 *   node scripts/intake/discover-sources.mjs --channels parliaments --live --existing leads.jsonl --out merged.jsonl
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  CHANNEL_ADAPTERS,
  CrawlRefused,
  createPoliteFetcher,
  discoverChannels,
  mergeLeads,
  parseLeadsJsonl,
  serializeLeadsJsonl,
} from '@civgraph/intake/discovery.mjs';

/** @param {string[]} argv */
export async function runCli(argv) {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    options: {
      channels: { type: 'string' },
      all: { type: 'boolean', default: false },
      query: { type: 'string' },
      limit: { type: 'string' },
      bib: { type: 'string', multiple: true },
      'max-depth': { type: 'string' },
      existing: { type: 'string' },
      out: { type: 'string' },
      live: { type: 'boolean', default: false },
      delay: { type: 'string' },
      json: { type: 'boolean', default: false },
      list: { type: 'boolean', default: false },
    },
  });

  if (values.list) {
    for (const [name, adapter] of CHANNEL_ADAPTERS) {
      console.log(`${name.padEnd(22)} ${adapter.description}`);
    }
    return 0;
  }

  const chosen = values.all
    ? [...CHANNEL_ADAPTERS.keys()]
    : (values.channels ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!chosen.length) {
    console.error(`Usage: discover-sources.mjs --all | --channels <list> [--live] [--query <q>] [--bib <file>] [--existing <leads.jsonl>] [--out <leads.jsonl>] [--json]`);
    console.error(`Channels: ${[...CHANNEL_ADAPTERS.keys()].join(', ')}`);
    return 1;
  }

  const sources = (values.bib ?? []).map((f) => readFileSync(path.resolve(f), 'utf8'));
  const fetcher = createPoliteFetcher({
    fetch: (url, init) => fetch(url, init),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    ...(values.delay ? { minDelayMs: Number(values.delay) } : {}),
    log: (line) => process.stderr.write(`${new Date().toISOString()} ${line}\n`),
  });

  const today = new Date().toISOString().slice(0, 10);
  try {
    const { results, leads } = await discoverChannels(chosen, {
      live: values.live,
      ...(values.query ? { query: values.query } : {}),
      ...(values.limit ? { limit: Number(values.limit) } : {}),
      ...(values['max-depth'] ? { maxDepth: Number(values['max-depth']) } : {}),
      sources,
      today,
      politeGet: fetcher.politeGet,
      log: (line) => process.stderr.write(`${line}\n`),
    });

    const existingRows = values.existing && existsSync(values.existing)
      ? parseLeadsJsonl(readFileSync(values.existing, 'utf8'))
      : [];
    const merged = mergeLeads(existingRows, leads);

    if (values.out) {
      mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true });
      writeFileSync(values.out, serializeLeadsJsonl(merged.leads));
    }

    const summary = {
      live: values.live,
      requests: fetcher.requestCount(),
      channels: results.map((r) => ({
        channel: r.channel,
        dryRun: r.dryRun,
        plannedUrls: r.plannedUrls.length,
        discovered: r.leads.length,
        notes: r.notes,
      })),
      added: merged.added,
      merged: merged.merged,
      total: merged.total,
      ...(values.out ? { wrote: values.out } : {}),
    };

    if (values.json) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log(`discover-sources (${values.live ? 'LIVE' : 'DRY-RUN'}): ${leads.length} discovered, ${merged.added} added, ${merged.merged} merged, ${merged.total} total`);
      for (const r of results) {
        console.log(`  [${r.channel}] ${r.dryRun ? 'dry-run' : 'ran'}: ${r.leads.length} lead(s), ${r.plannedUrls.length} URL(s)${r.notes.length ? ` — ${r.notes.join('; ')}` : ''}`);
      }
      if (values.out) console.log(`Wrote ${values.out}`);
      else console.log('No file written (pass --out <file.jsonl> to write).');
    }
    return 0;
  } catch (e) {
    if (e instanceof CrawlRefused) {
      console.error(`STOPPED: ${e.message} at ${e.url}. Nothing written; do not retry or work around it.`);
      return 2;
    }
    console.error(`FAILED: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await runCli(process.argv.slice(2));
}
