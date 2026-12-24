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
  // Owner, 24 Dec 2026 (the structured-labels table, 56-58): his sentence, and only that the figure is of electors on the list.
  assert.equal(line?.text.startsWith('Certificates lasted eight years, so people who had died or moved stayed on the list. '), true);
  assert.deepEqual(line?.figures, [`On the list: ${number(Number(line?.text.match(/On the list: ([\d,]+)/)?.[1].replace(/,/g, '')))}`]);
  assert.match(String(line?.text), /Hoppen.*pp\. 5–7\)$/);
  assert.doesNotMatch(String(line?.text), /\{\w+\}|Real electors/);
});

test('a contest in a year he gives both numbers for has them too, and only that contest', () => {
  assert.deepEqual(note({ constituency: 'Dundalk', date: '1841-06-29' })?.figures, ['On the list: 559', 'Real electors: about 300']);
  assert.match(String(note({ constituency: 'Clonmel', date: '1837-07-24' })?.text), /On the list: 795\. Real electors: about 526\. \(/);
  // Belfast's figures are for 1840; its contest of 1841 says only that its electorate is of electors on the list.
  assert.deepEqual(note({ constituency: 'Belfast', electorate: 6512 })?.figures, ['On the list: 6,512']);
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
