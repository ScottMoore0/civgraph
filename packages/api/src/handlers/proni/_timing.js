/**
 * Where a PRONI answer came from and how long its parts took, as response headers (w53-proni-speed):
 *
 *   X-Cache: edge | kv | d1        the edge cache (caches.default), Workers KV, or the database
 *   Server-Timing: edge;dur=1, kv;dur=4, d1;dur=180, total;dur=186
 *
 * so a slow answer in the browser's network panel says which layer was slow. Workers' clocks only
 * move across I/O, which is what these measure. Pure apart from the Response it copies.
 */

/** Where an answer came from. @typedef {'edge' | 'kv' | 'd1'} CacheSource */
/** One Server-Timing metric. @typedef {{ name: string, dur: number }} TimingEntry */

/**
 * A Server-Timing header value: `name;dur=ms` per metric, whole milliseconds, in order.
 * @param {TimingEntry[]} entries
 * @returns {string}
 */
export function serverTiming(entries) {
  return entries
    .filter((e) => /^[A-Za-z0-9_-]+$/.test(e.name) && Number.isFinite(e.dur))
    .map((e) => `${e.name};dur=${Math.max(0, Math.round(e.dur))}`)
    .join(', ');
}

/**
 * A stopwatch for one request: `time(name, fn)` runs fn and records how long it took, `entries()`
 * gives the metrics with `total` (since the stopwatch started) last.
 * @param {() => number} [now]
 */
export function stopwatch(now = () => Date.now()) {
  const start = now();
  /** @type {TimingEntry[]} */
  const marks = [];
  return {
    /**
     * @template T
     * @param {string} name
     * @param {() => Promise<T>} fn
     * @returns {Promise<T>}
     */
    async time(name, fn) {
      const t = now();
      try { return await fn(); } finally { marks.push({ name, dur: now() - t }); }
    },
    /** @returns {TimingEntry[]} */
    entries: () => [...marks, { name: 'total', dur: now() - start }],
  };
}

/**
 * A copy of `response` carrying X-Cache and Server-Timing (a cached response's headers may be
 * immutable, and the stored copy keeps no timing of the request that stored it).
 * @param {Response} response
 * @param {CacheSource} source
 * @param {TimingEntry[]} timing
 * @returns {Response}
 */
export function stamp(response, source, timing) {
  const out = new Response(response.body, response);
  out.headers.set('X-Cache', source);
  out.headers.set('Server-Timing', serverTiming(timing));
  return out;
}
