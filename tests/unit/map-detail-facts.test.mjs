// Facts of a map's record that its Details page keeps beside its description (owner, 26 Dec 2026).
// "Changes made" was removed from the Details pages at Phelim Birch's request (owner approved, 29 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detailRowsHtml } from '@civgraph/map/catalogue/view-maps.js';

const read = (/** @type {string} */ path) => JSON.parse(readFileSync(path, 'utf8'));
/** @type {Array<{ id: string, dataNote?: string, unlocated?: { n: number, of: number }, changesMade?: import('@civgraph/map/catalogue/catalogue-types.d.ts').CatalogueMapChange[], changeNote?: string, noteInFull?: string }>} */
const maps = read('data/database/maps.json').maps;
const about = read('data/catalogue/map-about.json').maps;
const catalogue = read('data/catalogue/catalogue.json').maps;
const text = (/** @type {string} */ html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('Surface Defects: how many have no location, as the record and the map\'s own count have it', () => {
  const held = maps.filter((m) => m.unlocated);
  assert.deepEqual(held.map((m) => Number(m.id.slice(-4))).sort(), [2008, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017]);
  for (const m of held) {
    const { n, of } = /** @type {{ n: number, of: number }} */ (m.unlocated);
    assert.match(String(m.dataNote), new RegExp(`^${n.toLocaleString('en-GB')} of the ${of.toLocaleString('en-GB')} defects `), m.id);
    assert.equal(catalogue[m.id].features, of, m.id);
    assert.equal(text(detailRowsHtml({}, '', about[m.id])), `Surface Defects without a location ${n.toLocaleString('en-GB')} of ${of.toLocaleString('en-GB')}`);
  }
});

test('Changes made is no longer shown on any Details page or carried in map-about', () => {
  assert.equal(Object.values(about).filter((a) => a && 'changesMade' in a).length, 0, 'map-about has no changesMade facts');
  const licence = { licence: [{ name: 'CC BY 4.0' }] };
  assert.equal(text(detailRowsHtml(licence, '', about['eds-1926'])), 'Licence CC BY 4.0');
  // Even if an old page passes the fact, the row is not drawn.
  assert.equal(text(detailRowsHtml(licence, '', { ...about['eds-1926'], changesMade: [{ redrawn: ['Victoria'] }] })), 'Licence CC BY 4.0');
  for (const m of maps.filter((x) => x.changesMade)) assert.equal(text(detailRowsHtml(licence, '', about[m.id] || {})), 'Licence CC BY 4.0', m.id);
});

test('a map with neither fact has neither row', () => {
  assert.equal(detailRowsHtml({}, ''), '');
});
