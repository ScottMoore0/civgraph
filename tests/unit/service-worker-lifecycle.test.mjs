// The root service worker's own lifecycle (sw.js; state-machine catalogue MA-14, worker half).
// sw.js is a classic worker script and cannot import assets/ui/state/machine.js, so its table
// (LIFECYCLE_TRANSITIONS) is inline. This test builds that table with the shared helper, checks
// that the worker's lifecycleMove() agrees with the helper's `can` for every pair of states, and
// drives install and activate in a fake ServiceWorkerGlobalScope: the states it passes through,
// the activation policy (skipWaiting, clients.claim) and which caches activate deletes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { defineMachine } from '@civgraph/ui/assets/state/machine.js';

const SOURCE = readFileSync('site/sw.source.js', 'utf8'); // site/sw.js is this with VERSION stamped by the build
const VERSION = SOURCE.match(/const VERSION = '([^']+)';/)?.[1];
const literal = SOURCE.match(/const LIFECYCLE_TRANSITIONS = (\{[^\n]*\});/)?.[1];

/** The worker's table, as the shared helper reads it. */
function lifecycleMachine() {
  assert.ok(literal, 'LIFECYCLE_TRANSITIONS not found in sw.js');
  const transitions = vm.runInNewContext(`(${literal})`);
  return defineMachine({ name: 'service worker lifecycle', initial: 'parsed', transitions });
}

/** Evaluate sw.js in a fake worker scope; returns its context, handlers, log and warnings. */
function loadWorker(cacheNames = []) {
  const handlers = {};
  const log = [];
  const warnings = [];
  const caches = {
    names: [...cacheNames],
    async keys() { return [...this.names]; },
    async delete(name) { log.push(`delete ${name}`); this.names = this.names.filter((n) => n !== name); return true; },
    async open(name) {
      if (!this.names.includes(name)) this.names.push(name);
      return { async put(url) { log.push(`put ${name} ${url}`); }, async keys() { return []; } };
    },
  };
  const self = {
    location: { origin: 'https://civgraph.net' },
    registration: { scope: 'https://civgraph.net/' },
    clients: { async claim() { log.push('claim'); } },
    async skipWaiting() { log.push('skipWaiting'); },
    addEventListener(type, handler) { handlers[type] = handler; },
  };
  const context = vm.createContext({
    self,
    caches,
    fetch: async () => ({ ok: true }),
    navigator: {},
    URL,
    console: { warn: (message) => warnings.push(message), log() {}, error() {} },
  });
  vm.runInContext(SOURCE, context);
  return { context, handlers, log, warnings, caches };
}

/** Fire a lifecycle event and wait for everything it handed to waitUntil. */
async function fire(handlers, type) {
  const waits = [];
  handlers[type]({ waitUntil: (promise) => waits.push(promise) });
  await Promise.all(waits);
}

test('the inline lifecycle table is a machine the shared helper accepts, with the states sw.js documents', () => {
  const machine = lifecycleMachine();
  assert.deepEqual([...machine.states], ['parsed', 'installing', 'installed', 'activating', 'active']);
  machine.assertPath(['installing', 'installed', 'activating', 'active']);
  // A stopped, installed worker is woken in a fresh global to activate.
  machine.assertPath(['activating', 'active']);
  assert.equal(machine.start('active').done(), true, 'active is the end');
  for (const [from, to] of [['parsed', 'active'], ['installing', 'activating'], ['active', 'installing'], ['installed', 'installing'], ['activating', 'installed']]) {
    assert.equal(machine.can(from, to), false, `${from} -> ${to} must not be a transition`);
  }
});

test('lifecycleMove agrees with the helper for every pair of states: it warns exactly on refused moves, and follows the platform', () => {
  const machine = lifecycleMachine();
  const { context, warnings } = loadWorker();
  assert.equal(vm.runInContext('lifecycleState', context), 'parsed');
  for (const from of machine.states) {
    for (const to of machine.states) {
      vm.runInContext(`lifecycleState = ${JSON.stringify(from)}`, context);
      warnings.length = 0;
      const result = vm.runInContext(`lifecycleMove(${JSON.stringify(to)})`, context);
      assert.equal(result, to, `${from} -> ${to}: the worker takes the platform's move`);
      assert.equal(warnings.length, machine.can(from, to) ? 0 : 1, `${from} -> ${to}: warned iff the table refuses it`);
    }
  }
});

test('install then activate walks the table, applies the activation policy and deletes only retired caches', async () => {
  const current = [`civgraph-root-maplibre-${VERSION}-static`, `civgraph-root-maplibre-${VERSION}-runtime`, `civgraph-root-maplibre-${VERSION}-tiles`];
  const retired = ['civgraph-root-maplibre-root-maplibre-sw-000000000000-static', 'civgraph-root-maplibre-root-maplibre-sw-000000000000-tiles',
    'civgraph-test2-x', 'civgraph-static-v1', 'civgraph-runtime-v1', 'civgraph-fgb-v1', 'civgraph-thumb-v1', 'civgraph-tile-v1'];
  const foreign = ['someone-else', 'civgraph-render-retired'];
  const { context, handlers, log, warnings, caches } = loadWorker([current[1], current[2], ...retired, ...foreign]);
  const states = () => vm.runInContext('lifecycleState', context);

  await fire(handlers, 'install');
  assert.equal(states(), 'installed');
  assert.ok(log.includes('skipWaiting'), 'skipWaiting at install (ACTIVATION_POLICY)');
  assert.ok(!log.includes('claim'));

  await fire(handlers, 'activate');
  assert.equal(states(), 'active');
  assert.ok(log.includes('claim'), 'clients.claim at activate (ACTIVATION_POLICY)');
  assert.deepEqual(log.filter((line) => line.startsWith('delete ')).sort(), retired.map((name) => `delete ${name}`).sort());
  assert.deepEqual([...caches.names].sort(), [...current, ...foreign].sort());
  assert.deepEqual(warnings, []);
});

test('a fresh global woken only to activate takes parsed -> activating without a warning', async () => {
  const { context, handlers, warnings } = loadWorker();
  await fire(handlers, 'activate');
  assert.equal(vm.runInContext('lifecycleState', context), 'active');
  assert.deepEqual(warnings, []);
});

test('cacheVersionOf is the filter activate used before: a root or legacy prefix, not this version', () => {
  const { context } = loadWorker();
  const prefixes = vm.runInContext('LEGACY_ROOT_CACHE_PREFIXES', context);
  const all = vm.runInContext('ALL_CACHES', context);
  const names = [...all, 'civgraph-root-maplibre-old-static', 'civgraph-tile-1', 'other', 'civgraph-proni', ''];
  for (const name of names) {
    const before = prefixes.some((prefix) => name.startsWith(prefix)) && !all.includes(name);
    assert.equal(vm.runInContext(`cacheVersionOf(${JSON.stringify(name)})`, context) === 'retired', before, name);
  }
  for (const name of all) assert.equal(vm.runInContext(`cacheVersionOf(${JSON.stringify(name)})`, context), 'current');
});

test('the build can still stamp VERSION, and the cache names derive from it', () => {
  assert.match(SOURCE, /const VERSION = 'root-maplibre-sw-[^']+';/, 'scripts/build/app-bundle.mjs rewrites this line');
  const { context } = loadWorker();
  assert.deepEqual([...vm.runInContext('ALL_CACHES', context)], [`civgraph-root-maplibre-${VERSION}-static`, `civgraph-root-maplibre-${VERSION}-runtime`, `civgraph-root-maplibre-${VERSION}-tiles`]);
});

// ---------------------------------------------------------------- base map tiles
// The OSMF tile usage policy: honour the tile servers' caching headers; no offline use of
// tile.openstreetmap.org. The worker keeps a tile only while its headers say it is fresh, in a
// cache of its own with at most MAX_TILE_ENTRIES entries.

/** A Cache Storage stand-in that keeps real Responses, keyed by URL, in insertion order. */
function memoryCaches() {
  /** @type {Map<string, Map<string, Response>>} */
  const stores = new Map();
  const keyOf = (/** @type {any} */ req) => (typeof req === 'string' ? req : req.url);
  return {
    stores,
    async keys() { return [...stores.keys()]; },
    async delete(/** @type {string} */ name) { return stores.delete(name); },
    async open(/** @type {string} */ name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = /** @type {Map<string, Response>} */ (stores.get(name));
      return {
        async match(/** @type {any} */ req) { const r = store.get(keyOf(req)); return r ? r.clone() : undefined; },
        async put(/** @type {any} */ req, /** @type {Response} */ res) { store.set(keyOf(req), res); },
        async delete(/** @type {any} */ req) { return store.delete(keyOf(req)); },
        async keys() { return [...store.keys()].map((url) => ({ url })); },
      };
    },
  };
}

/** sw.js in a fake scope whose fetch answers from `answer(url)` (which may throw, as offline). */
function tileWorker(/** @type {(url: string) => Response} */ answer) {
  /** @type {Record<string, Function>} */
  const handlers = {};
  const caches = memoryCaches();
  /** @type {string[]} */
  const fetched = [];
  const self = {
    location: { origin: 'https://civgraph.net' },
    registration: { scope: 'https://civgraph.net/' },
    clients: { async claim() {} },
    async skipWaiting() {},
    addEventListener(/** @type {string} */ type, /** @type {Function} */ handler) { handlers[type] = handler; },
  };
  const context = vm.createContext({
    self, caches, navigator: {}, URL, Headers, Response, Date, Number, Math, String,
    console: { warn() {}, log() {}, error() {} },
    fetch: async (/** @type {any} */ request) => { fetched.push(request.url); return answer(request.url); },
  });
  vm.runInContext(SOURCE, context);
  /** What the worker answers for a URL, or null when it leaves the request to the browser. */
  const get = async (/** @type {string} */ url) => {
    /** @type {Promise<Response> | null} */
    let answered = null;
    handlers['fetch']?.({ request: { url, method: 'GET', mode: 'cors', headers: new Headers() }, respondWith: (/** @type {Promise<Response>} */ p) => { answered = p; } });
    return answered ? await answered : null;
  };
  const tiles = () => caches.stores.get(`civgraph-root-maplibre-${VERSION}-tiles`) || new Map();
  return { context, get, fetched, tiles, caches };
}

const OSM = (/** @type {number} */ n) => `https://tile.openstreetmap.org/12/${n}/1300.png`;
const png = (/** @type {Record<string, string>} */ headers) => new Response('png', { status: 200, headers: { 'content-type': 'image/png', ...headers } });

test('tileLifetimeSeconds follows Cache-Control max-age (less Age), then Expires; no-store, no-cache or no lifetime keep nothing', () => {
  const { context } = tileWorker(() => png({}));
  const lifetime = vm.runInContext('tileLifetimeSeconds', context);
  const life = (/** @type {Record<string, string>} */ h) => lifetime(new Headers(h), Date.parse('2026-11-29T12:00:00Z'));
  assert.equal(life({ 'cache-control': 'max-age=604800' }), 604800);
  assert.equal(life({ 'cache-control': 'public, max-age=86400, stale-while-revalidate=3600', age: '400' }), 86000);
  assert.equal(life({ 'cache-control': 'max-age=60', age: '600' }), 0);
  assert.equal(life({ 'cache-control': 's-maxage=999' }), 0, 's-maxage is for shared caches, not this one');
  assert.equal(life({ 'cache-control': 'no-store, max-age=600' }), 0);
  assert.equal(life({ 'cache-control': 'no-cache' }), 0);
  assert.equal(life({ 'cache-control': 'max-age=0' }), 0);
  assert.equal(life({ expires: 'Sun, 29 Nov 2026 13:00:00 GMT' }), 3600, 'Expires less the time it was fetched');
  assert.equal(life({ expires: 'Sun, 29 Nov 2026 13:00:00 GMT', date: 'Sun, 29 Nov 2026 12:30:00 GMT' }), 1800, 'Expires less Date');
  assert.equal(life({ expires: 'Sun, 29 Nov 2026 11:00:00 GMT' }), 0);
  assert.equal(life({ expires: '0' }), 0);
  assert.equal(life({ 'cache-control': 'max-age=120', expires: 'Mon, 30 Nov 2026 12:00:00 GMT' }), 120, 'max-age wins over Expires');
  assert.equal(life({}), 0, "no lifetime given: left to the browser's HTTP cache");
});

test('a fresh tile is answered from the tile cache; an expired one is fetched again; none is served expired when offline', async () => {
  let online = true;
  let maxAge = 3600;
  const w = tileWorker(() => { if (!online) throw new TypeError('offline'); return png({ 'cache-control': `max-age=${maxAge}` }); });
  assert.equal((await w.get(OSM(1)))?.status, 200);
  assert.equal(w.fetched.length, 1);
  assert.equal(w.tiles().size, 1, 'kept in the tile cache');
  assert.ok(!w.caches.stores.get(`civgraph-root-maplibre-${VERSION}-static`)?.size, 'tiles no longer share the static cache');
  assert.equal((await w.get(OSM(1)))?.status, 200);
  assert.equal(w.fetched.length, 1, 'fresh: no second request to the tile server');
  const stamp = Number(w.tiles().get(OSM(1))?.headers.get('x-civgraph-tile-expires'));
  assert.ok(stamp > Date.now() + 3500 * 1000 && stamp <= Date.now() + 3600 * 1000, 'fresh for its max-age');
  // Past its max-age: asked for again (the browser's HTTP cache revalidates it with the server).
  w.tiles().set(OSM(1), png({ 'x-civgraph-tile-expires': String(Date.now() - 1) }));
  await w.get(OSM(1));
  assert.equal(w.fetched.length, 2, 'expired: fetched again');
  // Expired and offline: the 503, never the expired tile, and the expired copy is gone.
  w.tiles().set(OSM(1), png({ 'x-civgraph-tile-expires': String(Date.now() - 1) }));
  online = false;
  assert.equal((await w.get(OSM(1)))?.status, 503);
  assert.equal(w.tiles().has(OSM(1)), false);
  // max-age=0 is not kept, and drops an older copy of the tile.
  online = true;
  w.tiles().set(OSM(2), png({ 'x-civgraph-tile-expires': String(Date.now() - 1) }));
  maxAge = 0;
  await w.get(OSM(2));
  assert.equal(w.tiles().has(OSM(2)), false);
});

test('failed, opaque or lifetime-less tile answers are not kept; tile.openstreetmap.de alike; OpenFreeMap and others are not intercepted', async () => {
  const w = tileWorker((url) => {
    if (url.includes('/404/')) return new Response('', { status: 404, headers: { 'cache-control': 'max-age=600' } });
    if (url.includes('/none/')) return png({});
    return png({ 'cache-control': 'max-age=600' });
  });
  await w.get('https://tile.openstreetmap.org/404/1/1.png');
  await w.get('https://tile.openstreetmap.org/none/1/1.png');
  assert.equal(w.tiles().size, 0);
  await w.get('https://tile.openstreetmap.de/12/1/1.png');
  await w.get('https://a.tile.openstreetmap.org/12/1/1.png');
  assert.equal(w.tiles().size, 2);
  assert.equal(await w.get('https://tiles.openfreemap.org/planet/20261120_001001_pt/12/1/1.pbf'), null, 'left to the browser');
  assert.equal(await w.get('https://example.org/12/1/1.png'), null);
  // An opaque answer's headers cannot be read: never kept.
  const cache = await w.caches.open(`civgraph-root-maplibre-${VERSION}-tiles`);
  await vm.runInContext('keepTile', w.context)(cache, { url: OSM(99) }, { ok: false, type: 'opaque', status: 0, headers: new Headers({ 'cache-control': 'max-age=600' }) }, Date.now());
  assert.equal(w.tiles().has(OSM(99)), false);
});

test('the tile cache is bounded: past MAX_TILE_ENTRIES it is cut back, expired entries first, then the oldest', async () => {
  const w = tileWorker(() => png({ 'cache-control': 'max-age=600' }));
  const max = vm.runInContext('MAX_TILE_ENTRIES', w.context);
  const target = Math.floor(max * vm.runInContext('TILE_TRIM_TO', w.context));
  assert.ok(max >= 100 && max <= 1000, `a few megabytes of tiles at most (${max})`);
  for (let n = 0; n < max; n += 1) await w.get(OSM(n));
  assert.equal(w.tiles().size, max, 'up to the cap, nothing goes');
  // Two expired entries among the newest: they go before any fresh one.
  for (const n of [max - 1, max - 2]) w.tiles().set(OSM(n), png({ 'x-civgraph-tile-expires': '1' }));
  await w.get(OSM(max));
  assert.equal(w.tiles().size, target);
  assert.ok(!w.tiles().has(OSM(max - 1)) && !w.tiles().has(OSM(max - 2)), 'the expired entries went');
  const gone = max + 1 - 2 - target;
  assert.ok(!w.tiles().has(OSM(gone - 1)) && w.tiles().has(OSM(gone)), 'then the oldest, and no more');
  assert.ok(w.tiles().has(OSM(max)), 'the new tile stays');
  for (let n = 0; n < 3 * max; n += 1) await w.get(OSM(10000 + n));
  assert.ok(w.tiles().size <= max);
});

test('base map tiles never come from a Civgraph host', () => {
  const { context } = tileWorker(() => png({}));
  const isTile = (/** @type {string} */ u) => vm.runInContext('isTileUrl', context)(new URL(u));
  assert.equal(isTile('https://tile.openstreetmap.org/1/1/1.png'), true);
  assert.equal(isTile('https://tile.openstreetmap.de/1/1/1.png'), true);
  assert.equal(isTile('https://civgraph.net/tile.openstreetmap.org/1/1/1.png'), false);
  assert.equal(isTile('https://data.civgraph.net/1/1/1.png'), false);
  const tileCode = SOURCE.slice(SOURCE.indexOf('function tileLifetimeSeconds'), SOURCE.indexOf('async function cacheFirstWithCap'));
  assert.doesNotMatch(tileCode, /civgraph\.net|\/render\/tiles/, 'the tile code names no Civgraph address');
});
