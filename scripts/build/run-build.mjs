#!/usr/bin/env node
// @ts-check
/**
 * Concurrent DAG runner for `npm run build`.
 *
 * Replaces the 22-step sequential `node ... && ...` shell chain in package.json while keeping
 * every individual build script unchanged and directly runnable. Steps with disjoint file outputs
 * execute concurrently up to a bounded worker limit; every read/write dependency edge is explicit.
 *
 * Pure Node (no native or third-party dependencies), 100% Cloudflare Pages compatible.
 */
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAX_CONCURRENCY = Math.max(2, Math.min(8, os.cpus().length || 4));

/**
 * @typedef {{ id: string, script: string, after?: readonly string[] }} BuildStep
 */

/** @type {readonly BuildStep[]} */
export const BUILD_STEPS = Object.freeze([
  // Independent roots
  { id: 'data-entries', script: 'scripts/build/data-entries.mjs' },
  { id: 'page-templates', script: 'scripts/build/page-templates.mjs' },
  { id: 'public-prefixes', script: 'scripts/build/public-prefixes.mjs' },
  { id: 'corpus-index', script: 'scripts/build/corpus-index.mjs' },
  { id: 'thumbnails-manifest', script: 'packages/maps-pipeline/src/thumbnails/manifest.mjs' },
  { id: 'chunked-map-bounds', script: 'scripts/check/rules/chunked-map-bounds.mjs' },
  { id: 'elections-styles', script: 'scripts/build/elections-app/styles.mjs' },
  { id: 'i18n-place-name-fields', script: 'scripts/i18n/build-place-name-fields.mjs' },

  // Catalogue / render metadata chain (shares maps.json / maps-test.json)
  { id: 'sync-catalogue-display', script: 'scripts/build/sync-catalogue-display-fields.mjs', after: ['chunked-map-bounds'] },
  { id: 'render-time-series', script: 'scripts/build/build-render-time-series-chains.mjs', after: ['sync-catalogue-display'] },
  { id: 'agent-index', script: 'scripts/build/agent-index.mjs', after: ['data-entries', 'render-time-series'] },
  { id: 'i18n-map-name-overlay', script: 'scripts/i18n/build-map-name-overlay.mjs', after: ['render-time-series'] },
  { id: 'i18n-bundles', script: 'scripts/i18n/build-i18n.mjs', after: ['i18n-map-name-overlay'] },
  { id: 'metadata-shards', script: 'scripts/build/build-test2-metadata-shards.mjs', after: ['render-time-series'] },

  // HTML partials, import maps and Browse/App cache tokens (disjoint from site/maps/index.html)
  { id: 'site-partials', script: 'scripts/build/build-site-partials.mjs', after: ['page-templates'] },
  { id: 'stamp-import-maps', script: 'scripts/build/stamp-import-maps.mjs', after: ['site-partials'] },
  { id: 'browse-cache-tokens', script: 'scripts/check/rules/browse-cache-tokens.mjs', after: ['stamp-import-maps', 'elections-styles'] },

  // MapLibre shell & app bundle chain (stamps site/index.html + site/maps/index.html in fixed-point order)
  { id: 'shell-assets', script: 'scripts/build/shell-assets.mjs', after: ['site-partials', 'metadata-shards', 'thumbnails-manifest'] },
  { id: 'app-bundle', script: 'scripts/build/app-bundle.mjs', after: ['shell-assets'] },
  { id: 'notices', script: 'scripts/build/notices.mjs', after: ['app-bundle'] },
  { id: 'perf-dashboard', script: 'scripts/build/build-test2-performance-dashboard.mjs', after: ['app-bundle'] },
  { id: 'promote-test2-root', script: 'scripts/build/promote-test2-root.mjs', after: ['app-bundle'] },
]);

/**
 * Run one Node build script and capture its output so concurrent steps do not interleave lines.
 * @param {BuildStep} step
 * @returns {Promise<{ step: BuildStep, stdout: string, stderr: string }>}
 */
function runStep(step) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(REPO_ROOT, step.script)], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += String(chunk); });
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve({ step, stdout, stderr });
      else {
        const err = new Error(`Build step "${step.id}" (${step.script}) exited with code ${code}`);
        /** @type {Error & { stdout?: string, stderr?: string }} */ (err).stdout = stdout;
        /** @type {Error & { stdout?: string, stderr?: string }} */ (err).stderr = stderr;
        reject(err);
      }
    });
  });
}

/**
 * Execute the build DAG concurrently while respecting every `after` edge.
 * @param {readonly BuildStep[]} steps
 */
export async function runBuildDag(steps = BUILD_STEPS) {
  const stepById = new Map(steps.map((s) => [s.id, s]));
  for (const step of steps) {
    for (const dep of step.after || []) {
      if (!stepById.has(dep)) throw new Error(`Unknown build dependency "${dep}" on step "${step.id}"`);
    }
  }

  /** @type {Set<string>} */
  const done = new Set();
  /** @type {Set<string>} */
  const started = new Set();
  /** @type {Set<Promise<void>>} */
  const running = new Set();
  /** @type {Error | null} */
  let firstError = null;

  const readySteps = () => steps.filter((s) => !started.has(s.id) && (s.after || []).every((dep) => done.has(dep)));

  while (done.size < steps.length) {
    if (firstError) break;
    const ready = readySteps();
    while (!firstError && running.size < MAX_CONCURRENCY && ready.length > 0) {
      const next = /** @type {BuildStep} */ (ready.shift());
      started.add(next.id);
      const task = runStep(next).then(({ stdout, stderr }) => {
        if (stdout) process.stdout.write(stdout);
        if (stderr) process.stderr.write(stderr);
        done.add(next.id);
      }).catch((error) => {
        if (!firstError) firstError = error instanceof Error ? error : new Error(String(error));
      }).finally(() => {
        running.delete(task);
      });
      running.add(task);
    }
    if (running.size === 0) {
      if (!firstError) {
        const remaining = steps.filter((s) => !done.has(s.id)).map((s) => s.id);
        firstError = new Error(`Build DAG deadlock: remaining steps ${remaining.join(', ')}`);
      }
      break;
    }
    await Promise.race(running);
  }

  await Promise.allSettled(running);
  if (firstError) {
    const detailed = /** @type {Error & { stdout?: string, stderr?: string }} */ (firstError);
    if (detailed.stdout) process.stdout.write(detailed.stdout);
    if (detailed.stderr) process.stderr.write(detailed.stderr);
    throw firstError;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runBuildDag().catch((error) => {
    console.error(`FAIL: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
