// The legislature terms registry (data/registries/legislature-terms.json, written by
// scripts/ingest/oireachtas/build_dail_terms.py): the Dáil's terms with their official numbers,
// polling days, first meetings and dissolutions, and the divisions on choosing a Taoiseach at the
// opening, among them the four lost on 20 February 2020.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRegistry, registryErrors } from '@civgraph/registries/index.mjs';
import { checkLegislatureTerms, termsOfBody } from '@civgraph/registries/legislature-terms.mjs';

/** @typedef {import('@civgraph/types').LegislatureTermsRegistry} LegislatureTermsRegistry */
const registry = /** @type {LegislatureTermsRegistry} */ (loadRegistry('legislature-terms'));
const dail = registry.bodies['dail']?.terms || [];

test('LT-01 every Dáil from the 1st, numbered in order; only the last sitting; each cited', () => {
  assert.ok(dail.length >= 34, `${dail.length}`);
  dail.forEach((t, i) => assert.equal(t.house, i + 1));
  assert.equal(dail.at(-1)?.dissolution, null);
  for (const t of dail) assert.ok(t.citations.some((c) => /oireachtas\.ie\/en\/debates\/debate\/dail\//.test(c.url || '')), t.name);
  assert.deepEqual(checkLegislatureTerms(registry), []);
});

test('LT-02 the 33rd Dáil: polling day, first meeting, the four nominations lost on 20 February 2020, the vote of 27 June 2020, the dissolution', () => {
  const t = dail.find((x) => x.house === 33);
  assert.ok(t);
  assert.deepEqual([t.pollingDay, t.election, t.firstMeeting, t.dissolution, t.dissolutionFrom],
    ['2020-02-08', 'dail-eireann__2020-02-08', '2020-02-20', '2024-11-08', 'proclamation']);
  const votes = t.openingDivisions || [];
  assert.deepEqual(votes.filter((v) => v.date === '2020-02-20').map((v) => [v.outcome, v.ta, v.nil, v.staon]),
    [['Lost', 36, 107, 16], ['Lost', 41, 97, 19], ['Lost', 45, 84, 29], ['Lost', 12, 115, 28]]);
  const carried = votes.at(-1);
  assert.deepEqual([carried?.division, carried?.outcome, carried?.ta, carried?.nil, carried?.staon], ['oireachtas:dail/33/2020-06-27/vote_17', 'Carried', 93, 63, 3]);
});

test('LT-03 the 31st Dáil was dissolved on 3 February 2016 (the Proclamation), not on the houses API end date', () => {
  const t = dail.find((x) => x.house === 31);
  assert.equal(t?.dissolution, '2016-02-03');
  assert.equal(t?.dissolutionFrom, 'proclamation');
});

test('LT-04 termsOfBody gives the terms newest first; the checks catch a term out of order', () => {
  assert.deepEqual(termsOfBody(registry, 'dail').slice(0, 2).map((t) => t.house), [dail.length, dail.length - 1]);
  assert.deepEqual(termsOfBody(registry, 'no-such-body'), []);
  const swapped = structuredClone(registry);
  const terms = swapped.bodies['dail']?.terms || [];
  [terms[0], terms[1]] = [/** @type {typeof terms[number]} */ (terms[1]), /** @type {typeof terms[number]} */ (terms[0])];
  assert.ok(checkLegislatureTerms(swapped).some((e) => /house 2 where 1 was expected/.test(e)));
  assert.ok(registryErrors('legislature-terms', { ...registry, bodies: { dail: { name: 'x', terms: [{ house: 1 }] } } }).length > 0);
});
