// A contest checked against its official results (packages/core/src/official-check.mjs; owner, 24 Dec 2026,
// "I approve the patterns and tables"): the 1974 samples he saw, built from the records and the candidates.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';
import { officialCheckHtml, officialCheckTable } from '@civgraph/core/official-check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DAY = 'data/elections-source/data/elections/ireland-local/1974-06-18/';
const formatNumber = (/** @type {number} */ n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const esc = (/** @type {unknown} */ s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The contest as the build reads it, and its table. @param {string} slug */
const tableOf = (slug) => {
  const file = path.join(ROOT, DAY, `${slug}.json`);
  const raw = /** @type {any} */ (applySourceCheckedFixes(file, JSON.parse(readFileSync(file, 'utf8'))));
  const shown = (/** @type {string} */ p) => (p === 'Irish Labour' ? 'Labour' : p);
  const candidates = raw.candidates.map((/** @type {any} */ c) => ({ name: c.name, party: c.party, shownParty: shown(c.party), firstPrefs: c.first_pref, elected: c.status === 'Elected' }));
  return { raw, table: officialCheckTable(raw.officialCheck, candidates, { formatNumber }) };
};
const flat = (/** @type {import('@civgraph/core/official-check.mjs').CheckTable} */ t) => t.rows.map((r) => [r.label, r.civgraph, r.official, r.differs]);

test('Miltown Malbay: everything agrees', () => {
  const { raw, table } = tableOf('miltown-malbay');
  assert.deepEqual(flat(table), [['Candidates', '13', 'Not listed', false], ['Valid poll', '7,435', '7,435', false], ['Party totals', 'All match', 'All match', false], ['Members elected', '6', '6', false]]);
  assert.deepEqual(table.corrections, []);
  assert.equal(table.candidatesFrom, 'IrelandElection.com');
  assert.equal(table.officialFrom, 'Department of Local Government, 1975, p. 11');
  assert.equal(raw.correctionNote, undefined, 'no note is left');
});

test('Dublin, Area No 6: one corrected vote', () => {
  const { table } = tableOf('area-no-6-ballyfermot-kilmainham');
  assert.deepEqual(table.corrections, [{ label: 'Jim Mitchell', source: '1,482', civgraph: '1,462' }]);
  assert.equal(table.candidatesFrom, 'IrelandElection.com, corrected from newspapers of the time');
  assert.equal(table.officialFrom, 'Department of Local Government, 1975, p. 73');
});

test("Kanturk: the votes don't quite add up, so two rows differ", () => {
  const { table } = tableOf('kanturk');
  assert.deepEqual(flat(table), [['Candidates', '12', 'Not listed', false], ['Valid poll', '15,348', '15,345', true], ['Fine Gael', '5,657', '5,654', true], ['Other parties', 'All match', 'All match', false], ['Members elected', '6', '6', false]]);
  assert.equal(table.candidatesFrom, 'IrelandElection.com. Newspapers print the same votes.');
  assert.equal(table.officialFrom, 'Department of Local Government, 1975, pp. 12-13');
});

test('Tramore: five corrections and three party totals that differ', () => {
  const { raw, table } = tableOf('tramore');
  assert.deepEqual(flat(table), [['Candidates', '18', 'Not listed', false], ['Valid poll', '6,341', '6,327', true], ['Fianna Fáil', '2,362', '2,342', true], ['Labour', '696', '692', true], ['Others', '1,320', '1,330', true], ['Fine Gael', 'All match', 'All match', false], ['Members elected', '7', '7', false]]);
  assert.deepEqual(table.corrections, [
    { label: 'F. Clarke', source: '189', civgraph: '250' },
    { label: 'Michael Queally’s party', source: 'Fianna Fáil', civgraph: 'Fine Gael' },
    { label: 'W. Moran (Labour)', source: 'Missing', civgraph: 'Added' },
    { label: 'W. Reynolds (Fianna Fáil)', source: 'Missing', civgraph: 'Added' },
    { label: 'P. Power (Fianna Fáil)', source: 'Missing', civgraph: 'Added' },
  ]);
  assert.equal(table.candidatesFrom, 'IrelandElection.com (15 of the 18) and newspapers of the time');
  assert.equal(raw.correctionNote, undefined);
});

test("a fact the table cannot hold stays as the note's own sentence; a namesake is told apart by party", () => {
  const { raw, table } = tableOf('kilkenny');
  assert.deepEqual(table.corrections, [{ label: 'Thomas Hogan (Labour)', source: 'Missing', civgraph: 'Added' }]);
  assert.match(raw.correctionNote, /^IrelandElection\.com leaves out Thomas Hogan of Labour \(99\), a namesake of the Fine Gael member\. \(IrelandElection\.com, /);
});

test('every one of the 32 has its table, and its figures are added up, not typed', () => {
  const records = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/corrections/source-checked-fixes.json'), 'utf8')).records
    .filter((/** @type {any} */ r) => r.batch === 'w64-council-areas-1974-2026-12-23');
  assert.equal(records.length, 32);
  for (const r of records) {
    const slug = r.sourceFile.split('/').pop().replace(/\.json$/, '');
    const { table } = tableOf(slug);
    for (const fix of r.officialResults.corrected || []) assert.ok(table.corrections.some((c) => c.label.startsWith(fix.candidate)), `${slug}: ${fix.candidate}`);
    assert.equal(JSON.stringify(r.officialResults).match(/"(civgraph|sum|elected)"/), null, `${slug}: no Civgraph figure is recorded`);
  }
});

test('a row that differs is marked in words as well as shaded; the corrections are a captioned table', () => {
  const html = officialCheckHtml(tableOf('tramore').table, esc);
  assert.match(html, /<tr class="official-check__differs"><th scope="row">Valid poll <span class="official-check__mark">Differs<\/span><\/th><td class="num">6,341<\/td><td class="num">6,327<\/td><\/tr>/);
  assert.match(html, /<td class="num" colspan="2">All match<\/td>/);
  assert.match(html, /<caption>Corrected on Civgraph<\/caption><thead><tr><td><\/td><th scope="col" class="num">IrelandElection\.com<\/th><th scope="col" class="num">On Civgraph<\/th>/);
  assert.match(html, /<span class="official-check__from">Official results:<\/span> Department of Local Government, 1975, p\. 61/);
});
