/**
 * Walker v Wikipedia electorates (owner's rule of 5 Dec 2026, stream w41-electorates): where Walker
 * prints a contest's electorate his figure stands, unless a second independent source backs
 * Wikipedia's. The manifest overlay no longer applies a Wikipedia record to a contest a Walker record
 * covers; these checks keep the data consistent with that: no Wikipedia record contradicts a Walker
 * figure for the same contest, the Walker file's counts add up, no two seats of one election share a
 * Walker figure unless the volume prints it so (a shared figure was the row-bleed that gave Down North
 * 1886 Down East's electorate), and the audit's settled figures hold.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** @param {string} rel */
const read = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));
const DIR = 'data/elections/corrections/';
const SRC = 'data/elections-source/data/elections/house-of-commons-of-the-united-kingdom/';
/** @typedef {{ sourceFile: string, date: string, constituency: string, electorate: number, page?: number, heldAgrees?: boolean }} WalkerRecord */
/** @type {{ records: WalkerRecord[], counts: { figures: number, byElection: Record<string, number> } }} */
const PRE1918 = read(`${DIR}walker-pre1918-electorates.json`);
/** @type {Array<{ sourceFile: string, electorate: number }>} */
const WIKIPEDIA = read(`${DIR}wikipedia-electorates.json`).records;
/** @type {Array<{ sourceFile: string, field?: string, status?: string, proposedValue?: unknown, batch?: string, operations?: Array<{ op: string, path?: string, value?: unknown }> }>} */
const REVIEW = read(`${DIR}walker-electorate-review.json`).records;
const FIGURES_1832 = read(`${DIR}walker-1832-1880-figure-corrections.json`).records;
const FIXES = read(`${DIR}source-checked-fixes.json`).records;

/** Every electorate a Walker overlay file gives, by source file. */
const walker = new Map(PRE1918.records.map((r) => [r.sourceFile, r.electorate]));
for (const r of [...REVIEW, ...FIGURES_1832]) {
  if (r.status === 'applied' && r.field === 'electorate') walker.set(r.sourceFile, Number(r.proposedValue));
}

test('no Wikipedia electorate contradicts a Walker figure for the same contest', () => {
  const contradicted = WIKIPEDIA.filter((r) => walker.has(r.sourceFile) && walker.get(r.sourceFile) !== r.electorate)
    .map((r) => `${r.sourceFile}: Wikipedia ${r.electorate}, Walker ${walker.get(r.sourceFile)}`);
  assert.deepEqual(contradicted, []);
});

test('the Walker pre-1918 file is counted and has one record per contest', () => {
  const files = PRE1918.records.map((r) => r.sourceFile);
  assert.equal(new Set(files).size, files.length);
  assert.equal(PRE1918.counts.figures, PRE1918.records.length);
  /** @type {Record<string, number>} */
  const byElection = {};
  for (const r of PRE1918.records) byElection[r.date] = (byElection[r.date] || 0) + 1;
  assert.deepEqual(PRE1918.counts.byElection, byElection);
});

// Figures Walker prints for two seats of the same election, checked on the page.
const SHARED_AS_PRINTED = new Set([
  '1885-11-24|8083', // Galway East (p. 132) and Tyrone Mid (p. 135)
]);

test('no two seats of one election share a Walker figure unless he prints it so', () => {
  /** @type {Map<string, string[]>} */
  const seats = new Map();
  for (const r of PRE1918.records) {
    const key = `${r.date}|${r.electorate}`;
    seats.set(key, [...(seats.get(key) || []), r.constituency]);
  }
  const shared = [...seats].filter(([key, names]) => names.length > 1 && !SHARED_AS_PRINTED.has(key));
  assert.deepEqual(shared, []);
});

test('the audit of 5 Dec 2026 settles these electorates', () => {
  const at = (/** @type {string} */ rel) => walker.get(SRC + rel);
  assert.equal(at('1886-07-01/down-n.json'), 9277, "Down North 1886: 9,805 was Down East's figure");
  assert.equal(at('1892-07-04/dublin-st-stephen-s-green.json'), 8284);
  assert.equal(at('1895-07-13/roscommon-n.json'), 9379);
  assert.equal(at('1900-09-26/wexford-s.json'), 8927);
  // Louth, the general election of 1831: the return of freeholders replaced its 695 (W48-SD-05)
  const louth = `${SRC}1831-09-28/county-louth.json`;
  assert.ok(!WIKIPEDIA.some((r) => r.sourceFile === louth), `${louth} has no Wikipedia electorate`);
  const fix = FIXES.find((/** @type {{ sourceFile: string }} */ r) => r.sourceFile === louth);
  assert.deepEqual(fix?.operations, [{ op: 'set', path: 'Constituency.countInfo.Total_Electorate', value: '695' }]);
});

// Stream w42-electorates2 (5 Dec 2026, owner's item 25). Civgraph builds the 1918 general election in
// Ireland from the Dail 1918 import, so Walker's 1918 records point at those files (they had pointed at
// house-of-commons files that are never built, so none applied); each was read on the page.
const DAIL_1918 = 'data/elections-source/data/elections/dail-eireann/1918-12-14/';
test("Walker's 1918 records point at the built Dail 1918 files", () => {
  const r1918 = PRE1918.records.filter((r) => r.date === '1918-12-14');
  assert.equal(r1918.length, 67);
  assert.deepEqual(r1918.filter((r) => !r.sourceFile.startsWith(DAIL_1918)).map((r) => r.sourceFile), []);
  for (const r of PRE1918.records) assert.ok(existsSync(path.join(ROOT, r.sourceFile)), r.sourceFile);
  const at = (/** @type {string} */ f) => walker.get(`${DAIL_1918}${f}.json`);
  assert.equal(at('dublin-st-jamess'), 13121, "Dublin St James's 1918: 17,642 was St Michan's figure");
  assert.equal(at('kings-county'), 25702);
  assert.equal(at('monaghan-north'), 16175, "Monaghan North 1918: 16,164 was Monaghan South's figure");
  assert.equal(at('galway-east'), 17777);
});

test('the 79 Wikipedia-only electorates of the audit: what changed', () => {
  // Belfast East 1931: Walker 1918-92, p. 18 (the same figure as Wikipedia, which no longer supplies it)
  const belfast = PRE1918.records.find((r) => r.sourceFile === `${SRC}1931-10-27/belfast-east.json`);
  assert.equal(belfast?.electorate, 57166);
  // Wicklow 1848: Wikipedia's "1,386 (1847 figure)" transposes Walker's 1847 figure, 1,836
  const wicklow = `${SRC}1848-04-27/wicklow.json`;
  assert.ok(!WIKIPEDIA.some((r) => r.sourceFile === wicklow));
  const fix = FIXES.find((/** @type {{ sourceFile: string }} */ r) => r.sourceFile === wicklow);
  assert.deepEqual(fix?.operations, [{ op: 'set', path: 'Constituency.countInfo.Total_Electorate', value: '1836' }]);
  // Newry and Armagh 2010: the Electoral Office's 74,308 comes from the official-records fix
  assert.ok(!WIKIPEDIA.some((r) => r.sourceFile === `${SRC}2010-05-06/newry-and-armagh.json`));
});
