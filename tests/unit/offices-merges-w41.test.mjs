// The offices-import follow-ups settled on 5 Dec 2026 (stream w41-offices-merges; owner approvals of 5 Dec 2026):
// the suggested person merges (Burton, Shortall, Molloy, Sargent once a second source settled it, Parnell, Brodrick,
// Lindsay, King), Gormley kept apart, the two Democratic Left party ids made one, the National Party split into
// Nora Bennis's of 1995 and Justin Barrett's of 2016, 900508 renamed to the 2nd Earl of Granard of the 1713-15 Lords
// list, and the 1754 Quartermasters-General (Dilkes, Lord Forbes) linked.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readPersonMerges } from '@civgraph/loader/ingest-registries.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';

const read = (/** @type {string} */ file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
/** @type {Array<{ id: string, personId: string, officeId: string, note?: string, citations: Array<{ fact?: string, title?: string }> }>} */
const tenures = ['irish-parliament.json', 'irish-parliament-offices.json']
  .flatMap((file) => JSON.parse(read(`data/offices/tenures/${file}`)).tenures);
/** @type {Map<string, { personId: string, displayName: string, aliases: string[] }>} */
const persons = new Map(JSON.parse(read('data/elections/persons/non-candidate-persons.json')).persons.map((/** @type {any} */ p) => [p.personId, p]));
const redirect = new Map(readPersonMerges().map((m) => [m.drop, m.keep]));
const tenuresOf = (/** @type {string} */ pid) => tenures.filter((t) => t.personId === pid);

const MERGES = [
  ['129739', '100702'], // Joan Burton
  ['128163', '100775'], // Roisin Shortall
  ['138270', '101074'], // Robert (Bobby) Molloy
  ['131250', '101296'], // Trevor Sargent
  ['900563', '126019'], // Sir Henry Brooke Parnell
  ['900176', '900175'], // Alan Brodrick
  ['901342', '901341'], // Thomas Lindsay
  ['901458', '901457'], // William King
];

test('W41O-01 each merged id redirects to the person who keeps his id, and holds no tenure', () => {
  for (const [drop, keep] of MERGES) {
    assert.equal(redirect.get(drop), keep, `${drop} redirects to ${keep}`);
    assert.ok(!persons.has(drop), `${drop} is still registered`);
    assert.equal(tenuresOf(drop).length, 0, `${drop} still holds tenures`);
  }
  assert.ok(tenuresOf('126019').some((t) => t.officeId === 'irish-commons-maryborough'), 'Parnell keeps the Maryborough seat');
  for (const pid of ['900175', '901341', '901457']) {
    assert.equal(tenuresOf(pid).filter((t) => t.officeId === 'irish-lords-member').length, 1, `${pid}: one Lords tenure`);
  }
});

test('W41O-02 the pairs the owner kept apart are not merged', () => {
  for (const pid of ['128098', '104993', '902011', '902012']) assert.ok(!redirect.has(pid), `${pid} is not redirected`);
  const kept = read('data/elections/persons/person_id_kept_apart.csv');
  assert.match(kept, /^ei:3480,ei:5478 ; ie:22163,John Gormley,/m);
});

test('W41O-03 900508 is the 2nd Earl of Granard; Lord Forbes of 1754 is his grandson George, a person of his own', () => {
  assert.equal(persons.get('900508')?.displayName, 'Arthur Forbes, 2nd Earl of Granard');
  assert.match(String(tenuresOf('900508')[0]?.note), /prints him as George Forbes, 4th earl/);
  const qmg = tenures.filter((t) => t.officeId === 'quartermaster-general-ireland');
  const forbes = qmg.find((t) => t.citations.some((c) => c.fact === 's0021121400034817#22'));
  assert.ok(forbes && forbes.personId !== '900508', 'the 1754 Lord Forbes is not 900508');
  assert.equal(persons.get(String(forbes?.personId))?.displayName, 'George Forbes, 4th Earl of Granard');
  const dilkes = qmg.find((t) => t.citations.some((c) => c.fact === 's0021121400034817#21'));
  assert.equal(dilkes?.personId, '900892', 'Dilkes is Michael O\'Brien Dilkes');
});

test('W41O-04 the label National Party is Nora Bennis\'s party from Dec 1995 to 15 Nov 2016, Justin Barrett\'s after', () => {
  const resolver = createPartyResolver(/** @type {any} */ (loadRegistry('parties')));
  const at = (/** @type {string} */ date) => resolver.resolve('National Party', { body: 'dail-eireann', date }).id;
  assert.equal(at('1997-06-06'), 'national-party-1995');
  assert.equal(at('2016-02-26'), 'national-party-1995');
  assert.equal(at('2020-02-08'), 'national-party');
  assert.equal(at('2024-11-29'), 'national-party');
  const events = JSON.parse(read('data/elections/parties/party-events.json'));
  const list = Array.isArray(events) ? events : events.events;
  assert.ok(list.some((/** @type {any} */ e) => e.partyId === 'national-party-1995' && e.type === 'founded' && e.date === '1995-12'));
});

test('W41O-05 Democratic Left is one party id', () => {
  const registry = JSON.parse(read('data/elections/parties/party_registry.json'));
  assert.ok(!registry.entities.some((/** @type {any} */ e) => e.id === 'democratic-left-ireland'));
  const dl = registry.entities.find((/** @type {any} */ e) => e.id === 'democratic-left');
  assert.ok(dl.formerIds.includes('democratic-left-ireland'));
  const resolver = createPartyResolver(/** @type {any} */ (loadRegistry('parties')));
  assert.equal(resolver.resolve('Democratic Left (Ireland)', { date: '1993-05-19' }).id, 'democratic-left');
  // the retired page's address keeps answering, as one of democratic-left's previous slugs
  assert.ok(resolver.mergedSlugsOf('democratic-left').includes('democratic-left-ireland'));
});
