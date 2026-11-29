/**
 * The site-wide security headers, for the answers of Functions (functions/_middleware.js).
 *
 * site/_headers sends these with every static file (its `/*` block), but Cloudflare Pages applies
 * _headers to static assets only. The pages and answers that come from Functions (Browse record
 * pages, /proni, /qub, /libraries, /id, /404 and the API) went without them: no HSTS, no
 * framing rule and no CSP (launch-readiness audit, 29 Nov 2026). Permissions-Policy joined both
 * the same day. The values are the `/*`
 * block's; tests/unit/security-headers.test.mjs holds the two equal.
 */

/** @type {Readonly<Record<string, string>>} */
export const SECURITY_HEADERS = Object.freeze({
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
});

/**
 * The answer with each security header it lacks; a header the answer sets itself is kept.
 * @param {Response} response
 * @returns {Response}
 */
export function withSecurityHeaders(response) {
  const missing = Object.entries(SECURITY_HEADERS).filter(([name]) => !response.headers.has(name));
  if (!missing.length) return response;
  const headers = new Headers(response.headers);
  for (const [name, value] of missing) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/**
 * The Pages middleware: every Function's answer gets the site's security headers.
 * @param {{ next: () => Promise<Response> }} context
 * @returns {Promise<Response>}
 */
export async function onRequest(context) {
  return withSecurityHeaders(await context.next());
}
