/**
 * Two candidates of one printed name and party in one contest stay two (withNamesakeIds): Belfast's
 * two R. Dicksons of 1923 (St George's) were read as one, and Carbery, who lost, took the spare seat.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildMainLikeCandidateSummaryFromRawResults, buildMainLikePartySummaryFromRawResults, summarizeResult, withNamesakeIds,
} from '@civgraph/core/election-domain.mjs';

/** @typedef {import('@civgraph/core/election-domain.mjs').RawResult} RawResult */

/** @param {string} file @returns {RawResult} */
const contest = (file) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../data/elections-source/data/elections/${file}`, import.meta.url)), 'utf8'));
/** @param {RawResult} raw @param {string} name */
const electedOf = (raw, name) => summarizeResult(raw, name).candidates.filter((c) => c.elected).map((c) => [c.id, c.firstPrefs]);

test('Belfast St George\'s 1923: both R. Dicksons elected, Carbery not', () => {
  const raw = withNamesakeIds(contest('belfast-county-borough-council/1923-01-15/st-georges.json'));
  assert.deepEqual(electedOf(raw, "St George's"), [['George M. Donaldson|Irish Labour', 3811], ['R. Dickson|UUP', 2039], ['R. Dickson|UUP#2', 1878]]);
  const rows = buildMainLikeCandidateSummaryFromRawResults([{ constituency: "St George's", raw }]).rows;
  assert.deepEqual(rows.map((r) => [r.name, r.votes, r.elected]),
    [['George M. Donaldson', 3811, true], ['R. Dickson', 2039, true], ['R. Dickson', 1878, true], ['William Carbery', 1839, false]]);
  const uup = buildMainLikePartySummaryFromRawResults([{ constituency: "St George's", raw }]).rows.find((r) => r.party === 'UUP');
  assert.deepEqual([uup?.stood, uup?.seats, uup?.votes], [3, 2, 2039 + 1878 + 1839]);
});

test('Coleraine 1929: both Robert Hunters are among the sixteen elected', () => {
  const raw = withNamesakeIds(contest('coleraine-borough-council/1929-01-15/coleraine.json'));
  const elected = electedOf(raw, 'Coleraine');
  assert.equal(elected.length, 16);
  assert.deepEqual(elected.filter(([id]) => String(id).startsWith('Robert Hunter|')), [['Robert Hunter|', 1120], ['Robert Hunter|#2', 781]]);
});

/** @param {Array<Record<string, string>>} countGroup @returns {RawResult} */
const made = (countGroup) => ({ Constituency: { countInfo: { Number_Of_Seats: '1' }, countGroup } });

test('a candidate\'s later counts are not a namesake, and a file with none is returned as it is', () => {
  const raw = made([
    { candidateName: 'John Byrne', Party_Name: 'UUP', Count_Number: '1', Total_Votes: '10' },
    { candidateName: 'John Byrne', Party_Name: 'UUP', Count_Number: '2', Total_Votes: '12' },
    { candidateName: 'John Byrne', Party_Name: 'Independent', Count_Number: '1', Total_Votes: '9' },
  ]);
  assert.equal(withNamesakeIds(raw), raw);
  assert.equal(withNamesakeIds(null), null);
});

test('namesakes keep their own rows over two counts; a row with a Candidate_Id is left alone', () => {
  const row = (/** @type {string} */ count, /** @type {string} */ votes) => ({ candidateName: 'J. Reilly', Party_Name: '', Count_Number: count, Total_Votes: votes });
  const raw = withNamesakeIds(made([row('1', '20'), row('1', '10'), { candidateName: 'J. Reilly', Candidate_Id: '7', Party_Name: '', Count_Number: '1', Total_Votes: '5' }, row('2', '22'), row('2', '11')]));
  assert.deepEqual(raw.Constituency?.countGroup?.map((r) => r['Candidate_Id']), ['J. Reilly|', 'J. Reilly|#2', '7', 'J. Reilly|', 'J. Reilly|#2']);
});
