// Population of towns in Ulster, 1851 to 1891 (data/database/data-entries/history-towns.json), read twice from the page images
// of the census county books (w69-fill-gaps, 26 Dec 2026), in place of the street directories' copies of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_ROOT } from '@civgraph/config/node';

const read = (/** @type {string} */ file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
/** @type {Array<{ id: string, csv: string, year: number, valueColumn: string, tableColumns: string[], legendNote: string, table: string, noteFields: string[][] }>} */
const entries = JSON.parse(read('data/database/data-entries/history-towns.json')).dataEntries;
const { header, rows } = parseCsv(read(entries[0].csv));

test('five censuses, each naming columns the CSV has, with the year of the outlines and no sentence (the owner removed it, 24 Dec 2026, item 42)', () => {
  assert.deepEqual(entries.map((e) => e.year), [1851, 1861, 1871, 1881, 1891]);
  for (const entry of entries) {
    for (const column of [entry.valueColumn, ...entry.tableColumns]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
    assert.equal(entry.legendNote, undefined, entry.id);
    assert.deepEqual(entry.noteFields, [['boundaries', '2015']], entry.id);
    // Warrenpoint's 1851 figure is the 1851 book's; every other is the 1891 book's.
    assert.equal(entry.table, entry.year === 1851 ? '1851 townland table; 1891 townland table' : '1891 townland table');
    assert.ok(rows.filter((r) => r[entry.valueColumn] && r.Settlement).length >= 25, entry.id);
  }
});

test('a town is drawn once; Lurgan and Portadown, which the 2015 map draws as Craigavon, are in the table only', () => {
  const drawn = rows.filter((r) => r.Settlement).map((r) => r.Settlement);
  assert.equal(new Set(drawn).size, drawn.length);
  assert.deepEqual(rows.filter((r) => !r.Settlement).map((r) => r.Town), ['Lurgan', 'Portadown']);
});

test('a figure is the sum of the lines the county books print, and only Desertmartin of 1881 and 1891 is blank', () => {
  const blank = [];
  for (const row of rows) for (const { year } of entries) {
    const lines = row[`Printed_${year}`].split(' + ').filter(Boolean).map((n) => Number(n.replace(/,/g, '')));
    if (!lines.length) blank.push(`${row.Town} ${year}`);
    assert.equal(row[`Population_${year}`], lines.length ? String(lines.reduce((a, b) => a + b, 0)) : '', `${row.Town} ${year}`);
  }
  assert.deepEqual(blank, ['Desertmartin 1881', 'Desertmartin 1891']);
});

test('the whole towns Table V of the county books prints', () => {
  const of = (/** @type {string} */ town) => { const row = rows.find((r) => r.Town === town); return [row?.Population_1881, row?.Population_1891]; };
  assert.deepEqual(of('Londonderry'), ['29162', '33200']);
  assert.deepEqual(of('Ballymena'), ['8883', '8655']);
  assert.deepEqual(of('Strabane'), ['5367', '5013']);
  assert.deepEqual(of('Enniskillen'), ['5712', '5570']);
});
