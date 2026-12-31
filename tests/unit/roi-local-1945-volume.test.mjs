/**
 * The 1945 Irish local elections as the Department's volume of results prints them: 78 areas filed from it
 * (the other 47 came from newspapers, checked against it). A figure too blotted to read is left blank, never
 * guessed: the first preferences add up to the valid poll where every figure is read, and stay under it where not.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** @param {string} rel */
const read = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));
const DIR = 'data/elections-source/data/elections/ireland-local/1945-06-14/';
/** @typedef {{ constituency: string, council: string, seats: number, meta: { electorate?: number, valid_poll: number, quota: number }, note?: string, correctionNote?: string,
 *   source: { kind: string, url: string, check: string }, candidates: Array<{ name: string, party: string, first_pref: number | null, counts: number[], status: string }> }} Contest */
/** @type {Array<{ name: string, council: string, file: string, seats: number, candidates: number }>} */
const INDEX = read(`${DIR}_index.json`);
/** @type {Array<Contest & { file: string }>} */
const ALL = INDEX.map((e) => ({ ...read(DIR + e.file), file: e.file }));
const VOLUME = ALL.filter((c) => c.source.url.includes('1945-local-election-results.pdf'));

test('125 areas, each in the index with its own file, name and council', () => {
  assert.equal(ALL.length, 125);
  assert.equal(VOLUME.length, 78);
  assert.deepEqual(readdirSync(path.join(ROOT, DIR)).filter((f) => !f.startsWith('_')).sort(), INDEX.map((e) => e.file).sort());
  for (const [i, c] of ALL.entries()) assert.deepEqual([c.constituency, c.council, c.seats, c.candidates.length], [INDEX[i]?.name, INDEX[i]?.council, INDEX[i]?.seats, INDEX[i]?.candidates], c.file);
  /** @type {{ bodies: Array<{ slug: string, dates: Array<{ date: string, constituencies: string[] }> }> }} */
  const elections = read('data/elections-source/data/elections_index.json');
  assert.deepEqual(elections.bodies.find((b) => b.slug === 'ireland-local')?.dates.find((d) => d.date === '1945-06-14')?.constituencies, INDEX.map((e) => e.name));
});

test('the figures of the volume add up, and a figure not read is blank and named in the note', () => {
  let blank = 0;
  for (const c of VOLUME) {
    const missing = c.candidates.filter((x) => x.first_pref === null);
    const sum = c.candidates.reduce((n, x) => n + (x.first_pref ?? 0), 0);
    blank += missing.length;
    if (missing.length) assert.ok(sum < c.meta.valid_poll && c.note, c.file);
    else assert.equal(sum, c.meta.valid_poll, c.file);
    if (missing.length < c.candidates.length) for (const x of missing) assert.ok(c.note?.includes(x.name), `${c.file}: ${x.name}`);
    for (const x of c.candidates) assert.deepEqual(x.counts, x.first_pref === null ? [] : [x.first_pref], `${c.file}: ${x.name}`);
    assert.equal(c.meta.quota, Math.floor(c.meta.valid_poll / (c.seats + 1)) + 1, c.file);
    assert.equal(new Set(c.candidates.map((x) => x.name)).size, c.candidates.length, c.file);
    if (c.meta.electorate) assert.ok(c.meta.electorate > c.meta.valid_poll, c.file);
  }
  assert.equal(blank, 79);
});

test('every seat has its member, but for the one the return leaves out at Fethard', () => {
  for (const c of VOLUME) {
    const elected = c.candidates.filter((x) => x.status === 'Elected').length;
    assert.equal(elected, c.file === 'fethard.json' ? c.seats - 1 : c.seats, c.file);
  }
  const allow = read('data/elections/corrections/contest-arithmetic-allowlist.json').entries;
  assert.ok(allow.some((/** @type {{ sourceFile: string, rule: string }} */ e) => e.sourceFile === `${DIR}fethard.json` && e.rule === 'elected-count'));
});

test('the printed total of Galway stands over the newspaper’s', () => {
  const galway = ALL.find((c) => c.file === 'galway.json');
  assert.ok(galway?.correctionNote);
  assert.equal(galway.candidates.reduce((n, x) => n + (x.first_pref ?? 0), 0), galway.meta.valid_poll);
  assert.equal(galway.meta.valid_poll, 12210);
});

test('the parties of 26 candidates follow the volume, and the imported files keep the label they came with', () => {
  /** @type {{ records: Array<{ batch: string, sourceFile: string, source: { url: string }, operations: Array<{ name: string, set: { party: string } }> }> }} */
  const fixes = read('data/elections/corrections/source-checked-fixes.json');
  const batch = fixes.records.filter((r) => r.batch === 'local-1945-volume-2026-12-29' && r.operations[0]?.name);
  assert.equal(batch.reduce((n, r) => n + r.operations.length, 0), 26);
  for (const record of batch) {
    assert.match(record.source.url, /1945-local-election-results\.pdf#page=\d+$/);
    const raw = read(record.sourceFile);
    const party = (/** @type {{ candidates: Array<{ name: string, party: string }> }} */ doc, /** @type {string} */ name) => doc.candidates.filter((c) => c.name === name).map((c) => c.party);
    const before = record.operations.map((op) => party(raw, op.name));
    const shown = applySourceCheckedFixes(path.join(ROOT, record.sourceFile), structuredClone(raw));
    for (const [i, op] of record.operations.entries()) {
      assert.deepEqual(party(shown, op.name), [op.set.party], `${record.sourceFile}: ${op.name}`);
      assert.notDeepEqual(before[i], [op.set.party], `${record.sourceFile}: ${op.name}`);
    }
  }
  assert.equal(applySourceCheckedFixes(path.join(ROOT, `${DIR}castlebar.json`), read(`${DIR}castlebar.json`)).meta.quota, 1550);
  const carrick = applySourceCheckedFixes(path.join(ROOT, `${DIR}carrick-on-shannon.json`), read(`${DIR}carrick-on-shannon.json`));
  assert.equal(carrick.candidates.find((/** @type {{ name: string }} */ c) => c.name === 'Peter Lynch').party, 'Irish Labour');
});

test('nobody stands for Natural Law, Clann na Talmhan, the Irish Unionist Alliance or Solidarity before it existed', () => {
  const ROUNDS = 'data/elections-source/data/elections/';
  for (const [file, name, party] of [
    ['house-of-commons-of-the-united-kingdom/1886-07-01/dublin-university.json', 'David Robert Plunket', 'Irish Unionist'],
    ['house-of-commons-of-the-united-kingdom/1886-07-01/dublin-university.json', 'Hugh Holmes', 'Irish Unionist'],
    ['house-of-commons-of-the-united-kingdom/1886-07-01/tyrone-n.json', 'Ernest Hamilton', 'Irish Unionist'],
    ['seanad-eireann/1938-09-07/agricultural-panel.json', 'Patrick Baxter', 'Fine Gael'],
    ['seanad-eireann/2016-04-25/labour-panel.json', 'Cian Prendiville', 'Anti-Austerity Alliance'],
  ]) {
    const shown = applySourceCheckedFixes(path.join(ROOT, ROUNDS, String(file)), read(`${ROUNDS}${file}`));
    const rows = shown.Constituency.countGroup.filter((/** @type {{ candidateName: string }} */ r) => r.candidateName === name);
    assert.ok(rows.length, String(file));
    assert.deepEqual([...new Set(rows.map((/** @type {{ Party_Name: string }} */ r) => r.Party_Name))], [party], String(file));
  }
});
