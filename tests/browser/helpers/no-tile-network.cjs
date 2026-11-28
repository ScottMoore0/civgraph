/**
 * The browser suites' `test` and `expect`: Playwright's, with no request reaching a map tile server.
 *
 * Every spec in tests/browser/ and tests/catalogue/ takes `test` and `expect` from here, not from
 * '@playwright/test' (tests/unit/browser-specs-no-tile-network.test.mjs holds them to it). Until
 * 28 Nov 2026 about 36 of the 51 browser specs fetched OpenStreetMap's tiles from
 * tile.openstreetmap.org on every run: the OSMF tile policy asks for no heavy automated use, and a
 * slow tile server kept maps from settling within a spec's wait.
 *
 * In every browser context a spec uses (the `context` fixture, and any it makes with
 * browser.newContext):
 *   - every host the base map code can contact (packages/map/src/renderer/basemap.mjs
 *     basemapHosts) is answered here: a vector style address with an empty style, anything else
 *     with a blank 1x1 PNG;
 *   - service workers are blocked unless a spec asks for them (test.use({ serviceWorkers: 'allow' })):
 *     the map's worker fetches tiles itself (site/sw.js isTileUrl), out of the routes' reach. A
 *     spec that allows them is watched but not answered (routes would stop the worker controlling
 *     the page), so it fails if it asks a tile server for anything;
 *   - the guard: a request to any other host that looks like a tile server is refused, and so the
 *     test fails, as it does when a response from a tile host came from a real server (a spec's
 *     own page.route that continued it to the network). A spec may still answer the tile hosts
 *     itself with page.route, which comes first (tests/browser/basemap.spec.cjs counts them).
 */
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const base = require('@playwright/test');

const BASEMAP_MODULE = path.join(__dirname, '..', '..', '..', 'packages', 'map', 'src', 'renderer', 'basemap.mjs');
const BLANK_TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const EMPTY_STYLE = JSON.stringify({ version: 8, sources: {}, layers: [] });

/** A host that looks like a map tile server, whether or not the base map code names it today. */
const TILE_LIKE_HOST = /(^|[.-])tiles?\d*[.-]|(^|\.)basemaps?[.-]|cartocdn|arcgisonline|tiles\.arcgis|stamen|stadiamaps|thunderforest|maptiler|mapbox/i;

/** @type {Promise<Set<string>> | null} */
let hostsPromise = null;
/** The base map code's hosts, read once per worker. */
function basemapHosts() {
  hostsPromise ||= import(pathToFileURL(BASEMAP_MODULE).href).then((m) => new Set(m.basemapHosts()));
  return hostsPromise;
}

/** The problems the guard found in the current test, from every context it watches. @type {string[]} */
const problems = [];
/** The guard's checks still running (a response's server address is asked for asynchronously). @type {Set<Promise<void>>} */
const pending = new Set();
const guarded = new WeakSet();

/**
 * Answers the base map hosts in a context and watches it for any tile request that escapes.
 * @param {import('@playwright/test').BrowserContext} context
 */
async function guardTiles(context, { routes = true } = {}) {
  if (guarded.has(context)) return;
  guarded.add(context);
  const hosts = await basemapHosts();
  if (routes) await answerTileHosts(context, hosts);
  watchResponses(context, hosts);
}

/**
 * The stand-ins and the refusal of unknown tile hosts.
 * @param {import('@playwright/test').BrowserContext} context
 * @param {Set<string>} hosts
 */
async function answerTileHosts(context, hosts) {
  await context.route((url) => hosts.has(url.hostname), (route) => {
    const { pathname } = new URL(route.request().url());
    return pathname.startsWith('/styles/')
      ? route.fulfill({ contentType: 'application/json', body: EMPTY_STYLE })
      : route.fulfill({ contentType: 'image/png', body: BLANK_TILE });
  });
  await context.route((url) => !hosts.has(url.hostname) && TILE_LIKE_HOST.test(url.hostname), (route) => {
    problems.push(`unrouted tile request: ${route.request().url()}`);
    return route.abort('blockedbyclient');
  });
}

/**
 * Fails the test on a tile host's response that came from a real server.
 * @param {import('@playwright/test').BrowserContext} context
 * @param {Set<string>} hosts
 */
function watchResponses(context, hosts) {
  context.on('response', (response) => {
    let host = '';
    try { host = new URL(response.url()).hostname; } catch { return; }
    if (!hosts.has(host) && !TILE_LIKE_HOST.test(host)) return;
    // A fulfilled route has no server address; a response from the network has one.
    const check = response.serverAddr().catch(() => null).then((addr) => {
      if (addr) problems.push(`tile request reached ${addr.ipAddress}: ${response.url()}`);
    });
    pending.add(check);
    void check.finally(() => pending.delete(check));
  });
}

/**
 * The running test's service-worker option, while its body runs (null outside one): contexts a
 * spec makes take the suite's options, this one included, unless it passes its own.
 * @type {string | null}
 */
let testServiceWorkers = null;

const test = base.test.extend({
  // Blocked unless a spec asks for them: a service worker's requests pass no route.
  serviceWorkers: ['block', { option: true }],

  // Contexts a spec makes itself (browser.newContext in a test's body) get the same stand-ins. The
  // test's own context is made before its body runs, and is guarded by noTileNetwork below.
  browser: [async ({ browser }, use) => {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (options = {}) => {
      const context = await newContext(options);
      if (testServiceWorkers !== null) {
        await guardTiles(context, { routes: (options.serviceWorkers || testServiceWorkers) !== 'allow' });
      }
      return context;
    };
    await use(browser);
    browser.newContext = newContext;
  }, { scope: 'worker' }],

  // With service workers allowed, routes would keep the worker from controlling the page (Chromium
  // bypasses service workers while requests are intercepted), so such a spec (only
  // retired-service-worker.spec.cjs, which asks for no tiles) is watched, not answered.
  noTileNetwork: [async ({ context, serviceWorkers }, use) => {
    problems.length = 0;
    await guardTiles(context, { routes: serviceWorkers !== 'allow' });
    testServiceWorkers = serviceWorkers;
    try {
      await use(undefined);
    } finally {
      testServiceWorkers = null;
    }
    await Promise.all([...pending]);
    const found = problems.splice(0);
    base.expect(found, 'no request reaches a map tile server (tests/browser/helpers/no-tile-network.cjs)').toEqual([]);
  }, { auto: true }]
});

module.exports = { test, expect: base.expect, guardTiles, TILE_LIKE_HOST };
