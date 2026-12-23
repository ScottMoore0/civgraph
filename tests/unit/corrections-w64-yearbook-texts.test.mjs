// Three Dáil electorates and a candidate's forename (owner, 23 Dec 2026; stream w64-yearbook-texts), each as
// the official results volume of the 28th Dáil and the Irish Almanac print it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = 'data/elections-source/data/elections/dail-eireann';
const corrected = (/** @type {string} */ file) => {
  const contest = JSON.parse(readFileSync(path.join(ROOT, DIR, file), 'utf8'));
  return applySourceCheckedFixes(path.join(ROOT, DIR, file), contest);
};

test('three electorates as the official volume prints them, with the turnout that follows', () => {
  for (const [file, electorate, turnout] of /** @type {[string, number, string][]} */ ([
    ['1996-04-02/dublin-west.json', 65534, '43.4'], ['1997-06-06/kildare-south.json', 47030, '61.3'], ['1997-06-06/laoighis-offaly.json', 83232, '69.8'],
  ])) {
    const c = corrected(file);
    assert.equal(c.meta.electorate, electorate, file);
    const votes = c.candidates.reduce((/** @type {number} */ a, /** @type {{ first_pref: number }} */ k) => a + k.first_pref, 0);
    assert.equal(((votes / electorate) * 100).toFixed(1), turnout, file);
  }
});

test('Martina Gibney, Dublin South-Central 1994, is the candidate of 1992', () => {
  const names = corrected('1994-06-09/dublin-south-central.json').candidates.map((/** @type {{ name: string }} */ c) => c.name);
  assert.ok(names.includes('Martina Gibney') && !names.includes('Martin Gibney'));
  const joins = readFileSync(path.join(ROOT, 'data/elections/persons/person_id_confirmed_merges.csv'), 'utf8');
  assert.match(joins, /^112351,134655,Martina Gibney,/m);
});

test('the 1973 border poll cites the Ulster Year Book, page 26, for the electorate it already holds', () => {
  const file = 'northern-ireland-referendum/1973-03-08-border-poll/northern-ireland.json';
  const held = JSON.parse(readFileSync(path.join(ROOT, 'data/elections-source/data/elections', file), 'utf8')).meta.electorate;
  const { records } = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/web-checked-sources.json'), 'utf8'));
  const cited = records.filter((/** @type {{ file: string, title: string }} */ r) => r.file === file && r.title.startsWith('The Ulster Year Book'));
  assert.equal(cited.length, 1);
  assert.match(cited[0].title, /1973 .*p\. 26$/);
  assert.deepEqual([cited[0].compared, cited[0].disagreements], [['electorate'], []]);
  // The page as the site prints it, so the citation cannot drift from the figure or the book.
  const page = readFileSync(path.join(ROOT, 'data/texts/ulster-year-book-1973-government.md'), 'utf8');
  assert.match(page, new RegExp(`\\| Total \\| ${held.toLocaleString('en-GB')} \\|`));
});
