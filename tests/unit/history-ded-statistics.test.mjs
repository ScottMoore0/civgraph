// Population by district electoral division, 1936 to 1991 (data/database/data-entries/history-deds.json), read from the
// printed census tables: their totals are the CSO's own (table F1001; 1986 and 1991, each book's Table 1), and every row is drawn on its map, once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_PATHS, REPO_ROOT } from '@civgraph/config/node';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const entries = JSON.parse(read('data/database/data-entries/history-deds.json')).dataEntries;
const PROVINCES = ['connacht', 'leinster', 'munster', 'ulster'];
const TOTALS = { 1926: 2971992, 1936: 2968420, 1946: 2955107, 1951: 2960593, 1956: 2898264, 1961: 2818341, 1966: 2884002, 1971: 2978248, 1979: 3368217, 1981: 3443405, 1986: 3540643, 1991: 3525719 };
// Year: the features drawn in each province, the areas no map draws.
const DRAWN = { 1936: [[646, 1024, 1073, 312], 0], 1946: [[646, 1023, 1076, 312], 0], 1951: [[646, 1023, 1077, 312], 0], 1956: [[646, 1031, 1081, 312], 0], 1961: [[646, 1032, 1081, 312], 4], 1966: [[646, 1032, 1081, 312], 1], 1971: [[646, 1163, 1187, 312], 1], 1981: [[646, 1164, 1190, 312], 0], 1986: [[664, 1265, 1200, 312], 0], 1991: [[664, 1265, 1200, 312], 0] };
const rowsOf = (year) => parseCsv(read(`data/census/derived/roi-${year}-ded.csv`)).rows;
// A figure given for several divisions together is on a row for each of them.
const once = (rows) => [...new Map(rows.map((r) => [JSON.stringify({ ...r, ...Object.fromEntries(PROVINCES.map((p) => [`fid_${p}`, ''])) }), r])).values()];
const sum = (rows, column) => rows.reduce((total, row) => total + Number(row[column]), 0);

test('every statistic names columns its CSV has, and says how boundaries were treated', () => {
  assert.equal(entries.length, 22);
  for (const entry of entries) {
    const { header } = parseCsv(read(entry.csv));
    for (const column of [entry.valueColumn, ...entry.tableColumns, ...entry.parts.map((p) => p.csvKeyColumn)]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
    if (entry.unit === 'change') assert.match(entry.legendNote, /boundar/, entry.id);
  }
});

test('the catalogue names the areas of each statistic', () => {
  // A type it does not name leaves the map's Area choice blank.
  const { subjects } = JSON.parse(read('data/catalogue/catalogue.source.json'));
  const named = new Set(subjects.flatMap((/** @type {{ areas?: { type: string }[] }} */ s) => (s.areas || []).map((a) => a.type)));
  assert.deepEqual([...new Set(entries.map((e) => e.areaType))].filter((type) => !named.has(type)), []);
});

for (const [year, [drawn, off]] of Object.entries(DRAWN)) {
  test(`DEDs of ${year}: the totals of the census, and every one on its map once`, () => {
    const rows = rowsOf(year);
    const whole = once(rows);
    for (const column of Object.keys(rows[0]).filter((c) => c.startsWith('Population_'))) assert.equal(sum(whole, column), TOTALS[column.slice(11)], column);
    assert.ok(rows.every((r) => Number(r[`Males_${year}`]) + Number(r[`Females_${year}`]) === Number(r[`Population_${year}`])), 'males and females are the persons');
    PROVINCES.forEach((p, i) => {
      const own = rows.filter((r) => r[`fid_${p}`] !== '').map((r) => r[`fid_${p}`]);
      assert.equal(new Set(own).size, own.length, p);
      assert.equal(own.length, drawn[i], p);
    });
    assert.equal(rows.filter((r) => PROVINCES.every((p) => r[`fid_${p}`] === '')).length, off);
    assert.equal(new Set(rows.map((r) => r.County)).size, 26);
  });
}

test('the books of 1986 and 1991 agree on every division they both count', () => {
  // The 1991 book prints the 1986 figure beside its own.
  const key = (r) => PROVINCES.map((p) => r[`fid_${p}`]).join();
  const later = new Map(rowsOf(1991).map((r) => [key(r), r]));
  for (const r of rowsOf(1986)) {
    assert.equal(later.get(key(r))?.Population_1986, r.Population_1986, r.Geography);
    assert.equal(later.get(key(r))?.Hectares, r.Hectares, r.Geography);
  }
});

test('the note names every town whose divisions are measured from the map', () => {
  for (const year of [1986, 1991]) {
    const note = entries.find((e) => e.id === `roi-${year}-population-density-ded`).legendNote;
    for (const r of rowsOf(year).filter((row) => row.Area_from.toLowerCase().includes('map'))) {
      const town = [r.District, r.Geography, r.County].map((name) => name.split(/[ -]/)[0]);
      // Dun Laoghaire is in County Dublin; Kilmacanoge is partly in Bray's town.
      assert.ok(town.some((name) => note.includes(name)) || r.Geography === 'Kilmacanoge', `${year}: ${r.Geography}, ${r.District}`);
    }
  }
});

test('the row numbers still name the same DEDs in the map files', () => {
  // civ_fid is the feature's row: a rebuilt map file with another order would move every figure.
  const letters = (name) => name.toUpperCase().replace(/\(.*?\)|\bSAINT\b|\bSTREET\b|[^A-Z0-9]/g, '');
  let checked = 0;
  for (const entry of entries.filter((e) => e.unit === 'density')) {
    for (const part of entry.parts) {
      const file = `${path.dirname(REPO_PATHS.layerMetadata)}/feature-indexes/${part.geography}-vector.json`;
      if (!existsSync(path.join(REPO_ROOT, file))) continue;
      const names = new Map(JSON.parse(read(file)).items.map((item) => [String(item.id), item.name]));
      const own = rowsOf(entry.year).filter((r) => r[part.csvKeyColumn] !== '');
      const same = own.filter((r) => letters(names.get(r[part.csvKeyColumn]) || '') === letters(r.Geography)).length;
      checked += 1;
      assert.ok(same / own.length > 0.85, `${entry.id} ${part.geography}: ${same} of ${own.length} names are the map's`);
    }
  }
  assert.ok(checked >= 8, `${checked} map files checked`);
});
