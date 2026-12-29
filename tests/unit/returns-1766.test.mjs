// Families by religion in 1766 (scripts/ingest/census-1766/): the statistic reads columns its table has, the figures add
// up to the totals the articles print, and nobody's name is in it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { statisticNoteFactsHtml } from '@civgraph/map/views/statistic-notes.mjs';
import { REPO_ROOT } from '@civgraph/config/node';

const read = (file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
const [entry, ...others] = JSON.parse(read('data/database/data-entries/history-1766.json')).dataEntries;
const { header, rows } = parseCsv(read(entry.csv));
const sum = (names, column) => names.reduce((n, name) => {
  const row = rows.find((r) => r.Returned_as_1766 === name);
  assert.ok(row, name);
  return n + Number(row[column]);
}, 0);

test('the statistic reads its table, one row a parish', () => {
  assert.equal(others.length, 0);
  for (const column of [entry.valueColumn, entry.csvKeyColumn, entry.numeratorColumn, entry.denominator.column, ...entry.tableColumns]) assert.ok(header.includes(column), column);
  assert.equal(new Set(rows.map((r) => r.area_id)).size, rows.length);
  assert.match(statisticNoteFactsHtml(entry, String), /Calculated by Civgraph<.*Kildress, Termonfeckin.*Blank<.*2,394 of 2,422 parishes/);
});

test('the families add up, in each row and to the totals the returns print', () => {
  for (const r of rows) {
    assert.equal(Number(r.Protestant) + Number(r.Catholic), Number(r.Families), r.Geography);
    assert.equal(Number(r.Catholic_pct), Math.round((1000 * Number(r.Catholic)) / Number(r.Families)) / 10, r.Geography);
  }
  const ardee = ['Ardee', 'Stickillen', 'Kildemock', 'Smarmore', 'Shanlis'];
  assert.deepEqual([sum(ardee, 'Protestant'), sum(ardee, 'Catholic')], [98, 575]);
  const tallanstown = ['Malpestown', 'Charlestown', 'Tallanstown', 'Clonkeehan'];
  assert.deepEqual([sum(tallanstown, 'Protestant'), sum(tallanstown, 'Catholic')], [38, 231]);
  const dungannon = ['Drumglass; Dungannon (town and corporation)', 'Tullaniskan'];
  assert.deepEqual([sum(dungannon, 'Protestant'), sum(dungannon, 'Catholic')], [350, 304]);
  assert.equal(sum(['Creggan'], 'Families'), 977);
});
