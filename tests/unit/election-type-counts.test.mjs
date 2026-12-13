// The elections counted by type for the site's figures (packages/core/src/election-type-counts.mjs;
// w53-display-fixes, owner 13 Dec 2026).
//
//   node --test tests/unit/election-type-counts.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { electionTypeCounts } from '@civgraph/core/election-type-counts.mjs';

test('general elections, by-elections and recall petitions apart; the rest in the total only', () => {
  const counts = electionTypeCounts([
    { key: 'dail-eireann__2024-11-29', contestType: 'election', kind: 'general' },
    { key: 'dail-eireann__1923-10-25', contestType: 'election', kind: 'by-election' },
    // North Antrim 2018: its kind is "by-election", but a petition is not a poll of candidates.
    { key: 'house-of-commons-of-the-united-kingdom__2018-08-29', contestType: 'recall-petition', kind: 'by-election' },
    { key: 'ireland-referendum__2018-05-25', contestType: 'referendum' },
    { key: 'fianna-fail-programme-for-government-ballot__2020-06-26', contestType: 'referendum' },
    { key: 'house-of-commons-of-the-united-kingdom__1801-01-01', contestType: 'union-roll', kind: 'union' },
  ]);
  assert.deepEqual(counts, { total: 6, generalElections: 1, byElections: 1, recallPetitions: 1, others: { referendum: 2, 'union-roll': 1 } });
  assert.equal(counts.generalElections + counts.byElections + counts.recallPetitions + Object.values(counts.others).reduce((a, b) => a + b, 0), counts.total);
});

test('an election that is neither general nor a by-election is an error, never a guess', () => {
  assert.throws(() => electionTypeCounts([{ key: 'x', contestType: 'election', kind: 'union' }]), /x has contestType "election" and kind "union"/);
  assert.throws(() => electionTypeCounts([{ key: 'y', contestType: 'election' }]), /kind ""/);
});
