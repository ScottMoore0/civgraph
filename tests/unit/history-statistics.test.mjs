// The historical census statistics (data/database/data-entries/history.json): their totals, and that
// every row is drawn on its map. The CSVs are made by scripts/ingest/census/history_*.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '../../packages/map/src/census-overlay.mjs';
import { REPO_ROOT } from '@civgraph/registries/index.mjs';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const rowsOf = (name) => parseCsv(read(`data/census/derived/${name}`)).rows;
const sum = (rows, column) => rows.reduce((total, row) => total + Number(row[column]), 0);
const entries = JSON.parse(read('data/database/data-entries/history.json')).dataEntries;

test('every statistic names columns its CSV has', () => {
  for (const entry of entries) {
    const { header } = parseCsv(read(entry.csv));
    const keys = (entry.parts || [entry]).map((part) => part.csvKeyColumn || entry.csvKeyColumn || part.joinKey || entry.joinKey);
    for (const column of [entry.valueColumn, ...entry.tableColumns, ...keys, ...(entry.denominator?.column ? [entry.denominator.column] : [])]) {
      assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
    }
  }
});

test('every change map says how boundaries were treated', () => {
  for (const entry of entries.filter((e) => e.unit === 'change')) assert.match(entry.legendNote || '', /boundar/i, entry.id);
});

test('county populations: 32 counties, the published totals, Antrim, Down and Belfast as one area', () => {
  const rows = rowsOf('island-county-population-1841-2022.csv');
  assert.equal(new Set(rows.map((r) => r.COUNTY)).size, 32);
  const once = rows.filter((r) => r.COUNTY !== 'DOWN');
  const ni = once.filter((r) => r.Jurisdiction === 'Northern Ireland');
  const roi = once.filter((r) => r.Jurisdiction === 'Republic of Ireland');
  assert.deepEqual([ni.length, roi.length], [5, 26]);
  // Northern Ireland, the Republic: the census reports' own totals.
  const totals = { 1841: [1648945, 6528799], 1851: [1442517, 5111557], 1911: [1250531, 3139688], 1926: [1256561, 2971992], 1961: [1425042, 2818341], 1971: [1536065, 2978248], 2022: [1903175, 5149139] };
  for (const [year, pair] of Object.entries(totals)) assert.deepEqual([sum(ni, `Population_${year}`), sum(roi, `Population_${year}`)], pair, year);
  const [antrim, down] = ['ANTRIM', 'DOWN'].map((c) => ({ ...rows.find((r) => r.COUNTY === c), COUNTY: '' }));
  assert.deepEqual(antrim, down);
  assert.equal(antrim.Population_1971, String(355716 + 311876 + 362082));
});
