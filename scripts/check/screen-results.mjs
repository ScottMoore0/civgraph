#!/usr/bin/env node
/**
 * The screen against the records (npm run check:screen-results; owner, 26 Dec 2026: "Compare the
 * screen with the data"). Every contest of every election is put through the site's own result
 * screens in Node (the map's results panel, the Elections app's contest page, Browse's contest
 * panel: scripts/check/screen/screens.mjs) and what each shows is compared with the contest's own
 * rows in the records build: the area chosen by a click, an address or a table's link; candidates,
 * votes, seats, who was elected, every count; seats, electorate, polls, turnout, quota; party
 * totals; the earlier contest a change is worked out from; the source named.
 *
 *   node scripts/check/screen-results.mjs                       every election
 *   node scripts/check/screen-results.mjs --only a,b            just these (keys, or the start of one)
 *   node scripts/check/screen-results.mjs --jobs 4              workers (default: a quarter of the cores, 2 to 6)
 *   node scripts/check/screen-results.mjs --write-known         record what is found as known
 *
 * Every difference is a finding, listed in tmp/screen-results.json with the address a reader would
 * use. It fails on any that config/screen-results-known.json does not hold (by screen, check and
 * election, with a count), and on an entry there no longer found: that file only shrinks. It needs a
 * records build and reads nothing else; on none it fails, since a pass would say nothing.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { openSqliteHandle } from '@civgraph/storage/node';
import { RECORDS_DB, REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { knownDifferences } from './screen/known.mjs';

/** @typedef {import('./screen/elections.mjs').Finding} Finding */
/** @typedef {{ key: string, contests: number, findings: Finding[], error?: string }} Answer */

const KNOWN = path.join(REPO_ROOT, 'config/screen-results-known.json');
const REPORT = path.join(REPO_ROOT, 'tmp/screen-results.json');

/** The worker: asks for an election at a time until there are none. */
async function work() {
  const port = /** @type {import('node:worker_threads').MessagePort} */ (parentPort);
  const { openComparison } = await import('./screen/elections.mjs');
  const comparison = await openComparison(workerData.dbFile);
  port.on('message', async (/** @type {string | null} */ key) => {
    if (key === null) { comparison.close(); process.exit(0); }
    /** @type {Answer} */
    let answer;
    try { answer = { key, ...(await comparison.election(key)) }; } catch (error) { answer = { key, contests: 0, findings: [], error: String(/** @type {Error} */ (error)?.stack || error) }; }
    port.postMessage(answer);
  });
  port.postMessage(null);
}

/** @param {string[]} keys @param {number} jobs @param {(answer: Answer) => void} onAnswer */
function runAll(keys, jobs, onAnswer) {
  const queue = [...keys];
  return Promise.all(Array.from({ length: Math.min(jobs, keys.length) }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { dbFile: RECORDS_DB } });
    worker.on('message', (/** @type {Answer | null} */ answer) => {
      if (answer) onAnswer(answer);
      worker.postMessage(queue.shift() ?? null);
    });
    worker.on('error', reject);
    worker.on('exit', resolve);
  })));
}

async function main() {
  const args = process.argv.slice(2);
  const value = (/** @type {string} */ name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] || '' : ''; };
  if (!existsSync(RECORDS_DB)) { console.error(`FAIL: no records build at ${RECORDS_DB} (npm run records:build)`); process.exit(1); }
  const db = openSqliteHandle(RECORDS_DB, { readOnly: true });
  const all = db.prepare('SELECT election_key AS key, count(*) AS n FROM contests GROUP BY 1 ORDER BY n DESC').all().map((r) => String(r['key']));
  db.close();
  const only = value('--only').split(',').filter(Boolean);
  // The largest first, so that none is left running alone at the end.
  const keys = only.length ? all.filter((key) => only.some((o) => key === o || key.startsWith(o))) : all;
  if (!keys.length) { console.error('FAIL: no such election'); process.exit(1); }
  const jobs = Number(value('--jobs')) || Math.max(2, Math.min(6, Math.floor(os.cpus().length / 4)));

  const started = Date.now();
  let contests = 0;
  /** @type {Finding[]} */
  const findings = [];
  /** @type {string[]} */
  const errors = [];
  await runAll(keys, jobs, (answer) => {
    contests += answer.contests;
    findings.push(...answer.findings);
    if (answer.error) errors.push(`${answer.key}: ${answer.error}`);
  });
  findings.sort((a, b) => a.screen.localeCompare(b.screen) || a.check.localeCompare(b.check) || a.election.localeCompare(b.election) || a.contest.localeCompare(b.contest));
  mkdirSync(path.dirname(REPORT), { recursive: true });
  writeFileSync(REPORT, `${JSON.stringify({ contests, elections: keys.length, findings, errors }, null, 1)}\n`);

  const known = existsSync(KNOWN) ? JSON.parse(readFileSync(KNOWN, 'utf8')) : { differences: {} };
  const { counts, more, gone } = knownDifferences(findings, known.differences, (key) => !only.length || keys.includes(key));
  if (args.includes('--write-known')) {
    writeFileSync(KNOWN, `${JSON.stringify({ ...known, differences: counts }, null, 1)}\n`);
    console.log(`wrote ${path.relative(REPO_ROOT, KNOWN)}`);
  }
  console.log(`${contests} contests in ${keys.length} elections on three screens, ${((Date.now() - started) / 1000).toFixed(0)}s, ${jobs} workers: ${findings.length} differences`);
  for (const error of errors.slice(0, 10)) console.error(`ERROR ${error}`);
  if (args.includes('--write-known') && !errors.length) return;
  for (const m of more.slice(0, 40)) {
    const f = /** @type {Finding} */ (findings.find((x) => `${x.screen} ${x.check}` === m.kind && x.election === m.election));
    console.error(`FAIL ${m.kind}, ${m.election}: ${m.found} (known ${m.known}). ${f.contest || ''} ${f.address}: shows ${f.shown}; stored ${f.stored}`);
  }
  if (more.length > 40) console.error(`... and ${more.length - 40} more: ${path.relative(REPO_ROOT, REPORT)}`);
  for (const g of gone.slice(0, 20)) console.error(`FAIL ${g.kind}, ${g.election}: ${g.found} of ${g.known} known differences are left: lower config/screen-results-known.json (--write-known)`);
  if (more.length || gone.length || errors.length) process.exit(1);
}

if (isMainThread) await main(); else await work();
