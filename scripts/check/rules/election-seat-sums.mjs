#!/usr/bin/env node
/**
 * The seat-sum gate over every election bundle the manifest build wrote (Elections review of
 * 28 Nov 2026, phase 0.2; packages/core/src/election-seat-sums.mjs):
 *
 *   Σ party-table seats = Σ candidacies marked elected = Σ contest seats,
 *   every candidacy carries a party id, and no party is listed twice in the party table.
 *
 * A contest whose sources name fewer winners than seats is a known shortfall: the baseline
 * (config/election-seat-shortfalls.json, election key -> the seats short) lists them and may only
 * shrink; a new shortfall, or one larger than listed, fails, and so does a listed one that is gone
 * (remove it). --write-baseline rewrites the baseline from the bundles (only to shrink it).
 *
 * Where the election summaries were written beside the bundles, each summary's elected count
 * (Σ electedCount over its rows: a party list counts the members it returned) must equal the
 * bundle's (review A2: the 1996 Forum's summaries read 68 elected for 110 seats).
 *
 *   node scripts/check/rules/election-seat-sums.mjs [--write-baseline] [--bundles DIR]
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ELECTION_BUNDLE_DIR, ELECTION_SUMMARY_DIR, REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { seatSumIssues } from '@civgraph/core/election-seat-sums.mjs';
import { isPartyInternalBody } from '../../lib/election-names.mjs';

const args = process.argv.slice(2);
const option = (/** @type {string} */ name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const dir = path.resolve(option('--bundles') || ELECTION_BUNDLE_DIR);
const BASELINE = path.join(REPO_ROOT, 'config', 'election-seat-shortfalls.json');
// The summaries beside the bundles: the records build's, or a stream build's sibling folder.
const summaries = option('--bundles') ? path.join(path.dirname(dir), path.basename(ELECTION_SUMMARY_DIR)) : ELECTION_SUMMARY_DIR;
let summariesChecked = 0;

if (!existsSync(dir)) {
  console.log(`election-seat-sums: SKIPPED (no election bundles at ${path.relative(REPO_ROOT, dir)}; run npm run records:build)`);
  process.exit(0);
}

/** @type {string[]} */
const failures = [];
/** @type {Record<string, number>} */
const shortfalls = {};
let elections = 0; let candidacies = 0; let withId = 0;
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  const bundle = JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
  if (!Array.isArray(bundle.results)) continue;
  elections += 1;
  const report = seatSumIssues({
    key: bundle.key,
    partyInternal: isPartyInternalBody(bundle),
    partySummary: bundle.partySummary || [],
    contests: bundle.results.map((/** @type {any} */ r) => ({ name: String(r.constituency ?? ''), seats: Number(r.seatsTotal) || null, candidates: r.candidates || [] })),
  });
  candidacies += bundle.results.reduce((/** @type {number} */ n, /** @type {any} */ r) => n + (r.candidates || []).length, 0);
  withId += bundle.results.reduce((/** @type {number} */ n, /** @type {any} */ r) => n + (r.candidates || []).filter((/** @type {any} */ c) => c.partyId).length, 0);
  if (!report.ok) failures.push(`${report.key}: party seats ${report.partySeats}, elected ${report.elected}, seats ${report.seats}${report.duplicateParties.length ? `; listed twice: ${report.duplicateParties.join(', ')}` : ''}${report.over.length ? `; more winners than seats: ${report.over.map((o) => `${o.name} ${o.elected}/${o.seats}`).join(', ')}` : ''}`);
  if (report.missingPartyIds) failures.push(`${report.key}: ${report.missingPartyIds} candidacies without a party id`);
  const summaryFile = path.join(summaries, file);
  if (existsSync(summaryFile)) {
    const summary = JSON.parse(readFileSync(summaryFile, 'utf8'));
    const summaryElected = (summary.results || []).reduce((/** @type {number} */ n, /** @type {any} */ r) => n + (Number(r.electedCount) || 0), 0);
    summariesChecked += 1;
    if (summaryElected !== report.elected) failures.push(`${report.key}: the summary counts ${summaryElected} elected, the bundle ${report.elected}`);
  }
  const short = report.seats - report.elected;
  if (short > 0) shortfalls[report.key] = short;
}

/** @type {{ description?: string, shortfalls?: Record<string, number> }} */
const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {};
if (args.includes('--write-baseline')) {
  writeFileSync(BASELINE, `${JSON.stringify({ description: baseline.description || '', shortfalls }, null, 2)}\n`);
  console.log(`election-seat-sums: baseline written (${Object.keys(shortfalls).length} elections short of winners)`);
  process.exit(0);
}
const known = baseline.shortfalls || {};
for (const [key, short] of Object.entries(shortfalls)) {
  if (!(key in known)) failures.push(`${key}: ${short} seat(s) without a named winner, not in the baseline`);
  else if (short > /** @type {number} */ (known[key])) failures.push(`${key}: ${short} seat(s) without a named winner, the baseline allows ${known[key]}`);
}
for (const key of Object.keys(known)) if (!(key in shortfalls)) failures.push(`${key}: no longer short of winners; remove it from the baseline`);

const totalShort = Object.values(shortfalls).reduce((a, b) => a + b, 0);
console.log(`election-seat-sums: ${elections} elections, ${candidacies} candidacies (${withId} with a party id); ${Object.keys(shortfalls).length} elections short of named winners by ${totalShort} seats (baseline); ${summariesChecked} summaries compared on the elected`);
if (failures.length) {
  for (const f of failures.slice(0, 60)) console.error(`  FAIL ${f}`);
  if (failures.length > 60) console.error(`  ... and ${failures.length - 60} more`);
  process.exit(1);
}
console.log('election-seat-sums: OK');
