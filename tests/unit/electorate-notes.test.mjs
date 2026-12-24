// The note on the electorates of 1833-49 (packages/core/src/electorate-notes.mjs).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { electorateNote } from '@civgraph/core/electorate-notes.mjs';

const doc = JSON.parse(readFileSync(new URL('../../data/elections/electorate-notes.json', import.meta.url), 'utf8'));
const COMMONS = 'house-of-commons-of-the-united-kingdom';
const number = (/** @type {number} */ n) => n.toLocaleString('en-GB');
const note = (/** @type {Partial<{ bodySlug: string, date: string, constituency: string, electorate: unknown }>} */ c) => electorateNote(doc, { bodySlug: COMMONS, date: '1841-06-29', constituency: 'Mallow', electorate: 232, ...c }, number);

test('a contest of 1833-49 with an electorate carries the note, with its source', () => {
  const line = note({});
  assert.equal(line?.label, 'Electorate');
  assert.equal(line?.note, 'ireland-1833-49');
  assert.match(String(line?.text), /eight years/);
  assert.match(String(line?.text), /Hoppen.*pp\. 5–7\)$/);
  assert.doesNotMatch(String(line?.text), /\{\w+\}|Hoppen gives/);
});

test('a constituency he gives both numbers for has them too', () => {
  assert.match(String(note({ constituency: 'Belfast' })?.text), /For 1840, Hoppen gives 6,000 electors on the list here and about 1,900 real ones\./);
  assert.equal(doc.notes[0].places.length, 11);
  for (const p of doc.notes[0].places) assert.ok(p.real < p.nominal, p.constituency);
});

test('no note outside the period or the body, or without an electorate', () => {
  assert.equal(note({ date: '1832-12-12' }), null);
  assert.equal(note({ date: '1850-07-29' }), null);
  assert.equal(note({ date: '1852-07-07' }), null);
  assert.equal(note({ bodySlug: 'dail-eireann' }), null);
  assert.equal(note({ electorate: null }), null);
});
