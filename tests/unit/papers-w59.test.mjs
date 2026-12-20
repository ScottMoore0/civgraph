// Figures settled by H. S. Smith's Register of Parliamentary Contested Elections (2nd edn, 1842) with a second
// independent source (stream w59-papers; owner brief of 18 Dec 2026): six electorates of 1841, three numbers of people
// who voted, and County Dublin's electorate of 1835 (a doubt left open by w58-papers).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

/** @typedef {{ op: string, path?: string, value?: string }} Op */
/** @typedef {{ title: string, url?: string | null }} Source */
/** @typedef {{ batch: string, alsoBatches?: string[], sourceFile: string, source: Source, additionalSources?: Source[], reason?: string, category?: string, operations: Op[] }} Fix */

const json = (/** @type {string} */ file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const DIR = 'data/elections-source/data/elections/house-of-commons-of-the-united-kingdom/';
/** @type {{ batches: Record<string, string>, records: Fix[] }} */
const doc = json('data/elections/corrections/source-checked-fixes.json');
const inBatch = (/** @type {string} */ batch) => doc.records.filter((r) => r.batch === batch || (r.alsoBatches || []).includes(batch));
const fix = (/** @type {string} */ contest) => doc.records.filter((r) => r.sourceFile === `${DIR}${contest}.json`);
const set = (/** @type {Fix | undefined} */ r, /** @type {string} */ path) => r?.operations.filter((op) => op.op === 'set' && op.path === path).at(-1)?.value;
const ELECTORATE = 'Constituency.countInfo.Total_Electorate';
const POLL = 'Constituency.countInfo.Total_Poll';
const SS = /^H\. S\. Smith, The Register of Parliamentary Contested Elections; .*2nd edn \(London: Simpkin, Marshall, and Co\., 1842\), p\. \d{3}$/;
const WALKER = /^Parliamentary Election Results in Ireland, 1801-1922, ed\. B\. M\. Walker \(Royal Irish Academy, 1978\), p\. \d+$/;
const titles = (/** @type {Fix} */ r) => [r.source, ...(r.additionalSources || [])].map((s) => s.title);
/** @param {string} contest */
const votes = (contest) => json(`${DIR}${contest}.json`).Constituency.countGroup
  .map((/** @type {{ Total_Votes?: string }} */ row) => Number(String(row.Total_Votes || '').replace(/,/g, '')) || 0);

test('W59P-01 six electorates of 1841 agree in Walker and Stooks Smith; each record cites both and fits the votes', () => {
  const expected = { 'clare': '1785', 'ennis': '230', 'enniskillen': '179', 'kerry': '1401', 'londonderry-city': '906', 'newry': '1089' };
  const records = inBatch('w59-stooks-smith-2026-12-18').filter((r) => set(r, ELECTORATE) !== undefined);
  assert.equal(records.length, 6);
  for (const [seat, electorate] of Object.entries(expected)) {
    const found = fix(`1841-06-29/${seat}`);
    assert.equal(found.length, 1, seat);
    const r = found[0];
    assert.equal(set(r, ELECTORATE), electorate, seat);
    assert.ok(titles(r).some((t) => SS.test(t)) && titles(r).some((t) => WALKER.test(t)), seat);
    // The label must survive classify.mjs, which rewrites ", 1234" as " in 1234".
    assert.doesNotMatch(String(set(r, 'electorateSource')), /,\s*\d{4}/, seat);
    const seats = Number(json(r.sourceFile).Constituency.countInfo.Number_Of_Seats) || 1;
    assert.ok(votes(`1841-06-29/${seat}`).reduce((a, b) => a + b, 0) <= Number(electorate) * seats, seat);
  }
});

test('W59P-02 people who voted: Cork city 1826, Galway 1832, Dungarvan May 1835', () => {
  const polls = { '1826-12-29/cork-city': 1989, '1832-12-08/galway-borough': 1795, '1835-05-04/dungarvan': 448 };
  for (const [contest, poll] of Object.entries(polls)) {
    const [r] = fix(contest);
    assert.equal(set(r, POLL), String(poll), contest);
    assert.ok(titles(r).some((t) => SS.test(t)) && titles(r).some((t) => /H\.C\. 18(29|36) \((208|227)\)/.test(t)), contest);
    const sum = votes(contest).reduce((a, b) => a + b, 0);
    const seats = Number(json(r.sourceFile).Constituency.countInfo.Number_Of_Seats) || 1;
    assert.ok(seats === 1 ? sum === poll : poll >= sum / seats && poll <= sum, `${contest}: ${poll} of ${sum}`);
  }
});

test('W59P-03 County Dublin 1835 has 2,132 electors (return of 1836 and Walker); Sligo cites Walker\'s printed page', () => {
  const [dublin] = fix('1835-01-06/county-dublin');
  assert.equal(set(dublin, ELECTORATE), '2132');
  assert.equal(set(dublin, POLL), '1480');
  assert.ok(dublin.alsoBatches?.includes('w59-papers-doubts-2026-12-18'));
  const [sligo] = fix('1835-01-06/county-sligo');
  assert.ok(titles(sligo).some((t) => t.endsWith('(Royal Irish Academy, 1978), p. 60')));
  assert.match(String(set(sligo, 'electorateSource')), /the same in Walker, p\. 60\)$/);
});

test('W59P-04 every w59 record names a file that exists and a batch that is described, once per file', () => {
  const seen = new Set();
  for (const r of doc.records.filter((x) => [x.batch, ...(x.alsoBatches || [])].some((b) => b.startsWith('w59-')))) {
    assert.ok(existsSync(new URL(`../../${r.sourceFile}`, import.meta.url)), r.sourceFile);
    assert.ok(!seen.has(r.sourceFile), r.sourceFile);
    seen.add(r.sourceFile);
    for (const b of [r.batch, ...(r.alsoBatches || [])]) assert.ok(doc.batches[b], b);
  }
  // Round 1: 11 files. Round 2 (owner's answers of 18 Dec 2026): Dublin University 1830, Monaghan 1826 and 46 polls.
  // And the 14 files of w59-corrections, whose batch came in with its own branch.
  assert.equal(seen.size, 11 + 2 + 46 + 14);
});

test('W59P-05 Dublin University 1830: North 16 and 79 voted (Stooks Smith and the History of Parliament; owner yes)', () => {
  const [r] = fix('1830-07-29/dublin-university');
  assert.ok(r.alsoBatches?.includes('w59-papers-owner-2026-12-18'));
  const north = r.operations.filter((op) => op.op === 'candidate' && /** @type {{ name?: string }} */ (op).name === 'John Henry North');
  assert.equal(north.length, 1);
  assert.equal(/** @type {{ set: Record<string, string> }} */ (/** @type {unknown} */ (north[0])).set['Total_Votes'], '16');
  assert.equal(set(r, POLL), '79');
  assert.equal(33 + 30 + 16, 79);
  assert.ok(titles(r).some((t) => / p\. 225$/.test(t) && SS.test(t)) && titles(r).some((t) => WALKER.test(t)));
  // Walker's 13 stays on record in the note.
  assert.match(String(r.reason), /Walker prints 13\./);
  assert.doesNotMatch(String(r.reason), /not shown as the total poll/);
});

test('W59P-06 Monaghan 1826: Walter Tyler (Stooks Smith and the return of 1829; owner yes)', () => {
  const [r] = fix('1826-06-07/monaghan');
  const op = r.operations.find((o) => o.op === 'candidate');
  assert.deepEqual(/** @type {{ name?: string, set?: Record<string, string> }} */ (op), { op: 'candidate', name: 'Walter Taylor', set: { Surname: 'Tyler', candidateName: 'Walter Tyler' } });
  assert.match(String(/** @type {{ sourceNote?: string }} */ (r).sourceNote), /Tyler 171 \(shown: Walter Tyler, 170\)/);
  assert.ok(titles(r).some((t) => / p\. 237$/.test(t) && SS.test(t)) && titles(r).some((t) => /H\.C\. 1829 \(208\)/.test(t)));
  // He keeps person 125919 (label-blanked-identity-keys.csv), so his old address walter-taylor-125919 answers through
  // the id at its end (browse-page.js) and the published name keys stay his (address ledger).
  const keys = readFileSync(new URL('../../data/elections/persons/label-blanked-identity-keys.csv', import.meta.url), 'utf8');
  assert.match(keys, /^house-of-commons-of-the-united-kingdom__1826-06-07,Monaghan,Walter Tyler,Walter Taylor\|,125919,w59-papers$/m);
  const ledger = json('data/elections/persons/published-person-addresses.json').aliases;
  for (const key of ['walter-taylor', 'name-walter-taylor', 'walter-tyler']) assert.equal(ledger[key], '125919', key);
  assert.ok('walter-taylor-125919' in json('data/elections/published-graph-ids.json').ids.person);
});

test('W59P-07 46 one-seat polls from Stooks Smith equal the votes shown', () => {
  const records = inBatch('w59-stooks-smith-voted-2026-12-18');
  assert.equal(records.length, 46);
  for (const r of records) {
    const contest = r.sourceFile.slice(DIR.length, -'.json'.length);
    assert.equal(Number(json(r.sourceFile).Constituency.countInfo.Number_Of_Seats) || 1, 1, contest);
    assert.equal(Number(set(r, POLL)), votes(contest).reduce((a, b) => a + b, 0), contest);
    assert.ok(titles(r).some((t) => SS.test(t)), contest);
  }
});
