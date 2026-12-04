// Every Function's answer gets the site's security headers, which site/_headers gives static files only,
// and the paths that do backend work per request get a per-client rate limit.
// Chain in packages/api/src/middleware.js (security-headers.js, rate-limit.js).
export { onRequest } from '@civgraph/api/middleware.js';
