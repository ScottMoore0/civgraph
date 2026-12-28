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
const DRAWN = { 1936: [[646, 1024, 1073, 312], 0], 1946: [[646, 1023, 1076, 312], 0], 1951: [[646, 1023, 1077, 312], 0], 1956: [[646, 1031, 1082, 312], 0], 1961: [[646, 1032, 1082, 312], 4], 1966: [[646, 1032, 1081, 312], 1], 1971: [[646, 1163, 1187, 312], 1], 1981: [[646, 1164, 1190, 312], 0], 1986: [[664, 1265, 1200, 312], 0], 1991: [[664, 1265, 1200, 312], 0] };
// Divisions with one 1981 figure in the book of 1981 and another in that of 1986: new bounds (Dublin, Galway), ground added to a town
// counted another way (Enniscorthy, Bray, Killarney, Clones), and Lismore, where the books disagree. The same name in the same district.
const DIFFER_1981 = ['Ballintemple', 'Barna', 'Cabra West A', 'Carrowbrowne', 'Clones Rural', 'Clones Urban', 'Clontarf East A', 'Clontarf East B', 'Enniscorthy Rural', 'Enniscorthy Urban', 'Galway Rural', 'Killarney Rural', 'Killarney Urban', 'Kilmacanoge', 'Kimmage E', 'Lismore Rural', 'Lismore Urban', 'Pembroke East D', 'Phoenix Park'];
const tableOf = (year) => entries.find((e) => e.areaType === `DED ${year}` || String(e.year) === String(year)).csv;
const rowsOf = (year) => parseCsv(read(tableOf(year))).rows;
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

test('Rathcooney, one division in the book and two parts on the map of 1957, has its figure on both', () => {
  for (const [year, people] of [[1956, '2550'], [1961, '2490']]) {
    const rows = rowsOf(year).filter((r) => r.Geography === 'Rathcooney');
    assert.deepEqual(rows.map((r) => [r.fid_munster, r[`Population_${year}`], r.District]), [['90', people, 'Cork Rural District'], ['1081', people, 'Cork Rural District']]);
    assert.ok(!entries.some((e) => e.year === year && /Cork/.test(e.legendNote)), 'the note is about towns whose divisions share a figure');
  }
});

test('the books of 1986 and 1991 agree on every division they both count', () => {
  // The 1991 book prints the 1986 figure beside its own.
  const key = (r) => PROVINCES.map((p) => r[`fid_${p}`]).join();
  const later = new Map(rowsOf(1991).map((r) => [key(r), r]));
  for (const r of rowsOf(1986)) {
    assert.equal(later.get(key(r))?.Population_1986, r.Population_1986, r.Geography);
    assert.equal(later.get(key(r))?.Hectares, r.Hectares, r.Geography);
  }
});

test('the 1981 figures are those the book of 1986 prints beside its own', () => {
  const key = (r) => `${r.District}|${r.Geography}`;
  const earlier = new Map(rowsOf(1981).map((r) => [key(r), r.Population_1981]));
  const other = rowsOf(1986).filter((r) => earlier.has(key(r)) && earlier.get(key(r)) !== r.Population_1981).map((r) => r.Geography);
  assert.deepEqual(other.sort(), DIFFER_1981);
  assert.deepEqual(rowsOf(1981).filter((r) => r.Geography.startsWith('Custom House ')).map((r) => [r.Geography, r.Population_1981, r.Males_1981, r.Females_1981, r.fid_munster]),
    [['Custom House A', '419', '184', '235', '325'], ['Custom House B', '351', '168', '183', '327']]);
});

// The districts whose printed total is not the sum of their divisions: [county, district, printed, sum].
const ACRES_DIFFER = {
  // Dundalk's four divisions are printed 207, 295, 313 and 589.
  1936: [['Louth', 'Dundalk Urban District', 1434, 1404]],
  1946: [['Waterford', 'Waterford No 1 Rural District', 67161, 67160]],
  // Howth Rural (6 acres) has no row; Longford's total is a misprint, as the county's 257,936 shows; Limerick's wards are measured from the map.
  1956: [['Dublin', 'Dublin North Rural District', 23789, 23783], ['Longford', 'Longford Rural District', 100343, 109343], ['Limerick', 'Limerick City', 4706, 5142]],
};
for (const [year, differ] of Object.entries(ACRES_DIFFER)) {
  test(`the acres of ${year} add up to every district the census prints, but for those named`, () => {
    const { districts } = JSON.parse(read(`tests/fixtures/census-${year}-printed-totals.json`));
    const acres = new Map();
    for (const r of once(rowsOf(year))) acres.set(`${r.County}|${r.District}`, (acres.get(`${r.County}|${r.District}`) || 0) + Number(r.Acres));
    assert.equal(acres.size, districts.length);
    const found = districts.map(([county, district, printed]) => [county, district, printed, acres.get(`${county}|${district}`)]);
    assert.deepEqual(found.filter(([, , printed, total]) => printed !== total), differ);
    for (const r of rowsOf(year)) assert.ok(Math.abs(Number(r[`Population_${year}`]) / (Number(r.Acres) * 0.0040468564224) - Number(r.People_per_km2)) < 0.051, r.Geography);
  });
}

test('a figure the census misprints is corrected, with the printed one in Note', () => {
  // The book of 1946 gives these two each other's acres and valuation; those of 1901, 1911, 1936 and 1956 do not.
  assert.deepEqual(rowsOf(1946).filter((r) => r.Note.startsWith('Printed in')).map((r) => [r.Geography, r.Acres, r.Note]),
    [['Killmallock', '6559', 'Printed in Table 11: 5,731'], ['Killoughrum', '5731', 'Printed in Table 11: 6,559']]);
  assert.deepEqual(rowsOf(1956).filter((r) => r.Note).map((r) => [r.Geography, r.Acres, r.Note]), [['Mount Falcon', '6953', 'Printed in Table 11: 6,593']]);
  const { over21 } = JSON.parse(read('tests/fixtures/census-1936-printed-totals.json'));
  const rows = rowsOf(1936);
  // Table 11 misprints the 1926 people of two Dublin wards; Table 6 has them right.
  const wards = parseCsv(read('data/census/derived/roi-1936-borough-ward.csv')).rows;
  for (const [name, printed, change] of [['Ballybough', '11,451', '0.1'], ['Mountjoy', '15,930', '-4.3']]) {
    const row = rows.find((r) => r.Geography === name);
    const people = wards.find((r) => r.Ward === `${name} Ward`).Persons_1926;
    assert.deepEqual([row.Population_1926, row.Change_1926_1936_pct, row.Note], [people, change, `Printed in Table 11: ${printed}`]);
    assert.equal(((Number(row.Population_1936) / Number(people) - 1) * 100).toFixed(1), change);
  }
  // Clare's last digit is faint: the 34 constituencies add up to the State's people of 21 and over only with 63,773.
  assert.equal(sum(parseCsv(read('data/census/derived/roi-1936-dail-constituency-2026-12-28.csv')).rows, 'Over_21_1936'), over21);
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
