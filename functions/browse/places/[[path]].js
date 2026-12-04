import { browsePageHandler } from '@civgraph/api/pages/browse-page.js';

// GET /browse/places/<slug>: the place's page, server-rendered from D1 browse_entities, and
// /browse/places/ its list (see packages/api/src/pages/browse-page.js).
export const onRequestGet = browsePageHandler('places');
