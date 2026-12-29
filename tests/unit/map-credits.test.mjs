// Every shown map names who it is from and what it was made from (scripts/check/rules/map-credits.mjs;
// owner, 25 Dec 2026); the maps that do not yet are a list that only shrinks.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { mapSourcesHtml } from '@civgraph/map/catalogue/view-maps.js';
import { creditProblems, isShown, missingCredit } from '../../scripts/check/rules/map-credits.mjs';

/** The maps with no source on 25 Dec 2026. Lower it as maps leave the list; never raise it. */
const CEILING = 2;

/** @param {string} rel */
const read = (rel) => JSON.parse(readFileSync(rel, 'utf8'));
const sourced = { id: 'a', provider: ['CSO'], references: [{ label: 'cso.ie — Boundary files' }] };

test('a map needs a provider and a source, and any one kind of source will do', () => {
  assert.deepEqual(missingCredit(sourced), []);
  assert.deepEqual(missingCredit({ id: 'a' }), ['credit', 'source']);
  assert.deepEqual(missingCredit({ id: 'a', provider: [' '], references: sourced.references }), ['credit']);
  for (const field of ['references', 'sourceDownloads', 'sourceCredits', 'boundaryOrders']) {
    assert.deepEqual(missingCredit({ id: 'a', provider: 'CSO', [field]: [{ label: 'x' }] }), [], field);
    assert.deepEqual(missingCredit({ id: 'a', provider: 'CSO', [field]: [] }), ['source'], `empty ${field}`);
  }
});

test("Phelim Birch's sources on the Details page count, and an entry with none does not", () => {
  const map = { id: 'a', provider: ['Phelim Birch'] };
  assert.deepEqual(missingCredit(map, { sources: [{ items: [{ n: '1', text: 'Counties, 1922' }] }] }), []);
  assert.deepEqual(missingCredit(map, { sources: [] }), ['source']);
});

test('hidden, retired, replaced and to-be-added maps are not asked for a credit', () => {
  assert.ok(isShown({ id: 'a' }));
  for (const field of ['hidden', 'retired', 'replacedBy', 'placeholder']) assert.equal(isShown({ id: 'a', [field]: true }), false, field);
});

test('an unlisted gap, a row that no longer holds and a row for no shown map all fail', () => {
  const bare = { id: 'b', provider: ['CSO'] };
  /** @type {import('../../scripts/check/rules/map-credits.mjs').Pending} */
  const row = { id: 'b', missing: ['source'], known: 'Nothing.' };
  assert.deepEqual(creditProblems([sourced, bare], {}, [row]), []);
  assert.match(creditProblems([sourced, bare], {}, []).join(), /^b: names no source/);
  assert.match(creditProblems([{ ...bare, references: sourced.references }], {}, [row]).join(), /lacks nothing; correct or remove/);
  assert.match(creditProblems([{ id: 'b' }], {}, [row]).join(), /lacks "credit and source"/);
  assert.match(creditProblems([sourced], {}, [row]).join(), /^b: pending, but not a map the site shows/);
  assert.match(creditProblems([bare], {}, [{ ...row, known: '' }]).join(), /does not say what is known/);
  assert.match(creditProblems([bare], {}, [row, row]).join(), /twice/);
});

test('the catalogue: only the pending maps lack a source, and the list only shrinks', () => {
  const { maps: pending } = read('data/database/map-credit-pending.json');
  assert.deepEqual(creditProblems(read('data/database/maps.json').maps, read('data/catalogue/map-about.json').maps, pending), []);
  assert.ok(pending.length <= CEILING, `${pending.length} maps are pending; the most allowed is ${CEILING}`);
});

// Their Dungannon Rural and Urban Districts are XrysD's, corner for corner, and share no corner with
// Paddy Matthews's divisions of 1930 (compared 26 Dec 2026); CC BY-SA 4.0 asks for the credit.
test('the districts maps with two of XrysD\'s districts credit XrysD, and the 1930 map does not', () => {
  const maps = JSON.parse(readFileSync('data/database/maps.json', 'utf8')).maps.filter((/** @type {{ id: string }} */ m) => m.id.startsWith('admin-areas-') && m.id !== 'admin-areas-1966-07-04');
  assert.equal(maps.length, 56);
  for (const m of maps) {
    const has = m.id !== 'admin-areas-1930-04-01';
    assert.equal(m.sourceCredits.some((/** @type {string} */ line) => line.startsWith("Derived from XrysD's ")), has, m.id);
    const ref = (m.references || []).find((/** @type {{ label: string }} */ r) => r.label.startsWith('XrysD, '));
    assert.equal(Boolean(ref?.url && /CC BY-SA 4\.0/.test(ref.note)), has, m.id);
    // What was changed: XrysD drew the lines before 1 Apr 1949; ours of after it add that day's extension.
    if (has) assert.equal(/^Changed: only its Dungannon .*boundary change of 1 Apr 1949\./.test(ref.note), m.id >= 'admin-areas-1949-04-01', m.id);
  }
});

// Question 105 (owner, 26 Dec 2026): one list of sources, and wording a licence requires is always kept.
test('the one list of sources on each districts map names XrysD\'s map once, with its link and licence', () => {
  const read = (/** @type {string} */ file) => JSON.parse(readFileSync(file, 'utf8'));
  const about = read('data/catalogue/map-about.json').maps;
  for (const m of read('data/database/maps.json').maps) {
    if (!m.id.startsWith('admin-areas-') || m.id === 'admin-areas-1930-04-01') continue;
    const list = mapSourcesHtml(about[m.id], m.references || []);
    assert.equal(list.match(/<h3/g)?.length, 1, `${m.id}: one heading`);
    assert.equal(list.match(/href="https:\/\/commons\.wikimedia\.org\/wiki\/File:NorthernIreland1967AdminMap\.png"/g)?.length, 1, m.id);
    assert.match(list, /Creative Commons Attribution-Share Alike 4\.0/, m.id);
  }
});

test('no source of ours in the one list repeats an address of Phelim Birch\'s', () => {
  const about = JSON.parse(readFileSync('data/catalogue/map-about.json', 'utf8')).maps;
  for (const [id, a] of Object.entries(about)) {
    const theirs = new Set((/** @type {any} */ (a).sources || []).flatMap((/** @type {any} */ g) => g.items).flatMap((/** @type {any} */ i) => (typeof i.text === 'string' ? [] : i.text.map((/** @type {any} */ t) => t.url))));
    for (const r of /** @type {any} */ (a).further || []) assert.ok(!r.url || !theirs.has(r.url), `${id}: ${r.url}`);
  }
});
