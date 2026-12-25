// People, electors and seats of each constituency, 1926 to 1991 (data/database/data-entries/census-seats.json), read from
// the printed census reports. The build script checks every column against its printed total; here, what the site shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_PATHS, REPO_ROOT } from '@civgraph/config/node';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const entries = JSON.parse(read('data/database/data-entries/census-seats.json')).dataEntries;
const SEATS = { 'dail-1947': 147, 'dail-1961': 144, 'dail-1969': 144, 'dail-1974': 148, 'dail-1980': 166, 'dail-1983': 166, 'dail-1990': 166, 'stormont-1929': 52, 'pc-1920': 13, 'pc-1948': 12 };

test('every constituency on the map has its row, once, and the seats are the Act\'s', () => {
  assert.equal(entries.length, 27);
  for (const entry of entries) {
    const { header, rows } = parseCsv(read(entry.csv));
    for (const column of [entry.valueColumn, entry.csvKeyColumn, ...entry.tableColumns]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
    const index = JSON.parse(read(`${path.dirname(REPO_PATHS.layerMetadata)}/feature-indexes/${entry.geography}-vector.json`)).items.map((i) => i.name).sort();
    assert.deepEqual(rows.map((r) => r.Constituency).filter(Boolean).sort(), index, entry.id);
    assert.equal(rows.reduce((n, r) => n + Number(r.Members ?? r.Members_UK), 0), SEATS[entry.geography], entry.id);
    assert.ok(rows.every((r) => r.Act && r.Table && r.Page), `${entry.id}: a row without its source`);
  }
});

test('each council electoral area is listed once a census, with its page, and Civgraph\'s contests are each matched once', () => {
  const AREAS = { 1936: [140, 42], 1946: [132, 47], 1951: [134, 47], 1956: [134, 55], 1961: [135, 82], 1966: [140, 82], 1971: [148, 105], 1979: [149, 149], 1981: [149, 149], 1986: [177, 177], 1991: [177, 177] };
  for (const [year, [areas, contests]] of Object.entries(AREAS)) {
    const { rows } = parseCsv(read(`data/census/derived/roi-${year}-council-electoral-area.csv`));
    assert.equal(new Set(rows.map((r) => `${r.Council}|${r.Electoral_area}`)).size, areas, year);
    const matched = rows.map((r) => r.Contest).filter(Boolean);
    assert.deepEqual([matched.length, new Set(matched).size], [contests, contests], year);
    assert.ok(rows.every((r) => Number(r.Members) > 0 && r.Council_elections && r.Table && r.Page), year);
  }
});

test('each county electoral division of 1937 has its people, and every one the 1935 map draws is matched', () => {
  const { rows } = parseCsv(read('data/census/derived/ni-1937-county-electoral-division.csv'));
  assert.equal(rows.length, 129);
  const index = JSON.parse(read(`${path.dirname(REPO_PATHS.layerMetadata)}/feature-indexes/county-ed-1935-06-26-vector.json`)).items;
  assert.deepEqual(rows.filter((r) => r.Name_on_map).map((r) => `${r.County} ${r.Name_on_map}`).sort(), index.map((i) => `${i.aliases.at(-1)} ${i.name}`).sort());
  assert.deepEqual(rows.filter((r) => !r.Name_on_map).map((r) => r.County_electoral_division), ['Glenarm', 'Larne', 'Omagh Urban']);
});

test('a figure worked out here says so, and a printed one does not', () => {
  for (const entry of entries) {
    const labels = { ...entry.columnLabels, [entry.valueColumn]: entry.valueLabel };
    for (const column of [entry.valueColumn, ...entry.tableColumns]) {
      assert.equal(/_calculated$/.test(column), /by Civgraph/.test(labels[column] || ''), `${entry.id}: ${column}`);
    }
  }
});

test('the boundaries are named where they are not of the census year', () => {
  for (const entry of entries) {
    const scheme = entry.geography.slice(-4);
    if (scheme !== String(entry.year)) assert.match(entry.legendNote, new RegExp(`The boundaries are those of ${scheme}\\.`), entry.id);
  }
});
