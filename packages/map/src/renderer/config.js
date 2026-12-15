export const TEST_ASSET_VERSION = 'test-065';
// The full render metadata from D1 (data design phase 3): render/metadata/maps-test.json answers 301 here.
// Its address is the API client's (packages/map/src/api-client.mjs).
export { LAYERS_URL as METADATA_URL } from '../api-client.mjs';
export const PORT_PLAN_URL = `/render/metadata/main-site-port-plan.json?v=${TEST_ASSET_VERSION}`;
/** @type {[[number, number], [number, number]]} */
export const IRELAND_BOUNDS = [[-10.75, 51.35], [-5.35, 55.55]];
export const HOVER_MIN_ZOOM = 7;
export const HOVER_THROTTLE_MS = 80;
export const CLICK_TOLERANCE_PX = 6;
export const DEFAULT_TEXT_SCALE = 100;
export const DEFAULT_LABEL_MIN_ZOOM = 0;

export const TEST_CAPABILITIES = Object.freeze({
  metadataV2: true,
  vectorTiles: true,
  catalogue: true,
  activeLayerControls: true,
  labels: true,
  featureDetails: true,
  featureSearch: true,
  urlState: true,
  timeSeriesScaffold: true,
  electionScaffold: true,
  conditionalStylingScaffold: true,
  migrationReadiness: true
});

/**
 * The engine of a contest's Transfers tab (packages/map/src/election/transfers-engine.mjs):
 * 'svg', the SVG transfers view (w29-transfers-svg), since the owner switched to it (29 Nov 2026).
 * 'legacy' is the classic ElectionsNI viewer, which ?transfers=legacy still shows on any page.
 * @type {'svg' | 'legacy'}
 */
export const TRANSFERS_ENGINE_DEFAULT = 'svg';
