// /render/metadata/: the compatibility route for the election documents and the renamed layer
// metadata (packages/api/src/handlers/render-metadata.js); this file stays as its Pages route entry point.
export { onRequestGet } from '@civgraph/api/handlers/render-metadata.js';

/** The paths this answers; _routes.json includes exactly these (validate-routes-manifest.mjs). */
export const ROUTE_PATTERNS = [
  '/render/metadata/elections-test2.json',
  '/render/metadata/elections-test2/*',
  '/render/metadata/election-provenance/*',
  '/render/metadata/elections-test2-summaries/*',
  '/render/metadata/maps-test.json',
  '/render/metadata/maps-test-index.json',
  '/render/metadata/layer-details-test2/*',
  '/render/metadata/duplicate-feature-ids/*',
];
