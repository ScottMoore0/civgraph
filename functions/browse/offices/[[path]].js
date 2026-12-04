import { browsePageHandler } from '@civgraph/api/pages/browse-page.js';

// GET /browse/offices/<slug>: the Browse shell with this office's title, description and
// canonical link (see packages/api/src/pages/browse-page.js). Office pages list who held an office, from
// the facts model (docs/facts-model.md).
export const onRequestGet = browsePageHandler('offices');
