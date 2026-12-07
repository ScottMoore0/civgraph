// The owner's decisions of 7 Dec 2026 as the built records show them (w47-data-merge). A correction
// to a contest that has a count file lands on the rebuilt rows, so one written against the import's
// own fields changes nothing: the 1997 electorate and Dermot Guy's party did so at first.
// Skipped without a build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';

const DIR = path.join(REPO_ROOT, 'tmp/records/elections');
const skip = !existsSync(DIR) && 'no records build (npm run records:build)';
/** @param {string} key @param {string} constituency @returns {any} */
const contest = (key, constituency) => JSON.parse(readFileSync(path.join(DIR, `${key}.json`), 'utf8')).results.find((/** @type {any} */ r) => r.constituency === constituency);
/** @param {any} result @param {string} name */
const candidate = (result, name) => result.candidates.find((/** @type {any} */ c) => c.name === name);

test('Longford 2014: Mae Sexton is elected, not Michael Connellan', { skip }, () => {
  const longford = contest('ireland-local__2014-05-23', 'Longford');
  assert.deepEqual([candidate(longford, 'Mae Sexton').elected, candidate(longford, 'Mae Sexton').personId], [true, 101184]);
  assert.equal(candidate(longford, 'Michael Connellan').elected, false);
  assert.equal(longford.candidates.filter((/** @type {any} */ c) => c.elected).length, 6);
});

test('European labels as printed: Guy Sinn Féin; Clear, Crowe and Morris Community Democrats of Ireland', { skip }, () => {
  assert.equal(candidate(contest('ireland-european__1989-06-15', 'Connaught Ulster'), 'Dermot Guy').party, 'Sinn Féin');
  for (const [area, name] of [['Dublin', 'Kevin Clear'], ['Munster', 'Michael B Crowe'], ['Connaught Ulster', 'Christopher Morris']]) {
    assert.equal(candidate(contest('ireland-european__1979-06-07', /** @type {string} */ (area)), /** @type {string} */ (name)).party, 'Community Democrats of Ireland');
  }
});

test('the 1997 presidential election has the Returning Officer\'s electorate and poll', { skip }, () => {
  const { electorate, totalPoll, spoiled, validPoll } = contest('ireland-president__1997-10-30', 'Ireland');
  assert.deepEqual({ electorate, totalPoll, spoiled, validPoll }, { electorate: 2739529, totalPoll: 1279688, spoiled: 9852, validPoll: 1269836 });
});
