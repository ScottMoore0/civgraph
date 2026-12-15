// Browse's and PRONI Search's API clients (site/browse/browse-api.js, site/apps/proni-search/api.js;
// w56-refactor, T3b): every address and every request is the one its call site made before the move
// (R13: the public surface is frozen). Each expected address is the call site's own spelling.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as browse from '../../site/browse/browse-api.js';
import * as proni from '../../site/apps/proni-search/api.js';

const X = 'Sinn Féin & co/1?x=#';
const E = encodeURIComponent(X);
const params = new URLSearchParams([['browse', 'persons:a b'], ['browse', X]]);

test('record and list addresses', () => {
  assert.equal(browse.recordUrl('sources', X), `/_api/sources?slug=${E}`);
  assert.equal(browse.recordDetailUrl('register-interests', X), `/_api/register-interests?slug=${E}&view=detail`);
  assert.equal(browse.indexUrl('persons', params), `/_api/persons?${params}`);
  assert.equal(browse.indexFacetsUrl('sources'), '/_api/sources?facets=1');
  assert.equal(browse.electionDetailUrl(X), `/_api/elections?view=detail&key=${E}`);
  assert.equal(browse.electionRecordUrl(X), `/_api/elections?view=record&slug=${E}`);
  assert.equal(browse.electionAreasUrl(X), `/_api/elections?view=areas&key=${E}`);
  assert.equal(browse.contestByNameUrl(X, X), `/_api/elections?key=${E}&constituencyName=${E}`);
  assert.equal(browse.contestBySeqUrl(X, 4), `/_api/elections?key=${E}&constituency=4`);
  assert.equal(browse.electionCitationsUrl(X), `/_api/elections?view=citations&key=${E}`);
  assert.equal(browse.contestCitationsUrl(X, X), `/_api/elections?view=citations&key=${E}&constituencyName=${E}`);
  assert.equal(browse.personCitationsUrl('12'), '/_api/elections?view=citations&person=12');
});

test('party, person, vote, graph and PRONI addresses', () => {
  assert.equal(browse.PARTIES_URL, '/_api/parties');
  assert.equal(browse.PARTY_NAMES_URL, '/_api/parties?view=names');
  assert.equal(browse.partyUrl(X), `/_api/parties?slug=${E}`);
  assert.equal(browse.partyProfileUrl(X), `/_api/parties?slug=${E}&view=profile`);
  assert.equal(browse.PERSON_FACETS_URL, '/_api/persons?facets=1');
  assert.equal(browse.VOTES_INDEX_URL, '/_api/votes?view=index');
  assert.equal(browse.personVotesUrl(X), `/_api/votes?person=${E}`);
  assert.equal(browse.partyVotesUrl(X), `/_api/votes?party=${E}`);
  assert.equal(browse.divisionUrl(X), `/_api/votes?division=${E}`);
  assert.equal(browse.graphByBrowseKeysUrl(params), `/_api/graph?${params}`);
  assert.equal(browse.graphEntityUrl(X), `/_api/graph?entity=${E}`);
  assert.equal(browse.graphRelatedUrl(X), `/_api/graph?entity=${E}&related=1`);
  assert.equal(browse.graphSlugUrl(X), `/_api/graph?slug=${E}`);
  assert.equal(browse.graphSearchUrl(X), `/_api/graph?q=${E}&limit=200`);
  assert.equal(browse.PRONI_ROOTS_URL, '/_api/proni/node');
  assert.equal(browse.proniNodeUrl('AA/3'), '/_api/proni/node?ref=AA%2F3');
  assert.equal(browse.proniSearchUrl(X, 6), `/_api/proni/search?q=${E}&limit=6`);
});

test('the contributor requests keep their addresses and options', async () => {
  /** @type {Array<[string, RequestInit | undefined]>} */
  const seen = [];
  const real = globalThis.fetch;
  globalThis.fetch = /** @type {typeof fetch} */ (async (/** @type {string} */ url, /** @type {RequestInit | undefined} */ init) => { seen.push([url, init]); return new Response('{}'); });
  try {
    await browse.fetchAuthStatus();
    await browse.fetchContributorWhoami();
    await browse.fetchContributionSchema();
    await browse.fetchCatalogueEntry(X);
    await browse.submitContribution({ a: 1 });
  } finally { globalThis.fetch = real; }
  assert.deepEqual(seen, [
    ['/_api/auth/status', { credentials: 'same-origin' }],
    ['/_api/contributions/whoami', { credentials: 'same-origin', redirect: 'manual' }],
    ['/_api/contributions/schema', { credentials: 'same-origin' }],
    [`/_api/catalogue?id=${E}`, { credentials: 'same-origin' }],
    ['/_api/contributions/submit', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{"a":1}' }],
  ]);
  assert.equal(browse.contributionsLoginUrl('/browse/'), '/_api/contributions/login?return=%2Fbrowse%2F');
});

test('PRONI Search addresses', () => {
  const q = new URLSearchParams({ q: X, limit: '25' });
  assert.equal(proni.searchUrl(q), `/_api/proni/search?${q}`);
  assert.equal(proni.countUrl(q), `/_api/proni/count?${q}`);
  assert.equal(proni.letterCountUrl('A'), '/_api/proni/count?letter=A&breakdown=1');
  assert.equal(proni.exportUrl(q), `/_api/proni/export?${q}`);
  assert.equal(proni.ROOTS_URL, '/_api/proni/node');
  assert.equal(proni.nodeUrl('AA/3'), '/_api/proni/node?ref=AA%2F3');
});
