// Stream w48-small-data (7 Dec 2026): the Dáil bye-election counts read from newspapers must close by
// their own arithmetic and match the contest file; the History of Parliament's differing estimates
// must be the ones its pages print.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contestNotes } from '../../scripts/build/election-manifest/classify.mjs';
import { wikipediaElectorateSource } from '../../scripts/build/election-manifest/records.mjs';

/** @param {string} file @returns {any} */
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const SOURCE = 'data/elections-source/data/elections';
const COUNTS = ['1946-06-14/cork-borough', '1947-10-29/dublin-county', '1947-10-29/tipperary', '1947-10-29/waterford', '1949-11-16/donegal-west'];

test('W48-SD-01 each newspaper count sums to the valid poll and starts from the first preferences on file', () => {
  for (const key of COUNTS) {
    const sheet = json(`data/elections/dail-wikipedia-counts/${key}.json`);
    const contest = json(`${SOURCE}/dail-eireann/${key}.json`);
    assert.equal(sheet.meta.valid_poll, contest.meta.valid_poll, key);
    assert.equal(sheet.meta.quota, Math.floor(sheet.meta.valid_poll / 2) + 1, key);
    assert.deepEqual(new Map(sheet.candidates.map((/** @type {any} */ c) => [c.name, c.counts[0]]).sort()),
      new Map(contest.candidates.map((/** @type {any} */ c) => [c.name, c.first_pref]).sort()), key);
    for (let k = 0; k < sheet.numCounts; k += 1) {
      const sum = sheet.candidates.reduce((/** @type {number} */ s, /** @type {any} */ c) => s + (c.counts[k] ?? 0), 0) + (sheet.nonTransferable[k] ?? 0);
      assert.equal(sum, sheet.meta.valid_poll, `${key} count ${k + 1}`);
    }
    assert.equal(sheet.candidates.filter((/** @type {any} */ c) => c.electedAt).length, 1, key);
  }
});

test('W48-SD-02 the corrected Donegal East 1948 figures add up', () => {
  const fix = json('data/elections/corrections/source-checked-fixes.json').records
    .find((/** @type {any} */ r) => r.sourceFile === `${SOURCE}/dail-eireann/1948-12-07/donegal-east.json`);
  const [candidate, valid, quota] = fix.operations;
  const others = json(fix.sourceFile).candidates.filter((/** @type {any} */ c) => c.name !== candidate.name);
  assert.equal(others.length, 2);
  assert.equal(others.reduce((/** @type {number} */ s, /** @type {any} */ c) => s + c.first_pref, candidate.set.first_pref), valid.value);
  assert.equal(quota.value, Math.floor(valid.value / 2) + 1);
});

test('W48-SD-03 four borough electorates say the History of Parliament differs; Mayo 1846 has none', () => {
  const records = json('data/elections/corrections/wikipedia-electorates.json').records;
  assert.ok(!records.some((/** @type {any} */ r) => r.sourceFile.endsWith('/1846-03-02/mayo.json')));
  const differing = records.filter((/** @type {any} */ r) => r.differsFrom);
  assert.equal(differing.length, 4);
  const pages = json('data/elections/hop/hop-irish-constituencies.json').constituencies;
  for (const r of differing) {
    const page = pages.find((/** @type {any} */ c) => c.url === r.differsFrom.url);
    const printed = page.background.find((/** @type {any} */ b) => b.label === 'Estimated number qualified to vote').value;
    assert.ok(printed.startsWith(r.differsFrom.figure), `${r.sourceFile}: ${printed}`);
    assert.ok(!r.alsoIn, r.sourceFile);
  }
  assert.equal(wikipediaElectorateSource({ source: { title: 'Drogheda' }, differsFrom: { title: 'The History of Parliament, Drogheda', figure: 'about 650' } }),
    'Wikipedia, Drogheda; The History of Parliament, Drogheda estimates the number qualified to vote differently (about 650)');
});

test('W48-SD-04 the Electorate note credits the shown figure as well as its own note in the file', () => {
  const note = (/** @type {any} */ raw) => contestNotes(raw).find((n) => n.label === 'Electorate')?.text;
  const Constituency = { countInfo: { Total_Electorate: '878' } };
  assert.equal(note({ electorateNote: 'Number of voters: about 1,000' }), 'Number of voters: about 1,000');
  assert.equal(note({ Constituency, electorateSource: 'Wikipedia, Londonderry', electorateNote: 'Number of voters: about 1,000' }), '878: Wikipedia, Londonderry. Number of voters: about 1,000');
  assert.equal(note({ Constituency, electorateSource: 'Wikipedia, Galway; The History of Parliament estimates (about 2,100)', electorateNote: 'about 2,100 (History of Parliament)' }), '878: Wikipedia, Galway; The History of Parliament estimates (about 2,100)');
  assert.equal(note({ Constituency }), undefined);
});
