import { serveElectionsShell } from '@civgraph/api/handlers/elections/app-head.js';

// GET /elections/<anything>: the Elections app's shell with the page's own <title>, written before
// any script runs (packages/api/src/handlers/elections/app-head.js); the app's router takes over.
export const onRequestGet = serveElectionsShell;
