// The per-client request limit on every Function that does backend work per request (packages/api/src/rate-limit.js;
// launch audit 29 Nov 2026 finding 5, decision D4, owner approval 3 Dec 2026): a fixed window per address, past which
// the answer is 429 with Retry-After and no-store (JSON on the API, plain text on pages); edge-cache hits given back;
// a fault in the limiter's storage lets the request through and is logged; the limits are RATE_LIMITS of the config.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RATE_LIMITS } from '@civgraph/config';
import { createRateLimiter, isApiPath, isLimitedPath, limitRequest, markEdgeHit, tooManyRequests } from '@civgraph/api/rate-limit.js';
import { onRequest as chain } from '@civgraph/api/middleware.js';
import { SPEECH_EDGE } from '@civgraph/api/handlers/speeches/_edge.js';
import { cachedJson } from '@civgraph/api/handlers/_records.js';
import { SECURITY_HEADERS } from '@civgraph/api/security-headers.js';

const T0 = 1_000_000;

/**
 * A middleware context: a request from `ip` to `path`, and a route that answers 200 (marking an edge hit when `hit`).
 * @param {string} path @param {string} ip @param {{ hit?: boolean, routed?: { n: number } }} [opts]
 */
function ctx(path, ip, opts = {}) {
  const headers = ip ? { 'CF-Connecting-IP': ip } : undefined;
  /** @type {{ request: Request, data: Record<string, unknown>, next: () => Promise<Response> }} */
  const c = {
    request: new Request(new URL(path, 'https://civgraph.net').toString(), { headers }),
    data: {},
    next: async () => {
      if (opts.routed) opts.routed.n += 1;
      if (opts.hit) markEdgeHit(c);
      return new Response('{}', { status: 200 });
    },
  };
  return c;
}

test('config: 300 a minute in general, the speech search keeps its tighter 40, and the speech limiter reads it', () => {
  assert.deepEqual({ ...RATE_LIMITS.general }, { windowMs: 60_000, max: 300, tracked: 20_000 });
  assert.equal(RATE_LIMITS.speechSearch.max, 40);
  assert.ok(RATE_LIMITS.speechSearch.max < RATE_LIMITS.general.max);
  assert.equal(SPEECH_EDGE.rate, RATE_LIMITS.speechSearch);
});

test('limiter: under the limit ok; over it refused with the seconds left in the window', () => {
  const rl = createRateLimiter({ windowMs: 60_000, max: 3, tracked: 100 });
  for (let i = 0; i < 3; i++) assert.deepEqual(rl.take('1.2.3.4', T0 + i), { ok: true, retryAfter: 0 });
  assert.deepEqual(rl.take('1.2.3.4', T0 + 15_000), { ok: false, retryAfter: 45 });
  assert.deepEqual(rl.take('1.2.3.4', T0 + 59_900), { ok: false, retryAfter: 1 }, 'never less than a second');
  assert.equal(rl.take('5.6.7.8', T0 + 15_000).ok, true, 'each address has its own count');
});

test('limiter: a new window starts the count again', () => {
  const rl = createRateLimiter({ windowMs: 60_000, max: 2, tracked: 100 });
  rl.take('a', T0); rl.take('a', T0 + 1);
  assert.equal(rl.take('a', T0 + 2).ok, false);
  assert.equal(rl.take('a', T0 + 60_000).ok, true, 'the next window');
  assert.equal(rl.take('a', T0 + 60_001).ok, true);
  assert.equal(rl.take('a', T0 + 60_002).ok, false);
});

test('limiter: a refund gives back a slot in its own window only', () => {
  const rl = createRateLimiter({ windowMs: 60_000, max: 1, tracked: 100 });
  rl.take('a', T0);
  rl.refund('a', T0);
  assert.equal(rl.take('a', T0 + 1).ok, true, 'the refunded slot is free again');
  rl.refund('a', T0 - 1);
  assert.equal(rl.take('a', T0 + 2).ok, false, 'a slot from before this window is not refunded into it');
  rl.refund('nobody', T0);
});

test('limiter: storage failure lets the request through and logs it once a window', () => {
  /** @type {unknown[]} */
  const logged = [];
  const broken = {
    get() { throw new Error('store down'); },
    set() { throw new Error('store down'); },
    delete() { throw new Error('store down'); },
    get size() { return 0; },
    entries() { return new Map().entries(); },
  };
  const rl = createRateLimiter({ windowMs: 60_000, max: 1, tracked: 100 }, { store: /** @type {any} */ (broken), log: (m, e) => logged.push([m, e]) });
  for (let i = 0; i < 5; i++) assert.deepEqual(rl.take('a', T0 + i), { ok: true, retryAfter: 0 });
  rl.refund('a', T0 + 10);
  assert.equal(logged.length, 1, 'logged once in the window');
  rl.take('a', T0 + 60_000);
  assert.equal(logged.length, 2, 'and again in the next');
});

test('429: JSON with Retry-After and no-store on the API; plain text on pages', async () => {
  const api = tooManyRequests(12, true);
  assert.equal(api.status, 429);
  assert.equal(api.headers.get('Retry-After'), '12');
  assert.equal(api.headers.get('Cache-Control'), 'no-store');
  assert.match(String(api.headers.get('Content-Type')), /^application\/json/);
  assert.equal((await api.json()).retryAfter, 12);
  const page = tooManyRequests(3, false);
  assert.equal(page.status, 429);
  assert.equal(page.headers.get('Retry-After'), '3');
  assert.equal(page.headers.get('Cache-Control'), 'no-store');
  assert.match(String(page.headers.get('Content-Type')), /^text\/plain/);
});

test('paths: the API and the per-request pages are counted; static-like routes are not', () => {
  for (const p of ['/_api/elections', '/api/v1/persons/x', '/browse/persons/p1', '/data/browse/x.json', '/render/metadata/elections-test2.json',
    '/id/p1', '/proni', '/proni/D1234', '/qub', '/libraries/x', '/elections', '/agent/maps-index.json']) assert.ok(isLimitedPath(p), p);
  for (const p of ['/404', '/design-system', '/apiary', '/browse-old', '/']) assert.ok(!isLimitedPath(p), p);
  assert.ok(isApiPath('/_api/x') && isApiPath('/api/v1/x') && !isApiPath('/browse/x'));
});

test('middleware: past the limit a 429 before the route runs; cache hits are not counted', async () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 2, tracked: 100 });
  const routed = { n: 0 };
  const run = (/** @type {string} */ path, ip = '9.9.9.9', hit = false) => limitRequest(ctx(path, ip, { hit, routed }), { limiter });
  assert.equal((await run('/_api/elections?a=1')).status, 200);
  for (let i = 0; i < 5; i++) assert.equal((await run('/_api/elections?a=1', '9.9.9.9', true)).status, 200, 'an edge hit is given back');
  assert.equal((await run('/_api/elections?a=2')).status, 200);
  const limited = await run('/_api/elections?a=3');
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Cache-Control'), 'no-store');
  assert.ok(Number(limited.headers.get('Retry-After')) >= 1);
  assert.match(String(limited.headers.get('Content-Type')), /^application\/json/);
  assert.equal(routed.n, 7, 'the refused request never reached the route');
  assert.match(String((await run('/browse/persons/p1')).headers.get('Content-Type')), /^text\/plain/, 'a page gets plain text');
  assert.equal((await run('/_api/elections', '8.8.8.8')).status, 200, 'another address');
  assert.equal((await run('/_api/elections', '')).status, 200, 'no client address (a local run) is not counted');
  assert.equal((await run('/design-system')).status, 200, 'a path without backend work is not counted');
});

test('middleware chain: security headers outermost, so a 429 carries them', async () => {
  assert.equal(chain.length, 2);
  // the shared limiter, driven past its limit by one address
  const ip = '203.0.113.7';
  /** @type {Response | null} */
  let last = null;
  for (let i = 0; i <= RATE_LIMITS.general.max; i++) {
    const c = ctx(`/_api/elections?i=${i}`, ip);
    const inner = /** @type {(c: any) => Promise<Response>} */ (chain[1]);
    const outer = /** @type {(c: any) => Promise<Response>} */ (chain[0]);
    last = await outer({ ...c, next: () => inner(c) });
  }
  assert.equal(last?.status, 429);
  for (const name of Object.keys(SECURITY_HEADERS)) assert.ok(last?.headers.has(name), name);
});

test('records answers: an edge-cache hit (cachedJson) marks the request, a rebuild does not', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  /** @type {Map<string, Response>} */
  const store = new Map();
  const cache = {
    async match(/** @type {Request} */ req) { const r = store.get(req.url); return r ? r.clone() : undefined; },
    async put(/** @type {Request} */ req, /** @type {Response} */ res) { store.set(req.url, res); },
  };
  Object.defineProperty(globalThis, 'caches', { value: { default: cache }, configurable: true, writable: true });
  try {
    const url = 'https://civgraph.net/_api/parties?x=1';
    store.set('https://civgraph.net/_api/parties?x=1&_cv=t1&_dv=', new Response('{"ok":true}', { status: 200 }));
    const hit = { request: new Request(url), env: {}, params: {}, data: /** @type {Record<string, unknown>} */ ({}), waitUntil() {}, passThroughOnException() {}, next: async () => new Response('') };
    const r = await cachedJson(/** @type {any} */ (hit), 't1', () => new Response('{}'));
    assert.equal(r.status, 200);
    assert.equal(hit.data['civgraphEdgeHit'], true);
    const miss = { ...hit, request: new Request('https://civgraph.net/_api/parties?x=2'), data: /** @type {Record<string, unknown>} */ ({}) };
    await cachedJson(/** @type {any} */ (miss), 't1', () => new Response('{}'));
    assert.equal(miss.data['civgraphEdgeHit'], undefined);
  } finally {
    if (saved) Object.defineProperty(globalThis, 'caches', saved); else delete (/** @type {any} */ (globalThis)).caches;
  }
});
