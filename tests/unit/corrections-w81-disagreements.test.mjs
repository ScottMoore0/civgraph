// Figures on which two held sources disagreed (w81-disagreements, 29 Dec 2026), as the build reads each contest.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILES = 'data/elections-source/data/elections/';
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
/** The contest as the build reads it. @param {string} file @returns {any} */
const contestOf = (file) => applySourceCheckedFixes(path.join(ROOT, FILES, `${file}.json`), json(`${FILES}${file}.json`));
const excepted = new Set(json('data/elections/corrections/contest-arithmetic-allowlist.json').entries
  .filter((/** @type {any} */ e) => e.rule === 'poll-identity').map((/** @type {any} */ e) => e.sourceFile));

test('the European elections of 1979 and 1989 have the Electoral Office\'s own totals', () => {
  /** @type {[string, number, number, number, number][]} file, votes polled, valid, invalid, unaccounted for */
  const sheets = [['1979-06-07', 586060, 572239, 13821, 0], ['1989-06-15', 540254, 534811, 5356, 87]];
  for (const [day, total, valid, invalid, lost] of sheets) {
    const file = `european-parliament/${day}/northern-ireland`;
    const { Total_Poll, Valid_Poll, Spoiled } = contestOf(file).Constituency.countInfo;
    assert.deepEqual([Total_Poll, Valid_Poll, Spoiled].map(Number), [total, valid, invalid], day);
    assert.equal(valid + invalid + lost, total, day);
    assert.equal(excepted.has(`${FILES}${file}.json`), lost > 0, day);
  }
});

test('Loughrea, 1985: the first count of the Department\'s book, which adds up to its valid poll', () => {
  const contest = contestOf('ireland-local/1985-06-20/loughrea');
  const BOOK = { 'Ulick Burke': 2133, 'Francis Fahey': 2387, 'Michael Fahy': 2146, 'Eddie Haverty': 992, 'Joe Lambert': 757, 'Matt Loughnane': 949, 'Michael Loughrey': 381, 'Martin Lynch': 854, 'Jim McClearn': 748, 'Stan MacEoin': 245, 'Norman Morgan': 771, 'Tony Murphy': 1112, "Peter O'Driscoll": 124, "Enda O'Rourke": 760, 'Noel Treacy': 1635 };
  assert.deepEqual(Object.fromEntries(contest.candidates.map((/** @type {any} */ c) => [c.name, c.first_pref])), BOOK);
  for (const c of contest.candidates) assert.equal(c.counts[0], c.first_pref, c.name);
  assert.equal(Object.values(BOOK).reduce((a, b) => a + b, 0), 15994);
  assert.deepEqual([contest.meta.valid_poll, contest.meta.quota, contest.seats], [15994, 2000, 7]);
  assert.ok(excepted.has(`${FILES}ireland-local/1985-06-20/loughrea.json`), 'the total poll and spoilt votes are the newspapers\'');
});
