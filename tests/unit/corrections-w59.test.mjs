// Corrections two agreeing independent sources confirm (stream w59-corrections; the owner's decision of
// 18 Dec 2026 extending the standing two-source rule to vote figures, party labels and electorates), and
// the three birth dates the owner settled as rough dates the same day (w59-crosscheck questions 4, 6, 7).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ELECTIONS = 'data/elections-source/data/elections/';
const BATCH = 'w59-corrections-2026-12-18';
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const fixes = json('data/elections/corrections/source-checked-fixes.json');
/** @type {Array<{ batch: string, alsoBatches?: string[], sourceFile: string, source: object, additionalSources?: object[], operations: any[] }>} */
const mine = fixes.records.filter((/** @type {any} */ r) => r.batch === BATCH || (r.alsoBatches || []).includes(BATCH));

/** The contest as the build reads it, after the source-checked fixes. @param {string} file */
function fixed(file) {
  const full = path.join(ROOT, ELECTIONS, file);
  return applySourceCheckedFixes(full, JSON.parse(readFileSync(full, 'utf8')));
}
/** @param {any} raw */
const rows = (raw) => raw.Constituency?.countGroup || raw.candidates || [];
/** @param {any} raw @param {string} name */
const row = (raw, name) => rows(raw).find((/** @type {any} */ r) => (r.candidateName || r.name) === name);
const num = (/** @type {unknown} */ v) => Number(String(v ?? '').replace(/,/g, ''));

test('W59C-01 the batch is described, has one record per contest, and every record cites two sources', () => {
  assert.ok(fixes.batches[BATCH]);
  const files = fixes.records.map((/** @type {any} */ r) => r.sourceFile);
  assert.equal(new Set(files).size, files.length, 'one record per sourceFile');
  assert.equal(mine.length, 13);
  for (const r of mine) assert.ok(r.source && r.additionalSources?.length, `${r.sourceFile} cites a second source`);
});

test('W59C-02 1918 labels: Burn Labour Unionist; the Belfast LRC four Belfast Labour; Bennett Independent Labour; Carolan Sinn Féin', () => {
  const D = 'dail-eireann/1918-12-14/';
  assert.equal(row(fixed(D + 'belfast-st-annes.json'), 'Thomas Burn').party, 'Labour Unionist');
  assert.equal(row(fixed(D + 'belfast-cromac.json'), 'James Freeland').party, 'Belfast Labour');
  const pottinger = fixed(D + 'belfast-pottinger.json');
  assert.equal(row(pottinger, 'Samuel Porter').party, 'Belfast Labour');
  assert.equal(row(pottinger, 'James Bennett').party, 'Independent Labour');
  const shankill = fixed(D + 'belfast-shankill.json');
  assert.equal(row(shankill, 'Samuel Kyle').party, 'Belfast Labour');
  assert.equal(row(shankill, 'Michael Carolan').party, 'Sinn Féin');
  // Walker and the UK Parliament results may share a lineage, so each LRC relabel also cites a
  // newspaper printing the man Lab. (coordinator follow-up, 18 Dec 2026).
  for (const file of ['belfast-cromac.json', 'belfast-pottinger.json', 'belfast-shankill.json', 'belfast-victoria.json']) {
    const r = mine.find((x) => x.sourceFile.endsWith(D + file));
    assert.ok(r?.additionalSources?.some((/** @type {any} */ s) => s.kind === 'newspaper' && /\(Lab\.\)|printed Lab\./.test(s.title)), `${file} cites a newspaper`);
  }
  const victoria = fixed(D + 'belfast-victoria.json');
  assert.equal(row(victoria, 'Robert Waugh').party, 'Belfast Labour');
  // Held for a page check (owner, 18 Dec 2026): Carney stays 395 here and 539 in the Westminster record.
  assert.equal(row(victoria, 'Miss Winifred Carney').first_pref, 395);
  const wmVictoria = fixed('house-of-commons-of-the-united-kingdom/1918-12-14/belfast-victoria.json');
  assert.equal(num(row(wmVictoria, 'Winifred Carney').Total_Votes), 539);
});

test('W59C-03 1918 votes: Mid Armagh 5,689 in both records, South Roscommon 4,233, East Donegal 40, East Down 4,312', () => {
  const D = 'dail-eireann/1918-12-14/';
  const W = 'house-of-commons-of-the-united-kingdom/1918-12-14/';
  for (const r of [row(fixed(D + 'armagh-mid.json'), "Liam O'Brien")]) {
    assert.equal(r.first_pref, 5689);
    assert.deepEqual(r.counts, [5689]);
  }
  const wmArmagh = fixed(W + 'armagh-mid.json');
  assert.equal(num(row(wmArmagh, "Liam O'Brien").Total_Votes), 5689);
  // The majority the newspapers print: Lonsdale 8,431 - 2,742.
  assert.equal(num(row(wmArmagh, 'James Rolston Lonsdale').Total_Votes) - 5689, 2742);
  const ros = fixed(D + 'roscommon-south.json');
  assert.equal(row(ros, 'John Hayden').first_pref, 4233);
  assert.equal(row(ros, 'Harry Boland').first_pref - 4233, 6452, 'the majority Freeman\'s Journal prints');
  assert.equal(num(row(fixed(W + 'donegal-e.json'), "Samuel O'Flaherty").Candidate_First_Pref_Votes), 40);
  assert.equal(num(row(fixed(W + 'down-e.json'), 'Michael J. Johnston').Total_Votes), 4312);
});

test('W59C-04 Cusack, Belfast South 1997, Independent Labour; the votes still add up to the valid poll', () => {
  const raw = fixed('house-of-commons-of-the-united-kingdom/1997-05-01/belfast-south.json');
  assert.equal(row(raw, 'Niall Cusack').Party_Name, 'Independent Labour');
  const sum = rows(raw).reduce((/** @type {number} */ s, /** @type {any} */ r) => s + num(r.Total_Votes), 0);
  assert.equal(sum, num(raw.Constituency.countInfo.Valid_Poll));
});

test('W59C-05 Belfast council 1927 electorates: St George\'s 6,883, Shankill 14,205; votes match the valid poll', () => {
  for (const [file, electorate] of [['st-georges.json', 6883], ['shankill.json', 14205]]) {
    const raw = fixed(`belfast-county-borough-council/1927-01-15/${file}`);
    const info = raw.Constituency.countInfo;
    assert.equal(num(info.Total_Electorate), electorate);
    assert.match(String(raw.electorateSource), /Irish News, 17 January 1927, p\. 5/);
    const sum = rows(raw).reduce((/** @type {number} */ s, /** @type {any} */ r) => s + num(r.Total_Votes), 0);
    assert.equal(sum, num(info.Valid_Poll));
  }
});

test('W59C-06 rough birth dates: O\'Rourke c. 1967, Connick c. 1963-64, Ferris 1952 only', () => {
  const doc = json('data/elections/persons/reference-dates.json');
  const people = doc.people;
  assert.equal(people['103280'].born, '1967');
  assert.equal(people['103280'].approx.born, true);
  assert.equal(people['103681'].born, '1963');
  assert.equal(people['103681'].approx.born, '1964');
  assert.equal(people['100734'].born, '1952');
  assert.equal(people['100734'].approx, undefined);
  for (const id of ['103280', '103681', '100734']) {
    assert.ok(doc.sources[people[id].source], `${id} cites a listed work`);
    assert.ok(people[id].preferOver?.born, `${id} is shown in place of Wikidata's date`);
    assert.ok(people[id].checkedAgainst?.born?.length, `${id} names the sources checked`);
  }
});
