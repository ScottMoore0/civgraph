import { serveLibraries } from '@civgraph/api/handlers/libraries/page.js';

// GET /libraries -> the Irish University Libraries Search (404 while LIBRARY_DB is not bound).
export const onRequestGet = serveLibraries;
