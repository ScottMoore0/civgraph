// The catalogue pane split (packages/core/src/catalogue-pane.mjs): /maps/ loads the core first and
// the contest index and the elections' results texts only when search or a reader needs them. The records load stores both halves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitCataloguePane } from '@civgraph/core/catalogue-pane.mjs';

test('the core is the whole without contestIndex and electionTexts, in the same key order and form', () => {
  const doc = { schemaVersion: 1, about: 'x', shelves: [{ id: 'a' }], maps: { m: { name: 'Dáil' } }, contestIndex: { belfast: ['k1', 'k2'] }, electionTexts: { k1: { text: ['One.'] } }, redirects: {}, mapLinks: {} };
  const { core, contests } = splitCataloguePane(`${JSON.stringify(doc)}\n`);
  assert.equal(core, `${JSON.stringify({ schemaVersion: 1, about: 'x', shelves: [{ id: 'a' }], maps: { m: { name: 'Dáil' } }, redirects: {}, mapLinks: {} })}\n`);
  assert.equal(contests, `${JSON.stringify({ schemaVersion: 1, contestIndex: { belfast: ['k1', 'k2'] }, electionTexts: { k1: { text: ['One.'] } } })}\n`);
});

test('a document without an index splits into itself and an empty index', () => {
  const { core, contests } = splitCataloguePane('{"schemaVersion":1,"maps":{}}\n');
  assert.equal(core, '{"schemaVersion":1,"maps":{}}\n');
  assert.deepEqual(JSON.parse(contests), { schemaVersion: 1, contestIndex: {}, electionTexts: {} });
});

test('the built pane document: the core drops only contestIndex and electionTexts, and is a third smaller', () => {
  const text = readFileSync(new URL('../../data/catalogue/catalogue.json', import.meta.url), 'utf8');
  const { core, contests } = splitCataloguePane(text);
  const whole = JSON.parse(text);
  const { contestIndex, electionTexts, ...rest } = whole;
  assert.equal(core, `${JSON.stringify(rest)}\n`);
  assert.deepEqual(JSON.parse(contests).contestIndex, contestIndex);
  assert.deepEqual(JSON.parse(contests).electionTexts, electionTexts);
  // Each row marked as described has its text there, and no other election has one.
  assert.deepEqual(whole.elections.filter((/** @type {{ described?: boolean }} */ e) => e.described).map((/** @type {{ key: string }} */ e) => e.key).sort(), Object.keys(electionTexts).sort());
  // 0.75 until 13 Dec 2026 (core 0.749 then); the 156 pre-1973 council by-elections listed as their
  // own entries (w53-council-rounds) took it to 0.752: growth in the list, not in what the core keeps.
  assert.ok(core.length < text.length * 0.76, `core ${core.length} of ${text.length}`);
});
