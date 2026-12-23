/**
 * The 1901 return of local government electors on the map (w62-1901-cork): the owner signed off
 * maps 1-9 and left out 10 and 11, county councillors and electors per county councillor, "which
 * add little" (23 Dec 2026, item 1a). The number of county councillors still shows when a county
 * electoral division is clicked.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (/** @type {string} */ file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const NINE = [
  'ireland-1901-electors-per-100-people-ded', 'ireland-1901-local-government-electors-ded', 'ireland-1901-rateable-valuation-ded',
  'ireland-1901-valuation-per-elector-ded', 'ireland-1901-district-councillors-ded', 'ireland-1901-poor-law-guardians-ded',
  'ireland-1901-local-government-electors-ced', 'ireland-1901-rateable-valuation-ced', 'ireland-1901-valuation-per-elector-ced',
];
const LEFT_OUT = ['ireland-1901-county-councillors-ced', 'ireland-1901-electors-per-county-councillor-ced'];

test('the nine 1901 maps are signed off in the owner\'s words, and 10 and 11 are not on the site', () => {
  const source = read('data/catalogue/catalogue.source.json');
  for (const id of NINE) {
    const sign = source.signedOff.find((/** @type {{ id: string }} */ s) => s.id === id);
    assert.ok(sign, id);
    assert.equal(sign.date, '2026-12-23');
    assert.match(sign.by, /item 1a: "1901 maps: sign off 1–9 and leave out 10 and 11/);
  }
  const entries = read('data/database/data-entries.json').dataEntries.map((/** @type {{ id: string }} */ e) => e.id);
  const catalogue = read('data/catalogue/catalogue.json');
  for (const id of LEFT_OUT) {
    assert.ok(!entries.includes(id), id);
    assert.equal(catalogue.maps[id], undefined, id);
    assert.ok(!source.signedOff.some((/** @type {{ id: string }} */ s) => s.id === id), `no sign-off for ${id}`);
  }
  for (const id of NINE) assert.ok(catalogue.maps[id], id);
  const words = JSON.stringify(source);
  assert.doesNotMatch(words, /county-councillors-1901|electors-per-county-councillor-1901/, 'their rows and cards are gone');
});

test('a county electoral division clicked on the three 1901 maps still gives its county councillors', () => {
  const entries = read('data/database/data-entries.json').dataEntries;
  for (const id of NINE.filter((i) => i.endsWith('-ced'))) {
    const entry = entries.find((/** @type {{ id: string }} */ e) => e.id === id);
    assert.ok(entry.tableColumns.includes('County_councillors'), id);
    assert.ok(entry.tableColumns.includes('Electors_per_councillor'), id);
  }
});
