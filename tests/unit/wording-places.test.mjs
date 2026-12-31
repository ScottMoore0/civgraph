// The places the owner's sign-off reads beyond the keyed lines (scripts/lib/wording-places.mjs): the words
// of the fifth publish (26 Dec 2026) in tables, page heads, offices and notes on contests, each held as a draft.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { wordingPlaces } from '../../scripts/lib/wording-places.mjs';

const textAt = wordingPlaces('.');
/** @param {string} file */
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
/** @type {Set<string>} */
const held = new Set(json('data/owner-wording.json').items.flatMap((/** @type {{ at: string[] }} */ i) => i.at));

test('each kind reads its words, several a line each; a missing place is null, and another kind is not this reader\'s', () => {
  assert.equal(textAt('page-meta:town-councils:title'), 'Town councils of Ireland since 1700 - Civgraph');
  assert.match(String(textAt('table-text:boundary-commission-1925:reasons.0')), /^City of Londonderry \| none \| 87 \| It is clear/);
  assert.match(String(textAt('table-forms:town-councils:towns.*.periods.*.from')), /^\{n\}s$/m);
  assert.equal(textAt('election-body:ireland-local-towns:title'), '{year} Irish town council elections');
  assert.equal(textAt('office-name:green-ni-leader'), 'Leader in Northern Ireland, Green Party');
  assert.equal(textAt('institution-name:ballyshannon-corporation'), 'Ballyshannon Corporation (before 1841)');
  assert.equal(textAt('tenure-title:municipal-corporations-1835:Deputy Sovereign'), 'Deputy Sovereign');
  assert.equal(textAt('page-heading:boroughs-1835:fethard-wexford'), 'Fethard (Wexford)');
  assert.match(String(textAt('person-fact:relations:w65-nealon')), /^brother$/m);
  for (const place of ['page-meta:none:title', 'table-text:none:a', 'office-name:none', 'institution-name:none', 'tenure-title:municipal-corporations-1835:none', 'page-heading:boroughs-1835:none', 'tenure-text:none:note']) assert.equal(textAt(place), null, place);
  assert.equal(textAt('i18n:a'), undefined);
});

test('every word of the three table pages and every passage is held by the sign-off', () => {
  for (const [, key] of readFileSync('data/i18n/strings/pages.txt', 'utf8').matchAll(/^@(pages\.(?:town_councils|boundary_commission|boroughs_1835)\.\S+)/gm)) assert.ok(held.has(`i18n:${key}`), key);
  json('data/tables/boundary-commission-1925.json').reasons.forEach((/** @type {unknown} */ _, /** @type {number} */ i) => assert.ok(held.has(`table-text:boundary-commission-1925:reasons.${i}`), String(i)));
});

test('every office the Nealon guides (90), the report on boroughs of 1835 (77) and Galway County Finance Committee (1) added is held by the sign-off', () => {
  const offices = new Map(json('data/offices/offices.json').offices.map((/** @type {{ id: string, name: string }} */ o) => [o.id, o.name]));
  for (const place of held) if (place.startsWith('office-name:')) assert.ok(offices.has(place.slice(12)), place);
  assert.equal([...held].filter((p) => p.startsWith('office-name:')).length, 168);
});

test('occupations and relations are values from a source, never sentences', () => {
  for (const file of ['occupations', 'relations']) for (const line of String(textAt(`person-fact:${file}:w65-nealon`)).split('\n')) assert.ok(line.length < 80 && !/[.!?] [A-Z][a-z]+ [a-z]|\.$/.test(line), line);
});
