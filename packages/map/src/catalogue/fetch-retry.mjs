/**
 * A request the catalogue cannot draw without (its first load, ?view=pane-core), asked again when it
 * fails for a reason that may pass: no answer at all (a network error), a server error (5xx) or "too
 * many requests" (429). Any other answer (a 404, a 400) is final and is returned as it came. One
 * failed request used to leave the pane blank until the page was reloaded (live fault, 22 Dec 2026).
 */

/** The waits before the second, third and fourth tries, in milliseconds: short, and growing. */
export const RETRY_DELAYS_MS = /** @type {const} */ ([400, 1200, 3000]);

/**
 * Whether an answer is worth asking for again.
 * @param {{ ok: boolean, status: number }} res
 * @returns {boolean}
 */
export function retryableAnswer(res) {
  return !res.ok && (res.status >= 500 || res.status === 429);
}

/**
 * @template {{ ok: boolean, status: number }} R
 * @param {(attempt: number) => Promise<R>} request  makes one try (attempt counts from 0)
 * @param {{ delays?: readonly number[], wait?: (ms: number) => Promise<void> }} [options]
 * @returns {Promise<R>} the first answer that is ok or final, else the last answer; rejects with the
 *   last error when the last try had no answer at all
 */
export async function fetchWithRetry(request, options = {}) {
  const delays = options.delays || RETRY_DELAYS_MS;
  const wait = options.wait || ((/** @type {number} */ ms) => new Promise((resolve) => { setTimeout(resolve, ms); }));
  for (let attempt = 0; ; attempt += 1) {
    const last = attempt >= delays.length;
    try {
      const res = await request(attempt);
      if (last || !retryableAnswer(res)) return res;
    } catch (err) {
      if (last) throw err;
    }
    await wait(/** @type {number} */ (delays[attempt]));
  }
}
