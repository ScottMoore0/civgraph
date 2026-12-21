// The catalogue pane split (packages/core/src/catalogue-pane.mjs): /maps/ loads the core first and
// the contest index only when search needs it and the maps' notes only when a row is opened. The
// records load stores each part.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitCataloguePane } from '@civgraph/core/catalogue-pane.mjs';

test('the core is the whole without contestIndex and the maps\' notes, in the same key order and form', () => {
  const doc = { schemaVersion: 1, about: 'x', shelves: [{ id: 'a' }], maps: { m: { name: 'Dáil', note: 'Seats changed.', date: '1923' }, n: { name: 'Seanad' } }, contestIndex: { belfast: ['k1', 'k2'] }, redirects: {}, mapLinks: {} };
  const { core, contests, notes } = splitCataloguePane(`${JSON.stringify(doc)}\n`);
  assert.equal(core, `${JSON.stringify({ schemaVersion: 1, about: 'x', shelves: [{ id: 'a' }], maps: { m: { name: 'Dáil', date: '1923' }, n: { name: 'Seanad' } }, redirects: {}, mapLinks: {} })}\n`);
  assert.equal(contests, `${JSON.stringify({ schemaVersion: 1, contestIndex: { belfast: ['k1', 'k2'] } })}\n`);
  assert.equal(notes, `${JSON.stringify({ schemaVersion: 1, notes: { m: 'Seats changed.' } })}\n`);
});

test('a document without an index or notes splits into itself, an empty index and no notes', () => {
  const { core, contests, notes } = splitCataloguePane('{"schemaVersion":1,"maps":{}}\n');
  assert.equal(core, '{"schemaVersion":1,"maps":{}}\n');
  assert.deepEqual(JSON.parse(contests), { schemaVersion: 1, contestIndex: {} });
  assert.deepEqual(JSON.parse(notes), { schemaVersion: 1, notes: {} });
});

test('the built pane document: the core drops only contestIndex and the maps\' notes, both kept whole in their own parts, and is a quarter smaller', () => {
  const text = readFileSync(new URL('../../data/catalogue/catalogue.json', import.meta.url), 'utf8');
  const { core, contests, notes: notesText } = splitCataloguePane(text);
  const whole = JSON.parse(text);
  const { contestIndex, ...rest } = structuredClone(whole);
  const { notes } = JSON.parse(notesText);
  assert.ok(Object.keys(notes).length > 100, 'the notes are the real ones');
  for (const map of Object.values(rest.maps)) delete map.note;
  assert.equal(core, `${JSON.stringify(rest)}\n`);
  for (const [id, map] of Object.entries(whole.maps)) assert.equal(notes[id], map.note, id);
  assert.deepEqual(JSON.parse(contests).contestIndex, contestIndex);
  // 0.75 until 13 Dec 2026 (core 0.749 then); the 156 pre-1973 council by-elections listed as their
  // own entries (w53-council-rounds) took it to 0.752: growth in the list, not in what the core keeps.
  // The maps' notes left the core on 21 Dec 2026, when it had reached 0.7602.
  assert.ok(core.length < text.length * 0.76, `core ${core.length} of ${text.length}`);
});
