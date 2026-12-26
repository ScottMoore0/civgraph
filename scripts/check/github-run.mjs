#!/usr/bin/env node
/**
 * Did GitHub's last test run on main pass? (npm run check:github-run; owner's testing plan, 26 Dec
 * 2026: the run had failed on every push since 30 November and nobody was told.) Run it when a
 * working session starts; publish.sh runs it first, dry or real, and only warns.
 *
 * It reads GitHub's public API, without signing in, and changes nothing. One question, and one more
 * for the names of the failed jobs. GitHub not answering is said and is never taken for a pass.
 *
 *   node scripts/check/github-run.mjs        exit 0 passed, 1 failed, 2 not known
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from '@civgraph/config/node';

const WAIT_MS = 10000;

/** A run as GitHub lists it, newest first. @typedef {{ id: number, status: string, conclusion: string | null, created_at: string, head_sha: string, html_url: string }} Run */
/** @typedef {{ state: 'passed' | 'failed' | 'unknown', lines: string[], run?: Run }} Verdict */

const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);

/** "owner/name" from a remote's address, https or ssh; null when it is not GitHub's. @param {string} remote */
export function repositoryOf(remote) {
  return /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(remote.trim())?.[1] || null;
}

/**
 * What the runs say: the newest finished one decides; cancelled and skipped runs say nothing.
 * @param {Run[]} runs newest first
 * @returns {Verdict}
 */
export function runVerdict(runs) {
  const about = (/** @type {Run} */ r) => `${r.head_sha.slice(0, 10)}, ${r.created_at.slice(0, 10)}`;
  const finished = runs.filter((r) => r.status === 'completed' && (r.conclusion === 'success' || FAILED.has(r.conclusion || '')));
  const last = finished[0];
  if (!last) return { state: 'unknown', lines: ["GitHub lists no finished test run on main"] };
  const newer = runs.indexOf(last) > 0 && runs[0]?.status !== 'completed' ? [`a newer run has not finished (${about(/** @type {Run} */ (runs[0]))})`] : [];
  if (last.conclusion === 'success') return { state: 'passed', run: last, lines: [`GitHub's last test run on main passed (${about(last)})`, ...newer] };
  const passed = finished.findIndex((r) => r.conclusion === 'success');
  const row = passed < 0 ? finished : finished.slice(0, passed);
  const since = passed < 0 ? `none of the last ${finished.length} finished runs passed` : `${row.length} failed in a row; the last to pass was ${about(/** @type {Run} */ (finished[passed]))}`;
  return { state: 'failed', run: last, lines: [`GitHub's last test run on main FAILED (${about(last)})`, since, last.html_url, ...newer] };
}

/**
 * Ask GitHub.
 * @param {string | null} repository
 * @param {(url: string) => Promise<any>} ask
 * @returns {Promise<Verdict>}
 */
export async function lastRun(repository, ask) {
  if (!repository) return { state: 'unknown', lines: ['this copy has no GitHub address (git remote origin)'] };
  const api = `https://api.github.com/repos/${repository}/actions`;
  /** @type {Verdict} */
  let verdict;
  try {
    const { workflow_runs: runs } = await ask(`${api}/workflows/ci.yml/runs?branch=main&event=push&per_page=100`);
    verdict = runVerdict(runs);
  } catch (error) {
    return { state: 'unknown', lines: [`GitHub could not be asked about the last test run (${/** @type {Error} */ (error).message})`] };
  }
  if (verdict.state !== 'failed' || !verdict.run) return verdict;
  try {
    const { jobs } = await ask(`${api}/runs/${verdict.run.id}/jobs?per_page=100`);
    const names = jobs.filter((/** @type {Run} */ j) => FAILED.has(j.conclusion || '')).map((/** @type {{ name: string }} */ j) => j.name);
    if (names.length) verdict.lines.push(`failed: ${names.join(', ')}`);
  } catch { /* the verdict stands without the names */ }
  return verdict;
}

/** @param {string} url */
async function askGitHub(url) {
  const answer = await fetch(url, { signal: AbortSignal.timeout(WAIT_MS) });
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  return answer.json();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let remote = '';
  try { remote = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { /* none: said below */ }
  const { state, lines } = await lastRun(repositoryOf(remote), askGitHub);
  const [first, ...rest] = lines;
  console.log(`${state === 'passed' ? 'OK' : 'WARNING'}: ${first}`);
  for (const line of rest) console.log(`  ${line}`);
  process.exitCode = state === 'passed' ? 0 : state === 'failed' ? 1 : 2;
}
