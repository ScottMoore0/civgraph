// The places the owner's sign-off reads beyond the keyed lines (scripts/lib/wording-places.mjs): the words
// of the fifth publish (26 Dec 2026) in tables, page heads, offices and notes on contests, each held as a draft.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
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
  assert.match(String(textAt('table-forms:town-councils:towns.*.periods.*.years')), /^\{n\} to \{n\} or later$/m);
  assert.equal(textAt('election-body:ireland-local-towns:title'), '{year} Irish town council elections');
  assert.equal(textAt('office-name:green-ni-leader'), 'Leader in Northern Ireland, Green Party');
  assert.equal(textAt('institution-name:ballyshannon-corporation'), 'Ballyshannon Corporation (before 1841)');
  assert.equal(textAt('tenure-title:municipal-corporations-1835:Deputy Sovereign'), 'Deputy Sovereign');
  assert.equal(textAt('page-heading:boroughs-1835:fethard-wexford'), 'Fethard (Wexford)');
  assert.equal(textAt('contest-note:ireland-local-towns/1994-06-09/sligo-no-1-sligo-corporation:Spoilt votes'), '78 for the whole council, p. 110');
  assert.match(String(textAt('contest-source-forms:ireland-local-towns')), /^the members elected$/m);
  assert.match(String(textAt('fix-source-forms:w65-council-gaps-2026-12-24')), /^electorate \{n\}$/m);
  assert.match(String(textAt('person-fact:relations:w65-nealon')), /^brother$/m);
  for (const place of ['page-meta:none:title', 'table-text:none:a', 'office-name:none', 'institution-name:none', 'tenure-title:municipal-corporations-1835:none', 'page-heading:boroughs-1835:none', 'tenure-text:none:note', 'contest-note:none:Counts', 'fix-source-forms:none']) assert.equal(textAt(place), null, place);
  assert.equal(textAt('i18n:a'), undefined);
});

test('every word of the three table pages, every passage and every note on a town contest is held by the sign-off', () => {
  for (const [, key] of readFileSync('data/i18n/strings/pages.txt', 'utf8').matchAll(/^@(pages\.(?:town_councils|boundary_commission|boroughs_1835)\.\S+)/gm)) assert.ok(held.has(`i18n:${key}`), key);
  json('data/tables/boundary-commission-1925.json').reasons.forEach((/** @type {unknown} */ _, /** @type {number} */ i) => assert.ok(held.has(`table-text:boundary-commission-1925:reasons.${i}`), String(i)));
  const root = 'data/elections-source/data/elections/ireland-local-towns';
  for (const date of readdirSync(root)) for (const file of readdirSync(`${root}/${date}`)) {
    for (const [label] of json(`${root}/${date}/${file}`).noteFields || []) assert.ok(held.has(`contest-note:ireland-local-towns/${date}/${file.slice(0, -5)}:${label}`), `${date}/${file} ${label}`);
  }
});

test('every office the Nealon guides (90) and the report on boroughs of 1835 (77) added is held by the sign-off', () => {
  const offices = new Map(json('data/offices/offices.json').offices.map((/** @type {{ id: string, name: string }} */ o) => [o.id, o.name]));
  for (const place of held) if (place.startsWith('office-name:')) assert.ok(offices.has(place.slice(12)), place);
  assert.equal([...held].filter((p) => p.startsWith('office-name:')).length, 167);
});
