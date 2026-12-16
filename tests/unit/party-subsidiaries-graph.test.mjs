/**
 * The semantic graph's party subsidiaries (buildPartySubsidiaries, scripts/build/graph/semantic-graph/
 * elections.mjs): the registry's `subsidiaryOf` as a statement on the subsidiary and its inverse on the
 * parent, with the same dates and sources; a party with no Browse page of its own has its own entity.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPartyEntities, buildPartySubsidiaries } from '../../scripts/build/graph/semantic-graph/elections.mjs';
import { PROP } from '../../scripts/build/graph/semantic-graph/context.mjs';
import { entities, statements } from '../../scripts/build/graph/semantic-graph/store.mjs';
import { makeEntityId } from '../../scripts/lib/graph-entity-id.mjs';

const party = (/** @type {string} */ id, /** @type {string} */ name, extra = {}) => ({ id, type: 'party', name, aliases: [name], ...extra });
const cited = (/** @type {string} */ title) => [{ kind: /** @type {const} */ ('web'), title, url: `https://example.org/${title}` }];
const id = (/** @type {string} */ slug) => makeEntityId('party', slug);
const links = (/** @type {string} */ property) => [...statements.values()].filter((s) => s.propertyId === property);

test('graph: a subsidiary and its parent, each linked to the other with the dates and sources', () => {
  const items = [{ slug: 'alpha', title: 'Alpha' }, { slug: 'beta', title: 'Beta' }, { slug: 'green', title: 'Green' }];
  buildPartyEntities(items);
  buildPartySubsidiaries([
    party('alpha', 'Alpha'),
    party('beta', 'Beta', { subsidiaryOf: [{ party: 'alpha', from: '2001', until: '2004-05', citations: cited('b') }] }),
    party('green-ie', 'Green Party / Comhaontas Glas', { aliases: ['Green'] }),
    party('green-party-ni', 'Green Party (Northern Ireland)', { aliases: ['Green'], subsidiaryOf: [{ party: 'green-ie', from: '2006', citations: cited('g') }] }),
  ], items, { green: 'green', alpha: 'alpha', beta: 'beta' });
  const up = links(PROP.subsidiaryOf);
  const down = links(PROP.hasSubsidiary);
  const pairs = (/** @type {typeof up} */ list) => list.map((s) => [s.subjectId, /** @type {{ id: string }} */ (s.value).id]);
  // one page holds both Green parties: the page's entity is the parent, the subsidiary has its own
  assert.deepEqual(pairs(up), [[id('beta'), id('alpha')], [id('green-party-ni'), id('green')]]);
  assert.deepEqual(pairs(down), [[id('alpha'), id('beta')], [id('green'), id('green-party-ni')]]);
  assert.equal(entities.get(id('green-party-ni'))?.label, 'Green Party (Northern Ireland)');
  assert.equal(entities.has(id('green-ie')), false);
  assert.deepEqual(up[0]?.qualifiers, [
    { propertyId: PROP.startTime, value: { type: 'date', value: '2001' } }, { propertyId: PROP.endTime, value: { type: 'date', value: '2004-05' } }]);
  for (const s of [...up, ...down]) {
    assert.equal(s.references?.length, 1);
    assert.match(String(s.references?.[0]?.sourceUrl), /^https:\/\/example\.org\//);
  }
});
