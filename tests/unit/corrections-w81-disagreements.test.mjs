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
  assert.deepEqual(shown('100461', 'born')?.slice(0, 2), ['1874-01-28', true], 'Larkin: the Dictionary, which lists Nevin\'s book; Boylan gives 21 January 1876, which Nevin says Larkin believed');
  assert.equal(dates.people['100461'].also.born.first.born, '1876-01-21');
  assert.deepEqual(shown('101174', 'died')?.slice(0, 2), ['1966-03', true], 'Joseph McGrath: 25 March in the Dictionary, 26 March in Wikipedia, March in Boylan');
  assert.deepEqual(shown('900076', 'born')?.slice(0, 2), ['1927-09-25', true], 'Gordon Wilson: Wikipedia, and September 1927 in Boylan');
  const quinlivan = json('data/elections/persons/non-candidate-persons.json').persons.find((/** @type {any} */ p) => p.personId === '915008');
  assert.equal(quinlivan.died, '1876-04-02');
  const term = json('data/offices/tenures/council-directories.json').tenures.find((/** @type {any} */ t) => t.personId === '915008' && t.ended === 'died');
  assert.equal(term.end, quinlivan.died, 'his seat as alderman ends the same day');
  assert.match(quinlivan.citations.at(-1).title, /^Minutes of Limerick Corporation, 13 April 1876/);
});

test('thirty-seven people: the Dictionary of Irish Biography before a date Wikidata took from an old version of Wikipedia', () => {
  const TAG = 'dib-dates@w81-disagreements';
  /** @type {string[]} */
  const mine = [];
  for (const [id, e] of Object.entries(/** @type {Record<string, any>} */ (dates.people))) {
    const from = [e.facts?.includes(TAG) && e, ...Object.values(e.also || {}).filter((a) => a.facts.includes(TAG))].filter(Boolean);
    if (!from.length || ['109578', '100461'].includes(id)) continue;   // above
    mine.push(id);
    for (const [field, was] of Object.entries(e.preferOver)) {
      const [value, first, source] = shown(id, field) || [];
      assert.ok(first && source, `${id} ${field}`);
      assert.match(String(source), /^James McGuire and James Quinn \(eds\), Dictionary of Irish Biography \(9 volumes, 2009\), vol\. \d, pp?\. \d+/, `${id} ${field}`);
      assert.match(String(was), /^Wikidata gives \d{4}/);
      assert.ok(!String(was).startsWith(`Wikidata gives ${value};`) && was !== `Wikidata gives ${value}`, `${id} ${field}`);
    }
  }
  assert.equal(mine.length, 37);
  assert.deepEqual(['100039', '134642', '100217', '100050'].map((id) => shown(id, id === '100039' || id === '134642' ? 'died' : 'born')?.[0]), ['1969-05-29', '1932-02-14', '1876', '1889-11-19'], 'Briscoe, Reynolds, Thomas Burke, Moylan');
  assert.equal(referenceDate(dates, '101133', 'born')?.approx, true, 'Colohan: about 1870');
});

test('four senators: the date the Wikipedia article gives now, where Wikidata has another; John Carroll, the month his sources share', () => {
  /** @type {[string, string, string][]} */
  const now = [['900098', 'died', '2000-04-02'], ['900133', 'born', '1855-02-09'], ['900133', 'died', '1934-08-25'], ['900118', 'born', '1942-12-23'], ['900141', 'born', '1865-11-09'], ['900104', 'died', '2018-04']];
  for (const [id, field, value] of now) {
    const [date, first, source] = shown(id, field) || [];
    assert.deepEqual([date, first], [value, true], `${id} ${field}`);
    assert.match(String(source), /^Wikipedia \(English\), /);
  }
});
