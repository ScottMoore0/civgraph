// The second-copy tool's engine (scripts/lib/verified-copy.mjs), on invented files in a temporary
// folder: it only adds, it proves what it added, and it stays out of links and RESTRICTED folders.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { copyAll, listFiles, readManifest, verifyAll } from '../../scripts/lib/verified-copy.mjs';

let base = '';
let from = '';
let to = '';
let manifest = '';
beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), 'verified-copy-')).replace(/\\/g, '/');
  from = `${base}/source`;
  to = `${base}/disk/id/source`;
  manifest = `${base}/disk/_manifests/id.tsv`;
  mkdirSync(`${from}/inner`, { recursive: true });
  writeFileSync(`${from}/a.txt`, 'alpha');
  writeFileSync(`${from}/inner/b.txt`, 'beta');
});
afterEach(() => rmSync(base, { recursive: true, force: true }));
const run = () => copyAll([{ from, to }], { manifest });

test('every file is copied and in the manifest with its checksum, and nothing else is left behind', async () => {
  const done = await run();
  assert.deepEqual([done.copied, done.already, done.different, done.failed, done.files], [2, 0, 0, 0, 2]);
  assert.equal(readFileSync(`${to}/inner/b.txt`, 'utf8'), 'beta');
  assert.equal(Math.round(statSync(`${to}/a.txt`).mtimeMs), Math.round(statSync(`${from}/a.txt`).mtimeMs));
  assert.equal(readManifest(manifest).get(`${to}/a.txt`.toLowerCase())?.sha256, '8ed3f6ad685b959ead7022518e1af76cd816f8e8ec7ccdda1ed4018e8f2223f8');
  assert.deepEqual(readdirSync(to).sort(), ['a.txt', 'inner'], 'no temporary file');
});

test('a second run copies nothing; a new file is added', async () => {
  await run();
  assert.deepEqual([(await run()).copied, (await run()).already], [0, 2]);
  writeFileSync(`${from}/c.txt`, 'gamma');
  const again = await run();
  assert.deepEqual([again.copied, again.already, again.files], [1, 2, 3]);
});

test('a run that was stopped is taken up again: its half-written file is redone', async () => {
  mkdirSync(to, { recursive: true });
  writeFileSync(`${to}/a.txt.civgraph-part`, 'alp');
  await run();
  assert.equal(readFileSync(`${to}/a.txt`, 'utf8'), 'alpha');
  assert.ok(!existsSync(`${to}/a.txt.civgraph-part`));
});

test('a changed file is reported and never overwritten, whether its size changed or not', async () => {
  await run();
  for (const text of ['alpha, longer', 'ALPHA']) {
    writeFileSync(`${from}/a.txt`, text);
    const again = await run();
    assert.equal(again.different, 1);
    assert.match(again.problems[0], /^different: .*a\.txt/);
    assert.equal(readFileSync(`${to}/a.txt`, 'utf8'), 'alpha');
  }
});

test('links are not followed and a RESTRICTED folder is not entered', async (t) => {
  mkdirSync(`${base}/outside`);
  writeFileSync(`${base}/outside/secret.txt`, 'no');
  mkdirSync(`${from}/RESTRICTED - no agent access without owner permission`);
  writeFileSync(`${from}/RESTRICTED - no agent access without owner permission/x.txt`, 'no');
  try { symlinkSync(`${base}/outside`, `${from}/joined`, 'junction'); } catch { t.skip('no links here'); return; }
  const { files, skipped } = listFiles(from, to);
  assert.deepEqual(files.map((f) => path.basename(f.from)), ['a.txt', 'b.txt']);
  assert.deepEqual(skipped.map((s) => s.why).sort(), ['link', 'restricted']);
  await run();
  assert.deepEqual(readdirSync(to).sort(), ['a.txt', 'inner']);
  assert.match(readFileSync(manifest, 'utf8'), /#skipped link/);
});

test('a saved sign-in is left out; a file that only has such a word in its name is not', () => {
  for (const name of ['session_cookies.json', 'cookies.txt', '.env.local', 'session-2012.xml', 'cookies-and-privacy.html']) writeFileSync(`${from}/${name}`, 'x');
  const { files, skipped } = listFiles(from, to);
  assert.deepEqual(skipped.map((s) => [s.why, path.basename(s.path)]), [['sign-in', '.env.local'], ['sign-in', 'cookies.txt'], ['sign-in', 'session_cookies.json']]);
  assert.deepEqual(files.map((f) => path.basename(f.from)), ['a.txt', 'cookies-and-privacy.html', 'b.txt', 'session-2012.xml']);
});

test('checking again finds a copy that has changed or gone', async () => {
  await run();
  assert.deepEqual((await verifyAll(manifest)).problems, []);
  writeFileSync(`${to}/a.txt`, 'alphA');
  rmSync(`${to}/inner/b.txt`);
  const { problems } = await verifyAll(manifest);
  assert.equal(problems.length, 2);
  assert.match(problems.join('\n'), /cannot be read: .*b\.txt[\s\S]*does not match: .*a\.txt/);
});

test('the manifests of 23 December, without the source times, are read', async () => {
  await run();
  const old = readFileSync(manifest, 'utf8').split('\n').map((l) => l.split('\t').slice(0, 5).join('\t')).join('\n');
  writeFileSync(manifest, old);
  assert.equal(readManifest(manifest).size, 2);
  assert.deepEqual([(await run()).already, (await run()).different], [2, 0]);
});
