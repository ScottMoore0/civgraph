import { serveLibraryShell } from '@civgraph/api/handlers/libraries/page.js';

// GET /apps/library-search/ -> the libraries search's static page (404 while LIBRARY_DB is not bound).
export const onRequest = serveLibraryShell;
