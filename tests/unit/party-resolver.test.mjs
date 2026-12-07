// The one party resolver (packages/registries/src/party-resolver.mjs) over the real parties
// registry: every label resolves, the folds of the Elections review of 28 Nov 2026 hold, no two
// party ids share a name, and Browse and the manifest read the same resolver.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readBuilderSource } from '../../scripts/lib/builder-source.mjs';
import { readFileSync } from 'node:fs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver, partyLabelSlug, partyNameKey } from '@civgraph/registries/party-resolver.mjs';

const registry = /** @type {any} */ (loadRegistry('parties'));
const resolver = createPartyResolver(registry);
const resolve = (/** @type {string} */ label, /** @type {any} */ context) => resolver.resolve(label, context);

test('every party-ids label and every merged label resolves to one id and a name', () => {
  const labels = [...registry.labelIds.party_ids.map((/** @type {any} */ p) => p.canonical_name),
    ...Object.values(registry.labelFolds.merges).flatMap((/** @type {any} */ m) => m.labels)];
  for (const label of labels) {
    const party = resolve(label);
    assert.match(party.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `${label} -> ${party.id}`);
    assert.ok(party.name, `${label} has a name`);
    assert.deepEqual(resolve(label), party, 'deterministic');
  }
});

test('no two party ids share a name', () => {
  /** @type {Map<string, Set<string>>} */
  const ids = new Map();
  const labels = registry.labelIds.party_ids.map((/** @type {any} */ p) => p.canonical_name);
  for (const label of labels) {
    const { id, name } = resolve(label);
    ids.set(name, (ids.get(name) || new Set()).add(id));
  }
  const shared = [...ids].filter(([, set]) => set.size > 1).map(([name, set]) => `${name}: ${[...set].join(', ')}`);
  assert.deepEqual(shared, []);
});

test('every merge names a party that exists, or gives the name it is shown under', () => {
  for (const [target, merge] of Object.entries(/** @type {Record<string, any>} */ (registry.labelFolds.merges))) {
    const record = registry.labelIds.party_ids.some((/** @type {any} */ p) => p.party_id === `party:${target}`);
    assert.ok(record || merge.name, `${target}: no party-ids record and no name`);
    for (const label of merge.labels) assert.equal(resolve(label).id, target, `${label} -> ${target}`);
  }
});

test('the folds the review found split: Labour, Independents, the Workers\' Party, the National League', () => {
  for (const label of ['Irish Labour', 'Labour Party (Ireland)', 'Ir Lab', 'Lab.', 'Irish Labour Party']) assert.equal(resolve(label).id, 'irish-labour', label);
  for (const label of ['Independent', 'Non party/Independent', 'Independent politician (Ireland)', 'Non-party', 'NON-P.']) assert.equal(resolve(label).id, 'independent', label);
  for (const label of ["Workers' Party", 'Sinn Féin (Official)', "Sinn Féin (Workers' Party)", "Sinn Féin The Workers' Party", 'Republican Clubs', 'S.F.W.P.']) assert.equal(resolve(label).id, 'workers-party', label);
  assert.equal(resolve('National League Party').id, resolve('National League').id);
  assert.equal(resolve('Irish Workers League').id, resolve('Irish Worker League').id);
  assert.equal(resolve('Irish Workers League').name, 'Irish Worker League');
  // Democratic Left (1992) is a party of its own (owner ruling of 2 Nov 2026).
  assert.notEqual(resolve('Democratic Left').id, 'workers-party');
});

test('a label as printed is kept apart from the party: folded says where they differ', () => {
  assert.equal(resolve('Ir Lab').folded, true);
  assert.equal(resolve('Fianna Fáil').folded, false);
  assert.equal(resolve('Ir Lab').name, resolve('Irish Labour').name);
});

test('blank and no-party labels get their own ids, never Independent', () => {
  assert.deepEqual(resolve(''), { id: 'no-label', name: 'No label', folded: false });
  assert.equal(resolve('No party recorded').id, 'no-party-recorded');
  assert.equal(resolver.isNoParty('no-label'), true);
  assert.equal(resolver.isNoParty('independent'), false);
});

test('a label no record names is its own party, slugged as Browse slugs it', () => {
  assert.deepEqual(resolve('Some Unheard-of Ratepayers'), { id: 'some-unheard-of-ratepayers', name: 'Some Unheard-of Ratepayers', folded: false });
  assert.equal(partyLabelSlug('Fís Nua & Co'), 'fis-nua-and-co');
  assert.equal(partyNameKey('  Sinn  Féin '), 'sinn fein');
});

test('the registry\'s narrowed aliases apply by body and date', () => {
  assert.equal(resolve('Republican', { body: 'dail-eireann', date: '1923-08-27' }).id, 'sinn-fein');
  assert.notEqual(resolve('Republican', { body: 'dail-eireann', date: '1933-01-24' }).id, 'sinn-fein');
  // December 1918: the Irish Parliamentary Party under both its labels; not Northern Ireland's Nationalists.
  assert.equal(resolve('Nationalist Party', { body: 'dail-eireann', date: '1918-12-14' }).id, 'irish-parliamentary');
  assert.equal(resolve('Nationalist Party', { body: 'house-of-commons-of-the-united-kingdom', date: '1922-11-15' }).id, 'nationalist-party');
  assert.notEqual(resolve('Republican').id, 'sinn-fein');
});

test('Browse and the election manifest read the one resolver', () => {
  for (const file of ['scripts/build/build-browse-indexes.mjs', 'scripts/build/build-test2-election-manifest.mjs']) {
    const source = readBuilderSource(file);
    assert.match(source, /createPartyResolver\(/, file);
    assert.doesNotMatch(source, /function partyLabelFolds\(/, `${file} keeps no fold logic of its own`);
  }
});
