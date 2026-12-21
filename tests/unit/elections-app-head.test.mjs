/**
 * The Elections app's page titles before any script runs (plan step 1.3): the route's title from
 * the shared routes module, the names from the records, written into the shell; the app sets the
 * same title once its view has drawn.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { APP_NAME, TOOL_TITLES, contestTitle, documentTitle, parseElectionsRoute as parseRoute, routeTitle } from '@civgraph/core/elections-app-routes.mjs';
import { ELECTIONS_APP_NOINDEX, routeHead, routeNames, serveElectionsShell, withHead, withTitle } from '@civgraph/api/handlers/elections/app-head.js';
import { APP_DESCRIPTION, routePath } from '@civgraph/core/elections-app-routes.mjs';
import { ELECTIONS_API, ELECTION_CARDS } from '@civgraph/api/queries/elections.js';

/** A record store answering the named queries from a table of answers. */
const store = (/** @type {Map<string, (p: unknown[]) => Record<string, unknown> | null>} */ answers) => ({
  first: async (/** @type {string} */ sql, /** @type {unknown[]} */ params) => (answers.get(sql) || (() => null))(params),
  all: async () => [],
});

const answers = new Map([
  [ELECTION_CARDS.slugFor, (/** @type {unknown[]} */ [v]) => (v === 'dail-eireann-1927-09-15' || v === 'dail-eireann__1927-09-15' ? { slug: 'dail-eireann-1927-09-15' } : null)],
  [ELECTION_CARDS.head, () => ({ title: 'September 1927 Irish general election', key: 'dail-eireann__1927-09-15', date: '1927-09-15', body: 'Dáil Éireann' })],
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
  assert.equal(TOOL_TITLES.byelections, 'Bye-elections and vacancies');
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

test('the Function serves the shell with the title, and no noindex now the app is public', async () => {
  const env = {
    ASSETS: { fetch: async () => new Response('<title>Civgraph Elections</title>', { status: 200 }) },
  };
  const res = await serveElectionsShell(/** @type {any} */ ({ request: new Request('https://example.test/elections/pivot/'), env, waitUntil: () => {} }));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '<title>Pivot tables - Civgraph Elections</title>');
  assert.equal(ELECTIONS_APP_NOINDEX, false, 'public (owner)');
  assert.equal(res.headers.get('X-Robots-Tag'), null);
  // No records binding: the app's name, never an error.
  const home = await serveElectionsShell(/** @type {any} */ ({ request: new Request('https://example.test/elections/dail-eireann-1927-09-15/'), env, waitUntil: () => {} }));
  assert.equal(await home.text(), '<title>Civgraph Elections</title>');
});

// ------------------------------------------------------------------ the head (w46-elections-ready)
// Plan step 1.3 / checklist item 9: each page's description, canonical address and share tags
// served without JavaScript; the app's pages are canonical (owner O1).

test('each route has one canonical address under /elections/, with no query, at the election\'s own slug', async () => {
  const db = /** @type {any} */ (store(answers));
  const head = async (/** @type {string} */ path, search = '') => {
    const route = parseRoute(path, search);
    return routeHead(route, await routeNames(db, route), { origin: 'https://civgraph.net', structured: true });
  };
  assert.equal((await head('/elections/')).canonical, 'https://civgraph.net/elections/');
  assert.equal((await head('/apps/elections/pivot/', '?body=dail-eireann')).canonical, 'https://civgraph.net/elections/pivot/');
  // An election asked for by its key is known by its slug.
  assert.equal((await head('/elections/dail-eireann__1927-09-15/')).canonical, 'https://civgraph.net/elections/dail-eireann-1927-09-15/');
  assert.equal((await head('/elections/dail-eireann-1927-09-15/cork-borough/')).canonical, 'https://civgraph.net/elections/dail-eireann-1927-09-15/cork-borough/');
  assert.equal((await head('/elections/body/dail-eireann/')).canonical, 'https://civgraph.net/elections/body/dail-eireann/');
  assert.equal(routePath(parseRoute('/elections/person/a b/')), '/elections/person/a%20b/');
});

test('a record page gets its own description and structured data; a page whose names are missing gets the app\'s', async () => {
  const db = /** @type {any} */ (store(answers));
  const route = parseRoute('/elections/dail-eireann-1927-09-15/cork-borough/');
  const h = routeHead(route, await routeNames(db, route), { origin: 'https://civgraph.net', structured: true });
  assert.equal(h.title, `${contestTitle('Cork Borough', 'September 1927 Irish general election')} - Civgraph Elections`);
  assert.equal(h.description, 'Cork Borough at the September 1927 Irish general election: the candidates, their votes and the count, with the sources of each figure.');
  assert.deepEqual(h.jsonLd, {
    '@context': 'https://schema.org', '@type': 'Event', name: contestTitle('Cork Borough', 'September 1927 Irish general election'),
    url: 'https://civgraph.net/elections/dail-eireann-1927-09-15/cork-borough/', description: h.description, startDate: '1927-09-15',
    location: { '@type': 'Place', name: 'Cork Borough' }, organizer: { '@type': 'Organization', name: 'Dáil Éireann' },
  });
  const missing = parseRoute('/elections/no-such-election/');
  const m = routeHead(missing, await routeNames(db, missing), { origin: 'https://civgraph.net', structured: true });
  assert.equal(m.description, APP_DESCRIPTION);
  assert.equal(m.jsonLd, null);
  // While the app is not public, no structured data at all.
  assert.equal(routeHead(route, await routeNames(db, route), { origin: 'https://civgraph.net', structured: false }).jsonLd, null);
  // The shell's description is the app's (index.template.html), so the home page says the same.
  assert.ok(readFileSync(new URL('../../site/apps/elections/index.template.html', import.meta.url), 'utf8').includes(`<meta name="description" content="${APP_DESCRIPTION}">`));
});

test('withHead fills the tags the shell has, escaped, adds none it lacks, and puts structured data before </head>', () => {
  const head = { title: 'A & B - Civgraph Elections', description: 'About "A" <b>', canonical: 'https://civgraph.net/elections/a/', jsonLd: { '@type': 'Event', name: '</script>' } };
  const full = '<head><title>x</title><meta name="description" content="x"><link rel="canonical" href="https://civgraph.net/elections/"><meta property="og:url" content="https://civgraph.net/elections/"><meta property="og:description" content="x"><meta name="twitter:description" content="x"></head>';
  const out = withHead(full, head);
  assert.match(out, /<title>A &amp; B - Civgraph Elections<\/title>/);
  assert.match(out, /<meta name="description" content="About &quot;A&quot; &lt;b&gt;">/);
  assert.match(out, /<link rel="canonical" href="https:\/\/civgraph.net\/elections\/a\/">/);
  assert.match(out, /og:url" content="https:\/\/civgraph.net\/elections\/a\/"/);
  assert.match(out, /og:description" content="About &quot;A&quot;/);
  assert.match(out, /twitter:description" content="About &quot;A&quot;/);
  assert.match(out, /<script type="application\/ld\+json">\{"@type":"Event","name":"\\u003c\/script>"\}<\/script>\n<\/head>$/);
  // The hidden shell: no canonical or share tags, and none are added.
  const hidden = withHead('<head><title>x</title><meta name="description" content="x"></head>', { ...head, jsonLd: null });
  assert.equal(hidden, '<head><title>A &amp; B - Civgraph Elections</title><meta name="description" content="About &quot;A&quot; &lt;b&gt;"></head>');
});

test('the Function writes the head while the app is hidden: title and description, never structured data', async () => {
  const shell = readFileSync(new URL('../../site/apps/elections/index.template.html', import.meta.url), 'utf8');
  const env = { ASSETS: { fetch: async () => new Response(shell, { status: 200 }) } };
  const res = await serveElectionsShell(/** @type {any} */ ({ request: new Request('https://example.test/elections/pivot/'), env, waitUntil: () => {} }));
  const page = await res.text();
  assert.match(page, /<title>Pivot tables - Civgraph Elections<\/title>/);
  assert.equal(page.includes('application/ld+json'), false, 'a tool page has no structured data');
  // The home page: a WebSite once public, nothing before.
  const home = await (await serveElectionsShell(/** @type {any} */ ({ request: new Request('https://example.test/elections/'), env, waitUntil: () => {} }))).text();
  assert.equal(home.includes('<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite"'), !ELECTIONS_APP_NOINDEX);
  assert.equal(/<link rel="canonical"/.test(page), !ELECTIONS_APP_NOINDEX, 'the canonical link comes with the go-public change set');
});

test('Browse points an election\'s and a contest\'s canonical at the app once the app is public (owner O1), and keeps its own until then', async () => {
  const { recordCanonical } = await import('@civgraph/api/pages/browse-page.js');
  const contest = { slug: 'dail-eireann-1927-09-15-cork-borough', appPath: '/elections/dail-eireann-1927-09-15/cork-borough/' };
  assert.equal(recordCanonical('elections', contest, true), 'https://civgraph.net/elections/dail-eireann-1927-09-15/cork-borough/');
  assert.equal(recordCanonical('elections', contest, false), 'https://civgraph.net/browse/elections/dail-eireann-1927-09-15-cork-borough');
  assert.equal(recordCanonical('elections', contest), ELECTIONS_APP_NOINDEX ? 'https://civgraph.net/browse/elections/dail-eireann-1927-09-15-cork-borough' : 'https://civgraph.net/elections/dail-eireann-1927-09-15/cork-borough/');
  // A grouped year has no page in the app; other types are Browse's own.
  assert.equal(recordCanonical('elections', { slug: 'ni-local-1985' }, true), 'https://civgraph.net/browse/elections/ni-local-1985');
  assert.equal(recordCanonical('persons', { slug: 'a-1', appPath: '/elections/person/a-1/' }, true), 'https://civgraph.net/browse/persons/a-1');
});

// A retired council round (13 Dec 2026): the app lands where the round's Browse page does.
test('a retired round key opens its one by-election, or sends the reader to the list of its by-elections', async () => {
  const LIST = '/browse/#/elections?group=Northern%20Ireland%20councils%20before%201973&kind=by-election&from=1971&to=1971';
  assert.deepEqual({ ...parseRoute('/elections/ni-local-1971/'), query: null }, { view: 'moved', href: LIST, query: null });
  assert.equal(parseRoute('/elections/ni-local__1971/sandy-row/').view, 'moved');
  assert.equal(routePath(parseRoute('/elections/ni-local-1971/')), LIST);
  assert.equal(parseRoute('/elections/ni-local-1940/').election, 'belfast-county-borough-council-1940-02-02');
  assert.equal(parseRoute('/apps/elections/ni-local__1966/').election, 'belfast-county-borough-council__1966-10-05');
  assert.equal(parseRoute('/elections/compare/', '?a=ni-local__1953&b=ni-local__1949').query.get('a'), 'belfast-county-borough-council__1953-08-22');
  assert.equal(parseRoute('/elections/compare/', '?a=ni-local__1953&b=ni-local__1949').query.get('b'), 'ni-local__1949');
  assert.equal(parseRoute('/elections/ni-local-1949/').election, 'ni-local-1949');
  const env = { ASSETS: { fetch: async () => new Response('<title>Civgraph Elections</title>', { status: 200 }) } };
  const res = await serveElectionsShell(/** @type {any} */ ({ request: new Request('https://example.test/elections/ni-local-1971/'), env, waitUntil: () => {} }));
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), `https://example.test${LIST}`);
  const app = readFileSync(new URL('../../site/apps/elections/app.js', import.meta.url), 'utf8');
  assert.match(app, /route\.view === 'moved' && route\.href\) \{[^}]*location\.replace\(route\.href\)/, 'the app follows a moved route');
});
