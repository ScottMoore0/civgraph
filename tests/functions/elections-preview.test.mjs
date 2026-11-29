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
  for (const name of [...Object.values(PREVIEW_SWITCHES), 'ELECTIONS_LIVE']) assert.doesNotMatch(wrangler, new RegExp(name), `${name} is not in wrangler.toml`);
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

test('on: the page and the polls, with citations, figures only where the terms allow', async () => {
  const on = { CIVGRAPH_ELECTIONS_POLLS: '1' };
  const page = await serveElectionsShell(ctx('/elections/polls/', on));
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal(await page.text(), '<title>Polls and projections - Civgraph Elections</title>');
  const res = await pollsRoute(ctx('/_api/elections-preview/polls?j=ni-assembly', on));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(Object.keys(body.jurisdictions), ['ni-assembly']);
  assert.ok(body.polls.length > 0 && body.polls.every((/** @type {any} */ p) => p.jurisdiction === 'ni-assembly' && p.citations.length));
  const terms = new Map(body.sources.map((/** @type {any} */ s) => [s.id, s.termsClass]));
  for (const p of body.polls) if (p.figures) assert.ok(['open', 'silent'].includes(terms.get(p.pollster)), p.id);
  assert.ok(body.polls.filter((/** @type {any} */ p) => p.pollster === 'lucidtalk').every((/** @type {any} */ p) => p.figures === null), 'LucidTalk: citations only');
  assert.equal((await pollsRoute(ctx('/_api/elections-preview/polls?j=nowhere', on))).status, 400);
});
