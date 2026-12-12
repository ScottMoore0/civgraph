/**
 * Walker's tables of the Irish electorate (B. M. Walker, Irish Historical Studies 18 (1973), Tables
 * 4-10; owner's go of 12 Dec 2026), written by scripts/ingest/walker/import_walker_1973_electorates.py:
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
 *   page: number, electorate: number, held?: number, status: string, confidence: string, note?: string, fact: string }} ContestRecord
 */
/** @type {{ counts: Record<string, number>, source: { doi: string, url: string }, records: ContestRecord[] }} */
const CONTESTS = read(`${DIR}walker-1973-electorates.json`);
/**
 * @typedef {{ table: string, page: number, unit: string, unitType: string, year: string, measure: string, value: number,
 *   confidence: string, note?: string, fact: string }} SeriesRow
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

test('records: one per contest, counted, each citing a table page of the article', () => {
  const files = CONTESTS.records.map((r) => r.sourceFile);
  assert.equal(new Set(files).size, files.length);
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
    // A register year is matched only to a contest of that year (Table 8's 1885 column to the general election).
    assert.equal(r.date.slice(0, 4), r.register);
  }
});

test('an applied record fills a contest no other source gives an electorate', () => {
  const applied = CONTESTS.records.filter((r) => r.status === 'applied');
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
  const days = new Set(volume.rules.map((/** @type {{ from: string, to: string }} */ r) => { assert.equal(r.from, r.to); return r.from; }));
  for (const r of CONTESTS.records) assert.ok(days.has(r.date), r.date);
  // The panel's Electorate note turns ", 1885" into " in 1885" (the HoP style); the article's note has no such comma.
  for (const r of CONTESTS.records.filter((x) => x.status === 'applied')) {
    assert.doesNotMatch(`B. M. Walker, Irish Historical Studies 18 (1973), Table ${r.table}, p. ${r.page}`, /,\s*\d{4}/);
  }
});
