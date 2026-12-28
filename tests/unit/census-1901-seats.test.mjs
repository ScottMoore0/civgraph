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
/** Blank: the held copy of Limerick's book is not legible. */
const LIMERICK = ['East Limerick', 'Limerick City', 'West Limerick'];
const read1901 = rows.filter((r) => r.Population_1901 !== '');

test('every statistic names columns its table has', () => {
  assert.equal(entries.length, 5);
  for (const entry of entries) {
    const share = entry.numeratorColumn ? [entry.numeratorColumn, entry.denominator.column] : [];
    for (const column of [entry.valueColumn, entry.csvKeyColumn, ...entry.tableColumns, ...share]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
  }
});

test('the constituencies are those of the 1891 return, the three of Limerick blank, and add to Ireland', () => {
  const before = parseCsv(read('data/census/derived/ireland-1891-westminster-constituency.csv')).rows.map((r) => r.Constituency);
  assert.deepEqual(rows.map((r) => r.Constituency).sort(), before.sort());
  assert.deepEqual(rows.filter((r) => !read1901.includes(r)).map((r) => [r.Constituency, r.Cannot_read_or_write_pct, r.People_per_seat_calculated, r.Page]), LIMERICK.map((name) => [name, '', '', '']));
  for (const { id, noteFields } of entries) for (const name of LIMERICK) assert.ok(noteFields.some(([field, value]) => field === 'blank' && value.includes(name)), `${id}: ${name}`);
  assert.equal(rows.reduce((total, r) => total + Number(r.Population_1901), 0) + 146098, 4458775);
});

test('the religions of a constituency are its people; the one unread figure is blank, with no share', () => {
  const religions = ['Catholic', 'ChurchOfIreland', 'Presbyterian', 'Methodist', 'OtherReligion'];
  const unread = read1901.filter((r) => religions.some((c) => r[c] === ''));
  assert.deepEqual(unread.map((r) => [r.Constituency, r.ChurchOfIreland, r.ChurchOfIreland_pct]), [['NORTH LONDONDERRY', '', '']]);
  for (const r of read1901.filter((row) => !unread.includes(row))) assert.equal(religions.reduce((total, c) => total + Number(r[c]), 0), Number(r.Population_1901), r.Constituency);
});
