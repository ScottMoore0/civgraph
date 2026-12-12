// The statistics beyond the census (scripts/ingest/statistics/build_beyond.py): every CSV joins its
// boundary map, the rates follow from the counts, and the totals agree with the published ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_ROOT } from '@civgraph/config/node';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const { dataEntries } = JSON.parse(read('data/database/data-entries/beyond.json'));
const keys = JSON.parse(read('scripts/ingest/statistics/area-keys.json'));
const garda = JSON.parse(read('scripts/ingest/statistics/garda-division-population.json'));
const csv = new Map();
const rowsOf = (file) => {
  if (!csv.has(file)) csv.set(file, parseCsv(read(file)).rows);
  return csv.get(file);
};
const sum = (id, column) => {
  const entry = dataEntries.find((e) => e.id === id);
  return rowsOf(entry.csv).reduce((total, row) => total + Number(row[column]), 0);
};

test('every row joins its boundary map once, and an area with no figure is explained', () => {
  for (const entry of dataEntries) {
    const rows = rowsOf(entry.csv);
    const { joinKey, areas } = keys[entry.geography];
    assert.equal(entry.joinKey, joinKey, entry.id);
    const codes = rows.map((row) => row.GeographyCode);
    assert.equal(new Set(codes).size, codes.length, `${entry.id}: an area twice`);
    assert.deepEqual(codes.filter((code) => !(code in areas)), [], `${entry.id}: no such area on the map`);
    const shown = rows.filter((row) => row[entry.valueColumn] !== '').length;
    assert.equal(shown < Object.keys(areas).length, Boolean(entry.noFigureNote), `${entry.id}: ${shown} areas shown`);
  }
});

test('the columns exist, and each figure is a number inside the domain', () => {
  for (const entry of dataEntries) {
    const rows = rowsOf(entry.csv);
    for (const column of [entry.valueColumn, ...entry.tableColumns, entry.numeratorColumn, entry.denominator?.column]) {
      if (column) assert.ok(column in rows[0], `${entry.id}: no column ${column}`);
    }
    for (const row of rows.filter((r) => r[entry.valueColumn] !== '')) {
      const value = Number(row[entry.valueColumn]);
      assert.ok(value >= entry.domain[0] && value <= entry.domain[1], `${entry.id}: ${row.Geography} ${value}`);
    }
  }
});

test('a figure with a count and a base is the one divided by the other', () => {
  const per = { percent: 100, rate: 1000, ratio: 1 };
  let checked = 0;
  for (const entry of dataEntries.filter((e) => e.numeratorColumn && e.denominator)) {
    for (const row of rowsOf(entry.csv)) {
      const expected = (per[entry.unit] * Number(row[entry.numeratorColumn])) / Number(row[entry.denominator.column]);
      const shown = Number(row[entry.valueColumn]);
      // Benefit rates are shown as whole numbers: the Department rounds its counts to 10.
      assert.ok(Math.abs(shown - expected) <= (entry.theme === 'benefits' && entry.jurisdiction === 'ni' ? 0.501 : 0.051), `${entry.id}: ${row.Geography} ${shown}, not ${expected}`);
      checked += 1;
    }
  }
  assert.ok(checked > 3000, `${checked} checked`);
});

test('the areas add up to the published totals', () => {
  // NISRA mid-year estimate, mid-2024; Super Data Zones and Data Zones are rounded one by one.
  assert.equal(sum('ni-2024-estimated-population-lgd', 'Population'), 1927855);
  assert.equal(sum('ni-2024-estimated-population-sdz', 'Population'), 1927850);
  assert.equal(sum('ni-2024-estimated-population-dz', 'Population'), 1927849);
  // PSNI: the same total by council (PRCLGD) and by District Electoral Area (PRCDEA).
  assert.equal(sum('ni-2025-26-recorded-crime-lgd', 'AllCrime'), 93601);
  assert.equal(sum('ni-2025-26-recorded-crime-dea', 'AllCrime'), 93601);
  // CJQ06 as fetched on 9 Dec 2026 (last updated by the CSO on 25 Jun 2026). The April 2026 copies of
  // CJQ06 and CJQ01 agreed exactly with the State (9,461 and 73,335); CJQ01 of 1 Oct 2026 gives 9,460
  // and 73,564, a later revision than this CJQ06.
  assert.equal(sum('roi-2022-burglary-garda-division', 'Burglary'), 9461);
  assert.equal(sum('roi-2025-theft-garda-division', 'Theft'), 73666);
});

test('Garda division populations add up to the State, before and after Laytown moved', () => {
  const divisions = Object.values(garda.divisions);
  assert.equal(divisions.length, 28);
  for (const field of ['population2022', 'population2024Areas']) {
    assert.equal(divisions.reduce((total, d) => total + d[field], 0), garda.state2022, field);
  }
  for (const d of divisions) assert.ok(Math.abs(d.method2011 / d.published2011 - 1) < 0.01);
  for (const entry of dataEntries.filter((e) => e.areaType === 'Garda division')) assert.equal(entry.estimate, true, entry.id);
});

test("the CSO's redrawn 2022 electoral areas stay blank on the 2019 map", () => {
  for (const id of ['roi-2022-working-age-welfare-households-lea', 'roi-2024-median-price-paid-lea']) {
    const entry = dataEntries.find((e) => e.id === id);
    const rows = rowsOf(entry.csv);
    assert.equal(rows.length, 139, id);
    assert.ok(!rows.some((row) => /^(Lucan|Palmerstown-Fonthill),/.test(row.Geography)), id);
  }
});

test('a map from a CSO cube revised since April 2026 cites the 9 Dec 2026 edition, keeps the April copy as the earlier one, and has a new CSV', () => {
  const revised = ['PEA04', 'LRM15', 'HPA02', 'CJQ06', 'EDA57', 'ED111', 'ED126'];
  const fromRevised = dataEntries.filter((e) => e.provider === 'CSO' && revised.some((m) => e.table.includes(m)));
  assert.equal(fromRevised.length, 20);
  for (const entry of fromRevised) {
    assert.match(entry.csv, /\.cso-2026-12-09\.csv$/, entry.id);
    const urls = entry.references.map((r) => r.url);
    for (const m of revised.filter((code) => entry.table.includes(code))) {
      assert.ok(urls.includes(`https://data.civgraph.net/data/cso-pxstat/revisions/2026-12-09/${m.slice(0, 3)}/${m}.json`), `${entry.id} ${m}`);
      assert.ok(urls.includes(`https://data.civgraph.net/data/cso-pxstat/${m.slice(0, 3)}/${m}.json`), `${entry.id} ${m} earlier`);
    }
  }
  for (const entry of dataEntries.filter((e) => !fromRevised.includes(e))) {
    assert.ok(!entry.csv.includes('.cso-2026-12-09'), entry.id);
    // A NISRA portal table's later edition (its CSV named -revised-<date>) cites only the edition it
    // replaces (beyond-revised-portal.test.mjs); no other entry has references.
    if (/-revised-\d{4}-\d{2}-\d{2}\.csv$/.test(entry.csv)) {
      assert.deepEqual(entry.references.map((r) => r.label.startsWith('Earlier edition: NISRA')), [true], entry.id);
    } else {
      assert.equal(entry.references, undefined, entry.id);
    }
  }
});
