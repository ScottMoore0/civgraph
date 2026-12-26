// The historical census statistics (data/database/data-entries/history.json): their totals, and that
// every row is drawn on its map. The CSVs are made by scripts/ingest/census/history_*.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_PATHS, REPO_ROOT } from '@civgraph/config/node';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const rowsOf = (name) => parseCsv(read(`data/census/derived/${name}`)).rows;
const sum = (rows, column) => rows.reduce((total, row) => total + Number(row[column]), 0);
const entries = JSON.parse(read('data/database/data-entries/history.json')).dataEntries;

test('every statistic names columns its CSV has', () => {
  for (const entry of entries) {
    const { header } = parseCsv(read(entry.csv));
    const keys = (entry.parts || [entry]).map((part) => part.csvKeyColumn || entry.csvKeyColumn || part.joinKey || entry.joinKey);
    for (const column of [entry.valueColumn, ...entry.tableColumns, ...keys, ...(entry.denominator?.column ? [entry.denominator.column] : [])]) {
      assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
    }
  }
});

test('every change map says how boundaries were treated', () => {
  for (const entry of entries.filter((e) => e.unit === 'change')) assert.match(entry.legendNote || '', /boundar/i, entry.id);
});

test('county populations: 32 counties, the published totals, Antrim, Down and Belfast as one area', () => {
  const rows = rowsOf('island-county-population-1841-2022.csv');
  assert.equal(new Set(rows.map((r) => r.COUNTY)).size, 32);
  const once = rows.filter((r) => r.COUNTY !== 'DOWN');
  const ni = once.filter((r) => r.Jurisdiction === 'Northern Ireland');
  const roi = once.filter((r) => r.Jurisdiction === 'Republic of Ireland');
  assert.deepEqual([ni.length, roi.length], [5, 26]);
  // Northern Ireland, the Republic: the census reports' own totals.
  const totals = { 1841: [1648945, 6528799], 1851: [1442517, 5111557], 1911: [1250531, 3139688], 1926: [1256561, 2971992], 1961: [1425042, 2818341], 1971: [1536065, 2978248], 2022: [1903175, 5149139] };
  for (const [year, pair] of Object.entries(totals)) assert.deepEqual([sum(ni, `Population_${year}`), sum(roi, `Population_${year}`)], pair, year);
  const [antrim, down] = ['ANTRIM', 'DOWN'].map((c) => ({ ...rows.find((r) => r.COUNTY === c), COUNTY: '' }));
  assert.deepEqual(antrim, down);
  assert.equal(antrim.Population_1971, String(355716 + 311876 + 362082));
});

const PROVINCES = ['connacht', 'leinster', 'munster', 'ulster'];

test('DEDs of 1911: every one on its map, once, and the totals of the census', () => {
  const rows = rowsOf('ireland-1911-ded.csv');
  assert.equal(rows.length, 3673);
  const perProvince = PROVINCES.map((p) => rows.filter((r) => r[`fid_${p}`] !== ''));
  assert.deepEqual(perProvince.map((own) => own.length), [646, 1016, 1072, 939]);
  PROVINCES.forEach((p, i) => assert.equal(new Set(perProvince[i].map((r) => r[`fid_${p}`])).size, perProvince[i].length, p));
  assert.equal(sum(rows, 'Population_1911'), 4390219);
  assert.equal(['Catholic', 'ChurchOfIreland', 'Presbyterian', 'Methodist', 'OtherReligion'].reduce((n, c) => n + sum(rows, c), 0), 4390219);
  assert.equal(rows.filter((r) => r.Population_1891 === '').length, 90);
  assert.ok(rows.every((r) => (r.Population_1891 === '') === (r.Change_1891_1911_pct === '') && (r.Acres === '') === (r.People_per_km2 === '')), 'a missing figure stays blank');
});

test('DEDs of 1911: the row numbers still name the same DEDs in the map files', () => {
  // civ_fid is the feature's row: a rebuilt map file with another order would move every figure.
  // Munster and Connacht of 1911 have no feature index to check against.
  const rows = rowsOf('ireland-1911-ded.csv');
  const letters = (name) => name.toUpperCase().replace(/\s+/g, '');
  for (const [key, index] of [['fid_ulster', 'eds-ulster-1911-vector'], ['fid_leinster', 'eds-leinster-1910-vector']]) {
    const names = new Map(JSON.parse(read(`${path.dirname(REPO_PATHS.layerMetadata)}/feature-indexes/${index}.json`)).items.map((item) => [String(item.id), item.name]));
    const moved = rows.filter((r) => r[key] !== '' && letters(names.get(r[key]) || '') !== letters(r.Geography));
    assert.deepEqual(moved.map((r) => [r[key], r.Geography, names.get(r[key])]), [], index);
  }
  const larne = rows.filter((r) => r.DED === 'AM05001' || r.DED === 'AM14011');
  assert.deepEqual(larne.map((r) => [r.Geography, r.Population_1911]), [['Larne', '8036'], ['Kilwaughter', '1876']]);
});

test('DEDs of 1926: every one on its map, once, and the totals of the census', () => {
  const rows = rowsOf('roi-1926-ded-2026-12-26.csv');
  assert.equal(rows.length, 3048);
  assert.equal(new Set(rows.map((r) => r.DED)).size, 3048);
  const perProvince = PROVINCES.map((p) => rows.filter((r) => r[`fid_${p}`] !== ''));
  assert.deepEqual(perProvince.map((own) => own.length), [646, 1017, 1073, 312]);
  PROVINCES.forEach((p, i) => assert.equal(new Set(perProvince[i].map((r) => r[`fid_${p}`])).size, perProvince[i].length, p));
  assert.deepEqual(['Population_1911', 'Population_1926', 'Catholic', 'ChurchOfIreland', 'Irish_speakers_1926'].map((c) => sum(rows, c)), [3139688, 2971992, 2751269, 164215, 543511]);
  assert.equal(rows.filter((r) => r.Irish_speakers_1911 === '' && r.Irish_speakers_change_points === '').length, 12);
});

test('DEDs of 1926: the four that share two CSO_IDs of the map have the figures the CSO gives each', () => {
  // HCA25, HCA29 and HCA32. The first edition showed Howth Rural and Howth Urban as one, and Blackrock and Douglas.
  const rows = rowsOf('roi-1926-ded-2026-12-26.csv').filter((r) => ['03042', '18086'].includes(r.CSO_ID));
  assert.deepEqual(rows.map((r) => [r.Geography, r.Population_1911, r.Population_1926, r.Catholic, r.Irish_speakers_1926]).sort(), [
    ['Blackrock', '9338', '9782', '8412', '1158'], ['Douglas', '2374', '2411', '2257', '305'],
    ['Howth Rural', '631', '781', '661', '63'], ['Howth Urban', '3267', '4029', '3082', '327']]);
});
