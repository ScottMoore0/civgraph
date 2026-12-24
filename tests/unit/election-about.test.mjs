/**
 * What an election page says of its election: a person's description before the program's results
 * text, the Context section, the hold list, and the list of changed texts (owner, 20 December 2026).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/registries/index.mjs';
import { CONTEXTS_FILE, contextOf, electionAbouts, HOLDS_FILE, readElectionAbouts, RESULTS_TEXTS_FILE } from '../../scripts/lib/election-about.mjs';
import { changedTexts, contextKeys, contextProblems, textsToShow } from '../../scripts/build/build-election-texts.mjs';

const CREDIT = "Generated from Civgraph's records";
const read = (/** @type {string} */ rel) => JSON.parse(readFileSync(path.join(REPO_ROOT, rel), 'utf8'));

test('a description a person wrote is shown as written, and the program\'s text only where there is none', () => {
  const links = [{ label: 'A link', url: 'https://example.org' }];
  const about = electionAbouts({
    descriptions: { author: 'Phelim Birch', elections: { a: { text: ['His words.', 'More.'], links } } },
    results: { credit: CREDIT, elections: { a: 'The program.', b: 'The program.' } },
    contexts: { authors: ['Scott Moore'], elections: { a: { text: ['Why.'], by: 'Scott Moore' }, c: { text: ['Why.'], by: 'Scott Moore' }, d: { text: [' '], by: 'Scott Moore' } } },
  });
  const context = { text: ['Why.'], by: 'Scott Moore' };
  assert.deepEqual(about('a'), { text: ['His words.', 'More.'], links, by: 'Phelim Birch', context });
  assert.deepEqual(about('b'), { text: ['The program.'], credit: CREDIT });
  assert.deepEqual(about('c'), { context });
  assert.equal(about('d'), undefined, 'an empty Context shows nothing');
  assert.equal(about('e'), undefined);
  assert.equal(contextOf({ text: [], by: 'Scott Moore' }), undefined);
});

/** @param {string} key @param {Record<string, number>} bySeats */
const described = (key, bySeats, text = `Text of ${key}.`) => ({ key, title: key, text, bySeats });
/** @param {string} election @param {Record<string, number>} recordsHave */
const hold = (election, recordsHave) => ({ election, recordsHave, reason: 'r', sources: ['s'], since: '2026-12-20' });

test('a held election has no text, and a hold the records have passed is a problem to settle by hand', () => {
  const held = textsToShow([described('a', { uup: 32 }), described('b', { uup: 1 })], { elections: [hold('a', { uup: 32 })], partyTotals: [] }, {});
  assert.deepEqual(held.problems, []);
  assert.deepEqual(held.texts, { b: 'Text of b.' });
  const passed = textsToShow([described('a', { uup: 31 })], { elections: [hold('a', { uup: 32 })], partyTotals: [] }, {});
  assert.deepEqual(passed.texts, {}, 'still held until a person has read it');
  assert.match(passed.problems.join(), /out of date \(uup 32, now 31\)[\s\S]*Text of a\./);
  assert.match(textsToShow([], { elections: [hold('z', { uup: 1 })], partyTotals: [] }, {}).problems.join(), /z is not an election/);
});

test('an approved wording stands while the records give its figure, and is a problem once they do not', () => {
  const wording = { election: 'a', party: 'uup', sentence: 's', recordsHave: 216, approved: 'owner', sources: ['s'] };
  assert.deepEqual(textsToShow([described('a', { uup: 216 })], { elections: [], partyTotals: [], wordings: [wording] }, {}).problems, []);
  assert.match(textsToShow([described('a', { uup: 214 })], { elections: [], partyTotals: [], wordings: [wording] }, {}).problems.join(), /approved for 216 seats; the records now have 214/);
});

test('an election a person has described gets no text from the program, and a party without a name is a problem', () => {
  assert.deepEqual(textsToShow([described('a', {}), described('b', {})], { elections: [], partyTotals: [] }, { a: {} }).texts, { b: 'Text of b.' });
  const unnamed = textsToShow([{ ...described('a', {}, ''), unnamedParty: 'new-party' }], { elections: [], partyTotals: [] }, {});
  assert.deepEqual(unnamed.texts, {});
  assert.match(unnamed.problems.join(), /new-party/);
});

test('a Context text needs an election with a page and one of the authors the file lists', () => {
  const file = (/** @type {Record<string, { text?: string[], by?: string }>} */ elections) => ({ authors: ['Scott Moore', 'Phelim Birch'], elections });
  assert.deepEqual(contextProblems(file({ a: { text: ['Why.'], by: 'Phelim Birch' } }), new Set(['a'])), []);
  assert.match(contextProblems(file({ a: { text: ['Why.'], by: 'A program' } }), new Set(['a'])).join(), /by "A program"; only Scott Moore and Phelim Birch/);
  assert.match(contextProblems(file({ b: { text: ['Why.'], by: 'Scott Moore' } }), new Set(['a'])).join(), /b is not a Northern Ireland election/);
});

test('the nine European elections in Northern Ireland may have a Context text, and it is all their page says of them', () => {
  // The frozen facts hold the nine polls by date; an election's key is its body and date.
  const { otherPolls } = JSON.parse(readFileSync(new URL('../fixtures/election-text/facts.json', import.meta.url), 'utf8'));
  const european = otherPolls.map((/** @type {{ body: string, date: string }} */ p) => ({ key: `${p.body}__${p.date}` }));
  assert.deepEqual(european.map((/** @type {{ key: string }} */ e) => e.key.slice(0, -6)), [1979, 1984, 1989, 1994, 1999, 2004, 2009, 2014, 2019].map((y) => `european-parliament__${y}`));
  const texts = Object.fromEntries(european.map((/** @type {{ key: string }} */ e) => [e.key, { text: ['Why.'], by: 'Scott Moore' }]));
  const file = { authors: ['Scott Moore', 'Phelim Birch'], elections: texts };
  assert.deepEqual(contextProblems(file, contextKeys([described('a', {})], european)), []);
  assert.equal(contextProblems(file, contextKeys([described('a', {})], [])).length, 9);
  assert.match(contextProblems({ ...file, elections: { 'ireland-european__2019-05-24': { text: ['Why.'], by: 'Scott Moore' } } }, contextKeys([], european)).join(), /is not a Northern Ireland election/);
  const about = electionAbouts({ results: read(RESULTS_TEXTS_FILE), contexts: file });
  for (const { key } of european) assert.deepEqual(about(key), { context: { text: ['Why.'], by: 'Scott Moore' } }, `${key}: no results text`);
});

test('the list of changed texts gives the words before and after', () => {
  assert.deepEqual(changedTexts({ a: '1', b: '2', c: '3' }, { a: '1', b: '4', d: '5' }), ['changed  b\n  - 2\n  + 4', 'removed  c\n    3', 'added    d\n    5']);
});

test('the committed files: each text has its credit, no text is held or a person\'s, and no Context is by anyone else', () => {
  const results = read(RESULTS_TEXTS_FILE);
  const contexts = read(CONTEXTS_FILE);
  assert.equal(results.credit, CREDIT);
  for (const h of read(HOLDS_FILE).elections) {
    assert.equal(results.elections[h.election], undefined, h.election);
    assert.ok(h.reason && h.sources.length && h.since, h.election);
  }
  assert.deepEqual(contexts.authors, ['Scott Moore', 'Phelim Birch']);
  for (const [key, entry] of Object.entries(contexts.elections)) assert.ok(contexts.authors.includes(/** @type {{ by: string }} */ (entry).by), key);
  const about = readElectionAbouts(REPO_ROOT);
  for (const key of Object.keys(results.elections)) assert.equal(about(key)?.credit, CREDIT, key);
  // A council year before 1973: the councils and the dates, no party and no count of missing results.
  for (const [key, text] of Object.entries(results.elections)) if (key.startsWith('ni-local__')) assert.doesNotMatch(String(text), /Party|Unionist|Nationalist|missing|incomplete|%/, key);
});
