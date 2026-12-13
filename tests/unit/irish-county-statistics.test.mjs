// Irish speakers by county, 1851 to 2022 (data/database/data-entries/irish-county.json), from Phelim
// Birch's irish.xlsx by scripts/ingest/census/irish_county.py: the totals the census tables publish, and
// that every area of each map has its figure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_PATHS, REPO_ROOT } from '@civgraph/config/node';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const entries = JSON.parse(read('data/database/data-entries/irish-county.json')).dataEntries;
const rowsOf = (entry) => parseCsv(read(entry.csv)).rows;
const keyOf = (entry) => entry.csvKeyColumn || entry.joinKey;

/** Speakers and everyone counted, each area once (Fingal, South Dublin and Dún Laoghaire–Rathdown share one figure). */
function totals(entry) {
  const once = new Map(rowsOf(entry).filter((r) => r[`Area_${entry.year}`]).map((r) => [r[`Area_${entry.year}`], r]));
  return [...once.values()].reduce(([s, t], r) => [s + Number(r[`Speakers_${entry.year}`]), t + Number(r[`Total_${entry.year}`])], [0, 0]);
}
const at = (place, year) => entries.find((e) => e.jurisdiction === place && e.year === year);

test('25 statistics, one topic, the title, units and source line only', () => {
  assert.equal(entries.length, 25);
  assert.deepEqual([...new Set(entries.map((e) => e.topic))], ['irish-speakers-by-county']);
  for (const e of entries) {
    assert.equal(e.description, '');
    assert.equal(e.provider, 'Phelim Birch');
    assert.equal(e.source.licence.short, 'CC BY 4.0');
    assert.match(e.source.title, /^Phelim Birch, /);
    assert.equal(e.unit, 'percent');
  }
  assert.deepEqual(entries.filter((e) => e.jurisdiction === 'ireland').map((e) => e.year), [1851, 1861, 1871, 1881, 1891, 1901, 1911]);
  assert.deepEqual(entries.filter((e) => e.jurisdiction === 'roi').map((e) => e.year), [1926, 1936, 1946, 1961, 1971, 1981, 1986, 1991, 1996, 2002, 2006, 2011, 2016, 2022]);
  assert.deepEqual(entries.filter((e) => e.jurisdiction === 'ni').map((e) => e.year), [1991, 2001, 2011, 2021]);
});

test('every statistic names columns its CSV has, and each percentage is its speakers over its total', () => {
  for (const entry of entries) {
    const { header, rows } = parseCsv(read(entry.csv));
    for (const column of [entry.valueColumn, ...entry.tableColumns, keyOf(entry), entry.numeratorColumn, entry.denominator.column]) {
      assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
    }
    for (const r of rows.filter((x) => x[`Area_${entry.year}`])) {
      const want = Math.round((10000 * Number(r[entry.numeratorColumn])) / Number(r[entry.denominator.column])) / 100;
      assert.ok(Math.abs(Number(r[entry.valueColumn]) - want) < 0.006, `${entry.id} ${r[keyOf(entry)]}`);
    }
  }
});

test('the Republic: the State totals of the CSO tables, every year', () => {
  // Speakers: A0902 (1926-1991, aged 3 and over), A0904 (1996), B1105 (2002), C0905 (2006) and the
  // county tables of SAPS T3_1 (2011, 2016, 2022). From 1996 "not stated" is in neither figure.
  const speakers = { 1926: 540802, 1936: 666601, 1946: 588725, 1961: 716420, 1971: 789429, 1981: 1018413, 1986: 1042701, 1991: 1095830,
    1996: 1430205, 2002: 1570894, 2006: 1656790, 2011: 1774437, 2016: 1761420, 2022: 1873997 };
  for (const [year, count] of Object.entries(speakers)) assert.equal(totals(at('roi', Number(year)))[0], count, year);
  // Non-speakers too, where the check against the tables was made: 1926 (A0902), 1996 (A0904), 2002 (B1105), 2006 (C0905).
  for (const [year, count] of [[1926, 540802 + 2261650], [1996, 1430205 + 1858170], [2002, 1570894 + 2097263], [2006, 1656790 + 2300174]]) {
    assert.equal(totals(at('roi', year))[1], count, year);
  }
});

test('1926: Galway and Kilkenny are whole counties, with no city figure', () => {
  // Phelim's version of 13 Dec 2026 removes the 1926 aged-3+ figures of Galway city and Kilkenny city
  // (they were total populations); the map of 1921 draws neither city, so each county shows its whole row.
  const rows = rowsOf(at('roi', 1926));
  const of = (name) => rows.find((r) => r.Authority === name);
  assert.deepEqual(['Area_1926', 'Speakers_1926', 'Total_1926'].map((k) => of('GALWAY COUNTY COUNCIL')[k]), ['Galway', '79594', '159740']);
  assert.deepEqual(['Area_1926', 'Speakers_1926', 'Total_1926'].map((k) => of('KILKENNY COUNTY COUNCIL')[k]), ['Kilkenny', '7375', '66929']);
  assert.ok(!rows.some((r) => /^(Galway|Kilkenny) \((city|rest of county)\)$/.test(r.Area_1926)));
});

test('the island before 1926: the census totals', () => {
  // Everyone counted: the island's population at each census (the county population series agrees).
  const people = { 1871: 5412377, 1881: 5174836, 1891: 4704750, 1911: 4390219 };
  for (const [year, count] of Object.entries(people)) assert.equal(totals(at('ireland', Number(year)))[1], count, year);
  // Antrim, Down and Belfast are one area where the workbook has no total for either county.
  for (const year of [1851, 1861, 1901]) {
    const rows = rowsOf(at('ireland', year)).filter((r) => r.COUNTY === 'ANTRIM' || r.COUNTY === 'DOWN');
    assert.equal(new Set(rows.map((r) => r[`Speakers_${year}`])).size, 1, year);
    assert.equal(rows[0][`Area_${year}`], 'Antrim, Down and Belfast together');
  }
  assert.equal(totals(at('ireland', 1901))[1], 4458775);
});

test('Northern Ireland 2021: the speakers of Census 2021 table MS-B05', () => {
  // Understands, speaks, reads and writes Irish; speaks and reads but does not write; speaks but does not read or write.
  assert.equal(totals(at('ni', 2021))[0], 37497 + 9683 + 71872);
});

test('every area of each map has its figure, and only those areas', () => {
  const counties = new Set(parseCsv(read('data/census/derived/island-county-population-1841-2022.csv')).rows.map((r) => r.COUNTY));
  const indexes = path.join(REPO_ROOT, path.dirname(REPO_PATHS.layerMetadata), 'feature-indexes');
  let checked = 0;
  for (const entry of entries) {
    const rows = rowsOf(entry).filter((r) => r[`Area_${entry.year}`]);
    const keys = rows.map((r) => r[keyOf(entry)]).sort();
    assert.ok(rows.every((r) => r[entry.valueColumn] !== ''), `${entry.id}: a blank figure`);
    let names = null;
    if (entry.geography === 'counties-ireland') names = [...counties];
    else if (entry.geography === 'counties-ni-1915') names = ['ANTRIM', 'ARMAGH', 'DOWN', 'FERMANAGH', 'LONDONDERRY', 'TYRONE'];
    else if (existsSync(path.join(indexes, `${entry.geography}-vector.json`))) {
      names = JSON.parse(readFileSync(path.join(indexes, `${entry.geography}-vector.json`), 'utf8')).items.map((item) => item.name);
    }
    if (!names) continue;
    checked += 1;
    assert.deepEqual(keys, [...names].sort(), entry.id);
  }
  // The local authority editions without a feature index (1931, 1957, 1966, 1986, 2008) were checked
  // against their tiles when the CSV was made.
  assert.ok(checked >= 18, `${checked} statistics checked`);
});
