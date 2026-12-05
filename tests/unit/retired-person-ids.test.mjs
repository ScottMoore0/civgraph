/**
 * The 1996 Forum's party lists are list entries, not people (owner, 4 Dec 2026): a Forum list
 * row is a candidacy of kind "party-list", the person pipeline gives it no id, and the 24 ids
 * the lists had are retired (packages/core/src/retired-person-ids.mjs): every published address
 * answers with a 301 to the list's party page or the Forum election, and the address ledgers
 * count a retired id as answered.
 */
import assert from 'node:assert/strict';
import { readBuilderSource } from '../../scripts/lib/builder-source.mjs';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PARTY_LIST_CANDIDACY, isPartyListCandidacy, summarizeForumRows } from '@civgraph/core/election-domain.mjs';
import { RETIRED_PERSON_GRAPH_ELECTION, RETIRED_PERSON_IDS, isRetiredPersonId, retiredPerson, retiredPersonTarget } from '@civgraph/core/retired-person-ids.mjs';
import { ledgerFailures, readLedger } from '../../scripts/lib/person-address-ledger.mjs';
import { emptyGraphLedger, graphEntityAliases } from '../../scripts/lib/graph-id-ledger.mjs';
import { browsePageHandler } from '@civgraph/api/pages/browse-page.js';

test('the list: 24 Forum lists, each id once, each address once, each answering with a party or the Forum', () => {
  assert.equal(RETIRED_PERSON_IDS.length, 24);
  const ids = RETIRED_PERSON_IDS.map(([id]) => id);
  assert.equal(new Set(ids).size, ids.length);
  const keys = RETIRED_PERSON_IDS.flatMap(([, , addresses]) => addresses);
  assert.equal(new Set(keys).size, keys.length);
  for (const [id, name, addresses, to] of RETIRED_PERSON_IDS) {
    assert.match(id, /^[1-9]\d*$/);
    assert.match(name, / list$/, name);
    assert.ok(addresses[0]?.endsWith(`-${id}`), `${id}: the first address is its slug`);
    assert.ok(to === `elections/${RETIRED_PERSON_GRAPH_ELECTION}` || /^parties\/[a-z0-9-]+$/.test(to), `${id}: ${to}`);
  }
});

test('every published address of a retired id is listed, and every retired id was published', () => {
  const ledger = readLedger();
  const published = new Set(ledger.ids.map(String));
  for (const [id, , addresses] of RETIRED_PERSON_IDS) {
    assert.ok(published.has(id), `${id} had a page`);
    for (const [key, owner] of Object.entries(ledger.aliases)) if (owner === id) assert.ok(addresses.includes(key), `${key} of ${id} is listed`);
  }
});

test('an address finds its list: slug, name key, bare id, a slug ending in the id; nothing else', () => {
  assert.equal(retiredPersonTarget('uup-list-100084'), 'parties/uup');
  assert.equal(retiredPersonTarget('UUP-List-100084/'), 'parties/uup');
  assert.equal(retiredPersonTarget('name-uup-list'), 'parties/uup');
  assert.equal(retiredPersonTarget('100084'), 'parties/uup');
  assert.equal(retiredPersonTarget('ulster-unionist-list-100084'), 'parties/uup', 'ids are never reissued');
  assert.equal(retiredPersonTarget('name-independent-oliver-mcmullan-list'), `elections/${RETIRED_PERSON_GRAPH_ELECTION}`);
  assert.equal(retiredPerson('100539')?.[1], 'Sinn Féin list');
  for (const other of ['john-hume-16080', '1000840', 'uup', '', null, 'uup-list-100084x']) assert.equal(retiredPersonTarget(other), null, String(other));
  assert.equal(isRetiredPersonId(100084), true);
  assert.equal(isRetiredPersonId('16080'), false);
});

test('a Forum list row is a party-list candidacy, not a person', () => {
  const [row] = summarizeForumRows([{ party: 'UUP', votes: '11000', allocated_seats: 2 }]);
  assert.equal(row?.name, 'UUP list');
  assert.equal(row?.candidacyKind, PARTY_LIST_CANDIDACY);
  assert.equal(isPartyListCandidacy(row), true);
  assert.equal(isPartyListCandidacy({ name: 'Peter Robinson' }), false);
  const browse = readBuilderSource('scripts/build/build-browse-indexes.mjs');
  assert.match(browse, /if \(isPartyListCandidacy\(candidate\)\) \{ partyLists \+= 1; continue; \}/);
  for (const file of ['build_person_registry_v2.py', 'apply_person_ids_v2.py']) {
    assert.match(readFileSync(new URL(`../../scripts/ingest/persons/${file}`, import.meta.url), 'utf8'), /party-list/, file);
  }
});

test('the ledgers: a retired id and its keys are answered; an id that is not retired still fails', () => {
  const ledger = { schemaVersion: 1, aliases: { 'uup-list': '100084', 'name-someone': '5' }, ids: ['100084', '5'] };
  const published = { slugById: new Map([['6', 'someone-else-6']]), aliasSlug: new Map(), keepOf: new Map() };
  assert.deepEqual(ledgerFailures(ledger, published), [
    'name-someone: person 5 no longer has a page or a merge to one',
    'person 5: no longer has a page or a merge to one',
  ]);
  const graph = emptyGraphLedger();
  graph.ids.person['uup-list-100084'] = '=';
  const forum = `cg:election:${RETIRED_PERSON_GRAPH_ELECTION}`;
  const aliases = graphEntityAliases(graph, [{ id: forum, browseSlug: RETIRED_PERSON_GRAPH_ELECTION }], { keepOf: new Map() });
  assert.equal(aliases.ids['cg:person:uup-list-100084'], forum);
  assert.deepEqual(aliases.unresolved, []);
});

test('the Browse page Function answers a retired address with a 301, results and votes pages too', async () => {
  const handler = browsePageHandler('persons');
  const at = async (/** @type {string} */ path) => {
    const response = await handler(/** @type {any} */ ({ request: new Request(`https://example.test${path}`), env: {} }));
    return [response.status, response.headers.get('location')];
  };
  assert.deepEqual(await at('/browse/persons/uup-list-100084'), [301, 'https://example.test/browse/parties/uup']);
  assert.deepEqual(await at('/browse/persons/name-green-list'), [301, 'https://example.test/browse/parties/green']);
  assert.deepEqual(await at('/browse/persons/independent-alan-chambers-list-100109/results'), [301, `https://example.test/browse/elections/${RETIRED_PERSON_GRAPH_ELECTION}`]);
});
