// No Playwright config silently reuses a server already on its port. The port is fixed (the data
// host's CORS rules allow only a few), so a server left there by another checkout or worktree
// serves that checkout's bundle, and a suite passes or fails against code it was not given:
// 7 Nov 2026 for the browser suite, and 28 Nov 2026 for the catalogue suite, whose ten W19
// grouped-election tests failed on main against a worktree's party-strip build. Reuse is opt-in,
// with PW_REUSE_SERVER=1, for a server started from the same checkout.
//
//   node --test playwright-configs-server-reuse.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const configs = execFileSync('git', ['ls-files', '*playwright*.config.cjs', '*playwright*.config.js'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').map((line) => line.trim()).filter(Boolean);
const require = createRequire(import.meta.url);

/** A config as Playwright reads it, with PW_REUSE_SERVER set to `reuse` (or unset). */
function load(rel, reuse) {
  const file = path.join(ROOT, rel);
  const saved = process.env.PW_REUSE_SERVER;
  if (reuse === undefined) delete process.env.PW_REUSE_SERVER;
  else process.env.PW_REUSE_SERVER = reuse;
  try {
    delete require.cache[require.resolve(file)];
    return require(file);
  } finally {
    if (saved === undefined) delete process.env.PW_REUSE_SERVER;
    else process.env.PW_REUSE_SERVER = saved;
  }
}

/** @param {any} config */
const servers = (config) => [config.webServer].flat().filter(Boolean);

test('the repository has Playwright configs with a web server', () => {
  assert.ok(configs.length >= 3, configs.join(', '));
  assert.ok(configs.some((rel) => servers(load(rel)).length), 'at least one starts a server');
});

test('no config reuses a server on its port unless PW_REUSE_SERVER=1', () => {
  const reusing = configs.flatMap((rel) => servers(load(rel)).filter((s) => s.reuseExistingServer).map(() => rel));
  assert.deepEqual(reusing, [], 'reuseExistingServer must be process.env.PW_REUSE_SERVER === \'1\' (or false)');
});

test('PW_REUSE_SERVER=1 lets a config reuse a server started from the same checkout', () => {
  for (const rel of configs) {
    for (const server of servers(load(rel, '1'))) {
      assert.equal(typeof server.reuseExistingServer, 'boolean', rel);
    }
  }
  const catalogue = configs.find((rel) => rel.includes('catalogue'));
  assert.ok(catalogue, 'the catalogue suite has a config');
  assert.equal(servers(load(catalogue, '1'))[0].reuseExistingServer, true);
});
