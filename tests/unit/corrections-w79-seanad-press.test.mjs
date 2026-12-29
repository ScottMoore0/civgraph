import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const load = (/** @type {string} */ file) => {
  const at = path.resolve('data/elections-source/data/elections/seanad-eireann', file);
  return applySourceCheckedFixes(at, JSON.parse(readFileSync(at, 'utf8'))).Constituency;
};

test('Seanad by-election of 14 December 2009: three candidates, their votes add up to the valid poll', () => {
  const { countInfo, countGroup } = load('2009-12-14/agricultural-panel.json');
  assert.deepEqual(countGroup.map((/** @type {any} */ r) => [r.candidateName, r.Candidate_First_Pref_Votes, r.Status]), [
    ['Niall Ó Brolcháin', '119', 'Elected'], ['Owen Bannigan', '54', ''], ['James Heffernan', '32', '']]);
  assert.equal(countGroup.reduce((/** @type {number} */ n, /** @type {any} */ r) => n + Number(r.Candidate_First_Pref_Votes), 0), Number(countInfo.Valid_Poll));
});

test('James Carroll, November 2009: the only nominee, filed as a return without a poll', () => {
  const { countInfo, countGroup } = load('2009-11-25/administrative-panel.json');
  assert.equal(countInfo.Candidates_Recorded, '');
  assert.deepEqual(countGroup.map((/** @type {any} */ r) => r.candidateName), ['James Carroll']);
});
