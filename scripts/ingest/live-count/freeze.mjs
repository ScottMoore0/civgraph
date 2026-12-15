#!/usr/bin/env node
/**
 * Election night, afterwards (owner decision O-D, 29 Nov 2026): a frozen live election as a staged
 * file for the archive. The live document (and the log of who entered what) becomes one JSON file
 * in the shape of the records' contest results (each contest with its candidates, first
 * preferences, totals at each count, elected and excluded, and the official sheets cited), for the
 * usual reviewed intake into the records: nothing here writes to the records, R2 or D1.
 *
 *   node scripts/ingest/live-count/freeze.mjs --origin <server> --election <key> [--out <file>]
 *   node scripts/ingest/live-count/freeze.mjs --file <live document .json> [--out <file>]
 *
 * Default output: tmp/live-freeze/<key>.json. It refuses an election that is not frozen, and lists
 * any contest not declared.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { electedIn, excludedIn } from '@civgraph/core/live-count.mjs';

/** @typedef {import('@civgraph/core/live-count.mjs').LiveElection} LiveElection */

/**
 * The staged archive file of a frozen live election.
 * @param {LiveElection} doc @param {string} frozenAt
 */
export function frozenArchive(doc, frozenAt) {
  if (doc.state !== 'frozen') throw new Error(`${doc.key} is not frozen (state ${doc.state}): freeze it in the entry form first`);
  return {
    schemaVersion: 1,
    key: doc.key,
    title: doc.title,
    body: doc.body,
    frozenAt,
    liveVersion: doc.version,
    notDeclared: doc.order.filter((s) => doc.contests[s]?.status !== 'declared'),
    contests: doc.order.map((slug) => {
      const c = /** @type {import('@civgraph/core/live-count.mjs').LiveContest} */ (doc.contests[slug]);
      const elected = electedIn(c);
      const excluded = excludedIn(c);
      const atOf = (/** @type {number} */ i, /** @type {'elected' | 'excluded'} */ k) => c.counts.find((n) => n[k].includes(i))?.n ?? null;
      return {
        constituency: c.name, slug, seatsTotal: c.seats, quota: c.quota, validPoll: c.valid, electorate: c.electorate, status: c.status,
        // arch-ok R6: elected and excluded are a count's own field names (core live-count.mjs LiveCount), not status values
        candidates: c.candidates.map((k, i) => ({
          name: k.name, party: k.party,
          firstPrefs: c.counts[0]?.totals[i] ?? null,
          elected: elected.includes(i), electedAt: atOf(i, 'elected'),
          excluded: excluded.includes(i), excludedAt: atOf(i, 'excluded'),
          counts: c.counts.map((n) => ({ count: n.n, total: n.totals[i] ?? null })),
        })),
        nonTransferable: c.counts.map((n) => ({ count: n.n, total: n.nonTransferable })),
        sources: [...new Set(c.counts.map((n) => n.source).filter(Boolean))],
      };
    }),
  };
}

/** @param {string[]} argv */
function args(argv) {
  /** @type {Record<string, string>} */
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = /** @type {string} */ (argv[i]);
    if (a.startsWith('--') && argv[i + 1] !== undefined) { out[a.slice(2)] = /** @type {string} */ (argv[i + 1]); i += 1; }
  }
  return out;
}

async function main() {
  const a = args(process.argv.slice(2));
  /** @type {LiveElection} */
  let doc;
  if (a['file']) doc = JSON.parse(readFileSync(a['file'], 'utf8'));
  else {
    const origin = String(a['origin'] || '').replace(/\/+$/, '');
    if (!origin || !a['election']) throw new Error('--file <document>, or --origin <server> --election <key>');
    const res = await fetch(`${origin}/_api/elections-preview/live?e=${encodeURIComponent(a['election'])}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    doc = /** @type {{ election: LiveElection }} */ (await res.json()).election;
  }
  const out = a['out'] || path.join('tmp', 'live-freeze', `${doc.key}.json`);
  const archive = frozenArchive(doc, new Date().toISOString());
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(archive, null, 1)}\n`);
  console.log(`${doc.key}: ${archive.contests.length} contests -> ${out}${archive.notDeclared.length ? ` (not declared: ${archive.notDeclared.join(', ')})` : ''}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(String(err?.message || err)); process.exitCode = 1; });
}
