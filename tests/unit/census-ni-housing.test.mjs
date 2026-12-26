// People, households and rooms in Northern Ireland by ward in 1981 and by district electoral division in 1926
// (data/database/data-entries/census-ni-housing.json), read from the printed reports: the areas add to the totals the books
// print, and every area is on its map once.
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
  assert.deepEqual(entries.map((e) => e.id), ['ni-1926-population-density-ded', 'ni-1911-1926-population-change-ded', 'ni-1926-female-share-ded', 'ni-1926-rooms-per-person-ded', 'ni-1981-household-size-ward1972', 'ni-1981-rooms-per-person-ward1972']);
  for (const entry of entries) {
    const { header } = parseCsv(read(entry.csv));
    for (const column of [entry.valueColumn, entry.csvKeyColumn, ...entry.tableColumns]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
  }
});

const wards = entries.find((e) => e.id === 'ni-1981-rooms-per-person-ward1972');
const divisions = entries.find((e) => e.id === 'ni-1926-rooms-per-person-ded');

test('the wards of 1981 add to the figures printed for Northern Ireland, and each is one ward of the map', () => {
  const { rows } = parseCsv(read(wards.csv));
  const totals = { Persons: 1481959, Males: 725217, Females: 756742, Dwellings_occupier_absent: 8884, Dwellings_vacant: 29081, Households: 456348, People_in_households: 1461153, Rooms: 2348837, Households_not_counted_estimate: 5971, Hectares: 1412182 };
  assert.deepEqual(Object.fromEntries(Object.keys(totals).map((c) => [c, sum(rows, c)])), totals);
  const { map } = JSON.parse(read(wards.joinCrosswalk));
  assert.deepEqual(rows.map((r) => r.W72_ID).sort(), Object.keys(map).sort());
  assert.equal(new Set(rows.map((r) => r.District)).size, 26);
  for (const r of rows) {
    assert.ok(Math.abs(Number(r.People_per_household) - Number(r.People_in_households) / Number(r.Households)) < 0.0051, r.W72_ID);
    assert.ok(Math.abs(Number(r.Rooms_per_person) - Number(r.Rooms) / Number(r.People_in_households)) < 0.0051, r.W72_ID);
  }
});

test('the divisions of 1926 add to the figures printed for the counties and boroughs, and each is one area of the map', () => {
  const { rows } = parseCsv(read(divisions.csv));
  assert.deepEqual(rows.map((r) => Number(r.civ_fid)).sort((a, b) => a - b), Array.from({ length: 701 }, (_, i) => i));
  /** Two pairs the map divides otherwise than the book have the figures of the two: counted once. */
  const once = [...new Map(rows.map((r) => [r.District.endsWith(' together') ? r.District : r.civ_fid, r])).values()];
  assert.equal(once.length, 699);
  const printed = {
    'Belfast County Borough': [415151, 195539, 219612, 87306, 388401, 382303], 'Londonderry County Borough': [45159, 20785, 24374, 8666, 40663, 35090],
    Londonderry: [94534, 47119, 47415, 20968, 91941, 84059],
  };
  const columns = ['Population_1926', 'Males', 'Females', 'Private_families', 'People_in_private_families', 'Rooms'];
  for (const [county, totals] of Object.entries(printed)) assert.deepEqual(columns.map((c) => sum(once.filter((r) => r.County === county), c)), totals, county);
  assert.equal(sum(once, 'Population_1926'), 1256561);
  for (const r of rows) assert.ok(Math.abs(Number(r.Rooms_per_person) - Number(r.Rooms) / Number(r.People_in_private_families)) < 0.0051, r.District);
});

test('no change from 1911 where the census of 1926 gives no population of 1911, or estimates it', () => {
  const { rows } = parseCsv(read(divisions.csv));
  const without = rows.filter((r) => r.Change_1911_1926_pct === '');
  assert.equal(without.length, 73);
  assert.deepEqual(without.filter((r) => r.Population_1911 !== '').map((r) => r.District).sort(), ['Crawfordsburn', 'Groomsport', 'Randalstown Rural', 'Randalstown Urban', 'Templecorran', 'Whitehead Urban']);
});
