// People, electors and seats of each constituency, 1835, 1891 and 1926 to 1991 (data/database/data-entries/census-seats.json), read from
// the printed census reports. The build script checks every column against its printed total; here, what the site shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_PATHS, REPO_ROOT } from '@civgraph/config/node';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const entries = JSON.parse(read('data/database/data-entries/census-seats.json')).dataEntries;
const SEATS = { 'dail-1947': 147, 'dail-1961': 144, 'dail-1969': 144, 'dail-1974': 148, 'dail-1980': 166, 'dail-1983': 166, 'dail-1990': 166, 'stormont-1929': 52, 'pc-1885-ireland': 101, 'pc-1920': 13, 'pc-1948': 12 };

// Pieces of a map that are no constituency.
const PIECES = new Set(['North/South Dublin']);

test('every constituency on the map has its row, once, and the seats are the Act\'s', () => {
  assert.equal(entries.length, 29);
  for (const entry of entries) {
    const { header, rows } = parseCsv(read(entry.csv));
    for (const column of [entry.valueColumn, entry.csvKeyColumn, ...entry.tableColumns]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
    const index = JSON.parse(read(`${path.dirname(REPO_PATHS.layerMetadata)}/feature-indexes/${entry.geography}-vector.json`)).items.map((i) => i.name).filter((name) => !PIECES.has(name)).sort();
    assert.deepEqual(rows.map((r) => r.Constituency).filter(Boolean).sort(), index, entry.id);
    assert.equal(rows.reduce((n, r) => n + Number(r.Members ?? r.Members_UK), 0), SEATS[entry.geography], entry.id);
    assert.ok(rows.every((r) => r.Act && r.Table && r.Page), `${entry.id}: a row without its source`);
  }
});

test('the electors of 1893 add to the printed total, with the two misprinted figures put right and shown', () => {
  const { rows } = parseCsv(read(entries.find((e) => e.id === 'ireland-1893-parliamentary-electors-westminster').csv));
  assert.equal(rows.reduce((n, r) => n + Number(r.Electors), 0), 739475);
  assert.deepEqual(rows.filter((r) => r.Misprint).map((r) => [r.Geography, r.Electors, r.Misprint]), [['Carlow', '6710', '6,711 printed, 6,710 used'], ['North Sligo', '8203', '8,204 printed, 8,203 used']]);
});

test('the electors of January 1835 are a table of the 65 counties and boroughs, with a page and no map', () => {
  const { rows } = parseCsv(read('data/census/derived/ireland-1835-westminster-constituency.csv'));
  assert.equal(new Set(rows.map((r) => r.Geography)).size, 65);
  assert.ok(rows.every((r) => Number(r.Page) >= 2 && Number(r.Page) <= 10 && r.Act && r.Table && r.Register));
  // The return has none for County Limerick, in its own words.
  assert.deepEqual(rows.filter((r) => !r.Electors).map((r) => [r.Geography, r.Return_note]), [['Limerick county', 'No Return.']]);
  assert.equal(rows.reduce((n, r) => n + Number(r.Electors), 0), 95193);
  assert.deepEqual(rows.filter((r) => r.Freeholders_10 || r.Householders).map((r) => r.Geography), ['Cavan county', 'Dungannon borough', 'Wexford county', 'Wexford borough', 'New Ross borough']);
  assert.ok(!entries.some((e) => e.year === 1835));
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

test('the county electoral division maps of 1926 and 1937 join every division they draw, and show no other', () => {
  const divisions = JSON.parse(read('data/database/data-entries/census-county-divisions.json')).dataEntries;
  assert.deepEqual(divisions.map((e) => [e.id, e.geography]), [['ni-1926-population-county-ed', 'county-ed-1924-06-20'], ['ni-1937-population-county-ed', 'county-ed-1935-06-26']]);
  for (const [entry, joined] of [[divisions[0], 129], [divisions[1], 126]]) {
    const { header, rows } = parseCsv(read(entry.csv));
    for (const column of [entry.valueColumn, entry.csvKeyColumn, ...entry.tableColumns]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
    const keys = rows.map((r) => r[entry.csvKeyColumn]).filter(Boolean);
    assert.deepEqual([rows.length, keys.length, new Set(keys).size], [129, joined, joined], entry.id);
  }
  assert.deepEqual(divisions[1].noteFields, [['boundaries', '1935'], ['notOnMap', 'Glenarm, Larne, Omagh Urban']]);
});

test('a ward lies in a borough area of its census, and a valuation not printed for it says why', () => {
  for (const [year, wards] of Object.entries({ 1936: 39, 1946: 33, 1951: 33, 1956: 42, 1961: 42 })) {
    const areas = new Set(parseCsv(read(`data/census/derived/roi-${year}-council-electoral-area.csv`)).rows.map((r) => `${r.Council}|${r.Electoral_area}`));
    const { rows } = parseCsv(read(`data/census/derived/roi-${year}-borough-ward.csv`));
    assert.equal(rows.length, wards, year);
    assert.ok(rows.every((r) => areas.has(`${r.Council}|${r.Electoral_area}`) && r.Table && r.Page), year);
    assert.ok(rows.every((r) => r.Valuation_pounds || r.Valuation_note), year);
  }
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
    const scheme = /\d{4}/.exec(entry.geography)[0];
    if (scheme !== String(entry.year)) assert.ok(entry.noteFields ? entry.noteFields.some(([field, value]) => field === 'boundaries' && value === scheme) : entry.legendNote.includes(`The boundaries are those of ${scheme}.`), entry.id);
  }
});
