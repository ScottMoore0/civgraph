import { browsePageHandler } from '@civgraph/api/pages/browse-page.js';

// GET /browse/register-interests/<slug>: the Browse shell with this record's title, description and
// canonical link (see packages/api/src/pages/browse-page.js).
export const onRequestGet = browsePageHandler('register-interests');
