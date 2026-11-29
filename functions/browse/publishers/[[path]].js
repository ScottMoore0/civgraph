import { browsePageHandler } from '../../_browse-page.js';

// GET /browse/publishers/<slug>: the publisher's page, server-rendered from D1 browse_entities, and
// /browse/publishers/ its list (see functions/_browse-page.js).
export const onRequestGet = browsePageHandler('publishers');
