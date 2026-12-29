// The order a folder goes up in: no published list ever names a file that is not there yet.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isList, runSteps, uploadSteps } from '../../scripts/lib/r2-upload-order.mjs';

const P = 'data/elections-open-data/v1/';
const files = ['index.json', 'README.txt', 'elections/a.json', 'elections/a-share-alike.csv', 'bulk/x.csv.gz', 'sub/manifest.json'];
const key = (/** @type {string} */ f) => P + f;

test('new addresses first, then the files that replace one, the lists last', () => {
  const published = new Set(['index.json', 'README.txt', 'elections/a.json', 'bulk/x.csv.gz'].map(key));
  assert.deepEqual(uploadSteps(files, key, published), [
    { name: 'new', items: ['elections/a-share-alike.csv'] },
    { name: 'changed', items: ['README.txt', 'elections/a.json', 'bulk/x.csv.gz'] },
    { name: 'lists', items: ['index.json', 'sub/manifest.json'] },
  ]);
});

test('the lists are last when what is published is not known, and a file merely ending in index.json is no list', () => {
  assert.deepEqual(uploadSteps(files, key, new Set()).map((s) => s.name), ['new', 'lists']);
  assert.equal(isList('data/a/not-index.json'), false);
  assert.equal(isList('index.json'), true);
});

test('a failed file stops the run before the lists', async () => {
  const steps = uploadSteps(files, key, new Set([key('README.txt')]));
  /** @type {string[]} */
  const run = [];
  const result = await runSteps(steps, async (items, name) => { run.push(name); return name === 'changed' ? 1 : 0; });
  assert.deepEqual(run, ['new', 'changed']);
  assert.deepEqual(result, { failed: 1, notRun: ['lists'] });
  assert.deepEqual(await runSteps(steps, async () => 0), { failed: 0, notRun: [] });
});
