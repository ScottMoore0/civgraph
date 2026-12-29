// Facts of a map's record that its Details page keeps beside its description (owner, 26 Dec 2026).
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

test('Electoral Divisions 1926: what was changed in Paddy Matthews\'s map, after its licence', () => {
  const { changesMade, noteInFull } = /** @type {{ changesMade: { area?: string, from: string[], to: string }[], noteInFull: string }} */ (maps.find((m) => m.id === 'eds-1926'));
  for (const c of changesMade) for (const name of [...(c.area ? [c.area] : []), ...c.from, c.to]) assert.ok(noteInFull.includes(name), name);
  assert.equal(text(detailRowsHtml({ licence: [{ name: 'CC BY 4.0' }] }, '', about['eds-1926'])),
    'Licence CC BY 4.0 Changes made Castle, Kilmantin, Abbey → Wicklow Urban; Clonskeagh: Rathmines and Rathgar East → Donnybrook; Conyngham Road: Arran Quay → New Kilmainham; Roebuck: Dundrum → Pembroke East');
});

test('the other electoral division maps: what was changed is in our own notes on them, and is said', () => {
  const notes = maps.filter((m) => about[m.id] && /which had been on each other's wards, were exchanged/.test(String(m.noteInFull)));
  assert.equal(notes.length, 25);
  for (const m of notes) {
    const changes = /** @type {import('@civgraph/map/catalogue/catalogue-types.d.ts').CatalogueMapChange[]} */ (m.changesMade);
    assert.deepEqual(about[m.id].changesMade, changes, m.id);
    const names = changes.flatMap((c) => ('wardNames' in c ? [c.wardNames[0], c.wardNames[1].slice(-5)] : 'redrawn' in c ? c.redrawn : [...(c.area || '').split(', '), ...c.from, c.to]));
    // The 1911 map's Ulster is the 1912 map's, so its Belfast wards were drawn again there.
    const note = m.id === 'eds-1911' ? `${m.noteInFull} ${notes.find((n) => n.id === 'eds-1912')?.noteInFull}` : String(m.noteInFull);
    for (const name of names) assert.ok(note.includes(name), `${m.id}: ${name}`);
  }
  const row = (/** @type {string} */ id) => text(detailRowsHtml({}, '', about[id]));
  assert.equal(row('eds-roi-1931'), 'Changes made Ward names: Dún Laoghaire No. 2 ↔ Dún Laoghaire No. 3');
  assert.equal(row('eds-1912'), 'Changes made Ward names: Kingstown No. 2 ↔ Kingstown No. 3; Redrawn: Duncairn, Kilwaughter, Larne, Victoria');
  assert.equal(row('eds-1911'), 'Changes made Ulster: Paddy Matthews → Phelim Birch; Cuilcagh, Gortahurk, Killinagh, Esky: Phelim Birch → Paddy Matthews; Ward names: Kingstown No. 2 ↔ Kingstown No. 3; Redrawn: Duncairn, Kilwaughter, Larne, Victoria');
});

test('a map with neither fact has neither row', () => {
  assert.equal(detailRowsHtml({}, ''), '');
});
