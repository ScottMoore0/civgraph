import { serveProniRecord } from '@civgraph/api/handlers/proni/shell.js';

// GET /proni/<reference…>  -> the app shell with the record rendered into it (packages/api/src/handlers/proni/page.js), 404 for
// a reference the catalogue does not hold; the client router takes over from there.
export const onRequestGet = serveProniRecord;
