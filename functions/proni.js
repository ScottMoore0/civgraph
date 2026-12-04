import { serveShell } from '@civgraph/api/handlers/proni/shell.js';

// GET /proni  -> the search app (home view) (packages/api/src/handlers/proni/shell.js)
export const onRequestGet = serveShell;
