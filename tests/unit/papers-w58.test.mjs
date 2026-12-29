// Facts from the Irish parliamentary papers laid over the Westminster contests (stream w58-papers; owner approval of
// 17 Dec 2026): the electorates of 1900-1910, County Sligo 1835, the History of Parliament's voters shown as electors,
// the people who voted at contests of 1806-1835, and the 1829 return's other vote figures as source notes.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

/** @typedef {{ op: string, path?: string, value?: string }} Op */
/** @typedef {{ batch: string, alsoBatches?: string[], sourceFile: string, source: { title: string, url?: string }, additionalSources?: Array<{ title: string }>, reason?: string, sourceNote?: string, category?: string, operations: Op[] }} Fix */

const json = (/** @type {string} */ file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const DIR = 'data/elections-source/data/elections/house-of-commons-of-the-united-kingdom/';
/** @type {{ batches: Record<string, string>, records: Fix[] }} */
const doc = json('data/elections/corrections/source-checked-fixes.json');
const inBatch = (/** @type {string} */ batch) => doc.records.filter((r) => r.batch === batch || (r.alsoBatches || []).includes(batch));
const fix = (/** @type {string} */ contest) => doc.records.find((r) => r.sourceFile === `${DIR}${contest}.json`);
const set = (/** @type {Fix | undefined} */ r, /** @type {string} */ path) => r?.operations.filter((op) => op.op === 'set' && op.path === path).at(-1)?.value;
const ELECTORATE = 'Constituency.countInfo.Total_Electorate';
const POLL = 'Constituency.countInfo.Total_Poll';
/** The votes a contest file holds. @param {string} contest */
const votes = (contest) => json(`${DIR}${contest}.json`).Constituency.countGroup
  .map((/** @type {{ Total_Votes?: string }} */ row) => Number(String(row.Total_Votes || '').replace(/,/g, '')) || 0);

test('W58P-01 the 233 electorates of 1900-1910 each come from a return of election charges, and are at least the votes', () => {
  const records = inBatch('w58-electors-1900-1910-2026-12-17');
  assert.equal(records.length, 233);
  for (const r of records) {
    const contest = r.sourceFile.slice(DIR.length, -'.json'.length);
    assert.match(contest, /^(1900|1906|1910)-/);
    const electorate = Number(set(r, ELECTORATE));
    const seats = Number(json(r.sourceFile).Constituency.countInfo.Number_Of_Seats) || 1;
    assert.ok(electorate > 0 && votes(contest).reduce((a, b) => a + b, 0) <= electorate * seats, contest);
    assert.match(String(set(r, 'electorateSource')), /return of election charges, H\.C\. 19(01|06|10|11) \(\d+\), [a-z]+, \d+, p\. \d+\)$/);
  }
  assert.equal(set(fix('1900-09-26/antrim-n'), ELECTORATE), '8600');
  assert.match(String(set(fix('1900-09-26/antrim-n'), 'electorateSource')), /H\.C\. 1901 \(352\), lix, 145, p\. 72\)$/);
});

test('W58P-02 County Sligo 1835 has 804 electors; the borough keeps its 694', () => {
  assert.equal(set(fix('1835-01-06/county-sligo'), ELECTORATE), '804');
  assert.equal(json(`${DIR}1835-01-06/sligo.json`).Constituency.countInfo.Total_Electorate, '694');
  assert.equal(fix('1835-01-06/sligo'), undefined);
});

test('W58P-03 a proved number of voters moves from the electorate to the total poll; Thorne\'s figures stay', () => {
  const records = inBatch('w58-voters-not-electors-2026-12-17');
  assert.equal(records.length, 26);
  const moved = records.filter((r) => set(r, POLL) !== undefined && !(r.alsoBatches || []).includes('w59-papers-owner-2026-12-18'));
  assert.equal(moved.length, 19);
  // Three of 1830 have the number their clerks returned as entitled to vote since the owner's yes of 26 Dec 2026
  // (parliamentary-returns.test.mjs); the number who voted is still the poll. Athlone in 1831 has the boundary
  // commissioners' 71 electors, H.C. 1831-2 (519), p. ix. Downpatrick and Newry in 1831, and four counties of 1826,
  // have the figures the owner chose on 29 Dec 2026 (electors-1831-commissioners, freeholders-1825).
  const RETURNED = { '1830-07-29/londonderry-city': '650', '1830-07-29/youghal': '242', '1830-07-29/dublin-university': '96', '1831-04-28/athlone': '71', '1831-04-28/downpatrick': '493', '1831-04-28/newry': '624', '1826-06-07/cavan': '7814', '1826-06-07/county-dublin': '4338', '1826-06-07/kerry': '6716', '1826-06-07/westmeath': '2847' };
  for (const r of moved) assert.equal(set(r, ELECTORATE), /** @type {Record<string, string>} */ (RETURNED)[r.sourceFile.slice(DIR.length, -'.json'.length)] ?? '', r.sourceFile);
  assert.equal(set(fix('1826-06-07/cavan'), POLL), '4706');
  assert.equal(set(fix('1831-04-28/newry'), POLL), '554');
  // Cleared: no electorate and no poll. Dublin University 1830 has its 79 voters as the poll since the owner's yes of
  // 18 Dec 2026 to North's 16 votes (w59-papers round 2; papers-w59.test.mjs W59P-05); its electorate is the return's of 1830.
  for (const c of ['1826-06-07/county-galway', '1830-07-29/dublin-university', '1830-12-04/youghal']) {
    assert.equal(set(fix(c), ELECTORATE), { '1830-07-29/dublin-university': '96', '1826-06-07/county-galway': '16406' }[c] ?? '');
    assert.equal(set(fix(c), POLL), c === '1830-07-29/dublin-university' ? '79' : undefined);
  }
  assert.equal(set(fix('1831-04-28/kilkenny-city'), 'electorateSource'), 'Estimated number qualified to vote, 1831 (History of Parliament)');
  for (const c of ['1802-07-05/county-mayo', '1818-06-17/county-cork', '1831-04-28/coleraine']) assert.equal(fix(c), undefined, c);
});

test('W58P-04 people who voted fit the votes held: all of them in one seat, half to all in two', () => {
  const records = inBatch('w58-persons-polled-2026-12-17');
  assert.equal(records.length, 51);
  for (const r of records) {
    const contest = r.sourceFile.slice(DIR.length, -'.json'.length);
    const poll = Number(set(r, POLL));
    const sum = votes(contest).reduce((a, b) => a + b, 0);
    const seats = Number(json(r.sourceFile).Constituency.countInfo.Number_Of_Seats) || 1;
    assert.ok(seats === 1 ? poll >= sum : poll >= sum / 2 && poll <= sum, `${contest}: ${poll} of ${sum}`);
    // A file corrected before keeps its first source; the return is then one of its additional sources.
    assert.ok([r.source, ...(r.additionalSources || [])].some((x) => /H\.C\. 18(29|36) \((208|227)\)/.test(x.title)), contest);
  }
  assert.equal(set(fix('1835-01-06/belfast'), POLL), '1407');
  // Not added: the return's figure does not fit the votes held (two votes each would exceed it).
  assert.equal(set(fix('1835-01-06/meath'), POLL), undefined);
});

test('W58P-07 the source line says "added" at the 48 contests that had no total poll, and "corrected" where another figure was replaced', () => {
  const own = doc.records.filter((r) => r.batch === 'w58-persons-polled-2026-12-17');
  assert.equal(own.length, 49);
  for (const r of own) assert.equal(json(r.sourceFile).Constituency.countInfo.Total_Poll, '', r.sourceFile);
  const added = own.filter((r) => r.category === 'total-poll-added');
  assert.equal(added.length, 48);
  for (const r of added) assert.deepEqual(r.operations.map((o) => o.path), [POLL], r.sourceFile);
  // County Dublin 1835: its electorate was replaced too (2,478 by 2,132).
  assert.deepEqual(own.filter((r) => r.category === 'figures').map((r) => r.sourceFile.slice(DIR.length)), ['1835-01-06/county-dublin.json']);
});

test('W58P-05 the 1829 return\'s other vote figures are notes, not changes; Galway 1818 is paired by name', () => {
  const records = inBatch('w58-return-1829-votes-2026-12-17');
  assert.equal(records.length, 23);
  for (const r of records) assert.match(String(r.sourceNote), /^(.* )?The return of contested elections of 1829 \(H\.C\. 1829 \(208\), xxii, 1, p\. \d+\) prints other votes: /);
  const galway = String(fix('1818-06-17/county-galway')?.sourceNote);
  assert.ok(galway.includes('D. B. Daly 2,523 (shown: Rt Hon. Denis Bowes Daly, 2,766)'));
  assert.ok(galway.includes('James Daly 4,898 (shown: James Daly, 5,293)'));
  assert.deepEqual(fix('1818-06-17/county-galway')?.operations, []);
});

test('W58P-06 every w58 record names a file that exists and a batch that is described', () => {
  for (const r of doc.records.filter((x) => [x.batch, ...(x.alsoBatches || [])].some((b) => b.startsWith('w58-')))) {
    assert.ok(existsSync(new URL(`../../${r.sourceFile}`, import.meta.url)), r.sourceFile);
    for (const b of [r.batch, ...(r.alsoBatches || [])]) assert.ok(doc.batches[b], b);
  }
});
