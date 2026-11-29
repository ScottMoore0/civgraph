import { browsePageHandler } from '../../_browse-page.js';

// GET /browse/constituencies/<slug>: the constituency's page, server-rendered from D1 browse_entities, and
// /browse/constituencies/ its list (see functions/_browse-page.js).
export const onRequestGet = browsePageHandler('constituencies');
