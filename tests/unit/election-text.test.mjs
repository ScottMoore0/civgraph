/**
 * The results texts of Northern Ireland elections (packages/core/src/election-text/, owner,
 * 20 December 2026): the program against the approved prototype's texts, its rules one by one, and
 * the words it fills (data/registries/election-text.json).
 *
 * The election-text fixtures are frozen on purpose: the figures the prototype read on 20 December
 * 2026, the words as approved that day, and the prototype's texts. A later change to a result or
 * to a sentence changes the site's texts, not these.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describeElections } from '@civgraph/core/election-text/describe.mjs';
import { EXTRA_RULES } from '@civgraph/core/election-text/extras.mjs';
import { talliedElections } from '@civgraph/core/election-text/facts.mjs';
import { fill, writer } from '@civgraph/core/election-text/writer.mjs';
import { joined, longDate, monthsBetween, ordinal, seatsInWords, shareText, small, spelled } from '@civgraph/core/election-text/words.mjs';
import { loadRegistry, registryErrors, REPO_ROOT } from '@civgraph/registries/index.mjs';

/** @typedef {import('@civgraph/core/election-text/facts.mjs').Facts} Facts */
/** @typedef {import('@civgraph/core/election-text/facts.mjs').Contest} Contest */
/** @typedef {import('@civgraph/core/election-text/facts.mjs').ElectionFacts} ElectionFacts */
/** @typedef {import('@civgraph/types').ElectionTextRegistry} Words */

const fixture = (/** @type {string} */ name) => JSON.parse(readFileSync(new URL(`../fixtures/election-text/${name}`, import.meta.url), 'utf8'));
/** @type {Words} */
const WORDS = fixture('words.json');
/** The words as they are now (the approved sentences only grow). */
const WORDS_NOW = loadRegistry('election-text');
/** @type {Record<string, string>} */
const PYTHON = fixture('python-texts.json');

/** A fixture contest, its candidates kept as rows. @param {any} c @returns {Contest} */
const contest = (c) => ({
  uncontested: false, electorate: null, totalPoll: null, validPoll: null, ...c,
  ...(c.candidates ? { candidates: c.candidates.map((/** @type {[string, string, string, string, number, number]} */ [person, name, party, label, votes, elected]) => ({ person, name, party, label, votes, elected: Boolean(elected) })) } : {}),
});
/** The frozen facts, made afresh, so that a test may change them. @returns {Facts} */
function facts() {
  const f = fixture('facts.json');
  for (const e of [...f.elections, ...f.westminsterByElections]) e.contests = (e.contests || []).map(contest);
  for (const key of Object.keys(f.linkedReferendums)) f.linkedReferendums[key] = f.linkedReferendums[key].map(contest);
  return f;
}
const UK = 'house-of-commons-of-the-united-kingdom__';
const DISTRICT = 'local-government-local-government-districts__';
/** @param {Facts} [f] @param {Words} [words] @param {Parameters<typeof describeElections>[2]} [options] */
const textsOf = (f = facts(), words = WORDS, options = {}) => new Map(describeElections(f, words, options).map((d) => [d.key, d.text]));
const TEXT = textsOf();
const text = (/** @type {string} */ key, from = TEXT) => from.get(key) || assert.fail(`no text for ${key}`);
const election = (/** @type {Facts} */ f, /** @type {string} */ key) => /** @type {ElectionFacts & { contests: Contest[] }} */ (f.elections.find((e) => e.key === key) || assert.fail(key));

test('the program writes the approved prototype\'s 70 texts, apart from the changes the owner and the records asked for', () => {
  const keys = Object.keys(PYTHON);
  assert.equal(keys.length, 70);
  const different = keys.filter((key) => text(key) !== PYTHON[key]);
  // 1981 and 1993: the prototype replaced two council totals; the records are corrected instead.
  // 2010: a First Minister who lost a seat comes before the other extra sentences.
  assert.deepEqual(different, [`${UK}2010-05-06`, `${DISTRICT}1993-05-19`, `${DISTRICT}1981-05-20`]);
  assert.equal(text(`${DISTRICT}1993-05-19`), PYTHON[`${DISTRICT}1993-05-19`]?.replace('197 seats (33.8%)', '198 seats (34.0%)'));
  const sentences = (/** @type {string} */ t) => t.split(/(?<=\.) (?=[A-Z])/).sort();
  assert.deepEqual(sentences(text(`${UK}2010-05-06`)), sentences(PYTHON[`${UK}2010-05-06`] || ''));
  assert.deepEqual([...textsOf()], [...TEXT], 'the same records give the same texts');
});

test('numbers, lists and dates', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 52, 53, 59].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '52nd', '53rd', '59th']);
  assert.deepEqual([0, 1, 9, 10, 1165].map(small), ['no', 'one', 'nine', '10', '1,165']);
  assert.deepEqual([7, 20, 27].map(spelled), ['seven', 'twenty', 'twenty-seven']);
  assert.deepEqual([1, 2].map(seatsInWords), ['one seat', 'two seats']);
  // Halves are rounded up, whatever the figure is in binary.
  assert.deepEqual([shareText(1, 8), shareText(5, 10000), shareText(122, 462)], ['12.5%', '0.1%', '26.4%']);
  assert.deepEqual([['a'], ['a', 'b'], ['a', 'b', 'c']].map(joined), ['a', 'a and b', 'a, b and c']);
  assert.deepEqual([longDate('2024-07-04'), longDate('1971-03'), longDate('1940'), longDate('1974-01', false)], ['4 July 2024', 'March 1971', '1940', 'January']);
  assert.equal(monthsBetween('2022-05-05', '2024-02-03'), 21);
});

test('a defeated First Minister, Prime Minister or party leader comes before every other extra sentence', () => {
  assert.match(text(`${UK}2010-05-06`), /and one independent unionist\. Naomi Long of Alliance took Belfast East from Peter Robinson of the Democratic Unionist Party, the First Minister\. Unionists won/);
  const key = `${UK}2005-05-05`;
  const trimble = election(facts(), key).contests.find((c) => c.name === 'Upper Bann')?.candidates?.find((x) => x.name === 'David Trimble');
  assert.ok(trimble?.person);
  assert.match(text(key), /\. It was the first UK general election at which[^.]*\. Three sitting MPs[^.]* and David Trimble \(Upper Bann\)\./);
  // The same election once his leadership is in the records.
  const f = facts();
  f.partyOffices.push({ person: trimble.person, office: 'uup-leader', kind: 'party-leader', party: 'uup', start: '1995-09-08', end: '2005-06-24' });
  assert.match(text(key, textsOf(f)), /the Ulster Unionist Party 1\. Three sitting MPs[^.]* and David Trimble \(Upper Bann, the leader of the Ulster Unionist Party\)\. It was the first/);
  // Too many to name: the office holder is still named.
  const few = structuredClone(WORDS);
  few.settings.name_defeats_up_to.value = 2;
  assert.match(text(key, textsOf(f, few)), /the Ulster Unionist Party 1\. Three sitting MPs were defeated, among them David Trimble \(Upper Bann\), the leader of the Ulster Unionist Party\. /);
  assert.match(text(key, textsOf(facts(), few)), / Three sitting MPs were defeated\. /);
});

test('an office is named only when the records show it was held on polling day', () => {
  const f = facts();
  /** @type {string[]} */
  const notes = [];
  const w = writer(f, talliedElections(f.elections, WORDS), WORDS, notes);
  const robinson = { person: 'x', name: 'Peter Robinson', party: 'dup', label: '', votes: 1, elected: false };
  assert.equal(w.officeOf(robinson, '2010-05-06')?.text, 'the First Minister');
  assert.equal(w.officeOf(robinson, '2001-06-07'), null);
  // An end the records do not give, or a day inside the month it ended, is not certain.
  f.partyOffices.push({ person: 'x', office: 'dup-leader', kind: 'party-leader', party: 'dup', start: '1971', end: null });
  assert.equal(w.officeOf(robinson, '2001-06-07'), null);
  assert.match(notes.join(), /dup-leader from 1971 to \(no end recorded\); not certain on polling day/);
  f.partyOffices.push({ person: 'x', office: 'sinn-fein-president', kind: 'party-president', party: 'sinn-fein', start: '1983', end: '2018-02-10' });
  assert.deepEqual(w.officeOf({ ...robinson, party: 'sinn-fein' }, '1992-04-09'), { text: 'the president of Sinn Féin', namesParty: true });
});

test('firsts and changes are claimed only where the figures bear them', () => {
  assert.match(text(`${UK}2024-07-04`), /first UK general election at which Sinn Féin won the most seats in Northern Ireland/);
  assert.match(text(`${UK}2019-12-12`), /Nationalists won more seats than unionists for the first time \(9 to 8\)/);
  for (const key of [`${UK}1922-11-15`, 'parliament-of-northern-ireland__1921-05-24', `${DISTRICT}1973-05-30`]) assert.doesNotMatch(text(key), /at which/, key);
  assert.match(text(`${DISTRICT}2005-05-05`), /Compared with 2001, the Democratic Unionist Party gained 51 seats/);
  // The number of seats changed, so gains and losses would mislead.
  for (const key of [`${DISTRICT}1985-05-15`, `${DISTRICT}1993-05-19`, `${DISTRICT}2014-05-22`]) assert.doesNotMatch(text(key), /Compared with/, key);
});

test('no more extra sentences than the setting allows', () => {
  const none = structuredClone(WORDS);
  none.settings.most_extra_sentences.value = 0;
  assert.doesNotMatch(text(`${UK}2024-07-04`, textsOf(facts(), none)), /first UK general election/);
  assert.equal(WORDS.settings.most_extra_sentences.value, 3);
});

test('a total that sources disagree on is left out of the text, and out of any gain or loss', () => {
  const withheld = [{ election: `${DISTRICT}1973-05-30`, party: 'uup' }, { election: `${DISTRICT}1997-05-21`, party: 'uup' }];
  const now = textsOf(facts(), WORDS, { withheld });
  assert.match(text(`${DISTRICT}1973-05-30`, now), /The Ulster Unionist Party won the most seats, the SDLP won 83 \(15\.8%\) and Alliance won 63 \(12\.0%\)\.$/);
  assert.match(text(`${DISTRICT}1997-05-21`, now), /The Ulster Unionist Party won the most seats, the SDLP won 120/);
  assert.match(text(`${DISTRICT}1977-05-18`, now), /Compared with 1973, the Democratic Unionist Party gained 53 seats\./);
  assert.match(text(`${DISTRICT}2001-06-07`, now), /Compared with 1997, the Democratic Unionist Party gained 40 seats\./);
  for (const [key, t] of now) if (t !== TEXT.get(key)) assert.match(key, /districts__(1973|1977|1997|2001)/);
});

test('a total in words a person approved is a sentence of its own, before the other parties', () => {
  const key = `${DISTRICT}1973-05-30`;
  const wordings = [{ election: key, party: 'uup', sentence: 'district.parties-official-unionists' }];
  const now = textsOf(facts(), WORDS_NOW, { wordings });
  const uup = /** @type {number} */ (describeElections(facts(), WORDS_NOW).find((d) => d.key === key)?.bySeats['uup']);
  assert.match(text(key, now), new RegExp(`first past the post at the previous council elections\\. Candidates elected as Official Unionists or Unionists won ${uup} of the 526 seats\\. The SDLP won 83 seats \\(15\\.8%\\) and Alliance won 63 \\(12\\.0%\\)\\.$`));
  // The rounds after are compared with the same figure.
  assert.equal(text(`${DISTRICT}1977-05-18`, now), text(`${DISTRICT}1977-05-18`));
});

test('a party without a name leaves out that election\'s text and says which party', () => {
  const words = structuredClone(WORDS);
  delete words.parties['tuv'];
  const missing = describeElections(facts(), words).filter((d) => d.unnamedParty);
  assert.ok(missing.length > 0 && missing.every((d) => d.unnamedParty === 'tuv' && d.text === ''));
});

test('a council year before 1973 says which councils voted and when, and no result', () => {
  const f = facts();
  const round = (/** @type {string} */ council, /** @type {string} */ name, /** @type {string} */ date, kind = 'general') => ({ key: `${council}__${date}`, council, name, date, kind, systems: ['block-vote'] });
  const year = (/** @type {number} */ y, /** @type {import('@civgraph/core/election-text/facts.mjs').CouncilRound[]} */ rounds, /** @type {string[]} */ councilsMissing = []) => {
    f.elections.push({ key: `ni-local__${y}`, kind: 'council-year', body: 'ni-local', date: String(y), title: `${y}`, rounds, councilsMissing });
  };
  year(1947, [round('portadown-borough-council', 'Portadown Borough Council', '1947-09-25'), round('belfast-county-borough-council', 'Belfast County Borough Council', '1947-05-08', 'by-election'), round('belfast-county-borough-council', 'Belfast County Borough Council', '1947-08-14', 'by-election')]);
  year(1949, [round('larne-borough-council', 'Larne Borough Council', '1949-05-18'), round('antrim-county-council', 'Antrim County Council', '1949-06-02'), round('larne-rural-district-council', 'Larne Rural District Council', '1949-06-02')], ['down-county-council', 'comber-town-commissioners']);
  // A date fixed by law (15 January) gives the month only.
  year(1931, ['a', 'b', 'c', 'd'].map((c) => round(`${c}-urban-district-council`, `${c.toUpperCase()} Urban District Council`, '1931-01-15')));
  const now = textsOf(f);
  assert.equal(now.get('ni-local__1947'), 'Election for Portadown Borough Council, held on 25 September 1947. There were also by-elections for Belfast County Borough Council in May and August.');
  assert.equal(now.get('ni-local__1949'), 'Elections for five of Northern Ireland’s councils (2 county councils, 1 rural district council, 1 urban council and 1 town commission). The urban councils voted on 18 May, and the county and rural district councils on 2 June 1949.'.replace('five', '5'));
  assert.equal(now.get('ni-local__1931'), 'Elections for 4 of Northern Ireland’s urban councils, held in January 1931.');
});

test('referendums', () => {
  assert.match(text('northern-ireland-referendum__1998-05-22-belfast-agreement'), /Northern Ireland voted 71\.1% Yes \/ 28\.9% No, on a turnout of 81\.1%\./);
  assert.match(text('northern-ireland-referendum__2016-06-23-eu-membership'), /Remain had a majority in 11 of the 18 constituencies\./);
});

test('every text reads as sentences', () => {
  for (const [key, t] of TEXT) {
    assert.doesNotMatch(t, / {2}|,,|\.\.|,\.| ,|[{}']|undefined|null|NaN/, key);
    assert.match(t, /\.$/, key);
    for (const s of t.split(/(?<=[.?”]) (?=\S)/)) assert.match(s, /^[\p{Lu}\d“]/u, `${key}: ${s}`);
  }
});

test('the words: every sentence the program asks for is there, every one there is used, every party id is one the records use', () => {
  const words = loadRegistry('election-text');
  const dir = path.join(REPO_ROOT, 'packages/core/src/election-text');
  const code = readdirSync(dir).map((f) => readFileSync(path.join(dir, f), 'utf8')).join('\n');
  for (const [, id] of code.matchAll(/'((?:addition|results|extra|government|district|dates|councils|referendum)\.[a-z0-9-]+)'/g)) assert.ok(words.sentences[/** @type {string} */ (id)], `${id} has no sentence`);
  // Ids the program puts together: district.opening..., district.parties-no-figure, the first-... sentences and councils.also....
  const made = /^(district\.(opening|parties|others|first-)|extra\.first-|councils\.also)/;
  for (const id of Object.keys(words.sentences)) assert.ok(code.includes(`'${id}'`) || made.test(id), `${id} is never used`);
  for (const body of Object.values(words.bodies)) for (const rule of body.extras) assert.ok(EXTRA_RULES[rule], rule);
  // The records' ids: an entity's, the slug a palette or a Wikidata link is kept under, or a label's own slug in the results.
  const known = JSON.stringify(loadRegistry('parties')) + JSON.stringify(facts());
  for (const id of [...Object.keys(words.parties), ...Object.keys(words.independents)]) assert.ok(known.includes(`"${id}"`), `${id} is no party id the records use`);
  assert.equal(words.credit, "Generated from Civgraph's records");
  assert.throws(() => fill('{nonsense} won.', { party: 'x' }, 'a.b'), /names \{nonsense\}/);
  const both = structuredClone(words);
  both.independents['sdlp'] = { one: 'x', many: 'x' };
  assert.match(registryErrors('election-text', both).join(), /sdlp is in parties too/);
});
