// Figures on which two held sources disagreed (w81-disagreements, 29 Dec 2026), as the build reads each contest.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';
import { referenceDate } from '../../scripts/lib/reference-person-facts.mjs';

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

test('electorates two books print alike, where the site had another (Walker pp. 28 and 33; Elliott and Flackes pp. 530, 531 and 552)', () => {
  /** @type {Record<string, number>} */
  const BOOKS = {
    '1970-06-18/north-antrim': 79930, '1970-06-18/south-antrim': 143274, '1970-06-18/armagh': 86847, '1970-06-18/north-down': 121196,
    '1970-06-18/fermanagh-and-south-tyrone': 70381, '1970-06-18/mid-ulster': 77143,
    '1981-04-09/fermanagh-and-south-tyrone': 72283, '1981-08-20/fermanagh-and-south-tyrone': 72834,
  };
  /** The turnout Elliott and Flackes print beside each. @type {Record<string, number>} */
  const TURNOUT = { '1970-06-18/north-antrim': 73.4, '1970-06-18/south-antrim': 68.0, '1970-06-18/fermanagh-and-south-tyrone': 91.2, '1970-06-18/mid-ulster': 91.4, '1981-08-20/fermanagh-and-south-tyrone': 88.6 };
  for (const [slug, electorate] of Object.entries(BOOKS)) {
    const info = contestOf(`house-of-commons-of-the-united-kingdom/${slug}`).Constituency.countInfo;
    assert.equal(Number(info.Total_Electorate), electorate, slug);
    const printed = TURNOUT[slug];
    if (printed) assert.ok([info.Total_Poll, info.Valid_Poll].some((poll) => Math.abs((100 * Number(poll)) / electorate - printed) <= 0.15), `${slug}: ${printed}`);
  }
});

test('Athlone (Roscommon), 1979: the electorate of the Department\'s book, between those of 1974 and 1985', () => {
  const electorate = (/** @type {string} */ day) => Number(contestOf(`ireland-local/${day}/athlone-roscommon`).meta.electorate);
  assert.equal(electorate('1979-06-07'), 5638);
  assert.ok(electorate('1974-06-18') < 5638 && 5638 < electorate('1985-06-20'));
});

const dates = json('data/elections/persons/reference-dates.json');
/** The date a page shows from the reference works, and whether it comes before Wikidata's. @param {string} id @param {string} field */
const shown = (id, field) => { const d = referenceDate(dates, id, field); return d && [d.value, d.preferred, d.source]; };

test('dates two works give, or the minutes of the man\'s own council', () => {
  assert.deepEqual(shown('109578', 'born')?.slice(0, 2), ['1936-09-14', true], 'Kemmy: the Dictionary of Irish Biography and Potter');
  assert.match(String(shown('109578', 'born')?.[2]), /vol\. 5, p\. 102; Matthew Potter/);
  assert.deepEqual(shown('101174', 'died')?.slice(0, 2), ['1966-03', true], 'Joseph McGrath: 25 March in the Dictionary, 26 March in Wikipedia, March in Boylan');
  assert.deepEqual(shown('900076', 'born')?.slice(0, 2), ['1927-09-25', true], 'Gordon Wilson: Wikipedia, and September 1927 in Boylan');
  const quinlivan = json('data/elections/persons/non-candidate-persons.json').persons.find((/** @type {any} */ p) => p.personId === '915008');
  assert.equal(quinlivan.died, '1876-04-02');
  const term = json('data/offices/tenures/council-directories.json').tenures.find((/** @type {any} */ t) => t.personId === '915008' && t.ended === 'died');
  assert.equal(term.end, quinlivan.died, 'his seat as alderman ends the same day');
  assert.match(quinlivan.citations.at(-1).title, /^Minutes of Limerick Corporation, 13 April 1876/);
});

test('a date Wikidata has wrong gives way to one that two independent sources give, both named', () => {
  /** @type {[string, string, string, RegExp][]} */
  const two = [
    ['100063', 'born', '1913-02-14', /vol\. 1, p\. 808; Who's Who, What's What and Where in Ireland \(1973\), p\. 37$/],
    ['113162', 'died', '1923-10-22', /vol\. 2, p\. 880; Houses of the Oireachtas, membership of the 4th Dáil, ended 22 October 1923$/],
    ['134642', 'died', '1932-02-14', /vol\. 8, p\. 462; Dáil Éireann debate, 9 March 1932$/],
    ['100490', 'born', '1926-07-21', /, p\. 183; Wikipedia \(English\), Patrick Lalor$/],
    ['103562', 'born', '1926-06-26', /, p\. 25; Wikipedia \(English\), Paddy Belton$/],
    ['100686', 'born', '1912-04-09', /, p\. 314; Wikipedia \(English\), Ted Russell \(Irish politician\)$/],
    ['105038', 'born', '1871-03-31', /^Henry Boylan.*pp\. 156–157; Wikipedia \(English\), Arthur Griffith$/],
    ['900138', 'born', '1865-06-13', /^Wikipedia \(English\), W\. B\. Yeats.*; Henry Boylan.*pp\. 454–456$/],
    ['900017', 'died', '1999-07-01', /^Wikipedia \(English\), William Whitelaw.*; CAIN, A Chronology of the Conflict, 1999$/],
    ['130647', 'died', '2011-12-21', /^Wikipedia \(English\), Michael Doherty.*; Seanad Éireann debate, 12 January 2012$/],
  ];
  for (const [id, field, value, source] of two) {
    const [date, first, cited] = shown(id, field) || [];
    assert.deepEqual([date, first], [value, true], `${id} ${field}`);
    assert.match(String(cited), source, `${id} ${field}`);
    assert.doesNotMatch(String(dates.people[id].preferOver[field]), new RegExp(`${value}$`), id);
  }
  // John Carroll: his sources share only the month
  assert.deepEqual(shown('900104', 'died')?.slice(0, 2), ['2018-04', true]);
});

test('every date this work put first names a second source', () => {
  const TAGS = ['dib-dates@w81-disagreements', 'two-sources@w81-disagreements'];
  const mine = Object.entries(/** @type {Record<string, any>} */ (dates.people))
    .filter(([, e]) => [e, ...Object.values(e.also || {})].some((a) => a.facts?.some((/** @type {string} */ f) => TAGS.includes(f))));
  assert.equal(mine.length, 11);
  for (const [id, e] of mine) for (const field of Object.keys(e.preferOver)) if (!e.also?.[field]?.facts.some((/** @type {string} */ f) => f.endsWith('@w82-one-source-dates'))) assert.ok(e.checkedAgainst?.[field]?.length, `${id} ${field}`);
});

test('an accent does not break an author\'s name into capitals: Donnacha Ó Beacháin', () => {
  for (const file of ['data/elections/article-agreements.json', 'data/elections/parties/party-events.json', 'data/offices/tenures/academic-w59-leaders.json', 'data/offices/tenures/journal-parties.json']) {
    const text = readFileSync(path.join(ROOT, file), 'utf8');
    assert.match(text, /Ó Beacháin, Donnacha, '‘Slightly Constitutional’ Politics/, file);
    assert.doesNotMatch(text, /\p{Ll}[ÁÉÍÓÚ]\p{Lu}/u, file);
  }
});

test('dates of death where the site had none: two independent sources each, both named, as exact as both give', () => {
  const TAG = 'deaths-two-sources@w81-disagreements';
  const mine = Object.entries(/** @type {Record<string, any>} */ (dates.people))
    .filter(([, e]) => [e, ...Object.values(e.also || {})].some((a) => a.facts?.includes(TAG)));
  assert.equal(mine.length, 151);   // 153 until two of them were joined to the records they belong to
  const exact = { 4: 0, 7: 0, 10: 0 };
  for (const [id, e] of mine) {
    // where one source alone gives the day (w82-one-source-dates), `first` keeps what the two gave
    const two = e.also?.died?.first ?? { died: e.died, checkedAgainst: e.checkedAgainst?.died };
    assert.match(two.died, /^\d{4}(-\d\d(-\d\d)?)?$/, id);
    assert.ok(e.died.startsWith(two.died), id);
    assert.match(two.checkedAgainst?.[0]?.title, /^(Belfast Gazette|Belfast Corporation|House of (?:Commons|Lords)|The Irish (?:Times|News)|Irish Examiner|The Echo|Mourne Observer|Agriland|Armagh I|RTÉ News|4NI|Kilkenny Now|Slugger|Republican News|CAIN|The Independent|Traditional Unionist Voice|Workers' Party|Communist Party|Lisburn|Dictionary of Ulster|Tim Cadogan|John S\. Crone|Henry Boylan|Dictionary of Irish|B\. M\. Walker|Joseph Haydn|Thom's|Houses of|Seanad|Dáil|Northern Ireland Assembly)/, id);
    exact[/** @type {4 | 7 | 10} */ (two.died.length)] += 1;
    if (e.born) assert.ok(Number(e.died.slice(0, 4)) - Number(e.born.slice(0, 4)) > 20, id);
  }
  assert.deepEqual(exact, { 4: 36, 7: 25, 10: 90 });
  // TheyWorkForYou does not say where its dates come from, so it is no second source
  assert.ok(!mine.some(([, e]) => (e.also?.died?.first ?? { checkedAgainst: e.checkedAgainst?.died }).checkedAgainst?.some((/** @type {{ title: string }} */ s) => /TheyWorkForYou/.test(s.title))));
  // what is left where it was the only support: the year a by-election or writ gives, or nothing (a vacancy filled early in a year may date from the year before)
  assert.deepEqual(['122801', '123787', '122838'].map((id) => dates.people[id].died.slice(0, 4)), ['1910', '1876', '1909']);
  assert.equal(shown('8169', 'died')?.[0], '2026', 'Anne Dickson: Wikipedia gives the day of her funeral');
  assert.equal(shown('101128', 'died')?.[0], '2026-11-01', 'Gerry Collins');
  assert.equal(shown('124412', 'died')?.[0], '1894-11-29', 'Monck: the Dictionary has his contest in Wicklow, 1848');
  assert.equal(shown('124734', 'died')?.[0], '1878-12', 'Dunbar: 4 December in Wikipedia, 3 December in Cadogan and Falvey');
  assert.equal(shown('123846', 'died')?.[0], '1913-01-03', 'the 2nd Duke of Abercorn: January in Thom\'s, not June');
});

test('the councillor for Larne Town of 1985 is not the Liam Kelly of Mid Tyrone and the Seanad', () => {
  assert.equal(json('data/elections/persons/wikidata-persons.json').persons['102771'], undefined);
  assert.equal(dates.people['102771'], undefined);
});
