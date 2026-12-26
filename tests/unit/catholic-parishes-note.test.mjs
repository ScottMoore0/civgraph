// The note on the National Library's Catholic parishes (owner, 25 Dec 2026: "I approve"): on that map
// and its catalogue row, in his words, and on no other map or statistic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const NOTE = 'Parish boundaries are approximate.';
const read = (/** @type {string} */ file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));

test('Catholic parishes: the approved note is on the map and its catalogue row, and nowhere else', () => {
  /** @type {{ id: string, dataNote?: string }[]} */
  const maps = read('data/database/maps.json').maps;
  assert.deepEqual(maps.filter((m) => JSON.stringify(m).includes(NOTE)).map((m) => [m.id, m.dataNote]), [['catholic-parishes', NOTE]]);
  /** @type {Record<string, { note?: string }>} */
  const rows = read('data/catalogue/catalogue.json').maps;
  assert.deepEqual(Object.entries(rows).filter(([, r]) => JSON.stringify(r).includes(NOTE)).map(([id, r]) => [id, r.note]), [['catholic-parishes', NOTE]]);
  const parts = new URL('../../data/database/data-entries/', import.meta.url);
  for (const file of readdirSync(parts)) assert.ok(!readFileSync(new URL(file, parts), 'utf8').includes(NOTE), file);
});
