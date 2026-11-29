// The speech search's protection before go-live (28 Nov 2026; _edge.js): answers cached at the edge under a key built
// from what a request means (a junk parameter or a second spelling is the same entry) and the records dataset version
// (a publish moves every key); errors never stored; a per-address limit on the requests that reach D1, past which the
// answer is 429 with Retry-After (cache hits are not counted); noindex on every answer; the search page's robots rules
// in site/_headers and site/robots.txt; the query's term cap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { d1, context } from '../records/d1-shim.mjs';
import * as search from '@civgraph/api/handlers/speeches/search.js';
import * as speech from '@civgraph/api/handlers/speeches/speech.js';
import * as meta from '@civgraph/api/handlers/speeches/meta.js';
import { canonicalQuery, createRateLimiter, edgeCached, ROBOTS, SPEECH_EDGE } from '@civgraph/api/handlers/speeches/_edge.js';
import { buildMatch, LIMITS } from '@civgraph/api/handlers/speeches/_query.js';
import { resetDatasetMemo } from '@civgraph/api/dataset-state.js';
import { speechesDb } from './speeches-fixture.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const env = () => ({ SPEECHES_SEANAD_DB: d1(speechesDb(), { readOnly: false }) });

/** A caches.default that keeps what it is given, by URL, and counts its lookups. */
function fakeCache() {
  /** @type {Map<string, Response>} */
  const store = new Map();
  const cache = {
    store,
    matches: 0,
    async match(/** @type {Request} */ req) { cache.matches++; const r = store.get(req.url); return r ? r.clone() : undefined; },
    async put(/** @type {Request} */ req, /** @type {Response} */ res) { store.set(req.url, res); },
  };
  return cache;
}

/** Run `fn` with a fake caches.default in place. @template T @param {(cache: ReturnType<typeof fakeCache>) => Promise<T>} fn */
async function withCache(fn) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  const cache = fakeCache();
  Object.defineProperty(globalThis, 'caches', { value: { default: cache }, configurable: true, writable: true });
  try { return await fn(cache); } finally {
    if (saved) Object.defineProperty(globalThis, 'caches', saved); else delete (/** @type {any} */ (globalThis)).caches;
  }
}

/** A context whose request comes from `ip` (as Cloudflare's CF-Connecting-IP says). */
function from(/** @type {string} */ url, /** @type {Record<string, unknown>} */ e, ip = '') {
  const c = context(url, e);
  if (ip) c.request = new Request(c.request.url, { headers: { 'CF-Connecting-IP': ip } });
  return c;
}

/** Wait for what a handler handed to waitUntil (the cache puts). */
const settle = async (/** @type {any} */ c) => { await Promise.all(c._pending); };

test('canonicalQuery: the parameters an endpoint reads, normalised, in one order; nothing else', () => {
  const a = canonicalQuery('search', new URLSearchParams('q=home%20%20rule&body=seanad&junk=1&limit=999'));
  const b = canonicalQuery('search', new URLSearchParams('body=seanad&limit=50&q=home rule'));
  assert.equal(a, b);
  assert.ok(!a.includes('junk'));
  assert.match(a, /^body=seanad&q=home\+rule&speaker=&party=&lang=&from=&to=&sort=newest&limit=50&offset=0$/);
  assert.notEqual(canonicalQuery('search', new URLSearchParams('body=seanad&q=Home')), canonicalQuery('search', new URLSearchParams('body=seanad&q=home OR rule')));
  assert.equal(canonicalQuery('speech', new URLSearchParams('id=seanad/2019-05-02/spk_5&body=seanad&x=y')), 'body=seanad&id=seanad%2F2019-05-02%2Fspk_5');
  assert.equal(canonicalQuery('speech', new URLSearchParams('body=seanad&id=nonsense')), 'body=seanad&id=');
  assert.equal(canonicalQuery('meta', new URLSearchParams('body=seanad&cachebust=123')), 'body=seanad');
});

test('rate limiter: max requests a window per address, then the seconds to wait; a new window starts again', () => {
  const rl = createRateLimiter({ windowMs: 60_000, max: 3, tracked: 100 });
  const t = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(rl.take('1.2.3.4', t + i).ok, true);
  const over = rl.take('1.2.3.4', t + 30_000);
  assert.deepEqual(over, { ok: false, retryAfter: 30 });
  assert.equal(rl.take('5.6.7.8', t + 30_000).ok, true, 'another address has its own count');
  assert.equal(rl.take('1.2.3.4', t + 60_000).ok, true, 'the next window');
});

test('rate limiter: it holds at most `tracked` addresses', () => {
  const rl = createRateLimiter({ windowMs: 60_000, max: 3, tracked: 10 });
  for (let i = 0; i < 50; i++) rl.take(`10.0.0.${i}`, 1000 + i);
  assert.ok(rl.size <= 10);
  assert.equal(rl.take('10.0.0.49', 1100).ok, true, 'the newest address keeps its window');
});

test('edge cache: a 200 is stored (s-maxage, noindex) and the second request is answered without the database', async () => {
  await withCache(async (cache) => {
    const e = env();
    const c1 = from('/_api/speeches/search?body=seanad&q=neutrality', e);
    const r1 = await search.onRequestGet(c1);
    await settle(c1);
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('X-Robots-Tag'), ROBOTS);
    assert.equal(r1.headers.get('Cache-Control'), `${SPEECH_EDGE.browser}, s-maxage=${SPEECH_EDGE.edgeTtl}`);
    assert.equal(cache.store.size, 1);
    const [key] = [...cache.store.keys()];
    assert.match(String(key), /_cv=s1&_dv=$/);
    // Another spelling of the same search, and a database that would fail: the stored answer comes back.
    const c2 = from('/_api/speeches/search?q=neutrality&body=seanad&utm=x', { SPEECHES_SEANAD_DB: { prepare() { throw new Error('D1 must not be asked'); } } });
    const r2 = await search.onRequestGet(c2);
    assert.equal(r2.status, 200);
    assert.deepEqual(await r2.json(), await r1.clone().json());
  });
});

test('edge cache: the records dataset version is in the key, so a publish moves every answer to a new entry', async () => {
  await withCache(async (cache) => {
    const records = (/** @type {string} */ version) => {
      const db = new DatabaseSync(':memory:');
      db.exec("CREATE TABLE dataset (key TEXT PRIMARY KEY, value TEXT); INSERT INTO dataset VALUES ('loading', '')");
      db.prepare("INSERT INTO dataset VALUES ('version', ?)").run(version);
      return d1(db, { readOnly: false });
    };
    for (const version of ['v-one', 'v-two']) {
      resetDatasetMemo();
      const c = from('/_api/speeches/meta?body=seanad', { ...env(), ELECTIONS_DB: records(version) });
      assert.equal((await meta.onRequestGet(c)).status, 200);
      await settle(c);
    }
    resetDatasetMemo();
    const keys = [...cache.store.keys()];
    assert.equal(keys.length, 2, keys.join(' '));
    assert.ok(keys.some((k) => k.endsWith('_dv=v-one')) && keys.some((k) => k.endsWith('_dv=v-two')));
  });
});

test('edge cache: errors are not stored and say no-store; every answer says noindex', async () => {
  await withCache(async (cache) => {
    const c = from('/_api/speeches/search?body=dail&q=x', env());
    const r = await search.onRequestGet(c);
    await settle(c);
    assert.equal(r.status, 503, 'a chamber with no database bound');
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
    assert.equal(r.headers.get('X-Robots-Tag'), ROBOTS);
    const bad = await speech.onRequestGet(from('/_api/speeches/speech?body=seanad&id=x', env()));
    assert.equal(bad.status, 400);
    assert.equal(bad.headers.get('X-Robots-Tag'), ROBOTS);
    assert.equal(cache.store.size, 0);
  });
});

test('rate limit: past the limit an address gets 429 with Retry-After; cache hits are not counted; no address, no count', async () => {
  await withCache(async () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 2, tracked: 100 });
    const e = env();
    const run = async (/** @type {string} */ q, ip = '9.9.9.9') => {
      const c = from(`/_api/speeches/search?body=seanad&q=${q}`, e, ip);
      const r = await edgeCached(c, 'search', () => search.answer(c), { limiter });
      await settle(c);
      return r;
    };
    assert.equal((await run('house')).status, 200);
    assert.equal((await run('housing')).status, 200);
    assert.equal((await run('house')).status, 200, 'a cache hit is not counted');
    const limited = await run('neutrality');
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('Cache-Control'), 'no-store');
    assert.equal(limited.headers.get('X-Robots-Tag'), ROBOTS);
    assert.ok(Number(limited.headers.get('Retry-After')) >= 1);
    assert.equal((await run('neutrality', '8.8.8.8')).status, 200, 'another address');
    assert.equal((await run('crisis', '')).status, 200, 'no client address (a local run) is not counted');
  });
});

test('query caps: at most LIMITS.terms words and phrases reach the index; q is read up to LIMITS.queryChars', () => {
  const base = { speaker: '', party: '', lang: /** @type {''} */ ('') };
  const many = Array.from({ length: 30 }, (_, i) => `w${i}`).join(' ');
  const match = /** @type {string} */ (buildMatch({ ...base, q: many }));
  assert.equal((match.match(/text:/g) || []).length, LIMITS.terms);
  assert.equal((/** @type {string} */ (buildMatch({ ...base, q: 'a OR b OR c' })).match(/text:/g) || []).length, 3, 'OR is not a term');
  assert.ok(LIMITS.maxPage <= 50 && LIMITS.queryChars <= 300);
});

test('robots: site/_headers marks the search page noindex; site/robots.txt keeps crawlers off the API and searches', () => {
  const headers = readFileSync(path.join(ROOT, 'site', '_headers'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(headers, /^\/lawmakers\/:chamber\/speeches\n {2}X-Robots-Tag: noindex, nofollow$/m);
  const robots = readFileSync(path.join(ROOT, 'site', 'robots.txt'), 'utf8').replace(/\r\n/g, '\n');
  const star = robots.split(/\n(?=User-agent:)/).find((block) => /^User-agent: \*$/m.test(block)) || '';
  assert.match(star, /^Disallow: \/_api\/speeches\/$/m);
  assert.match(star, /^Disallow: \/lawmakers\/\*\/speeches\?$/m);
});
