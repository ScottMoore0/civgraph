/**
 * The design-system gallery draws without npm run build: every stylesheet, module and script a
 * specimen loads by URL is served from a tracked file, never from a build's output. CI's visual job
 * runs no app build, and from 6 to 26 December 2026 its four gallery tests failed because the STV
 * viewer's specimen loaded /app/js/jquery-shim.js, a copy that build makes.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SCRIPTS } from '../../packages/ui/assets/gallery/stv-viewer-specimen.js';
import { APP_SPECIMENS } from '../../packages/ui/src/gallery/route.js';

const served = Object.entries(/** @type {Record<string, string>} */ (JSON.parse(readFileSync('packages/served.json', 'utf8'))))
  .filter(([key]) => key !== '//');
const tracked = new Set(execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'site', 'packages', 'src'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n'));

/** The tracked file a served path comes from, or null when only a build makes it. */
function sourceOf(url) {
  const at = url.replace(/^\//, '').replace(/\?.*$/, '');
  for (const [key, source] of served) {
    const file = key.endsWith('/') ? (at.startsWith(key) ? source + at.slice(key.length) : null) : at === key ? source : null;
    if (file && tracked.has(file)) return file;
  }
  return tracked.has(`site/${at}`) ? `site/${at}` : null;
}

test('every file a gallery specimen loads is in the tree, not a build output', () => {
  const urls = new Set([...SCRIPTS, ...APP_SPECIMENS.flatMap((s) => [...(s.stylesheets || []), ...(s.module ? [s.module] : [])])]);
  assert.ok(urls.size > 5);
  assert.deepEqual([...urls].filter((url) => !sourceOf(url)), []);
  assert.equal(sourceOf('/app/js/jquery-shim.js'), null, 'the copy the app build makes is not a source');
});
