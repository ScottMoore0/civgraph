// Wave 42, stream w42-merges-labels (owner approvals of 5 Dec 2026, items 7, 8, 13 and 14):
// - item 7: Bobby Molloy's 1967-74 council record (155551) joined to the TD (101074), confirmed by IrelandElection.com's
//   person page and Wikipedia (Mayor of Galway 1968);
// - item 8: Viscount Forbes's 1806-18 record (125470, keyed on his father's Wikipedia article) joined to his 1820-35
//   record (125092), confirmed by the History of Parliament (one member for Co. Longford 1806-36);
// - item 13: the ITGWU as its own party-registry label, for the three Newry UD 1952 West Ward candidates printed
//   'I.T.G.W.U.', each keeping the identity key it had, so no person moves;
// - item 14: Fred Leavy (Kildare County Council 1991, Celbridge) refiled Independent on two sources and more.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { partyColour } from '@civgraph/core/election-domain.mjs';
import { parseCsv, readPersonMerges } from '@civgraph/loader/ingest-registries.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';

const read = (/** @type {string} */ file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const ITGWU = "Irish Transport and General Workers' Union";

test('W42M-01 Molloy and Forbes: a confirmed-merges row each, and the dropped id redirects to the keeper', () => {
  const confirmed = parseCsv(read('data/elections/persons/person_id_confirmed_merges.csv'));
  const redirect = new Map(readPersonMerges().map((m) => [m.drop, m.keep]));
  for (const [keep, drop, keepKey, dropKey] of [
    ['101074', '155551', 'ei:2782', 'ie:1812'],
    ['125092', '125470', 'wikipedia:George Forbes, Viscount Forbes', 'wikipedia:George Forbes, 6th Earl of Granard']
  ]) {
    const row = confirmed.find((r) => r['keep'] === keep && r['drop'] === drop);
    assert.ok(row, `${drop} -> ${keep} is a confirmed merge`);
    assert.equal(row['keep_keys'], keepKey);
    assert.equal(row['drop_keys'], dropKey);
    assert.match(row['article'] || '', /w42-merges-labels, owner approved 5 Dec 2026/);
    assert.equal(redirect.get(drop), keep, `${drop} redirects to ${keep}`);
  }
  const registry = JSON.parse(read('data/elections/persons/person_registry.json'));
  const ids = new Set(registry.entities.map((/** @type {any} */ e) => String(e.personId)));
  assert.ok(ids.has('101074') && ids.has('125092'), 'the keepers stay');
  assert.ok(!ids.has('155551') && !ids.has('125470'), 'the dropped ids leave the registry');
});

test('W42M-02 the ITGWU is its own reviewed label with a colour, resolved to its own id', () => {
  const parties = /** @type {any} */ (loadRegistry('parties'));
  const entity = parties.entities.entities.find((/** @type {any} */ e) => e.id === 'irish-transport-and-general-workers-union');
  assert.ok(entity, 'in the party registry');
  assert.equal(entity.name, ITGWU);
  assert.equal(entity.shortName, 'ITGWU');
  assert.equal(entity.provisional, false);
  const resolver = createPartyResolver(parties);
  for (const label of [ITGWU]) {
    assert.equal(resolver.resolve(label, { date: '1952-05-21' }).id, 'irish-transport-and-general-workers-union', `${label} resolves`);
  }
  assert.equal(partyColour(ITGWU, 'none'), '#cc5a1e');
});

test('W42M-03 the three Newry UD 1952 West Ward rows read ITGWU as printed, each with its earlier identity key', () => {
  const file = JSON.parse(read('data/elections-source/data/elections/newry-urban-district-council/1952-05-21/west-ward.json'));
  const keys = parseCsv(read('data/elections/persons/label-blanked-identity-keys.csv'));
  for (const [name, pid] of [['James Poucher', '141296'], ['John McAleavey', '139858'], ['Edward Rocks', '136530']]) {
    const row = file.Constituency.countGroup.find((/** @type {any} */ r) => r.candidateName === name);
    assert.equal(row.Party_Name, ITGWU, `${name} reads ITGWU`);
    assert.equal(row.Party_As_Printed, 'I.T.G.W.U.', `${name} keeps the printed label`);
    const key = keys.find((k) => k['election'] === 'newry-urban-district-council__1952-05-21' && k['name'] === name);
    assert.ok(key, `${name}'s earlier key is declared`);
    assert.equal(key['identity_key'], `${name}|`);
    assert.equal(key['prior_person_id'], pid);
  }
  assert.match(file.correctionNote, /w42-merges-labels.*Frontier Sentinel, 10 May 1952, p\. 3/);
});

test('W42M-04 Fred Leavy, Celbridge 1991, is refiled Independent by a cited source-checked fix', () => {
  const fixes = JSON.parse(read('data/elections/corrections/source-checked-fixes.json'));
  const fix = fixes.records.find((/** @type {any} */ r) => r.batch === 'w42-merges-labels-2026-12-05'
    && r.sourceFile === 'data/elections-source/data/elections/ireland-local/1991-06-27/celbridge.json');
  assert.ok(fix, 'the fix is filed');
  assert.ok(fixes.batches['w42-merges-labels-2026-12-05'], 'its batch is described');
  assert.deepEqual(fix.operations, [{ op: 'candidate', name: 'Fred Leavy', set: { party: 'Independent' } }]);
  assert.ok([fix.source, ...fix.additionalSources].length >= 2, 'two sources or more');
});
