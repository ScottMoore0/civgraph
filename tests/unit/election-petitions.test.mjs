// Election petition outcomes as dated facts (owner decision #6, 30 Nov 2026):
// packages/core/src/election-petitions.mjs and data/elections/westminster-petitions.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { PETITION_OUTCOMES, petitionErrors, petitionNote, petitionsByContest, petitionText } from '../../packages/core/src/election-petitions.mjs';

const ROOT = process.cwd();
const ELECTIONS = path.join(ROOT, 'data/elections-source/data/elections');
const doc = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/westminster-petitions.json'), 'utf8'));
const walker = (page) => [{ kind: 'book', title: 'Parliamentary Election Results in Ireland, 1801-1922', page }];

test('every entry of the facts file is sound and names a contest file that exists', () => {
  const errors = doc.petitions.flatMap((p) => petitionErrors(p, (file) => existsSync(path.join(ELECTIONS, file))));
  assert.deepEqual(errors, []);
  assert.ok(doc.petitions.length >= 69);
  for (const p of doc.petitions) assert.ok(p.contest.startsWith('house-of-commons-of-the-united-kingdom/'), p.contest);
});

test('a date carries the precision it records, and never precedes the election', () => {
  const p = { contest: 'house-of-commons-of-the-united-kingdom/1857-03-27/sligo.json', outcome: 'unseated-and-seated', unseated: ['Somers'], seated: ['Wynne'], date: '1857-05', datePrecision: 'day', dateSource: 'walker', citations: walker('92') };
  assert.match(petitionErrors(p).join(), /does not carry precision/);
  assert.deepEqual(petitionErrors({ ...p, datePrecision: 'month' }), []);
  assert.match(petitionErrors({ ...p, date: '1856', datePrecision: 'year' }).join(), /predates/);
  assert.match(petitionErrors({ ...p, dateSource: undefined, datePrecision: 'month' }).join(), /no source/);
  assert.match(petitionErrors({ ...p, outcome: 'other', datePrecision: 'month' }).join(), /unknown outcome/);
  assert.match(petitionErrors({ ...p, citations: [], datePrecision: 'month' }).join(), /no Walker page/);
  assert.match(petitionErrors({ ...p, datePrecision: 'month', followingByElection: 'house-of-commons-of-the-united-kingdom/1850-01-01/sligo.json' }).join(), /not later/);
});

test('the line is built from the fields, with the date as far as it goes', () => {
  assert.equal(petitionText({ contest: 'x', outcome: 'unseated-and-seated', unseated: ['Somers'], seated: ['Wynne'], pollAmended: 'Wynne 148; Somers 147', date: null, datePrecision: null, citations: walker('92') }),
    'Somers unseated and Wynne declared elected; poll amended: Wynne 148; Somers 147');
  assert.equal(petitionText({ contest: 'x', outcome: 'unseated-new-writ', unseated: ['Harty', 'Perrin'], seated: [], date: '1831-08-08', datePrecision: 'day', citations: [] }),
    'Harty and Perrin unseated and a new writ issued, 8 August 1831');
  assert.equal(petitionText({ contest: 'x', outcome: 'void-disfranchised', unseated: [], seated: [], date: '1870', datePrecision: 'year', citations: [] }),
    'The election declared void and the constituency disfranchised, 1870');
  assert.equal(petitionText({ contest: 'x', outcome: 'void-new-writ', unseated: ['Callaghan'], seated: [], date: '1830-03', datePrecision: 'month', citations: [] }),
    "Callaghan's election declared void and a new writ issued, March 1830");
  for (const outcome of PETITION_OUTCOMES) assert.ok(!petitionText({ contest: 'x', outcome, unseated: ['A'], seated: ['B'], date: null, datePrecision: null, citations: [] }).includes('undefined'), outcome);
});

test('a contest with two outcomes (Athlone 1841: petition, then counter-petition) has one line holding both', () => {
  const byContest = petitionsByContest(doc);
  const athlone = byContest.get('house-of-commons-of-the-united-kingdom/1841-06-29/athlone.json');
  assert.equal(athlone?.length, 2);
  const note = petitionNote(athlone || []);
  assert.equal(note?.label, 'Petition');
  assert.match(note?.text || '', /Beresford unseated and Farrell declared elected.*\(Walker, p\. 68\)\. Farrell unseated and a new writ issued/);
  assert.equal(petitionNote([]), null);
});
