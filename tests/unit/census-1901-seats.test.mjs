// People of each Westminster constituency in 1901 by religion, and those who could not read or write
// (data/database/data-entries/census-1901-seats.json), read from Table XXXIV of the county books.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_ROOT } from '@civgraph/config/node';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const entries = JSON.parse(read('data/database/data-entries/census-1901-seats.json')).dataEntries;
const { header, rows } = parseCsv(read('data/census/derived/ireland-1901-westminster-constituency.csv'));

test('every statistic names columns its table has', () => {
  assert.equal(entries.length, 5);
  for (const entry of entries) {
    const share = entry.numeratorColumn ? [entry.numeratorColumn, entry.denominator.column] : [];
    for (const column of [entry.valueColumn, entry.csvKeyColumn, ...entry.tableColumns, ...share]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
  }
});

test('the constituencies are those of the 1891 return, none blank, and add to Ireland', () => {
  const before = parseCsv(read('data/census/derived/ireland-1891-westminster-constituency.csv')).rows.map((r) => r.Constituency);
  assert.deepEqual(rows.map((r) => r.Constituency).sort(), before.sort());
  for (const r of rows) for (const column of header) assert.notEqual(r[column], '', `${r.Constituency}: ${column}`);
  assert.equal(rows.reduce((total, r) => total + Number(r.Population_1901), 0), 4458775);
});

test('the religions of a constituency are its people', () => {
  const religions = ['Catholic', 'ChurchOfIreland', 'Presbyterian', 'Methodist', 'OtherReligion'];
  for (const r of rows) assert.equal(religions.reduce((total, c) => total + Number(r[c]), 0), Number(r.Population_1901), r.Constituency);
});
