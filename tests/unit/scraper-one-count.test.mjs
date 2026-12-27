// A source that gives first preferences and the count each candidate was elected or excluded at has
// one count of figures: no later count is made up from the first (Kerry South 1944 and Donegal West
// 1949 showed a second count that repeated it; w47-data-merge, 6 Dec 2026).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { contestStatusForResult, summarizeResult } from '@civgraph/core/election-domain.mjs';

const ROOT = new URL('../../data/elections-source/data/elections/dail-eireann/', import.meta.url);

for (const [file, winner] of [['1944-11-10/kerry-south.json', "Donal O'Donoghue"], ['1949-11-16/donegal-west.json', "Patrick O'Donnell"]]) {
  test(`${file}: one count, and the winner still elected at the second`, () => {
    const result = summarizeResult(JSON.parse(readFileSync(new URL(/** @type {string} */ (file), ROOT), 'utf8')), '');
    assert.deepEqual(result.countNumbers, [1]);
    assert.ok(result.candidates.every((/** @type {any} */ c) => c.counts.length === 1));
    const elected = result.candidates.filter((/** @type {any} */ c) => c.elected);
    assert.deepEqual(elected.map((/** @type {any} */ c) => [c.name, c.electedAt]), [[winner, 2]]);
  });
}

const LOCAL = new URL('../../data/elections-source/data/elections/ireland-local/', import.meta.url);
const local = (/** @type {string} */ file) => summarizeResult(JSON.parse(readFileSync(new URL(file, LOCAL), 'utf8')), '');

test('a source with candidates and winners but no votes: the votes are blank, never 0 (Dundalk, 15 January 1920)', () => {
  const result = local('1920-01-15/dundalk-middle-ward.json');
  assert.equal(result.candidates.length, 8);
  assert.equal(result.candidates.filter((/** @type {any} */ c) => c.elected).length, 3);
  for (const c of result.candidates) assert.equal(c.firstPrefs, null, c.name);
  assert.deepEqual([result.validPoll, result.leadingVotes], [null, null]);
});

test('a source that names the members alone is marked so, and is not a return without a poll (the Galway area, 26 June 1934)', () => {
  const result = local('1934-06-26/galway.json');
  assert.equal(result.candidatesRecorded, 'winners');
  for (const c of result.candidates) assert.equal(c.firstPrefs, null, c.name);
  assert.equal(contestStatusForResult(result), 'contested');
});
