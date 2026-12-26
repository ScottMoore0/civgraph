// The 1926 census by electoral division (scripts/ingest/census/history_returns_1926.py): people, sexes and acres as printed,
// ages counted from the returns. Totals only, and none that points at a person.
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

test('no age group of under ten people, nor one that leaves under ten outside it', () => {
  for (const r of rows) {
    const known = num(r, 'Age_answered_1926');
    for (const group of ['Under_15', 'Aged_65_and_over']) {
      const n = num(r, `${group}_1926`);
      assert.equal(n === null, num(r, `${group}_pct_1926`) === null, r.DED);
      if (n !== null) assert.ok(n >= 10 && known - n >= 10, `${r.DED} ${group}`);
      if (known === null) assert.equal(n, null, r.DED);
    }
  }
});

test('ages are blank where the returns cannot give them, and the same in divisions filed together', () => {
  const blank = rows.filter((r) => r.Age_answered_1926 === '').map((r) => r.DED);
  assert.equal(blank.length, 22);
  // Clifden's ages were not copied, and Anglesborough lacks a townland's forms.
  for (const code of ['GW04005', 'LK06001']) assert.ok(blank.includes(code), code);
  const together = Map.groupBy(rows.filter((r) => r.Shown_with_1926), (r) => r.Shown_with_1926);
  assert.equal(together.size, 5);
  for (const pair of together.values()) assert.equal(new Set(pair.map((r) => `${r.Under_15_1926} ${r.Aged_65_and_over_1926} ${r.Age_answered_1926}`)).size, 1);
});

test('the ages are near the printed census: 29.2% under 15 and 9.1% aged 65 and over', () => {
  const once = [...new Map(rows.filter((r) => r.Age_answered_1926).map((r) => [r.Shown_with_1926 || r.DED, r])).values()];
  const share = (column) => (100 * once.reduce((n, r) => n + (num(r, column) ?? 0), 0)) / once.reduce((n, r) => n + num(r, 'Age_answered_1926'), 0);
  // Volume 5, Table 4A. The Archives' copies are short of ages 7 to 9, so under 15 runs low.
  assert.ok(Math.abs(share('Under_15_1926') - 29.2) < 1, String(share('Under_15_1926')));
  assert.ok(Math.abs(share('Aged_65_and_over_1926') - 9.1) < 0.5, String(share('Aged_65_and_over_1926')));
});

test('the table holds totals only: nothing of a person, a household, a townland or a language', () => {
  assert.ok(!header.some((column) => /Name|Townland|Street|Home|House|Irish|Religion|Head/i.test(column)), header.join());
});
