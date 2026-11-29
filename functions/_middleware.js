// Every Function's answer gets the site's security headers, which site/_headers gives static files only.
// Handler in packages/api/src/security-headers.js.
export { onRequest } from '@civgraph/api/security-headers.js';
