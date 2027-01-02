import maplibregl from 'maplibre-gl';
import { TestMapLibreController } from '../src/renderer/map-controller.js';
import { repairFeatureProperties } from '../src/renderer/feature-property-repairs.js';
import { boundsToMapLibre } from '../src/renderer/utils.js';
import { waitForMapSettle } from './settle.js';
import { compositeChildIds } from '../src/map-relations.mjs';
import { motionDuration, withReducedMotion } from '../src/renderer/reduced-motion.mjs';
import { cdnUrl } from '../src/cdn-url.js';
import { followFeatureIdRedirect } from '../src/app/url-compat.mjs';
import { CHOOSABLE_BASE_MAPS, CHOOSABLE_STYLE_BASE_MAPS, resolveBaseMapId } from '../src/renderer/basemap.mjs';
import { overlayConfig } from '../src/renderer/overlays.mjs';
import {
  classCounts,
  fillColorExpression,
  joinRows,
  licenceFor,
  OVERLAY_FILL_OPACITY,
  overlayClasses,
  overlayFigures,
  overlayRows,
  overlayPartId,
  overlayParts,
  overlayRuntimeLayer,
  parseCsv,
  parseOverlayPartId,
  statisticFor,
  statisticNotes,
  statisticTitle,
  statisticUnitShort
} from '../src/census-overlay.mjs';
import layerTypes from '../../registries/src/browser/layer-types.mjs';
import { escapeHtml } from '../../core/src/html.js';
import { stripeImage } from '../../core/src/seat-ties.mjs';

/** @typedef {import('../src/renderer/map-controller.js').ControllerLayer} ControllerLayer */
/** @typedef {import('../src/renderer/map-controller.js').LayerRecord} LayerRecord */
/** @typedef {import('../src/renderer/map-controller.js').FeatureLike} FeatureLike */
/** @typedef {import('../src/renderer/map-controller.js').ControllerMetric} ControllerMetric */
/** @typedef {import('../src/census-overlay.mjs').CensusEntry} CensusEntry */
/** @typedef {import('../src/census-overlay.mjs').Licence} Licence */
/** @typedef {import('maplibre-gl').MapMouseEvent} MapMouseEvent */
/** @typedef {import('maplibre-gl').FilterSpecification} FilterSpecification */
/** @typedef {import('maplibre-gl').GeoJSONSource} GeoJSONSource */

/**
 * The MapLibre map as the app uses it: the adapter gives it invalidateSize, the call the
 * catalogue and panes make after a layout change (Leaflet's name for it).
 * @typedef {import('maplibre-gl').Map & { invalidateSize?: () => void }} AdapterMap
 */

/**
 * A layer of the map index (render/metadata/maps-test.json, through the metadata service), as the
 * renderer takes it, with what the adapter reads besides: a statistic's entry, a migrated map's
 * old id and the property its features are named by.
 * @typedef {import('../../types/index.js').LayerEntry & ControllerLayer & {
 *   censusOverlay?: CensusEntry,
 *   migration?: { sourceMapId?: string },
 *   geographyId?: string,
 *   nameProperty?: string,
 *   detailUrl?: string,
 *   detailLoaded?: boolean
 * }} RuntimeLayer
 */

/** What the adapter uses of the metadata service (packages/map/src/renderer/metadata-service.js). @typedef {{ getLayer(id: string): RuntimeLayer | null | undefined, loadLayerDetails?(id: string): Promise<unknown>, layers?: RuntimeLayer[] }} LayerIndex */

/**
 * A catalogue map as the adapter keeps it with a loaded layer: the catalogue's record
 * (data-service getMapById), or one made from the layer (toMainConfig).
 * @typedef {{
 *   id: string,
 *   name?: string,
 *   style?: { [key: string]: unknown } | undefined,
 *   bounds?: unknown,
 *   rasterOpacity?: unknown,
 *   isGroup?: boolean,
 *   isDataEntry?: boolean,
 *   [key: string]: unknown
 * }} MainConfig
 */

/** A feature's key in a partly loaded layer (normalizeFeatureId): a number when it reads as one. @typedef {string | number} FeatureKey */

/** A statistic's figures, joined and classed (prepareCensusOverlay). @typedef {{ entry: CensusEntry, rows: import('../src/census-overlay.mjs').CsvRow[], joined: import('../src/census-overlay.mjs').JoinedRows, classes: import('../src/census-overlay.mjs').OverlayClass[], counts: number[], areaCount: number, noFigure: boolean, licence: Licence | null, fillColor: ReturnType<typeof fillColorExpression>, mostCommon?: MostCommonState }} CensusOverlayState */
/** What a "Most common" map adds to it (packages/map/src/most-common.mjs). @typedef {{ key: import('../src/views/statistic-strip.mjs').MostCommonKey, stripes: { filter: unknown, pattern: unknown, images: Map<string, string[]> } | null, facts(row: import('../src/census-overlay.mjs').CsvRow): ReturnType<typeof import('../src/most-common.mjs').mostCommonFacts> }} MostCommonState */

/** The stroke and fill opacities set from the layer panel (the Leaflet-era setStyle). @typedef {{ setStyle(style?: { opacity?: unknown, fillOpacity?: unknown }): void }} OpacityStyleTarget */
/** The raster opacity set from the layer panel (the Leaflet-era group.eachLayer). @typedef {{ eachLayer(callback: (layer: { setOpacity(opacity: unknown): void }) => void): void }} OpacityGroupTarget */

/**
 * A loaded layer as the app sees it (layerStates; getLayerState).
 * @typedef {{
 *   loaded: boolean,
 *   visible: boolean,
 *   config: MainConfig,
 *   testLayerId: string,
 *   layerIds: string[],
 *   geoJsonLayers: OpacityStyleTarget[],
 *   group: OpacityGroupTarget | null,
 *   _strokeOpacity: number,
 *   _fillOpacity: number,
 *   _rasterOpacity: unknown,
 *   isPartial: boolean,
 *   baseLoaded: boolean,
 *   loadedIndices: Set<FeatureKey>,
 *   featureNames: Map<FeatureKey, string>,
 *   featureVisibility: Map<FeatureKey, boolean>,
 *   featureProperties: Map<FeatureKey, Record<string, unknown>>,
 *   featureGeometry: Map<FeatureKey, unknown>,
 *   censusOverlay?: CensusOverlayState
 * }} MainLayerState
 */

/**
 * A grouped map whose members are loaded (groupStates; markGroupLoaded).
 * @typedef {{
 *   loaded: boolean,
 *   visible: boolean,
 *   config: MainConfig | null | undefined,
 *   childIds: string[],
 *   isGroup: true,
 *   _strokeOpacity: number,
 *   _fillOpacity: number,
 *   _rasterOpacity: unknown,
 *   geoJsonLayers?: OpacityStyleTarget[],
 *   group?: OpacityGroupTarget,
 *   censusOverlay?: CensusOverlayState,
 *   testLayerId?: undefined
 * }} GroupState
 */

/** A rendered feature as the feature details read it (normalizeRenderedFeature). @typedef {{ id?: unknown, mapId: string, mapName: string, layerName: string, featureName: string, name: unknown, color: string, properties: Record<string, unknown>, geometry: unknown, geometryIsClipped: boolean, sourceLayer: string | null, statistic?: FeatureStatistic, [key: string]: unknown }} AdapterFeature */

/** A statistic's figures for one area (censusStatisticFor). @typedef {{ areaName?: string | undefined, entryName?: string | undefined, sourceTitle: string, sourceUrl: string, licence: Licence | null, [key: string]: unknown }} FeatureStatistic */

/** A feature index's whole-feature measures, by id and by unique name (wholeFeatureMetrics). @typedef {{ byId: Map<string, FeatureIndexItem>, byName: Map<string, FeatureIndexItem | null> }} FeatureMetricLookup */
/** @typedef {{ id?: unknown, name?: unknown, areaM2?: number, perimeterM?: number }} FeatureIndexItem */

/** The caches the adapter makes on first use. @typedef {{ censusOverlayLayers?: Map<string, RuntimeLayer>, censusOverlayFiles?: Map<string, Promise<string>>, featureMetricIndexes?: Map<string, Promise<FeatureMetricLookup>> }} AdapterCaches */

/**
 * What the adapter tells the app and asks of it (packages/map/app/app.js).
 * @typedef {{
 *   onChange?: (adapter: Test2MapLibreMainAdapter) => void,
 *   onMetric?: (metric: ControllerMetric) => void,
 *   onFallback?: (metric: ControllerMetric) => void,
 *   onError?: (error: Error, context: { mainId: string, config: unknown, layer?: RuntimeLayer }) => void,
 *   getMainMap?: (id: string) => MainConfig | null | undefined,
 *   getDataEntry?: (id: string) => CensusEntry | null | undefined,
 *   onTimelineChangeClick?: (changeId: unknown) => void,
 *   enrichFeature?: (feature: AdapterFeature, selection: { layer: ControllerLayer, feature: FeatureLike }) => AdapterFeature | null | undefined,
 *   onFeatureClick?: (features: AdapterFeature[]) => void
 * }} AdapterOptions
 */

/** An election's styling of a layer (applyElectionStyle). @typedef {{ fillColorExpression?: unknown, fillOpacityExpression?: unknown, fillOpacity?: unknown, lineColorExpression?: unknown, lineOpacityExpression?: unknown, lineOpacity?: unknown, lineWidth?: unknown, labelMinZoomOverride?: unknown, hideLabels?: boolean, mode?: string }} ElectionStyle */

/** What the change highlight holds (getTimelineChangesState). @typedef {{ key: string | null, reversed: boolean, markers: number, areas: number, newLines: number, goneLines: number, renamed: number }} TimelineChangesState */

/** [[west, south], [east, north]]. @typedef {[[number, number], [number, number]]} LngLatPairBounds */

// A census overlay is drawn on a vector geography: never on a raster, an image, terrain or a point
// cloud (the layer-types registry's rasterSource and threeD types).
const NON_VECTOR_SOURCE_TYPES = new Set([...layerTypes.behaviour.rasterSource, ...layerTypes.behaviour.threeD]);
import { MAP_COLOURS } from '../src/views/colours.mjs';
import { LOAD_ORDER_PALETTE, PaletteSlots, takesLoadOrderColour, withColour } from '../src/layer-palette.mjs';

// The base maps (packages/map/src/renderer/basemap.mjs): 'osm-standard' is the default street map,
// not one tile server but the provider chain there (since 27 Nov 2026, in the dark theme too:
// OpenStreetMap's own tiles, then OpenStreetMap Germany's, OpenFreeMap Bright and OpenFreeMap Positron
// as fallbacks); CHOOSABLE_STYLE_BASE_MAPS (OpenFreeMap Liberty, Positron and Dark) and
// CHOOSABLE_BASE_MAPS (rasters) are the ones a reader can pick instead,
// each credited to its own provider. The Esri, CARTO and Stamen base maps were removed on 11 Nov 2026.

// The timeline's change highlight (setTimelineChanges). Magenta reads against the blues,
// greens and browns the boundary layers use and against the OSM base map.
const TIMELINE_CHANGE_ACCENT = MAP_COLOURS.timelineAccent;
const TIMELINE_CHANGE_GHOST = MAP_COLOURS.timelineGhost;
const TIMELINE_OLDER_EDITION_COLOUR = MAP_COLOURS.olderEdition;
const TIMELINE_CHANGE_MARKER_MIN_PX = 7;
const TIMELINE_CHANGE_LAYERS = Object.freeze({
  sourceId: 'test2-timeline-changes',
  markerSourceId: 'test2-timeline-change-markers',
  fillId: 'test2-timeline-changes-fill',
  outlineId: 'test2-timeline-changes-outline',
  newLineId: 'test2-timeline-changes-new',
  goneLineId: 'test2-timeline-changes-gone',
  renamedId: 'test2-timeline-changes-renamed',
  markerId: 'test2-timeline-change-markers'
});

const DEFAULT_VECTOR_FILL_OPACITY = 0;

/**
 * Bounds as MapLibre's [[west, south], [east, north]]: from a flat [w, s, e, n] or from the
 * catalogue's [[south, west], [north, east]]; null when they are neither.
 * @param {unknown} bounds
 * @returns {LngLatPairBounds | null}
 */
function normalizeBounds(bounds) {
  if (!Array.isArray(bounds)) return null;
  if (bounds.length === 4) {
    const values = bounds.map(Number);
    if (!values.every(Number.isFinite)) return null;
    return [[/** @type {number} */ (values[0]), /** @type {number} */ (values[1])], [/** @type {number} */ (values[2]), /** @type {number} */ (values[3])]];
  }
  const converted = boundsToMapLibre(bounds);
  if (!converted) return null;
  const values = converted.flat().map(Number);
  if (!values.every(Number.isFinite)) return null;
  return [[/** @type {number} */ (values[0]), /** @type {number} */ (values[1])], [/** @type {number} */ (values[2]), /** @type {number} */ (values[3])]];
}

/**
 * @param {LngLatPairBounds | null} current
 * @param {LngLatPairBounds | null} next
 * @returns {LngLatPairBounds | null}
 */
function mergeBounds(current, next) {
  if (!next) return current;
  if (!current) return next;
  return [
    [
      Math.min(current[0][0], next[0][0]),
      Math.min(current[0][1], next[0][1])
    ],
    [
      Math.max(current[1][0], next[1][0]),
      Math.max(current[1][1], next[1][1])
    ]
  ];
}

/**
 * @param {unknown} ids
 * @returns {string[]}
 */
function normalizeOrderIds(ids) {
  if (!Array.isArray(ids)) return [];
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const result = [];
  for (const rawId of ids) {
    const id = String(rawId || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

/** @param {{ style?: { fillOpacity?: unknown, [key: string]: unknown } | undefined } | null | undefined} layer */
function resolveFillOpacity(layer) {
  return clamp01(layer?.style?.fillOpacity ?? DEFAULT_VECTOR_FILL_OPACITY);
}

export class Test2MapLibreMainAdapter {
  /**
   * @param {string | HTMLElement} container the map's element, or its id
   * @param {LayerIndex} metadataService
   * @param {AdapterOptions} [options]
   */
  constructor(container, metadataService, options = {}) {
    this.container = container;
    this.metadataService = metadataService;
    this.options = options;
    /** @type {TestMapLibreController | null} */
    this.renderer = null;
    // Made by init(); the methods that may run before it test for it.
    /** @type {AdapterMap} */
    this.map = /** @type {AdapterMap} */ (/** @type {unknown} */ (null));
    /** @type {Map<string, MainLayerState>} */
    this.layerStates = new Map();
    /** @type {Map<string, GroupState>} */
    this.groupStates = new Map();
    /** @type {Map<string, string>} */
    this.mainToTest = new Map();
    /** @type {Map<string, number>} */
    this._loadGeneration = new Map();
    // Load-order colours (layer-palette.mjs): which palette colour each boundary or point map holds.
    this.paletteSlots = new PaletteSlots(LOAD_ORDER_PALETTE.length);
    /** @type {Map<string, string>} */
    this.testToMain = new Map();
    /** @type {Map<string, { sourceId: string, layerId: string, visible: boolean }>} */
    this.overlayLayers = new Map();
    /** @type {TimelineChangesState | null} */
    this.timelineChanges = null;
    // Main/test layer-order convention is top-to-bottom for the active-card UI.
    // Internally we keep bottom-to-top because MapLibre moveLayer() promotes
    // each moved style layer above the previous one.
    /** @type {string[]} */
    this._rememberedOrder = [];
    /** @type {import('maplibre-gl').Marker | null} */
    this.addressMarker = null;
    /** @type {((features: AdapterFeature[]) => void) | null} */
    this.onFeatureClick = null;
    /** Told the feature under the pointer as it changes, null when none (set by the election manager). @type {((hover: { mapId: string, feature: import('../src/renderer/map-controller.js').FeatureLike | null } | null) => void) | null} */
    this.onFeatureHover = null;
    this.resizeFrame = 0;
    /** @type {{ width: number, height: number } | null} */
    this.lastResizeSize = null;
  }

  /** @param {string | HTMLElement} [container] */
  init(container = this.container) {
    this.renderer = new TestMapLibreController(container, {
      onSelection: (selection) => this.handleSelection(selection),
      // The feature under the pointer, by its map's id: the election hover card's cue (ElectionManager.onAreaHover).
      onHover: (hover) => this.onFeatureHover?.(hover ? { mapId: this.testToMain.get(hover.layer.id) || hover.layer.id, feature: hover.feature || null } : null),
      shouldSuppressLayerInteraction: (event) => this.isTimelineChangeEventAtPoint(event),
      onChange: () => this.options.onChange?.(this),
      onMetric: (metric) => this.options.onMetric?.(metric),
      onFallback: (metric) => this.options.onFallback?.(metric)
    });
    this.renderer.init();
    this.map = this.renderer.map;
    this.map.invalidateSize = () => this.invalidateSize();
    // Where the reader last clicked, so the feature details can list everything under that point.
    this.map.on('click', (/** @type {MapMouseEvent} */ event) => { this.lastClickPoint = event.point; this.lastClickAt = Date.now(); });
    this.installMainStyleMapControls();
    this.applyMobileTouchContract();
    return this;
  }

  applyMobileTouchContract() {
    this.renderer?.applyMobileTouchContract?.();
  }

  getMobileGestureDiagnostics() {
    return this.renderer?.getMobileGestureDiagnostics?.() || null;
  }

  installMainStyleMapControls() {
    const map = this.map;
    const host = map?.getContainer?.();
    if (!map || !host || host.querySelector('.test2-main-control-stack')) return;
    host.querySelectorAll([
      '.maplibregl-ctrl-top-left .maplibregl-ctrl-group',
      '.maplibregl-ctrl-top-right .maplibregl-ctrl-group',
      '.maplibregl-ctrl-bottom-left .maplibregl-ctrl-group',
      '.maplibregl-ctrl-bottom-right .maplibregl-ctrl-group',
      '.maplibregl-ctrl-scale'
    ].join(',')).forEach((element) => element.remove());
    const stack = document.createElement('div');
    stack.className = 'test2-main-control-stack';
    stack.setAttribute('aria-label', 'Map controls');
    const control = document.createElement('div');
    control.className = 'leaflet-control leaflet-bar leaflet-control-zoom test2-main-zoom-control';
    control.setAttribute('aria-label', 'Zoom controls');
    control.innerHTML = `
      <button type="button" class="leaflet-control-zoom-in test2-main-zoom-control__button" aria-label="Zoom in" title="Zoom in">+</button>
      <button type="button" class="leaflet-control-zoom-out test2-main-zoom-control__button" aria-label="Zoom out" title="Zoom out">-</button>
      <button type="button" class="leaflet-control-compass test2-main-zoom-control__button test2-main-zoom-control__compass" aria-label="Reset north" title="Reset north">
        <svg class="test2-main-zoom-control__compass-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M12 2l5 18-5-3-5 3 5-18z"></path>
        </svg>
      </button>
    `;
    control.querySelector('.leaflet-control-zoom-in')?.addEventListener('click', (event) => {
      event.preventDefault();
      map.zoomIn({ duration: motionDuration(150) }, { originalEvent: event });
    });
    control.querySelector('.leaflet-control-zoom-out')?.addEventListener('click', (event) => {
      event.preventDefault();
      map.zoomOut({ duration: motionDuration(150) }, { originalEvent: event });
    });
    const compassButton = control.querySelector('.leaflet-control-compass');
    const compassIcon = /** @type {SVGElement | null} */ (control.querySelector('.test2-main-zoom-control__compass-icon'));
    const updateCompass = () => {
      const bearing = Number(map.getBearing?.() || 0);
      if (compassIcon) compassIcon.style.transform = `rotate(${-bearing}deg)`;
      compassButton?.classList.toggle('test2-main-zoom-control__compass--active', Math.abs(bearing) > 0.1);
    };
    compassButton?.addEventListener('click', (event) => {
      event.preventDefault();
      map.easeTo(withReducedMotion({ bearing: 0, pitch: 0, duration: 150 }));
    });
    map.on('rotate', updateCompass);
    map.on('rotateend', updateCompass);
    map.on('pitch', updateCompass);
    updateCompass();
    stack.appendChild(control);
    host.appendChild(stack);
  }

  /**
   * @param {string | MainConfig | null | undefined} mapOrId
   * @param {{ fit?: boolean, partial?: boolean, paletteKey?: string, ownColour?: boolean, overlay?: CensusOverlayState | undefined }} [options]
   *   paletteKey: the map whose load-order colour this one shares (a composite's or group's own id);
   *   ownColour: keep the map's own colour (an election's geography, restyled by its results);
   *   overlay: a statistic's part, its figures already joined and classed (loadStatisticParts)
   * @returns {Promise<MainLayerState | null | undefined>}
   */
  async loadLayer(mapOrId, options = {}) {
    const mainId = typeof mapOrId === 'string' ? mapOrId : mapOrId?.id;
    const config = typeof mapOrId === 'object' && mapOrId ? mapOrId : null;
    if (!mainId) return null;

    if (!options.partial && this.layerStates.get(mainId)?.isPartial) {
      this.unloadLayer(mainId);
    }

    // compositeChildIds, not config.members: this branch and app.js's used DIFFERENT
    // fields for the same relation, so which one expanded a composite depended on which
    // field the map happened to carry. See packages/map/src/map-relations.mjs.
    const groupChildIds = compositeChildIds(/** @type {import('../src/map-relations.mjs').MapRelations | null} */ (config));
    if (config?.isGroup && groupChildIds.length) {
      /** @type {Array<MainLayerState | null | undefined>} */
      const results = await Promise.all(groupChildIds.map((memberId) => this.loadLayer(memberId, {
        ...options,
        paletteKey: options.paletteKey || mainId,
        fit: false
      })));
      if (options.fit !== false) this.fitToLayers(groupChildIds);
      return results[0] || null;
    }

    const statistic = this.options.getDataEntry?.(mainId);
    if (statistic?.parts?.length && this.resolveLayer(mainId)?.loadable) return this.loadStatisticParts(statistic, config, options);

    let layer = this.resolveLayer(mainId);
    if (!layer) {
      const error = new Error(`${config?.name || mainId} is not converted for the MapLibre route yet.`);
      this.options.onError?.(error, { mainId, config });
      throw error;
    }
    if (!layer.loadable) {
      // Nothing failed and there is nothing to try again: the reader is told (messages.js), with no Retry.
      const error = Object.assign(new Error(`${layer.name || config?.name || mainId} cannot be shown on the map.`), { nothingToRetry: true });
      this.options.onError?.(error, { mainId, config, layer });
      throw error;
    }

    const loadGen = (this._loadGeneration.get(mainId) || 0) + 1;
    this._loadGeneration.set(mainId, loadGen);

    // Hydrate deferred render/label/popup fields from the per-layer detail shard before drawing
    // (packages/core/src/layer-index.js omits them from the startup index).
    if (typeof this.metadataService.loadLayerDetails === 'function') {
      if (layer.censusOverlay && layer.geographyId) {
        const baseLayer = this.resolveLayer(layer.geographyId);
        if (baseLayer && !baseLayer.detailLoaded && baseLayer.detailUrl) {
          await this.metadataService.loadLayerDetails(baseLayer.id).catch(() => null);
          if (this._loadGeneration.get(mainId) !== loadGen) return null;
          /** @type {AdapterCaches} */ (this).censusOverlayLayers?.delete(mainId);
          layer = this.resolveLayer(mainId) || layer;
        }
      } else if (!layer.detailLoaded && layer.detailUrl) {
        await this.metadataService.loadLayerDetails(layer.id).catch(() => null);
        if (this._loadGeneration.get(mainId) !== loadGen) return null;
      }
    }

    const mainConfig = config || this.options.getMainMap?.(mainId) || this.options.getMainMap?.(layer.sourceMapId) || null;
    const ownLayer = this.toRuntimeLayer(layer, mainConfig);
    // A boundary or point map takes the next load-order colour; a visitor's own choice, saved with
    // the layer's preferences, still wins when the renderer applies them.
    const colour = this.loadOrderColour(mainId, ownLayer, mainConfig, options);
    const runtimeLayer = colour ? withColour(ownLayer, colour) : ownLayer;
    // A census statistic: its figures are fetched before the layer is added, so the
    // boundaries never flash up unshaded and a missing CSV fails the load outright.
    const overlay = options.overlay || (runtimeLayer.censusOverlay ? (await this.prepareCensusOverlay(runtimeLayer.censusOverlay))[0] : null);
    if (this._loadGeneration.get(mainId) !== loadGen) {
      if (!this.layerStates.has(mainId)) this.paletteSlots.release(mainId);
      return null;
    }
    this.mainToTest.set(mainId, runtimeLayer.id);
    this.testToMain.set(runtimeLayer.id, mainId);
    // init() made the renderer before any layer is asked for.
    await /** @type {TestMapLibreController} */ (this.renderer).loadLayer(runtimeLayer, { fit: options.fit !== false });
    // Taken off while it loaded (either before renderer.loadLayer or via renderer's cancellation): record nothing.
    if (this._loadGeneration.get(mainId) !== loadGen || (/** @type {TestMapLibreController} */ (this.renderer).layers instanceof Map && !/** @type {TestMapLibreController} */ (this.renderer).layers.has(runtimeLayer.id))) {
      if (this._loadGeneration.get(mainId) !== loadGen) this.renderer?.unloadLayer(runtimeLayer.id);
      if (!this.layerStates.has(mainId)) this.paletteSlots.release(mainId);
      return null;
    }
    const state = this.createMainLayerState(mainId, runtimeLayer, mainConfig);
    if (overlay) {
      state.censusOverlay = overlay;
      state._fillOpacity = OVERLAY_FILL_OPACITY;
      this.applyCensusOverlayPaint(runtimeLayer.id, overlay);
    }
    this.layerStates.set(mainId, {
      ...state
    });
    this._rememberLayerOrderId(mainId);
    this._applyRememberedOrderToMap();
    if (options.fit !== false) this.fitToLayer(mainId);
    this.options.onChange?.(this);
    return this.layerStates.get(mainId);
  }

  /**
   * A statistic drawn on several boundary maps (entry.parts): each is loaded as a member of one
   * group under the statistic's id, so it is shown, hidden, ordered and taken off as one map. If
   * one fails, all come off: part of the country unshaded would read as having no figure.
   * @param {CensusEntry} entry
   * @param {MainConfig | null} config
   * @param {{ fit?: boolean }} options
   * @returns {Promise<MainLayerState | null | undefined>}
   */
  async loadStatisticParts(entry, config, options) {
    const overlays = await this.prepareCensusOverlay(entry);
    const ids = overlayParts(entry).map((part) => overlayPartId(entry.id, part.geography));
    const mainConfig = config || this.options.getMainMap?.(entry.id) || { id: entry.id, ...(entry.name ? { name: entry.name } : {}) };
    /** @type {Array<MainLayerState | null | undefined>} */
    let states;
    try {
      states = await Promise.all(ids.map((id, i) => this.loadLayer({ ...mainConfig, id, bounds: this.resolveLayer(id)?.bounds }, { fit: false, overlay: overlays[i] })));
    } catch (error) {
      for (const id of ids) this.unloadLayer(id);
      throw error;
    }
    // One taken off while it loaded: the statistic was.
    if (!states.every(Boolean)) {
      for (const id of ids) this.unloadLayer(id);
      return null;
    }
    this.markGroupLoaded(entry.id, mainConfig, ids);
    const group = /** @type {GroupState} */ (this.groupStates.get(entry.id));
    group._fillOpacity = OVERLAY_FILL_OPACITY;
    if (overlays[0]) group.censusOverlay = overlays[0];
    if (options.fit !== false) this.fitToLayers(ids);
    this.options.onChange?.(this);
    return states[0];
  }

  /**
   * @param {string} layerId
   * @param {MainConfig | null | undefined} sourceMapConfig
   */
  loadLayerFilteredByIndex(layerId, sourceMapConfig) {
    return this.loadLayer(sourceMapConfig?.id || layerId, { fit: true });
  }

  /** @param {string | MainConfig | null | undefined} mapConfig */
  async expandToFullMap(mapConfig) {
    const mainId = typeof mapConfig === 'string' ? mapConfig : mapConfig?.id;
    if (mainId && this.layerStates.get(mainId)?.isPartial) this.unloadLayer(mainId);
    return this.loadLayer(mapConfig);
  }

  /** Why a loaded layer drew nothing (the renderer's getLayerLoadFailure), or null. A group has
   * failed only when every member has: one member drawn is a partial success, not an error.
   * @param {string} mainId
   * @returns {{ kind: 'source' | 'tiles', message: string } | null}
   */
  getLayerLoadFailure(mainId) {
    const groupState = this.groupStates.get(mainId);
    if (groupState) {
      const failures = (groupState.childIds || []).map((childId) => this.getLayerLoadFailure(childId));
      return failures.length && failures.every(Boolean) ? /** @type {(typeof failures)[number]} */ (failures[0]) : null;
    }
    const testId = this.mainToTest.get(mainId) || mainId;
    return this.renderer?.getLayerLoadFailure?.(testId) || null;
  }

  /** @param {string} mainId */
  unloadLayer(mainId) {
    this._loadGeneration.set(mainId, (this._loadGeneration.get(mainId) || 0) + 1);
    const groupState = this.groupStates.get(mainId);
    if (groupState) {
      for (const childId of groupState.childIds || []) this.unloadLayer(childId);
      this.groupStates.delete(mainId);
      this.options.onChange?.(this);
      return;
    }
    const testId = this.mainToTest.get(mainId) || mainId;
    this.renderer?.unloadLayer(testId);
    this.paletteSlots.release(mainId);
    this.mainToTest.delete(mainId);
    this.testToMain.delete(testId);
    this.layerStates.delete(mainId);
    this.options.onChange?.(this);
  }

  /** @param {string} mainId */
  showLayer(mainId) {
    this.setLayerVisibility(mainId, true);
  }

  /** @param {string} mainId */
  hideLayer(mainId) {
    this.setLayerVisibility(mainId, false);
  }

  /** @param {string} mainId */
  toggleLayer(mainId) {
    const groupState = this.groupStates.get(mainId);
    if (groupState) {
      this.setLayerVisibility(mainId, !groupState.visible);
      return;
    }
    const state = this.layerStates.get(mainId);
    if (!state) return;
    this.setLayerVisibility(mainId, !state.visible);
  }

  /**
   * @param {string} mainId
   * @param {unknown} visible
   */
  setLayerVisibility(mainId, visible) {
    const groupState = this.groupStates.get(mainId);
    if (groupState) {
      for (const childId of groupState.childIds || []) this.setLayerVisibility(childId, visible);
      groupState.visible = Boolean(visible);
      this._applyRememberedOrderToMap();
      this.options.onChange?.(this);
      return;
    }
    const state = this.layerStates.get(mainId);
    const testId = state?.testLayerId || this.mainToTest.get(mainId) || mainId;
    const record = this.renderer?.layers.get(testId);
    if (!record) return;
    for (const layerId of record.layerIds || []) {
      if (this.map.getLayer(layerId)) {
        this.map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
      }
    }
    if (state) state.visible = Boolean(visible);
    this._applyRememberedOrderToMap();
    this.options.onChange?.(this);
  }

  /**
   * @param {string} mainId
   * @returns {boolean}
   */
  isLayerLoaded(mainId) {
    const groupState = this.groupStates.get(mainId);
    if (groupState) return groupState.childIds.every((id) => this.isLayerLoaded(id));
    return this.layerStates.has(mainId) || this.renderer?.layers.has(mainId) || false;
  }

  /**
   * @param {string} mainId
   * @returns {boolean}
   */
  isLayerVisible(mainId) {
    const groupState = this.groupStates.get(mainId);
    if (groupState) return groupState.childIds.some((id) => this.isLayerVisible(id));
    return this.layerStates.get(mainId)?.visible || false;
  }

  getVisibleLayers() {
    /** @type {Set<string>} */
    const groupedChildIds = new Set();
    const visibleGroups = [...this.groupStates.entries()]
      .filter(([, state]) => state.visible)
      .map(([id, state]) => {
        for (const childId of state.childIds || []) groupedChildIds.add(childId);
        return id;
      });
    const visibleLayers = [...this.layerStates.entries()]
      .filter(([id, state]) => state.visible && !groupedChildIds.has(id))
      .map(([id]) => id);
    return [...visibleGroups, ...visibleLayers];
  }

  /**
   * @param {string} mainId
   * @returns {MainLayerState | GroupState | null | undefined}
   */
  getLayerState(mainId) {
    if (this.groupStates.has(mainId)) return this.groupStates.get(mainId);
    return this.layerStates.get(mainId) || null;
  }

  /**
   * @param {string} mainId
   * @param {MainConfig | null | undefined} config
   * @param {string[]} [childIds]
   */
  markGroupLoaded(mainId, config, childIds = []) {
    const ids = childIds.filter(Boolean);
    if (!mainId || !ids.length) return;
    /** @type {GroupState} */
    const state = {
      loaded: true,
      visible: ids.some((id) => this.isLayerVisible(id)),
      config,
      childIds: ids,
      isGroup: true,
      _strokeOpacity: 1,
      _fillOpacity: resolveFillOpacity(config),
      _rasterOpacity: config?.rasterOpacity ?? config?.style?.['opacity'] ?? 0.85
    };
    state.geoJsonLayers = [{
      setStyle: (/** @type {{ opacity?: unknown, fillOpacity?: unknown }} */ style = {}) => {
        if (style.opacity !== undefined) {
          state._strokeOpacity = clamp01(style.opacity);
          for (const childId of ids) this.setStrokeOpacity(childId, style.opacity);
        }
        if (style.fillOpacity !== undefined) {
          state._fillOpacity = clamp01(style.fillOpacity);
          for (const childId of ids) this.setFillOpacity(childId, style.fillOpacity);
        }
      }
    }];
    state.group = {
      eachLayer: (/** @type {(layer: { setOpacity(opacity: unknown): void }) => void} */ callback) => {
        callback({
          setOpacity: (/** @type {unknown} */ opacity) => {
            state._rasterOpacity = clamp01(opacity);
            for (const childId of ids) this.setRasterOpacity(childId, opacity);
          }
        });
      }
    };
    this.groupStates.set(mainId, state);
    this._rememberLayerOrderId(mainId);
    this._applyRememberedOrderToMap();
    this.options.onChange?.(this);
  }

  /**
   * @param {{ loadedOnly?: boolean } | null} [options]
   * @returns {string[]}
   */
  getLayerDrawOrder(options = {}) {
    const { loadedOnly = true } = options || {};
    this._ensureRememberedOrderCoverage();
    const topToBottom = [...this._rememberedOrder].reverse();
    if (!loadedOnly) return topToBottom;
    const groupedChildIds = this._getGroupedChildIds();
    return topToBottom.filter((id) => {
      if (groupedChildIds.has(id)) return false;
      const groupState = this.groupStates.get(id);
      if (groupState) return Boolean(groupState.loaded);
      const state = this.layerStates.get(id);
      return Boolean(state?.loaded);
    });
  }

  /**
   * @param {unknown} [orderedIdsTopToBottom]
   * @param {{ notify?: boolean } | null} [options]
   */
  setLayerDrawOrder(orderedIdsTopToBottom = [], options = {}) {
    const { notify = false } = options || {};
    const incomingTop = normalizeOrderIds(orderedIdsTopToBottom);
    if (!incomingTop.length) return;
    this._ensureRememberedOrderCoverage();
    const incomingBottom = [...incomingTop].reverse();
    const incomingSet = new Set(incomingBottom);
    const existing = this._rememberedOrder.filter((id) => !incomingSet.has(id));
    this._rememberedOrder = [...existing, ...incomingBottom];
    this._applyRememberedOrderToMap();
    if (notify) this.options.onChange?.(this);
  }

  /** @param {string} mainId */
  _rememberLayerOrderId(mainId) {
    if (!mainId || this._rememberedOrder.includes(mainId)) return;
    this._rememberedOrder.push(mainId);
  }

  _ensureRememberedOrderCoverage() {
    for (const [id, state] of this.groupStates.entries()) {
      if (state?.loaded) this._rememberLayerOrderId(id);
    }
    for (const [id, state] of this.layerStates.entries()) {
      if (state?.loaded) this._rememberLayerOrderId(id);
    }
  }

  /** @returns {Set<string>} */
  _getGroupedChildIds() {
    /** @type {Set<string>} */
    const ids = new Set();
    for (const state of this.groupStates.values()) {
      for (const childId of state?.childIds || []) ids.add(childId);
    }
    return ids;
  }

  /** @param {string} mainId */
  _moveMainLayerToTop(mainId) {
    const testId = this.mainToTest.get(mainId) || mainId;
    const record = this.renderer?.layers.get(testId);
    if (!record || !this.map) return;
    for (const layerId of record.layerIds || []) {
      if (this.map.getLayer(layerId)) this.map.moveLayer(layerId);
    }
  }

  _applyRememberedOrderToMap() {
    if (!this.map || !this.renderer) return;
    this._ensureRememberedOrderCoverage();
    const groupedChildIds = this._getGroupedChildIds();
    for (const mainId of this._rememberedOrder) {
      const groupState = this.groupStates.get(mainId);
      if (groupState?.loaded) {
        for (const childId of groupState.childIds || []) {
          this._moveMainLayerToTop(childId);
        }
        continue;
      }
      if (groupedChildIds.has(mainId)) continue;
      if (this.layerStates.get(mainId)?.loaded) this._moveMainLayerToTop(mainId);
    }
  }

  /**
   * The load-order colour a map is drawn in, taken now (layer-palette.mjs), or null when it keeps
   * its own: rasters, terrain, statistics, data-driven and classed styles, an election's geography.
   * @param {string} mainId
   * @param {RuntimeLayer} layer
   * @param {MainConfig | null} mainConfig
   * @param {{ paletteKey?: string, ownColour?: boolean }} options
   * @returns {string | null}
   */
  loadOrderColour(mainId, layer, mainConfig, options) {
    if (options.ownColour || !LOAD_ORDER_PALETTE.length) return null;
    if (!takesLoadOrderColour(/** @type {import('../src/layer-palette.mjs').PaletteLayer} */ (layer), /** @type {{ isDataEntry?: boolean } | null} */ (mainConfig), layerTypes.behaviour.vectorTiles)) return null;
    return LOAD_ORDER_PALETTE[this.paletteSlots.take(mainId, options.paletteKey || mainId)] || null;
  }

  /** The maps a colour change applies to: a group's members, else the map. @param {string} mainId @returns {string[]} */
  colourTargets(mainId) {
    const group = this.groupStates?.get(mainId);
    return Array.isArray(group?.childIds) && group.childIds.length ? group.childIds : [mainId];
  }

  /** The colour a loaded map's lines are drawn in now, or ''. @param {string} mainId @returns {string} */
  getLayerColour(mainId) {
    const [first] = /** @type {[string]} */ (this.colourTargets(mainId));
    const record = this.renderer?.layers.get(this.mainToTest.get(first) || first);
    return record?.color || '';
  }

  /**
   * A visitor's colour for a loaded map (the loaded-layers panel), remembered with the layer's
   * preferences, so it comes back when the map is next put on.
   * @param {string} mainId
   * @param {string} colour  a #rrggbb colour
   */
  setLayerColour(mainId, colour) {
    for (const id of this.colourTargets(mainId)) {
      const testId = this.mainToTest.get(id) || id;
      this.renderer?.setLayerColorAndFill(testId, colour);
      this.renderer?.saveLayerPreferences(testId, { color: colour });
    }
    this.options.onChange?.(this);
  }

  /** The visitor's colour forgotten: the map goes back to its load-order colour, or its own.
   * @param {string} mainId */
  resetLayerColour(mainId) {
    for (const id of this.colourTargets(mainId)) {
      const testId = this.mainToTest.get(id) || id;
      this.renderer?.saveLayerPreferences(testId, { color: undefined });
      const slot = this.paletteSlots.slotOf(id);
      const own = this.renderer?.layers.get(testId)?.config?.style?.color;
      const colour = slot >= 0 ? LOAD_ORDER_PALETTE[slot] : own;
      if (colour) this.renderer?.setLayerColorAndFill(testId, colour);
    }
    this.options.onChange?.(this);
  }

  /**
   * @param {string} mainId
   * @param {unknown} opacity
   */
  setOpacity(mainId, opacity) {
    const testId = this.mainToTest.get(mainId) || mainId;
    this.renderer?.setOpacity(testId, opacity);
  }

  /**
   * @param {string} mainId
   * @param {unknown} opacity
   */
  setStrokeOpacity(mainId, opacity) {
    const state = this.layerStates.get(mainId);
    const testId = state?.testLayerId || this.mainToTest.get(mainId) || mainId;
    const record = this.renderer?.layers.get(testId);
    if (!record) return;
    const value = clamp01(opacity);
    // As before, a layer the renderer has but the adapter does not record throws here.
    /** @type {MainLayerState} */ (state)._strokeOpacity = value;
    const lineId = `${testId}-line`;
    if (this.map.getLayer(lineId)) {
      const property = record.config.geometryType === 'point' ? 'circle-opacity' : 'line-opacity';
      this.map.setPaintProperty(lineId, property, value);
    }
    // No onChange(): opacity is a live paint change and isn't part of URL/catalogue
    // state. Firing it here re-renders the Active Layers list, which collapses the
    // opacity panel and destroys the slider mid-drag (the "control disappears" bug).
  }

  /**
   * @param {string} mainId
   * @param {unknown} opacity
   */
  setFillOpacity(mainId, opacity) {
    const state = this.layerStates.get(mainId);
    const testId = state?.testLayerId || this.mainToTest.get(mainId) || mainId;
    const value = clamp01(opacity);
    // As before, an id the adapter does not record throws here.
    /** @type {MainLayerState} */ (state)._fillOpacity = value;
    const fillId = `${testId}-fill`;
    if (this.map.getLayer(fillId)) this.map.setPaintProperty(fillId, 'fill-opacity', value);
    // See setStrokeOpacity: no onChange() — avoids collapsing the opacity panel mid-drag.
  }

  /**
   * @param {string} mainId
   * @param {unknown} opacity
   */
  setRasterOpacity(mainId, opacity) {
    // Look up the state in either map (single layers vs groups) and guard against
    // a missing state/layer — otherwise this threw (unlike setStroke/FillOpacity,
    // which guard), leaving the raster's opacity un-applied.
    const state = this.layerStates.get(mainId) || this.groupStates?.get(mainId);
    const testId = state?.testLayerId || this.mainToTest.get(mainId) || mainId;
    const rasterId = `${testId}-raster`;
    if (!this.map.getLayer(rasterId)) return;
    const value = clamp01(opacity);
    if (state) state._rasterOpacity = value;
    this.map.setPaintProperty(rasterId, 'raster-opacity', value);
    // See setStrokeOpacity: no onChange() — avoids collapsing the opacity panel mid-drag.
  }

  /** @param {unknown} value */
  setTransparency(value) {
    const opacity = 1 - clamp01(Number(value) / 100);
    for (const id of this.layerStates.keys()) this.setStrokeOpacity(id, opacity);
  }

  /** @param {unknown} value */
  setFillTransparency(value) {
    const opacity = 1 - clamp01(Number(value) / 100);
    for (const id of this.layerStates.keys()) this.setFillOpacity(id, opacity);
  }

  /** @param {unknown} enabled */
  setLabelsEnabled(enabled) {
    for (const testId of this.mainToTest.values()) {
      this.renderer?.setLayerLabelsEnabled(testId, Boolean(enabled));
    }
  }

  /** @param {unknown} scale */
  setTextScale(scale) {
    for (const testId of this.mainToTest.values()) {
      this.renderer?.setLayerTextScale(testId, scale);
    }
  }

  /** A map in a comparison, with its parts (map-controller.js). @param {string} mainId @param {number} fade @param {boolean} behind */
  setCompared(mainId, fade, behind) {
    const parts = this.groupStates?.get(mainId)?.childIds;
    for (const id of parts?.length ? parts : [mainId]) this.renderer?.setCompared(this.mainToTest.get(id) || id, fade, behind);
  }

  /**
   * @param {string} mainId
   * @param {unknown} hidden
   */
  setLayerLabelsHidden(mainId, hidden) {
    const testId = this.mainToTest.get(mainId) || mainId;
    this.renderer?.setLayerLabelsEnabled(testId, !hidden);
  }

  /**
   * @param {string} mainId
   * @param {ElectionStyle} [style]
   */
  applyElectionStyle(mainId, style = {}) {
    const state = this.layerStates.get(mainId)
      || [...this.layerStates.values()].find((candidate) => candidate.testLayerId === mainId);
    const testId = state?.testLayerId || this.mainToTest.get(mainId) || mainId;
    const record = this.renderer?.layers.get(testId);
    if (!record) return;

    record._electionOriginalPaint ||= {};
    const fillId = `${testId}-fill`;
    const lineId = `${testId}-line`;
    if (this.map.getLayer(fillId)) {
      record._electionOriginalPaint.fillColor ??= this.map.getPaintProperty(fillId, 'fill-color');
      record._electionOriginalPaint.fillOpacity ??= this.map.getPaintProperty(fillId, 'fill-opacity');
      if (style.fillColorExpression !== undefined) {
        this.map.setPaintProperty(fillId, 'fill-color', style.fillColorExpression);
      }
      if (style.fillOpacityExpression !== undefined) {
        this.map.setPaintProperty(fillId, 'fill-opacity', style.fillOpacityExpression);
      } else if (style.fillOpacity !== undefined) {
        this.map.setPaintProperty(fillId, 'fill-opacity', clamp01(style.fillOpacity));
      }
    }
    if (this.map.getLayer(lineId)) {
      const property = record.config.geometryType === 'point' ? 'circle-color' : 'line-color';
      record._electionOriginalPaint.lineColor ??= this.map.getPaintProperty(lineId, property);
      record._electionOriginalPaint.lineOpacity ??= this.map.getPaintProperty(lineId, record.config.geometryType === 'point' ? 'circle-opacity' : 'line-opacity');
      record._electionOriginalPaint.lineWidth ??= this.map.getPaintProperty(lineId, record.config.geometryType === 'point' ? 'circle-radius' : 'line-width');
      this.map.setPaintProperty(lineId, property, style.lineColorExpression || style.fillColorExpression);
      if (style.lineOpacityExpression !== undefined) {
        this.map.setPaintProperty(lineId, record.config.geometryType === 'point' ? 'circle-opacity' : 'line-opacity', style.lineOpacityExpression);
      } else if (style.lineOpacity !== undefined) {
        this.map.setPaintProperty(lineId, record.config.geometryType === 'point' ? 'circle-opacity' : 'line-opacity', clamp01(style.lineOpacity));
      }
      if (style.lineWidth !== undefined && record.config.geometryType !== 'point') {
        this.map.setPaintProperty(lineId, 'line-width', style.lineWidth);
      }
    }
    if (Number.isFinite(Number(style.labelMinZoomOverride))) {
      record.config.test2LabelMinZoomOverride = Number(style.labelMinZoomOverride);
      this.renderer?.refreshDomLabels?.(testId);
    }
    if (style.hideLabels === true) {
      record._electionOriginalPaint.labelsEnabled ??= record.labelsEnabled;
      this.renderer?.setLayerLabelsEnabled(testId, false);
    }
    record.electionStyle = {
      mode: style.mode || 'winner'
    };
    this.options.onChange?.(this);
  }

  /**
   * Grey diagonal hatching over the features an election cannot fully show (results missing or
   * incomplete), drawn above the election fill and below the outlines. `options`: { matchInput,
   * keys, theme: 'light'|'dark' }; null removes it. The layer joins the record's layers, so it is
   * hidden, reordered and unloaded with them.
   * @param {string} mainId
   * @param {{ matchInput?: unknown, keys?: unknown[], theme?: string } | null} [options]
   * @returns {boolean}
   */
  setElectionHatch(mainId, options = null) {
    const state = this.layerStates.get(mainId)
      || [...this.layerStates.values()].find((candidate) => candidate.testLayerId === mainId);
    const testId = state?.testLayerId || this.mainToTest.get(mainId) || mainId;
    const record = this.renderer?.layers.get(testId);
    if (!record || !this.map) return false;
    const hatchId = `${testId}-election-hatch`;
    if (this.map.getLayer(hatchId)) this.map.removeLayer(hatchId);
    record.layerIds = (record.layerIds || []).filter((id) => id !== hatchId);
    const keys = [...new Set((options?.keys || []).map(String).filter(Boolean))];
    if (!keys.length || !options?.matchInput) return false;
    const fillId = `${testId}-fill`;
    const fill = this.map.getLayer(fillId);
    if (!fill) return false;
    const image = options.theme === 'dark' ? 'civgraph-election-hatch-dark' : 'civgraph-election-hatch-light';
    ensureHatchImage(this.map, image, options.theme === 'dark');
    const match = /** @type {FilterSpecification} */ (['match', /** @type {import('maplibre-gl').ExpressionSpecification} */ (options.matchInput), keys, true, false]);
    const existing = this.map.getFilter(fillId);
    /** @type {import('maplibre-gl').FillLayerSpecification} */
    const layer = {
      id: hatchId,
      type: 'fill',
      source: fill.source,
      filter: existing ? /** @type {FilterSpecification} */ (['all', existing, match]) : match,
      paint: { 'fill-pattern': image, 'fill-opacity': 0.9 },
      layout: { visibility: /** @type {'visible' | 'none'} */ (this.map.getLayoutProperty(fillId, 'visibility') || 'visible') }
    };
    if (fill.sourceLayer) layer['source-layer'] = fill.sourceLayer;
    const lineId = `${testId}-line`;
    this.map.addLayer(layer, this.map.getLayer(lineId) ? lineId : undefined);
    const fillIndex = record.layerIds.indexOf(fillId);
    record.layerIds.splice(fillIndex >= 0 ? fillIndex + 1 : record.layerIds.length, 0, hatchId);
    return true;
  }

  /**
   * Ties for most seats in stripes of the tied parties' colours (owner, 13 Dec 2026; the Elections
   * app's results map draws them so too): a fill layer over the election fill, below the outlines,
   * on the features `filter` matches, each in its `pattern`, the images made from `images`
   * (image name -> colours) by core's stripeImage. The tied areas' own fill is drawn clear
   * (map-style-methods.js). null removes it. Modelled on setElectionHatch: the layer joins the
   * record's layers, so it is hidden, reordered and unloaded with them.
   * @param {string} mainId
   * @param {{ filter: unknown, pattern: unknown, images: Map<string, string[]>, opacity?: number } | null} [options]
   * @returns {boolean}
   */
  setElectionTieStripes(mainId, options = null) {
    const state = this.layerStates.get(mainId)
      || [...this.layerStates.values()].find((candidate) => candidate.testLayerId === mainId);
    const testId = state?.testLayerId || this.mainToTest.get(mainId) || mainId;
    return this.drawStripes(testId, `${testId}-election-ties`, options);
  }

  /**
   * A layer of stripes over a layer's fill (setElectionTieStripes; a "Most common" map's ties).
   * @param {string} testId the runtime layer @param {string} stripesId the stripes' own layer
   * @param {{ filter: unknown, pattern: unknown, images: Map<string, string[]>, opacity?: number } | null} options
   * @returns {boolean}
   */
  drawStripes(testId, stripesId, options) {
    const record = this.renderer?.layers.get(testId);
    if (!record || !this.map) return false;
    if (this.map.getLayer(stripesId)) this.map.removeLayer(stripesId);
    record.layerIds = (record.layerIds || []).filter((id) => id !== stripesId);
    if (!options?.images?.size) return false;
    const fillId = `${testId}-fill`;
    const fill = this.map.getLayer(fillId);
    if (!fill) return false;
    // One image a tie, named by its parties and colours (a stable name), at the screen's pixel ratio.
    const ratio = Math.max(1, Math.round(globalThis.devicePixelRatio || 1));
    for (const [name, colours] of options.images) {
      if (this.map.hasImage(name)) continue;
      const img = stripeImage(colours, { stripe: 4 * ratio });
      this.map.addImage(name, { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data.buffer) }, { pixelRatio: ratio });
    }
    const existing = this.map.getFilter(fillId);
    const match = /** @type {FilterSpecification} */ (options.filter);
    /** @type {import('maplibre-gl').FillLayerSpecification} */
    const layer = {
      id: stripesId,
      type: 'fill',
      source: fill.source,
      filter: existing ? /** @type {FilterSpecification} */ (['all', existing, match]) : match,
      paint: { 'fill-pattern': /** @type {import('maplibre-gl').ExpressionSpecification} */ (options.pattern), 'fill-opacity': clamp01(options.opacity ?? 0.6) },
      layout: { visibility: /** @type {'visible' | 'none'} */ (this.map.getLayoutProperty(fillId, 'visibility') || 'visible') }
    };
    if (fill.sourceLayer) layer['source-layer'] = fill.sourceLayer;
    const lineId = `${testId}-line`;
    this.map.addLayer(layer, this.map.getLayer(lineId) ? lineId : undefined);
    const fillIndex = record.layerIds.indexOf(fillId);
    record.layerIds.splice(fillIndex >= 0 ? fillIndex + 1 : record.layerIds.length, 0, stripesId);
    return true;
  }

  /** @param {string} mainId */
  clearElectionStyle(mainId) {
    const state = this.layerStates.get(mainId)
      || [...this.layerStates.values()].find((candidate) => candidate.testLayerId === mainId);
    const testId = state?.testLayerId || this.mainToTest.get(mainId) || mainId;
    const record = this.renderer?.layers.get(testId);
    if (record && this.map?.getLayer(`${testId}-election-hatch`)) this.setElectionHatch(mainId, null);
    if (record && this.map?.getLayer(`${testId}-election-ties`)) this.setElectionTieStripes(mainId, null);
    if (!record?._electionOriginalPaint) return;
    const fillId = `${testId}-fill`;
    const lineId = `${testId}-line`;
    if (this.map.getLayer(fillId)) {
      if (record._electionOriginalPaint.fillColor !== undefined) {
        this.map.setPaintProperty(fillId, 'fill-color', record._electionOriginalPaint.fillColor);
      }
      if (record._electionOriginalPaint.fillOpacity !== undefined) {
        this.map.setPaintProperty(fillId, 'fill-opacity', record._electionOriginalPaint.fillOpacity);
      }
    }
    if (this.map.getLayer(lineId)) {
      const property = record.config.geometryType === 'point' ? 'circle-color' : 'line-color';
      if (record._electionOriginalPaint.lineColor !== undefined) {
        this.map.setPaintProperty(lineId, property, record._electionOriginalPaint.lineColor);
      }
      if (record._electionOriginalPaint.lineOpacity !== undefined) {
        this.map.setPaintProperty(lineId, record.config.geometryType === 'point' ? 'circle-opacity' : 'line-opacity', record._electionOriginalPaint.lineOpacity);
      }
      if (record._electionOriginalPaint.lineWidth !== undefined && record.config.geometryType !== 'point') {
        this.map.setPaintProperty(lineId, 'line-width', record._electionOriginalPaint.lineWidth);
      }
    }
    if (record._electionOriginalPaint.labelsEnabled !== undefined) {
      this.renderer?.setLayerLabelsEnabled(testId, Boolean(record._electionOriginalPaint.labelsEnabled));
    }
    delete record.config.test2LabelMinZoomOverride;
    this.renderer?.refreshDomLabels?.(testId);
    delete record._electionOriginalPaint;
    delete record.electionStyle;
    this.options.onChange?.(this);
  }

  /** @param {unknown} id */
  setBaseMap(id) {
    const basemap = this.renderer?.basemap;
    if (!this.map || !basemap) return;
    const chosen = resolveBaseMapId(id);
    const style = CHOOSABLE_STYLE_BASE_MAPS[chosen];
    if (style) {
      void basemap.useStyle(style);
      return;
    }
    const provider = CHOOSABLE_BASE_MAPS[chosen];
    if (!provider) {
      void basemap.useThemeDefault(pageTheme());
      return;
    }
    void basemap.useRaster({ id: chosen, label: chosen, tiles: provider.tiles, attribution: provider.attribution });
  }

  /**
   * The default base map (light in either theme, owner 27 Nov 2026), when the reader has not
   * chosen one (controls.js syncBasemapToTheme).
   * @param {'light' | 'dark'} theme
   * @returns {Promise<unknown>}
   */
  useThemeBaseMap(theme) {
    const basemap = this.renderer?.basemap;
    if (!this.map || !basemap) return Promise.resolve(null);
    return basemap.useThemeDefault(theme);
  }

  toggleOverlay() {
    const [overlayId, enabled = true] = arguments;
    if (enabled) return this.showOverlay(overlayId);
    return this.hideOverlay(overlayId);
  }

  /**
   * @param {string} overlayId
   * @returns {boolean}
   */
  showOverlay(overlayId) {
    if (!this.map || !overlayId) return false;
    if (this.overlayLayers.has(overlayId)) {
      const overlay = /** @type {{ sourceId: string, layerId: string, visible: boolean }} */ (this.overlayLayers.get(overlayId));
      const layerId = overlay.layerId;
      if (this.map.getLayer(layerId)) this.map.setLayoutProperty(layerId, 'visibility', 'visible');
      overlay.visible = true;
      return true;
    }
    const config = overlayConfig(overlayId);
    if (!config) return false;
    const sourceId = `test2-overlay-${overlayId}-source`;
    const layerId = `test2-overlay-${overlayId}`;
    if (!this.map.getSource(sourceId)) {
      this.map.addSource(sourceId, {
        type: 'raster',
        tiles: config.tiles,
        tileSize: 256,
        attribution: config.attribution,
        maxzoom: config.maxzoom
      });
    }
    if (!this.map.getLayer(layerId)) {
      this.map.addLayer({
        id: layerId,
        type: 'raster',
        source: sourceId,
        paint: { 'raster-opacity': 0.82 }
      });
    }
    this.overlayLayers.set(overlayId, { sourceId, layerId, visible: true });
    this.options.onChange?.(this);
    return true;
  }

  /**
   * @param {string} overlayId
   * @returns {boolean}
   */
  hideOverlay(overlayId) {
    const overlay = this.overlayLayers.get(overlayId);
    if (!this.map || !overlay) return false;
    if (this.map.getLayer(overlay.layerId)) this.map.setLayoutProperty(overlay.layerId, 'visibility', 'none');
    overlay.visible = false;
    this.options.onChange?.(this);
    return true;
  }


  /**
   * Boundary changes between two editions of a series (data/timeline-changes/, built by
   * scripts/build/timeline-changes.py), drawn whenever the timeline steps.
   *
   *   change areas    translucent fill in the accent colour, thin outline
   *   new lines       solid accent lines (lines in the edition now shown, not in the other)
   *   gone lines      a faint dashed ghost
   *   renamed units   a light accent outline, no fill: the land did not change hands
   *   markers         a circle at each change's label point, never smaller than
   *                   TIMELINE_CHANGE_MARKER_MIN_PX, so a change of a few townlands is still
   *                   visible at island zoom; it fades as the areas themselves become legible
   *
   * `geojson` holds the pair files' features; `options.reversed` is set when stepping
   * backwards. A line new at the step is drawn as new either way: the key and the list say what
   * happened at that date, not what the slider undid (Phelim Birch, 26 Nov 2026). `options.points`
   * is the change list's label points ({ id, lng, lat }).
   * @param {{ features?: unknown } | null | undefined} geojson
   * @param {{ reversed?: boolean, points?: unknown, key?: string }} [options]
   * @returns {boolean}
   */
  setTimelineChanges(geojson, options = {}) {
    if (!this.map) return false;
    const reversed = options.reversed === true;
    /** @type {Array<import('geojson').Feature<import('geojson').Geometry, Record<string, unknown> | null>>} */
    const features = Array.isArray(geojson?.features) ? geojson.features : [];
    const shown = features.map((feature) => {
      const role = feature?.properties?.['role'];
      const drawn = role === 'added' ? 'new' : role === 'removed' ? 'gone' : role === 'renamed' ? 'renamed' : 'area';
      return { ...feature, properties: { ...(feature.properties || {}), drawn } };
    });
    const points = /** @type {Array<{ id?: unknown, lng: number, lat: number }>} */ (Array.isArray(options.points) ? options.points : [])
      .filter((point) => Number.isFinite(point?.lng) && Number.isFinite(point?.lat))
      .map((point) => ({
        type: 'Feature',
        properties: { changeId: point.id, drawn: 'marker' },
        geometry: { type: 'Point', coordinates: [point.lng, point.lat] }
      }));
    // Each change file's features are GeoJSON features; the markers are made as Points above.
    const data = /** @type {import('geojson').FeatureCollection} */ ({ type: 'FeatureCollection', features: shown });
    const markerData = /** @type {import('geojson').FeatureCollection} */ ({ type: 'FeatureCollection', features: points });
    const accent = TIMELINE_CHANGE_ACCENT;
    const { sourceId, markerSourceId, fillId, outlineId, newLineId, goneLineId, renamedId, markerId } = TIMELINE_CHANGE_LAYERS;
    if (this.map.getSource(sourceId)) /** @type {GeoJSONSource} */ (this.map.getSource(sourceId)).setData(data);
    else this.map.addSource(sourceId, { type: 'geojson', data });
    if (this.map.getSource(markerSourceId)) /** @type {GeoJSONSource} */ (this.map.getSource(markerSourceId)).setData(markerData);
    else this.map.addSource(markerSourceId, { type: 'geojson', data: markerData });
    const ensure = (/** @type {import('maplibre-gl').LayerSpecification} */ spec) => {
      if (!this.map.getLayer(spec.id)) this.map.addLayer(spec);
      // Above every boundary layer, including one loaded since the last step.
      this.map.moveLayer(spec.id);
    };
    ensure({
      id: fillId, type: 'fill', source: sourceId, filter: ['==', ['get', 'drawn'], 'area'],
      paint: { 'fill-color': accent, 'fill-opacity': 0.3, 'fill-antialias': false }
    });
    ensure({
      id: outlineId, type: 'line', source: sourceId, filter: ['==', ['get', 'drawn'], 'area'],
      paint: { 'line-color': accent, 'line-opacity': 0.7, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 12, 1.4] }
    });
    ensure({
      id: renamedId, type: 'line', source: sourceId, filter: ['==', ['get', 'drawn'], 'renamed'],
      layout: { 'line-join': 'round' },
      paint: { 'line-color': accent, 'line-opacity': 0.55, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.2, 12, 2.2] }
    });
    ensure({
      id: goneLineId, type: 'line', source: sourceId, filter: ['==', ['get', 'drawn'], 'gone'],
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: {
        'line-color': TIMELINE_CHANGE_GHOST,
        'line-opacity': 0.75,
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1, 12, 1.8],
        'line-dasharray': [2, 2]
      }
    });
    ensure({
      id: newLineId, type: 'line', source: sourceId, filter: ['==', ['get', 'drawn'], 'new'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': accent, 'line-opacity': 0.95, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 2, 12, 3.5] }
    });
    ensure({
      id: markerId, type: 'circle', source: markerSourceId,
      paint: {
        'circle-color': accent,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, TIMELINE_CHANGE_MARKER_MIN_PX, 10, TIMELINE_CHANGE_MARKER_MIN_PX + 3],
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 11.5, 0],
        'circle-stroke-color': MAP_COLOURS.circleStroke,
        'circle-stroke-width': 2,
        'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 9, 1, 11.5, 0]
      }
    });
    this.installTimelineChangeHandlers();
    this.timelineChanges = {
      key: options.key || null,
      reversed,
      markers: points.length,
      areas: shown.filter((feature) => feature.properties.drawn === 'area').length,
      newLines: shown.filter((feature) => feature.properties.drawn === 'new').length,
      goneLines: shown.filter((feature) => feature.properties.drawn === 'gone').length,
      renamed: shown.filter((feature) => feature.properties.drawn === 'renamed').length
    };
    return true;
  }

  /** A click on a change marker zooms to that change instead of selecting the boundary under it. */
  installTimelineChangeHandlers() {
    if (this._timelineChangeHandlersInstalled || !this.map) return;
    this._timelineChangeHandlersInstalled = true;
    const { markerId } = TIMELINE_CHANGE_LAYERS;
    this.map.on('click', markerId, (/** @type {import('maplibre-gl').MapLayerMouseEvent} */ event) => {
      if (this.map.getZoom() >= 11.5) return;
      const id = event?.features?.[0]?.properties?.['changeId'];
      if (id) this.options.onTimelineChangeClick?.(id);
    });
    this.map.on('mouseenter', markerId, () => {
      if (this.map.getZoom() < 11.5 && this.map?.getCanvas?.()) this.map.getCanvas().style.cursor = 'pointer';
    });
    this.map.on('mouseleave', markerId, () => { if (this.map?.getCanvas?.()) this.map.getCanvas().style.cursor = ''; });
  }

  /**
   * @param {MapMouseEvent | null | undefined} event
   * @returns {boolean}
   */
  isTimelineChangeEventAtPoint(event) {
    if (!this.map || !this.timelineChanges?.markers || !event?.point) return false;
    const { markerId } = TIMELINE_CHANGE_LAYERS;
    if (!this.map.getLayer(markerId)) return false;
    // Markers are drawn only at low zoom; a transparent one must not swallow clicks.
    if (this.map.getZoom() >= 11.5) return false;
    return this.map.queryRenderedFeatures(event.point, { layers: [markerId] }).length > 0;
  }

  clearTimelineChanges() {
    if (!this.map) return false;
    /** @type {import('geojson').FeatureCollection} */
    const empty = { type: 'FeatureCollection', features: [] };
    const { sourceId, markerSourceId } = TIMELINE_CHANGE_LAYERS;
    /** @type {GeoJSONSource | undefined} */ (this.map.getSource(sourceId))?.setData(empty);
    /** @type {GeoJSONSource | undefined} */ (this.map.getSource(markerSourceId))?.setData(empty);
    this.timelineChanges = null;
    return true;
  }

  /** What the change highlight currently holds (null when nothing is drawn), for tests. */
  getTimelineChangesState() {
    return this.timelineChanges ? { ...this.timelineChanges } : null;
  }

  /**
   * Two editions of one series switched on together used to be drawn identically. The older
   * one is now grey and dashed (role 'older'); null restores the layer's own style.
   * @param {string} mainId
   * @param {string | null | undefined} role
   */
  setEditionRole(mainId, role) {
    if (!this.map) return;
    const group = this.groupStates?.get(mainId);
    const ids = Array.isArray(group?.childIds) && group.childIds.length ? group.childIds : [mainId];
    for (const id of ids) {
      const state = this.layerStates.get(id);
      const testId = state?.testLayerId || this.mainToTest.get(id) || id;
      const record = this.renderer?.layers.get(testId);
      if (!record || record.config?.geometryType === 'point') continue;
      const lineId = `${testId}-line`;
      const fillId = `${testId}-fill`;
      if (!this.map.getLayer(lineId)) continue;
      if (role === 'older') {
        if (record._editionOriginalPaint) continue;
        record._editionOriginalPaint = {
          lineColor: this.map.getPaintProperty(lineId, 'line-color'),
          lineDash: this.map.getPaintProperty(lineId, 'line-dasharray'),
          lineWidth: this.map.getPaintProperty(lineId, 'line-width'),
          fillOpacity: this.map.getLayer(fillId) ? this.map.getPaintProperty(fillId, 'fill-opacity') : undefined
        };
        this.map.setPaintProperty(lineId, 'line-color', TIMELINE_OLDER_EDITION_COLOUR);
        // Its dotted approximate stretches go grey with it, so the newer edition's dots stand out.
        if (this.map.getLayer(`${testId}-approx`)) this.map.setPaintProperty(`${testId}-approx`, 'line-color', TIMELINE_OLDER_EDITION_COLOUR);
        this.map.setPaintProperty(lineId, 'line-dasharray', [3, 2]);
        // Thinner than the newer edition, so where the two agree the newer line still shows
        // either side of the dashes whichever is drawn on top.
        this.map.setPaintProperty(lineId, 'line-width', ['interpolate', ['linear'], ['zoom'], 5, 0.8, 12, 1.6]);
        if (this.map.getLayer(fillId)) this.map.setPaintProperty(fillId, 'fill-opacity', 0);
        record.editionRole = 'older';
      } else if (record._editionOriginalPaint) {
        const original = record._editionOriginalPaint;
        this.map.setPaintProperty(lineId, 'line-color', original.lineColor);
        if (this.map.getLayer(`${testId}-approx`)) this.map.setPaintProperty(`${testId}-approx`, 'line-color', original.lineColor);
        this.map.setPaintProperty(lineId, 'line-dasharray', original.lineDash ?? null);
        if (original.lineWidth !== undefined) this.map.setPaintProperty(lineId, 'line-width', original.lineWidth);
        if (this.map.getLayer(fillId) && original.fillOpacity !== undefined) this.map.setPaintProperty(fillId, 'fill-opacity', original.fillOpacity);
        delete record._editionOriginalPaint;
        delete record.editionRole;
      }
    }
  }

  /** @param {{ clearSelection?: boolean }} [options] */
  clearTransientHighlight(options = {}) {
    this.renderer?.clearHover?.();
    if (options.clearSelection === false || !this.renderer?.selected) return;
    const selected = this.renderer.selected;
    this.renderer.clearFeatureState?.(selected, 'selected');
    this.renderer.setDomLabelSelected?.(selected.layerId, selected.id, false);
    this.renderer.selected = null;
    this.renderer.notifyChange?.();
  }
  /** Whether a loaded map is drawn in 3D. @param {string} mainId @returns {boolean} */
  is3dLayer(mainId) {
    return Boolean(this.renderer?.is3dLayer(this.mainToTest.get(mainId) || mainId));
  }

  /** The tilt for a map just added without moving to it. @param {string} mainId */
  tiltInPlace(mainId) {
    this.renderer?.tiltInPlace(this.mainToTest.get(mainId) || mainId);
  }

  /** @param {string} mainId */
  fitToLayer(mainId) {
    const testId = this.mainToTest.get(mainId) || mainId;
    this.renderer?.fitToLayer(testId);
  }

  /** @param {string[]} [mainIds] */
  fitToLayers(mainIds = []) {
    const bounds = mainIds.reduce((/** @type {LngLatPairBounds | null} */ acc, mainId) => {
      const state = this.layerStates.get(mainId);
      const normalized = normalizeBounds(state?.config?.bounds);
      if (!normalized) return acc;
      return mergeBounds(acc, normalized);
    }, null);
    // As [west, south, east, north]: fitToBounds reads a pair of pairs as [lat, lng] and would swap them.
    if (bounds) this.fitToBounds([bounds[0][0], bounds[0][1], bounds[1][0], bounds[1][1]], { smooth: false });
  }

  /**
   * @param {unknown} bounds
   * @param {{ smooth?: boolean } | null} [options]
   */
  fitToBounds(bounds, options = {}) {
    const normalized = normalizeBounds(bounds);
    if (!normalized || !this.map) return;
    if (this.renderer?.flattenAfter3d?.(normalized, { mapLibre: true })) return;
    this.map.fitBounds(normalized, withReducedMotion({ padding: this.renderer?.fitPadding?.() ?? 36, duration: options?.smooth === false ? 0 : 400, maxZoom: 14 }));
  }

  /**
   * Resolve once the map has actually finished drawing what was just asked of it.
   *
   * loadLayer() resolves as soon as the source and layer are added to the style -- tens of
   * milliseconds -- long before a single tile has arrived. That is the right contract for
   * callers, but it is the wrong thing to hang a spinner on: tied to it, the catalogue
   * spinner vanished about 30ms after the click while the layer was still loading, which
   * is indistinguishable from having no spinner at all.
   *
   * A single 'idle' is not enough either. MapLibre reports idle whenever it is not moving
   * and has no outstanding tiles, so the tick right after addLayer -- before any tile
   * request has been issued -- often qualifies. This therefore waits for idle AND for
   * areTilesLoaded(), and keeps waiting through further idles until both hold.
   *
   * The timeout is a guarantee rather than an optimisation: a stalled tile request must
   * never leave a spinner turning forever, so this resolves regardless at the deadline.
   *
   * T0-05: it resolves with WHICH of those two happened, and that distinction is the
   * whole point. Before, both paths resolved undefined, so the catalogue asked
   * isLayerLoaded() instead -- which reports style membership, not tiles. A layer whose
   * tiles never arrived is still in the style, so a twenty-second stall was announced to
   * the user as "loaded" over a blank map. Returning the outcome is what lets the caller
   * tell "the tiles are drawn" from "we stopped waiting".
   *
   *   'settled'     -- idle with areTilesLoaded() true. The tiles are drawn.
   *   'timeout'     -- the deadline passed first. Say so; do not claim success.
   *   'unavailable' -- no map to observe. Distinct from success on purpose: a caller
   *                    must not read "could not tell" as "worked".
   */
  /**
   * @param {{ timeoutMs?: number }} [options]
   * @returns {Promise<import('./settle.js').SettleOutcome>}
   */
  waitUntilSettled({ timeoutMs = 20000 } = {}) {
    return waitForMapSettle(this.map, { timeoutMs });
  }

  invalidateSize() {
    if (!this.map) return;
    this.applyMobileTouchContract();
    if (this.resizeFrame) return;
    this.resizeFrame = requestAnimationFrame(() => {
      this.resizeFrame = 0;
      this.applyMobileTouchContract();
      const nextSize = this.readMapContainerSize();
      if (!this.shouldResizeMap(nextSize)) return;
      this.lastResizeSize = nextSize;
      this.map.resize();
    });
  }

  /** @returns {{ width: number, height: number } | null} */
  readMapContainerSize() {
    const container = this.map?.getContainer?.();
    const rect = container?.getBoundingClientRect?.();
    if (!rect) return null;
    return {
      width: Math.round(rect.width * 10) / 10,
      height: Math.round(rect.height * 10) / 10
    };
  }

  /**
   * @param {{ width: number, height: number } | null} nextSize
   * @returns {boolean}
   */
  shouldResizeMap(nextSize) {
    if (!nextSize || nextSize.width <= 0 || nextSize.height <= 0) return false;
    const previous = this.lastResizeSize;
    if (!previous) return true;
    const sizeChanged = Math.abs(nextSize.width - previous.width) > 1 || Math.abs(nextSize.height - previous.height) > 1;
    if (sizeChanged) return true;
    const canvasRect = this.map?.getCanvas?.()?.getBoundingClientRect?.();
    if (!canvasRect) return false;
    return Math.abs(canvasRect.width - nextSize.width) > 1 || Math.abs(canvasRect.height - nextSize.height) > 1;
  }

  /**
   * @param {string} mainId
   * @param {string | number | null | undefined} featureId
   * @param {{ properties?: Record<string, unknown> }} [options]
   * @returns {boolean}
   */
  highlightFeature(mainId, featureId, options = {}) {
    const testId = this.mainToTest.get(mainId) || mainId;
    return this.renderer?.selectFeatureById(testId, featureId, options.properties || {}) || false;
  }

  /** @returns {Promise<void>} */
  waitForMapRender(timeout = 700) {
    if (!this.map) return Promise.resolve();
    return new Promise((/** @type {(value?: void) => void} */ resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, timeout);
      this.map.once?.('idle', finish);
      this.map.triggerRepaint?.();
    });
  }

  /**
   * @param {MainConfig} mapConfig
   * @param {unknown} featureId
   * @param {string | null | undefined} featureName
   * @param {unknown} bbox
   * @param {{ isolate?: boolean, resolveBounds?: ((layer: unknown) => unknown) | null, smooth?: boolean }} [options]
   */
  async loadSingleFeature(mapConfig, featureId, featureName, bbox, options = {}) {
    const mainId = mapConfig?.id;
    if (options.isolate && mainId) {
      const existingState = this.layerStates.get(mainId);
      if (existingState?.baseLoaded === true && !existingState?.isPartial) {
        this.unloadLayer(mainId);
      }
    }
    const alreadyFull = mainId ? this.layerStates.get(mainId)?.baseLoaded === true && !this.layerStates.get(mainId)?.isPartial : false;
    // As before, a load cancelled midway (null) throws below.
    let state = /** @type {MainLayerState} */ (this.layerStates.get(mainId));
    if (!state || !this.renderer?.layers.has(state.testLayerId)) {
      state = /** @type {MainLayerState} */ (await this.loadLayer(mapConfig, { fit: false, partial: true }));
    }
    this.ensurePartialFeatureState(state);
    // A retired id (an area joined into another, or renamed) is read as the id it became, and the
    // link's name, as old as its id, gives way to the area's own.
    const requestedId = currentFeatureId(this.renderer?.layers.get(state.testLayerId)?.config, featureId);
    if (requestedId !== normalizeFeatureId(featureId)) {
      featureId = requestedId;
      featureName = null;
    }
    const properties = { name: featureName || featureId };
    let existing = this.findRenderedFeature(mainId, requestedId, featureName);
    const id = requestedId || normalizeFeatureId(existing?.id) || normalizeFeatureId(featureName);
    if (existing?.properties) Object.assign(properties, existing.properties);
    if (!alreadyFull) {
      state.isPartial = true;
      state.baseLoaded = false;
      state.loadedIndices.add(id);
      state.featureNames.set(id, featureName || existing?.featureName || `Feature ${featureId}`);
      state.featureVisibility.set(id, true);
      state.featureProperties.set(id, properties);
      if (existing?.geometry) state.featureGeometry.set(id, existing.geometry);
      this.applyPartialFeatureFilter(mainId);
    }
    // No box given (a shared link, a search result from the names index): ask the caller where
    // the feature is (options.resolveBounds, from the spatial and feature indexes), and failing
    // that show the whole layer, so the feature is at least on screen (QA 2026-11-11, H2).
    let frame = bbox;
    let smooth = true;
    if (!frame && typeof options.resolveBounds === 'function') {
      const layerConfig = this.renderer?.layers.get(state.testLayerId)?.config || state.config || null;
      try {
        frame = await options.resolveBounds(layerConfig);
      } catch {
        frame = null;
      }
      frame ||= state.config?.bounds || layerConfig?.bounds || null;
      smooth = options.smooth !== false;
    }
    if (frame) {
      this.fitToBounds(frame, { smooth });
      await this.waitForMapRender();
    }
    if (!existing) {
      existing = this.findRenderedFeature(mainId, id, featureName);
      if (existing?.properties) Object.assign(properties, existing.properties);
      if (existing?.geometry) state.featureGeometry.set(id, existing.geometry);
      state.featureProperties.set(id, properties);
      if (!featureName && existing?.featureName && state.featureNames.has(id)) state.featureNames.set(id, existing.featureName);
    }
    // The feature found on the map, by its own id: a search result may name it by another (its
    // spatial-index id, a ward's WARD93_ID), which the map's feature state does not know.
    this.highlightFeature(mainId, /** @type {string | number | null | undefined} */ (existing?.id) ?? id, { properties });
    return {
      state,
      feature: {
        id,
        mapId: mainId,
        name: featureName || existing?.featureName || properties.name,
        featureName: featureName || existing?.featureName || properties.name,
        properties,
        geometry: existing?.geometry || state.featureGeometry.get(id) || null
      }
    };
  }

  /**
   * @param {string} mapId
   * @param {unknown} featureId
   */
  togglePartialFeature(mapId, featureId) {
    const state = this.layerStates.get(mapId);
    const id = normalizeFeatureId(featureId);
    if (!state?.featureVisibility?.has(id)) return;
    state.featureVisibility.set(id, state.featureVisibility.get(id) === false);
    this.applyPartialFeatureFilter(mapId);
    this.options.onChange?.(this);
  }

  /**
   * @param {string} mapId
   * @param {unknown} featureId
   */
  unloadPartialFeature(mapId, featureId) {
    const state = this.layerStates.get(mapId);
    const id = normalizeFeatureId(featureId);
    if (!state?.loadedIndices?.has(id)) return;
    state.loadedIndices.delete(id);
    state.featureNames?.delete(id);
    state.featureVisibility?.delete(id);
    state.featureProperties?.delete(id);
    state.featureGeometry?.delete(id);
    if (this.renderer?.selected?.layerId === state.testLayerId && normalizeFeatureId(this.renderer.selected.id) === id) {
      this.renderer.clearFeatureState?.(this.renderer.selected, 'selected');
      this.renderer.setDomLabelSelected?.(state.testLayerId, id, false);
      this.renderer.selected = null;
    }
    if (state.loadedIndices.size === 0 && state.isPartial && !state.baseLoaded) {
      this.unloadLayer(mapId);
      return;
    }
    this.applyPartialFeatureFilter(mapId);
    this.options.onChange?.(this);
  }

  /**
   * @param {string} mapId
   * @param {unknown} featureId
   * @returns {boolean}
   */
  isFeatureLoaded(mapId, featureId) {
    const state = this.layerStates.get(mapId);
    if (!state) return false;
    if (state.baseLoaded && !state.isPartial) return true;
    return state.loadedIndices?.has(normalizeFeatureId(featureId)) || false;
  }

  /**
   * @param {string} mapId
   * @param {unknown} featureId
   * @returns {boolean}
   */
  isFeatureVisible(mapId, featureId) {
    const state = this.layerStates.get(mapId);
    if (!state) return false;
    if (state.baseLoaded && !state.isPartial) return this.isLayerVisible(mapId);
    const id = normalizeFeatureId(featureId);
    return Boolean(state.loadedIndices?.has(id) && state.featureVisibility?.get(id) !== false && state.visible);
  }

  /** @param {string} mapId */
  isPartialLayer(mapId) {
    return !!this.layerStates.get(mapId)?.isPartial;
  }

  /**
   * @param {string} mapId
   * @returns {unknown[]}
   */
  getPartialFeatureNames(mapId) {
    const state = this.layerStates.get(mapId);
    if (!state?.loadedIndices) return [];
    return [...state.loadedIndices].map((id) => state.featureNames?.get(id) || state.featureProperties?.get(id)?.['name'] || `Feature ${id}`);
  }

  /** @param {string} mapId */
  getPartialFeatureItems(mapId) {
    const state = this.layerStates.get(mapId);
    if (!state?.loadedIndices) return [];
    return [...state.loadedIndices].map((id) => ({
      index: id,
      name: state.featureNames?.get(id) || state.featureProperties?.get(id)?.['name'] || `Feature ${id}`,
      visible: state.featureVisibility?.get(id) !== false && state.visible !== false
    }));
  }

  /**
   * @param {unknown} lat
   * @param {unknown} lon
   * @param {number} [radius]
   */
  findFeaturesAtPoint(lat, lon, radius = 8) {
    return this.queryFeaturesAtLngLat(lat, lon, radius);
  }

  /** @returns {AdapterFeature[]} */
  getLoadedFeatures(limit = 500) {
    /** @type {AdapterFeature[]} */
    const features = [];
    /** @type {Set<string>} */
    const seen = new Set();
    for (const [mainId, state] of this.layerStates) {
      if (!state.visible) continue;
      const record = this.renderer?.layers.get(state.testLayerId);
      const queryLayers = this.getQueryableLayerIds(record);
      if (!queryLayers.length) continue;
      const rendered = this.map.queryRenderedFeatures({ layers: queryLayers });
      for (const feature of rendered) {
        const normalized = this.normalizeRenderedFeature(feature, mainId, state, record);
        const key = featureDedupeKey(normalized);
        if (seen.has(key)) continue;
        seen.add(key);
        features.push(normalized);
        if (features.length >= limit) return features;
      }
    }
    return features;
  }

  /**
   * Every feature of the visible layers under the point last clicked, one per feature, for the
   * feature details' "Features here" list. Each entry can be passed to selectFeatureAtClick.
   */
  featuresAtLastClick(radius = 4) {
    const point = this.lastClickPoint;
    // Only for a selection made by that click (or from this list), not one made from search later.
    if (!this.map || !point || Date.now() - (this.lastClickAt || 0) > 15000) return [];
    /** @type {Array<{ key: string, mapId: string, layerName: string, featureName: unknown, layer: ControllerLayer | undefined, raw: FeatureLike }>} */
    const out = [];
    /** @type {Set<string>} */
    const seen = new Set();
    for (const [mainId, state] of this.layerStates) {
      if (!state.visible) continue;
      const record = this.renderer?.layers.get(state.testLayerId);
      const layers = this.getQueryableLayerIds(record);
      if (!layers.length) continue;
      const rendered = this.map.queryRenderedFeatures(
        [[point.x - radius, point.y - radius], [point.x + radius, point.y + radius]], { layers });
      for (const raw of rendered) {
        const feature = this.normalizeRenderedFeature(raw, mainId, state, record);
        const key = `${feature.mapId}|${featureDedupeKey(feature)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, mapId: feature.mapId, layerName: feature.layerName, featureName: feature.featureName || feature.name || 'Unnamed feature', layer: record?.config, raw });
      }
    }
    return out;
  }

  /**
   * Show one of featuresAtLastClick's entries in the feature details, as a click on it would.
   * @param {{ layer?: ControllerLayer | undefined, raw?: FeatureLike | undefined } | null | undefined} entry
   * @returns {boolean}
   */
  selectFeatureAtClick(entry) {
    if (!entry?.layer || !entry.raw) return false;
    this.lastClickAt = Date.now();
    return this.renderer?.selectFeature(entry.layer, entry.raw) || false;
  }

  /**
   * @param {unknown} lat
   * @param {unknown} lon
   * @param {number} [radius]
   * @returns {AdapterFeature[]}
   */
  queryFeaturesAtLngLat(lat, lon, radius = 8) {
    if (!this.map) return [];
    const point = this.map.project([Number(lon), Number(lat)]);
    /** @type {string[]} */
    const layers = [];
    for (const state of this.layerStates.values()) {
      if (!state.visible) continue;
      const record = this.renderer?.layers.get(state.testLayerId);
      layers.push(...this.getQueryableLayerIds(record));
    }
    if (!layers.length) return [];
    const features = this.map.queryRenderedFeatures(
      [[point.x - radius, point.y - radius], [point.x + radius, point.y + radius]],
      { layers }
    );
    /** @type {Set<string>} */
    const seen = new Set();
    return features.map((feature) => {
      const layerId = feature.layer?.id?.replace(/-(fill|line|label|raster)$/, '');
      const mainId = this.testToMain.get(layerId) || layerId;
      const state = this.layerStates.get(mainId);
      return this.normalizeRenderedFeature(feature, mainId, state, this.renderer?.layers.get(/** @type {string} */ (state?.testLayerId)));
    }).filter((feature) => {
      const key = featureDedupeKey(feature);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  /**
   * @param {unknown} lat
   * @param {unknown} lon
   * @param {string | null | undefined} name
   */
  addAddressMarker(lat, lon, name) {
    this.removeAddressMarker();
    if (!this.map) return;
    this.addressMarker = new maplibregl.Marker({ color: MAP_COLOURS.addressMarker })
      .setLngLat([Number(lon), Number(lat)])
      .setPopup(new maplibregl.Popup().setHTML(`<strong>${escapeHtml(name || 'Selected location')}</strong>`))
      .addTo(this.map);
    this.addressMarker.togglePopup();
    this.map.flyTo(withReducedMotion({ center: [Number(lon), Number(lat)], zoom: 14, essential: true }));
  }

  removeAddressMarker() {
    this.addressMarker?.remove();
    this.addressMarker = null;
  }

  /**
   * @param {string} mainId
   * @returns {RuntimeLayer | null}
   */
  resolveLayer(mainId) {
    const directLayer = this.metadataService.getLayer(mainId);
    if (directLayer?.loadable) return directLayer;
    const layers = this.metadataService.layers || [];
    return layers.find((layer) => layer.sourceMapId === mainId && layer.loadable)
      || layers.find((layer) => layer.migration?.sourceMapId === mainId && layer.loadable)
      || layers.find((layer) => layer.parentId === mainId && layer.loadable)
      || this.resolveCensusOverlayLayer(mainId)
      || directLayer
      || null;
  }

  /**
   * A census statistic (data/database/data-entries.json) has no layer of its own in the map
   * index: it is drawn as its geography's tiles under its own id, so it can sit on the map
   * beside the plain boundaries and come off without taking them with it.
   * @this {Test2MapLibreMainAdapter & AdapterCaches}
   * @param {string} mainId
   * @returns {RuntimeLayer | null | undefined}
   */
  resolveCensusOverlayLayer(mainId) {
    // getDataEntry looks among the statistics only; getMainMap would scan every map and
    // variant, and resolveLayer runs for every id the catalogue checks.
    const part = parseOverlayPartId(mainId);
    const entry = this.options.getDataEntry?.(part?.entryId || mainId);
    if (!entry || !entry.geography || !entry.csv || entry.geography === mainId) return null;
    this.censusOverlayLayers ||= new Map();
    if (this.censusOverlayLayers.has(mainId)) return this.censusOverlayLayers.get(mainId);
    // A statistic on several maps can be drawn when every one can: it then answers as the first.
    const geographies = part ? [part.geography] : overlayParts(entry).map((p) => p.geography);
    const layers = geographies.map((id) => this.resolveLayer(id));
    const usable = layers.every((l) => l?.loadable && !NON_VECTOR_SOURCE_TYPES.has(l.sourceType));
    const layer = usable ? /** @type {RuntimeLayer} */ (overlayRuntimeLayer(entry, /** @type {RuntimeLayer} */ (layers[0]), part ? { id: mainId, geography: part.geography } : {})) : null;
    if (layer) this.censusOverlayLayers.set(mainId, layer);
    return layer;
  }

  /**
   * Fetch a statistic's CSV (and crosswalk), join it and work out its classes and colours: one
   * answer for each boundary map it is drawn on, all with the same classes and counts.
   * @this {Test2MapLibreMainAdapter & AdapterCaches}
   * @param {CensusEntry} entry
   * @returns {Promise<CensusOverlayState[]>}
   */
  async prepareCensusOverlay(entry) {
    this.censusOverlayFiles ||= new Map();
    // The cache exists from here on (made just above).
    const fetchText = (/** @type {string} */ url) => {
      if (!/** @type {Map<string, Promise<string>>} */ (this.censusOverlayFiles).has(url)) {
        const pending = fetch(url, { cache: 'default' }).then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.text();
        });
        // A failed fetch is not remembered: Retry must try again.
        pending.catch(() => /** @type {Map<string, Promise<string>>} */ (this.censusOverlayFiles).delete(url));
        /** @type {Map<string, Promise<string>>} */ (this.censusOverlayFiles).set(url, pending);
      }
      return /** @type {Promise<string>} */ (/** @type {Map<string, Promise<string>>} */ (this.censusOverlayFiles).get(url));
    };
    const parts = overlayParts(entry);
    /** @type {Map<string, Promise<import('../src/census-overlay.mjs').CsvRow[]>>} */
    const tables = new Map();
    for (const { csv } of parts) if (!tables.has(csv)) tables.set(csv, fetchText(cdnUrl(csv)).then((text) => parseCsv(text).rows));
    /** @type {Array<{ rows: import('../src/census-overlay.mjs').CsvRow[], joined: import('../src/census-overlay.mjs').JoinedRows }>} */
    let joins;
    try {
      joins = await Promise.all(parts.map(async (part) => {
        const [rows, crosswalk] = await Promise.all([
          /** @type {Promise<import('../src/census-overlay.mjs').CsvRow[]>} */ (tables.get(part.csv)),
          part.joinCrosswalk
            ? fetchText(`/${part.joinCrosswalk.replace(/^\/+/, '')}`).then((text) => /** @type {{ tileKey?: string, map?: { [key: string]: unknown } } | null} */ (JSON.parse(text)))
            : null
        ]);
        return { rows, joined: joinRows(part, rows, crosswalk) };
      }));
    } catch (error) {
      const failure = /** @type {Error & { code?: string }} */ (new Error(`${entry.name}: its figures could not be loaded (${/** @type {{ message?: string } | null} */ (error)?.message || error}).`));
      failure.code = 'census-overlay-data-failed';
      this.options.onError?.(failure, { mainId: entry.id, config: entry });
      throw failure;
    }
    const licence = licenceFor(entry);
    const areas = overlayRows(joins.map(({ joined }) => joined)).length;
    if (entry.mode === 'most-common') {
      const { mostCommonFacts, mostCommonOverlay, stripesFilter } = await import('../src/most-common.mjs');
      const { parts: drawn, key, areaCount } = mostCommonOverlay(entry, joins.map(({ joined }) => joined));
      return joins.map(({ rows, joined }, i) => {
        const { fillColor, stripes } = /** @type {(typeof drawn)[number]} one a join */ (drawn[i]);
        const mostCommon = { key, stripes: stripes && { ...stripes, filter: stripesFilter(joined, stripes) }, facts: (/** @type {import('../src/census-overlay.mjs').CsvRow} */ row) => mostCommonFacts(entry, row) };
        return { entry, rows, joined, classes: [], counts: [], areaCount, noFigure: areas > areaCount || Boolean(entry.noFigureNote), licence, fillColor, mostCommon };
      });
    }
    const figures = overlayFigures(entry, joins.map(({ joined }) => joined));
    const classes = overlayClasses(entry, figures);
    const counts = classCounts(figures, classes);
    const noFigure = Boolean(entry.noFigureNote) || areas > figures.length;
    return joins.map(({ rows, joined }) => ({ entry, rows, joined, classes, counts, areaCount: figures.length, noFigure, licence, fillColor: fillColorExpression(entry, joined, classes) }));
  }

  /**
   * @param {string} testId
   * @param {CensusOverlayState} overlay
   */
  applyCensusOverlayPaint(testId, overlay) {
    const fillId = `${testId}-fill`;
    if (!this.map?.getLayer(fillId)) return;
    this.map.setPaintProperty(fillId, 'fill-color', overlay.fillColor);
    this.map.setPaintProperty(fillId, 'fill-opacity', OVERLAY_FILL_OPACITY);
    if (overlay.mostCommon?.stripes) this.drawStripes(testId, `${testId}-most-common-ties`, { ...overlay.mostCommon.stripes, opacity: OVERLAY_FILL_OPACITY });
  }

  /**
   * Everything the legend needs for a loaded statistic, or null when mainId is not one.
   * @param {string} mainId
   * @returns {import('../src/views/statistic-strip.mjs').CensusLegend | null}
   */
  getCensusOverlayLegend(mainId) {
    const overlay = this.getLayerState(mainId)?.censusOverlay;
    if (!overlay) return null;
    const { entry } = overlay;
    return {
      id: mainId,
      name: entry.name || entry.id,
      title: statisticTitle(entry),
      unit: statisticUnitShort(entry),
      credit: [entry.provider || []].flat().join(', '),
      notes: statisticNotes(entry),
      noteFacts: entry,
      estimate: Boolean(entry.estimate),
      classes: overlay.classes.map((cls, i) => ({ ...cls, count: overlay.counts[i] || 0 })),
      areaCount: overlay.areaCount,
      noFigure: overlay.noFigure,
      ...(overlay.mostCommon ? { mostCommon: overlay.mostCommon.key } : {})
    };
  }

  /**
   * The figures behind a rendered feature of a statistic, for the feature details.
   * @param {MainLayerState | null | undefined} state
   * @param {Record<string, unknown> | null | undefined} properties
   * @returns {FeatureStatistic | null}
   */
  censusStatisticFor(state, properties) {
    const overlay = state?.censusOverlay;
    if (!overlay) return null;
    const row = overlay.joined.byTileValue.get(String(properties?.[overlay.joined.tileKey] ?? ''));
    const source = overlay.entry.source || {};
    return {
      ...(row ? { ...statisticFor(overlay.entry, row), ...overlay.mostCommon?.facts(row) } : { entryId: overlay.entry.id, valueLabel: overlay.entry.name, valueText: '', missing: true }),
      entryName: overlay.entry.name,
      noFigureNote: overlay.entry.noFigureNote || '',
      sourceTitle: source.title || '',
      sourceUrl: source.url || '',
      licence: overlay.licence
    };
  }

  /**
   * @param {RuntimeLayer} layer
   * @param {MainConfig | null} [mainConfig]
   * @returns {RuntimeLayer}
   */
  toRuntimeLayer(layer, mainConfig = null) {
    const styledLayer = this.applyMainStyle(layer, mainConfig);
    const localHost = ['localhost', '127.0.0.1', '::1'].includes(location.hostname);
    // Set by the browser suite (tests/browser) when it serves the local tile fallback.
    const shouldUseLocalFallback = /** @type {{ __civgraphUseLocalTileFallback?: boolean }} */ (globalThis).__civgraphUseLocalTileFallback === true;
    if (shouldUseLocalFallback && localHost && styledLayer.sourceType === 'pmtiles' && styledLayer.tilesFallback) {
      // tilesFallback points at directory MVT output under render/tiles/, which is
      // .cfignore'd and untracked deliberately -- a local convenience, not a
      // distributed asset. The path is a correct pointer to where tiles WOULD be
      // written, not a promise that they exist, and a fresh clone has none of the
      // 861 layers' worth. Switching silently produces a wall of 404s that reads
      // as a broken layer rather than an unbuilt one.
      if (!this._warnedLocalTileFallback) {
        this._warnedLocalTileFallback = true;
        console.warn(
          '[civgraph] __civgraphUseLocalTileFallback is on: serving layers from directory MVT under '
          + '/render/tiles/generated/ instead of PMTiles. Those tiles are untracked and never deployed, '
          + 'so unless you generated them locally every tile request will 404. Unset the flag to '
          + 'return to PMTiles.'
        );
      }
      return {
        ...styledLayer,
        sourceType: 'mvt',
        tiles: /** @type {string} */ (styledLayer.tilesFallback),
        tileUrl: undefined
      };
    }
    return styledLayer;
  }

  /**
   * The layer with the catalogue map's own colours, widths and opacities over its style.
   * @param {RuntimeLayer} layer
   * @param {MainConfig | null} [mainConfig]
   * @returns {RuntimeLayer}
   */
  applyMainStyle(layer, mainConfig = null) {
    /** @type {{ [key: string]: unknown }} */
    const mainStyle = mainConfig?.style || {};
    /** @type {{ [key: string]: unknown }} */
    const style = { ...(layer.style || {}) };
    for (const key of ['color', 'fillColor', 'fillOpacity', 'weight', 'opacity', 'radius']) {
      if (mainStyle[key] !== undefined) style[key] = mainStyle[key];
    }
    if (mainStyle['fillOpacity'] === undefined) delete style['fillOpacity'];
    return { ...layer, style };
  }

  /**
   * @param {string} mainId
   * @param {RuntimeLayer} layer
   * @param {MainConfig | null} config
   * @returns {MainLayerState}
   */
  createMainLayerState(mainId, layer, config) {
    const mainConfig = config || this.toMainConfig(layer);
    /** @type {MainLayerState} */
    const state = {
      loaded: true,
      visible: true,
      config: mainConfig,
      testLayerId: layer.id,
      layerIds: [layer.id],
      geoJsonLayers: [],
      group: null,
      _strokeOpacity: 1,
      _fillOpacity: resolveFillOpacity(layer),
      _rasterOpacity: layer.rasterOpacity ?? layer.style?.opacity ?? 0.85,
      isPartial: false,
      baseLoaded: true,
      loadedIndices: new Set(),
      featureNames: new Map(),
      featureVisibility: new Map(),
      featureProperties: new Map(),
      featureGeometry: new Map()
    };
    state.geoJsonLayers = [{
      setStyle: (/** @type {{ opacity?: unknown, fillOpacity?: unknown }} */ style = {}) => {
        if (style.opacity !== undefined) this.setStrokeOpacity(mainId, Number(style.opacity));
        if (style.fillOpacity !== undefined) this.setFillOpacity(mainId, Number(style.fillOpacity));
      }
    }];
    state.group = {
      eachLayer: (/** @type {(layer: { setOpacity(opacity: unknown): void }) => void} */ callback) => callback({
        setOpacity: (/** @type {unknown} */ opacity) => this.setRasterOpacity(mainId, Number(opacity))
      })
    };
    return state;
  }

  /** @param {MainLayerState} state */
  ensurePartialFeatureState(state) {
    state.loadedIndices ||= new Set();
    state.featureNames ||= new Map();
    state.featureVisibility ||= new Map();
    state.featureProperties ||= new Map();
    state.featureGeometry ||= new Map();
  }

  /** @param {string} mainId */
  applyPartialFeatureFilter(mainId) {
    const state = this.layerStates.get(mainId);
    if (!state?.isPartial) return;
    this.ensurePartialFeatureState(state);
    const record = this.renderer?.layers.get(state.testLayerId);
    if (!record) return;
    const visibleIds = [...state.loadedIndices].filter((id) => state.featureVisibility.get(id) !== false);
    const filter = buildFeatureFilter(record.config, visibleIds, state);
    for (const layerId of this.getQueryableLayerIds(record, { includeHidden: true })) {
      if (this.map.getLayer(layerId)) this.map.setFilter(layerId, filter);
    }
    this.renderer?.scheduleDomLabelRefresh?.(state.testLayerId);
  }

  /**
   * @param {LayerRecord | null | undefined} record
   * @param {{ includeHidden?: boolean }} [options]
   * @returns {string[]}
   */
  getQueryableLayerIds(record, options = {}) {
    if (!record) return [];
    return (record.layerIds || []).filter((id) => {
      if (!this.map.getLayer(id)) return false;
      if (/-((hover)|(hover-line)|(selected)|(selected-fill)|(label)|(raster))$/.test(id) || /-fallback-(hover|selected)/.test(id)) return false;
      if (options.includeHidden) return true;
      return this.map.getLayoutProperty(id, 'visibility') !== 'none';
    });
  }

  /**
   * @param {string} mainId
   * @param {unknown} featureId
   * @param {unknown} [featureName]
   * @returns {AdapterFeature | null}
   */
  findRenderedFeature(mainId, featureId, featureName = null) {
    const state = this.layerStates.get(mainId);
    const record = this.renderer?.layers.get(/** @type {string} */ (state?.testLayerId));
    const queryLayers = this.getQueryableLayerIds(record);
    if (!queryLayers.length) return null;
    const targetId = currentFeatureId(record?.config, featureId);
    const targetName = normalizeSearchValue(featureName);
    const features = this.map.queryRenderedFeatures({ layers: queryLayers });
    const spatialId = record?.config?.spatialIdProperty;
    // An id and a name that agree, else the id, else the name. An old link's id can be one that two
    // areas shared (Counties 1977 gave Kildare and Armagh the OBJECTID 3), and its name says which.
    let byId = null;
    let byName = null;
    for (const feature of features) {
      const normalized = this.normalizeRenderedFeature(feature, mainId, state, record);
      // spatialId: a search result or link that names the feature by its spatial-index id (a ward's WARD93_ID).
      const sameId = normalizeFeatureId(normalized.id) === targetId
        || Boolean(spatialId && targetId && normalizeFeatureId(normalized[spatialId]) === targetId);
      const sameName = Boolean(targetName) && normalizeSearchValue(normalized.featureName) === targetName;
      if (sameId && (sameName || !targetName)) return normalized;
      if (sameId) byId ||= normalized;
      if (sameName) byName ||= normalized;
    }
    return byId || byName;
  }

  /**
   * @param {FeatureLike} feature
   * @param {string} mainId
   * @param {MainLayerState | null | undefined} state
   * @param {LayerRecord | null | undefined} record
   * @returns {AdapterFeature}
   */
  normalizeRenderedFeature(feature, mainId, state, record) {
    /** @type {{ name?: string, promoteId?: string, sourceLayer?: string, style?: { color?: string, fillColor?: string, [key: string]: unknown } | undefined, labelProperty?: string | null | undefined, nameProperty?: unknown, [key: string]: unknown }} */
    const layerConfig = record?.config || state?.config || {};
    const properties = repairFeatureProperties(layerConfig, { ...(feature.properties || {}) });
    const id = feature.id ?? properties[layerConfig.promoteId || 'id'] ?? properties['id'];
    const statistic = this.censusStatisticFor(state, properties);
    // The statistic's own name for the area ("Aldergrove_1") reads better than a tile code.
    const featureName = statistic?.areaName || readFeatureName(layerConfig, properties, id);
    return {
      ...(statistic ? { statistic } : {}),
      ...properties,
      id,
      // A part of a statistic is no map of its own: its features are the statistic's.
      mapId: parseOverlayPartId(mainId)?.entryId || mainId,
      mapName: state?.config?.name || layerConfig.name || mainId,
      layerName: state?.config?.name || layerConfig.name || mainId,
      featureName,
      name: properties['name'] || featureName,
      color: layerConfig.style?.color || layerConfig.style?.fillColor || MAP_COLOURS.layer,
      properties,
      geometry: feature.geometry || null,
      // Geometry from queryRenderedFeatures is CLIPPED to the tile it was drawn in, so a
      // polygon crossing a tile boundary arrives as whichever piece was under the cursor.
      // Deriving area or perimeter from it measures that piece, not the feature: Lisburn
      // 1984 read 71 km² against a district of roughly 440. The feature details pane
      // showed one figure when a layer was loaded from the search results, where geometry
      // comes whole from the source, and a different one after clicking the same feature
      // on the map.
      //
      // The flag says which kind this is, so the consumer can decline to measure rather
      // than measure the wrong thing. Stored attributes such as Shape_Area are duplicated
      // onto every fragment and stay correct either way.
      geometryIsClipped: true,
      sourceLayer: /** @type {{ sourceLayer?: string }} */ (feature).sourceLayer || layerConfig.sourceLayer || null
    };
  }

  /**
   * @param {RuntimeLayer} layer
   * @returns {MainConfig}
   */
  toMainConfig(layer) {
    return {
      id: layer.sourceMapId || layer.id,
      name: layer.name,
      category: layer.category,
      group: layer.group,
      date: layer.date || layer.dateEffective,
      provider: Array.isArray(layer.provider) ? layer.provider : layer.provider ? [layer.provider] : [],
      style: layer.style || {}
    };
  }

  /** @param {{ layer: ControllerLayer, feature: FeatureLike } | null} selection */
  async handleSelection(selection) {
    if (!selection) return;
    const token = (this.selectionToken = (this.selectionToken || 0) + 1);
    const mainId = this.testToMain.get(selection.layer.id) || selection.layer.sourceMapId || selection.layer.id;
    const state = this.layerStates.get(mainId);
    const record = this.renderer?.layers.get(state?.testLayerId || selection.layer.id);
    const feature = this.normalizeRenderedFeature(selection.feature, mainId, state, record);
    const metrics = await this.wholeFeatureMetrics(record?.config || selection.layer, feature);
    if (token !== this.selectionToken) return;
    if (metrics) Object.assign(feature, metrics);
    const enrichedFeature = this.options.enrichFeature?.(feature, selection) || feature;
    const features = [enrichedFeature];
    this.onFeatureClick?.(features);
    this.options.onFeatureClick?.(features);
  }

  // The clicked geometry is one tile's piece of the polygon (see normalizeRenderedFeature),
  // so its own area is only "Part area". The feature index carries the whole feature's
  // geodesic area and perimeter, measured from the source at build time; match the click
  // to its item by id, or by name where the name is unique. Bounded wait: a slow index
  // fetch falls back to the part figures rather than holding up the details pane.
  /**
   * @this {Test2MapLibreMainAdapter & AdapterCaches}
   * @param {ControllerLayer | null | undefined} layerConfig
   * @param {AdapterFeature | null | undefined} feature
   * @returns {Promise<{ wholeAreaM2: number | undefined, wholePerimeterM: number | undefined } | null>}
   */
  async wholeFeatureMetrics(layerConfig, feature) {
    const url = layerConfig?.featureIndexUrl;
    const geom = String(layerConfig?.geometryType || '').toLowerCase();
    if (!url || !feature || (geom !== 'polygon' && geom !== 'multipolygon')) return null;
    this.featureMetricIndexes ||= new Map();
    if (!this.featureMetricIndexes.has(url)) {
      this.featureMetricIndexes.set(url, fetch(url, { cache: 'default' })
        .then((response) => (response.ok ? response.json() : null))
        .then((/** @type {{ items?: FeatureIndexItem[] } | null} */ index) => {
          /** @type {Map<string, FeatureIndexItem>} */
          const byId = new Map();
          /** @type {Map<string, FeatureIndexItem | null>} */
          const byName = new Map();
          for (const item of index?.items || []) {
            if (!(/** @type {number} */ (item?.areaM2) > 0)) continue;
            byId.set(String(item.id), item);
            const name = normalizeSearchValue(item.name);
            byName.set(name, byName.has(name) ? null : item);
          }
          return { byId, byName };
        })
        .catch(() => /** @type {FeatureMetricLookup} */ ({ byId: new Map(), byName: new Map() })));
    }
    const lookup = await Promise.race([
      this.featureMetricIndexes.get(url),
      /** @type {Promise<null>} */ (new Promise((resolve) => setTimeout(() => resolve(null), 2000)))
    ]);
    if (!lookup) return null;
    const item = lookup.byId.get(String(feature.id))
      || lookup.byName.get(normalizeSearchValue(feature.featureName))
      || null;
    return item ? { wholeAreaM2: item.areaM2, wholePerimeterM: item.perimeterM } : null;
  }
}


/** @param {unknown} value */
function clamp01(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(1, number));
}

/**
 * The election hatch: grey diagonals on a clear ground, darker on a light map, lighter on a dark one.
 * @param {AdapterMap | null} map
 * @param {string} name
 * @param {boolean} dark
 */
function ensureHatchImage(map, name, dark) {
  if (!map || map.hasImage?.(name)) return;
  const size = 10;
  const ratio = Math.max(1, Math.round(globalThis.devicePixelRatio || 1));
  const px = size * ratio;
  const data = new Uint8ClampedArray(px * px * 4);
  // A grey line with a pale edge (a dark edge on a dark map), so the hatching reads over a light
  // base map, a dark one and any party colour alike.
  const core = dark ? [214, 222, 232, 225] : [70, 78, 90, 205];
  const edge = dark ? [17, 24, 39, 150] : [255, 255, 255, 150];
  const coreWidth = 1.4 * ratio;
  const edgeWidth = coreWidth + 1.6 * ratio;
  for (let y = 0; y < px; y += 1) {
    for (let x = 0; x < px; x += 1) {
      // Distance from the diagonal x + y = px (wrapping), so the tiles join into continuous lines.
      const d = Math.min(Math.abs(((x + y) % px)), px - ((x + y) % px)) / Math.SQRT2;
      const colour = d <= coreWidth / 2 ? core : (d <= edgeWidth / 2 ? edge : null);
      if (colour) {
        const i = (y * px + x) * 4;
        data[i] = /** @type {number} */ (colour[0]); data[i + 1] = /** @type {number} */ (colour[1]); data[i + 2] = /** @type {number} */ (colour[2]); data[i + 3] = /** @type {number} */ (colour[3]);
      }
    }
  }
  map.addImage(name, { width: px, height: px, data }, { pixelRatio: ratio });
}

/**
 * @param {unknown} value
 * @returns {FeatureKey}
 */
function normalizeFeatureId(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  const text = String(value ?? '').trim();
  if (text !== '' && /^-?\d+(?:\.\d+)?$/.test(text)) return Number(text);
  return text;
}

/**
 * A feature id from a link or a page, through the layer's retired ids (featureIdRedirects,
 * url-compat.mjs followFeatureIdRedirect): an area joined into another answers as the one it joined.
 * @param {{ featureIdRedirects?: Record<string, string> } | null | undefined} layer
 * @param {unknown} featureId
 */
function currentFeatureId(layer, featureId) {
  const id = normalizeFeatureId(featureId);
  return id === '' || !layer?.featureIdRedirects ? id : normalizeFeatureId(followFeatureIdRedirect(layer.featureIdRedirects, id));
}

/** @param {unknown} value */
function normalizeSearchValue(value) {
  return String(value ?? '').trim().toLowerCase();
}

/**
 * @param {ControllerLayer} layer
 * @param {FeatureKey[]} ids
 * @param {MainLayerState | null} [state]
 * @returns {FilterSpecification}
 */
function buildFeatureFilter(layer, ids, state = null) {
  if (!ids.length) return noVisibleFeatureFilter();
  const rawValues = [...new Set(ids.filter((id) => id !== undefined && id !== null && id !== ''))];
  const nameValues = ids
    .map((id) => state?.featureNames?.get(id))
    .filter((value) => value !== undefined && value !== null && String(value).trim());
  const stringValues = [...new Set([...rawValues, ...nameValues].map((id) => String(id)))];
  if (!stringValues.length) return noVisibleFeatureFilter();
  /** @type {unknown[]} */
  const clauses = [];
  // spatialIdProperty: the id a search result names (a ward's WARD93_ID), shown with all its parts.
  for (const property of [...new Set([layer?.promoteId, layer?.spatialIdProperty, 'id'].filter(Boolean))]) {
    clauses.push(['in', ['to-string', ['get', property]], ['literal', stringValues]]);
  }
  for (const property of featureNameProperties(layer)) {
    clauses.push(['in', ['to-string', ['get', property]], ['literal', stringValues]]);
  }
  return /** @type {FilterSpecification} */ (['any', ...clauses]);
}

/** @returns {FilterSpecification} */
function noVisibleFeatureFilter() {
  return ['==', ['get', '__civgraph_no_visible_feature__'], '__civgraph_visible_feature__'];
}

/**
 * @param {{ labelProperty?: string | null | undefined, nameProperty?: unknown } | null | undefined} layer
 * @param {Record<string, unknown> | null | undefined} properties
 * @param {unknown} fallbackId
 * @returns {string}
 */
function readFeatureName(layer, properties, fallbackId) {
  const candidates = featureNameProperties(layer);
  for (const key of candidates) {
    const value = properties?.[key];
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return fallbackId !== undefined && fallbackId !== null && fallbackId !== '' ? `Feature ${fallbackId}` : 'Unnamed feature';
}

/**
 * @param {{ labelProperty?: string | null | undefined, nameProperty?: unknown } | null | undefined} layer
 * @returns {string[]}
 */
function featureNameProperties(layer) {
  return /** @type {string[]} */ ([...new Set([
    layer?.labelProperty,
    layer?.nameProperty,
    'name',
    'Name',
    'NAME',
    'label',
    'LABEL',
    'title',
    'TITLE'
  ].filter(Boolean))]);
}

/** @param {{ id?: unknown, mapId?: unknown, featureName?: unknown, name?: unknown, geometry?: unknown } | null | undefined} feature */
function featureDedupeKey(feature) {
  if (feature?.id !== undefined && feature?.id !== null && feature?.id !== '') return `${feature.mapId}:${feature.id}`;
  const geometryKey = JSON.stringify(/** @type {{ coordinates?: unknown } | null | undefined} */ (feature?.geometry)?.coordinates || '').slice(0, 120);
  return `${feature?.mapId}:${feature?.featureName || feature?.name || 'feature'}:${geometryKey}`;
}

/** The page's theme: the site sets data-theme on <html>. @returns {'light' | 'dark'} */
function pageTheme() {
  return typeof document !== 'undefined' && document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light';
}
