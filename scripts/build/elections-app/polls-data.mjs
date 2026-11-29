#!/usr/bin/env node
/**
 * The polls of the Elections app's polls page (owner decision O-C, 29 Nov 2026: "Build it, but do
 * not put it public"), checked and written as a module the Pages Function imports:
 *
 *   data/elections/polls/polls.json, sources.json  (hand-kept: each poll with its citations; each
 *                                                  pollster with its reuse terms)
 *     -> packages/api/src/handlers/elections-preview/polls.data.js
 *
 * The data reach a browser only through /_api/elections-preview/polls, which answers 404 unless
 * CIVGRAPH_ELECTIONS_POLLS is '1' (unset in production). They are not a static file of the site,
 * so the switch holds them back as well as the page.
 *
 *   node scripts/build/elections-app/polls-data.mjs          check and rewrite the module
 *   node scripts/build/elections-app/polls-data.mjs --check  exit 1 if the data fail a check or
 *                                                            the module differs from a fresh build
 *
 * tests/unit/elections-polls-data.test.mjs runs the checks and fails on a stale module.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const POLLS_FILE = 'data/elections/polls/polls.json';
export const SOURCES_FILE = 'data/elections/polls/sources.json';
export const MODULE_FILE = 'packages/api/src/handlers/elections-preview/polls.data.js';

/** The terms under which a poll's figures may be kept (sources.json termsClass). */
export const FIGURES_ALLOWED = Object.freeze(['open', 'silent']);
/** Where a poll's figures were read (polls.json figuresFrom). */
export const FIGURES_FROM = Object.freeze(['pollster-report', 'ipi-dataset', 'publisher-article', 'secondary-report']);

/**
 * @typedef {{ id: string, jurisdiction: string, pollster: string, client: string | null, fieldworkStart: string | null,
 *   fieldworkEnd: string, published: string | null, sample: number | null, method: string | null,
 *   figures: Record<string, number> | null, figuresFrom: string | null, citations: Array<{ url: string, host: string | null }>,
 *   foundVia: string | null, note: string | null }} PollRow
 * @typedef {{ body: string, baseElection: string, since: string, seats: number, parties: string[] }} Jurisdiction
 * @typedef {{ schemaVersion: number, checked: string, jurisdictions: Record<string, Jurisdiction>,
 *   datasets: Record<string, { name: string, url: string, accessed: string }>, polls: PollRow[] }} PollsFile
 * @typedef {{ id: string, name: string, url: string, covers: string, termsUrl: string | null, termsClass: string, termsQuote: string | null }} SourceRow
 * @typedef {{ schemaVersion: number, checked: string, sources: SourceRow[] }} SourcesFile
 * @typedef {{ checked: string, jurisdictions: Record<string, Jurisdiction>, datasets: PollsFile['datasets'], sources: SourceRow[], polls: PollRow[] }} PollsModule
 *   what the built module holds
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Every problem with the two files (empty when they pass).
 * @param {PollsFile} polls @param {SourcesFile} sources
 * @returns {string[]}
 */
export function pollProblems(polls, sources) {
  const out = [];
  const terms = new Map(sources.sources.map((s) => [s.id, s.termsClass]));
  const seen = new Set();
  for (const p of polls.polls) {
    const at = p.id || '(no id)';
    if (seen.has(p.id)) out.push(`${at}: duplicate id`);
    seen.add(p.id);
    const j = polls.jurisdictions[p.jurisdiction];
    if (!j) { out.push(`${at}: unknown jurisdiction ${p.jurisdiction}`); continue; }
    if (!terms.has(p.pollster)) out.push(`${at}: pollster ${p.pollster} is not in sources.json`);
    if (!ISO.test(p.fieldworkEnd) || (p.fieldworkStart && !ISO.test(p.fieldworkStart)) || (p.published && !ISO.test(p.published))) out.push(`${at}: dates must be YYYY-MM-DD`);
    if (p.fieldworkEnd < j.since) out.push(`${at}: fieldwork ended before ${j.since}`);
    if (!p.citations.length) out.push(`${at}: no citation`);
    for (const c of p.citations) if (!/^https:\/\//.test(c.url)) out.push(`${at}: citation ${c.url} is not https`);
    if (p.figures) {
      if (!FIGURES_ALLOWED.includes(terms.get(p.pollster) || '')) out.push(`${at}: figures kept, but ${p.pollster}'s terms are ${terms.get(p.pollster)}`);
      if (!FIGURES_FROM.includes(p.figuresFrom || '')) out.push(`${at}: figuresFrom ${p.figuresFrom} is not one of ${FIGURES_FROM.join(', ')}`);
      for (const [k, v] of Object.entries(p.figures)) {
        if (!j.parties.includes(k)) out.push(`${at}: party ${k} is not one of ${p.jurisdiction}'s`);
        if (!(typeof v === 'number' && v >= 0 && v <= 100)) out.push(`${at}: ${k} = ${v}`);
      }
      const sum = Object.values(p.figures).reduce((s, v) => s + v, 0);
      if (sum < 94 || sum > 106) out.push(`${at}: figures sum to ${sum}`);
    } else if (p.figuresFrom) out.push(`${at}: figuresFrom without figures`);
  }
  return out;
}

/**
 * The module's text: the polls, the sources and the jurisdictions, as one frozen object.
 * @param {PollsFile} polls @param {SourcesFile} sources
 */
export function pollsModule(polls, sources) {
  const data = { checked: polls.checked, jurisdictions: polls.jurisdictions, datasets: polls.datasets, sources: sources.sources, polls: polls.polls };
  return `// Generated by scripts/build/elections-app/polls-data.mjs from ${POLLS_FILE} and ${SOURCES_FILE}; do not edit.\n`
    + `// Served only by /_api/elections-preview/polls, behind CIVGRAPH_ELECTIONS_POLLS (packages/api/src/handlers/elections-preview/polls.js).\n`
    + '// One JSON string, parsed once: data, not code (the registry checks read code, R6).\n'
    + "/** @typedef {import('./polls-types.js').PollsModule} PollsModule */\n"
    + `export default /** @type {PollsModule} */ (JSON.parse(${JSON.stringify(JSON.stringify(data))}));\n`;
}

/** @param {string} rel */
const readJson = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));

function main() {
  const polls = /** @type {PollsFile} */ (readJson(POLLS_FILE));
  const sources = /** @type {SourcesFile} */ (readJson(SOURCES_FILE));
  const problems = pollProblems(polls, sources);
  for (const p of problems) console.error(`polls: ${p}`);
  const text = pollsModule(polls, sources);
  const target = path.join(ROOT, MODULE_FILE);
  if (process.argv.includes('--check')) {
    let now = '';
    try { now = readFileSync(target, 'utf8'); } catch { /* missing */ }
    if (now !== text) console.error(`polls: ${MODULE_FILE} is stale: run node scripts/build/elections-app/polls-data.mjs`);
    process.exitCode = problems.length || now !== text ? 1 : 0;
    return;
  }
  if (problems.length) { process.exitCode = 1; return; }
  writeFileSync(target, text);
  console.log(`polls: ${polls.polls.length} polls (${polls.polls.filter((p) => p.figures).length} with figures), ${sources.sources.length} sources -> ${MODULE_FILE}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
