/**
 * The Pages middleware chain for every Function (functions/_middleware.js), outermost first:
 *   1. the site's security headers (security-headers.js), so every answer, a 429 included, has them;
 *   2. the per-client request limit (rate-limit.js) on the paths that do backend work per request.
 */
import { onRequest as securityHeaders } from './security-headers.js';
import { onRequest as rateLimit } from './rate-limit.js';

export const onRequest = [securityHeaders, rateLimit];
