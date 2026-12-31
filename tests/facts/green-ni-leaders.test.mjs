// The leaders of the Green Party in Northern Ireland, 2002 to 2007 (stream w68-gaps; owner, 26 Dec 2026), on the
// island's one Green Party page: who is seen in post, from when to when, and on what.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { checkFactsModel, loadFactsModel } from '../../scripts/lib/facts-model.mjs';
import { institutionsById, joinedPeriods, jurisdictionFits, tenuresOfOffice } from '@civgraph/registries/offices.mjs';

const registry = loadRegistry('offices');
const greens = institutionsById(registry).get('party-green-ie');

test('five leaders, each with a first day in post, no invented start or end, and a source', () => {
  const terms = tenuresOfOffice(registry, 'green-ni-leader');
  assert.deepEqual(terms.map((t) => [t.personId, t.startBy, t.stillInPostOn ?? null]), [
    ['63910', '2002', null], ['75643', '2002', null], ['67956', '2003-04-03', '2007-10-05'], ['86356', '2004-05-21', '2005-03-07'], ['106384', '2005-05-26', '2007-10-05']]);
  for (const t of terms) {
    assert.deepEqual([t.start, t.end], [null, null], t.id);
    assert.ok(t.citations.length && t.matchedBy, t.id);
  }
});

test('a shared leadership names the other person, both ways, and each pair is seen in post together', () => {
  const by = Object.fromEntries(tenuresOfOffice(registry, 'green-ni-leader').map((t) => [t.personId, t.sharedWith]));
  assert.deepEqual(by, { 63910: ['75643'], 75643: ['63910'], 67956: ['86356', '106384'], 86356: ['67956'], 106384: ['67956'] });
  const model = loadFactsModel();
  const shared = (/** @type {any[]} */ tenures) => checkFactsModel({ ...model, tenures }).filter((e) => e.includes('shared with'));
  const greenTerms = model.tenures.filter((t) => t.officeId === 'green-ni-leader');
  assert.deepEqual(shared(greenTerms), []);
  const change = (/** @type {string} */ id, /** @type {any} */ to) => greenTerms.map((t) => (t.personId === id ? { ...t, ...to } : t));
  assert.match(shared(change('63910', { sharedWith: undefined })).join(), /75643:by-2002: shared with 63910, who has no tenure/);
  assert.match(shared(change('63910', { sharedWith: ['63910'] })).join(), /shared with its own holder/);
  assert.match(shared(change('106384', { startBy: '2008' })).join(), /not seen in post at the same time/);
});

test('an office may be held across two periods that join, not across a gap', () => {
  assert.ok(greens);
  assert.ok(jurisdictionFits(greens, 'northern-ireland', ['2003-04-03', '2007-10-05']));
  assert.equal(jurisdictionFits(greens, 'northern-ireland', ['1989']), false);
  const ni = (/** @type {string} */ from, /** @type {string} */ until) => /** @type {const} */ ({ jurisdiction: 'northern-ireland', from, until });
  assert.deepEqual(joinedPeriods([ni('2006', '2010'), ni('1990', '2006')]), [ni('1990', '2010')]);
  assert.equal(joinedPeriods([ni('1990', '2004'), ni('2006', '2010')]).length, 2);
  const apart = { ...greens, jurisdictions: [ni('1990', '2004'), ni('2006', '2010')] };
  assert.equal(jurisdictionFits(apart, 'northern-ireland', ['2003', '2007']), false);
});
