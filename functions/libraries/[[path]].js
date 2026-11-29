import { serveLibraries } from '@civgraph/api/handlers/libraries/page.js';

// GET /libraries/sources and /libraries/<library>/<mms_id> -> the app shell (a record's head on its page); 404 for a record the catalogue does not hold.
export const onRequestGet = serveLibraries;
