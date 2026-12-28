/**
 * The Playwright configs' globalSetup: refuse to test an out-of-date map app bundle. On 28 Dec 2026
 * half the browser suite ran on main against a bundle older than its sources. CI builds the bundle
 * in the same job, and a run against another site (PARITY_BASE_URL) does not use this checkout's.
 */
import path from 'node:path';
import { bundleProblem } from '../../lib/app-bundle-stamp.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..', '..');

/** @param {NodeJS.ProcessEnv} [env] */
export function usesThisBundle(env = process.env) {
  return !env['CI'] && /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(env['PARITY_BASE_URL'] || 'http://127.0.0.1');
}

export default function freshBundle() {
  const problem = usesThisBundle() ? bundleProblem(ROOT) : null;
  if (problem) throw new Error(problem);
}
