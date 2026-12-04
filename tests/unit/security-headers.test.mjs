// The site's security headers on the answers of Functions (packages/api/src/security-headers.js,
// functions/_middleware.js): the same values as site/_headers' /* block, which Pages applies to
// static files only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { onRequest, SECURITY_HEADERS, withSecurityHeaders } from '@civgraph/api/security-headers.js';
import { onRequest as chain } from '@civgraph/api/middleware.js';

/** The headers of site/_headers' /* block. */
function siteWideBlock() {
  const lines = readFileSync('site/_headers', 'utf8').replace(/\r\n/g, '\n').split('\n');
  const start = lines.indexOf('/*');
  assert.ok(start >= 0, 'site/_headers has a /* block');
  /** @type {Record<string, string>} */
  const out = {};
  for (const line of lines.slice(start + 1)) {
    const m = line.match(/^\s+([A-Za-z-]+):\s*(.+)$/);
    if (!m) break;
    out[/** @type {string} */ (m[1])] = /** @type {string} */ (m[2]).trim();
  }
  return out;
}

test('the Functions\' headers are site/_headers\' /* block, header for header', () => {
  assert.deepEqual({ ...SECURITY_HEADERS }, siteWideBlock());
});

test('a Function\'s answer gains the headers it lacks and keeps those it sets', async () => {
  const own = new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json', 'X-Frame-Options': 'SAMEORIGIN' } });
  const out = withSecurityHeaders(own);
  assert.equal(out.status, 404);
  assert.equal(out.headers.get('content-type'), 'application/json');
  assert.equal(out.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal(out.headers.get('strict-transport-security'), SECURITY_HEADERS['Strict-Transport-Security']);
  assert.equal(out.headers.get('content-security-policy'), SECURITY_HEADERS['Content-Security-Policy']);
  assert.equal(await out.text(), '{}');
  const redirect = withSecurityHeaders(new Response(null, { status: 301, headers: { Location: '/browse/' } }));
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get('location'), '/browse/');
  assert.equal(redirect.headers.get('x-content-type-options'), 'nosniff');
});

test('an answer that has them all is passed on as it is', () => {
  const full = new Response('x', { headers: { ...SECURITY_HEADERS } });
  assert.equal(withSecurityHeaders(full), full);
});

test('the middleware wraps what the route answers', async () => {
  const out = await onRequest({ next: async () => new Response('<p>record</p>', { headers: { 'Content-Type': 'text/html' } }) });
  assert.equal(out.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(await out.text(), '<p>record</p>');
  assert.equal(readFileSync('functions/_middleware.js', 'utf8').match(/export \{ onRequest \} from '@civgraph\/api\/middleware\.js'/)?.length, 1);
  // outermost in the chain, so every answer (a 429 from the rate limit included) gets them
  assert.equal(chain[0], onRequest);
});
