// Notes written from the owner's approved patterns (packages/core/src/owner-notes.mjs; owner, 24 Dec 2026:
// "I approve the patterns and tables."). Every one of the 45 notes he saw comes out character for character from
// the register's parts, the approved words and the census tables; the census table's facts are read, not typed.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { censusTableFacts, composeNote, fillPattern, listWords, patternKey, resolvePart } from '@civgraph/core/owner-notes.mjs';
import { approvedPatterns } from '@civgraph/core/owner-wording.mjs';
import { keyedEnglish, tableOfEntry } from '../../scripts/lib/owner-note-sources.mjs';

const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const register = JSON.parse(readFileSync(new URL('../../data/owner-wording.json', import.meta.url), 'utf8'));
const seen = JSON.parse(readFileSync(new URL('../fixtures/owner-notes/approved-notes.json', import.meta.url), 'utf8'));
const keyed = keyedEnglish(ROOT);
const entries = new Map(readdirSync(new URL('../../data/database/data-entries/', import.meta.url)).filter((f) => f.endsWith('.json'))
  .flatMap((f) => JSON.parse(readFileSync(new URL(`../../data/database/data-entries/${f}`, import.meta.url), 'utf8')).dataEntries.map((e) => [e.id, e])));

// The sentences of 28, 36 and 37 that are not patterns: they became the maps' labels (structured-labels table, 24 Dec 2026).
const MOVED = ['The census calls them Protestant Episcopalians. ', 'Covers married women who gave their years of marriage. ', 'As a share of all children born to married women. '];

test('lists, blanks and a missing fact', () => {
  assert.equal(listWords(['Bray']), 'Bray');
  assert.equal(listWords(['Bray', 'Dundalk']), 'Bray and Dundalk');
  assert.equal(listWords(['Bray', 'Dundalk', 'Wexford']), 'Bray, Dundalk and Wexford');
  assert.equal(fillPattern('Includes {jobs}.', { jobs: 'farm labourers' }), 'Includes farm labourers.');
  assert.equal(fillPattern('{towns} have one figure each.', { towns: [] }), null);
  assert.equal(patternKey('D.tail'), 'notes.pattern.d_tail');
});

test("a census table's facts: shared rows, rows no map draws, areas from the map, the year", () => {
  const row = (geography, district, extra = {}) => ({ fid_leinster: '1', Geography: geography, District: district, Population_1966: '1', Population_1971: '1', Area_from: 'Census', ...extra });
  const facts = censusTableFacts([
    row('Bray Nos 1 to 3 together', 'Bray Urban District'), row('Bray Nos 1 to 3 together', 'Bray Urban District'),
    row('Waterford No 3 Urban and added areas', 'Waterford City'), row('Waterford No 3 Urban and added areas', 'Waterford City'),
    row('Parts of Faithlegg together', 'Waterford City'), row('Parts of Faithlegg together', 'Waterford City'),
    row('Rathcooney', 'Cork Rural District'), row('Rathcooney', 'Cork Rural District'), // one division, drawn in two parts
    row('Area added from Wexford Rural', 'Wexford Urban District', { fid_leinster: '' }),
    row('Arran Quay A', 'Dublin City', { Area_from: 'Map' }),
  ]);
  assert.deepEqual(facts, { year: 1971, measured: ['Dublin City'], shared: ['Bray'], sharedAdded: ['Waterford City'], tableOnly: ['Wexford'] });
  assert.deepEqual(resolvePart({ pattern: 'D', from: 'table' }, facts), { pattern: 'D.tail', facts: { towns: ['Bray'], tail: ['Waterford City'] } });
  assert.deepEqual(resolvePart({ pattern: 'E', from: 'table' }, facts), { pattern: 'E.one', facts: { towns: ['Wexford'] } });
  assert.equal(resolvePart({ pattern: 'B', from: 'table' }, { ...facts, measured: [] }), null);
});

test('every pattern in use is approved as it stands, with his words and day', () => {
  const { approved, refusals } = approvedPatterns(register, (id) => keyed.get(patternKey(id)) ?? null);
  assert.deepEqual(refusals, []);
  assert.equal(approved.size, 24);
  // Four patterns for names and values from a source hold their own words; he approved them on 28 December.
  const OWN = { spokesperson: '{party} {post} on {subject}', 'ni-leader': 'Leader in Northern Ireland, {party}', 'council-post': '{post} of {council}', passage: '{area} | {proposed} | {page} | {passage}' };
  assert.deepEqual(Object.fromEntries(register.patterns.filter((p) => p.words).map((p) => [p.id, p.approved.text])), OWN);
  for (const p of register.patterns) {
    if (!p.words) assert.deepEqual([p.approved.on, p.approved.words], ['2026-12-24', 'I approve the patterns and tables.'], p.id);
    else {
      assert.equal(p.approved.on, '2026-12-28', p.id);
      assert.match(p.approved.words, /^I approve \(Scott, in the app, 28 Dec 2026, to: "Wording for the second update\. Four patterns, 46 labels and "Shared with"/, p.id);
    }
  }
});

test('the 45 notes the owner saw come out character for character', () => {
  const { approved } = approvedPatterns(register, (id) => keyed.get(patternKey(id)) ?? null);
  const items = new Map(register.items.map((i) => [i.id, i]));
  let checked = 0;
  for (const [n, note] of Object.entries(seen.notes)) {
    const want = MOVED.reduce((text, s) => text.replace(s, ''), note.text);
    for (const id of note.ids) {
      const item = items.get(id);
      assert.equal(item?.status, 'generated', `${n} ${id}`);
      for (const place of item.at) {
        const [, entryId] = place.split(':');
        const table = place.startsWith('data-entry:') ? tableOfEntry(ROOT, entries.get(entryId)) : null;
        const { text, used, problems } = composeNote(item.parts, (p) => approved.get(p) ?? null, table);
        assert.deepEqual(problems, [], `${n} ${id}`);
        assert.equal(text, want, `${n} ${id} at ${place}`);
        assert.deepEqual(used.map((p) => p.split('.')[0]), note.patterns, `${n} ${id}`);
        checked += 1;
      }
    }
  }
  assert.ok(checked >= 56, String(checked));
});

test('every place holds its note (scripts/build/owner-notes.mjs --check)', () => {
  const out = execFileSync(process.execPath, ['scripts/build/owner-notes.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(out, /hold their note/);
});
