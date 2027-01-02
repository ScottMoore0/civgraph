import maplibregl from 'maplibre-gl';
import { FetchSource, PMTiles, Protocol } from 'pmtiles';
import { SITE } from '../../../config/src/config.js';
import { createPointCloudLayer } from './point-cloud-layer.js';
import { createStreamingPointCloudLayer } from './point-cloud-stream-layer.js';
import {
  CLICK_TOLERANCE_PX,
  DEFAULT_TEXT_SCALE,
  HOVER_THROTTLE_MS,
  IRELAND_BOUNDS
} from './config.js';
import {
  buildLabelColorExpression,
  buildLabelFilter,
  buildLabelFontStack,
  buildLabelSortExpression,
  buildLabelTextExpression,
  buildLabelTextSizeExpression,
  getFeatureLabel,
  getLabelLines,
  getLabelMaxZoom,
  getLabelMinZoom,
  getLabelStyle,
  setIrishNameFields
} from './labels.js';
import { canvasTextMeasure, createLabelLayout, labelElementsOverlap, labelsCollide, leastLabelSize } from './label-layout.mjs';
import { indexLabelPoints, resolveLabelPointsUrl } from './label-text.mjs';
import { MAP_OVERLAY_SELECTOR } from './map-overlay.mjs';
import { repairFeatureProperties } from './feature-property-repairs.js';
import { boundsToMapLibre, clamp } from './utils.js';
import { approximateSegmentIds, approximateSegmentLabel, resolveApproximateSegmentsUrl } from './approximate-segments.js';
import { LAYER_LOAD } from './layer-load.mjs';
import { BasemapManager } from './basemap.mjs';
import { withReducedMotion } from './reduced-motion.mjs';
import { DIRECT_GESTURE } from './gesture-state.mjs';
import { createState, defineFlagFields, setHidden } from '../state-helpers.mjs';
import layerTypes from '../../../registries/src/browser/layer-types.mjs';
import { layerRenderer } from './layer-kinds/index.mjs';
import { hillshadeSource, tilePyramidsOf } from './layer-kinds/terrain.mjs';
import { INDEXED_TILES_PROTOCOL, loadIndexedTile, registerTilePyramid, unregisterTilePyramids } from './indexed-tiles.mjs';
import { MAP_COLOURS } from '../views/colours.mjs';
import { outlineFromFragments } from './selection-outline.mjs';
import { pickClickHit, pickHoverHit } from './hover-hit.mjs';
import {
  attachClusterClickExpansion,
  buildClusterLayerSpecs,
  buildClusteredGeoJsonSource,
  countGeoJsonFeatures,
  shouldClusterPointSource
} from './point-cluster.mjs';

/** @typedef {import('maplibre-gl').Map} MapLibreMap */
/** @typedef {import('maplibre-gl').LngLat} LngLat */
/** @typedef {import('maplibre-gl').MapMouseEvent} MapMouseEvent */
/** @typedef {import('maplibre-gl').MapGeoJSONFeature} MapFeature */
/** @typedef {import('maplibre-gl').FilterSpecification} FilterSpecification */
/** @typedef {import('maplibre-gl').PointLike} PointLike */
/** @typedef {import('./point-cloud-layer.js').PointCloudLayer | import('./point-cloud-stream-layer.js').StreamingPointCloudLayer} PointCloudCustomLayer */

/**
 * MapLibre's default export as this module uses it: a plain object whose runtime settings
 * (workerCount, maxParallelImageRequests) and version are properties. MapLibre 5's declarations
 * name only the setter functions (setWorkerCount and the rest).
 * @typedef {typeof maplibregl & { version?: string, workerCount?: number, maxParallelImageRequests?: number }} MapLibreGlobal
 */

/** A feature id as MapLibre and the layers' promoted ids give it. @typedef {string | number} FeatureId */

/**
 * A feature as the controller reads it: one MapLibre answered (queryRenderedFeatures), one the
 * caller passed (selectFeatureById), or one normalised for the selection.
 * @typedef {{
 *   id?: FeatureId | null | undefined,
 *   properties?: Record<string, unknown> | null,
 *   geometry?: { type: string, coordinates?: unknown } | null
 * }} FeatureLike
 */

/**
 * A layer as the controller reads it (a LayerEntry of render/metadata/maps-test.json, as the
 * labels read it, plus the fields read here).
 * @typedef {import('./labels.js').RendererLayer & {
 *   id: string,
 *   name?: string,
 *   sourceType?: string,
 *   geometryType?: string,
 *   loadable?: boolean,
 *   style?: {
 *     color?: string,
 *     fillColor?: string,
 *     fillColorExpression?: import('maplibre-gl').ExpressionSpecification,
 *     outlineAsFill?: boolean,
 *     weight?: number | string,
 *     opacity?: number,
 *     fillOpacity?: number
 *   },
 *   rasterOpacity?: number,
 *   maxDomLabels?: number | string,
 *   minzoom?: number,
 *   maxzoom?: number,
 *   bounds?: unknown,
 *   tileSize?: number,
 *   exaggeration?: number,
 *   hillshadeTiles?: string,
 *   hillshadeMinzoom?: number,
 *   hillshadeMaxzoom?: number,
 *   hillshadeOpacity?: number,
 *   hillshadeTileIndex?: import('../../../core/src/tile-index.mjs').TileIndex,
 *   demTileIndex?: import('../../../core/src/tile-index.mjs').TileIndex,
 *   tilesetUrl?: string,
 *   pcFlat?: boolean,
 *   pcVersion?: string,
 *   pointSize?: number,
 *   labelAllowOverlap?: boolean,
 *   labelIgnorePlacement?: boolean,
 *   tileUrl?: string | undefined,
 *   tiles?: string,
 *   tilesFallback?: string | null,
 *   promoteId?: string,
 *   spatialIdProperty?: string,
 *   featureIdRedirects?: Record<string, string>,
 *   demEncoding?: 'terrarium' | 'mapbox' | 'custom',
 *   imageUrl?: string,
 *   url?: string,
 *   featureIdMode?: string,
 *   duplicateFeatureIdCount?: number,
 *   duplicateFeatureIds?: unknown[],
 *   duplicateFeatureIdsUrl?: string,
 *   featureIndexUrl?: string,
 *   labelPointsUrl?: string,
 *   popupProperties?: string[],
 *   test2LabelMinZoomOverride?: unknown,
 *   fallbackFromPmtiles?: boolean,
 *   approximateSegments?: { url?: unknown, note?: string } | null
 * }} ControllerLayer
 */

/**
 * The controller's record of a layer on the map (this.layers). The last four fields are the map
 * adapter's (packages/map/app/maplibre-main-adapter.js): the paint an election or an older
 * edition replaced, kept to put back.
 * @typedef {{
 *   config: ControllerLayer,
 *   sourceId: string,
 *   sourceIds: string[],
 *   layerIds: string[],
 *   labelLayerIds: string[],
 *   domLabelMarkers: Map<string, import('maplibre-gl').Marker>,
 *   domLabelsScheduled: number,
 *   duplicateFeatureIds: Set<string>,
 *   labelsEnabled: boolean,
 *   labelsBehind?: boolean,
 *   faded?: Map<string, { own: unknown, set: unknown }>,
 *   textScale: number,
 *   opacity: number,
 *   color: string,
 *   fillColor: string,
 *   strokeWidth?: number,
 *   attributeFilter?: { attribute: string, value: string } | null,
 *   _electionOriginalPaint?: { fillColor?: unknown, fillOpacity?: unknown, lineColor?: unknown, lineOpacity?: unknown, lineWidth?: unknown, labelsEnabled?: boolean },
 *   electionStyle?: { mode: string },
 *   _editionOriginalPaint?: { lineColor: unknown, lineDash: unknown, lineWidth: unknown, fillOpacity: unknown },
 *   editionRole?: string
 * }} LayerRecord
 */

/** The hovered or selected feature (this.hovered, this.selected); `outlineSize`, a polygon's outline's points drawn so far (refreshSelectionOutline). @typedef {{ layerId: string, sourceId?: string | undefined, sourceLayer?: string | undefined, id: FeatureId, generated?: boolean, properties?: Record<string, unknown>, outlineSize?: number }} FeatureSelection */

/** One timing or event the controller records (getMetrics). @typedef {{ event?: string, [key: string]: unknown }} ControllerMetric */

/**
 * What the controller tells its owner (packages/map/app/maplibre-main-adapter.js).
 * @typedef {{
 *   onSelection?: (selection: { layer: ControllerLayer, feature: FeatureLike } | null) => void,
 *   onHover?: (hover: { layer: ControllerLayer, feature: FeatureLike | null | undefined, id: FeatureId } | null) => void,
 *   onChange?: (controller: TestMapLibreController) => void,
 *   onMetric?: (metric: ControllerMetric) => void,
 *   onFallback?: (metric: ControllerMetric) => void,
 *   onError?: (error: unknown) => void,
 *   shouldSuppressLayerInteraction?: (event: MapMouseEvent) => boolean
 * }} ControllerOptions
 */

/** The camera at a moment (readCameraState). @typedef {{ lng: number, lat: number, zoom: number, pitch: number, bearing: number }} CameraState */
/** A point on the screen. @typedef {{ x: number, y: number }} ScreenPoint */

/**
 * A one-finger or mouse pan the direct fallback is watching (installDirectPanGestureFallback).
 * @typedef {{
 *   pointerId: number, pointerType: string,
 *   startX: number, startY: number, lastX: number, lastY: number, latestX: number, latestY: number,
 *   center: LngLat, camera: CameraState | null, startedAt: number,
 *   latestDx: number, latestDy: number, noCameraSamples: number,
 *   moved: boolean, fallbackActive: boolean, nativeMoved: boolean, nativeCheckFrame: number,
 *   cancelled: boolean, captured: boolean, target: Element
 * }} PanGestureState
 */

/**
 * A two-finger gesture the direct fallback is watching (installDirectTwoFingerGestureFallback).
 * @typedef {{
 *   distance: number, midpoint: ScreenPoint, angle: number, center: LngLat,
 *   zoom: number, pitch: number, bearing: number, camera: CameraState | null,
 *   latestPoints: ScreenPoint[], nativeCheckFrame: number, fallbackActive: boolean,
 *   nativeMoved: boolean, stillFrames?: number
 * }} TwoFingerGestureState
 */

/** The camera a two-finger gesture moves to. @typedef {{ center: LngLat, zoom: number, bearing: number, pitch: number }} TwoFingerCamera */

/** A DOM label's element, which keeps the feature it labels and where it was placed. @typedef {HTMLElement & { __civgraphFeature?: FeatureLike, __civgraphLngLatKey?: string, __civgraphLayout?: import('./label-layout.mjs').LabelLayout }} DomLabelElement */

/** A map error or source-data event, the fields read here. @typedef {{ sourceId?: string, error?: { message?: string } | null, tile?: { state?: string } | null }} MapSourceEventView */

/** A source's tile loads and failures (installSourceHealthWatch). @typedef {{ errors: number, loaded: number, sourceError: string, message: string }} SourceHealth */

/** A layer's load under way (loadLayer). @typedef {{ run: ReturnType<typeof LAYER_LOAD.start>, promise: Promise<void> | null }} LayerLoad */

/** The ids of what a layer adds beside its main source and layers. @typedef {{ layerIds: string[], sourceIds: string[] }} OverlayIds */

/** A layer's settings saved by the map controls (localStorage). @typedef {{ opacity?: unknown, strokeWidth?: unknown, color?: string, fillColor?: string, labelsEnabled?: unknown, textScale?: unknown }} SavedLayerPreferences */


/** The inline style properties of WebKit's touch handling, which CSSStyleDeclaration does not declare. @typedef {CSSStyleDeclaration & { webkitTouchCallout: string, webkitOverflowScrolling: string }} WebkitTouchStyle */

// The casing that breaks a boundary's solid line under its dotted approximate stretches. The app keeps a
// light basemap in dark mode too (app.js, basemap notes), so the gap is the basemap's own paper colour.
const APPROXIMATE_GAP_COLOR = MAP_COLOURS.approximateGap;

/**
 * The zoom a layer's outlines start to show from (style.outlineFrom: tens of thousands of townlands), or 0 for always.
 * @param {{ style?: Record<string, unknown> }} layer
 * @returns {number}
 */
const outlineFrom = (layer) => Number(layer.style?.['outlineFrom'] || 0);
const INTERACTION_FILL_COLOR = MAP_COLOURS.interactionFill;
const INTERACTION_STROKE_COLOR = MAP_COLOURS.interactionStroke;
// The casing under a polygon's hover and selection outline: dark on a light base map, white on a
// dark one (syncLabelsToBasemapTone), so the orange reads on every party colour.
const INTERACTION_HALO_COLOR = MAP_COLOURS.interactionHalo;
const INTERACTION_HALO_ON_DARK = MAP_COLOURS.interactionHaloOnDark;
/** The outline's widths by zoom: the selection's, and the hover's, thinner (map UI review, 28 Nov 2026). */
const SELECTED_STROKE_WIDTH = /** @type {import('maplibre-gl').ExpressionSpecification} */ (['interpolate', ['linear'], ['zoom'], 5, 2.5, 10, 3.5, 14, 4.5]);
const SELECTED_HALO_WIDTH = /** @type {import('maplibre-gl').ExpressionSpecification} */ (['interpolate', ['linear'], ['zoom'], 5, 5, 10, 6.5, 14, 8]);
const HOVER_STROKE_WIDTH = /** @type {import('maplibre-gl').ExpressionSpecification} */ (['interpolate', ['linear'], ['zoom'], 5, 1.5, 10, 2, 14, 2.5]);
const HOVER_HALO_WIDTH = /** @type {import('maplibre-gl').ExpressionSpecification} */ (['interpolate', ['linear'], ['zoom'], 5, 3.5, 10, 4, 14, 4.5]);
const DEFAULT_VECTOR_FILL_OPACITY = 0;
// Pitch (degrees) the camera tilts to when a 3D terrain layer is loaded from a
// near-flat view. A top-down (pitch 0) view of draped terrain is visually
// identical to the flat 2D map, so terrain must tilt itself into view on load.
const TERRAIN_LOAD_PITCH = 60;
const TERRAIN_AUTOTILT_THRESHOLD = 10;
// A 3D layer drawn smaller than this on screen (px, its longer side) does not tilt the map on load.
const TILT_MIN_LAYER_PX = 48;
// Tiled vector sources clip each feature at tile boundaries, so a single
// queried feature only carries the fragment inside one tile. Used to decide
// when a selected polygon must be reassembled from all of its fragments: the layer-types
// registry's vectorTiles types, and 'vector' (MapLibre's own name for a vector tile source).
/** @type {Set<string | undefined>} */
const TILED_VECTOR_SOURCE_TYPES = new Set([...layerTypes.behaviour.vectorTiles, 'vector']);

/**
 * A layer drawn as areas (neither points nor lines): its hover and selection are outlines.
 * @param {{ geometryType?: string | undefined }} layer
 */
function isPolygonLayer(layer) {
  return layer.geometryType !== 'point' && layer.geometryType !== 'line';
}
// How each layer type is treated: the behaviour flags of the layer-types registry
// (data/registries/layer-types.json; registries/browser/layer-types.json), as source-type sets.
// threeD: terrain or a point cloud (3D gesture handlers, terrain); rasterSource: drawn from raster
// tiles or an image, so no features to pick; noFeatureState: feature-state is never set on it;
// noLabels: never gets a label layer.
/** @type {Set<string | undefined>} */
const THREE_D_TYPES = new Set(layerTypes.behaviour.threeD);
/** @type {Set<string | undefined>} */
const RASTER_SOURCE_TYPES = new Set(layerTypes.behaviour.rasterSource);
/** @type {Set<string | undefined>} */
const NO_FEATURE_STATE_TYPES = new Set(layerTypes.behaviour.noFeatureState);
/** @type {Set<string | undefined>} */
const NO_LABEL_TYPES = new Set(layerTypes.behaviour.noLabels);

const MOBILE_GESTURE_CHROME_SELECTOR = [
  'button',
  'a',
  'input',
  'select',
  'textarea',
  '[contenteditable="true"]',
  '.maplibregl-ctrl',
  '.test2-main-zoom-control',
  '.active-layers-toggle',
  '.map-controls',
  '.map-control-panel',
  '.active-layers',
  '.feature-info',
  '.test2-source-panel',
  '.test2-election-pane-resizer',
  '#timelineSlider',
  // The panes over the map: the timeline's list of changes, the legend, a notice (map-overlay.mjs).
  MAP_OVERLAY_SELECTOR
].join(',');
/** @type {Readonly<import('geojson').FeatureCollection>} */
const EMPTY_FEATURE_COLLECTION = Object.freeze({
  type: 'FeatureCollection',
  features: []
});

/**
 * Is this event target in the map's own controls or the page's chrome (not the map surface)?
 * @param {EventTarget | null | undefined} target
 * @returns {boolean}
 */
function isMobileGestureChromeTarget(target) {
  return Boolean(/** @type {Element | null | undefined} */ (target)?.closest?.(MOBILE_GESTURE_CHROME_SELECTOR));
}

/**
 * @param {TouchEvent} event
 * @returns {ScreenPoint[] | null}
 */
function firstTwoTouchPoints(event) {
  if (!event?.touches || event.touches.length < 2) return null;
  const first = event.touches[0];
  const second = event.touches[1];
  if (!first || !second) return null;
  return [
    { x: first.clientX, y: first.clientY },
    { x: second.clientX, y: second.clientY }
  ];
}

/**
 * @param {ScreenPoint[]} points
 * @returns {ScreenPoint}
 */
function midpoint(points) {
  return {
    x: (/** @type {ScreenPoint} */ (points[0]).x + /** @type {ScreenPoint} */ (points[1]).x) / 2,
    y: (/** @type {ScreenPoint} */ (points[0]).y + /** @type {ScreenPoint} */ (points[1]).y) / 2
  };
}

/** @param {ScreenPoint[]} points */
function distance(points) {
  return Math.hypot(/** @type {ScreenPoint} */ (points[1]).x - /** @type {ScreenPoint} */ (points[0]).x, /** @type {ScreenPoint} */ (points[1]).y - /** @type {ScreenPoint} */ (points[0]).y);
}

/** @param {ScreenPoint[]} points */
function angle(points) {
  return Math.atan2(/** @type {ScreenPoint} */ (points[1]).y - /** @type {ScreenPoint} */ (points[0]).y, /** @type {ScreenPoint} */ (points[1]).x - /** @type {ScreenPoint} */ (points[0]).x);
}

/** @param {number} value */
function radiansToDegrees(value) {
  return value * 180 / Math.PI;
}

/** @param {number} value */
function normalizeDeltaDegrees(value) {
  let next = value;
  while (next > 180) next -= 360;
  while (next < -180) next += 360;
  return next;
}

/** @param {unknown} value */
function isLocalTestTileTemplate(value) {
  return typeof value === 'string' && value.startsWith('/render/tiles/');
}

function localTestTilesAvailable() {
  const hostname = globalThis.location?.hostname || '';
  // Set by the browser suite (tests/browser) when it serves the local tile fallback.
  return /** @type {{ __civgraphUseLocalTileFallback?: boolean }} */ (globalThis).__civgraphUseLocalTileFallback === true
    && (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1');
}

/** @param {ControllerLayer} layer */
function getDomLabelLimit(layer) {
  const explicit = Number(layer?.maxDomLabels);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const width = Number(globalThis.innerWidth || 1024);
  const memory = Number(globalThis.navigator?.deviceMemory || 4);
  if (width < 700 || memory <= 2) return 90;
  if (width < 1100 || memory <= 4) return 180;
  return 320;
}

function resolveRuntimeProfile() {
  const width = Number(globalThis.innerWidth || 1024);
  const memory = Number(globalThis.navigator?.deviceMemory || 4);
  const cores = Number(globalThis.navigator?.hardwareConcurrency || 4);
  const dpr = Number(globalThis.devicePixelRatio || 1);
  const reducedMotion = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const lowEnd = width < 700 || memory <= 2 || cores <= 2;
  const medium = !lowEnd && (width < 1100 || memory <= 4 || cores <= 4);
  const workerCount = lowEnd ? 1 : Math.max(1, Math.min(3, cores - 1));
  return {
    deviceClass: lowEnd ? 'low' : (medium ? 'medium' : 'high'),
    workerCount,
    maxTileCacheSize: lowEnd ? 80 : (medium ? 140 : 260),
    maxParallelImageRequests: lowEnd ? 8 : (medium ? 12 : 16),
    fadeDuration: (lowEnd || reducedMotion) ? 0 : 100,
    pixelRatio: lowEnd ? Math.min(dpr, 1.5) : Math.min(dpr, 2),
    reducedMotion
  };
}

/** @param {ControllerLayer} layer */
function resolveFillOpacity(layer) {
  return clamp(layer?.style?.fillOpacity ?? DEFAULT_VECTOR_FILL_OPACITY, 0, 1);
}

/** @param {ControllerLayer} layer */
function resolveLayerOpacity(layer) {
  if (RASTER_SOURCE_TYPES.has(layer?.sourceType)) {
    return clamp(layer.rasterOpacity ?? layer.style?.opacity ?? 0.85, 0, 1);
  }
  return resolveFillOpacity(layer);
}

/**
 * The map. MapLibre asks for the faster of a computer's two graphics processors; a browser that
 * refuses that is asked once more for whichever it would choose itself.
 * @param {import('maplibre-gl').MapOptions} options
 */
function createMap(options) {
  try {
    return new maplibregl.Map(options);
  } catch (error) {
    if (!/webgl/i.test(String(/** @type {{ message?: string }} */ (error)?.message))) throw error;
    const container = typeof options.container === 'string' ? document.getElementById(options.container) : options.container;
    const clear = () => container?.querySelectorAll(':scope > .maplibregl-canvas-container, :scope > .maplibregl-control-container').forEach((element) => element.remove());
    clear();
    try {
      return new maplibregl.Map({ ...options, canvasContextAttributes: { powerPreference: 'default' } });
    } catch (second) {
      clear();
      throw second;
    }
  }
}

export class TestMapLibreController {
  /**
   * @param {string | HTMLElement} container the map's element, or its id
   * @param {ControllerOptions} [options]
   */
  constructor(container, options = {}) {
    // The controller's lifetime (R8): what it puts on document passes this signal, and
    // dispose() takes it away.
    this.lifecycle = new AbortController();
    this.container = container;
    this.options = options;
    // Made by init(); the methods that may run before it test for it.
    /** @type {MapLibreMap} */
    this.map = /** @type {MapLibreMap} */ (/** @type {unknown} */ (null));
    this.maplibreVersion = /** @type {MapLibreGlobal} */ (maplibregl).version;
    this.protocol = new Protocol({ metadata: true });
    /** @type {Map<string, LayerRecord>} */
    this.layers = new Map();
    /** @type {FeatureSelection | null} */
    this.selected = null;
    /** @type {FeatureSelection | null} */
    this.hovered = null;
    /** @type {ControllerMetric[]} */
    this.metrics = [];
    /** @type {Map<string, ControllerMetric>} */
    this.fallbackLayers = new Map();
    /** @type {Map<string, () => void>} */
    this.interactionCleanups = new Map();
    /** @type {Map<string, () => void>} */
    this.fallbackCleanups = new Map();
    /** @type {Map<string, Promise<Set<string>>>} */
    this.duplicateFeatureIdCache = new Map();
    /** @type {Map<string, PMTiles>} */
    this.pmtilesArchiveCache = new Map();
    /**
     * Label-point files by address (label-text.mjs): the points once loaded, null for a file that
     * could not be read (its layer keeps today's anchors), absent while loading or not asked for.
     * @type {Map<string, Map<string, import('./label-text.mjs').LabelPoint> | null>}
     */
    this.labelPoints = new Map();
    /** @type {Set<string>} */
    this.labelPointsLoading = new Set();
    /** The sizes of the labels drawn (label-layout.mjs), from the first refresh on. @type {ReturnType<typeof createLabelLayout> | undefined} */
    this.labelLayout = undefined;
    this.runtimeProfile = resolveRuntimeProfile();
    // Install-once guards (latches) and two-state toggles (flags), as accessors over the shared
    // typed-state helper (MA-L): reads and writes are unchanged, a non-boolean write throws, and
    // an installed guard cannot be cleared.
    defineFlagFields(this, ['mobileGestureGuardInstalled', 'directPanGestureInstalled', 'directWheelGestureInstalled', 'directTwoFingerGestureInstalled', 'documentHoverClearInstalled'], { latch: true });
    defineFlagFields(this, ['mobileGestureResizeObserverEligible', 'directWheelFallbackActive', 'autoTilted']);
    // Which direct gesture is driving the camera, if any (MA-11, gesture-state.mjs).
    this.directGesture = createState(DIRECT_GESTURE);
    // Interface language (preview only: assets/i18n/i18n.js): relabel when it changes or loads.
    if (typeof document !== 'undefined') {
      document.addEventListener('civgraph:langchange', () => this.applyLabelLanguage(), { signal: this.lifecycle.signal });
      // The Irish second line shows for every reader (owner, 24 Nov 2026): load the per-layer Irish
      // name properties once, then relabel what is already drawn.
      if (typeof fetch === 'function') {
        fetch('/assets/i18n/place-name-fields.json', { signal: this.lifecycle.signal })
          .then((r) => (r.ok ? r.json() : null))
          .then((table) => { if (table) { setIrishNameFields(table); this.applyLabelLanguage(); } })
          .catch(() => { /* labels stay English alone */ });
      }
    }
    this.mobileGestureGuardTargetCount = 0;
    /** @type {ResizeObserver | null} */
    this.mobileGestureResizeObserver = null;
    this.mobileGestureResizeFrame = 0;
    /** @type {{ width: number, height: number } | null} */
    this.mobileGestureResizeSize = null;
    /** @type {PanGestureState | null} */
    this.directPanGestureState = null;
    this.directPanFrame = 0;
    /** @type {import('maplibre-gl').LngLatLike | null} */
    this.directPanPendingCenter = null;
    /** @type {{ dx: number, dy: number } | null} */
    this.directPanPendingDelta = null;
    this.directPanFallbackActivations = 0;
    this.directWheelFrame = 0;
    /** @type {number | null} */
    this.directWheelPendingZoom = null;
    /** @type {ReturnType<typeof setTimeout> | 0} */
    this.directWheelEndTimer = 0;
    this.directWheelFallbackActivations = 0;
    /** @type {TwoFingerGestureState | null} */
    this.directTwoFingerGestureState = null;
    this.directTwoFingerGestureFrame = 0;
    /** @type {TwoFingerCamera | null} */
    this.directTwoFingerGesturePending = null;
    this.directTwoFingerFallbackActivations = 0;
    this.mapCursor = '';
    this.cursorMutationCount = 0;
    /** @type {((event: Event) => void) | null} */
    this.documentHoverClearHandler = null;
    maplibregl.addProtocol('pmtiles', this.protocol.tile);
    // A terrain DEM or drape with a tile index (indexed-tiles.mjs): only the tiles it holds are fetched.
    maplibregl.addProtocol(INDEXED_TILES_PROTOCOL, loadIndexedTile);
  }

  /** Removes what the controller put on document and the map's container (R8). */
  dispose() {
    this.lifecycle.abort();
  }

  init() {
    if (typeof __MAPLIBRE_WORKER_URL__ === 'string' && __MAPLIBRE_WORKER_URL__ && typeof maplibregl.setWorkerUrl === 'function') {
      maplibregl.setWorkerUrl(__MAPLIBRE_WORKER_URL__);
    }
    if (Number.isFinite(this.runtimeProfile.workerCount)) {
      /** @type {MapLibreGlobal} */ (maplibregl).workerCount = this.runtimeProfile.workerCount;
    }
    if (Number.isFinite(this.runtimeProfile.maxParallelImageRequests)) {
      /** @type {MapLibreGlobal} */ (maplibregl).maxParallelImageRequests = this.runtimeProfile.maxParallelImageRequests;
    }
    this.map = createMap({
      container: this.container,
      // No base map in the style itself: BasemapManager (./basemap.mjs) adds it once the style
      // has loaded, from the first provider of its chain that answers, below every other layer.
      style: { version: 8, sources: {}, layers: [] },
      transformRequest: (url, resourceType) => this.basemap?.transformRequest(url, resourceType),
      center: [-8.05, 53.4],
      zoom: 5.8,
      minZoom: 4,
      maxZoom: 22,
      attributionControl: false,
      fadeDuration: this.runtimeProfile.fadeDuration,
      maxTileCacheSize: this.runtimeProfile.maxTileCacheSize,
      pixelRatio: this.runtimeProfile.pixelRatio,
      refreshExpiredTiles: false,
      renderWorldCopies: false,
      interactive: true,
      dragRotate: true,
      dragPan: true,
      touchZoomRotate: true,
      touchPitch: true,
      pitchWithRotate: true,
      scrollZoom: true,
      cooperativeGestures: false
    });
    // The map credits are always shown in full, at every width. They used to start folded behind
    // an (i) button, which the OpenStreetMap tile policy forbids ("beneath UI, behind toggles")
    // and OpenFreeMap's terms do not allow either: both require the credit to be visible.
    this.map.addControl(new maplibregl.AttributionControl({ compact: false }));
    /** The tone of the base map drawn now: labels take dark halos on a dark one. @type {'light' | 'dark'} */
    this.basemapTone = 'light';
    /** @type {BasemapManager} */
    this.basemap = new BasemapManager(this.map, {
      theme: typeof document !== 'undefined' && document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light',
      onChange: () => this.syncLabelsToBasemapTone()
    });
    this.whenStyleReady(() => /** @type {BasemapManager} */ (this.basemap).useDefault());

    this.recordMetric({
      event: 'runtime-profile',
      profile: this.runtimeProfile
    });

    this.map.doubleClickZoom?.disable();
    this.enableGestureHandlers();
    this.installMobileGestureGuards();
    this.installDirectPanGestureFallback();
    this.installDirectWheelGestureFallback();
    this.installDirectTwoFingerGestureFallback();
    this.installDocumentHoverClear();
    this.installSourceHealthWatch();
    this.applyMobileTouchContract();
    this.map.on('load', () => {
      this.enableGestureHandlers();
      this.applyMobileTouchContract();
    });
    this.map.on('styledata', () => {
      this.enableGestureHandlers();
      this.applyMobileTouchContract();
    });
    this.map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-left');
    this.map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
    this.map.on('moveend', () => {
      if (!this.directGestureActive) this.notifyChange();
    });
    this.map.on('idle', () => {
      if (!this.directGestureActive) this.notifyChange();
      this.refreshSelectionOutline();
    });
    this.map.fitBounds(IRELAND_BOUNDS, { padding: 28, duration: 0 });
  }

  /**
   * Runs `fn` once the map's style has loaded (at once if it has).
   * @param {() => void} fn
   */
  whenStyleReady(fn) {
    if (this.map?.isStyleLoaded?.()) { fn(); return; }
    this.map?.once('style.load', () => fn());
  }

  /** A direct gesture is driving the camera (a view of directGesture, MA-11). */
  get directGestureActive() {
    return this.directGesture.state() !== 'idle';
  }

  installDocumentHoverClear() {
    if (this.documentHoverClearInstalled) return;
    this.documentHoverClearInstalled = true;
    this.documentHoverClearHandler = (event) => {
      if (!this.hovered || !this.map) return;
      const target = /** @type {Element | null} */ (event.target);
      const mapContainer = this.map.getContainer?.();
      if (!mapContainer) return;
      const isInsideMap = mapContainer.contains(target);
      const isInteractiveMapTarget = isInsideMap && !target?.closest?.([
        '.maplibre-dom-label',
        '.test2-election-seat-group',
        '.maplibregl-canvas',
        '.maplibregl-canvas-container'
      ].join(','));
      if (isInsideMap && !isMobileGestureChromeTarget(target) && !isInteractiveMapTarget) return;
      this.clearHover();
    };
    document.addEventListener('pointerdown', this.documentHoverClearHandler, { capture: true, signal: this.lifecycle.signal });
  }

  readCameraState() {
    if (!this.map) return null;
    const center = this.map.getCenter();
    return {
      lng: center.lng,
      lat: center.lat,
      zoom: this.map.getZoom(),
      pitch: this.map.getPitch(),
      bearing: this.map.getBearing()
    };
  }

  /**
   * @param {CameraState | null | undefined} camera
   * @param {{ lng?: number, lat?: number, zoom?: number, pitch?: number, bearing?: number }} [thresholds]
   * @returns {boolean}
   */
  cameraMovedSince(camera, thresholds = {}) {
    if (!camera || !this.map) return false;
    const current = this.readCameraState();
    if (!current) return false;
    const lngEpsilon = thresholds.lng ?? 0.000001;
    const latEpsilon = thresholds.lat ?? 0.000001;
    const zoomEpsilon = thresholds.zoom ?? 0.0005;
    const pitchEpsilon = thresholds.pitch ?? 0.05;
    const bearingEpsilon = thresholds.bearing ?? 0.05;
    return Math.abs(current.lng - camera.lng) > lngEpsilon
      || Math.abs(current.lat - camera.lat) > latEpsilon
      || Math.abs(current.zoom - camera.zoom) > zoomEpsilon
      || Math.abs(current.pitch - camera.pitch) > pitchEpsilon
      || Math.abs(normalizeDeltaDegrees(current.bearing - camera.bearing)) > bearingEpsilon;
  }

  /**
   * @param {Element | null} [target]
   * @param {number | null} [pointerId]
   */
  resetDirectPanGestureState(target = null, pointerId = null) {
    if (this.directPanFrame) {
      cancelAnimationFrame(this.directPanFrame);
      this.directPanFrame = 0;
    }
    this.directPanPendingCenter = null;
    this.directPanPendingDelta = null;
    const state = this.directPanGestureState;
    if (state) {
      if (state.nativeCheckFrame) {
        cancelAnimationFrame(state.nativeCheckFrame);
        state.nativeCheckFrame = 0;
      }
      const releaseTarget = target || state.target || this.map?.getContainer?.();
      const releasePointerId = pointerId ?? state.pointerId;
      try {
        // A pointer id is always set by then: the state's own when none is given.
        if (releaseTarget?.hasPointerCapture?.(/** @type {number} */ (releasePointerId))) {
          releaseTarget.releasePointerCapture(/** @type {number} */ (releasePointerId));
        }
      } catch {
        // Ignore browsers that throw after implicit release.
      }
    }
    this.directPanGestureState = null;
  }

  /**
   * Whether two fingers may turn the map. Not on a touch screen: a pinch there should zoom, and
   * with rotation on, the slightest twist of a pinch turned the map as well
   * (2026-10-18). The compass button still turns it back to north, and a mouse can still rotate
   * with a right-drag. The exception is a 3D view (terrain or a point cloud), where turning to
   * look around is the point: there a deliberate twist rotates, as PR #12 proposed;
   * MapLibre only starts rotating once the fingers have turned well past a pinch's wobble.
   */
  touchRotationAllowed() {
    if (this.has3dLayer()) return true;
    try {
      return !globalThis.matchMedia?.('(pointer: coarse)')?.matches;
    } catch {
      return true;
    }
  }

  has3dLayer() {
    for (const record of this.layers?.values?.() || []) {
      const type = record?.config?.sourceType;
      if (type === 'raster-dem' || type === 'point-cloud') return true;
    }
    return false;
  }

  enableGestureHandlers() {
    if (!this.map) return;
    this.map.dragPan?.enable?.();
    this.map.dragRotate?.enable?.();
    this.map.touchZoomRotate?.enable?.();
    if (this.touchRotationAllowed()) this.map.touchZoomRotate?.enableRotation?.();
    else this.map.touchZoomRotate?.disableRotation?.();
    this.map.touchPitch?.enable?.();
    this.map.scrollZoom?.enable?.();
    this.map.keyboard?.enable?.();
    this.applyMobileTouchContract();
  }

  setMapCursor(cursor = '') {
    const nextCursor = cursor || '';
    const canvas = this.map?.getCanvas?.();
    if (this.mapCursor === nextCursor && (!canvas || canvas.style.cursor === nextCursor)) return;
    this.mapCursor = nextCursor;
    if (canvas && canvas.style.cursor !== nextCursor) {
      canvas.style.cursor = nextCursor;
      this.cursorMutationCount += 1;
    }
  }

  installMobileGestureGuards() {
    if (!this.map || this.mobileGestureGuardInstalled) return;
    const root = this.map.getContainer?.();
    if (!root?.addEventListener) return;
    this.mobileGestureGuardInstalled = true;
    const preventBrowserMapGesture = (/** @type {Event} */ event) => {
      if (isMobileGestureChromeTarget(event.target)) return;
      if (event.cancelable) event.preventDefault();
    };
    const refreshTouchContract = (/** @type {Event} */ event) => {
      if (isMobileGestureChromeTarget(event.target)) return;
      this.applyMobileTouchContract();
    };
    const guardTargets = new Set([
      root,
      this.map.getCanvasContainer?.()
    ].filter(Boolean));
    const nonPassive = { passive: false };
    const passive = { passive: true };
    for (const target of guardTargets) {
      target.addEventListener('touchstart', refreshTouchContract, passive);
      target.addEventListener('gesturestart', preventBrowserMapGesture, nonPassive);
      target.addEventListener('gesturechange', preventBrowserMapGesture, nonPassive);
      target.addEventListener('gestureend', preventBrowserMapGesture, nonPassive);
    }
    this.mobileGestureGuardTargetCount = guardTargets.size;
    this.installMobileGestureResizeObserver(root);
  }

  installDirectPanGestureFallback() {
    if (!this.map || this.directPanGestureInstalled) return;
    const root = this.map.getContainer?.();
    if (!root?.addEventListener) return;
    this.directPanGestureInstalled = true;

    /** @type {Record<string, { distance: number, elapsedMs: number, samples: number }>} */
    const fallbackThresholds = {
      touch: { distance: 24, elapsedMs: 120, samples: 3 },
      mouse: { distance: 14, elapsedMs: 48, samples: 2 },
      pen: { distance: 18, elapsedMs: 80, samples: 2 },
      default: { distance: 18, elapsedMs: 80, samples: 2 }
    };
    const observerOptions = { passive: false, signal: this.lifecycle.signal };
    const applyPendingPan = () => {
      this.directPanFrame = 0;
      const delta = this.directPanPendingDelta;
      this.directPanPendingDelta = null;
      const nextCenter = this.directPanPendingCenter;
      this.directPanPendingCenter = null;
      if (!this.map) return;
      if (delta) {
        const centerPoint = this.map.project(this.map.getCenter());
        const center = this.map.unproject([
          centerPoint.x - delta.dx,
          centerPoint.y - delta.dy
        ]);
        this.map.jumpTo({ center });
        return;
      }
      if (nextCenter) this.map.jumpTo({ center: nextCenter });
    };
    const schedulePanDelta = (/** @type {number} */ dx, /** @type {number} */ dy) => {
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return;
      const pending = this.directPanPendingDelta || { dx: 0, dy: 0 };
      pending.dx += dx;
      pending.dy += dy;
      this.directPanPendingDelta = pending;
      this.directPanPendingCenter = null;
      if (this.directPanFrame) return;
      this.directPanFrame = requestAnimationFrame(applyPendingPan);
    };
    const flushPan = () => {
      if (this.directPanFrame) {
        cancelAnimationFrame(this.directPanFrame);
        this.directPanFrame = 0;
      }
      applyPendingPan();
    };
    const canActivateFallback = (/** @type {PanGestureState} */ state) => {
      const thresholds = fallbackThresholds[state.pointerType] || /** @type {{ distance: number; elapsedMs: number; samples: number; }} */ (fallbackThresholds['default']);
      const elapsed = performance.now() - state.startedAt;
      return Math.hypot(state.latestDx, state.latestDy) >= thresholds.distance
        && state.noCameraSamples >= thresholds.samples
        && elapsed >= thresholds.elapsedMs;
    };
    const scheduleNativeFailureCheck = (/** @type {PanGestureState} */ state) => {
      if (state.nativeCheckFrame || state.fallbackActive || state.nativeMoved) return;
      state.nativeCheckFrame = requestAnimationFrame(() => {
        state.nativeCheckFrame = 0;
        if (this.directPanGestureState !== state || state.cancelled || state.fallbackActive || state.nativeMoved) return;
        if (this.cameraMovedSince(state.camera, { lng: 0.000005, lat: 0.000005 })) {
          state.nativeMoved = true;
          return;
        }
        if (!canActivateFallback(state)) return;
        state.fallbackActive = true;
        state.moved = true;
        this.directPanFallbackActivations += 1;
        this.directGesture.to('pan');
        schedulePanDelta(state.latestDx, state.latestDy);
        state.lastX = state.latestX;
        state.lastY = state.latestY;
      });
    };
    const begin = (/** @type {PointerEvent} */ event) => {
      if (isMobileGestureChromeTarget(event.target)) return;
      if (event.button !== undefined && event.button !== 0) return;
      if (this.directPanGestureState && event.pointerType === 'touch') {
        this.directPanGestureState.cancelled = true;
        return;
      }
      if (this.directPanGestureState || event.isPrimary === false) return;
      const center = this.map.getCenter();
      this.directPanGestureState = {
        pointerId: event.pointerId,
        pointerType: event.pointerType || 'mouse',
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        latestX: event.clientX,
        latestY: event.clientY,
        center,
        camera: this.readCameraState(),
        startedAt: performance.now(),
        latestDx: 0,
        latestDy: 0,
        noCameraSamples: 0,
        moved: false,
        fallbackActive: false,
        nativeMoved: false,
        nativeCheckFrame: 0,
        cancelled: false,
        captured: false,
        // The listeners are on the map's container.
        target: /** @type {Element} */ (event.currentTarget || root)
      };
    };
    const move = (/** @type {PointerEvent} */ event) => {
      const state = this.directPanGestureState;
      if (!state || state.cancelled || event.pointerId !== state.pointerId) return;
      const dx = event.clientX - state.startX;
      const dy = event.clientY - state.startY;
      state.latestX = event.clientX;
      state.latestY = event.clientY;
      state.latestDx = dx;
      state.latestDy = dy;
      if (!state.fallbackActive && this.cameraMovedSince(state.camera, { lng: 0.000005, lat: 0.000005 })) {
        state.nativeMoved = true;
        return;
      }
      if (!state.fallbackActive) {
        const thresholds = fallbackThresholds[state.pointerType] || /** @type {{ distance: number; elapsedMs: number; samples: number; }} */ (fallbackThresholds['default']);
        if (Math.hypot(dx, dy) < thresholds.distance) return;
        state.noCameraSamples += 1;
        scheduleNativeFailureCheck(state);
        return;
      }
      state.moved = true;
      if (!state.captured) {
        try {
          /** @type {Element | null} */ (event.currentTarget)?.setPointerCapture?.(event.pointerId);
          state.captured = true;
        } catch {
          // Pointer capture is best-effort; document-level pointerup still clears state.
        }
      }
      this.directGesture.to('pan');
      const stepDx = event.clientX - state.lastX;
      const stepDy = event.clientY - state.lastY;
      state.lastX = event.clientX;
      state.lastY = event.clientY;
      schedulePanDelta(stepDx, stepDy);
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
    };
    const end = (/** @type {PointerEvent} */ event) => {
      const state = this.directPanGestureState;
      if (!state || (event?.pointerId !== undefined && event.pointerId !== state.pointerId)) return;
      if (state.nativeCheckFrame) {
        cancelAnimationFrame(state.nativeCheckFrame);
        state.nativeCheckFrame = 0;
      }
      if (state.fallbackActive || state.moved) {
        flushPan();
        if (state.fallbackActive) {
          if (event?.cancelable) event.preventDefault();
          event?.stopPropagation?.();
        }
        this.directGesture.to('idle');
        this.notifyChange();
      }
      this.resetDirectPanGestureState(/** @type {Element} */ (event?.currentTarget || root), state.pointerId);
    };

    root.addEventListener('pointerdown', begin, observerOptions);
    root.addEventListener('pointermove', move, observerOptions);
    root.addEventListener('pointerup', end, observerOptions);
    root.addEventListener('pointercancel', end, observerOptions);
    root.addEventListener('lostpointercapture', end, observerOptions);
    document.addEventListener('pointerup', end, observerOptions);
    document.addEventListener('pointercancel', end, observerOptions);
  }

  installDirectWheelGestureFallback() {
    if (!this.map || this.directWheelGestureInstalled) return;
    const root = this.map.getContainer?.();
    if (!root?.addEventListener) return;
    this.directWheelGestureInstalled = true;

    const applyPendingWheel = () => {
      this.directWheelFrame = 0;
      const zoom = this.directWheelPendingZoom;
      this.directWheelPendingZoom = null;
      if (!Number.isFinite(zoom) || !this.map) return;
      this.map.jumpTo({ zoom: /** @type {number} */ (zoom) });
    };
    const scheduleWheelEnd = () => {
      if (this.directWheelEndTimer) clearTimeout(this.directWheelEndTimer);
      this.directWheelEndTimer = setTimeout(() => {
        this.directWheelEndTimer = 0;
        this.directWheelFallbackActive = false;
        this.directGesture.to('idle');
        this.notifyChange();
      }, 140);
    };
    const scheduleWheelFallback = (/** @type {number} */ zoom, /** @type {CameraState | null} */ camera) => {
      requestAnimationFrame(() => {
        if (!this.map || this.cameraMovedSince(camera, { zoom: 0.001 })) return;
        if (!this.directWheelFallbackActive) {
          this.directWheelFallbackActive = true;
          this.directWheelFallbackActivations += 1;
        }
        this.directWheelPendingZoom = zoom;
        this.directGesture.to('wheel');
        if (!this.directWheelFrame) this.directWheelFrame = requestAnimationFrame(applyPendingWheel);
        scheduleWheelEnd();
      });
    };
    const onWheel = (/** @type {WheelEvent} */ event) => {
      if (isMobileGestureChromeTarget(event.target)) return;
      const scale = event.deltaMode === 1
        ? 40
        : (event.deltaMode === 2 ? Math.max(1, globalThis.innerHeight || 800) : 1);
      const deltaY = Number(event.deltaY || 0) * scale;
      if (!Number.isFinite(deltaY) || deltaY === 0) return;
      const minZoom = typeof this.map.getMinZoom === 'function' ? this.map.getMinZoom() : 0;
      const maxZoom = typeof this.map.getMaxZoom === 'function' ? this.map.getMaxZoom() : 22;
      const baseZoom = /** @type {number} */ (Number.isFinite(this.directWheelPendingZoom) ? this.directWheelPendingZoom : this.map.getZoom());
      const nextZoom = clamp(baseZoom - (deltaY / 450), minZoom, maxZoom);
      if (!this.directWheelFallbackActive) {
        scheduleWheelFallback(nextZoom, this.readCameraState());
        return;
      }
      this.directWheelPendingZoom = nextZoom;
      this.directGesture.to('wheel');
      if (!this.directWheelFrame) this.directWheelFrame = requestAnimationFrame(applyPendingWheel);
      scheduleWheelEnd();
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
    };

    root.addEventListener('wheel', onWheel, { passive: false });
  }

  installDirectTwoFingerGestureFallback() {
    if (!this.map || this.directTwoFingerGestureInstalled) return;
    const root = this.map.getContainer?.();
    if (!root?.addEventListener) return;
    this.directTwoFingerGestureInstalled = true;

    const observerOptions = { passive: false };
    const blockBrowserGesture = (/** @type {Event} */ event) => {
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
    };
    const applyPendingTwoFingerGesture = () => {
      this.directTwoFingerGestureFrame = 0;
      const next = this.directTwoFingerGesturePending;
      this.directTwoFingerGesturePending = null;
      if (!next || !this.map) return;
      this.map.jumpTo(next);
    };
    const scheduleTwoFingerGesture = (/** @type {TwoFingerCamera} */ next) => {
      this.directTwoFingerGesturePending = next;
      if (this.directTwoFingerGestureFrame) return;
      this.directTwoFingerGestureFrame = requestAnimationFrame(applyPendingTwoFingerGesture);
    };
    const flushTwoFingerGesture = () => {
      if (this.directTwoFingerGestureFrame) {
        cancelAnimationFrame(this.directTwoFingerGestureFrame);
        this.directTwoFingerGestureFrame = 0;
      }
      applyPendingTwoFingerGesture();
    };
    /**
     * @param {TwoFingerGestureState | null} state
     * @param {ScreenPoint[]} points
     * @returns {TwoFingerCamera | null}
     */
    const computeTwoFingerCamera = (state, points) => {
      const nextDistance = distance(points);
      if (!state || !Number.isFinite(nextDistance) || nextDistance <= 0) return null;
      const nextMidpoint = midpoint(points);
      const centerPoint = this.map.project(state.center);
      const minZoom = typeof this.map.getMinZoom === 'function' ? this.map.getMinZoom() : 0;
      const maxZoom = typeof this.map.getMaxZoom === 'function' ? this.map.getMaxZoom() : 22;
      const scale = nextDistance / state.distance;
      const zoom = clamp(state.zoom + Math.log2(Math.max(scale, 0.01)), minZoom, maxZoom);
      // On a touch screen the fallback, like the native handler, only zooms and pans: it used to
      // turn and tilt the map with no threshold at all, so nearly every pinch also rotated it.
      const turns = this.touchRotationAllowed();
      const bearingDelta = normalizeDeltaDegrees(radiansToDegrees(angle(points) - state.angle));
      const bearing = turns ? state.bearing + bearingDelta : state.bearing;
      const pitch = turns ? clamp(state.pitch - ((nextMidpoint.y - state.midpoint.y) * 0.18), 0, 60) : state.pitch;
      const center = this.map.unproject([
        centerPoint.x - (nextMidpoint.x - state.midpoint.x),
        centerPoint.y - (nextMidpoint.y - state.midpoint.y)
      ]);
      return { center, zoom, bearing, pitch };
    };
    // MapLibre deliberately holds still at the start of a pinch (it waits for a clear zoom), so a
    // still camera one frame in is not a failure: the fallback used to take over almost every
    // pinch and fight the native handler. It now waits several frames and for a clear change in
    // the fingers' spread or position before deciding the native handler is not running.
    const NATIVE_GRACE_FRAMES = 8;
    const clearlyMoving = (/** @type {TwoFingerGestureState} */ state) => {
      const points = state.latestPoints;
      if (!points) return false;
      const spread = Math.abs(Math.log2(Math.max(distance(points) / state.distance, 0.01)));
      const mid = midpoint(points);
      return spread > 0.2 || Math.hypot(mid.x - state.midpoint.x, mid.y - state.midpoint.y) > 24;
    };
    /** @param {TwoFingerGestureState} state */
    const scheduleNativeFailureCheck = (state) => {
      if (state.nativeCheckFrame || state.fallbackActive || state.nativeMoved) return;
      state.nativeCheckFrame = requestAnimationFrame(() => {
        state.nativeCheckFrame = 0;
        if (this.directTwoFingerGestureState !== state || state.fallbackActive || state.nativeMoved) return;
        if (this.cameraMovedSince(state.camera)) {
          state.nativeMoved = true;
          return;
        }
        state.stillFrames = (state.stillFrames || 0) + 1;
        if (state.stillFrames < NATIVE_GRACE_FRAMES || !clearlyMoving(state)) {
          scheduleNativeFailureCheck(state);
          return;
        }
        const next = state.latestPoints ? computeTwoFingerCamera(state, state.latestPoints) : null;
        if (!next) return;
        state.fallbackActive = true;
        this.directTwoFingerFallbackActivations += 1;
        this.directGesture.to('pinch');
        scheduleTwoFingerGesture(next);
      });
    };
    const begin = (/** @type {TouchEvent} */ event) => {
      if (isMobileGestureChromeTarget(event.target)) return false;
      const points = firstTwoTouchPoints(event);
      if (!points) return false;
      const initialDistance = distance(points);
      if (!Number.isFinite(initialDistance) || initialDistance <= 0) return false;
      this.resetDirectPanGestureState(root);
      const center = this.map.getCenter();
      this.directTwoFingerGestureState = {
        distance: initialDistance,
        midpoint: midpoint(points),
        angle: angle(points),
        center,
        zoom: this.map.getZoom(),
        pitch: this.map.getPitch(),
        bearing: this.map.getBearing(),
        camera: this.readCameraState(),
        latestPoints: points,
        nativeCheckFrame: 0,
        fallbackActive: false,
        nativeMoved: false
      };
      return true;
    };
    const move = (/** @type {TouchEvent} */ event) => {
      if (isMobileGestureChromeTarget(event.target)) return;
      const points = firstTwoTouchPoints(event);
      if (!points) return;
      if (!this.directTwoFingerGestureState && !begin(event)) return;
      const state = this.directTwoFingerGestureState;
      if (!state) return;
      state.latestPoints = points;
      if (!state.fallbackActive && this.cameraMovedSince(state.camera)) {
        state.nativeMoved = true;
        return;
      }
      if (!state.fallbackActive) {
        scheduleNativeFailureCheck(state);
        return;
      }
      const next = computeTwoFingerCamera(state, points);
      if (!next) return;
      this.directGesture.to('pinch');
      scheduleTwoFingerGesture(next);
      blockBrowserGesture(event);
    };
    const end = (/** @type {TouchEvent} */ event) => {
      if (!this.directTwoFingerGestureState) return;
      if (event.touches && event.touches.length >= 2) return;
      const state = this.directTwoFingerGestureState;
      if (state.nativeCheckFrame) {
        cancelAnimationFrame(state.nativeCheckFrame);
        state.nativeCheckFrame = 0;
      }
      if (state.fallbackActive) flushTwoFingerGesture();
      this.directTwoFingerGestureState = null;
      this.resetDirectPanGestureState(root);
      this.enableGestureHandlers();
      if (state.fallbackActive) {
        this.directGesture.to('idle');
        this.notifyChange();
        blockBrowserGesture(event);
      }
    };

    root.addEventListener('touchstart', begin, observerOptions);
    root.addEventListener('touchmove', move, observerOptions);
    root.addEventListener('touchend', end, observerOptions);
    root.addEventListener('touchcancel', end, observerOptions);
  }

  /** @param {HTMLElement} root */
  installMobileGestureResizeObserver(root) {
    if (!this.map || this.mobileGestureResizeObserver || typeof ResizeObserver === 'undefined') return;
    if (!this.shouldInstallMobileGestureResizeObserver()) {
      this.mobileGestureResizeObserverEligible = false;
      return;
    }
    this.mobileGestureResizeObserverEligible = true;
    const readSize = (/** @type {ResizeObserverEntry | undefined} */ entry) => {
      const box = Array.isArray(entry?.borderBoxSize) ? entry.borderBoxSize[0] : entry?.borderBoxSize;
      const width = Number(box?.inlineSize);
      const height = Number(box?.blockSize);
      if (Number.isFinite(width) && Number.isFinite(height)) return { width, height };
      const rect = root.getBoundingClientRect?.();
      if (!rect) return null;
      return { width: rect.width, height: rect.height };
    };
    const sizeChanged = (/** @type {{ width: number, height: number }} */ next) => {
      const previous = this.mobileGestureResizeSize;
      this.mobileGestureResizeSize = next;
      if (!previous) return false;
      return Math.abs(next.width - previous.width) > 0.5 || Math.abs(next.height - previous.height) > 0.5;
    };
    const scheduleRefresh = (/** @type {ResizeObserverEntry[]} */ entries = []) => {
      const nextSize = readSize(entries[0]);
      this.applyMobileTouchContract();
      if (!nextSize || !sizeChanged(nextSize)) return;
      if (this.mobileGestureResizeFrame) return;
      this.mobileGestureResizeFrame = requestAnimationFrame(() => {
        this.mobileGestureResizeFrame = 0;
        this.applyMobileTouchContract();
        this.map?.resize?.();
      });
    };
    this.mobileGestureResizeObserver = new ResizeObserver(scheduleRefresh);
    this.mobileGestureResizeObserver.observe(root);
  }

  shouldInstallMobileGestureResizeObserver() {
    const matches = (/** @type {string} */ query) => {
      try {
        return Boolean(globalThis.matchMedia?.(query)?.matches);
      } catch {
        return false;
      }
    };
    return matches('(pointer: coarse)') || matches('(max-width: 768px)');
  }

  applyMobileTouchContract() {
    if (!this.map) return;
    const elements = /** @type {HTMLElement[]} */ ([
      document.getElementById(typeof this.container === 'string' ? this.container : ''),
      this.map.getContainer?.(),
      this.map.getCanvasContainer?.(),
      this.map.getCanvas?.()
    ].filter(Boolean));
    for (const element of new Set(elements)) {
      element.style.touchAction = 'none';
      element.style.overscrollBehavior = 'contain';
      element.style.userSelect = 'none';
      element.style.webkitUserSelect = 'none';
      /** @type {WebkitTouchStyle} */ (element.style).webkitTouchCallout = 'none';
      /** @type {WebkitTouchStyle} */ (element.style).webkitOverflowScrolling = 'auto';
    }
    const canvas = this.map.getCanvas?.();
    if (canvas) canvas.style.pointerEvents = 'auto';
  }

  getMobileGestureDiagnostics() {
    if (!this.map) return null;
    this.applyMobileTouchContract();
    const canvas = this.map.getCanvas?.();
    const canvasContainer = this.map.getCanvasContainer?.();
    const root = this.map.getContainer?.();
    const rect = canvas?.getBoundingClientRect?.();
    const x = rect ? rect.left + rect.width * 0.5 : 0;
    const y = rect ? rect.top + rect.height * 0.5 : 0;
    const top = rect ? document.elementFromPoint(x, y) : null;
    return {
      topTag: top?.tagName || '',
      topClass: top?.className ? String(top.className) : '',
      topIsCanvas: top === canvas,
      topWithinMap: Boolean(top?.closest?.('#map')),
      topWithinCanvasContainer: Boolean(canvasContainer?.contains?.(top)),
      rootTouchAction: root ? getComputedStyle(root).touchAction : '',
      canvasTouchAction: canvas ? getComputedStyle(canvas).touchAction : '',
      canvasContainerTouchAction: canvasContainer ? getComputedStyle(canvasContainer).touchAction : '',
      dragPanEnabled: typeof this.map.dragPan?.isEnabled === 'function' ? this.map.dragPan.isEnabled() : true,
      scrollZoomEnabled: typeof this.map.scrollZoom?.isEnabled === 'function' ? this.map.scrollZoom.isEnabled() : true,
      dragRotateEnabled: typeof this.map.dragRotate?.isEnabled === 'function' ? this.map.dragRotate.isEnabled() : true,
      touchZoomEnabled: typeof this.map.touchZoomRotate?.isEnabled === 'function' ? this.map.touchZoomRotate.isEnabled() : true,
      touchPitchEnabled: typeof this.map.touchPitch?.isEnabled === 'function' ? this.map.touchPitch.isEnabled() : true,
      touchRotationAllowed: this.touchRotationAllowed(),
      guardTargetCount: this.mobileGestureGuardTargetCount || 0,
      resizeObserverTargets: this.mobileGestureResizeObserver ? 1 : 0,
      resizeObserverMobileEligible: this.mobileGestureResizeObserverEligible,
      nativeGesturePrimary: true,
      directPanFallbackMode: 'emergency',
      directWheelFallbackMode: 'emergency',
      directTwoFingerFallbackMode: 'emergency',
      directPanGestureInstalled: this.directPanGestureInstalled,
      directWheelGestureInstalled: this.directWheelGestureInstalled,
      directTwoFingerGestureInstalled: this.directTwoFingerGestureInstalled,
      directPanFallbackActivations: this.directPanFallbackActivations,
      directWheelFallbackActivations: this.directWheelFallbackActivations,
      directTwoFingerFallbackActivations: this.directTwoFingerFallbackActivations,
      mapCursor: this.mapCursor,
      cursorMutationCount: this.cursorMutationCount
    };
  }

  // fit: false keeps the camera where it is (the timeline stepping between editions or
  // elections); the caller fits instead when it wants to.
  /**
   * @param {ControllerLayer} layer
   * @param {{ fit?: boolean }} [options]
   * @returns {Promise<void>}
   */
  async loadLayer(layer, { fit = true } = {}) {
    if (layer.loadable === false || layer.sourceType === 'unconverted') {
      throw new Error(`${layer.name} is not yet converted for the /test MapLibre renderer`);
    }
    if (this.layers.has(layer.id)) {
      if (fit) this.fitToLayer(layer.id);
      return;
    }
    // The layer's load machine (layer-load.mjs): a layer already loading is waited for, not
    // added a second time.
    const loads = this.layerLoads || (this.layerLoads = /** @type {Map<string, LayerLoad>} */ (new Map()));
    const pending = loads.get(layer.id);
    if (pending) {
      await pending.promise;
      if (fit && this.layers.has(layer.id)) this.fitToLayer(layer.id);
      return;
    }
    /** @type {LayerLoad} */
    const load = { run: LAYER_LOAD.start(), promise: null };
    load.run.to('loading');
    loads.set(layer.id, load);
    load.promise = this.addLayerToMap(layer, { fit }, load).finally(() => {
      if (loads.get(layer.id) === load) loads.delete(layer.id);
    });
    return load.promise;
  }

  /**
   * loadLayer's work once the layer is known not to be on the map or on its way.
   * @param {ControllerLayer} layer
   * @param {{ fit: boolean }} options
   * @param {LayerLoad} load
   * @returns {Promise<void>}
   */
  async addLayerToMap(layer, { fit }, load) {
    const started = performance.now();
    const sourceId = `${layer.id}-source`;
    const fillId = `${layer.id}-fill`;
    const lineId = `${layer.id}-line`;
    const rasterId = `${layer.id}-raster`;
    const hoverId = `${layer.id}-hover`;
    const hoverLineId = `${layer.id}-hover-line`;
    const selectedFillId = `${layer.id}-selected-fill`;
    const selectedId = `${layer.id}-selected`;
    const labelId = `${layer.id}-label`;

    await this.waitForMap();
    const duplicateFeatureIds = await this.loadDuplicateFeatureIds(layer);
    // Taken off while it was loading (unloadLayer): add nothing.
    if (load.run.state() !== 'loading') return;

    // The layer's renderer (layer-kinds/: the layer-type code registry) says how it is drawn.
    // Null only for a type nothing draws, and buildSource throws for those before the renderer is
    // read again (unsupported sourceType), so past the branch below it is always there.
    const renderer = /** @type {import('./layer-kinds/types.mjs').LayerRenderer} */ (layerRenderer(layer.sourceType));
    /** @type {OverlayIds} */
    let interactionOverlayIds = { layerIds: [], sourceIds: [] };
    if (renderer?.customLayer) {
      // Point clouds render as a MapLibre CustomLayerInterface owning their own
      // WebGL draw (see addPointCloudLayer below). There is no MapLibre
      // source/layer to add, and the point-cloud modules are lazy-loaded on first
      // use so they cost zero bytes and zero runtime until a cloud is opened.
      await this.addPointCloudLayer(layer);
      if (load.run.state() !== 'loading') {
        this.removePointCloudLayer(layer.id);
        return;
      }
    } else {
      // A type no renderer draws throws here (buildSource: unsupported sourceType).
      const source = this.buildSource(layer);
      this.map.addSource(sourceId, source);
      // Every renderer with a source has a draw (layer-kinds/, tests/unit/map-layer-kinds.test.mjs). It
      // calls back the controller's methods with this same layer, the ControllerLayer they declare.
      interactionOverlayIds = /** @type {NonNullable<import('./layer-kinds/types.mjs').LayerRenderer['draw']>} */ (renderer.draw)(
        /** @type {import('./layer-kinds/types.mjs').LayerHost} */ (/** @type {unknown} */ (this)), layer, { sourceId, fillId, lineId, rasterId, hoverId, selectedFillId, selectedId });
    }
    const labelLayerIds = this.addLabelLayers(layer, { sourceId, labelId });

    load.run.to('loaded');
    this.layers.set(layer.id, {
      config: layer,
      sourceId,
      sourceIds: [sourceId, ...interactionOverlayIds.sourceIds],
      layerIds: [
        fillId,
        lineId,
        hoverId,
        hoverLineId,
        selectedFillId,
        selectedId,
        ...interactionOverlayIds.layerIds,
        labelId,
        rasterId
      ].filter((id) => this.map.getLayer(id)),
      labelLayerIds,
      domLabelMarkers: new Map(),
      domLabelsScheduled: 0,
      duplicateFeatureIds,
      labelsEnabled: true,
      textScale: DEFAULT_TEXT_SCALE,
      opacity: resolveLayerOpacity(layer),
      color: layer.style?.color || MAP_COLOURS.layerLine,
      fillColor: layer.style?.fillColor || layer.style?.color || MAP_COLOURS.layerFill
    });
    this.applySavedLayerPreferences(layer.id);
    // A 3D layer lets a deliberate two-finger twist rotate the map (touchRotationAllowed).
    if (THREE_D_TYPES.has(layer.sourceType)) this.enableGestureHandlers();

    if (renderer.interactive) {
      const cleanup = this.bindLayerInteractions(layer, fillId, labelId, sourceId);
      const approximateCleanup = this.bindApproximateSegmentInteractions(layer);
      this.interactionCleanups.set(layer.id, approximateCleanup ? () => { cleanup(); approximateCleanup(); } : cleanup);
      this.scheduleDomLabelRefresh(layer.id);
    }
    if (renderer.archiveFallback) {
      this.fallbackCleanups.set(layer.id, this.monitorPmtilesFallback(layer, sourceId));
    }
    this.reorderFromSavedLayerOrder();
    this.scheduleAllDomLabelRefresh();
    if (fit) this.fitToLayer(layer.id);
    this.recordMetric({
      layerId: layer.id,
      layerName: layer.name,
      event: 'load',
      durationMs: Math.round(performance.now() - started),
      sourceType: layer.sourceType
    });
    this.notifyChange();
  }

  /**
   * @param {ControllerLayer} layer
   * @param {{ sourceId: string, rasterId: string }} ids
   */
  addRasterLayer(layer, ids) {
    this.map.addLayer({
      id: ids.rasterId,
      type: 'raster',
      source: ids.sourceId,
      paint: {
        'raster-opacity': clamp(layer.rasterOpacity ?? layer.style?.opacity ?? 0.85, 0, 1)
      }
    });
  }

  // 3D LiDAR / DEM terrain entries. The layer's raster-dem source (sourceId) is
  // already added; enable it as the map's terrain and, if present, drape a baked
  // hillshade raster over it. MapLibre supports a single global terrain, so the
  // most recently loaded raster-dem layer owns the terrain until it is unloaded.
  /**
   * @param {ControllerLayer} layer
   * @param {{ sourceId: string, rasterId: string }} ids
   * @returns {OverlayIds}
   */
  addTerrainLayer(layer, ids) {
    const { sourceId, rasterId } = ids;
    /** @type {OverlayIds} */
    const overlay = { layerIds: [], sourceIds: [] };
    // The DEM's and the drape's tile indexes, before either source asks for a tile.
    for (const [part, pyramid] of tilePyramidsOf(layer)) registerTilePyramid(layer.id, part, pyramid);
    const exaggeration = clamp(layer.exaggeration ?? 1.5, 0, 12);
    this.map.setTerrain({ source: sourceId, exaggeration });
    this.terrainLayerId = layer.id;
    this.terrainSourceId = sourceId;
    this.terrainExaggeration = exaggeration;
    if (typeof this.map.setMaxPitch === 'function' && this.map.getMaxPitch() < 80) {
      this.map.setMaxPitch(85);
    }
    // Optional baked multidirectional-hillshade drape. Opacity < 1 lets the
    // currently-selected basemap show through as the surface texture; opacity 1
    // gives the opaque monochrome-grey relief surface.
    const hsSource = hillshadeSource(layer);
    if (hsSource) {
      const hsSourceId = `${sourceId}-hs`;
      this.map.addSource(hsSourceId, hsSource);
      this.map.addLayer({
        id: rasterId,
        type: 'raster',
        source: hsSourceId,
        paint: {
          'raster-opacity': clamp(layer.hillshadeOpacity ?? 0.5, 0, 1)
        }
      });
      overlay.sourceIds.push(hsSourceId);
      overlay.layerIds.push(rasterId);
    }
    return overlay;
  }

  /** @param {unknown} value */
  setTerrainExaggeration(value) {
    if (!this.terrainSourceId) return;
    const exaggeration = clamp(value, 0, 12);
    this.terrainExaggeration = exaggeration;
    this.map.setTerrain({ source: this.terrainSourceId, exaggeration });
  }

  // ---- 3D point clouds (maplibre-native custom WebGL layer) ----
  // Each point cloud is a MapLibre CustomLayerInterface (see point-cloud-layer.js)
  // rendering a pre-flattened point file with MapLibre's own projection. deck.gl
  // 9.3.6 does not paint point geometry over maplibre-gl 5.24, so we render natively.
  /**
   * @param {ControllerLayer} layer
   * @returns {OverlayIds}
   */
  addPointCloudLayer(layer) {
    if (!this.pointCloudLayers) this.pointCloudLayers = /** @type {Map<string, PointCloudCustomLayer>} */ (new Map());
    if (this.pointCloudLayers.has(layer.id)) return { layerIds: [`pointcloud-${layer.id}`], sourceIds: [] };
    if (typeof this.map.setMaxPitch === 'function' && this.map.getMaxPitch() < 80) {
      this.map.setMaxPitch(85);
    }
    const layerId = `pointcloud-${layer.id}`;
    const tilesetUrl = String(layer.tilesetUrl || '');
    const record = this.layers.get(layer.id);
    const opacity = clamp(record?.opacity ?? resolveLayerOpacity(layer), 0, 1);
    /** @type {PointCloudCustomLayer} */
    let custom;
    if (layer.pcFlat) {
      // Legacy flat single-file path: a pre-flattened point file (pc.json header +
      // pc.bin body) served next to the tileset. Opt-in via metadata pcFlat:true.
      const base = /** @type {string} */ (tilesetUrl.split('?')[0]).replace(/tileset\.json$/, 'pc.json');
      custom = createPointCloudLayer(layerId, base + '?v=' + (layer.pcVersion || 'pc2'), {
        pointSize: layer.pointSize ?? 2.5, opacity
      });
    } else {
      // Default: stream the full 3D-Tiles octree with level-of-detail.
      custom = createStreamingPointCloudLayer(layerId, tilesetUrl, {
        pointSize: layer.pointSize ?? 1.6, opacity
      });
    }
    this.map.addLayer(custom);
    this.pointCloudLayers.set(layer.id, custom);
    return { layerIds: [`pointcloud-${layer.id}`], sourceIds: [] };
  }

  /** @param {string} layerId */
  removePointCloudLayer(layerId) {
    const custom = this.pointCloudLayers?.get(layerId);
    if (!custom) return;
    try { if (this.map.getLayer(custom.id)) this.map.removeLayer(custom.id); } catch { /* ignore */ }
    // A layer was found in it, so the map of point clouds exists.
    /** @type {Map<string, PointCloudCustomLayer>} */ (this.pointCloudLayers).delete(layerId);
  }

  /**
   * @param {string} layerId
   * @param {unknown} size
   */
  setPointSize(layerId, size) {
    this.pointCloudLayers?.get(layerId)?.setPointSize(clamp(Number(size) || 2.5, 0.5, 10));
  }

  /**
   * Add a dense GeoJSON point layer with MapLibre clustering (`cluster: true`), cluster count
   * badges, and click-to-zoom expansion (HIG Wave 3). Polygon, line, PMTiles, MVT, raster, and
   * 3D layers never enter this path.
   * @param {ControllerLayer} layer
   * @param {string | import('geojson').GeoJSON} data
   * @param {{ sourceId: string, lineId: string, signal?: AbortSignal | undefined }} ids
   * @returns {{ layerIds: string[], cleanup: () => void } | null}
   */
  addClusteredGeoJsonPointLayer(layer, data, ids) {
    const featureCount = countGeoJsonFeatures(data);
    if (!shouldClusterPointSource(layer, featureCount)) return null;
    const clusterCircleId = `${ids.lineId}-clusters`;
    const clusterCountId = `${ids.lineId}-cluster-count`;
    const sourceSpec = buildClusteredGeoJsonSource(data);
    if (!this.map.getSource(ids.sourceId)) {
      this.map.addSource(ids.sourceId, sourceSpec);
    }
    const specs = buildClusterLayerSpecs(layer, {
      sourceId: ids.sourceId,
      clusterCircleId,
      clusterCountId,
      unclusteredId: ids.lineId,
    });
    this.map.addLayer(/** @type {import('maplibre-gl').AddLayerObject} */ (specs.clusterCircleLayer));
    this.map.addLayer(/** @type {import('maplibre-gl').AddLayerObject} */ (specs.clusterCountLayer));
    this.map.addLayer(/** @type {import('maplibre-gl').AddLayerObject} */ (specs.unclusteredPointLayer));
    const cleanup = attachClusterClickExpansion(/** @type {Parameters<typeof attachClusterClickExpansion>[0]} */ (/** @type {unknown} */ (this.map)), {
      sourceId: ids.sourceId,
      clusterLayerId: clusterCircleId,
      signal: ids.signal,
    });
    return {
      layerIds: [clusterCircleId, clusterCountId, ids.lineId],
      cleanup,
    };
  }

  /**
   * @param {ControllerLayer} layer
   * @param {{ sourceId: string, fillId: string, lineId: string, hoverId: string, selectedFillId: string, selectedId: string }} ids
   */
  addGeometryLayers(layer, ids) {
    const { sourceId, fillId, lineId, hoverId, selectedId } = ids;
    if (layer.geometryType !== 'line' && layer.geometryType !== 'point') {
      // A 'source-layer' of undefined (a GeoJSON source) is none: MapLibre skips a property set to undefined.
      this.map.addLayer(/** @type {import('maplibre-gl').AddLayerObject} */ ({
        id: fillId,
        type: 'fill',
        source: sourceId,
        'source-layer': layer.sourceLayer,
        paint: {
          // A data layer (deprivation deciles, ...) carries a MapLibre expression that colours each
          // feature by a property; fillColor stays a plain colour for swatches and pickers.
          'fill-color': layer.style?.fillColorExpression || layer.style?.fillColor || layer.style?.color || MAP_COLOURS.layerFill,
          'fill-opacity': resolveFillOpacity(layer),
          'fill-antialias': false
        }
      }));
    }

    // A circle layer for points, a line layer otherwise, each with its own paint.
    this.map.addLayer(/** @type {import('maplibre-gl').LayerSpecification} */ ({
      id: lineId,
      type: layer.geometryType === 'point' ? 'circle' : 'line',
      source: sourceId,
      'source-layer': layer.sourceLayer,
      paint: layer.geometryType === 'point' ? {
        'circle-color': layer.style?.color || MAP_COLOURS.layerLine,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2.5, 12, 6],
        'circle-opacity': 0.88
      } : {
        // Bands of one measure (the noise maps): an outline in the map's own colour would cover the shades of narrow areas.
        'line-color': (layer.style?.outlineAsFill && layer.style.fillColorExpression) || layer.style?.color || MAP_COLOURS.layerLine,
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, Math.max(0.4, Number(layer.style?.weight || 1) * 0.55), 12, Math.max(0.8, Number(layer.style?.weight || 1) * 1.4)],
        // Tens of thousands of townlands: at the scale of a county their outlines would cover their colours.
        'line-opacity': outlineFrom(layer) ? ['interpolate', ['linear'], ['zoom'], outlineFrom(layer), 0, outlineFrom(layer) + 2, 0.88] : 0.88
      }
    }));

    if (layer.geometryType === 'point') {
      this.map.addLayer(/** @type {import('maplibre-gl').AddLayerObject} */ ({
        id: hoverId,
        type: 'circle',
        source: sourceId,
        'source-layer': layer.sourceLayer,
        paint: {
          'circle-color': INTERACTION_FILL_COLOR,
          'circle-stroke-color': INTERACTION_STROKE_COLOR,
          'circle-stroke-width': ['case', ['boolean', ['feature-state', 'hover'], false], 2, 0],
          'circle-radius': ['case', ['boolean', ['feature-state', 'hover'], false], 7, 0],
          'circle-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.95, 0]
        }
      }));
    } else if (layer.geometryType === 'line') {
      this.map.addLayer(/** @type {import('maplibre-gl').AddLayerObject} */ ({
        id: hoverId,
        type: 'line',
        source: sourceId,
        'source-layer': layer.sourceLayer,
        paint: {
          'line-color': INTERACTION_STROKE_COLOR,
          'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], 3, 0],
          'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.95, 0]
        }
      }));
    }
    // A polygon's hover and selection are outlines drawn from the interaction overlay
    // (addInteractionOverlayLayers), not fills: an orange fill over a party colour made a new
    // colour, so a selected area could read as another party (map UI review, 28 Nov 2026).

    if (layer.geometryType === 'point') {
      this.map.addLayer(/** @type {import('maplibre-gl').AddLayerObject} */ ({
        id: selectedId,
        type: 'circle',
        source: sourceId,
        'source-layer': layer.sourceLayer,
        paint: {
          'circle-color': INTERACTION_FILL_COLOR,
          'circle-stroke-color': INTERACTION_STROKE_COLOR,
          'circle-stroke-width': ['case', ['boolean', ['feature-state', 'selected'], false], 2.5, 0],
          'circle-radius': ['case', ['boolean', ['feature-state', 'selected'], false], 8, 0],
          'circle-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 0.95, 0]
        }
      }));
      return;
    }

    if (layer.geometryType !== 'line') return;
    this.map.addLayer(/** @type {import('maplibre-gl').AddLayerObject} */ ({
      id: selectedId,
      type: 'line',
      source: sourceId,
      'source-layer': layer.sourceLayer,
      paint: {
        'line-color': INTERACTION_STROKE_COLOR,
        'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 3, 0],
        'line-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 0.95, 0]
      }
    }));
  }

  // Approximate stretches of a reconstructed edition (approximate-segments.js): a casing that breaks the
  // solid line underneath, dots in the layer's own colour, and a wide invisible line that takes the
  // pointer for the tooltip. Loaded from the edition's small GeoJSON and drawn above the layer's line.
  /**
   * @param {ControllerLayer} layer
   * @returns {OverlayIds}
   */
  addApproximateSegmentLayers(layer) {
    const url = layer.geometryType === 'point' ? '' : resolveApproximateSegmentsUrl(layer);
    if (!url) return { layerIds: [], sourceIds: [] };
    const { sourceId, gapId, lineId, hitId } = approximateSegmentIds(layer.id);
    const weight = Number(layer.style?.weight || 1);
    /** @type {import('maplibre-gl').ExpressionSpecification} */
    const lineWidth = ['interpolate', ['linear'], ['zoom'], 5, Math.max(0.6, weight * 0.7), 12, Math.max(1.6, weight * 1.6)];
    /** @type {import('maplibre-gl').ExpressionSpecification} */
    const gapWidth = ['interpolate', ['linear'], ['zoom'], 5, Math.max(1.4, weight * 0.55 + 1), 12, Math.max(2.6, weight * 1.4 + 1.4)];
    this.map.addSource(sourceId, { type: 'geojson', data: url });
    this.map.addLayer({
      id: gapId,
      type: 'line',
      source: sourceId,
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': APPROXIMATE_GAP_COLOR, 'line-width': gapWidth, 'line-opacity': 0.9 }
    });
    this.map.addLayer({
      id: lineId,
      type: 'line',
      source: sourceId,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': layer.style?.color || MAP_COLOURS.layerLine,
        'line-width': lineWidth,
        'line-opacity': 0.95,
        // Round dots, not the [3, 2] dash that already means "older edition".
        'line-dasharray': [0.1, 2]
      }
    });
    this.map.addLayer({
      id: hitId,
      type: 'line',
      source: sourceId,
      paint: { 'line-color': MAP_COLOURS.hitLine, 'line-width': 14, 'line-opacity': 0 }
    });
    return { layerIds: [gapId, lineId, hitId], sourceIds: [sourceId] };
  }

  /**
   * @param {ControllerLayer} layer
   * @returns {(() => void) | null} the cleanup
   */
  bindApproximateSegmentInteractions(layer) {
    const { hitId } = approximateSegmentIds(layer.id);
    if (!this.map.getLayer(hitId)) return null;
    /** @type {import('maplibre-gl').Popup | null} */
    let popup = null;
    /** @param {MapMouseEvent & { features?: MapFeature[] }} event */
    const show = (event) => {
      const feature = event.features?.[0];
      if (!feature) return;
      const content = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = 'Approximate boundary';
      const text = document.createElement('span');
      text.textContent = approximateSegmentLabel(feature.properties || {});
      content.append(title, document.createElement('br'), text);
      if (!popup) {
        popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'approx-tooltip', maxWidth: '260px', offset: 12 });
      }
      popup.setLngLat(event.lngLat).setDOMContent(content).addTo(this.map);
    };
    const hide = () => popup?.remove();
    // A tap has no hover: show the same note, and let the area underneath be selected as usual.
    const onTap = (/** @type {MapMouseEvent & { features?: MapFeature[] }} */ event) => {
      if (typeof window.matchMedia === 'function' && !window.matchMedia('(hover: none)').matches) return;
      show(event);
    };
    this.map.on('mousemove', hitId, show);
    this.map.on('mouseleave', hitId, hide);
    this.map.on('click', hitId, onTap);
    this.map.on('movestart', hide);
    return () => {
      this.map.off('mousemove', hitId, show);
      this.map.off('mouseleave', hitId, hide);
      this.map.off('click', hitId, onTap);
      this.map.off('movestart', hide);
      hide();
    };
  }

  /**
   * @param {ControllerLayer} layer
   * @returns {OverlayIds}
   */
  addInteractionOverlayLayers(layer) {
    const hoverSourceId = `${layer.id}-fallback-hover-source`;
    const selectedSourceId = `${layer.id}-fallback-selected-source`;
    this.map.addSource(hoverSourceId, { type: 'geojson', data: EMPTY_FEATURE_COLLECTION });
    this.map.addSource(selectedSourceId, { type: 'geojson', data: EMPTY_FEATURE_COLLECTION });
    /** @type {string[]} */
    const layerIds = [];
    const sourceIds = [hoverSourceId, selectedSourceId];
    const addPointLayer = (/** @type {string} */ id, /** @type {string} */ source, /** @type {number} */ radius) => {
      this.map.addLayer({
        id,
        type: 'circle',
        source,
        paint: {
          'circle-color': INTERACTION_FILL_COLOR,
          'circle-stroke-color': INTERACTION_STROKE_COLOR,
          'circle-stroke-width': 2.5,
          'circle-radius': radius,
          'circle-opacity': 0.95
        }
      });
      layerIds.push(id);
    };
    const addLineLayer = (/** @type {string} */ id, /** @type {string} */ source, width = 3) => {
      this.map.addLayer({
        id,
        type: 'line',
        source,
        paint: {
          'line-color': INTERACTION_STROKE_COLOR,
          'line-width': width,
          'line-opacity': 0.95
        }
      });
      layerIds.push(id);
    };
    if (layer.geometryType === 'point') {
      addPointLayer(`${layer.id}-fallback-hover`, hoverSourceId, 7);
      addPointLayer(`${layer.id}-fallback-selected`, selectedSourceId, 8);
    } else if (layer.geometryType === 'line') {
      addLineLayer(`${layer.id}-fallback-hover`, hoverSourceId, 3);
      addLineLayer(`${layer.id}-fallback-selected`, selectedSourceId, 3);
    } else {
      // Polygon vector-tile features are clipped at tile boundaries, so a stroke of the clicked
      // fragment draws the tile seams across the area. The overlay holds the polygon's whole
      // outline instead, assembled from its fragments with the seams cut away
      // (selection-outline.mjs outlineFromFragments): one casing and one orange line, no fill.
      const halo = this.basemapTone === 'dark' ? INTERACTION_HALO_ON_DARK : INTERACTION_HALO_COLOR;
      const addOutline = (/** @type {string} */ id, /** @type {string} */ source, /** @type {boolean} */ selected) => {
        this.map.addLayer({
          id: `${id}-casing`,
          type: 'line',
          source,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': halo, 'line-width': selected ? SELECTED_HALO_WIDTH : HOVER_HALO_WIDTH, 'line-opacity': selected ? 0.85 : 0.7 }
        });
        this.map.addLayer({
          id: `${id}-line`,
          type: 'line',
          source,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': INTERACTION_STROKE_COLOR, 'line-width': selected ? SELECTED_STROKE_WIDTH : HOVER_STROKE_WIDTH, 'line-opacity': 1 }
        });
        layerIds.push(`${id}-casing`, `${id}-line`);
      };
      addOutline(`${layer.id}-fallback-hover`, hoverSourceId, false);
      addOutline(`${layer.id}-fallback-selected`, selectedSourceId, true);
    }
    return { layerIds, sourceIds };
  }

  /**
   * Re-point every label layer at the current interface language's name property (Irish place
   * names when the language preview is on and set to Irish), and re-place the DOM labels.
   */
  applyLabelLanguage() {
    if (!this.map) return;
    for (const record of this.layers.values()) {
      const layer = record?.config;
      if (!layer?.labelProperty) continue;
      for (const labelId of record.labelLayerIds || []) {
        if (!this.map.getLayer(labelId)) continue;
        try {
          this.map.setLayoutProperty(labelId, 'text-field', buildLabelTextExpression(layer));
          this.map.setFilter(labelId, /** @type {FilterSpecification} */ (buildLabelFilter(layer)));
        } catch (error) {
          console.warn('[i18n] could not relabel', labelId, error);
        }
      }
    }
    this.scheduleAllDomLabelRefresh();
  }

  /**
   * @param {ControllerLayer} layer
   * @param {{ sourceId: string, labelId: string }} ids
   * @returns {string[]}
   */
  addLabelLayers(layer, ids) {
    if (!layer.labelProperty) return [];
    const { sourceId, labelId } = ids;
    const labelMinZoom = getLabelMinZoom(layer);
    const labelMaxZoom = getLabelMaxZoom(layer);
    const labelStyle = getLabelStyle(layer);
    // A 'source-layer' of undefined (a GeoJSON source) is none: MapLibre skips a property set to undefined.
    this.map.addLayer(/** @type {import('maplibre-gl').AddLayerObject} */ ({
      id: labelId,
      type: 'symbol',
      source: sourceId,
      'source-layer': layer.sourceLayer,
      minzoom: labelMinZoom,
      maxzoom: labelMaxZoom,
      filter: /** @type {FilterSpecification} */ (buildLabelFilter(layer)),
      layout: {
        'text-field': /** @type {string | import('maplibre-gl').ExpressionSpecification} */ (buildLabelTextExpression(layer)),
        'text-size': buildLabelTextSizeExpression(layer, DEFAULT_TEXT_SCALE),
        'text-font': buildLabelFontStack(labelStyle),
        'text-max-width': labelStyle.maxWidth,
        'text-line-height': labelStyle.lineHeight,
        'text-justify': 'center',
        'text-padding': 2,
        'text-allow-overlap': Boolean(layer.labelAllowOverlap),
        'text-ignore-placement': Boolean(layer.labelIgnorePlacement),
        'symbol-sort-key': /** @type {import('maplibre-gl').ExpressionSpecification} */ (buildLabelSortExpression(layer))
      },
      paint: {
        'text-color': /** @type {import('maplibre-gl').ExpressionSpecification} */ (buildLabelColorExpression(layer)),
        'text-halo-color': labelStyle.haloColor,
        'text-halo-width': labelStyle.haloWidth,
        'text-halo-blur': labelStyle.haloBlur,
        'text-opacity': 0
      }
    }));
    return [labelId];
  }

  /** @param {string} layerId */
  unloadLayer(layerId) {
    const record = this.layers.get(layerId);
    if (!record) {
      // Still loading: cancel it, so it does not appear after the reader took it off.
      const load = this.layerLoads?.get(layerId);
      if (load) {
        load.run.to('absent');
        // A load was found in it, so the map of loads exists.
        /** @type {Map<string, LayerLoad>} */ (this.layerLoads).delete(layerId);
      }
      return;
    }
    // Detach terrain before its raster-dem source is removed, or MapLibre throws.
    if (this.terrainLayerId === layerId) {
      this.map.setTerrain(null);
      this.terrainLayerId = null;
      this.terrainSourceId = null;
      this.terrainExaggeration = null;
    }
    unregisterTilePyramids(layerId);
    if (this.pointCloudLayers?.has(layerId)) {
      this.removePointCloudLayer(layerId);
    }
    this.clearFeatureState(this.hovered, 'hover');
    this.clearFeatureState(this.selected, 'selected');
    this.interactionCleanups.get(layerId)?.();
    this.interactionCleanups.delete(layerId);
    this.fallbackCleanups.get(layerId)?.();
    this.fallbackCleanups.delete(layerId);
    this.clearDomLabels(layerId);
    for (const layerIdToRemove of [...record.layerIds].reverse()) {
      if (this.map.getLayer(layerIdToRemove)) this.map.removeLayer(layerIdToRemove);
    }
    // A PMTiles archive whose header failed (offline, say) is cached as that failure, for good:
    // the library keeps the rejected promise. Forget the archive so Retry fetches it afresh.
    if (record.config?.tileUrl && (record.sourceIds || [record.sourceId]).some((id) => this.sourceHealth?.get(id)?.errors)) {
      this.pmtilesArchiveCache.delete(record.config.tileUrl);
      this.protocol.tiles?.delete(record.config.tileUrl);
    }
    for (const sourceId of [...(record.sourceIds || []), record.sourceId]) {
      if (this.map.getSource(sourceId)) this.map.removeSource(sourceId);
      // A retry starts with a clean record, not the failures of the attempt it replaces.
      this.sourceHealth?.delete(sourceId);
    }
    this.layers.delete(layerId);
    // Rotation on a touch screen follows whether a 3D layer is left (touchRotationAllowed).
    this.enableGestureHandlers();
    this.scheduleAllDomLabelRefresh();
    if (this.selected?.layerId === layerId) {
      this.selected = null;
      this.options.onSelection?.(null);
    }
    this.notifyChange();
  }

  /**
   * @param {string} layerId
   * @param {unknown} opacity
   */
  setOpacity(layerId, opacity) {
    const record = this.layers.get(layerId);
    if (!record) return;
    record.opacity = clamp(opacity, 0, 1);
    if (this.pointCloudLayers?.has(layerId)) {
      this.pointCloudLayers.get(layerId)?.setOpacity(record.opacity);
      this.notifyChange();
      return;
    }
    const fillId = `${layerId}-fill`;
    const lineId = `${layerId}-line`;
    const rasterId = `${layerId}-raster`;
    if (this.map.getLayer(rasterId)) this.map.setPaintProperty(rasterId, 'raster-opacity', record.opacity);
    if (this.map.getLayer(fillId)) this.map.setPaintProperty(fillId, 'fill-opacity', record.opacity);
    if (this.map.getLayer(lineId)) {
      const property = record.config.geometryType === 'point' ? 'circle-opacity' : 'line-opacity';
      this.map.setPaintProperty(lineId, property, clamp(record.opacity + 0.35, 0, 1));
    }
    const approx = approximateSegmentIds(layerId);
    if (this.map.getLayer(approx.lineId)) this.map.setPaintProperty(approx.lineId, 'line-opacity', clamp(record.opacity + 0.42, 0, 1));
    if (this.map.getLayer(approx.gapId)) this.map.setPaintProperty(approx.gapId, 'line-opacity', clamp(record.opacity + 0.35, 0, 0.9));
    this.notifyChange();
  }

  /**
   * @param {string} layerId
   * @param {unknown} color
   */
  setLayerColor(layerId, color) {
    const record = this.layers.get(layerId);
    if (!record || !isColor(color)) return;
    record.color = color;
    const lineId = `${layerId}-line`;
    if (this.map.getLayer(lineId)) {
      const property = record.config.geometryType === 'point' ? 'circle-color' : 'line-color';
      this.map.setPaintProperty(lineId, property, color);
    }
    const approxLineId = approximateSegmentIds(layerId).lineId;
    if (this.map.getLayer(approxLineId)) this.map.setPaintProperty(approxLineId, 'line-color', color);
    // The labels follow the line (labels.js getLabelStyle).
    for (const labelId of record.labelLayerIds || []) {
      if (this.map.getLayer(labelId)) {
        this.map.setPaintProperty(labelId, 'text-color', /** @type {import('maplibre-gl').ExpressionSpecification} */ (buildLabelColorExpression(record.config, color)));
      }
    }
    const labelColour = getLabelStyle(record.config, color).color;
    for (const marker of record.domLabelMarkers?.values?.() || []) {
      const text = marker.getElement()?.querySelector('div');
      if (text) text.style.color = labelColour;
    }
    this.notifyChange();
  }

  /**
   * A layer's line colour, and its fill too unless the fill is a colour of its own (a visitor's
   * colour from the loaded-layers panel).
   * @param {string} layerId
   * @param {unknown} color
   */
  setLayerColorAndFill(layerId, color) {
    const record = this.layers.get(layerId);
    if (!record || !isColor(color)) return;
    const ownFill = record.fillColor && record.color && record.fillColor !== record.color;
    this.setLayerColor(layerId, color);
    if (!ownFill) this.setLayerFillColor(layerId, color);
  }

  /**
   * Remember a layer's preferences (read back by applySavedLayerPreferences when it is next put
   * on): the fields given replace the saved ones, and a field given as undefined is forgotten.
   * @param {string} layerId
   * @param {Record<string, unknown>} patch  preference -> value (undefined: forget it)
   */
  saveLayerPreferences(layerId, patch) {
    const saved = /** @type {Record<string, unknown>} */ ({ ...(readLayerPreferences(layerId) || {}) });
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete saved[key]; else saved[key] = value;
    }
    writeLayerPreferences(layerId, /** @type {SavedLayerPreferences} */ (saved));
  }

  /**
   * @param {string} layerId
   * @param {unknown} color
   */
  setLayerFillColor(layerId, color) {
    const record = this.layers.get(layerId);
    if (!record || !isColor(color)) return;
    record.fillColor = color;
    const fillId = `${layerId}-fill`;
    if (this.map.getLayer(fillId)) this.map.setPaintProperty(fillId, 'fill-color', color);
    this.notifyChange();
  }

  /**
   * @param {string} layerId
   * @param {unknown} width
   */
  setLayerStrokeWidth(layerId, width) {
    const record = this.layers.get(layerId);
    if (!record) return;
    const lineId = `${layerId}-line`;
    if (!this.map.getLayer(lineId)) return;
    const value = clamp(width, 0.2, 8);
    if (record.config.geometryType === 'point') {
      this.map.setPaintProperty(lineId, 'circle-radius', value);
    } else {
      this.map.setPaintProperty(lineId, 'line-width', value);
    }
    record.strokeWidth = value;
    this.notifyChange();
  }

  /**
   * @param {string} layerId
   * @param {string} attribute
   * @param {unknown} value
   * @returns {boolean}
   */
  setLayerAttributeFilter(layerId, attribute, value) {
    const record = this.layers.get(layerId);
    if (!record || !attribute) return false;
    const filter = value === undefined || value === null || value === ''
      ? null
      : /** @type {FilterSpecification} */ (['==', ['to-string', ['get', attribute]], String(value)]);
    for (const layerIdToFilter of record.layerIds || []) {
      if (!this.map.getLayer(layerIdToFilter) || /label|hover|selected/i.test(layerIdToFilter)) continue;
      this.map.setFilter(layerIdToFilter, filter);
    }
    record.attributeFilter = filter ? { attribute, value: String(value) } : null;
    this.notifyChange();
    return true;
  }

  /**
   * @param {string} layerId
   * @returns {boolean}
   */
  clearLayerFilter(layerId) {
    const record = this.layers.get(layerId);
    if (!record) return false;
    for (const layerIdToFilter of record.layerIds || []) {
      if (!this.map.getLayer(layerIdToFilter) || /label|hover|selected/i.test(layerIdToFilter)) continue;
      this.map.setFilter(layerIdToFilter, null);
    }
    record.attributeFilter = null;
    this.notifyChange();
    return true;
  }

  /**
   * @param {string} layerId
   * @param {unknown} enabled
   */
  setLayerLabelsEnabled(layerId, enabled) {
    const record = this.layers.get(layerId);
    if (!record) return;
    record.labelsEnabled = Boolean(enabled);
    this.showLayerLabels(record);
  }

  /**
   * A map in a comparison: faded from its own opacities (a boundary map's light fill stays light), and
   * without labels while it is the one behind, whatever its setting. (1, false) puts it back.
   * @param {string} layerId @param {number} fade @param {boolean} behind
   */
  setCompared(layerId, fade, behind) {
    const record = this.layers.get(layerId);
    if (!record) return;
    const faded = record.faded ||= new Map();
    const approx = approximateSegmentIds(layerId);
    for (const id of [`${layerId}-raster`, `${layerId}-fill`, `${layerId}-line`, approx.lineId, approx.gapId]) {
      const type = this.map.getLayer(id)?.type;
      if (!type) continue;
      const property = /** @type {'fill-opacity'} */ (`${type}-opacity`);
      const now = this.map.getPaintProperty(id, property);
      const last = faded.get(id);
      // Changed since the last fade (an edition drawn as the older one): that is its own opacity now.
      const own = last && JSON.stringify(last.set) === JSON.stringify(now) ? last.own : now;
      const set = fade === 1 ? own : typeof own === 'number' ? own * fade : fade;
      faded.set(id, { own, set });
      this.map.setPaintProperty(id, property, /** @type {number} */ (set));
    }
    if (Boolean(record.labelsBehind) === behind) return;
    record.labelsBehind = behind;
    this.showLayerLabels(record);
  }

  /** Show or hide a layer's labels as its settings say. @param {LayerRecord} record */
  showLayerLabels(record) {
    const shown = record.labelsEnabled && !record.labelsBehind;
    const visibility = shown ? 'visible' : 'none';
    for (const labelLayerId of record.labelLayerIds || []) {
      if (this.map.getLayer(labelLayerId)) this.map.setLayoutProperty(labelLayerId, 'visibility', visibility);
    }
    for (const marker of record.domLabelMarkers?.values?.() || []) {
      setHidden(marker.getElement(), !shown);
    }
    this.notifyChange();
  }

  /**
   * @param {string} layerId
   * @param {unknown} scale
   */
  setLayerTextScale(layerId, scale) {
    const record = this.layers.get(layerId);
    if (!record) return;
    record.textScale = clamp(scale, 50, 200);
    for (const labelLayerId of record.labelLayerIds || []) {
      if (this.map.getLayer(labelLayerId)) {
        this.map.setLayoutProperty(labelLayerId, 'text-size', buildLabelTextSizeExpression(record.config, record.textScale));
      }
    }
    this.scheduleDomLabelRefresh(layerId);
    this.notifyChange();
  }

  /**
   * @param {string} layerId
   * @param {number} delta
   * @returns {boolean}
   */
  moveLayerOrder(layerId, delta) {
    if (!this.layers.has(layerId) || !delta) return false;
    const entries = [...this.layers.entries()];
    const index = entries.findIndex(([id]) => id === layerId);
    const next = index + delta;
    if (next < 0 || next >= entries.length) return false;
    const [entry] = /** @type {[[string, LayerRecord]]} */ (entries.splice(index, 1));
    entries.splice(next, 0, entry);
    this.layers = new Map(entries);
    this.reapplyLayerOrder();
    writeLayerOrder([...this.layers.keys()]);
    this.notifyChange();
    return true;
  }

  /**
   * @param {string} layerId
   * @param {string} beforeLayerId
   * @returns {boolean}
   */
  moveLayerBefore(layerId, beforeLayerId) {
    if (!this.layers.has(layerId) || !this.layers.has(beforeLayerId) || layerId === beforeLayerId) return false;
    const entries = [...this.layers.entries()];
    const index = entries.findIndex(([id]) => id === layerId);
    const beforeIndex = entries.findIndex(([id]) => id === beforeLayerId);
    if (index < 0 || beforeIndex < 0) return false;
    const [entry] = /** @type {[[string, LayerRecord]]} */ (entries.splice(index, 1));
    const targetIndex = entries.findIndex(([id]) => id === beforeLayerId);
    entries.splice(targetIndex < 0 ? beforeIndex : targetIndex, 0, entry);
    this.layers = new Map(entries);
    this.reapplyLayerOrder();
    writeLayerOrder([...this.layers.keys()]);
    this.notifyChange();
    return true;
  }

  reorderFromSavedLayerOrder() {
    const order = readLayerOrder();
    if (!order.length || this.layers.size < 2) return;
    const ranked = new Map(order.map((id, index) => [id, index]));
    const entries = [...this.layers.entries()].sort((a, b) => {
      const rankA = /** @type {number} */ (ranked.has(a[0]) ? ranked.get(a[0]) : Number.MAX_SAFE_INTEGER);
      const rankB = /** @type {number} */ (ranked.has(b[0]) ? ranked.get(b[0]) : Number.MAX_SAFE_INTEGER);
      return rankA - rankB;
    });
    this.layers = new Map(entries);
    this.reapplyLayerOrder();
  }

  reapplyLayerOrder() {
    for (const record of this.layers.values()) {
      for (const id of record.layerIds || []) {
        if (this.map.getLayer(id)) this.map.moveLayer(id);
      }
    }
    this.scheduleAllDomLabelRefresh();
  }

  /** @param {string} layerId */
  applySavedLayerPreferences(layerId) {
    const saved = readLayerPreferences(layerId);
    if (!saved) return;
    if (saved.opacity !== undefined) this.setOpacity(layerId, Number(saved.opacity));
    if (saved.strokeWidth !== undefined) this.setLayerStrokeWidth(layerId, Number(saved.strokeWidth));
    if (saved.color) this.setLayerColorAndFill(layerId, saved.color);
    if (saved.fillColor) this.setLayerFillColor(layerId, saved.fillColor);
    if (saved.labelsEnabled !== undefined) this.setLayerLabelsEnabled(layerId, Boolean(saved.labelsEnabled));
    if (saved.textScale !== undefined) this.setLayerTextScale(layerId, Number(saved.textScale));
  }

  /**
   * @param {string} layerId
   * @param {FeatureId | null | undefined} featureId
   * @param {Record<string, unknown>} [properties]
   * @returns {boolean}
   */
  selectFeatureById(layerId, featureId, properties = {}) {
    const record = this.layers.get(layerId);
    if (!record || featureId === undefined || featureId === null || NO_FEATURE_STATE_TYPES.has(record.config.sourceType)) return false;
    this.setDomLabelSelected(this.selected?.layerId, this.selected?.id, false);
    this.clearFeatureState(this.selected, 'selected');
    this.selected = {
      layerId,
      sourceId: record.sourceId,
      sourceLayer: record.config.sourceLayer,
      id: featureId,
      properties
    };
    this.map.setFeatureState({
      source: record.sourceId,
      sourceLayer: record.config.sourceLayer,
      id: featureId
    }, { selected: true });
    this.setDomLabelSelected(layerId, featureId, true);
    this.options.onSelection?.({ layer: record.config, feature: { id: featureId, properties } });
    this.notifyChange();
    return true;
  }

  /**
   * Whether a loaded layer is drawn in 3D (terrain or a point cloud).
   * @param {string} layerId
   * @returns {boolean}
   */
  is3dLayer(layerId) {
    const type = this.layers.get(layerId)?.config?.sourceType;
    return type !== undefined && THREE_D_TYPES.has(type);
  }

  /**
   * The tilt for a map just added without moving to it (loading a map keeps the view since
   * 27 Nov 2026, so fitToBounds no longer tilts it): a 3D layer that can be seen tilts a near-flat
   * camera; a flat one, with no 3D layer left, undoes a tilt this controller made. The centre and
   * zoom stay.
   * @param {string} layerId
   */
  tiltInPlace(layerId) {
    if (!this.is3dLayer(layerId)) {
      if (!this.autoTilted || [...this.layers.keys()].some((id) => this.is3dLayer(id))) return;
      this.autoTilted = false;
      if (this.map.getPitch() > 0) this.map.easeTo(withReducedMotion({ bearing: 0, pitch: 0, duration: 600 }));
      return;
    }
    if (this.map.getPitch() >= TERRAIN_AUTOTILT_THRESHOLD || !this.layerCanBeSeen(layerId)) return;
    this.autoTilted = true;
    this.map.easeTo(withReducedMotion({ pitch: TERRAIN_LOAD_PITCH, duration: 700 }));
  }

  /**
   * Whether a layer's extent is on screen and not just a speck (true when it gives no extent).
   * @param {string} layerId
   * @returns {boolean}
   */
  layerCanBeSeen(layerId) {
    const value = boundsToMapLibre(this.layers.get(layerId)?.config?.bounds);
    if (!value) return true;
    const box = maplibregl.LngLatBounds.convert(value);
    const sw = this.map.project(box.getSouthWest());
    const ne = this.map.project(box.getNorthEast());
    const { clientWidth, clientHeight } = this.map.getContainer();
    return Math.max(ne.x - sw.x, sw.y - ne.y) >= TILT_MIN_LAYER_PX
      && ne.x > 0 && sw.x < clientWidth && sw.y > 0 && ne.y < clientHeight;
  }

  /** @param {string} layerId */
  fitToLayer(layerId) {
    const record = this.layers.get(layerId);
    if (!record) return;
    this.fitToBounds(record.config.bounds, {
      terrain: THREE_D_TYPES.has(record.config.sourceType)
    });
  }

  /**
   * @param {unknown} boundsValue south-west and north-east as [lat, lng] pairs
   * @param {{ terrain?: boolean }} [options]
   */
  fitToBounds(boundsValue, options = {}) {
    const bounds = boundsToMapLibre(boundsValue);
    if (!bounds) return;
    // 3D terrain layers tilt the camera on load so the relief is actually
    // visible — a pitch-0 view of draped terrain looks identical to the flat
    // 2D map. Only auto-tilt from a near-flat camera so we don't override a
    // user who has already chosen a viewing angle (e.g. loading a second
    // terrain layer while tilted).
    if (options.terrain && typeof this.map.cameraForBounds === 'function') {
      const camera = this.map.cameraForBounds(bounds, { padding: 36 });
      if (camera) {
        const currentPitch = this.map.getPitch();
        const pitch = currentPitch < TERRAIN_AUTOTILT_THRESHOLD ? TERRAIN_LOAD_PITCH : currentPitch;
        if (pitch !== currentPitch) this.autoTilted = true;
        // MapLibre reads a center or zoom of undefined as none (the map sets no zoomSnap).
        this.map.easeTo(/** @type {import('maplibre-gl').EaseToOptions} */ (withReducedMotion({
          center: camera.center,
          zoom: camera.zoom,
          bearing: camera.bearing ?? 0,
          pitch,
          duration: 700
        })));
        return;
      }
    }
    if (!options.terrain && this.flattenAfter3d(boundsValue)) return;
    this.map.fitBounds(bounds, withReducedMotion({ padding: this.fitPadding(), duration: 400 }));
  }

  // 36px a side is a ninth of a phone's map, which on a short election map (the results
  // take the lower half) left NI at under half the width. Small maps get 14px.
  fitPadding() {
    const container = this.map?.getContainer?.();
    const smallest = container ? Math.min(container.clientWidth, container.clientHeight) : Infinity;
    return smallest < 420 ? 14 : 36;
  }

  /**
   * The camera this controller tilted for a 3D layer goes flat again once no 3D layer is left and
   * a flat map is shown (Phelim Birch's review, 2026-10-11); a tilt the reader chose stays. True
   * when it eased the camera to these bounds (south-west/north-east as [lat, lng] pairs, or in
   * MapLibre's own [lng, lat] order with `mapLibre`).
   */
  /**
   * @param {unknown} boundsValue
   * @param {{ mapLibre?: boolean }} [options]
   * @returns {boolean}
   */
  flattenAfter3d(boundsValue, { mapLibre = false } = {}) {
    const is3d = (/** @type {LayerRecord} */ r) => THREE_D_TYPES.has(r.config?.sourceType);
    if (!this.autoTilted || [...this.layers.values()].some(is3d)) return false;
    this.autoTilted = false;
    // In MapLibre's own order already when `mapLibre` says so.
    const bounds = /** @type {import('maplibre-gl').LngLatBoundsLike | null} */ (mapLibre ? boundsValue : boundsToMapLibre(boundsValue));
    if (!bounds || !(this.map.getPitch() > 0) || typeof this.map.cameraForBounds !== 'function') return false;
    const camera = this.map.cameraForBounds(bounds, { padding: 36, bearing: 0 });
    if (!camera) return false;
    // MapLibre reads a center or zoom of undefined as none (the map sets no zoomSnap).
    this.map.easeTo(/** @type {import('maplibre-gl').EaseToOptions} */ (withReducedMotion({ center: camera.center, zoom: camera.zoom, bearing: 0, pitch: 0, duration: 600 })));
    return true;
  }

  /**
   * The layer's MapLibre source, from its renderer (layer-kinds/); a type with none throws.
   * @param {ControllerLayer} layer
   * @returns {import('maplibre-gl').SourceSpecification}
   */
  buildSource(layer) {
    const renderer = layerRenderer(layer.sourceType);
    if (!renderer?.source) throw new Error(`unsupported sourceType ${layer.sourceType}`);
    // The renderers build MapLibre source objects; types.mjs's SourceSpec is their loose form.
    return /** @type {import('maplibre-gl').SourceSpecification} */ (/** @type {unknown} */ (renderer.source(layer, {
      openPmtilesArchive: (tileUrl) => {
        if (!this.pmtilesArchiveCache.has(tileUrl)) {
          this.pmtilesArchiveCache.set(tileUrl, new PMTiles(devProxiedSource(tileUrl)));
        }
        // Set just above when absent.
        this.protocol.add(/** @type {PMTiles} */ (this.pmtilesArchiveCache.get(tileUrl)));
      }
    })));
  }

  /*
   * Whether a layer's data ever arrived. Adding a layer only adds a source to the style, which
   * succeeds offline; the tiles fail afterwards, one 'error' event each, and MapLibre counts an
   * errored tile as loaded, so the map settles over nothing. The catalogue then said "On map"
   * with nothing drawn (UX review 2026-10-30, #15). Counting each source's tile errors against
   * its tiles that did load lets the caller tell "drawn" from "every request failed".
   */
  installSourceHealthWatch() {
    /** @type {Map<string, SourceHealth>} */
    this.sourceHealth = new Map();
    const entry = (/** @type {string} */ sourceId) => {
      // this.sourceHealth is set just above, before any event can arrive.
      if (!/** @type {Map<string, SourceHealth>} */ (this.sourceHealth).has(sourceId)) /** @type {Map<string, SourceHealth>} */ (this.sourceHealth).set(sourceId, { errors: 0, loaded: 0, sourceError: '', message: '' });
      return /** @type {SourceHealth} */ (/** @type {Map<string, SourceHealth>} */ (this.sourceHealth).get(sourceId));
    };
    this.map.on('error', (/** @type {MapSourceEventView} */ event) => {
      // A request still in flight when its layer was removed must not count against the
      // source of the same id that a Retry adds.
      if (!event?.sourceId || !this.map.getSource(event.sourceId)) return;
      const health = entry(event.sourceId);
      const message = String(event.error?.message || event.error || 'request failed').slice(0, 200);
      health.errors += 1;
      health.message = message;
      // No tile: the source itself could not load (a PMTiles header, a TileJSON).
      if (!event.tile) health.sourceError = message;
    });
    this.map.on('sourcedata', (/** @type {MapSourceEventView} */ event) => {
      if (!event?.sourceId || !event.tile || event.tile.state !== 'loaded') return;
      entry(event.sourceId).loaded += 1;
    });
  }

  /**
   * Why a loaded layer has nothing to show, or null. 'source': the source could not load at all;
   * 'tiles': tiles were asked for and every one failed. A layer with a single good tile is fine:
   * a missing tile at the edge of an archive is not a failed load.
   */
  /**
   * @param {string} layerId
   * @returns {{ kind: 'source' | 'tiles', message: string } | null}
   */
  getLayerLoadFailure(layerId) {
    const layer = this.layers.get(layerId);
    if (!layer || !this.sourceHealth) return null;
    for (const sourceId of layer.sourceIds || [layer.sourceId]) {
      const health = this.sourceHealth.get(sourceId);
      if (!health) continue;
      if (health.sourceError) return { kind: 'source', message: health.sourceError };
      if (health.errors > 0 && health.loaded === 0) return { kind: 'tiles', message: health.message };
    }
    return null;
  }

  /**
   * @param {ControllerLayer} layer
   * @param {string} sourceId
   * @returns {() => void} the cleanup
   */
  monitorPmtilesFallback(layer, sourceId) {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      this.map.off('error', onError);
    }, 9000);
    /** @param {MapSourceEventView} event */
    const onError = (event) => {
      if (settled || !this.layers.has(layer.id)) return;
      const message = String(event?.error?.message || event?.error || '');
      const sourceMatches = !event.sourceId || event.sourceId === sourceId;
      const looksLikePmtilesFailure = /pmtiles|byte|range|content-length|fetch|network|failed/i.test(message);
      if (!sourceMatches || !looksLikePmtilesFailure) return;
      settled = true;
      clearTimeout(timer);
      this.map.off('error', onError);
      const metric = {
        layerId: layer.id,
        layerName: layer.name,
        event: 'pmtiles-fallback',
        sourceType: 'pmtiles',
        reason: message.slice(0, 240)
      };
      this.recordMetric(metric);
      const fallbackAvailable = layer.tilesFallback && (!isLocalTestTileTemplate(layer.tilesFallback) || localTestTilesAvailable());
      if (!fallbackAvailable) {
        const unavailableMetric = {
          ...metric,
          event: 'pmtiles-fallback-unavailable',
          fallbackUnavailable: true,
          reason: `${metric.reason}${metric.reason ? ' ' : ''}Directory MVT fallback is not deployed on production Pages.`
        };
        this.recordMetric(unavailableMetric);
        this.fallbackLayers.set(layer.id, unavailableMetric);
        this.options.onFallback?.(unavailableMetric);
        return;
      }
      const fallback = {
        ...layer,
        sourceType: 'mvt',
        tiles: /** @type {string} */ (layer.tilesFallback),
        tileUrl: undefined,
        fallbackFromPmtiles: true
      };
      this.unloadLayer(layer.id);
      this.loadLayer(fallback).catch((/** @type {Error} */ err) => {
        this.recordMetric({
          layerId: layer.id,
          layerName: layer.name,
          event: 'pmtiles-fallback-failed',
          sourceType: 'mvt',
          reason: String(err.message || err).slice(0, 240)
        });
        this.options.onError?.(err);
      });
      this.fallbackLayers.set(layer.id, metric);
      this.options.onFallback?.(metric);
    };
    this.map.on('error', onError);
    return () => {
      settled = true;
      clearTimeout(timer);
      this.map.off('error', onError);
    };
  }

  /**
   * @param {ControllerLayer} layer
   * @param {string} fillId
   * @param {string} _labelId
   * @param {string} sourceId
   * @returns {() => void} the cleanup
   */
  bindLayerInteractions(layer, fillId, _labelId, sourceId) {
    let lastHoverAt = 0;
    /** @type {MapMouseEvent | null} */
    let pendingHoverEvent = null;
    let hoverFrame = 0;
    const clearHover = () => this.clearHover();
    /**
     * @param {import('maplibre-gl').Point} point
     * @param {number} [radius]
     * @returns {MapFeature[]}
     */
    const queryAtPoint = (point, radius = 0) => {
      const queryLayers = [fillId, `${layer.id}-line`].filter((id) => id && this.map.getLayer(id));
      if (queryLayers.length === 0) return [];
      const geometry = /** @type {PointLike | [PointLike, PointLike]} */ (radius > 0 ? [[point.x - radius, point.y - radius], [point.x + radius, point.y + radius]] : point);
      return this.map.queryRenderedFeatures(geometry, { layers: queryLayers });
    };
    const runHoverQuery = () => {
      hoverFrame = 0;
      const event = pendingHoverEvent;
      pendingHoverEvent = null;
      if (!event || !this.layers.has(layer.id)) return;
      if (this.options.shouldSuppressLayerInteraction?.(event)) {
        clearHover();
        return;
      }
      if (this.map.isMoving()) {
        clearHover();
        return;
      }
      // Every layer runs this on every move. A layer with nothing under the pointer (or its tiles
      // still loading) takes away only its own highlight: on a map made of several layers (one per
      // province) it used to clear the area another layer had just lit, so only the last layer lit.
      const sourceLoaded = typeof this.map.isSourceLoaded === 'function' ? this.map.isSourceLoaded(sourceId) : this.map.areTilesLoaded();
      // The fill says which area the pointer is in; an area's outline alone is no hit (hover-hit.mjs).
      const feature = sourceLoaded ? pickHoverHit(queryAtPoint(event.point), fillId) : undefined;
      if (feature) this.setHover(layer, feature);
      else if (this.hovered?.layerId === layer.id) clearHover();
    };
    const onMouseMove = (/** @type {MapMouseEvent} */ event) => {
      const original = event.originalEvent;
      if (original && document.elementFromPoint(original.clientX, original.clientY)?.closest?.('.maplibre-dom-label')) {
        return;
      }
      pendingHoverEvent = event;
      const now = performance.now();
      if (now - lastHoverAt < HOVER_THROTTLE_MS) {
        if (!hoverFrame) hoverFrame = requestAnimationFrame(runHoverQuery);
        return;
      }
      lastHoverAt = now;
      if (!hoverFrame) hoverFrame = requestAnimationFrame(runHoverQuery);
    };
    const onContainerPointerMove = (/** @type {PointerEvent} */ event) => {
      const labelElement = /** @type {DomLabelElement | null | undefined} */ (/** @type {Element | null} */ (event.target)?.closest?.('.maplibre-dom-label')
        || document.elementFromPoint(event.clientX, event.clientY)?.closest?.('.maplibre-dom-label'));
      if (labelElement?.dataset?.['layerId'] !== layer.id) return;
      const feature = labelElement.__civgraphFeature;
      if (feature) this.setHover(layer, feature);
    };
    /** What a click opens: the area the hover lights, else what is within reach (hover-hit.mjs). @param {MapMouseEvent} event */
    const clickHit = ({ point }) => {
      const otherFills = [...this.layers.keys()].filter((id) => id !== layer.id).map((id) => `${id}-fill`).filter((id) => this.map.getLayer(id));
      return pickClickHit({
        at: queryAtPoint(point), near: queryAtPoint(point, CLICK_TOLERANCE_PX), fillLayerId: fillId,
        heldElsewhere: otherFills.length > 0 && this.map.queryRenderedFeatures(point, { layers: otherFills }).length > 0,
      });
    };
    const onDoubleClick = (/** @type {MapMouseEvent} */ event) => {
      if (this.options.shouldSuppressLayerInteraction?.(event)) return;
      event.preventDefault?.();
      const feature = clickHit(event);
      if (feature) this.selectFeature(layer, feature);
    };
    const onClick = (/** @type {MapMouseEvent} */ event) => {
      const original = event.originalEvent;
      if (this.options.shouldSuppressLayerInteraction?.(event)) return;
      if (original && document.elementFromPoint(original.clientX, original.clientY)?.closest?.('.maplibre-dom-label, .maplibregl-ctrl, .map-controls, .active-layers-toggle')) {
        return;
      }
      const feature = clickHit(event);
      if (!feature) {
        this.clearHover();
        return;
      }
      event.preventDefault?.();
      this.selectFeature(layer, feature);
    };
    const onUpdateLabels = () => this.scheduleDomLabelRefresh(layer.id);
    const onIdleUpdateLabels = () => {
      if (this.hovered?.layerId === layer.id) return;
      this.scheduleDomLabelRefresh(layer.id);
    };
    const mapContainer = this.map.getContainer();
    this.map.on('mousemove', onMouseMove);
    this.map.on('click', onClick);
    this.map.on('dblclick', onDoubleClick);
    this.map.on('movestart', clearHover);
    this.map.on('moveend', onUpdateLabels);
    this.map.on('zoomend', onUpdateLabels);
    this.map.on('idle', onIdleUpdateLabels);
    mapContainer.addEventListener('pointermove', onContainerPointerMove, true);
    mapContainer.addEventListener('mouseleave', clearHover);
    return () => {
      if (hoverFrame) cancelAnimationFrame(hoverFrame);
      this.map.off('mousemove', onMouseMove);
      this.map.off('click', onClick);
      this.map.off('dblclick', onDoubleClick);
      this.map.off('movestart', clearHover);
      this.map.off('moveend', onUpdateLabels);
      this.map.off('zoomend', onUpdateLabels);
      this.map.off('idle', onIdleUpdateLabels);
      mapContainer.removeEventListener('pointermove', onContainerPointerMove, true);
      mapContainer.removeEventListener('mouseleave', clearHover);
    };
  }

  /**
   * @param {ControllerLayer} layer
   * @param {FeatureLike | null | undefined} feature
   */
  readFeatureId(layer, feature) {
    return this.readFeatureIdentity(layer, feature).id;
  }

  /**
   * @param {ControllerLayer} layer
   * @param {FeatureLike | null | undefined} feature
   * @returns {{ id: FeatureId | null, generated: boolean, sourceFeatureId?: FeatureId, duplicatePromoteId?: boolean }}
   */
  readFeatureIdentity(layer, feature) {
    const idProperty = layer?.promoteId || 'id';
    // A promoted id property holds a string or a number, as MapLibre's own feature ids do.
    const id = /** @type {FeatureId | null | undefined} */ (feature?.id ?? feature?.properties?.[idProperty] ?? feature?.properties?.['id']);
    if (id !== undefined && id !== null && id !== '') {
      const duplicateIds = this.layers.get(layer.id)?.duplicateFeatureIds;
      if (duplicateIds?.has(String(id))) {
        const generated = generatedFeatureId(layer, feature) || fallbackGeneratedFeatureId(layer, feature, id);
        return generated ? { id: generated, generated: true, sourceFeatureId: id, duplicatePromoteId: true } : { id, generated: false };
      }
      return { id, generated: false };
    }
    const generated = generatedFeatureId(layer, feature);
    return generated ? { id: generated, generated: true } : { id: null, generated: true };
  }

  /**
   * @param {ControllerLayer} layer
   * @returns {Promise<Set<string>>}
   */
  async loadDuplicateFeatureIds(layer) {
    if (layer?.featureIdMode === 'unique' || layer?.duplicateFeatureIdCount === 0) return new Set();
    if (Array.isArray(layer?.duplicateFeatureIds)) return new Set(layer.duplicateFeatureIds.map(String));
    const sidecarUrl = layer?.duplicateFeatureIdsUrl;
    if (sidecarUrl) {
      const cacheKey = `sidecar:${sidecarUrl}`;
      if (!this.duplicateFeatureIdCache.has(cacheKey)) {
        this.duplicateFeatureIdCache.set(cacheKey, fetch(sidecarUrl, { cache: 'default' })
          .then((response) => response.ok ? response.json() : null)
          .then((/** @type {{ duplicateFeatureIds?: unknown[] } | null} */ sidecar) => new Set((sidecar?.duplicateFeatureIds || []).map(String)))
          .catch(() => /** @type {Set<string>} */ (new Set())));
      }
      return /** @type {Promise<Set<string>>} */ (this.duplicateFeatureIdCache.get(cacheKey));
    }
    const url = layer?.featureIndexUrl;
    if (!url) return new Set();
    const cacheKey = `index:${url}`;
    if (!this.duplicateFeatureIdCache.has(cacheKey)) {
      this.duplicateFeatureIdCache.set(cacheKey, fetch(url, { cache: 'default' })
        .then((response) => response.ok ? response.json() : null)
        .then((/** @type {unknown[] | { items?: unknown, features?: unknown } | null} */ index) => {
          const items = /** @type {Array<{ id?: unknown } | null | undefined>} */ (Array.isArray(index)
            ? index
            : (Array.isArray(index?.items) ? index.items : (Array.isArray(index?.features) ? index.features : [])));
          /** @type {Map<string, number>} */
          const counts = new Map();
          for (const item of items) {
            if (item?.id === undefined || item?.id === null || item.id === '') continue;
            const key = String(item.id);
            counts.set(key, (counts.get(key) || 0) + 1);
          }
          return new Set([...counts].filter(([, count]) => count > 1).map(([key]) => key));
        })
        .catch(() => /** @type {Set<string>} */ (new Set())));
    }
    return /** @type {Promise<Set<string>>} */ (this.duplicateFeatureIdCache.get(cacheKey));
  }

  clearHover({ resetCursor = true } = {}) {
    const previous = this.hovered;
    this.clearFeatureState(previous, 'hover');
    this.setDomLabelHover(previous?.layerId, previous?.id, false);
    this.hovered = null;
    if (resetCursor) this.setMapCursor('');
    if (previous) this.options.onHover?.(null);
  }

  /**
   * A polygon's outline for the interaction overlay: every fragment of the feature in the loaded
   * tiles, cut to its own tile so the seams fall away (selection-outline.mjs). A feature with no
   * id of its own (generated) is outlined from the fragment that was hit.
   * @param {ControllerLayer} layer
   * @param {FeatureLike} feature
   * @param {FeatureId} id
   * @param {boolean} generated
   * @returns {{ type: 'MultiLineString', coordinates: number[][][] }}
   */
  polygonOutline(layer, feature, id, generated) {
    const record = this.layers.get(layer.id);
    /** @type {FeatureLike[]} */
    let fragments = [];
    if (!generated && record?.sourceId) {
      const target = String(id);
      try {
        // A promoted id is a property: filter on it in the query. Otherwise every loaded feature
        // is read and matched by its identity.
        const options = layer.promoteId
          ? { sourceLayer: layer.sourceLayer, filter: /** @type {FilterSpecification} */ (['==', ['get', layer.promoteId], id]) }
          : { sourceLayer: layer.sourceLayer };
        fragments = /** @type {FeatureLike[]} */ (this.map.querySourceFeatures(record.sourceId, /** @type {import('maplibre-gl').QuerySourceFeatureOptions} */ (options)))
          .filter((fragment) => String(this.readFeatureIdentity(layer, fragment).id) === target);
      } catch { /* the hit fragment below */ }
    }
    if (!fragments.length) fragments = [feature];
    const tileOf = (/** @type {FeatureLike} */ f) => /** @type {{ _z?: number, _x?: number, _y?: number }} */ (/** @type {unknown} */ (f));
    return {
      type: 'MultiLineString',
      coordinates: outlineFromFragments(fragments.map((f) => ({ geometry: f.geometry, z: tileOf(f)._z, x: tileOf(f)._x, y: tileOf(f)._y })))
    };
  }

  /**
   * Draw the selected polygon's outline again once more of its tiles have loaded (a pan or zoom
   * after the click), so the outline stays whole: on the map's idle, and only when it grew.
   */
  refreshSelectionOutline() {
    const selected = this.selected;
    if (!selected) return;
    const layer = this.layers.get(selected.layerId)?.config;
    if (!layer || !isPolygonLayer(layer)) return;
    const source = /** @type {import('maplibre-gl').GeoJSONSource | undefined} */ (this.map.getSource(`${selected.layerId}-fallback-selected-source`));
    if (!source?.setData) return;
    const outline = this.polygonOutline(layer, /** @type {FeatureLike} */ ({ geometry: null, properties: selected.properties || {} }), /** @type {FeatureId} */ (selected.id), Boolean(selected.generated));
    if (selected.generated || !outline.coordinates.length) return;
    const size = outline.coordinates.reduce((sum, line) => sum + line.length, 0);
    if (size === selected.outlineSize) return;
    selected.outlineSize = size;
    source.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: outline, properties: { ...(selected.properties || {}) } }] });
  }

  /**
   * @param {ControllerLayer} layer
   * @param {FeatureLike | null | undefined} feature
   */
  setHover(layer, feature) {
    const { id, generated } = this.readFeatureIdentity(layer, feature);
    if (id === null) {
      this.clearHover();
      return;
    }
    if (this.hovered?.layerId === layer.id && this.hovered.id === id) return;
    this.clearHover({ resetCursor: false });
    const record = this.layers.get(layer.id);
    this.hovered = {
      layerId: layer.id,
      sourceId: record?.sourceId,
      sourceLayer: layer.sourceLayer,
      id,
      generated
    };
    this.setDomLabelHover(layer.id, id, true);
    // Same reasoning as selectFeature: the overlay already draws the hovered point or line,
    // and feature state would additionally light every feature sharing the promoted id.
    const highlightViaOverlay = generated || layer.geometryType === 'point' || layer.geometryType === 'line';
    if (!generated && !highlightViaOverlay) {
      try {
        this.map.setFeatureState({ source: /** @type {LayerRecord} */ (record).sourceId, sourceLayer: layer.sourceLayer, id }, { hover: true });
      } catch {}
    }
    // A polygon is outlined, thinly, from its whole outline (polygonOutline); a point or a line is
    // drawn as it is.
    if (isPolygonLayer(layer)) {
      this.setInteractionOverlay(layer.id, 'hover', { ...feature, geometry: this.polygonOutline(layer, /** @type {FeatureLike} a feature with an id */ (feature), id, generated) });
    } else if (highlightViaOverlay) {
      this.setInteractionOverlay(layer.id, 'hover', feature);
    } else {
      this.clearInteractionOverlay(layer.id, 'hover');
    }
    this.setMapCursor('pointer');
    this.options.onHover?.({ layer, feature, id });
  }

  /**
   * @param {ControllerLayer} layer
   * @param {FeatureLike} feature
   * @returns {boolean}
   */
  selectFeature(layer, feature) {
    const { id, generated } = this.readFeatureIdentity(layer, feature);
    if (id === null) return false;
    const record = this.layers.get(layer.id);
    if (!record) return false;
    this.setDomLabelSelected(this.selected?.layerId, this.selected?.id, false);
    this.clearFeatureState(this.selected, 'selected');
    // A clicked polygon from a tiled vector source arrives clipped to a single
    // tile, so any area/metrics derived from its geometry describe only that
    // fragment. Reassemble the whole feature from every rendered fragment that
    // shares this id so downstream stats cover the entire polygon, not a slice.
    let selectedGeometry = feature.geometry || null;
    if (!generated && layer.geometryType === 'polygon'
        && TILED_VECTOR_SOURCE_TYPES.has(layer.sourceType)) {
      const merged = this.mergePolygonFragments(layer, id);
      if (merged) selectedGeometry = merged;
    }
    const normalizedFeature = {
      ...feature,
      id,
      properties: repairFeatureProperties(layer, feature.properties || {}),
      geometry: selectedGeometry
    };
    this.selected = {
      layerId: layer.id,
      sourceId: record.sourceId,
      sourceLayer: layer.sourceLayer,
      id,
      generated,
      properties: normalizedFeature.properties
    };
    // Points and lines are highlighted by the interaction overlay below, which draws exactly
    // the clicked feature. Setting feature state as well was redundant AND unsafe: it applies
    // to every feature sharing the promoted id, and duplicate detection cannot see duplicates
    // for a layer whose feature index holds synthetic row ids (`<layerId>-0`, `-1`, ...) rather
    // than the promoted property. That is why clicking one Centre of Population lit all 2,022.
    const highlightViaOverlay = generated || layer.geometryType === 'point' || layer.geometryType === 'line';
    if (!generated && !highlightViaOverlay) {
      try {
        this.map.setFeatureState({ source: record.sourceId, sourceLayer: layer.sourceLayer, id }, { selected: true });
      } catch {}
    }
    if (isPolygonLayer(layer)) {
      // The whole outline, seams cut away; kept whole as more tiles load (refreshSelectionOutline).
      this.setInteractionOverlay(layer.id, 'selected', { ...normalizedFeature, geometry: this.polygonOutline(layer, feature, id, generated) });
    } else if (highlightViaOverlay) {
      this.setInteractionOverlay(layer.id, 'selected', normalizedFeature);
    } else {
      this.clearInteractionOverlay(layer.id, 'selected');
    }
    this.setDomLabelSelected(layer.id, id, true);
    this.options.onSelection?.({ layer, feature: normalizedFeature });
    this.notifyChange();
    return true;
  }

  // Collect every currently-rendered fragment of a polygon feature (all share
  // the same promoted id) and union them into one MultiPolygon, so the whole
  // feature's area is computed instead of a single tile-clipped slice. Returns
  // null when the feature isn't split (nothing to merge) so callers keep the
  // original geometry. Bounded to fragments in loaded tiles.
  /**
   * @param {ControllerLayer} layer
   * @param {FeatureId} id
   * @returns {{ type: 'MultiPolygon', coordinates: unknown[] } | null}
   */
  mergePolygonFragments(layer, id) {
    const record = this.layers.get(layer.id);
    const sourceId = record?.sourceId;
    const target = String(id);
    /** @type {unknown[]} */
    const coordinates = [];
    const collect = (/** @type {FeatureLike[]} */ features) => {
      for (const fragment of features || []) {
        if (String(this.readFeatureIdentity(layer, fragment).id) !== target) continue;
        const geometry = fragment.geometry;
        if (!geometry) continue;
        if (geometry.type === 'Polygon') {
          coordinates.push(geometry.coordinates);
        } else if (geometry.type === 'MultiPolygon') {
          for (const polygon of /** @type {unknown[]} */ (geometry.coordinates)) coordinates.push(polygon);
        }
      }
    };
    // Prefer querySourceFeatures: it returns every fragment in the currently
    // LOADED tiles (not just those rendered in the viewport), so a zoomed-in
    // click still reassembles the whole feature. Filter by the promoted id.
    if (sourceId) {
      try {
        // MapLibre reads a sourceLayer of undefined as none (a GeoJSON source).
        collect(this.map.querySourceFeatures(sourceId, /** @type {import('maplibre-gl').QuerySourceFeatureOptions} */ ({
          sourceLayer: layer.sourceLayer,
          filter: /** @type {FilterSpecification} */ (['==', ['get', layer.promoteId || 'id'], id])
        })));
      } catch { /* fall through to rendered-feature query */ }
    }
    // Fallback: rendered features (viewport-limited) if the source query is
    // unavailable or matched nothing.
    if (coordinates.length === 0) {
      const fillId = `${layer.id}-fill`;
      if (this.map.getLayer(fillId)) {
        try {
          collect(this.map.queryRenderedFeatures({ layers: [fillId] }));
        } catch { /* ignore */ }
      }
    }
    if (coordinates.length <= 1) return null;
    return { type: 'MultiPolygon', coordinates };
  }

  /**
   * @param {string} layerId
   * @param {'hover' | 'selected'} state
   * @param {FeatureLike | null | undefined} feature
   */
  setInteractionOverlay(layerId, state, feature) {
    const record = this.layers.get(layerId);
    const sourceId = `${layerId}-fallback-${state}-source`;
    // The overlay sources are GeoJSON (addInteractionOverlayLayers).
    const source = /** @type {import('maplibre-gl').GeoJSONSource | undefined} */ (record && this.map.getSource(sourceId));
    if (!source?.setData) return;
    const geometry = cloneGeometry(feature?.geometry);
    if (!geometry) {
      source.setData(EMPTY_FEATURE_COLLECTION);
      return;
    }
    source.setData({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        geometry,
        properties: { ...(/** @type {FeatureLike} */ (feature).properties || {}) }
      }]
    });
  }

  /**
   * @param {string | null | undefined} layerId
   * @param {string} state
   */
  clearInteractionOverlay(layerId, state) {
    const source = /** @type {import('maplibre-gl').GeoJSONSource | null | undefined} */ (layerId ? this.map.getSource(`${layerId}-fallback-${state}-source`) : null);
    if (source?.setData) source.setData(EMPTY_FEATURE_COLLECTION);
  }

  /** @param {string} layerId */
  scheduleDomLabelRefresh(layerId) {
    const record = this.layers.get(layerId);
    if (!record || !record.config?.labelProperty || NO_LABEL_TYPES.has(record.config.sourceType)) return;
    if (record.domLabelsScheduled) return;
    record.domLabelsScheduled = requestAnimationFrame(() => {
      record.domLabelsScheduled = 0;
      this.refreshDomLabels(layerId);
    });
  }

  // Re-place every active layer's labels — used when the layer set or stacking
  // order changes, so lower layers re-avoid the labels of layers now above them.
  scheduleAllDomLabelRefresh() {
    for (const layerId of this.layers.keys()) this.scheduleDomLabelRefresh(layerId);
  }

  /** @param {string} layerId */
  refreshDomLabels(layerId) {
    const record = this.layers.get(layerId);
    if (!record || !record.config?.labelProperty) return;
    const layer = record.config;
    const queryLayers = [`${layerId}-fill`, `${layerId}-line`].filter((id) => this.map.getLayer(id));
    const labelMinZoom = Number.isFinite(Number(layer.test2LabelMinZoomOverride))
      ? Number(layer.test2LabelMinZoomOverride)
      : getLabelMinZoom(layer);
    if (!queryLayers.length || !record.labelsEnabled || record.labelsBehind || this.map.getZoom() < labelMinZoom) {
      this.clearDomLabels(layerId);
      return;
    }
    const features = this.map.queryRenderedFeatures({ layers: queryLayers });
    const labelLimit = getDomLabelLimit(layer);
    // The Irish second line (labels.js getLabelLines) shows from one zoom above the label zoom.
    const showSecondLine = this.map.getZoom() >= labelMinZoom + 1;
    // A label-point file puts each label on its area's point, larger areas first (OT22 decision 3).
    const labelPoints = this.labelPointsFor(layer);
    const viewBounds = labelPoints ? this.map.getBounds() : null;
    if (labelPoints) {
      const area = (/** @type {FeatureLike} */ feature) => labelPoints.get(rawFeatureId(layer, feature))?.area || 0;
      features.sort((a, b) => area(b) - area(a));
    }
    /** @type {Set<string>} */
    const nextKeys = new Set();
    /** @type {import('./label-layout.mjs').PlacedLabel[]} */
    const placed = [];
    const textSize = buildLabelTextSizeExpression(layer, record.textScale || DEFAULT_TEXT_SCALE);
    const least = leastLabelSize(textSize);
    const layoutLabel = this.labelLayout ??= createLabelLayout(canvasTextMeasure(this.map.getContainer()));
    // Seed with the collision boxes of the layers ABOVE this one, so higher layers'
    // labels take priority: a lower layer skips any position already occupied by a
    // higher layer's label, and the top layer (nothing above it) keeps all of its
    // labels. this.layers is ordered bottom→top (reapplyLayerOrder moves each to the
    // top in iteration order), so layers AFTER this one in the order are on top of
    // it. (These are DOM labels, so MapLibre's symbol collision doesn't apply.)
    const orderedLayerIds = [...this.layers.keys()];
    for (let i = orderedLayerIds.indexOf(layerId) + 1; i < orderedLayerIds.length; i += 1) {
      const otherRecord = this.layers.get(/** @type {string} */ (orderedLayerIds[i]));
      if (!otherRecord?.domLabelMarkers) continue;
      for (const otherMarker of otherRecord.domLabelMarkers.values()) {
        const otherEl = /** @type {DomLabelElement | undefined} */ (otherMarker.getElement?.());
        if (!otherEl || otherEl.hidden || !otherEl.isConnected) continue;
        const otherLngLat = otherMarker.getLngLat?.();
        if (!otherLngLat || !otherEl.__civgraphLayout) continue;
        const { x, y } = this.map.project(otherLngLat).round();
        placed.push({ x, y, size: otherEl.__civgraphLayout });
      }
    }
    for (const feature of features) {
      if (nextKeys.size >= labelLimit) break;
      const id = this.readFeatureId(layer, feature);
      if (id === null) continue;
      const key = String(id);
      if (nextKeys.has(key)) continue;
      const labelPoint = labelPoints?.get(rawFeatureId(layer, feature));
      if (labelPoint && viewBounds && !viewBounds.contains(labelPoint.lngLat)) continue;
      const lngLat = labelPoint ? labelPoint.lngLat : featureLabelLngLat(feature);
      if (!lngLat) continue;
      const { x, y } = this.map.project(lngLat).round(); // where MapLibre draws a marker: on a whole pixel
      /** @type {import('./label-layout.mjs').PlacedLabel} */
      const here = { x, y, size: least };
      // Most areas of a crowded map end here, before their names are read or measured.
      if (placed.some((other) => labelElementsOverlap(other, here))) continue;
      const lines = getLabelLines(layer, feature.properties);
      if (!lines.primary) continue;
      const layout = layoutLabel(lines.primary, showSecondLine ? lines.secondary : '', textSize);
      here.size = layout;
      if (placed.some((other) => labelsCollide(other, here))) continue;
      placed.push(here);
      nextKeys.add(key);
      let marker = record.domLabelMarkers.get(key);
      if (!marker) {
        marker = this.createDomLabelMarker(layer, feature, id);
        record.domLabelMarkers.set(key, marker);
      }
      const element = /** @type {DomLabelElement} */ (marker.getElement());
      element.__civgraphFeature = feature;
      if (element.__civgraphLayout !== layout) drawLabelText(element, layout, textSize);
      const isSelected = this.selected?.layerId === layerId && String(/** @type {FeatureSelection} */ (this.selected).id) === key;
      if (element.classList.contains('map-label--selected') !== isSelected) {
        element.classList.toggle('map-label--selected', isSelected);
      }
      const shouldHide = !record.labelsEnabled || Boolean(record.labelsBehind);
      if (element.hidden !== shouldHide) setHidden(element, shouldHide);
      const lngLatKey = `${Number(lngLat[0]).toFixed(7)},${Number(lngLat[1]).toFixed(7)}`;
      if (element.__civgraphLngLatKey !== lngLatKey) {
        marker.setLngLat(lngLat);
        element.__civgraphLngLatKey = lngLatKey;
      }
      if (!element.isConnected) marker.addTo(this.map);
    }
    const hoveredKey = this.hovered?.layerId === layerId ? String(/** @type {FeatureSelection} */ (this.hovered).id) : null;
    if (hoveredKey && record.domLabelMarkers.has(hoveredKey)) nextKeys.add(hoveredKey);
    for (const [key, marker] of record.domLabelMarkers) {
      if (!nextKeys.has(key)) {
        marker.remove();
        record.domLabelMarkers.delete(key);
      }
    }
  }

  /**
   * @param {ControllerLayer} layer
   * @param {FeatureLike} feature
   * @param {FeatureId} id
   * @returns {import('maplibre-gl').Marker}
   */
  createDomLabelMarker(layer, feature, id) {
    const labelStyle = getLabelStyle(layer, this.layers.get(layer.id)?.color, { darkBase: this.basemapTone === 'dark' });
    const element = /** @type {DomLabelElement} */ (document.createElement('span'));
    element.className = 'map-label map-label--clickable maplibre-dom-label';
    element.dataset['layerId'] = layer.id;
    element.dataset['featureId'] = String(id);
    element.__civgraphFeature = feature;
    element.setAttribute('role', 'button');
    element.setAttribute('tabindex', '0');
    const text = document.createElement('div');
    text.style.color = labelStyle.color;
    element.appendChild(text);
    const select = (/** @type {Event} */ event) => {
      event.preventDefault();
      event.stopPropagation();
      this.selectFeature(layer, element.__civgraphFeature || feature);
    };
    element.addEventListener('click', select);
    element.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') select(event);
    });
    const hover = () => this.setHover(layer, element.__civgraphFeature || feature);
    element.addEventListener('mouseenter', hover);
    element.addEventListener('mouseover', hover);
    element.addEventListener('pointerenter', hover);
    element.addEventListener('mouseleave', () => this.clearHover());
    element.addEventListener('pointerleave', () => this.clearHover());
    return new maplibregl.Marker({ element, anchor: 'center' });
  }

  /**
   * A layer's label points (label-text.mjs), when its labelPointsUrl file has loaded; null before,
   * and for a layer without one or whose file could not be read (its labels keep today's anchors).
   * The first call starts the load, and the layer's labels are placed again when it arrives.
   * @param {ControllerLayer} layer
   * @returns {Map<string, import('./label-text.mjs').LabelPoint> | null}
   */
  labelPointsFor(layer) {
    const url = resolveLabelPointsUrl(layer);
    if (!url) return null;
    if (this.labelPoints.has(url)) return this.labelPoints.get(url) || null;
    if (!this.labelPointsLoading.has(url)) {
      this.labelPointsLoading.add(url);
      const layerId = layer.id;
      void fetch(url, { cache: 'default' })
        .then((response) => (response.ok ? response.json() : null))
        .then((doc) => (doc ? indexLabelPoints(doc) : null))
        .catch(() => null)
        .then((points) => {
          this.labelPointsLoading.delete(url);
          this.labelPoints.set(url, points);
          // The layer may have gone meanwhile: scheduleDomLabelRefresh then does nothing.
          if (points && layerId) this.scheduleDomLabelRefresh(layerId);
        });
    }
    return null;
  }

  /**
   * The base map changed: when its tone did too (OpenFreeMap Dark in the dark theme), every label
   * is made again, with dark halos and colours lightened against them, or back to light ones.
   */
  syncLabelsToBasemapTone() {
    const tone = this.basemap?.tone || 'light';
    if (tone === this.basemapTone) return;
    this.basemapTone = tone;
    // The outline's casing contrasts with the base map too.
    const halo = tone === 'dark' ? INTERACTION_HALO_ON_DARK : INTERACTION_HALO_COLOR;
    for (const layerId of this.layers.keys()) {
      for (const state of ['hover', 'selected']) {
        const casing = `${layerId}-fallback-${state}-casing`;
        if (this.map.getLayer(casing)) this.map.setPaintProperty(casing, 'line-color', halo);
      }
    }
    for (const layerId of this.layers.keys()) this.clearDomLabels(layerId);
    this.scheduleAllDomLabelRefresh();
  }

  /** @param {string} layerId */
  clearDomLabels(layerId) {
    const record = this.layers.get(layerId);
    if (!record?.domLabelMarkers) return;
    if (record.domLabelsScheduled) {
      cancelAnimationFrame(record.domLabelsScheduled);
      record.domLabelsScheduled = 0;
    }
    for (const marker of record.domLabelMarkers.values()) marker.remove();
    record.domLabelMarkers.clear();
  }

  /**
   * @param {string | null | undefined} layerId
   * @param {FeatureId | null | undefined} featureId
   * @param {boolean} isHover
   */
  setDomLabelHover(layerId, featureId, isHover) {
    const marker = this.layers.get(/** @type {string} */ (layerId))?.domLabelMarkers?.get(String(featureId));
    marker?.getElement().classList.toggle('map-label--hover', Boolean(isHover));
  }

  /**
   * @param {string | null | undefined} layerId
   * @param {FeatureId | null | undefined} featureId
   * @param {boolean} isSelected
   */
  setDomLabelSelected(layerId, featureId, isSelected) {
    const marker = this.layers.get(/** @type {string} */ (layerId))?.domLabelMarkers?.get(String(featureId));
    marker?.getElement().classList.toggle('map-label--selected', Boolean(isSelected));
  }

  /**
   * @param {FeatureSelection | null} selection
   * @param {'hover' | 'selected'} key
   */
  clearFeatureState(selection, key) {
    if (selection?.layerId) this.clearInteractionOverlay(selection.layerId, key);
    if (!selection?.sourceId || selection.id === undefined || selection.id === null) return;
    if (!this.map.getSource(selection.sourceId)) return;
    if (selection.generated) return;
    try {
      this.map.setFeatureState({ source: selection.sourceId, sourceLayer: selection.sourceLayer, id: selection.id }, { [key]: false });
    } catch {}
  }

  /**
   * Resolves once the map's style has loaded, so sources and layers can be added: at once if it
   * has, else on its 'style.load' (checked every quarter second too, in case the event was
   * missed). Not isStyleLoaded() alone, which is false while any tile is on its way, and for which
   * each map waited up to 3 s; and never on a timer alone: adding a layer to a style still loading
   * throws and the layer is lost, as in a background tab, where MapLibre parses even an inline
   * style only once the page is shown.
   * @returns {Promise<void>}
   */
  waitForMap() {
    const ready = () => Boolean(this.map.style?._loaded) || Boolean(this.map.isStyleLoaded?.());
    if (ready()) return Promise.resolve();
    return new Promise((resolve) => {
      /** @type {ReturnType<typeof setInterval> | 0} */
      let timer = 0;
      const check = () => {
        if (!ready()) return;
        this.map.off('style.load', check);
        this.map.off('styledata', check);
        clearInterval(timer);
        resolve();
      };
      this.map.on('style.load', check);
      this.map.on('styledata', check);
      timer = setInterval(check, 250);
    });
  }

  notifyChange() {
    this.options.onChange?.(this);
  }

  /** @param {ControllerMetric} metric */
  recordMetric(metric) {
    this.metrics.push(metric);
    this.options.onMetric?.(metric);
  }

  getMetrics() {
    return [...this.metrics];
  }
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

/**
 * @param {FeatureLike | null | undefined} feature
 * @returns {[number, number] | null}
 */
function featureLabelLngLat(feature) {
  const props = feature?.properties || {};
  const explicitLon = Number(props['label_lon'] ?? props['label_lng'] ?? props['lon'] ?? props['lng'] ?? props['longitude']);
  const explicitLat = Number(props['label_lat'] ?? props['lat'] ?? props['latitude']);
  if (Number.isFinite(explicitLon) && Number.isFinite(explicitLat)) return [explicitLon, explicitLat];
  /** @type {number[][]} */
  const points = [];
  collectCoordinatePairs(feature?.geometry?.coordinates, points);
  if (!points.length) return null;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of /** @type {Array<[number, number]>} */ (points)) {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  if (![minLng, maxLng, minLat, maxLat].every(Number.isFinite)) return null;
  return [(minLng + maxLng) / 2, (minLat + maxLat) / 2];
}

/**
 * An archive on the data origin, fetched through the dev server's /_r/ proxy on localhost (the
 * bucket's CORS rules admit only the site's own origins, so without this the local server showed
 * no vector layer at all), keyed by its real URL so the pmtiles:// sources still find it.
 * Elsewhere the URL itself.
 * @param {string} tileUrl
 * @returns {string | import('pmtiles').Source}
 */
function devProxiedSource(tileUrl) {
  const origin = `${SITE.dataOrigin}/`;
  if (typeof location === 'undefined' || location.hostname !== 'localhost' || !tileUrl.startsWith(origin)) return tileUrl;
  const source = new FetchSource(`/_r/${tileUrl.slice(origin.length)}`);
  return { getKey: () => tileUrl, getBytes: (offset, length, signal, etag) => source.getBytes(offset, length, signal, etag) };
}

/**
 * The raw id a label-point file keys a feature by: its promoteId value (MapLibre's feature id).
 * @param {ControllerLayer} layer
 * @param {FeatureLike} feature
 * @returns {string}
 */
function rawFeatureId(layer, feature) {
  const raw = feature?.id ?? feature?.properties?.[layer?.promoteId || 'id'];
  return raw === undefined || raw === null ? '' : String(raw);
}

/**
 * A label's text as it was measured (label-layout.mjs): the name, and the Irish line under it,
 * smaller and in italic (test2.css .map-label__ga), in the label's own colour.
 * @param {DomLabelElement} element
 * @param {import('./label-layout.mjs').LabelLayout} layout
 * @param {number} textSize
 */
function drawLabelText(element, layout, textSize) {
  const name = /** @type {HTMLElement} */ (element.firstElementChild);
  setTextLines(name, layout.lines, textSize);
  element.setAttribute('aria-label', `Show details for ${layout.lines.join('')}`);
  let second = /** @type {HTMLElement | null} */ (element.querySelector('.map-label__ga'));
  if (!layout.secondLines.length) {
    second?.remove();
  } else {
    if (!second) {
      second = document.createElement('div');
      second.className = 'map-label__ga';
      second.lang = 'ga';
      second.style.color = name.style.color;
      element.appendChild(second);
    }
    setTextLines(second, layout.secondLines, layout.secondSize);
  }
  element.classList.toggle('map-label--two-line', layout.secondLines.length > 0);
  element.__civgraphLayout = layout;
}

/** @param {HTMLElement} box @param {string[]} lines @param {number} textSize */
function setTextLines(box, lines, textSize) {
  box.style.fontSize = `${textSize}px`;
  box.replaceChildren(...lines.flatMap((line, index) => (index ? [document.createElement('br'), line] : [line])));
}

/**
 * @param {unknown} value
 * @param {number[][]} out
 */
function collectCoordinatePairs(value, out) {
  if (!Array.isArray(value)) return;
  if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
    out.push([value[0], value[1]]);
    return;
  }
  for (const item of value) collectCoordinatePairs(item, out);
}

/**
 * @param {ControllerLayer} layer
 * @param {FeatureLike | null | undefined} feature
 * @returns {string | null}
 */
function generatedFeatureId(layer, feature) {
  const properties = feature?.properties || {};
  const label = getFeatureLabel(layer, properties) || '';
  const geometryKey = geometrySignature(feature?.geometry);
  const propertyKey = stablePropertySignature(properties, layer);
  const key = [label, propertyKey, geometryKey].filter(Boolean).join('|');
  return key ? `generated:${hashString(key)}` : null;
}

/**
 * @param {ControllerLayer} layer
 * @param {FeatureLike | null | undefined} feature
 * @param {unknown} rawId
 * @returns {string | null}
 */
function fallbackGeneratedFeatureId(layer, feature, rawId) {
  const properties = feature?.properties || {};
  const label = getFeatureLabel(layer, properties) || '';
  const propertyKey = stablePropertySignature(properties, layer);
  const key = [
    layer?.id || '',
    rawId === undefined || rawId === null ? '' : String(rawId),
    label,
    propertyKey,
    JSON.stringify(properties).slice(0, 500)
  ].filter(Boolean).join('|');
  return key ? `generated:${hashString(key)}` : null;
}

/**
 * @param {FeatureLike['geometry']} geometry
 * @returns {string}
 */
function geometrySignature(geometry) {
  /** @type {number[][]} */
  const points = [];
  collectCoordinatePairs(geometry?.coordinates, points);
  if (!points.length) return '';
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of /** @type {Array<[number, number]>} */ (points)) {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  if (![minLng, minLat, maxLng, maxLat].every(Number.isFinite)) return '';
  const first = points[0] || [];
  const middle = points[Math.floor(points.length / 2)] || [];
  const last = points[points.length - 1] || [];
  return [
    geometry?.type || 'Geometry',
    points.length,
    roundCoord(minLng),
    roundCoord(minLat),
    roundCoord(maxLng),
    roundCoord(maxLat),
    roundCoord(first[0]),
    roundCoord(first[1]),
    roundCoord(middle[0]),
    roundCoord(middle[1]),
    roundCoord(last[0]),
    roundCoord(last[1])
  ].join(':');
}

/**
 * @param {Record<string, unknown>} properties
 * @param {ControllerLayer} layer
 * @returns {string}
 */
function stablePropertySignature(properties, layer) {
  const keys = /** @type {string[]} */ ([
    layer?.labelProperty,
    ...(layer?.labelPropertyFallbacks || []),
    ...(layer?.popupProperties || []),
    'name',
    'Name',
    'NAME'
  ].filter(Boolean));
  return [...new Set(keys)]
    .slice(0, 8)
    .map((key) => {
      const value = properties?.[key];
      return value === undefined || value === null ? '' : `${key}=${String(value).slice(0, 80)}`;
    })
    .filter(Boolean)
    .join(';');
}

/** @param {unknown} value */
function roundCoord(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(6) : '';
}

/** @param {unknown} value */
function hashString(value) {
  let hash = 2166136261;
  const text = String(value);
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/**
 * @param {FeatureLike['geometry']} geometry
 * @returns {import('geojson').Geometry | null}
 */
function cloneGeometry(geometry) {
  if (!geometry?.type || !geometry.coordinates) return null;
  return /** @type {import('geojson').Geometry} */ (JSON.parse(JSON.stringify({
    type: geometry.type,
    coordinates: geometry.coordinates
  })));
}

/**
 * @param {string} layerId
 * @returns {SavedLayerPreferences | null}
 */
function readLayerPreferences(layerId) {
  try {
    return /** @type {SavedLayerPreferences | null} */ (JSON.parse(localStorage.getItem(`civgraph:test:controls:${layerId}`) || 'null'));
  } catch {
    return null;
  }
}

/**
 * @param {string} layerId
 * @param {SavedLayerPreferences} preferences
 */
function writeLayerPreferences(layerId, preferences) {
  try {
    if (Object.keys(preferences).length) localStorage.setItem(`civgraph:test:controls:${layerId}`, JSON.stringify(preferences));
    else localStorage.removeItem(`civgraph:test:controls:${layerId}`);
  } catch { /* storage off: the colour lasts until the map is taken off */ }
}

/** @returns {string[]} */
function readLayerOrder() {
  try {
    return /** @type {string[]} */ (JSON.parse(localStorage.getItem('civgraph:test:layer-order') || '[]'));
  } catch {
    return [];
  }
}

/** @param {string[]} order */
function writeLayerOrder(order) {

  try {
    localStorage.setItem('civgraph:test:layer-order', JSON.stringify(order));
  } catch {}
}

