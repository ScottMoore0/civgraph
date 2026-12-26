// Households and rooms by ward in Northern Ireland, 1981 (data/database/data-entries/census-ni-housing.json), read from the
// printed report: the wards add to the totals the book prints for Northern Ireland, and every ward is on its map once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_ROOT } from '@civgraph/config/node';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const entries = JSON.parse(read('data/database/data-entries/census-ni-housing.json')).dataEntries;
const sum = (rows, column) => rows.reduce((total, row) => total + Number(row[column]), 0);

test('every statistic names columns its table has', () => {
  assert.deepEqual(entries.map((e) => e.id), ['ni-1981-household-size-ward1972', 'ni-1981-rooms-per-person-ward1972']);
  for (const entry of entries) {
    const { header } = parseCsv(read(entry.csv));
    for (const column of [entry.valueColumn, entry.csvKeyColumn, ...entry.tableColumns]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
  }
});

test('the wards of 1981 add to the figures printed for Northern Ireland, and each is one ward of the map', () => {
  const { rows } = parseCsv(read(entries[0].csv));
  const totals = { Persons: 1481959, Males: 725217, Females: 756742, Dwellings_occupier_absent: 8884, Dwellings_vacant: 29081, Households: 456348, People_in_households: 1461153, Rooms: 2348837, Households_not_counted_estimate: 5971, Hectares: 1412182 };
  assert.deepEqual(Object.fromEntries(Object.keys(totals).map((c) => [c, sum(rows, c)])), totals);
  const { map } = JSON.parse(read(entries[0].joinCrosswalk));
  assert.deepEqual(rows.map((r) => r.W72_ID).sort(), Object.keys(map).sort());
  assert.equal(new Set(rows.map((r) => r.District)).size, 26);
  for (const r of rows) {
    assert.ok(Math.abs(Number(r.People_per_household) - Number(r.People_in_households) / Number(r.Households)) < 0.0051, r.W72_ID);
    assert.ok(Math.abs(Number(r.Rooms_per_person) - Number(r.Rooms) / Number(r.People_in_households)) < 0.0051, r.W72_ID);
  }
});
