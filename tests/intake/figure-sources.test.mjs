// intake validate: new work says which source each figure came from; what is already in the
// repository is not asked (packages/intake/src/figure-sources.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadBatch, validateBatch } from '@civgraph/intake/batch.mjs';
import { makeBatch, makeRepo, writeFile } from './helpers.mjs';

const SOURCE = { title: 'Belfast Gazette, 5 January 1923, p. 9' };
const OTHER = { title: 'Northern Whig, 6 January 1923, p. 5' };
const CONTEST = 'council/1923-01-15/ward-a.json';
const FIXES = 'data/elections/corrections/source-checked-fixes.json';
const STATISTICS = 'data/database/data-entries/new.json';

/** What validate says of a batch with one operation. */
function errorsOf(operation, files, inRepo = {}) {
  const repo = makeRepo();
  const { dir } = makeBatch({ operations: [{ id: 'op', ...operation }] });
  for (const [to, body] of Object.entries(files)) writeFile(dir, to, body);
  for (const [to, body] of Object.entries(inRepo)) writeFile(repo, to, body);
  return validateBatch(loadBatch(dir, { repo })).errors.join('\n');
}
const contest = (body, inRepo) => errorsOf({ type: 'election-sources', fromDir: 'elections' }, { [`elections/${CONTEST}`]: body }, inRepo);
const correction = (record, inRepo) => errorsOf({ type: 'corrections', target: FIXES, records: 'fixes.json', key: ['sourceFile'] }, { 'fixes.json': [{ sourceFile: CONTEST, ...record }] }, { [FIXES]: { records: [] }, ...inRepo });
const statistic = (entry, inRepo) => errorsOf({ type: 'copy-files', files: [{ from: 'new.json', to: STATISTICS }] }, { 'new.json': { dataEntries: [entry] } }, inRepo);
const poll = { op: 'set', path: 'meta.electorate', value: 900 };

test('a contest file: refused without a source, without a statement, and with a wrong one', () => {
  assert.match(contest({ candidates: [] }), /op: data\/elections-source\/data\/elections\/council\/1923-01-15\/ward-a\.json names no source/);
  assert.match(contest({ source: SOURCE }), /does not say which source each figure came from: add "figureSources": \{ "all": 1 \}/);
  assert.match(contest({ source: SOURCE, figureSources: { all: 2 } }), /figureSources says all is from citation 2, but there is 1 citation/);
  assert.equal(contest({ source: SOURCE, figureSources: { all: 1 } }), '');
});

test('a contest file already in the repository is asked only when it changes', () => {
  const old = { source: SOURCE, meta: { electorate: 900 } };
  const at = `data/elections-source/data/elections/${CONTEST}`;
  assert.equal(contest(old, { [at]: old }), '');
  assert.match(contest({ ...old, meta: { electorate: 901 } }, { [at]: old }), /does not say which source each figure came from/);
});

test('a contest file brought in by copy-files is asked the same', () => {
  const copy = { type: 'copy-files', files: [{ from: 'a.json', to: `data/elections-source/data/elections/${CONTEST}` }] };
  assert.match(errorsOf(copy, { 'a.json': { source: SOURCE } }), /does not say which source/);
});

test('contests of a round held back are not asked', () => {
  const files = { [`elections/${CONTEST}`]: { source: SOURCE }, 'held.json': { rounds: [{ slug: 'council', folder: '1923-01-15' }] } };
  assert.equal(errorsOf({ type: 'election-sources', fromDir: 'elections', excludeRounds: 'held.json' }, files), '');
});

test('a correction: refused without a source, and with several and no word on which gave the figure', () => {
  assert.match(correction({ operations: [poll] }), /the correction of council\/1923-01-15\/ward-a\.json names no source/);
  assert.match(correction({ operations: [poll], source: SOURCE, additionalSources: [OTHER] }), /names 2 sources and does not say which gave each figure/);
  assert.match(correction({ operations: [poll], source: SOURCE, additionalSources: [OTHER], figureSources: { quota: 1 } }), /does not say where the electorate came from/);
  assert.match(correction({ operations: [poll], source: SOURCE, additionalSources: [OTHER], figureSources: { all: 3 } }), /there are 2 citations/);
  assert.equal(correction({ operations: [poll], source: SOURCE, additionalSources: [OTHER], figureSources: { electorate: 2 } }), '');
  assert.equal(correction({ operations: [poll], source: SOURCE }), '', 'one source gave everything');
});

test('a correction that changes no figure, one already there, and one whose file names the source', () => {
  assert.equal(correction({ operations: [{ op: 'candidateById', candidateId: '1', set: { Candidate_Id: '2' } }] }), '');
  const old = { sourceFile: CONTEST, operations: [poll], source: SOURCE, additionalSources: [OTHER] };
  assert.equal(correction(old, { [FIXES]: { records: [old] } }), '');
  assert.equal(correction({ electorate: 900 }, { [FIXES]: { source: SOURCE, records: [] } }), '');
});

test('a statistic: refused without a source; one already there is not asked', () => {
  assert.match(statistic({ id: 'new-one' }), /statistic new-one names no source/);
  assert.equal(statistic({ id: 'new-one', source: SOURCE }), '');
  assert.equal(statistic({ id: 'old' }, { [STATISTICS]: { dataEntries: [{ id: 'old' }] } }), '');
});

test('a file of counts names the page it was read from', () => {
  const copy = { type: 'copy-files', files: [{ from: 'c.json', to: 'data/elections/roi-local-counts/1979-06-07/ardee.json' }] };
  assert.match(errorsOf(copy, { 'c.json': { candidates: [] } }), /does not say where its counts were read/);
  assert.equal(errorsOf(copy, { 'c.json': { candidates: [], pageTitle: 'Local Elections, 1979', pageUrl: 'https://example.org/1979.pdf' } }), '');
});
