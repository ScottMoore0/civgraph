import { browsePageHandler } from '@civgraph/api/pages/browse-page.js';

// GET /browse/bodies/<slug>: the body's page, server-rendered from D1 browse_entities, and
// /browse/bodies/ its list (see packages/api/src/pages/browse-page.js).
export const onRequestGet = browsePageHandler('bodies');
