// /_api/votes additions of 1 Dec 2026: view=terms (the legislature terms registry, loaded as a
// records document) and a division's further citations in the list (packages/api/src/handlers/votes/index.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bodyTerms, listCitations, TERMS_DOCUMENT } from '../../packages/api/src/handlers/votes/index.js';
import { VOTES } from '../../packages/api/src/queries/votes.js';

test('view=terms: one body’s terms from the registry document, oldest first; null for a body it does not hold', () => {
  const doc = JSON.parse(readFileSync('data/registries/legislature-terms.json', 'utf8'));
  const dail = bodyTerms(doc, 'dail');
  assert.ok(dail);
  assert.equal(dail.name, 'Dáil Éireann');
  assert.deepEqual(/** @type {{ house: number }[]} */ (dail.terms).slice(0, 2).map((t) => t.house), [1, 2]);
  assert.equal(bodyTerms(doc, 'seanad'), null);
  assert.equal(bodyTerms(doc, 'toString'), null, 'not a property of every object');
  assert.equal(bodyTerms(null, 'dail'), null);
  assert.equal(TERMS_DOCUMENT, 'legislature-terms.json');
});

test('view=list: a division’s further citations come through when it has any', () => {
  assert.match(VOTES.list, /json_extract\(record, '\$\.citations'\) AS citations/);
  assert.deepEqual(listCitations(null), {});
  assert.deepEqual(listCitations('[]'), {});
  assert.deepEqual(listCitations('[{"kind":"book","title":"T","page":"355"}]'), { citations: [{ kind: 'book', title: 'T', page: '355' }] });
});
