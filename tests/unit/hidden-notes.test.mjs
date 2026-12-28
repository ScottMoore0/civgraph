// @ts-check
// Phelim Birch asked on 28 December 2026 that notes on corrections and changes be hidden, and that every map
// have its text in their document alone. The whole of such a note stays on our own record (`noteInFull`),
// which nothing public carries; what a visitor still needs of it (what a map leaves out, how it was drawn,
// what a licence asks for) stays in `changeNote`.
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { publicValue } from '@civgraph/core/internal-notes.mjs';
import { withoutInternalNotes } from '../../scripts/lib/map-licence.mjs';
import { documentDescription, soleMapRows } from '../../scripts/lib/document-descriptions.mjs';

const read = (/** @type {string} */ path) => JSON.parse(readFileSync(path, 'utf8'));
/** @typedef {{ id: string, description?: string, descriptionBy?: string, changeNote?: string, noteInFull?: string }} Rec */
/** @type {Rec[]} */
const maps = read('data/database/maps.json').maps;
const kept = maps.filter((m) => m.noteInFull);
/** The start of a sentence about a correction, a change of names or a change between two editions. */
const CORRECTION = /(?:^|\. )(?:Corrected \d|No (?:DED|CED|district|ward)s? changed|The map keeps the names)|were exchanged\b|\(before: /;
/** The two that a licence needs: what was changed in Paddy Matthews's own map (CC BY 4.0). */
const LICENCE = ['eds-munster-1911', 'eds-munster-1926'];

test('the correction and change notes are on our own record in full, and in nothing public', () => {
  assert.ok(kept.length >= 249, `notes kept: ${kept.length}`);
  assert.ok(kept.filter((m) => CORRECTION.test(String(m.noteInFull))).length > 50);
  for (const m of maps) if (!LICENCE.includes(m.id)) assert.doesNotMatch(String(m.changeNote || ''), CORRECTION, m.id);
  for (const m of kept) {
    assert.equal('noteInFull' in publicValue(m), false, m.id);
    assert.equal('noteInFull' in withoutInternalNotes(m), false, m.id);
  }
  // What the built files say: the catalogue, the lists of changes between editions, the agent's index.
  for (const file of ['data/catalogue/catalogue.json', 'data/catalogue/map-about.json', 'data/timeline-changes/manifest.json', 'data/timeline-changes/index.json', 'site/agent/maps-index.json', 'render/metadata/maps-test.json']) {
    assert.ok(existsSync(file), file);
    const text = readFileSync(file, 'utf8');
    assert.equal(text.includes('noteInFull'), false, file);
    assert.doesNotMatch(text, /Corrected \d{1,2} (?:Nov|Dec) 2026 (?:from|\(Phelim)|were exchanged\./, file);
  }
});

test('the list of changes between two editions says what the later map says, and no more', () => {
  const byId = new Map(maps.map((m) => [m.id, m]));
  for (const p of read('data/timeline-changes/manifest.json').pairs) assert.equal(p.changeNote, byId.get(p.toMapId)?.changeNote?.slice(0, 400) || undefined, p.id);
});

test("a map with a text in Phelim Birch's document has that text alone as its description", () => {
  const descriptions = read('data/catalogue/descriptions.json');
  const rows = soleMapRows(read('data/catalogue/catalogue.source.json').series);
  let n = 0;
  for (const m of maps) {
    const wanted = m.description ? documentDescription(m, descriptions, rows) : null;
    if (!wanted) continue;
    n += 1;
    assert.equal(m.description, wanted.description, m.id);
  }
  assert.ok(n > 60, `compared ${n}`);
  assert.doesNotMatch(readFileSync('data/database/maps.json', 'utf8') + readFileSync('render/metadata/maps-test.json', 'utf8'), /Modified version of the/);
  const own = { id: 'x', description: 'Older words.' };
  assert.deepEqual(documentDescription(own, { author: 'A', maps: { x: { text: ['His words.', 'Page: https://example.org/'] } } }), { description: 'His words.', descriptionBy: 'A' });
  assert.equal(documentDescription({ ...own, descriptionBy: 'Somebody else' }, { author: 'A', maps: { x: { text: ['His words.'] } } }), null);
  assert.equal(documentDescription(own, { maps: {} }), null);
});
