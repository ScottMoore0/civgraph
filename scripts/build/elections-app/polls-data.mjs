#!/usr/bin/env node
/**
 * Checks the polls of the Elections app's polls page (owner decision O-C, 29 Nov 2026: "Build it,
 * but do not put it public"). The figures are private (owner, 4 Dec 2026: "Keep them off GitHub
 * for now"), so the two hand-kept files live outside the repository, in the private folder
 * CIVGRAPH_POLLS_DIR names (beside CIVGRAPH_VOTES_DIR's; the owner keeps a backup):
 *
 *   polls.json    each poll with its citations (figures only where the pollster's terms allow)
 *   sources.json  each pollster, aggregator and publisher with its reuse terms
 *
 * The Function reads them through the ELECTIONS_POLLS store (locally that folder:
 * packages/loader/src/local-api.mjs), behind CIVGRAPH_ELECTIONS_POLLS (unset in production), so
 * nothing of them is in the repository or the deployed bundle.
 *
 *   node scripts/build/elections-app/polls-data.mjs   exit 1 if the files fail a check; says so and
 *                                                     exits 0 when CIVGRAPH_POLLS_DIR is not set
 *
 * tests/unit/elections-polls-data.test.mjs runs the checks on the files when the folder is there.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildVar } from '@civgraph/config/node';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
/** The two files' names in CIVGRAPH_POLLS_DIR (and the ELECTIONS_POLLS store's keys). */
export const POLLS_FILE = 'polls.json';
export const SOURCES_FILE = 'sources.json';

/** The terms under which a poll's figures may be kept (sources.json termsClass). */
export const FIGURES_ALLOWED = Object.freeze(['open', 'silent']);
/** Where a poll's figures were read (polls.json figuresFrom). */
export const FIGURES_FROM = Object.freeze(['pollster-report', 'ipi-dataset', 'publisher-article', 'secondary-report']);

/**
 * @typedef {import('../../../packages/api/src/handlers/elections-preview/polls-types.js').PollsFile} PollsFile
 * @typedef {import('../../../packages/api/src/handlers/elections-preview/polls-types.js').SourcesFile} SourcesFile
 */

/**
 * The polls folder (CIVGRAPH_POLLS_DIR, relative to the repository root), or null when it is not
 * set or holds no polls.json.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string | null}
 */
export function pollsDir(env = process.env) {
  const dir = buildVar('CIVGRAPH_POLLS_DIR', env);
  if (!dir) return null;
  const abs = path.resolve(ROOT, dir);
  return existsSync(path.join(abs, POLLS_FILE)) ? abs : null;
}

/**
 * The two files of a polls folder.
 * @param {string} dir
 * @returns {{ polls: PollsFile, sources: SourcesFile }}
 */
export function readPolls(dir) {
  const read = (/** @type {string} */ name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
  return { polls: read(POLLS_FILE), sources: read(SOURCES_FILE) };
}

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

function main() {
  const dir = pollsDir();
  if (!dir) {
    console.log('polls: CIVGRAPH_POLLS_DIR is not set (or has no polls.json): nothing to check (the polls are private, outside the repository)');
    return;
  }
  const { polls, sources } = readPolls(dir);
  const problems = pollProblems(polls, sources);
  for (const p of problems) console.error(`polls: ${p}`);
  process.exitCode = problems.length ? 1 : 0;
  if (!problems.length) console.log(`polls: ${polls.polls.length} polls (${polls.polls.filter((p) => p.figures).length} with figures), ${sources.sources.length} sources: OK`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
