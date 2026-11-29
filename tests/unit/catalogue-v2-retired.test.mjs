// The ?catalogue=v2 preview is retired (owner, 28 Nov 2026): its document (data/database/maps-v2.json,
// a hand-mirrored snapshot of 1,035 maps when the catalogue had 1,134), its loader and its build
// scripts (scripts/build/catalogue-taxonomy/) are gone, and no code reads or writes it again.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SELF = path.relative(ROOT, fileURLToPath(import.meta.url)).replaceAll('\\', '/');
// The one place that records the retirement in a comment.
const NOTE = 'packages/map/src/data-service.js';

/** @param {string} dir @returns {string[]} */
function files(dir) {
  /** @type {string[]} */
  const out = [];
  for (const e of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) {
      if (!['node_modules', 'build', 'fixtures'].includes(e.name)) out.push(...files(rel));
    } else if (/\.(m?js|cjs|ts|html|json)$/.test(e.name)) out.push(rel);
  }
  return out;
}

test('the document and the taxonomy scripts are gone', () => {
  assert.equal(existsSync(path.join(ROOT, 'data/database/maps-v2.json')), false);
  assert.equal(existsSync(path.join(ROOT, 'scripts/build/catalogue-taxonomy')), false);
});

test('no code, page, config or test reads the preview', () => {
  const hits = ['packages', 'functions', 'scripts', 'site', 'tests', 'config', 'tools']
    .filter((dir) => existsSync(path.join(ROOT, dir)))
    .flatMap(files)
    .filter((rel) => rel !== SELF && rel !== NOTE)
    .filter((rel) => /maps-v2\.json|catalogue=v2|catalogueV2Requested|catalogue-taxonomy/.test(readFileSync(path.join(ROOT, rel), 'utf8')));
  assert.deepEqual(hits, []);
  assert.doesNotMatch(readFileSync(path.join(ROOT, NOTE), 'utf8'), /catalogueV2Requested|loadJson\('data\/database\/maps-v2\.json'\)/);
});
