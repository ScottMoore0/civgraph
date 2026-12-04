/**
 * The Elections app's unreleased features stay off unless switched on (owner, 29 Nov 2026: "Build
 * it, but do not put it public"): their pages and routes answer 404 with noindex when the
 * variable is unset, as in production, and answer only when it is exactly '1'.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { serveElectionsShell } from '@civgraph/api/handlers/elections/app-head.js';
import { onRequestGet as pollsRoute } from '@civgraph/api/handlers/elections-preview/polls.js';
import { PREVIEW_SWITCHES, previewFeatureOf, previewOn } from '@civgraph/api/handlers/elections-preview/switch.js';
import { RUNTIME_VARS } from '@civgraph/config';
import { parseElectionsRoute } from '@civgraph/core/elections-app-routes.mjs';
import { EXCLUDED } from '@civgraph/api/v1/v1.js';
import { memoryBlobStore } from '@civgraph/storage/blob.js';
import { fsBlobStore } from '@civgraph/storage/blob-fs.mjs';
import { pollsDir } from '../../scripts/build/elections-app/polls-data.mjs';

const ctx = (/** @type {string} */ url, /** @type {Record<string, unknown>} */ env = {}) => /** @type {any} */ ({
  request: new Request(`https://example.test${url}`),
  env: { ASSETS: { fetch: async () => new Response('<title>Civgraph Elections</title>', { status: 200 }) }, ...env },
  waitUntil: () => {},
});

test('the switches are runtime flags, on only at exactly 1, and production does not set them', () => {
  for (const name of Object.values(PREVIEW_SWITCHES)) assert.ok(Object.hasOwn(RUNTIME_VARS, name) && /** @type {{ flag?: boolean }} */ (RUNTIME_VARS[/** @type {keyof typeof RUNTIME_VARS} */ (name)]).flag, name);
  assert.equal(previewOn({}, 'polls'), false);
  assert.equal(previewOn({ CIVGRAPH_ELECTIONS_POLLS: 'true' }, 'polls'), false);
  assert.equal(previewOn({ CIVGRAPH_ELECTIONS_POLLS: '1' }, 'polls'), true);
  assert.equal(previewOn({ CIVGRAPH_ELECTIONS_POLLS: '1' }, 'live'), false);
  const wrangler = readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8');
  for (const name of [...Object.values(PREVIEW_SWITCHES), 'ELECTIONS_LIVE', 'ELECTIONS_POLLS']) assert.doesNotMatch(wrangler, new RegExp(name), `${name} is not in wrangler.toml`);
  assert.ok(EXCLUDED['/_api/elections-preview/*'], 'not in /api/v1');
});

test('the routes: /elections/polls/ and /elections/live/[contest/]', () => {
  assert.equal(parseElectionsRoute('/elections/polls/').view, 'polls');
  assert.deepEqual({ ...parseElectionsRoute('/elections/live/'), query: null }, { view: 'live', query: null });
  assert.equal(parseElectionsRoute('/elections/live/belfast-east/').contest, 'belfast-east');
  assert.equal(previewFeatureOf('polls'), 'polls');
  assert.equal(previewFeatureOf('live'), 'live');
  assert.equal(previewFeatureOf('swing'), null);
});

test('off: the polls page and its data answer 404, noindex, uncached', async () => {
  const page = await serveElectionsShell(ctx('/elections/polls/'));
  assert.equal(page.status, 404);
  assert.equal(page.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal(page.headers.get('Cache-Control'), 'no-store');
  assert.equal(await page.text(), '<title>Civgraph Elections</title>', 'no title of the feature');
  const live = await serveElectionsShell(ctx('/elections/live/', { CIVGRAPH_ELECTIONS_POLLS: '1' }));
  assert.equal(live.status, 404, 'each feature has its own switch');
  const data = await pollsRoute(ctx('/_api/elections-preview/polls'));
  assert.equal(data.status, 404);
  assert.equal(data.headers.get('X-Robots-Tag'), 'noindex, nofollow');
});

/** A made-up polls store (the real figures are private, CIVGRAPH_POLLS_DIR): one open pollster, one citation-only. */
const samplePolls = () => memoryBlobStore({
  'polls.json': JSON.stringify({
    schemaVersion: 1, checked: '2026-01-01', datasets: {},
    jurisdictions: {
      'ie-dail': { body: 'dail-eireann', baseElection: 'x', since: '2025-01-01', seats: 10, parties: ['a', 'b', '@others'] },
      'ni-assembly': { body: 'northern-ireland-assembly', baseElection: 'y', since: '2025-01-01', seats: 10, parties: ['a', 'b', '@others'] },
    },
    polls: [
      { id: 'ie-dail:open-co:2026-01-01', jurisdiction: 'ie-dail', pollster: 'open-co', fieldworkEnd: '2026-01-01', figures: { a: 50, b: 40, '@others': 10 }, figuresFrom: 'pollster-report', citations: [{ url: 'https://example.org/1', host: 'example.org' }] },
      { id: 'ni-assembly:closed-co:2026-01-02', jurisdiction: 'ni-assembly', pollster: 'closed-co', fieldworkEnd: '2026-01-02', figures: null, figuresFrom: null, citations: [{ url: 'https://example.org/2', host: 'example.org' }] },
    ],
  }),
  'sources.json': JSON.stringify({ schemaVersion: 1, checked: '2026-01-01', sources: [
    { id: 'open-co', name: 'Open Co', termsClass: 'open' },
    { id: 'closed-co', name: 'Closed Co', termsClass: 'citation-only' },
    { id: 'aggregator', name: 'An aggregator', termsClass: 'open' },
  ] }),
});

test('on: the page and the polls from the polls store, one jurisdiction at a time', async () => {
  const on = { CIVGRAPH_ELECTIONS_POLLS: '1', ELECTIONS_POLLS: samplePolls() };
  const page = await serveElectionsShell(ctx('/elections/polls/', on));
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal(await page.text(), '<title>Polls and projections - Civgraph Elections</title>');
  const res = await pollsRoute(ctx('/_api/elections-preview/polls?j=ni-assembly', on));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  const body = await res.json();
  assert.deepEqual(Object.keys(body.jurisdictions), ['ni-assembly']);
  assert.deepEqual(body.polls.map((/** @type {any} */ p) => p.id), ['ni-assembly:closed-co:2026-01-02']);
  assert.deepEqual(body.sources.map((/** @type {any} */ s) => s.id), ['closed-co', 'aggregator'], "this jurisdiction's pollsters, then the aggregators");
  assert.equal((await pollsRoute(ctx('/_api/elections-preview/polls?j=nowhere', on))).status, 400);
});

test('on without the polls store, or with an empty one: 503, never figures from the bundle', async () => {
  assert.equal((await pollsRoute(ctx('/_api/elections-preview/polls', { CIVGRAPH_ELECTIONS_POLLS: '1' }))).status, 503);
  assert.equal((await pollsRoute(ctx('/_api/elections-preview/polls', { CIVGRAPH_ELECTIONS_POLLS: '1', ELECTIONS_POLLS: memoryBlobStore() }))).status, 503);
  assert.equal((await pollsRoute(ctx('/_api/elections-preview/polls', { ELECTIONS_POLLS: samplePolls() }))).status, 404, 'the switch still decides');
});

const POLLS_DIR = pollsDir();
test('on with the private polls (CIVGRAPH_POLLS_DIR): citations everywhere, figures only where the terms allow',
  { skip: POLLS_DIR ? false : 'CIVGRAPH_POLLS_DIR is not set (or has no polls.json): the private polls are not served in this run' }, async () => {
    const on = { CIVGRAPH_ELECTIONS_POLLS: '1', ELECTIONS_POLLS: fsBlobStore(/** @type {string} */ (POLLS_DIR)) };
    const body = await (await pollsRoute(ctx('/_api/elections-preview/polls?j=ni-assembly', on))).json();
    assert.ok(body.polls.length > 0 && body.polls.every((/** @type {any} */ p) => p.jurisdiction === 'ni-assembly' && p.citations.length));
    const terms = new Map(body.sources.map((/** @type {any} */ s) => [s.id, s.termsClass]));
    for (const p of body.polls) if (p.figures) assert.ok(['open', 'silent'].includes(terms.get(p.pollster)), p.id);
    assert.ok(body.polls.filter((/** @type {any} */ p) => p.pollster === 'lucidtalk').every((/** @type {any} */ p) => p.figures === null), 'LucidTalk: citations only');
  });

// ------------------------------------------------------------------ election night (O-D)

const liveSetup = {
  op: 'setup',
  election: {
    key: 'sample-assembly__2027-05-06', title: 'Sample Assembly election', body: 'sample', previousTitle: null, layerId: null,
    contests: [{ slug: 'north', name: 'North', featureName: 'NORTH', seats: 1, quota: 501, valid: 1000, electorate: null, previous: { P: 1 },
      candidates: [{ name: 'A', party: 'P', colour: null }, { name: 'B', party: 'Q', colour: null }] }],
  },
};
const post = (/** @type {unknown} */ body, /** @type {Record<string, unknown>} */ env, email = 'operator@example.test') => /** @type {any} */ ({
  request: new Request('https://example.test/_api/contributions/live-count', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Cf-Access-Authenticated-User-Email': email }, body: JSON.stringify(body),
  }),
  env: { CIVGRAPH_TEST_TRUST_EMAIL_HEADER: 'true', ...env },
  waitUntil: () => {},
});

test('election night: off by default, its page, its data and its entry form answer 404', async () => {
  const { onRequestGet: liveRoute } = await import('@civgraph/api/handlers/elections-preview/live.js');
  const { onRequestPost: enter } = await import('@civgraph/api/handlers/contributions/live-count.js');
  const store = memoryBlobStore();
  assert.equal((await serveElectionsShell(ctx('/elections/live/'))).status, 404);
  assert.equal((await serveElectionsShell(ctx('/elections/live/belfast-east/'))).status, 404);
  assert.equal((await liveRoute(ctx('/_api/elections-preview/live', { ELECTIONS_LIVE: store }))).status, 404);
  assert.equal((await enter(post({ election: 'x-1', events: [liveSetup] }, { ELECTIONS_LIVE: store, CIVGRAPH_ADMINS: 'operator@example.test' }))).status, 404);
  assert.equal((await serveElectionsShell(ctx('/elections/live/', { CIVGRAPH_ELECTIONS_LIVE: '1' }))).status, 200);
});

test('election night: only an admin or a named operator enters counts; the store keeps the document and a log', async () => {
  const { onRequestGet: liveRoute } = await import('@civgraph/api/handlers/elections-preview/live.js');
  const { onRequestPost: enter } = await import('@civgraph/api/handlers/contributions/live-count.js');
  const store = memoryBlobStore();
  const on = { CIVGRAPH_ELECTIONS_LIVE: '1', ELECTIONS_LIVE: store };
  const key = liveSetup.election.key;
  assert.equal((await enter(post({ election: key, events: [liveSetup] }, on))).status, 403, 'nobody is an operator until named');
  assert.equal((await enter(post({ election: key, events: [liveSetup] }, { ...on, CIVGRAPH_LIVE_OPERATORS: 'someone@example.test' }))).status, 403);
  const ops = { ...on, CIVGRAPH_LIVE_OPERATORS: 'operator@example.test' };
  const set = await enter(post({ election: key, events: [liveSetup] }, ops));
  assert.equal(set.status, 200);
  assert.equal((await set.json()).version, 1);
  const bad = await enter(post({ election: key, version: 1, events: [{ op: 'count', contest: 'north', n: 2, totals: [1, 2] }] }, ops));
  assert.equal(bad.status, 422);
  assert.match((await bad.json()).error, /cannot come before count 1/);
  assert.equal((await enter(post({ election: key, version: 0, events: [{ op: 'declare', contest: 'north' }] }, ops))).status, 409, 'a stale version');
  const ok = await enter(post({ election: key, version: 1, events: [{ op: 'count', contest: 'north', n: 1, totals: [600, 400], elected: [0] }] }, ops));
  assert.equal(ok.status, 200);
  const read = await (await liveRoute(ctx(`/_api/elections-preview/live?e=${key}`, on))).json();
  assert.equal(read.election.contests.north.status, 'declared');
  assert.equal(read.election.version, 2);
  const list = await (await liveRoute(ctx('/_api/elections-preview/live', on))).json();
  assert.deepEqual(list.elections.map((/** @type {any} */ e) => e.key), [key]);
  const log = await store.json(`live-log/${key}/000002`);
  assert.equal(/** @type {any} */ (log).by, 'operator@example.test');
  assert.equal((await liveRoute(ctx('/_api/elections-preview/live?e=nope', on))).status, 404);
  assert.equal((await liveRoute(ctx('/_api/elections-preview/live', { CIVGRAPH_ELECTIONS_LIVE: '1' }))).status, 503, 'no store bound');
});
