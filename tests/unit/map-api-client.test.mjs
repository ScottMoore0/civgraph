// The map app's API client (packages/map/src/api-client.mjs, w55-rf-t3a): every request it makes is
// the one its call site made before the move, address and options alike (R13: the public surface is
// frozen). Each expected address below is the call site's own spelling, evaluated with the same
// inputs, so a change here is a change of what the site asks for.
//
//   node --test map-api-client.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import * as client from '@civgraph/map/api-client.mjs';

/**
 * The requests one call makes, with fetch stubbed (the client reads it from the global object).
 * @param {() => unknown} call
 * @returns {Promise<Array<[string, RequestInit | undefined]>>}
 */
async function requestsOf(call) {
  /** @type {Array<[string, RequestInit | undefined]>} */
  const seen = [];
  const real = globalThis.fetch;
  globalThis.fetch = /** @type {typeof fetch} */ (async (/** @type {string} */ url, /** @type {RequestInit | undefined} */ init) => {
    seen.push([url, init]);
    return new Response('{}');
  });
  try {
    await call();
  } finally {
    globalThis.fetch = real;
  }
  return seen;
}

const AWKWARD = 'Sinn Féin & co/1?x=#';

test('the fixed addresses are those the call sites spelled out', () => {
  assert.equal(client.LAYERS_URL, '/_api/layers');
  assert.equal(client.LAYERS_INDEX_URL, '/_api/layers?view=index');
  assert.equal(client.CATALOGUE_URL, '/_api/catalogue');
  assert.equal(client.CATALOGUE_PANE_CORE_URL, '/_api/catalogue?view=pane-core');
  assert.equal(client.CATALOGUE_CONTESTS_URL, '/_api/catalogue?view=contests');
  assert.equal(client.CATALOGUE_MAP_NOTES_URL, '/_api/catalogue?view=map-notes');
  assert.equal(client.CATALOGUE_MAP_ABOUT_URL, '/_api/catalogue?view=map-about');
  assert.equal(client.CATALOGUE_PLACES_URL, '/_api/catalogue?view=places');
  assert.equal(client.CATALOGUE_PEOPLE_URL, '/_api/catalogue?view=people');
  assert.equal(client.ELECTIONS_MANIFEST_URL, '/_api/elections?view=manifest');
  assert.equal(client.RUM_URL, '/_api/rum');
});

test('feature search and the spatial index (feature-loader.js)', async () => {
  assert.deepEqual(await requestsOf(() => client.fetchSearch(AWKWARD, 20)),
    [[`/_api/search?q=${encodeURIComponent(AWKWARD)}&limit=${20}`, undefined]]);
  assert.deepEqual(await requestsOf(() => client.fetchSpatial(AWKWARD)),
    [[`/_api/spatial?mapId=${encodeURIComponent(AWKWARD)}`, undefined]]);
  const chunk = ['a b', 'c,d', AWKWARD];
  assert.deepEqual(await requestsOf(() => client.fetchSpatialBatch(chunk)),
    [[`/_api/spatial?mapIds=${chunk.map(encodeURIComponent).join(',')}`, undefined]]);
});

test('the catalogue (data-service.js, catalogue/flag.js)', async () => {
  assert.deepEqual(await requestsOf(() => client.fetchCatalogue()),
    [['/_api/catalogue', { headers: { Accept: 'application/json' } }]]);
  assert.deepEqual(await requestsOf(() => client.fetchCataloguePaneCore()),
    [['/_api/catalogue?view=pane-core', { cache: 'no-cache' }]]);
});

test('parties and persons (app/entity-bridge.js)', async () => {
  const cache = { cache: 'default' };
  assert.deepEqual(await requestsOf(() => client.fetchParties()), [['/_api/parties', cache]]);
  assert.deepEqual(await requestsOf(() => client.fetchParty(AWKWARD)),
    [[`/_api/parties?slug=${encodeURIComponent(AWKWARD)}`, cache]]);
  assert.deepEqual(await requestsOf(() => client.fetchPerson(AWKWARD)),
    [[`/_api/persons?slug=${encodeURIComponent(AWKWARD)}`, cache]]);
  assert.deepEqual(await requestsOf(() => client.fetchPersonSearch(AWKWARD, 50)),
    [[`/_api/persons?q=${encodeURIComponent(AWKWARD)}&limit=50`, cache]]);

  // The paged requests, as loadPartyCards and loadPartyMembers built them: offset only after page 0.
  const aliases = ['Sinn Féin', 'SF', 'Sinn Fein & Workers'];
  for (const page of [0, 1, 3]) {
    const cards = new URLSearchParams();
    for (const alias of aliases) cards.append('party', alias);
    cards.set('limit', String(200));
    if (page) cards.set('offset', String(page * 200));
    assert.deepEqual(await requestsOf(() => client.fetchPartyPersons(aliases, { limit: 200, offset: page * 200 })),
      [[`/_api/persons?${cards}`, cache]]);

    const members = new URLSearchParams({ slug: AWKWARD, view: 'members', limit: String(500) });
    if (page) members.set('offset', String(page * 500));
    assert.deepEqual(await requestsOf(() => client.fetchPartyMembers(AWKWARD, { limit: 500, offset: page * 500 })),
      [[`/_api/parties?${members}`, cache]]);
  }
});

test('the election pane addresses (election/transport.mjs)', () => {
  assert.equal(client.electionBundleUrl(AWKWARD), `/_api/elections?key=${encodeURIComponent(AWKWARD)}&format=bundle&lite=1`);
  assert.equal(client.electionProvenanceUrl(AWKWARD), `/_api/elections?key=${encodeURIComponent(AWKWARD)}&view=provenance`);
  // seq goes in as given, unencoded, as constituencyDetailUrl wrote it.
  assert.equal(client.electionConstituencyUrl(AWKWARD, 7), `/_api/elections?key=${encodeURIComponent(AWKWARD)}&constituency=7`);
  const base = `/_api/elections?view=citations&key=${encodeURIComponent(AWKWARD)}`;
  assert.equal(client.electionCitationsUrl(AWKWARD), base);
  assert.equal(client.electionCitationsUrl(AWKWARD, null), base);
  assert.equal(client.electionCitationsUrl(AWKWARD, ''), base);
  assert.equal(client.electionCitationsUrl(AWKWARD, 0), `${base}&constituency=0`);
  assert.equal(client.electionCitationsUrl(AWKWARD, 'a b'), `${base}&constituency=a%20b`);
});

test('contributors: sign-in status, whoami, the login address and a submission (catalogue/edit.js)', async () => {
  assert.deepEqual(await requestsOf(() => client.fetchAuthStatus()),
    [['/_api/auth/status', { credentials: 'same-origin' }]]);
  assert.deepEqual(await requestsOf(() => client.fetchContributorWhoami()),
    [['/_api/contributions/whoami', { credentials: 'same-origin', redirect: 'manual' }]]);
  const back = '/maps/?q=a b#cat=x&y';
  assert.equal(client.contributionsLoginUrl(back), `/_api/contributions/login?return=${encodeURIComponent(back)}`);
  const submission = { kind: 'metadata-edit', entityType: 'map', entityId: 'm1', summary: 's', patch: { name: 'N' }, sourceUrls: [], pageUrl: 'https://x/' };
  assert.deepEqual(await requestsOf(() => client.submitContribution(submission)), [['/_api/contributions/submit', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(submission),
  }]]);
});

test('the modules that moved onto the client still export their old names, with the same values', async () => {
  const flag = await import('@civgraph/map/catalogue/flag.js');
  assert.equal(flag.CATALOGUE_DATA_URL, '/_api/catalogue?view=pane-core');
  assert.equal(flag.CATALOGUE_CONTESTS_URL, '/_api/catalogue?view=contests');
  assert.equal(flag.CATALOGUE_MAP_NOTES_URL, '/_api/catalogue?view=map-notes');
  assert.equal(flag.CATALOGUE_MAP_ABOUT_URL, '/_api/catalogue?view=map-about');
  const config = await import('@civgraph/map/renderer/config.js');
  assert.equal(config.METADATA_URL, '/_api/layers');
  const transport = await import('@civgraph/map/election/transport.mjs');
  assert.equal(transport.ELECTIONS_API_MANIFEST_URL, '/_api/elections?view=manifest');
  assert.equal(transport.provenanceUrl('k'), '/_api/elections?key=k&view=provenance');
  assert.equal(transport.constituencyDetailUrl('k', 3), '/_api/elections?key=k&constituency=3');
  assert.equal(transport.citationsUrl('k'), '/_api/elections?view=citations&key=k');
  assert.equal(transport.citationsUrl('k', 2), '/_api/elections?view=citations&key=k&constituency=2');
  assert.equal(transport.electionBundleUrl({ key: 'k b' }, true), '/_api/elections?key=k%20b&format=bundle&lite=1');
});
