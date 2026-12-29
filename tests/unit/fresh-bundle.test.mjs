// The browser suites refuse a map app bundle that does not match its sources
// (scripts/lib/app-bundle-stamp.mjs, scripts/check/browser/fresh-bundle.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import freshBundle, { usesThisBundle } from '../../scripts/check/browser/fresh-bundle.mjs';
import { bundleProblem, bundleStamp } from '../../scripts/lib/app-bundle-stamp.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..');
const SOURCE = 'packages/map/app/app.js';
const CHUNK = 'site/app/build/chunks/strip-ABC.js';

/** A checkout with a bundle just built from its sources; `stamp: false` leaves the stamp out. */
function checkout(t, { stamp = true } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'fresh-bundle-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (rel, text) => { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), text); };
  write(SOURCE, 'import("./strip.js")');
  write('packages/map/app/strip.js', 'export default 1');
  write('site/app/build/app.bundle.js', 'import("./chunks/strip-ABC.js")');
  write(CHUNK, 'export default 1');
  const built = bundleStamp(root, {
    sources: [SOURCE, 'packages\\map\\app\\strip.js', '<define:X>', 'node_modules/a/b.js', '../main/node_modules/a/b.js', 'C:/main/node_modules/a/b.js'],
    outputs: ['site\\app\\build\\app.bundle.js', CHUNK],
  });
  write('site/app/build/metafile.json', JSON.stringify({ inputs: {}, outputs: {}, ...(stamp ? { built } : {}) }));
  return { root, write, built };
}

test('a bundle that matches its sources passes, whatever the dates say', (t) => {
  const { root, built } = checkout(t);
  assert.deepEqual(Object.keys(built.sources), [SOURCE, 'packages/map/app/strip.js'], 'defines and node_modules are left out');
  assert.equal(bundleProblem(root), null);
  utimesSync(path.join(root, SOURCE), new Date(2100, 0), new Date(2100, 0));
  assert.equal(bundleProblem(root), null, 'a new date on the same source is no change');
});

test('a changed or removed source is refused, by name, with the command to run', (t) => {
  const { root, write } = checkout(t);
  write(SOURCE, 'import("./strap.js")'); // the same length: size alone would miss it
  assert.match(bundleProblem(root), /out of date: changed since it was built: packages\/map\/app\/app\.js\.\n.*node scripts\/build\/app-bundle\.mjs/);
  rmSync(path.join(root, 'packages/map/app/strip.js'));
  assert.match(bundleProblem(root), /app\.js, packages\/map\/app\/strip\.js/);
});

test('a missing or changed chunk is refused', (t) => {
  const { root, write } = checkout(t);
  write(CHUNK, 'export default 2');
  assert.match(bundleProblem(root), /missing or not as built: site\/app\/build\/chunks\/strip-ABC\.js/);
  rmSync(path.join(root, CHUNK));
  assert.match(bundleProblem(root), /missing or not as built: site\/app\/build\/chunks\/strip-ABC\.js/);
});

test('a bundle that does not say what it was built from is refused; no bundle at all is not', (t) => {
  const { root } = checkout(t, { stamp: false });
  assert.match(bundleProblem(root), /does not say which sources/);
  writeFileSync(path.join(root, 'site/app/build/metafile.json'), '{"inputs"');
  assert.match(bundleProblem(root), /does not say which sources/);
  rmSync(path.join(root, 'site'), { recursive: true });
  assert.equal(bundleProblem(root), null, 'a clean checkout');
});

test('CI and a run against another site are left alone', () => {
  assert.equal(usesThisBundle({}), true);
  assert.equal(usesThisBundle({ PARITY_BASE_URL: 'http://127.0.0.1:5077' }), true);
  assert.equal(usesThisBundle({ PARITY_BASE_URL: 'https://civgraph.net' }), false);
  assert.equal(usesThisBundle({ CI: 'true' }), false);
});

test('every Playwright config has the guard', () => {
  const require = createRequire(import.meta.url);
  const configs = execFileSync('git', ['ls-files', '*playwright*.config.cjs'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.ok(configs.length >= 4, configs.join(', '));
  for (const rel of configs) assert.equal(require(path.join(ROOT, rel)).globalSetup, path.join(ROOT, 'scripts', 'check', 'browser', 'fresh-bundle.mjs'), rel);
  assert.equal(typeof freshBundle, 'function');
});
