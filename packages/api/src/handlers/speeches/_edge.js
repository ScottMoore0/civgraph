/**
 * What stands between the speech search endpoints and their D1 databases (owner approval of 28 Nov 2026 to go live):
 *
 *   - an edge cache (caches.default, per data centre) of every 200, under a key built from the request's meaning, not
 *     its spelling: the parameters each endpoint reads, clamped and in one order (readParams), so `?q=a%20%20b&x=1` and
 *     `?q=a b` are one entry and a junk parameter cannot step past the cache. The key carries SPEECH_EDGE.codeVersion
 *     and the records dataset version (packages/api/src/dataset-state.js, the key every records answer uses): a
 *     publish writes a new dataset version, so the next request after a publish uses a new key and nothing needs
 *     purging. A stored answer lives SPEECH_EDGE.edgeTtl at the edge (s-maxage), short, since a chamber's database
 *     can be reloaded between publishes;
 *   - a per-client limit on the requests that reach D1 (edge-cache misses only): SPEECH_EDGE.rate.max a
 *     SPEECH_EDGE.rate.windowMs window per address (CF-Connecting-IP), answered 429 with Retry-After past it. Pages
 *     Functions have no shared counter short of a paid product, so the count is per isolate: a client spread over
 *     many data centres gets more, and the edge cache and D1's own limits stay the other layers. A request with no
 *     client address (local runs and tests; Cloudflare always sets one) is not counted. The addresses are held in
 *     the isolate's memory for one window and never written anywhere;
 *   - X-Robots-Tag: noindex on every answer (also site/_headers and site/robots.txt for the search page), so
 *     search engines neither index nor follow the API.
 */
import { binding } from '@civgraph/config';
import { readDataset } from '../../dataset-state.js';
import { readParams, speechBody, speechId } from './_query.js';

export const SPEECH_EDGE = Object.freeze({
  /** bump to drop every stored answer (a change to an answer's shape) */
  codeVersion: 's1',
  /** seconds a 200 lives at the edge */
  edgeTtl: 3600,
  /** the browser's policy for a 200 */
  browser: 'public, max-age=300',
  rate: Object.freeze({ windowMs: 60_000, max: 40, tracked: 5000 }),
});

export const ROBOTS = 'noindex, nofollow';

/** The headers of every speech answer; Cache-Control is set by the status (edgeCached). */
export const SPEECH_HEADERS = Object.freeze({ 'Content-Type': 'application/json; charset=utf-8', 'X-Robots-Tag': ROBOTS });

/** @typedef {'search' | 'speech' | 'meta'} SpeechEndpoint */

/**
 * The cache key's query: the parameters `endpoint` reads, normalised, in a fixed order; nothing else.
 * @param {SpeechEndpoint} endpoint
 * @param {URLSearchParams} params
 * @returns {string}
 */
export function canonicalQuery(endpoint, params) {
  /** @type {Array<[string, string]>} */
  let pairs;
  if (endpoint === 'search') {
    const p = readParams(params);
    pairs = [['body', p.body ?? ''], ['q', p.q.replace(/\s+/g, ' ')], ['speaker', p.speaker], ['party', p.party], ['lang', p.lang],
      ['from', p.from === null ? '' : String(p.from)], ['to', p.to === null ? '' : String(p.to)], ['sort', p.sort],
      ['limit', String(p.limit)], ['offset', String(p.offset)]];
  } else if (endpoint === 'speech') {
    pairs = [['body', speechBody(params.get('body')) ?? ''], ['id', speechId(params.get('id')) ?? '']];
  } else {
    pairs = [['body', speechBody(params.get('body')) ?? '']];
  }
  return new URLSearchParams(pairs).toString();
}

/**
 * A fixed-window count per client address, held in memory (one per isolate).
 * @param {{ windowMs: number, max: number, tracked: number }} limits
 */
export function createRateLimiter({ windowMs, max, tracked }) {
  /** @type {Map<string, { start: number, count: number }>} */
  const seen = new Map();
  return {
    /**
     * Count one request from `client`; ok false (with the seconds to wait) once it is past the limit.
     * @param {string} client
     * @param {number} [now]
     * @returns {{ ok: boolean, retryAfter: number }}
     */
    take(client, now = Date.now()) {
      let entry = seen.get(client);
      if (!entry || now - entry.start >= windowMs) {
        if (entry) seen.delete(client);
        entry = { start: now, count: 0 };
        seen.set(client, entry);
        if (seen.size > tracked) {
          for (const [k, v] of seen) if (now - v.start >= windowMs) seen.delete(k);
          // still too many live windows: forget the oldest (Map order is insertion order)
          for (const k of seen.keys()) { if (seen.size <= tracked) break; if (k !== client) seen.delete(k); }
        }
      }
      entry.count += 1;
      if (entry.count <= max) return { ok: true, retryAfter: 0 };
      return { ok: false, retryAfter: Math.max(1, Math.ceil((entry.start + windowMs - now) / 1000)) };
    },
    /** For tests: how many addresses are held. */
    get size() { return seen.size; },
  };
}

/** The isolate's limiter on requests that reach a speech database. */
export const RATE = createRateLimiter(SPEECH_EDGE.rate);

/**
 * An answer through the edge cache and the rate limit. `answer` builds it from D1 (the endpoint's handler).
 * @param {import('../../types.js').ApiContext} context
 * @param {SpeechEndpoint} endpoint
 * @param {() => Promise<Response>} answer
 * @param {{ limiter?: ReturnType<typeof createRateLimiter> }} [options]
 * @returns {Promise<Response>}
 */
export async function edgeCached(context, endpoint, answer, options = {}) {
  const limiter = options.limiter ?? RATE;
  const url = new URL(context.request.url);
  const records = binding(context.env, 'ELECTIONS_DB');
  const dataset = records ? (await readDataset(records)).version : '';
  const key = new URL(`${url.origin}${url.pathname}`);
  key.search = `${canonicalQuery(endpoint, url.searchParams)}&_cv=${SPEECH_EDGE.codeVersion}&_dv=${encodeURIComponent(dataset)}`;
  const cacheKey = new Request(key.toString(), { method: 'GET' });
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  const client = context.request.headers.get('CF-Connecting-IP');
  if (client) {
    const slot = limiter.take(client);
    if (!slot.ok) {
      return new Response(JSON.stringify({ error: 'Too many searches from this address; wait a minute and try again', retryAfter: slot.retryAfter }), {
        status: 429, headers: { ...SPEECH_HEADERS, 'Cache-Control': 'no-store', 'Retry-After': String(slot.retryAfter) },
      });
    }
  }
  const built = await answer();
  const resp = new Response(built.body, built);
  resp.headers.set('X-Robots-Tag', ROBOTS);
  if (resp.status === 200) {
    resp.headers.set('Cache-Control', `${SPEECH_EDGE.browser}, s-maxage=${SPEECH_EDGE.edgeTtl}`);
    if (cache) context.waitUntil?.(cache.put(cacheKey, resp.clone()).catch(() => {}));
  } else {
    // An error (a 503 before a chamber is loaded, a reader's malformed query) is never stored.
    resp.headers.set('Cache-Control', 'no-store');
  }
  return resp;
}
