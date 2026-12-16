/**
 * Walker's tables of the Irish electorate (B. M. Walker, Irish Historical Studies 18 (1973), Tables
 * 1-10; owner's go of 12 Dec 2026, Tables 1-3 and decisions D1-D4 of 12-13 Dec 2026), written by
 * scripts/ingest/walker/import_walker_1973_electorates.py:
 * the contest records fill only a contest that holds no electorate from any other source, a record
 * that agrees or differs names the figure held, the series holds no low-confidence row and says where
 * medium rows were repaired, and the article is cited on the dates of the contests it gives figures for.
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
/**
 * @typedef {{ date: string, constituency: string, sourceFile: string, walkerUnit: string, register: string, table: string,
 *   page: number, electorate: number, held?: number, status: string, confidence: string, note?: string, fact: string,
 *   replaces?: number, decision?: string, electorateNote?: string, heldSource?: { volume: string, page: number } }} ContestRecord
 * @typedef {{ date: string, sourceFile: string, electorate: number, column1862: number, status: string, electorateNote: string }} ReturnContest
 */
/** @type {{ counts: Record<string, number>, source: { doi: string, url: string }, records: ContestRecord[], notComparable: ContestRecord[],
 *   return1864: { id: string, contests: ReturnContest[] } }} */
const CONTESTS = read(`${DIR}walker-1973-electorates.json`);
/**
 * @typedef {{ table: string, page: number, unit: string, unitType: string, year: string, measure: string, value: number,
 *   confidence: string, note?: string, fact: string, registerYear?: string, censusYear?: string, division?: string, divisionNamed?: string }} SeriesRow
 */
/** @type {{ counts: Record<string, number>, tables: Array<{ table: string, pages: string }>, rows: SeriesRow[] }} */
const SERIES = read('data/elections/walker-1973-electorate-series.json');

/** Every electorate another overlay gives a contest, by source file. */
const others = new Map();
for (const r of read(`${DIR}walker-pre1918-electorates.json`).records) others.set(r.sourceFile, r.electorate);
for (const r of read(`${DIR}wikipedia-electorates.json`).records) if (!others.has(r.sourceFile)) others.set(r.sourceFile, r.electorate);
for (const r of read(`${DIR}walker-electorate-review.json`).records) {
  if (r.status === 'applied' && r.field === 'electorate') others.set(r.sourceFile, r.proposedValue);
}

test('records: one per contest and table, counted, each citing a table page of the article', () => {
  // A contest two tables give (Cork City 1884: Tables 1 and 8) has a record from each, with the same figure.
  const files = CONTESTS.records.map((r) => `${r.sourceFile}|${r.table}`);
  assert.equal(new Set(files).size, files.length);
  const byFile = new Map();
  for (const r of CONTESTS.records) {
    if (byFile.has(r.sourceFile)) assert.equal(byFile.get(r.sourceFile), r.electorate, r.sourceFile);
    byFile.set(r.sourceFile, r.electorate);
  }
  assert.equal(CONTESTS.counts['records'], CONTESTS.records.length);
  for (const status of ['applied', 'agrees', 'held']) {
    assert.equal(CONTESTS.counts[status], CONTESTS.records.filter((r) => r.status === status).length, status);
  }
  assert.equal(CONTESTS.source.url, `https://doi.org/${CONTESTS.source.doi}`);
  const pages = new Map(SERIES.tables.map((t) => [t.table, t.pages.split('-').map(Number)]));
  for (const r of CONTESTS.records) {
    const [lo, hi] = /** @type {number[]} */ (pages.get(r.table));
    assert.ok(r.page >= lo && r.page <= hi, `${r.sourceFile}: p. ${r.page} is not in Table ${r.table}`);
    assert.ok(existsSync(path.join(ROOT, r.sourceFile)), r.sourceFile);
    assert.equal(r.date, r.sourceFile.split('/').at(-2));
    // A register year is matched only to a contest of that year (Table 8's 1885 column to the general
    // election); Tables 2-3's 1862 register also to an 1863 contest, where the 1863 register agrees.
    if (r.register === '1862' && r.date.startsWith('1863')) assert.equal(r.status, 'agrees', r.sourceFile);
    else assert.equal(r.date.slice(0, 4), r.register);
  }
});

test('an applied record fills a contest no other source gives an electorate', () => {
  const applied = CONTESTS.records.filter((r) => r.status === 'applied' && r.replaces === undefined);
  assert.ok(applied.length > 0);
  for (const r of applied) {
    const raw = read(r.sourceFile);
    assert.ok(!Number(raw.Constituency?.countInfo?.Total_Electorate), `${r.sourceFile} holds an electorate`);
    assert.ok(!others.has(r.sourceFile), `${r.sourceFile} has an electorate from another overlay`);
    assert.equal(r.held, undefined);
  }
});

test('an agreeing record matches the figure held; a differing one names it and is not applied', () => {
  for (const r of CONTESTS.records.filter((x) => x.status === 'agrees')) {
    const raw = Number(read(r.sourceFile).Constituency?.countInfo?.Total_Electorate) || null;
    assert.equal(others.get(r.sourceFile) ?? raw, r.electorate, r.sourceFile);
  }
  for (const r of CONTESTS.records.filter((x) => x.status === 'held')) {
    assert.ok(typeof r.held === 'number' && r.held !== r.electorate, r.sourceFile);
  }
});

const rawElectorate = (/** @type {string} */ file) => Number(read(file).Constituency?.countInfo?.Total_Electorate) || null;

test("a record put in place of the figure imported is the owner's decision, and the panel note names both sources", () => {
  const replaced = CONTESTS.records.filter((r) => r.replaces !== undefined);
  assert.deepEqual(replaced.map((r) => [r.sourceFile.split('/').slice(-2).join('/'), r.electorate, r.replaces]), [['1880-03-31/dungarvan.json', 273, 235]]);
  for (const r of replaced) {
    assert.equal(r.status, 'applied');
    assert.match(String(r.decision), /^owner/);
    assert.equal(rawElectorate(r.sourceFile), r.replaces);
    assert.match(String(r.electorateNote), /^273: B\. M\. Walker, Irish Historical Studies 18 \(1973\), Table 1, p\. 372/);
    assert.match(String(r.electorateNote), /\(1978\), p\. 124, gives 235$/);
  }
});

test('the 1880 differences keep the figure shown, with both figures and both citations on the Electorate line', () => {
  const held = CONTESTS.records.filter((r) => r.status === 'held');
  assert.equal(held.length, 5);
  for (const r of held) {
    assert.equal(rawElectorate(r.sourceFile), r.held, r.sourceFile);
    assert.equal(r.heldSource?.volume, 'walker-1801-1922');
    const note = String(r.electorateNote);
    assert.ok(note.startsWith(`${Number(r.held).toLocaleString('en-GB')} as in B. M. Walker, Parliamentary Election Results in Ireland 1801-1922 (1978), p. ${r.heldSource?.page}.`), note);
    assert.ok(note.includes(`Table 1, p. ${r.page}, gives ${r.electorate.toLocaleString('en-GB')}`), note);
    assert.match(note, /Dod's Parliamentary Companion \(1881\), p\. \d+/);
  }
  // Dundalk also cites the Précis of Official Papers, which prints 553 where Dod's last digit is cut off (owner, 15 Dec 2026).
  const dundalk = held.find((r) => r.sourceFile.endsWith('1880-03-31/dundalk.json'));
  assert.ok(String(dundalk?.electorateNote).includes('gives 553 for the register in force (H.C. 1880 (117)), as does the Précis of Official Papers, session 1880, p. 263; Dod'), dundalk?.electorateNote);
});

test('the 1863 contests: H.C. 1864 (350), 1863 column, on all nine; the 1862 register is not compared with them', () => {
  const contests = CONTESTS.return1864.contests;
  assert.equal(contests.length, 9);
  assert.equal(CONTESTS.counts['return1864'], 9);
  for (const c of contests) {
    assert.ok(c.date.startsWith('1863'));
    assert.equal(rawElectorate(c.sourceFile), c.electorate, c.sourceFile);
    assert.ok(c.electorateNote.startsWith(`${c.electorate.toLocaleString('en-GB')}: Number of electors, according to the registers of 1862 and 1863`), c.electorateNote);
  }
  assert.equal(CONTESTS.notComparable.length, 6);
  for (const r of CONTESTS.notComparable) {
    assert.equal(r.register, '1862');
    assert.ok(r.date.startsWith('1863'));
    assert.notEqual(r.held, r.electorate);
    assert.ok(contests.some((c) => c.sourceFile === r.sourceFile), r.sourceFile);
  }
  const volume = read('data/elections/walker-volumes.json').volumes.find((/** @type {{ id: string }} */ v) => v.id === 'hc-1864-350');
  assert.equal(volume.kind, 'official');
  const days = new Set(volume.rules.map((/** @type {{ from: string }} */ r) => r.from));
  for (const c of contests) assert.ok(days.has(c.date), c.date);
});

test('Tables 1-3: 75 contests agree and are cited; rows name their register and census year', () => {
  const t13 = CONTESTS.records.filter((r) => ['1', '2', '3'].includes(r.table));
  assert.equal(t13.filter((r) => r.status === 'agrees').length, 75);
  const rows = SERIES.rows.filter((r) => ['1', '2', '3'].includes(r.table));
  assert.equal(rows.length, 388);
  for (const r of rows) {
    if (r.measure === 'electors') assert.equal(r.registerYear, r.year, r.fact);
    if (r.measure === 'population' || r.measure.startsWith('adult males')) assert.equal(r.censusYear, '1861', r.fact);
    // Tables 2-3 print the 1862 register (Walker's notes), not 1861.
    if (r.table !== '1' && r.measure === 'electors') assert.equal(r.year, '1862', r.fact);
  }
  // Every row of the Cavan and Donegal lines whose division name the OCR lost is named (20 elector
  // rows of Tables 8-9, Donegal's 1885 electors and Table 9's population and adult males: 48), each proved.
  const named = SERIES.rows.filter((r) => r.division);
  assert.equal(named.length, 48);
  assert.equal(SERIES.rows.filter((r) => /name illegible/.test(r.unit) && !r.division).length, 0);
  for (const r of named) assert.match(String(r.divisionNamed), /^proved: /, r.fact);
});

test('low-confidence rows settled by other printed sources are held, with their sources; the rest stay out', () => {
  const byFact = new Map(SERIES.rows.map((r) => [r.fact.split('#')[1], r]));
  // Galway's four 1915 divisions add to the printed total 27,323 once East Galway is read as 7,362.
  const galway = ['208', '210', '212', '214'].map((f) => byFact.get(f));
  assert.deepEqual(galway.map((r) => r?.value), [6482, 7344, 7362, 6135]);
  assert.equal(galway.reduce((s, r) => s + Number(r?.value), 0), 27323);
  for (const r of galway) assert.match(String(r?.note), /Hazell's Annual \(1916\)/, r?.fact);
  assert.equal(byFact.get('982')?.value, 36176);
  // East Donegal 1915: Walker prints 6,566; the note gives the 6,565 of the other sources.
  assert.match(String(byFact.get('155')?.note), /give 6,565/);
  for (const f of ['887', '961', '968']) assert.equal(byFact.get(f), undefined, f);
  assert.equal(SERIES.counts['lowNotHeld'], 3);
});

test('the series holds high and medium rows only, medium rows saying their digits were repaired', () => {
  assert.equal(SERIES.counts['rows'], SERIES.rows.length);
  assert.equal(SERIES.rows.filter((r) => r.confidence === 'low').length, 0);
  assert.equal(SERIES.counts['high'] + SERIES.counts['medium'], SERIES.rows.length);
  for (const r of SERIES.rows.filter((x) => x.confidence === 'medium')) {
    assert.match(String(r.note), /^OCR digits repaired from the totals/, r.fact);
  }
  const facts = SERIES.rows.map((r) => r.fact);
  assert.equal(new Set(facts).size, facts.length);
  // Every contest record rests on a row of the series.
  const held = new Set(facts);
  for (const r of CONTESTS.records) assert.ok(held.has(r.fact), r.fact);
});

test('the article is cited on each date it gives a contest figure for, and its note is not mangled', () => {
  const volume = read('data/elections/walker-volumes.json').volumes.find((/** @type {{ id: string }} */ v) => v.id === 'ihs-walker-1973');
  assert.ok(volume, 'walker-volumes.json lists the article');
  /** @type {Array<{ from: string, to: string, files?: string[] }>} */
  const rules = volume.rules;
  const days = new Set(rules.map((r) => { assert.equal(r.from, r.to); return r.from; }));
  for (const r of CONTESTS.records) assert.ok(days.has(r.date), r.date);
  // A rule naming its contests (Table 1 gives the boroughs of the 1868 and 1880 general elections) names each contest it has a record for.
  for (const rule of rules.filter((x) => x.files)) {
    const files = new Set(rule.files);
    for (const r of CONTESTS.records.filter((x) => x.date === rule.from)) assert.ok(files.has(r.sourceFile), r.sourceFile);
    for (const f of files) assert.ok(existsSync(path.join(ROOT, f)), f);
  }
  // The panel's Electorate note turns ", 1885" into " in 1885" (the HoP style); the article's note has no such comma.
  for (const r of CONTESTS.records.filter((x) => x.status === 'applied')) {
    assert.doesNotMatch(`B. M. Walker, Irish Historical Studies 18 (1973), Table ${r.table}, p. ${r.page}`, /,\s*\d{4}/);
  }
});
