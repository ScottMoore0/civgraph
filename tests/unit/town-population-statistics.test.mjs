// Population of towns in Ulster, 1851 to 1891 (data/database/data-entries/history-towns.json), read by eye from the street directories
// that repeat the censuses (owner, 23 Dec 2026, stream w64-directories).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/map/census-overlay.mjs';
import { REPO_ROOT } from '@civgraph/config/node';

const read = (/** @type {string} */ file) => readFileSync(path.join(REPO_ROOT, file), 'utf8');
/** @type {Array<{ id: string, csv: string, year: number, valueColumn: string, tableColumns: string[], legendNote: string }>} */
const entries = JSON.parse(read('data/database/data-entries/history-towns.json')).dataEntries;
const { header, rows } = parseCsv(read(entries[0].csv));

test('five censuses, each naming columns the CSV has, with no note (the owner removed it, 24 Dec 2026, item 42)', () => {
  assert.deepEqual(entries.map((e) => e.year), [1851, 1861, 1871, 1881, 1891]);
  for (const entry of entries) {
    for (const column of [entry.valueColumn, ...entry.tableColumns]) assert.ok(header.includes(column), `${entry.id}: no column ${column}`);
    assert.equal(entry.legendNote, undefined, entry.id);
    assert.ok(rows.filter((r) => r[entry.valueColumn] && r.Settlement).length >= 25, entry.id);
  }
});

test('a town is drawn once; Lurgan and Portadown, which the 2015 map draws as Craigavon, are in the table only', () => {
  const drawn = rows.filter((r) => r.Settlement).map((r) => r.Settlement);
  assert.equal(new Set(drawn).size, drawn.length);
  assert.deepEqual(rows.filter((r) => !r.Settlement).map((r) => r.Town), ['Lurgan', 'Portadown']);
});

test('a figure is given only where every directory agrees, and it is the one they print', () => {
  for (const row of rows) for (const { year } of entries) {
    const printed = row[`Printed_${year}`];
    const figure = row[`Population_${year}`];
    if (!figure) continue;
    assert.ok(!printed.includes(');'), `${row.Town} ${year}: ${printed}`);
    assert.equal(printed.split(' ')[0].replace(/,/g, ''), figure, `${row.Town} ${year}`);
  }
  const ballybay = rows.find((r) => r.Town === 'Ballybay');
  assert.equal(ballybay?.Population_1881, '', 'printed for 1871 and again for 1881: which census it is cannot be told');
});
