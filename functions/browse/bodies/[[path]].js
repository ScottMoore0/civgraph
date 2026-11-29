import { browsePageHandler } from '../../_browse-page.js';

// GET /browse/bodies/<slug>: the body's page, server-rendered from D1 browse_entities, and
// /browse/bodies/ its list (see functions/_browse-page.js).
export const onRequestGet = browsePageHandler('bodies');
