// The rules of the list of maps whose rights the owner has confirmed although the publisher named no licence.
// map-licence-pending.test.mjs holds the list itself to the catalogue.
import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmedRightsErrors } from '../../scripts/lib/map-rights-confirmed.mjs';

const ENTRY = { id: 'a', publisher: 'A publisher', date: '2026-12-26', ownerWords: 'Yes.' };
const SITE = { pending: new Set(['p']), unlicensed: new Set(['a', 'p']) };

test('a whole entry for a map with no licence passes', () => {
  assert.deepEqual(confirmedRightsErrors([ENTRY], SITE), []);
});

test('an entry with anything missing or empty is refused', () => {
  for (const field of ['id', 'publisher', 'date', 'ownerWords']) {
    for (const value of [undefined, '', '  ']) {
      assert.ok(confirmedRightsErrors([{ ...ENTRY, [field]: value }], SITE).some((e) => e.endsWith(`no ${field}`)), `${field}: ${value}`);
    }
  }
  assert.deepEqual(confirmedRightsErrors([{ ...ENTRY, date: '2026-02-30' }], SITE), ['a: 2026-02-30 is not a date']);
});

test('a map in both lists, listed twice, licensed or not on the site is refused', () => {
  assert.deepEqual(confirmedRightsErrors([{ ...ENTRY, id: 'p' }], SITE), ['p: is in the pending list too']);
  assert.deepEqual(confirmedRightsErrors([ENTRY, ENTRY], SITE), ['a: listed twice']);
  assert.deepEqual(confirmedRightsErrors([{ ...ENTRY, id: 'z' }], SITE), ['z: has a licence, or is not a map the site shows']);
});
