import { browsePageHandler } from '../../_browse-page.js';

// GET /browse/places/<slug>: the place's page, server-rendered from D1 browse_entities, and
// /browse/places/ its list (see functions/_browse-page.js).
export const onRequestGet = browsePageHandler('places');
