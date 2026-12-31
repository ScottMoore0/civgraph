// People, households and rooms in Northern Ireland by ward in 1981 and by district electoral division, 1926 to 1971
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
  assert.deepEqual(entries.map((e) => e.id), ['ni-1926-rooms-per-person-ded', 'ni-1937-population-density-ded', 'ni-1926-1937-population-change-ded', 'ni-1937-female-share-ded', 'ni-1937-rooms-per-person-ded',
    'ni-1937-1951-population-change-ded', 'ni-1951-rooms-per-person-ded', 'ni-1951-1961-population-change-ded', 'ni-1961-rooms-per-person-ded', 'ni-1971-rooms-per-person-ded',
    'ni-1981-household-size-ward1972', 'ni-1981-rooms-per-person-ward1972']);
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

/** Persons, males, females printed for Northern Ireland; the areas on the map; the divisions printed. */
const LATER = { 1937: [[1279745, 623154, 656591], 688, 699], 1951: [[1370921, 667819, 703102], 637, 703], 1961: [[1425042, 694224, 730818], 622, 703], 1971: [[1536065, 754676, 781389], 609, 708] };

test('the divisions of 1937 to 1971 add to the people printed for Northern Ireland, and each area of the map has one line', () => {
  for (const [year, [people, areas, divisions]] of Object.entries(LATER)) {
    const { rows } = parseCsv(read(`data/census/derived/ni-${year}-ded.csv`));
    assert.equal(rows.length, divisions, year);
    assert.deepEqual(rows.filter((r) => r.civ_fid !== '').map((r) => Number(r.civ_fid)).sort((a, b) => a - b), Array.from({ length: areas }, (_, i) => i), year);
    const once = [...new Map(rows.map((r, i) => [r.District.endsWith(' together') ? r.District : i, r])).values()];
    assert.equal(once.length, divisions - 1, year);
    assert.deepEqual([`Population_${year}`, 'Males', 'Females'].map((c) => sum(once, c)), people, year);
const left = sum(rows.filter((r) => r.civ_fid === ''), `Population_${year}`);
    const said = `${divisions - areas} of ${divisions} divisions, ${Math.round(100 * left / people[0])}% of people`;
    for (const entry of entries.filter((e) => e.csv.includes(`ni-${year}-ded`))) assert.ok(entry.noteFields.some(([field, value]) => field === 'notOnMap' && value === said), `${entry.id}: ${said}`);
  }
});

test('rooms per person has one set of ranges for every census, and each says which kitchens it counts and where that is printed', () => {
  const rooms = entries.filter((e) => e.topic === 'rooms-per-person');
  assert.deepEqual(rooms.map((e) => e.year), [1926, 1937, 1951, 1961, 1971, 1981]);
  assert.equal(new Set(rooms.map((e) => JSON.stringify([e.breaks, e.domain, e.ramp, e.topicLabel]))).size, 1);
  for (const e of rooms) assert.match(e.noteFields.find(([field]) => field === 'kitchens')?.[1] || '', /“.+” \(.+, p\. [ivx]+\)$/, e.id);
});

test('each area of the map without a figure is named, and two that share one figure name each other', () => {
  for (const e of entries.filter((x) => /ni-19(?:37|51|61|71)-ded/.test(x.csv))) {
    const { rows } = parseCsv(read(e.csv));
    const blank = rows.filter((r) => r.civ_fid !== '' && r[e.valueColumn] === '').map((r) => r.District).sort();
    const said = e.noteFields.find(([field]) => field === 'blank')?.[1] || '';
    assert.deepEqual(blank.filter((name) => !said.includes(name)), [], e.id);
    assert.equal(blank.length, Number(/^(\d+) of /.exec(said)?.[1] || 0), e.id);
    assert.deepEqual(rows.filter((r) => r.Shared_with !== '').map((r) => r.Shared_with).sort(), ['Bessbrook North', 'Bessbrook South'], e.id);
  }
  assert.equal(parseCsv(read(divisions.csv)).rows.filter((r) => r.Shared_with !== '').length, 4);
});

test('nothing is worked out from a figure the books misprint or that belongs to another area', () => {
  const rowsOf = (year) => parseCsv(read(`data/census/derived/ni-${year}-ded.csv`)).rows;
  assert.deepEqual(rowsOf(1961).filter((r) => r.People_per_km2 === '').map((r) => r.District), ['Killyclooney']);
  assert.deepEqual(rowsOf(1971).filter((r) => r.People_per_km2 === '').map((r) => r.District), ['Carrickfergus East', 'Glenmakeeran', 'Ballyards', 'Moyra Castle']);
  const moved = rowsOf(1971).filter((r) => r.Change_1966_1971_pct === '');
  assert.equal(moved.length, 21);
  for (const r of moved) assert.ok(r.civ_fid === '' && r.People_per_km2_1966 === '' && r.Change_1961_1966_pct === '', r.District);
});
