// Which candidate names are not people (scripts/lib/person-name-artefacts.mjs), and the 67 council
// candidates imported with the end of a party's name for their own: each has a name now.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';
import { buildPartyVocabulary, classifyPersonName } from '../../scripts/lib/person-name-artefacts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (/** @type {string} */ file) => readFileSync(path.join(ROOT, file), 'utf8');

test('the end of a party\'s name is no person; a surname that stands inside one is', () => {
  const vocabulary = buildPartyVocabulary(['Social Democratic and Labour Party', 'Traditional Unionist Voice', 'Alliance Party of Northern Ireland', 'Sinn Féin', 'Reverend Juan King All Night Party', 'Unionist'].map((title) => ({ title })));
  const rule = (/** @type {string} */ name) => classifyPersonName(name, vocabulary);
  assert.deepEqual(['Party', 'Voice', 'Ireland', 'Féin', 'Unionist'].map(rule), ['party-name-fragment', 'party-name-fragment', 'party-name-fragment', 'party-name-fragment', 'name-is-a-party']);
  assert.deepEqual(['King', 'Kelly', 'Denis Ireland', 'Boyd Ireland'].map(rule), [null, null, null, null]);
});

test('Downpatrick 2023: the Alliance member is Cadogan Enright, at every count, with his votes', () => {
  const file = 'data/elections-source/data/elections/local-government/2023-05-18/downpatrick.json';
  const contest = applySourceCheckedFixes(path.join(ROOT, file), JSON.parse(read(file)));
  /** @type {Array<Record<string, string>>} */
  const rows = contest.Constituency.countGroup.filter((/** @type {any} */ r) => String(r.Candidate_Id) === '210432448');
  assert.ok(rows.length > 5);
  assert.deepEqual([...new Set(rows.map((r) => [r['candidateName'], r['Firstname'], r['Surname'], r['Party_Name'], Number(r['Candidate_First_Pref_Votes'])].join('|')))], ['Cadogan Enright|Cadogan|Enright|Alliance|1124']);
  assert.ok(contest.Constituency.countGroup.every((/** @type {any} */ r) => String(r.Firstname || '').trim()), 'no candidate of the contest is without a forename');
});

test('every council row imported without its name has one in the corrections', () => {
  const fixes = JSON.parse(read('data/elections/corrections/source-checked-fixes.json')).records;
  const [head, ...lines] = read('data/elections/persons/unnamed-candidacies.csv').trim().split(/\r?\n/).map((line) => line.split(','));
  const at = (/** @type {string} */ name) => /** @type {string[]} */ (head).indexOf(name);
  assert.equal(lines.length, 67);
  const missing = lines.filter((row) => {
    const records = fixes.filter((/** @type {any} */ r) => r.sourceFile.includes(`/local-government/${row[at('date')]}/`));
    return !records.some((/** @type {any} */ r) => r.operations.some((/** @type {any} */ op) => (op.op === 'candidateById' && String(op.candidateId) === row[at('candidate_id')] && /\S \S/.test(op.set?.candidateName || ''))
      || (op.op === 'replaceCandidates' && r.sourceFile.includes(String(row[at('constituency')]).toLowerCase().replace(/[^a-z]+/g, '-')))));
  });
  assert.deepEqual(missing.map((row) => row.join(',')), []);
});
