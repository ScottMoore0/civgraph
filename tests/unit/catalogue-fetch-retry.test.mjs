// The catalogue's first load is asked for again after a network error, a 5xx or a 429, never after
// another answer, with short growing waits (packages/map/src/catalogue/fetch-retry.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { RETRY_DELAYS_MS, fetchWithRetry, retryableAnswer } from '../../packages/map/src/catalogue/fetch-retry.mjs';

/** @param {number} status */
const answer = (status) => ({ ok: status >= 200 && status < 300, status });

/** A request that gives each of `outcomes` in turn (an Error is thrown), and the waits asked for. */
function scripted(/** @type {Array<number | Error>} */ outcomes) {
  /** @type {number[]} */
  const waits = [];
  let calls = 0;
  const request = async () => {
    const next = outcomes[Math.min(calls, outcomes.length - 1)];
    calls += 1;
    if (next instanceof Error) throw next;
    return answer(/** @type {number} */ (next));
  };
  const wait = async (/** @type {number} */ ms) => { waits.push(ms); };
  return { request, wait, waits, calls: () => calls };
}

test('the waits are short and grow', () => {
  assert.ok(RETRY_DELAYS_MS.length >= 2);
  for (let i = 1; i < RETRY_DELAYS_MS.length; i += 1) assert.ok(/** @type {number} */ (RETRY_DELAYS_MS[i]) > /** @type {number} */ (RETRY_DELAYS_MS[i - 1]));
  assert.ok(RETRY_DELAYS_MS.reduce((a, b) => a + b, 0) <= 6000);
});

test('which answers are asked for again', () => {
  for (const s of [500, 502, 503, 504, 429]) assert.equal(retryableAnswer(answer(s)), true, String(s));
  for (const s of [200, 204, 400, 401, 403, 404, 410]) assert.equal(retryableAnswer(answer(s)), false, String(s));
});

test('an ok first answer is returned at once', async () => {
  const s = scripted([200]);
  assert.equal((await fetchWithRetry(s.request, { wait: s.wait })).status, 200);
  assert.equal(s.calls(), 1);
  assert.deepEqual(s.waits, []);
});

test('a network error and a 503 are asked for again, with the growing waits', async () => {
  const s = scripted([new TypeError('Failed to fetch'), 503, 200]);
  assert.equal((await fetchWithRetry(s.request, { wait: s.wait })).status, 200);
  assert.equal(s.calls(), 3);
  assert.deepEqual(s.waits, RETRY_DELAYS_MS.slice(0, 2));
});

test('a 404 is final: returned, not asked for again', async () => {
  const s = scripted([404, 200]);
  assert.equal((await fetchWithRetry(s.request, { wait: s.wait })).status, 404);
  assert.equal(s.calls(), 1);
});

test('after the last try the last answer is returned, or the last error thrown', async () => {
  const a = scripted([503]);
  assert.equal((await fetchWithRetry(a.request, { wait: a.wait })).status, 503);
  assert.equal(a.calls(), RETRY_DELAYS_MS.length + 1);
  const b = scripted([new TypeError('Failed to fetch')]);
  await assert.rejects(fetchWithRetry(b.request, { wait: b.wait }), TypeError);
  assert.equal(b.calls(), RETRY_DELAYS_MS.length + 1);
  assert.deepEqual(b.waits, [...RETRY_DELAYS_MS]);
});

test('the attempt number is passed to the request', async () => {
  /** @type {number[]} */
  const seen = [];
  await fetchWithRetry(async (attempt) => { seen.push(attempt); return answer(attempt < 2 ? 500 : 200); }, { wait: async () => {} });
  assert.deepEqual(seen, [0, 1, 2]);
});
