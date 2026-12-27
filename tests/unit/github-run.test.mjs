// Whether GitHub's last test run on main passed (scripts/check/github-run.mjs), on fixture answers: no
// test asks GitHub. And publish.sh asks it first, dry or real, and goes on whatever the answer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { lastRun, repositoryOf, runVerdict } from '../../scripts/check/github-run.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const run = (/** @type {string | null} */ conclusion, /** @type {number} */ day, status = 'completed') => ({ id: day, status, conclusion, created_at: `2026-12-${day}T02:00:00Z`, head_sha: `${day}`.repeat(20), html_url: `https://example.test/${day}` });

test('the newest finished run decides, and a failure says for how long', () => {
  assert.equal(runVerdict([run('success', 26), run('failure', 25)]).state, 'passed');
  const failed = runVerdict([run('failure', 26), run('cancelled', 25), run('timed_out', 24), run('success', 23), run('failure', 22)]);
  assert.equal(failed.state, 'failed');
  assert.match(failed.lines.join('\n'), /FAILED \(2626262626, 2026-12-26\)\n2 failed in a row; the last to pass was 2323232323, 2026-12-23\nhttps:\/\/example\.test\/26/);
  assert.match(runVerdict([run('failure', 26), run('failure', 25)]).lines.join(), /none of the last 2 finished runs passed/);
});

test('a run still going, or cancelled, is no pass and hides no failure', () => {
  const verdict = runVerdict([run(null, 26, 'in_progress'), run('failure', 25)]);
  assert.equal(verdict.state, 'failed');
  assert.match(verdict.lines.join(), /a newer run has not finished \(2626262626/);
  assert.equal(runVerdict([run('cancelled', 26)]).state, 'unknown');
  assert.equal(runVerdict([]).state, 'unknown');
});

test('it names the failed jobs; no answer is unknown, never a pass', async () => {
  /** @type {string[]} */
  const asked = [];
  const verdict = await lastRun('a/b', async (url) => {
    asked.push(url);
    return url.includes('/jobs') ? { jobs: [{ name: 'check', conclusion: 'failure' }, { name: 'build', conclusion: 'success' }] } : { workflow_runs: [run('failure', 26)] };
  });
  assert.equal(verdict.lines.at(-1), 'failed: check');
  assert.deepEqual(asked.map((url) => url.replace(/\?.*/, '')), ['https://api.github.com/repos/a/b/actions/workflows/ci.yml/runs', 'https://api.github.com/repos/a/b/actions/runs/26/jobs']);
  const down = async () => { throw new Error('HTTP 503'); };
  assert.deepEqual(await lastRun('a/b', down), { state: 'unknown', lines: ['GitHub could not be asked about the last test run (HTTP 503)'] });
  assert.equal((await lastRun(null, down)).state, 'unknown');
  assert.equal((await lastRun('a/b', async () => ({ message: 'moved' }))).state, 'unknown', 'an answer of another shape');
});

test('the repository is read from the remote, in either form', () => {
  assert.deepEqual(['https://github.com/Some-One/a.site.git\n', 'git@github.com:Some-One/a.site.git', 'https://github.com/Some-One/a.site', 'https://example.test/a/b.git', ''].map(repositoryOf), ['Some-One/a.site', 'Some-One/a.site', 'Some-One/a.site', null, null]);
});

test('publish.sh asks before anything else, on every path, and a failed run does not stop it', () => {
  const sh = readFileSync(path.join(ROOT, 'scripts/publish/publish.sh'), 'utf8').split(/\r?\n/);
  const calls = sh.map((line, i) => ({ line, i })).filter(({ line }) => line.includes('github-run.mjs') && !line.startsWith('#'));
  assert.equal(calls.length, 1);
  const { line, i } = /** @type {{ line: string, i: number }} */ (calls[0]);
  assert.equal(line, 'node scripts/check/github-run.mjs || true', 'at the left margin: not inside a test for --dry-run');
  assert.ok(i < sh.findIndex((l) => l.startsWith('stage start')), 'before the first stage');
});
