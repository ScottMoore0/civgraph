/**
 * Per-client request limits on the Functions that do backend work per request (launch audit of
 * 29 Nov 2026, finding 5, decision D4; owner approval 3 Dec 2026). Before this only the speech
 * search had one; a scraper with varied queries reached D1 unthrottled everywhere else.
 *
 * The limits are RATE_LIMITS of @civgraph/config. A fixed window per client address
 * (CF-Connecting-IP), counted in the isolate's memory: Pages Functions have no shared counter
 * with the current bindings (a Workers rate-limiting binding or a WAF rule is the owner's step),
 * so a client spread over many data centres gets more, and the edge cache, D1's own limits and
 * any WAF rule stay the other layers. A request with no client address (local runs and tests;
 * Cloudflare always sets one) is not counted. Addresses are held in memory for one window and
 * never written anywhere.
 *
 * Answers from the edge cache are not counted: the middleware takes a slot before the route runs
 * (so a client past the limit is refused before any backend work), and gives it back when the
 * route marks its answer as an edge-cache hit (markEdgeHit, in context.data).
 *
 * Fail open: if the limiter's own storage throws, the request goes through and the error is
 * logged (at most once a window), so a fault in the limiter never takes the site down.
 */
import { RATE_LIMITS } from '@civgraph/config';

/**
 * What a limiter keeps its windows in: a Map by default; injectable so tests can make it fail.
 * @typedef {{ start: number, count: number }} RateWindow
 * @typedef {{
 *   get(key: string): RateWindow | undefined,
 *   set(key: string, value: RateWindow): unknown,
 *   delete(key: string): unknown,
 *   readonly size: number,
 *   entries(): IterableIterator<[string, RateWindow]>,
 * }} RateStore
 * @typedef {{ windowMs: number, max: number, tracked: number }} RateLimits
 * @typedef {{ ok: boolean, retryAfter: number }} RateSlot
 */

/**
 * A fixed-window count per client address.
 * @param {RateLimits} limits
 * @param {{ store?: RateStore, log?: (message: string, error: unknown) => void }} [options]
 */
export function createRateLimiter({ windowMs, max, tracked }, options = {}) {
  /** @type {RateStore} */
  const seen = options.store ?? new Map();
  const log = options.log ?? ((message, error) => console.error(message, error));
  let loggedAt = -Infinity;
  /** @param {unknown} error @param {number} now */
  const failOpen = (error, now) => {
    if (now - loggedAt >= windowMs) { loggedAt = now; log('rate limit: storage failed; request let through', error); }
    return { ok: true, retryAfter: 0 };
  };
  return {
    /**
     * Count one request from `client`; ok false (with the seconds to wait) once it is past the limit.
     * @param {string} client
     * @param {number} [now]
     * @returns {RateSlot}
     */
    take(client, now = Date.now()) {
      try {
        let entry = seen.get(client);
        if (!entry || now - entry.start >= windowMs) {
          if (entry) seen.delete(client);
          entry = { start: now, count: 0 };
          seen.set(client, entry);
          if (seen.size > tracked) {
            for (const [k, v] of seen.entries()) if (now - v.start >= windowMs) seen.delete(k);
            // still too many live windows: forget the oldest (Map order is insertion order)
            for (const [k] of seen.entries()) { if (seen.size <= tracked) break; if (k !== client) seen.delete(k); }
          }
        }
        entry.count += 1;
        if (entry.count <= max) return { ok: true, retryAfter: 0 };
        return { ok: false, retryAfter: Math.max(1, Math.ceil((entry.start + windowMs - now) / 1000)) };
      } catch (error) {
        return failOpen(error, now);
      }
    },
    /**
     * Give back one slot `client` took in this window (its answer came from the edge cache).
     * @param {string} client
     * @param {number} [now]
     */
    refund(client, now = Date.now()) {
      try {
        const entry = seen.get(client);
        // only the window the slot was taken in (`now` is the take's time)
        if (entry && entry.start <= now && now - entry.start < windowMs && entry.count > 0) entry.count -= 1;
      } catch (error) {
        failOpen(error, now);
      }
    },
    /** For tests: how many addresses are held. */
    get size() { return seen.size; },
  };
}

/** @typedef {ReturnType<typeof createRateLimiter>} RateLimiter */

/** The isolate's limiter on every counted path. */
export const GENERAL = createRateLimiter(RATE_LIMITS.general);

/**
 * Whether `pathname` is `root` or under it.
 * @param {string} pathname
 * @param {readonly string[]} roots
 */
function under(pathname, roots) {
  return roots.some((root) => pathname === root || pathname.startsWith(`${root}/`));
}

/** @param {string} pathname */
export const isLimitedPath = (pathname) => under(pathname, RATE_LIMITS.paths);

/** @param {string} pathname */
export const isApiPath = (pathname) => under(pathname, RATE_LIMITS.apiPaths);

/** The context.data key a route sets when its answer came from the edge cache. */
const EDGE_HIT = 'civgraphEdgeHit';

/**
 * Mark this request's answer as served from the edge cache, so it is not counted. A route calls
 * it on a caches.default hit; harmless outside the middleware (no data, or nobody reads it).
 * @param {{ data?: Record<string, unknown> } | null | undefined} context
 */
export function markEdgeHit(context) {
  if (context?.data) context.data[EDGE_HIT] = true;
}

/**
 * The 429 answer: JSON for the API, plain text for pages; Retry-After; never stored.
 * @param {number} retryAfter seconds
 * @param {boolean} api
 * @param {string} [message]
 * @returns {Response}
 */
export function tooManyRequests(retryAfter, api, message = 'Too many requests from this address; wait a minute and try again') {
  const headers = {
    'Cache-Control': 'no-store',
    'Retry-After': String(retryAfter),
    'X-Robots-Tag': 'noindex, nofollow',
  };
  if (api) {
    return new Response(JSON.stringify({ error: message, retryAfter }), {
      status: 429,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' },
    });
  }
  return new Response(`${message}.\n`, { status: 429, headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
}

/**
 * The limit as a Pages middleware step, run by functions/_middleware.js after the security
 * headers (so a 429 carries them too).
 * @param {{ request: Request, data?: Record<string, unknown>, next: () => Promise<Response> }} context
 * @param {{ limiter?: RateLimiter }} [options]
 * @returns {Promise<Response>}
 */
export async function limitRequest(context, options = {}) {
  const limiter = options.limiter ?? GENERAL;
  const { pathname } = new URL(context.request.url);
  const client = context.request.headers.get('CF-Connecting-IP');
  if (!client || !isLimitedPath(pathname)) return context.next();
  const now = Date.now();
  const slot = limiter.take(client, now);
  if (!slot.ok) return tooManyRequests(slot.retryAfter, isApiPath(pathname));
  const response = await context.next();
  if (context.data?.[EDGE_HIT] === true) limiter.refund(client, now);
  return response;
}

/**
 * Pages' signature for limitRequest.
 * @param {{ request: Request, data?: Record<string, unknown>, next: () => Promise<Response> }} context
 * @returns {Promise<Response>}
 */
export function onRequest(context) {
  return limitRequest(context);
}
