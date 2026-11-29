import { serveElectionsShell } from '@civgraph/api/handlers/elections/app-head.js';

// GET /elections: the Elections app's home page (see functions/elections/[[path]].js).
export const onRequestGet = serveElectionsShell;
