// The map app's lazy stylesheets (packages/map/src/lazy-stylesheet.mjs): the rules of views whose
// code is a lazily loaded chunk stay out of the entry CSS (check:test2's "Entry CSS" budget), the
// build makes every sheet a view asks for, and the views' rules are not also in test2.css.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { REPO_ROOT } from '@civgraph/config/node';
import { lazyStylesheetUrl, loadLazyStylesheet } from '@civgraph/map/lazy-stylesheet.mjs';

const MAP = path.join(REPO_ROOT, 'packages', 'map');

/** @param {string} dir @returns {string[]} */
const sources = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const full = path.join(dir, e.name);
  if (e.isDirectory()) return sources(full);
  return /\.(m?js)$/.test(e.name) ? [full] : [];
});

const built = (() => {
  const src = readFileSync(path.join(REPO_ROOT, 'scripts', 'build', 'app-bundle.mjs'), 'utf8');
  const list = src.match(/buildLazyStylesheets\(\[([^\]]*)\]\)/);
  assert.ok(list, 'app-bundle.mjs builds the lazy sheets');
  return [...String(list[1]).matchAll(/'([^']+)'/g)].map((m) => String(m[1]));
})();

test('every lazy sheet a view loads is built, and every built sheet is loaded and exists', () => {
  const asked = new Set();
  for (const file of [...sources(path.join(MAP, 'src')), ...sources(path.join(MAP, 'app'))]) {
    for (const m of readFileSync(file, 'utf8').matchAll(/loadLazyStylesheet\('([^']+)'\)/g)) asked.add(m[1]);
  }
  assert.deepEqual([...asked].sort(), [...built].sort());
  for (const name of built) assert.ok(existsSync(path.join(MAP, 'app', `${name}.css`)), name);
});

test('a lazy sheet\'s rules are not also in the entry CSS (test2.css)', () => {
  const entry = readFileSync(path.join(MAP, 'app', 'test2.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const prefix of ['.stv-transfers', '.stv-flow', '.test2-election-trends', '.trend-']) {
    assert.ok(!entry.includes(prefix), `${prefix} rules belong in a lazy sheet`);
  }
});

test('outside the bundle there is no sheet to load, and loading resolves at once', async () => {
  assert.equal(lazyStylesheetUrl('stv-transfers'), '');
  await loadLazyStylesheet('stv-transfers');
});
