// Party strength (data/elections/parties/party-strength.json): the committed file passes its
// schema and rules, every snapshot cites the article and names the second record it was checked
// against, and the rules catch a table whose seats do not add up or whose id does not fit.
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFactsModel, loadFactsModel, schemaErrors } from '../../scripts/lib/facts-model.mjs';

test('party-strength.json passes its schema and the model rules', async () => {
  const model = loadFactsModel();
  assert.ok((model.strength || []).length > 0);
  const errors = (await schemaErrors(model)).filter((e) => /party-strength/.test(e));
  assert.deepEqual(errors, []);
  assert.deepEqual(checkFactsModel(model).filter((e) => /^party strength /.test(e)), []);
});

test('every snapshot cites the article with its DOI and names its check', () => {
  for (const s of loadFactsModel().strength || []) {
    assert.ok(s.citations.some((c) => c.kind === 'academic' && /^https:\/\/doi\.org\//.test(c.url || '')), s.id);
    assert.ok(s.check.against.length > 0 && s.check.how.length > 0, s.id);
  }
});

test('the December 2012 Dáil table, which counts TDs without the whip as Labour, is not taken', () => {
  const ids = new Set((loadFactsModel().strength || []).map((s) => s.id));
  assert.ok(!ids.has('dail-eireann:2012-12-31'));
  assert.ok(ids.has('dail-eireann:2013-12-31'));
});

test('a snapshot whose seats do not add up, or whose id does not fit, is an error', () => {
  const model = loadFactsModel();
  const bad = {
    id: 'dail-eireann:1999', body: 'dail-eireann', date: '1999-12-31', precision: 'day', total: 166,
    seats: [{ printedAs: 'Fianna Fáil', kind: 'independents', partyId: 'fianna-fail', seats: 77 }],
    check: { against: ['oireachtas-members'], how: 'a test row only' }, citations: [],
  };
  const errors = checkFactsModel({ ...model, strength: [bad] }, { bodySlugs: new Set(['dail-eireann']) });
  assert.ok(errors.some((e) => /add up to 77, not the total 166/.test(e)));
  assert.ok(errors.some((e) => /id is not body/.test(e)));
  assert.ok(errors.some((e) => /names a party/.test(e)));
  assert.ok(errors.some((e) => /no citation/.test(e)));
});

test('a row may name a party of the registry or one the site has of its own (WUAG), never an unknown one', () => {
  const model = loadFactsModel();
  const row = (/** @type {string} */ partyId) => ({
    id: 'dail-eireann:2017-12-31', body: 'dail-eireann', date: '2017-12-31', precision: 'day', total: 1,
    seats: [{ printedAs: 'Workers and Unemployed Action', kind: 'party', partyId, seats: 1 }],
    check: { against: ['oireachtas-members'], how: 'a test row only' }, citations: [{ kind: 'academic', title: 'x' }],
  });
  const refs = { partyIds: new Set(['fianna-fail']), siteParties: new Set(['workers-and-unemployed-action-group']) };
  const unknown = (/** @type {string} */ id) => checkFactsModel({ ...model, strength: [/** @type {any} */ (row(id))] }, refs).filter((e) => /^party strength .*unknown party/.test(e));
  assert.deepEqual(unknown('fianna-fail'), []);
  assert.deepEqual(unknown('workers-and-unemployed-action-group'), []);
  assert.equal(unknown('no-such-party').length, 1);
  // Without the site's parties, only the registry's.
  assert.equal(checkFactsModel({ ...model, strength: [/** @type {any} */ (row('workers-and-unemployed-action-group'))] }, { partyIds: refs.partyIds }).filter((e) => /^party strength .*unknown party/.test(e)).length, 1);
});
