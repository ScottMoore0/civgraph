// Map licences (launch-readiness audit finding 2, decision D1; owner, 3 and 4 Dec 2026): the standing
// licence table is pinned (each entry names its licence, the licence's terms and its evidence), and
// the Browse map pages that still show no licence are exactly those listed in
// data/database/map-licence-pending.json, so the count can only go down, and those whose rights the
// owner has confirmed in his own words (config/map-rights-confirmed.json).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { catalogueLicenceResolver, licenceDisplay, mapRights } from '../../scripts/lib/map-licence.mjs';
import { confirmedRightsErrors } from '../../scripts/lib/map-rights-confirmed.mjs';

/** The count of unlicensed map pages on 3 Dec 2026; the list may only shrink below it. */
const CEILING = 67;

/**
 * @typedef {{ id: string, names: string[], licence: string, licenceUrl?: string, appliesTo?: string,
 *   citations?: { label: string, url?: string, says?: string }[], checked?: string }} Entry
 * @typedef {{ id: string, credit: string[], reason: string }} Pending
 */

/** @type {{ providers: Entry[] }} */
const TABLE = JSON.parse(readFileSync('data/database/provider-licences.json', 'utf8'));
/** @type {{ maps: Pending[] }} */
const PENDING = JSON.parse(readFileSync('data/database/map-licence-pending.json', 'utf8'));
/** @type {{ maps: import('../../scripts/lib/map-rights-confirmed.mjs').Confirmed[] }} */
const CONFIRMED = JSON.parse(readFileSync('config/map-rights-confirmed.json', 'utf8'));

test('every standing licence names its licence, links its terms and cites its evidence', () => {
  for (const entry of TABLE.providers) {
    const shown = licenceDisplay(entry.licence, entry.licenceUrl);
    assert.ok(shown?.name, `${entry.id}: no licence name`);
    assert.ok(entry.appliesTo, `${entry.id}: says nothing of what it covers`);
    assert.ok(entry.citations?.length && entry.citations.every((c) => c.label), `${entry.id}: no evidence`);
    assert.match(entry.checked || '', /^\d{4}-\d{2}-\d{2}$/, `${entry.id}: no date checked`);
    // The licence's terms: its own link, or (a policy with no standard licence page) the
    // publisher's statement of it.
    const terms = shown.url || entry.citations.find((c) => c.url && c.says)?.url;
    assert.match(terms || '', /^https:\/\//, `${entry.id}: no link to the licence terms`);
  }
});

test("the owner's own statements: Scott Moore's maps CC BY-SA 4.0 (3 Dec 2026), Paddy Matthews' CC BY 4.0 (29 Nov, confirmed 4 Dec 2026)", () => {
  /** @type {Record<string, [string, RegExp]>} */
  const expected = {
    'scott-moore': ['CC BY-SA 4.0', /owner's statement.*3 December 2026/],
    'paddy-matthews': ['CC BY 4.0', /owner's statement.*29 November 2026/],
  };
  for (const [id, [licence, cited]] of Object.entries(expected)) {
    const entry = TABLE.providers.find((e) => e.id === id);
    assert.equal(entry?.licence, licence, id);
    assert.ok(entry.citations?.some((c) => cited.test(c.label)), `${id}: the owner's statement is not cited`);
    // An owner statement covers the person's own maps wherever they are, so it is not tied to a host.
    assert.equal(entry.sourceHosts, undefined, id);
  }
  // The maps Phelim Birch drew with Paddy Matthews keep their own CC BY 4.0 (owner, 28 Nov 2026).
  const { maps } = JSON.parse(readFileSync('data/database/maps.json', 'utf8'));
  const joint = maps.filter((/** @type {{ provider?: string[] }} */ m) => (m.provider || []).includes('Phelim Birch') && (m.provider || []).includes('Paddy Matthews'));
  assert.ok(joint.length > 30);
  const resolve = catalogueLicenceResolver(maps);
  for (const m of joint) assert.equal(mapRights(m, resolve).licenceBasis, 'own', m.id);
});

test('the map pages with no licence are exactly the pending list, and it only shrinks', () => {
  const { maps } = JSON.parse(readFileSync('data/database/maps.json', 'utf8'));
  const resolve = catalogueLicenceResolver(maps);
  /** @type {Map<string, string>} */
  const unlicensed = new Map();
  for (const map of maps) {
    if (map.hidden || !map.id) continue;
    const rights = mapRights(map, resolve);
    if (rights.licence || rights.licences.length) continue;
    const found = resolve(map);
    unlicensed.set(map.id, 'reason' in found ? found.reason : 'none');
  }
  const listed = new Map(PENDING.maps.map((p) => [p.id, p.reason]));
  assert.equal(listed.size, PENDING.maps.length, 'a map is listed twice');
  assert.deepEqual(confirmedRightsErrors(CONFIRMED.maps, { pending: new Set(listed.keys()), unlicensed: new Set(unlicensed.keys()) }), []);
  const confirmed = new Set(CONFIRMED.maps.map((c) => c.id));
  const joined = [...unlicensed.keys()].filter((id) => !listed.has(id) && !confirmed.has(id));
  const licensed = [...listed.keys()].filter((id) => !unlicensed.has(id));
  assert.deepEqual(joined, [], 'maps with no licence that are not in data/database/map-licence-pending.json (give them one)');
  assert.deepEqual(licensed, [], 'maps in data/database/map-licence-pending.json that now have a licence (remove them from it)');
  for (const [id, reason] of unlicensed) if (!confirmed.has(id)) assert.equal(listed.get(id), reason, `${id}: the listed reason is out of date`);
  assert.ok(PENDING.maps.length <= CEILING, `${PENDING.maps.length} maps have no licence, more than the ${CEILING} of 3 Dec 2026`);
});
