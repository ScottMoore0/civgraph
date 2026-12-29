// @ts-check
/** What a refresh of the public election files changes, and when the owner is asked first. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileKind, licenceChanges, LIMITS, reasonsToAsk, refreshPlan, uploadCounts } from '../../scripts/lib/downloads-refresh.mjs';

const f = (/** @type {string} */ md5, size = 100) => ({ md5, size });
const published = new Map([['index.json', f('a')], ['elections/dail__1969-06-18.csv', f('b')], ['elections/dail__1969-06-18.json', f('c')], ['elections/old__1950-01-01.csv', f('d')]]);

test('files are compared by content, and one no longer made is listed, not forgotten', () => {
  const plan = refreshPlan(new Map([['index.json', f('z')], ['elections/dail__1969-06-18.csv', f('b')], ['elections/dail__1969-06-18.json', f('e', 99)], ['elections/new__1951-01-01.csv', f('g')]]), published);
  assert.deepEqual([plan.added.map((x) => x.key), plan.changed.map((x) => x.key), plan.gone.map((x) => x.key), plan.unchanged],
    [['elections/new__1951-01-01.csv'], ['elections/dail__1969-06-18.json', 'index.json'], ['elections/old__1950-01-01.csv'], 1]);
  assert.deepEqual(uploadCounts(plan), { new: 1, changed: 1, lists: 1, bytes: 299 });
  assert.deepEqual(reasonsToAsk(plan, { published: published.keys(), licences: [] }), [], 'a routine refresh');
});

test('the owner is asked about a new kind of file, a change of licence, many deletions and a file that shrinks', () => {
  assert.equal(fileKind('elections/dail__1969-06-18-share-alike-counts.csv'), 'elections/*-share-alike-counts.csv');
  const ask = (/** @type {Map<string, any>} */ made, /** @type {Map<string, any>} */ was, /** @type {any} */ licences = []) => reasonsToAsk(refreshPlan(made, was), { published: was.keys(), licences }).join('\n');
  assert.match(ask(new Map([...published, ['elections/dail__1969-06-18.xlsx', f('x')]]), published), /not published before: elections\/\*\.xlsx/);
  assert.match(ask(published, published, [{ contest: 'x', was: 'cc-by', is: 'share-alike' }]), /1 contest\(s\) change licence/);
  assert.match(ask(published, published, null), /not on this computer/);
  const many = new Map(Array.from({ length: LIMITS.deletions + 1 }, (_, i) => [`elections/e${i}.csv`, f('m')]));
  assert.match(ask(published, new Map([...published, ...many])), /51 files would be deleted/);
  assert.match(ask(new Map([...published, ['index.json', f('q', 94)]]), published), /1 file\(s\) shrink by more than 5%/);
  assert.equal(ask(new Map([...published, ['index.json', f('q', 95)]]), published), '');
});

test('a contest is followed by its election and name, whatever its number', () => {
  const c = (/** @type {string} */ contest, /** @type {'cc-by' | 'share-alike'} */ licence) => ({ election_key: 'dail__1969-06-18', contest, licence });
  assert.deepEqual(licenceChanges([c('Mayo East', 'cc-by'), c('Mayo West', 'cc-by')], [c('Mayo West', 'share-alike'), c('Mayo East', 'cc-by'), c('New', 'share-alike')]),
    [{ contest: 'dail__1969-06-18 | Mayo West', was: 'cc-by', is: 'share-alike' }]);
});

test('the refresh is not part of a publish, and never deletes', () => {
  assert.ok(!readFileSync('scripts/publish/publish.sh', 'utf8').includes('downloads-refresh'));
  assert.ok(!/store\.delete|\.remove\(|unlink|rmSync/.test(readFileSync('scripts/publish/downloads-refresh.mjs', 'utf8')));
});
