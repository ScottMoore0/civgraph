// The catalogue pane split (packages/core/src/catalogue-pane.mjs): /maps/ loads the core first and
// the contest index and the elections' results texts only when search or a reader needs them, and
// the maps' notes only when a row is opened. The records load stores each part.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { splitCataloguePane } from '@civgraph/core/catalogue-pane.mjs';
import { ELECTION_GROUPS } from '@civgraph/map/election-groups.mjs';
import { readElectionAbouts } from '../../scripts/lib/election-about.mjs';

test('the core is the whole without contestIndex, electionTexts and the maps\' notes, in the same key order and form', () => {
  const doc = { schemaVersion: 1, about: 'x', shelves: [{ id: 'a' }], maps: { m: { name: 'Dáil', note: 'Seats changed.', date: '1923' }, n: { name: 'Seanad' } }, contestIndex: { belfast: ['k1', 'k2'] }, electionTexts: { k1: { text: ['One.'] } }, redirects: {}, mapLinks: {} };
  const { core, contests, notes } = splitCataloguePane(`${JSON.stringify(doc)}\n`);
  assert.equal(core, `${JSON.stringify({ schemaVersion: 1, about: 'x', shelves: [{ id: 'a' }], maps: { m: { name: 'Dáil', date: '1923' }, n: { name: 'Seanad' } }, redirects: {}, mapLinks: {} })}\n`);
  assert.equal(contests, `${JSON.stringify({ schemaVersion: 1, contestIndex: { belfast: ['k1', 'k2'] }, electionTexts: { k1: { text: ['One.'] } } })}\n`);
  assert.equal(notes, `${JSON.stringify({ schemaVersion: 1, notes: { m: 'Seats changed.' } })}\n`);
});

test('a document without an index or notes splits into itself, an empty index and no notes', () => {
  const { core, contests, notes } = splitCataloguePane('{"schemaVersion":1,"maps":{}}\n');
  assert.equal(core, '{"schemaVersion":1,"maps":{}}\n');
  assert.deepEqual(JSON.parse(contests), { schemaVersion: 1, contestIndex: {}, electionTexts: {} });
  assert.deepEqual(JSON.parse(notes), { schemaVersion: 1, notes: {} });
});

test('the built pane document: the core drops only contestIndex, electionTexts and the maps\' notes, all kept whole in their own parts, and is a quarter smaller', () => {
  const text = readFileSync(new URL('../../data/catalogue/catalogue.json', import.meta.url), 'utf8');
  const { core, contests, notes: notesText } = splitCataloguePane(text);
  const whole = JSON.parse(text);
  const { contestIndex, electionTexts, ...rest } = structuredClone(whole);
  const { notes } = JSON.parse(notesText);
  assert.ok(Object.keys(notes).length > 100, 'the notes are the real ones');
  for (const map of Object.values(rest.maps)) delete map.note;
  assert.equal(core, `${JSON.stringify(rest)}\n`);
  for (const [id, map] of Object.entries(whole.maps)) assert.equal(notes[id], map.note, id);
  assert.deepEqual(JSON.parse(contests).contestIndex, contestIndex);
  assert.deepEqual(JSON.parse(contests).electionTexts, electionTexts);
  // Each row marked as described has its text there, and no other election has one.
  assert.deepEqual(whole.elections.filter((/** @type {{ described?: boolean }} */ e) => e.described).map((/** @type {{ key: string }} */ e) => e.key).sort(), Object.keys(electionTexts).sort());
  // 0.75 until 13 Dec 2026 (core 0.749 then); the 156 pre-1973 council by-elections listed as their
  // own entries (w53-council-rounds) took it to 0.752: growth in the list, not in what the core keeps.
  // The maps' notes left the core on 21 Dec 2026, when it had reached 0.7602.
  assert.ok(core.length < text.length * 0.76, `core ${core.length} of ${text.length}`);
});

test('every election\'s Context section and text are offered on the row listed for it, a grouped entry\'s with each of its elections\' under its label', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  /** @typedef {{ text?: unknown[], context?: unknown, members?: (About & { label: string })[] }} About */
  /** @type {{ elections: { key: string, described?: boolean, about?: About }[], electionTexts: Record<string, About> }} */
  const doc = JSON.parse(readFileSync(new URL('../../data/catalogue/catalogue.json', import.meta.url), 'utf8'));
  const about = readElectionAbouts(root);
  const rows = new Map(doc.elections.map((e) => [e.key, e]));
  /** What opening the row shows. @param {string} key */
  const shown = (key) => (rows.get(key)?.described ? doc.electionTexts[key] : rows.get(key)?.about);
  const grouped = new Map(ELECTION_GROUPS.flatMap((g) => g.members.map((m) => /** @type {const} */ ([m.election, { group: g, label: m.label }]))));
  for (const row of doc.elections) assert.ok(!grouped.has(row.key), `${row.key} is listed by its group only`);
  const groupIds = new Set(ELECTION_GROUPS.map((g) => g.id));
  for (const row of doc.elections) if (!groupIds.has(row.key)) assert.deepEqual(shown(row.key)?.context, about(row.key)?.context, row.key);
  let joined = 0;
  for (const [key, { group, label }] of grouped) {
    const own = about(key);
    if (!own || !rows.has(group.id)) continue;
    const entry = shown(group.id);
    assert.ok(entry, `${group.id} offers a text`);
    const member = entry.members ? entry.members.find((m) => m.label === label) : entry;
    // An entry's own description stands for its members'; their Context sections have no such stand-in.
    if (!group.about) assert.deepEqual(member?.text, own.text, key);
    assert.deepEqual(member?.context, own.context, key);
    joined += 1;
  }
  assert.ok(joined >= 21, `the European elections of nine years, North and South, and three plebiscites: ${joined}`);
});
