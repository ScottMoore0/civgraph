// The 1926 census by electoral division (scripts/ingest/census/history_returns_1926.py): people, sexes and acres as printed,
// ages counted from the returns. Totals only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/core/csv.mjs';
import { REPO_ROOT } from '@civgraph/config/node';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const entries = JSON.parse(read('data/database/data-entries/history-1926.json')).dataEntries;
const { header, rows } = parseCsv(read(entries[0].csv));
const num = (row, column) => (row[column] === '' ? null : Number(row[column]));
const sum = (column) => rows.reduce((n, r) => n + (num(r, column) ?? 0), 0);

test('every statistic names columns the table has, on the maps of 1926', () => {
  assert.deepEqual(entries.map((e) => e.id), ['roi-1926-population-density-ded', 'roi-1926-female-share-ded', 'roi-1926-under-15-returns-ded', 'roi-1926-aged-65-returns-ded']);
  for (const entry of entries) {
    assert.equal(entry.geography, 'eds-1926');
    assert.equal(entry.joinKey, 'civ_fid');
    for (const column of [entry.valueColumn, ...entry.tableColumns, ...entry.parts.map((p) => p.csvKeyColumn)]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
  }
});

test('a row for each division of the map, once, joined by its number and not its name', () => {
  assert.equal(rows.length, 3048);
  assert.equal(new Set(rows.map((r) => r.DED)).size, 3048);
  for (const province of ['connacht', 'leinster', 'munster', 'ulster']) {
    const own = rows.map((r) => r[`fid_${province}`]).filter((fid) => fid !== '');
    assert.equal(new Set(own).size, own.length, province);
  }
  assert.ok(rows.every((r) => ['connacht', 'leinster', 'munster', 'ulster'].filter((p) => r[`fid_${p}`] !== '').length === 1));
});

test('people, men and women are the printed figures (Volume 3, page 2), and so is a division\'s', () => {
  assert.deepEqual(['Population_1926', 'Males_1926', 'Females_1926'].map(sum), [2971992, 1506889, 1465103]);
  const of = Object.fromEntries(rows.map((r) => [r.DED, num(r, 'Population_1926')]));
  // Volume 3, Table 12, read from the pages: Merchants' Quay (p. 35), Anglesborough and Feenagh (p. 71), Croom (p. 70).
  assert.deepEqual([of.DA02003, of.LK06001, of.LK07013, of.LK02013], [26772, 574, 565, 1105]);
});

test('a small number is shown, and a share is its count over the people it is of', () => {
  for (const r of rows) {
    for (const [group, base] of [['Under_15', 'Under_15_or_not_1926'], ['Aged_65_and_over', 'Age_answered_1926']]) {
      const known = num(r, base);
      const n = num(r, `${group}_1926`);
      const share = num(r, `${group}_pct_1926`);
      assert.deepEqual([n === null, share === null], [known === null, known === null], `${r.DED} ${group}`);
      if (known !== null) assert.ok(n >= 0 && n <= known && Math.abs(share - (100 * n) / known) < 0.0051, `${r.DED} ${group}`);
    }
  }
  const of = Object.fromEntries(rows.map((r) => [r.DED, r]));
  assert.deepEqual([num(of.CE10014, 'Under_15_1926'), num(of.TP15005, 'Aged_65_and_over_1926')], [1, 4]);
});

test('ages are blank where the returns cannot give them, and the same in divisions filed together', () => {
  const without = (column) => rows.filter((r) => r[column] === '').map((r) => r.DED);
  assert.deepEqual([without('Under_15_or_not_1926').length, without('Age_answered_1926').length], [10, 28]);
  // Clifden's ages were not copied, and Anglesborough lacks a townland's forms.
  for (const code of ['GW04005', 'LK06001']) assert.ok(without('Under_15_or_not_1926').includes(code) && without('Age_answered_1926').includes(code), code);
  const together = Map.groupBy(rows.filter((r) => r.Shown_with_1926), (r) => r.Shown_with_1926);
  assert.equal(together.size, 5);
  for (const pair of together.values()) assert.equal(new Set(pair.map((r) => `${r.Under_15_1926} ${r.Under_15_or_not_1926} ${r.Aged_65_and_over_1926} ${r.Age_answered_1926}`)).size, 1);
});

test('the ages are near the printed census: 29.2% under 15 and 9.1% aged 65 and over', () => {
  const once = [...new Map(rows.map((r) => [r.Shown_with_1926 || r.DED, r])).values()];
  const total = (column) => once.reduce((n, r) => n + (num(r, column) ?? 0), 0);
  const share = (column, base) => (100 * total(column)) / total(base);
  // Volume 5, Table 4A. Some children's misread ages cannot be told, so under 15 still runs a little low.
  const [young, old] = [share('Under_15_1926', 'Under_15_or_not_1926'), share('Aged_65_and_over_1926', 'Age_answered_1926')];
  assert.ok(Math.abs(young - 29.2) < 0.5, String(young));
  assert.ok(Math.abs(old - 9.1) < 0.3, String(old));
});

test('the table holds totals only: nothing of a person, a household, a townland or a language', () => {
  assert.ok(!header.some((column) => /Name|Townland|Street|Home|House|Irish|Religion|Head/i.test(column)), header.join());
});

// history_places_1926.py: every townland and street, and nothing but how many people were counted in it.
test('each townland and street has its people, under a division of the map', () => {
  const places = parseCsv(read('data/census/derived/roi-1926-place-people-2026-12-26.csv'));
  assert.deepEqual(places.header, ['DED', 'Place', 'Geography', 'District', 'County', 'People_counted_1926']);
  assert.equal(places.rows.length, 56886);
  assert.equal(new Set(places.rows.map((r) => `${r.DED} ${r.Place}`)).size, 56886);
  const print = Object.fromEntries(rows.map((r) => [r.DED, r]));
  assert.ok(places.rows.every((r) => r.Place && print[r.DED]?.Geography === r.Geography));
  const people = places.rows.map((r) => num(r, 'People_counted_1926'));
  assert.ok(people.every((n) => n === null || n > 0));
  const blank = [...new Set(places.rows.filter((r) => r.People_counted_1926 === '').map((r) => r.DED))];
  assert.deepEqual([people.filter((n) => n === null).length, blank.length], [112, 8]);
  // Those are divisions with no age figure either, and every other division's places add up to within a tenth of print.
  assert.ok(blank.every((code) => print[code].Under_15_or_not_1926 === ''));
  const counted = Map.groupBy(places.rows, (r) => print[r.DED].Shown_with_1926 || r.DED);
  for (const [key, own] of counted) {
    if (own.some((r) => r.People_counted_1926 === '')) continue;
    const total = own.reduce((n, r) => n + num(r, 'People_counted_1926'), 0);
    const printed = rows.filter((r) => (r.Shown_with_1926 || r.DED) === key).reduce((n, r) => n + num(r, 'Population_1926'), 0);
    assert.ok(Math.abs(total - printed) <= printed / 10, key);
  }
});
