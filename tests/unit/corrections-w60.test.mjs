// The election records, birth dates and voting system corrected by stream w60-data (the owner's decisions B8 and
// B10 of 20 Dec 2026, and the standing two-source rule): the United Ulster Unionist Party candidates of 1977 and
// 1981 the import had filed as UUP, twelve other council labels, Court's poll of 2001, five facts of the Dail record
// of 1918, three birth dates, and Queen's University's single transferable vote at Stormont after 1929.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';
import { classifyElectionResult } from '../../scripts/build/election-manifest/classify.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ELECTIONS = 'data/elections-source/data/elections/';
const BATCH = 'w60-data-2026-12-20';
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const fixes = json('data/elections/corrections/source-checked-fixes.json');
/** @type {Array<{ batch: string, alsoBatches?: string[], sourceFile: string, source: { publisher?: string }, additionalSources?: Array<{ publisher?: string }>, operations: any[] }>} */
const mine = fixes.records.filter((/** @type {any} */ r) => r.batch === BATCH || (r.alsoBatches || []).includes(BATCH));

/** The contest as the build reads it, after the source-checked fixes. @param {string} file */
function fixed(file) {
  const full = path.join(ROOT, ELECTIONS, file);
  return applySourceCheckedFixes(full, JSON.parse(readFileSync(full, 'utf8')));
}
/** @param {any} raw @param {string} name */
const all = (raw, name) => (raw.Constituency?.countGroup || raw.candidates || []).filter((/** @type {any} */ r) => (r.candidateName || r.name) === name);

/** @type {Array<[string, string, string]>} file, candidate, party */
const LABELS = [
  ['1981-05-20/armagh-area-a', 'Robert Cummings', 'UUUP'],
  ['1981-05-20/armagh-area-b', 'Francis Little', 'UUUP'],
  ['1981-05-20/armagh-area-b', 'Frederick Hamilton', 'UUUP'],
  ['1981-05-20/ballymena-area-c', 'Ernest Johnston', 'UUUP'],
  ['1981-05-20/cookstown-area-a', 'Samuel Parke', 'UUUP'],
  ['1981-05-20/craigavon-area-d', 'Philip Black', 'UUUP'],
  ['1981-05-20/craigavon-area-d', 'Thomas Megarrell', 'UUUP'],
  ['1981-05-20/dungannon-area-c', 'James McNeill', 'UUUP'],
  ['1981-05-20/lisburn-area-c-corrected', 'George Morrison', 'UUUP'],
  ['1981-05-20/lisburn-area-d', 'John Curry', 'UUUP'],
  ['1981-05-20/lisburn-area-e', 'James Davis', 'UUUP'],
  ['1981-05-20/magherafelt-area-b-corrected', 'Robert Overend', 'UUUP'],
  ['1981-05-20/magherafelt-area-c', 'Ernest Caldwell', 'UUUP'],
  ['1977-05-18/carrickfergus-area-c', 'Gladys Ritchie', 'UUUP'],
  ['1977-05-18/castlereagh-area-b', 'John Scott', 'UUUP'],
  ['1977-05-18/castlereagh-area-c', 'Valerie Walsh', 'UUUP'],
  ['1977-05-18/down-area-a', 'Andrew Gaskin', 'UUUP'],
  ['1977-05-18/ards-area-c', 'William Dempster', 'UUUP'],
  ['1977-05-18/banbridge-area-a', 'John Porter', 'UUUP'],
  ['1977-05-18/banbridge-area-b', 'John McKinstry', 'UUUP'],
  ['1977-05-18/dungannon-area-a', 'Ian McCormick', 'UUUP'],
  ['1977-05-18/larne-area-c', 'Thomas McKeever', 'UUUP'],
  ['1977-05-18/lisburn-area-d', 'Andrew Oliver', 'Vanguard Unionist Progressive Party'],
  ['1973-05-30/cookstown-area-a', 'Laurence Loughran', 'Independent'],
  ['1973-05-30/moyle-area-b', 'R. W. Taggart', 'Independent'],
  ['1973-05-30/ballymena-area-c', 'Elizabeth Roulton', 'Vanguard Unionist Progressive Party'],
  ['1973-05-30/ballymoney-area-b-corrected', 'William Logan', 'UUP'],
  ['1973-05-30/ballymoney-area-c', 'Frederick Holland', 'UUP'],
  ['1981-05-20/ballymoney-area-a', 'Olive Craig', 'UUP'],
  ['1985-05-15/lg85-nod-ballyholme-and-groomsport', 'Enid Stringer', 'UUP'],
  ['1989-05-17/carrick-castle', 'Margaret Cross', 'DUP'],
  ['1993-05-19/erne-west', 'Stephen Huggett', 'Sinn Féin'],
  ['2001-06-07/downshire', 'Joanne Johnston', 'Conservative'],
  ['2001-06-07/balmoral', 'Thomas Morrow', 'PUP'],
];

test('W60D-01 the batch is described, has one record per contest, and every record cites two sources, the official sheet among them for a council', () => {
  assert.ok(fixes.batches[BATCH]);
  const files = fixes.records.map((/** @type {any} */ r) => r.sourceFile);
  assert.equal(new Set(files).size, files.length, 'one record per sourceFile');
  assert.equal(mine.length, 38);
  for (const r of mine) {
    const sources = [r.source, ...(r.additionalSources || [])];
    assert.ok(sources.length >= 2, `${r.sourceFile} cites a second source`);
    if (r.sourceFile.includes('/local-government/')) {
      assert.ok(sources.some((s) => /Electoral Office/.test(s.publisher || '')), `${r.sourceFile} cites the declaration sheet`);
      assert.ok(sources.some((s) => /ARK/.test(s.publisher || '')), `${r.sourceFile} cites ARK`);
    }
  }
});

test('W60D-02 council labels: every row of each candidate carries the party on the declaration sheet', () => {
  for (const [file, name, party] of LABELS) {
    const found = all(fixed(`local-government/${file}.json`), name);
    assert.ok(found.length, `${file}: ${name}`);
    for (const r of found) assert.equal(r.Party_Name, party, `${file}: ${name}`);
  }
});

test('W60D-03 Court 2001: 10,085 polled, 9,752 valid and 333 invalid', () => {
  const info = fixed('local-government/2001-06-07/court.json').Constituency.countInfo;
  assert.equal(Number(info.Total_Poll), 10085);
  assert.equal(Number(info.Valid_Poll), 9752);
});

test('W60D-04 the Dail record of 1918: Kilbride, Alexander, Nugent, McCalmont, Hazleton', () => {
  const D = 'dail-eireann/1918-12-14/';
  const kilbride = all(fixed(D + 'kildare-south.json'), 'Denis Kilbride')[0];
  assert.equal(kilbride.first_pref, 1545);
  assert.equal(kilbride.final_count, 1545);
  assert.deepEqual(kilbride.counts, [1545]);
  assert.equal(all(fixed(D + 'belfast-st-annes.json'), 'William Alexander')[0].party, 'Independent Unionist');
  assert.equal(all(fixed(D + 'westmeath.json'), 'Sir Walter Nugent')[0].party, 'Independent Nationalist');
  assert.equal(all(fixed(D + 'antrim-east.json'), 'Br-Gen Robert McCalmont').length, 1);
  assert.equal(all(fixed(D + 'louth.json'), 'Richard Hazleton').length, 1);
});

test('W60D-05 birth dates: Connick 27 August 1964, Barry 1963, Murphy O\'Mahony c. 1968', () => {
  const doc = json('data/elections/persons/reference-dates.json');
  const people = doc.people;
  assert.equal(people['103681'].born, '1964-08-27');
  assert.equal(people['103681'].approx, undefined);
  assert.equal(people['100487'].born, '1963');
  assert.equal(people['100487'].approx, undefined);
  assert.equal(people['103473'].born, '1968');
  assert.equal(people['103473'].approx.born, true);
  for (const id of ['103681', '100487', '103473']) {
    assert.ok(doc.sources[people[id].source], `${id} cites a listed work`);
    assert.ok(people[id].preferOver?.born, `${id} is shown in place of Wikidata's date`);
    assert.ok(people[id].checkedAgainst?.born?.length >= 2, `${id} names the sources checked`);
  }
});

test('W60D-06 Stormont: the four Queen\'s University seats of a general election are STV after 1929, its by-elections and the territorial seats first past the post', () => {
  const system = (/** @type {string} */ date, /** @type {string} */ constituency, /** @type {number} */ seatsTotal) => classifyElectionResult(
    /** @type {any} */ ({ bodySlug: 'parliament-of-northern-ireland', body: 'Parliament of Northern Ireland', date }),
    /** @type {any} */ ({ constituency, seatsTotal, candidates: [] }),
  ).votingSystem;
  for (const date of ['1929-05-22', '1933-11-30', '1938-02-09', '1945-06-14', '1949-02-10', '1953-10-22', '1958-03-20', '1962-05-31', '1965-11-25']) {
    assert.equal(system(date, "Queen's University of Belfast", 4), 'stv-hare', date);
    assert.equal(system(date, 'Belfast, Bloomfield', 1), 'fptp', date);
  }
  assert.equal(system('1961-11-22', "Queen's University of Belfast", 1), 'fptp');
  assert.equal(system('1925-04-03', 'Antrim', 7), 'stv-hare');
});
