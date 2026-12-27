/**
 * What an election page says of its election: a person's description before the program's results
 * text, the Context section, the hold list, and the list of changed texts (owner, 20 December 2026).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/registries/index.mjs';
import { CONTEXTS_FILE, contextOf, electionAbouts, HOLDS_FILE, QUOTATIONS_FILE, quotationsOf, readElectionAbouts, RESULTS_TEXTS_FILE } from '../../scripts/lib/election-about.mjs';
import { changedTexts, contextKeys, contextProblems, oneSided, placeFaults, QUOTED_BODIES, quotationKeys, quotationProblems, QUOTATIONS_SCHEMA, textsToShow } from '../../scripts/build/build-election-texts.mjs';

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

// ---- the quotations of the Context sections (owner, 25 December 2026: "No need for samples, just do it.")
const LICENCES = { 'CC-BY-SA-4.0': { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' }, 'OPL-3.0': { name: 'Open Parliament Licence v3.0', url: 'https://example.org/opl' } };
/** @type {import('../../scripts/lib/election-about.mjs').QuotationEntry} */
const ARTICLE = { side: 'neutral', source: 'wikipedia', text: 'Why it was … held.', by: 'Wikipedia contributors', work: 'An election', revision: 7, retrieved: '2026-12-25', url: 'https://en.wikipedia.org/w/index.php?title=An_election&oldid=7', licence: 'CC-BY-SA-4.0' };
/** @type {import('../../scripts/lib/election-about.mjs').QuotationEntry} */
const SPEECH = { side: 'government', source: 'uk-commons', text: 'I say so.', by: 'A member', role: 'Labour', work: 'House of Commons debates', date: '1922-11-27', column: '354', url: 'https://example.org/x', licence: 'OPL-3.0' };
/** @param {Record<string, import('../../scripts/lib/election-about.mjs').QuotationEntry[]>} elections @param {Record<string, string>} [none] */
const quoted = (elections, none = {}) => ({ schemaVersion: 1, about: 'a', licences: LICENCES, elections, none });

test('a quotation reaches the page with its licence spelt out, after a person\'s own text where there is one', () => {
  const about = electionAbouts({ contexts: { elections: { a: { text: ['Why.'], by: 'Scott Moore' } } }, quotations: quoted({ a: [ARTICLE], b: [SPEECH] }) });
  assert.equal(about('a')?.context?.by, 'Scott Moore');
  assert.deepEqual(about('a')?.context?.quotations?.[0]?.licence, LICENCES['CC-BY-SA-4.0']);
  assert.deepEqual(Object.keys(about('b')?.context || {}), ['quotations'], 'quotations alone make a Context section');
  assert.equal(about('c'), undefined);
  assert.throws(() => quotationsOf(quoted({ a: [{ ...SPEECH, licence: 'none' }] }), 'a'), /no licence/);
});

test('a quotation needs a page, a licence, its place in the source, and no stray marks', () => {
  const keys = new Set(['a', 'b']);
  const schema = read(QUOTATIONS_SCHEMA);
  const problems = (/** @type {ReturnType<typeof quoted>} */ file) => quotationProblems(file, keys, schema).join('\n');
  assert.equal(problems(quoted({ a: [ARTICLE, SPEECH, { ...SPEECH, side: 'opposition', text: 'I say not.' }] }, { b: 'nothing found' })), '');
  assert.match(problems(quoted({ a: [ARTICLE, SPEECH] })), /a is one-sided: it quotes government and no other side/);
  assert.match(problems(quoted({ a: [{ ...ARTICLE, side: 'yes' }] })), /only a speech takes a side/);
  const { side: _side, ...unsided } = SPEECH;
  assert.match(problems(quoted({ a: [/** @type {typeof SPEECH} */ (unsided)] })), /side/);
  assert.match(problems(quoted({ z: [ARTICLE] })), /z is not an election with a page/);
  assert.match(problems(quoted({ a: [ARTICLE] }, { a: 'nothing' })), /also listed as having none/);
  assert.match(problems(quoted({ a: [{ ...ARTICLE, revision: 8 }] })), /address of that revision/);
  assert.match(problems(quoted({ a: [{ ...ARTICLE, licence: 'OPL-3.0' }] })), /CC-BY-SA-4\.0/);
  assert.match(problems(quoted({ a: [{ ...SPEECH, role: undefined }] })), /role|party or office/);
  assert.match(problems(quoted({ a: [{ ...SPEECH, text: 'Cut ... so.[3]' }] })), /footnote number/);
  assert.match(problems(quoted({ a: [{ ...SPEECH, text: 'word '.repeat(66).trim() }] })), /66 words/);
  assert.match(problems(quoted({ a: [SPEECH, SPEECH] })), /same quotation twice/);
  assert.match(problems(quoted({ a: [{ ...SPEECH, url: 'http://example.org' }] })), /url/);
  const { url: _url, ...unlinked } = SPEECH;
  assert.match(problems(quoted({ a: [unlinked] })), /only a book may be without an address/);
  assert.match(problems(quoted({ a: [{ ...SPEECH, source: 'dail', date: '1932' }] })), /a speech needs its day/);
});

test('no Context section is one-sided: a second side with comparable room, both answers in a referendum, or neutral sources only', () => {
  const said = (/** @type {string} */ side, /** @type {number} */ words) => ({ side, text: 'word '.repeat(words).trim() });
  const neutral = said('neutral', 60);
  assert.equal(oneSided('a__1', [neutral, neutral]), '', 'neutral sources alone take no side');
  assert.match(oneSided('a__1', [neutral, said('unionist', 20)]), /quotes unionist and no other side/, 'a neutral passage does not answer a politician');
  assert.match(oneSided('a__1', [said('unionist', 20), said('unionist', 20)]), /no other side/, 'nor does another of the same side');
  assert.equal(oneSided('a__1', [said('unionist', 40), said('nationalist', 20)]), '');
  assert.match(oneSided('a__1', [said('unionist', 41), said('nationalist', 20)]), /unionist has 41 words and nationalist 20; at most 2 times/);
  assert.equal(oneSided('a__1', [said('unionist', 60), said('nationalist', 35), said('labour', 5)]), '', 'the two with most room are compared');
  const poll = 'ireland-referendum__1995-11-24-divorce';
  assert.equal(oneSided(poll, [said('yes', 30), said('no', 20)]), '');
  assert.match(oneSided(poll, [said('yes', 31), said('no', 20)]), /at most 1\.5 times/, 'near equal room in a referendum');
  assert.match(oneSided(poll, [said('yes', 20), said('government', 20)]), /both yes and no/);
  assert.equal(oneSided(poll, [neutral]), '');
});

test('a Westminster section after partition is about Northern Ireland: words about the United Kingdom only say how the election was called', () => {
  const after = 'house-of-commons-of-the-united-kingdom__1950-02-23';
  const q = (/** @type {string | undefined} */ covers, /** @type {true | undefined} */ called) => ({ covers, called, by: 'A member' });
  assert.deepEqual(placeFaults(after, [q('ni'), q('ireland'), q('uk', true)]), []);
  assert.match(placeFaults(after, [q('ni'), q('uk')]).join(), /^quotation 2 is about the United Kingdom/);
  assert.match(placeFaults(after, [q(undefined)]).join(), /does not say what it covers/);
  assert.deepEqual(placeFaults('house-of-commons-of-the-united-kingdom__1918-12-14', [q('uk')]), [], 'before partition');
  assert.deepEqual(placeFaults('dail-eireann__1932-02-16', [q(undefined)]), [], 'another body');
  const kept = 'house-of-commons-of-the-united-kingdom__1970-06-18';
  assert.deepEqual(placeFaults(kept, [{ covers: 'uk', by: 'Wikipedia contributors' }]), [], 'one of the three kept');
  assert.equal(placeFaults(kept, [q('uk')]).length, 1, 'a new one is not');
});

test('a book in copyright is quoted at most twice in a section, with its publisher, year and page', () => {
  const book = { side: 'neutral', source: /** @type {const} */ ('book'), text: 'One sentence.', by: 'An author', work: 'A book', publisher: 'A publisher', date: '1978', page: 'xiii', licence: 'OPL-3.0' };
  const problems = (/** @type {Parameters<typeof quoted>[0][string]} */ list) => quotationProblems(quoted({ a: list }), new Set(['a']), read(QUOTATIONS_SCHEMA)).join('\n');
  assert.equal(problems([book, { ...book, text: 'Two.' }]), '');
  assert.match(problems([book, { ...book, text: 'Two.' }, { ...book, text: 'Three.' }]), /quotes A book more than 2 times/);
  assert.match(problems([{ ...book, page: undefined }]), /page/);
  assert.match(problems([{ ...book, publisher: undefined }]), /publisher/);
});

test('the Republic\'s elections may have quotations, its by-elections and councils not', () => {
  const entry = (/** @type {string} */ bodySlug, kind = 'general') => ({ key: `${bodySlug}__1932-02-16`, bodySlug, kind });
  const keys = quotationKeys(new Set(['a']), [...QUOTED_BODIES.map((body) => entry(body)), { ...entry('dail-eireann', 'by-election'), key: 'by' }, entry('dublin-city-council')]);
  assert.deepEqual([...keys], ['a', ...QUOTED_BODIES.map((body) => `${body}__1932-02-16`)]);
});

test('the committed quotations pass their check, and every one under CC BY-SA says so where it is shown', () => {
  const file = read(QUOTATIONS_FILE);
  const { otherPolls } = read('tests/fixtures/election-text/facts.json');
  const keys = new Set([...Object.keys(read(RESULTS_TEXTS_FILE).elections), ...Object.keys(read(HOLDS_FILE).elections), ...Object.keys(read('data/catalogue/descriptions.json').elections), ...otherPolls.map((/** @type {{ body: string, date: string }} */ p) => `${p.body}__${p.date}`)]);
  // The Republic's are matched against the election manifest by npm run check:election-texts.
  for (const key of [...Object.keys(file.elections), ...Object.keys(file.none)]) if (QUOTED_BODIES.some((body) => key.startsWith(`${body}__`))) keys.add(key);
  assert.deepEqual(quotationProblems(file, keys, read(QUOTATIONS_SCHEMA)), []);
  const about = readElectionAbouts(REPO_ROOT);
  for (const [key, list] of Object.entries(file.elections)) {
    const shown = about(key)?.context?.quotations || [];
    assert.equal(shown.length, /** @type {unknown[]} */ (list).length, key);
    for (const q of shown) for (const field of ['side', 'covers', 'called']) assert.equal(field in q, false, `${field} is for the check: no page or download gives it`);
    for (const q of shown) if (q.source === 'wikipedia') assert.deepEqual(q.licence, LICENCES['CC-BY-SA-4.0'], key);
  }
});

test('a year book is quoted as Civgraph\'s own text of it has the words', () => {
  const flat = (/** @type {string} */ words) => words.replace(/\[p\. \d+\]/g, ' ').replace(/\s+/g, ' ');
  const file = read(QUOTATIONS_FILE);
  const books = /** @type {import('../../scripts/lib/election-about.mjs').QuotationEntry[]} */ (Object.values(file.elections).flat()).filter((q) => q.source === 'official-report');
  assert.ok(books.length);
  for (const q of books) {
    const source = flat(readFileSync(path.join(REPO_ROOT, 'data/texts', `${String(q.url).split('/').pop()}-government.md`), 'utf8'));
    let from = 0;
    for (const part of q.text.split('…').map((words) => words.trim()).filter(Boolean)) {
      const at = source.indexOf(part, from);
      assert.ok(at >= 0, part);
      from = at + part.length;
    }
  }
});
