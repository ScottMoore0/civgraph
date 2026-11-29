/**
 * The Elections app's page titles before any script runs (plan step 1.3): the route's title from
 * the shared routes module, the names from the records, written into the shell; the app sets the
 * same title once its view has drawn.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { APP_NAME, TOOL_TITLES, contestTitle, documentTitle, parseElectionsRoute as parseRoute, routeTitle } from '../../packages/core/src/elections-app-routes.mjs';
import { ELECTIONS_APP_NOINDEX, routeNames, serveElectionsShell, withTitle } from '../../packages/api/src/handlers/elections/app-head.js';
import { ELECTIONS_API, ELECTION_CARDS } from '../../packages/api/src/queries/elections.js';

/** A record store answering the named queries from a table of answers. */
const store = (/** @type {Map<string, (p: unknown[]) => Record<string, unknown> | null>} */ answers) => ({
  first: async (/** @type {string} */ sql, /** @type {unknown[]} */ params) => (answers.get(sql) || (() => null))(params),
  all: async () => [],
});

const answers = new Map([
  [ELECTION_CARDS.slugFor, (/** @type {unknown[]} */ [v]) => (v === 'dail-eireann-1927-09-15' || v === 'dail-eireann__1927-09-15' ? { slug: 'dail-eireann-1927-09-15' } : null)],
  [ELECTION_CARDS.head, () => ({ title: 'September 1927 Irish general election', key: 'dail-eireann__1927-09-15' })],
  [ELECTIONS_API.contestNameBySlug, (/** @type {unknown[]} */ [, slug]) => (slug === 'cork-borough' ? { name: 'Cork Borough' } : null)],
  [ELECTIONS_API.bodyName, () => ({ body: 'Dáil Éireann' })],
  [ELECTIONS_API.areaName, () => ({ name: 'Belfast East' })],
]);

test('each route has the title its view sets', async () => {
  const db = /** @type {any} */ (store(answers));
  const title = async (/** @type {string} */ path) => documentTitle(routeTitle(parseRoute(path), await routeNames(db, parseRoute(path))));
  assert.equal(await title('/elections/'), APP_NAME);
  assert.equal(await title('/elections/dail-eireann-1927-09-15/'), 'September 1927 Irish general election - Civgraph Elections');
  assert.equal(await title('/elections/dail-eireann-1927-09-15/cork-borough/'), `${contestTitle('Cork Borough', 'September 1927 Irish general election')} - Civgraph Elections`);
  assert.equal(await title('/elections/body/dail-eireann/'), 'Dáil Éireann - Civgraph Elections');
  assert.equal(await title('/elections/area/belfast-east/'), 'Belfast East - Civgraph Elections');
  assert.equal(await title('/elections/pivot/'), 'Pivot tables - Civgraph Elections');
  assert.equal(await title('/apps/elections/swing/'), 'Swingometer - Civgraph Elections');
  // A name the records do not hold leaves the app's name (the app says "not found" itself).
  assert.equal(await title('/elections/no-such-election/'), APP_NAME);
  assert.equal(await title('/elections/dail-eireann-1927-09-15/no-such-contest/'), 'September 1927 Irish general election - Civgraph Elections');
});

test('the tools\' titles are the ones their views give (one wording: the shared module)', () => {
  for (const [view, file, pattern] of /** @type {Array<[keyof typeof TOOL_TITLES, string, RegExp]>} */ ([
    ['pivot', 'views/pivot.js', /return 'Pivot tables';/],
    ['swing', 'views/swing.js', /return 'Swingometer';/],
  ])) {
    assert.match(readFileSync(new URL(`../../site/apps/elections/${file}`, import.meta.url), 'utf8'), pattern, view);
    assert.ok(String(pattern).includes(TOOL_TITLES[view]), view);
  }
  assert.equal(TOOL_TITLES.byelections, 'By-elections and vacancies');
  assert.equal(TOOL_TITLES.control, 'Council control');
  assert.equal(TOOL_TITLES.methods, 'How the figures are worked out');
});

test('the shell gets the title, escaped, in <title> and the share tags; nothing else changes', () => {
  const shell = '<head><title>Civgraph Elections</title><meta property="og:title" content="Civgraph Elections"><meta name="twitter:title" content="Civgraph Elections"><meta name="robots" content="noindex"></head>';
  const out = withTitle(shell, 'Down & "Out" - Civgraph Elections');
  assert.match(out, /<title>Down &amp; &quot;Out&quot; - Civgraph Elections<\/title>/);
  assert.match(out, /og:title" content="Down &amp; &quot;Out&quot; - Civgraph Elections"/);
  assert.match(out, /twitter:title" content="Down &amp;/);
  assert.match(out, /<meta name="robots" content="noindex">/);
  // The real shell has a <title> to replace.
  assert.match(readFileSync(new URL('../../site/apps/elections/index.html', import.meta.url), 'utf8'), /<title>Civgraph Elections<\/title>/);
});

test('the Function serves the shell with the title, and keeps the app out of search engines until it is public', async () => {
  const env = {
    ASSETS: { fetch: async () => new Response('<title>Civgraph Elections</title>', { status: 200 }) },
  };
  const res = await serveElectionsShell(/** @type {any} */ ({ request: new Request('https://example.test/elections/pivot/'), env, waitUntil: () => {} }));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '<title>Pivot tables - Civgraph Elections</title>');
  assert.equal(ELECTIONS_APP_NOINDEX, true, 'not public yet (owner)');
  assert.equal(res.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  // No records binding: the app's name, never an error.
  const home = await serveElectionsShell(/** @type {any} */ ({ request: new Request('https://example.test/elections/dail-eireann-1927-09-15/'), env, waitUntil: () => {} }));
  assert.equal(await home.text(), '<title>Civgraph Elections</title>');
});
