// Every shown map names who it is from and what it was made from (scripts/check/rules/map-credits.mjs;
// owner, 25 Dec 2026); the maps that do not yet are a list that only shrinks.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { creditProblems, isShown, missingCredit } from '../../scripts/check/rules/map-credits.mjs';

/** The maps with no source on 25 Dec 2026. Lower it as maps leave the list; never raise it. */
const CEILING = 13;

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
