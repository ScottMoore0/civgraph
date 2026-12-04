import { browsePageHandler } from '@civgraph/api/pages/browse-page.js';

// GET /browse/publishers/<slug>: the publisher's page, server-rendered from D1 browse_entities, and
// /browse/publishers/ its list (see packages/api/src/pages/browse-page.js).
export const onRequestGet = browsePageHandler('publishers');
