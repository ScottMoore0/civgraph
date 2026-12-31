/**
 * The answer of every /_api/libraries route (and its /api/v1 address) where LIBRARY_DB is not bound:
 * 404, as /libraries itself. The search was built in November 2026 and its database waits for the
 * owner's approval, so until then these addresses are not part of the site (they answered 503, which
 * tells a client to try again; owner, 27 Dec 2026). Binding the database puts them back.
 */
import { CACHE } from '@civgraph/config';

/**
 * @param {'json' | 'text'} kind  how the route answers otherwise
 */
export const absent = (kind) => (kind === 'json'
  ? new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': CACHE.error } })
  : new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': CACHE.error } }));
