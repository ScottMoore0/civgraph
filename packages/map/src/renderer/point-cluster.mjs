// @ts-check
/**
 * MapLibre GL point clustering helper for dense GeoJSON point layers (HIG Wave 3).
 *
 * Pure specification builders (tested in test:unit, R12) plus a clean click-to-zoom expansion
 * binder obeying R8 (AbortSignal cleanup) and prefers-reduced-motion. Colours come strictly from
 * the registry-backed MAP_COLOURS palette (R9, zero colour literals).
 *
 * Strictly scoped to GeoJSON point layers: polygon, line, PMTiles, MVT, raster, terrain and
 * point-cloud layers are never clustered.
 */
import { MAP_COLOURS } from '../views/colours.mjs';

export const DEFAULT_CLUSTER_THRESHOLD = 40;
export const DEFAULT_CLUSTER_RADIUS = 44;
export const DEFAULT_CLUSTER_MAX_ZOOM = 13;

/**
 * @typedef {{
 *   id: string,
 *   sourceType?: string | undefined,
 *   geometryType?: string | undefined,
 *   cluster?: boolean | undefined,
 *   clusterThreshold?: number | undefined,
 *   clusterRadius?: number | undefined,
 *   clusterMaxZoom?: number | undefined,
 *   style?: { color?: string | undefined } | undefined
 * }} ClusterableLayer
 */

/**
 * Decide whether a layer should use MapLibre GeoJSON clustering.
 * Only dense GeoJSON point layers qualify; polygons, lines, PMTiles/MVT, rasters and 3D layers
 * always return false.
 * @param {ClusterableLayer | null | undefined} layer
 * @param {number} [featureCount]
 * @returns {boolean}
 */
export function shouldClusterPointSource(layer, featureCount = 0) {
  if (!layer) return false;
  if (layer.sourceType !== 'geojson') return false;
  if (layer.geometryType !== 'point') return false;
  if (layer.cluster === false) return false;
  if (layer.cluster === true) return true;
  const threshold = Number.isFinite(layer.clusterThreshold)
    ? Math.max(2, Number(layer.clusterThreshold))
    : DEFAULT_CLUSTER_THRESHOLD;
  return Number.isFinite(featureCount) && featureCount >= threshold;
}

/**
 * Count features in a GeoJSON FeatureCollection (returns 0 for URLs or non-collections).
 * @param {unknown} data
 * @returns {number}
 */
export function countGeoJsonFeatures(data) {
  if (!data || typeof data !== 'object') return 0;
  const features = /** @type {{ features?: unknown }} */ (data).features;
  return Array.isArray(features) ? features.length : 0;
}

/**
 * Build a MapLibre GeoJSON source specification with clustering enabled.
 * @param {string | import('geojson').GeoJSON} data
 * @param {{ clusterRadius?: number | undefined, clusterMaxZoom?: number | undefined }} [options]
 */
export function buildClusteredGeoJsonSource(data, options = {}) {
  const clusterRadius = Number.isFinite(options.clusterRadius)
    ? Math.max(16, Number(options.clusterRadius))
    : DEFAULT_CLUSTER_RADIUS;
  const clusterMaxZoom = Number.isFinite(options.clusterMaxZoom)
    ? Math.max(0, Number(options.clusterMaxZoom))
    : DEFAULT_CLUSTER_MAX_ZOOM;
  return {
    type: /** @type {const} */ ('geojson'),
    data,
    cluster: true,
    clusterRadius,
    clusterMaxZoom,
  };
}

/**
 * Build the MapLibre style layers for clustered badges, cluster count labels, and unclustered
 * points. All colours come from the layer's style or the registry MAP_COLOURS palette (R9).
 * @param {ClusterableLayer} layer
 * @param {{
 *   sourceId: string,
 *   clusterCircleId: string,
 *   clusterCountId: string,
 *   unclusteredId: string
 * }} ids
 */
export function buildClusterLayerSpecs(layer, ids) {
  const baseColour = layer.style?.color || MAP_COLOURS.layerLine;
  const midColour = MAP_COLOURS.addressMarker;
  const highColour = MAP_COLOURS.timelineAccent;
  const strokeColour = MAP_COLOURS.circleStroke;
  const countColour = MAP_COLOURS.inkLight;

  const clusterCircleLayer = {
    id: ids.clusterCircleId,
    type: /** @type {const} */ ('circle'),
    source: ids.sourceId,
    filter: /** @type {import('maplibre-gl').FilterSpecification} */ (['has', 'point_count']),
    paint: {
      'circle-color': /** @type {import('maplibre-gl').ExpressionSpecification} */ ([
        'step',
        ['get', 'point_count'],
        baseColour,
        25, midColour,
        100, highColour,
      ]),
      'circle-radius': /** @type {import('maplibre-gl').ExpressionSpecification} */ ([
        'step',
        ['get', 'point_count'],
        15,
        25, 19,
        100, 24,
      ]),
      'circle-stroke-width': 2,
      'circle-stroke-color': strokeColour,
      'circle-opacity': 0.92,
    },
  };

  const clusterCountLayer = {
    id: ids.clusterCountId,
    type: /** @type {const} */ ('symbol'),
    source: ids.sourceId,
    filter: /** @type {import('maplibre-gl').FilterSpecification} */ (['has', 'point_count']),
    layout: {
      'text-field': ['get', 'point_count_abbreviated'],
      'text-size': 12,
      'text-allow-overlap': true,
    },
    paint: {
      'text-color': countColour,
    },
  };

  const unclusteredPointLayer = {
    id: ids.unclusteredId,
    type: /** @type {const} */ ('circle'),
    source: ids.sourceId,
    filter: /** @type {import('maplibre-gl').FilterSpecification} */ (['!', ['has', 'point_count']]),
    paint: {
      'circle-color': baseColour,
      'circle-radius': /** @type {import('maplibre-gl').ExpressionSpecification} */ ([
        'interpolate', ['linear'], ['zoom'], 5, 3, 12, 6,
      ]),
      'circle-stroke-width': 1.25,
      'circle-stroke-color': strokeColour,
      'circle-opacity': 0.9,
    },
  };

  return {
    clusterCircleLayer,
    clusterCountLayer,
    unclusteredPointLayer,
  };
}

/**
 * Bind click-to-zoom cluster expansion on a MapLibre map instance, cleaning up on AbortSignal (R8).
 * @param {{
 *   on: (event: string, layerId: string, fn: (e: { point: import('maplibre-gl').PointLike }) => void) => void,
 *   off: (event: string, layerId: string, fn: (e: { point: import('maplibre-gl').PointLike }) => void) => void,
 *   queryRenderedFeatures: (point: import('maplibre-gl').PointLike, opts: { layers: string[] }) => Array<{ properties?: Record<string, unknown>, geometry?: { type?: string, coordinates?: unknown } }>,
 *   getSource: (id: string) => unknown,
 *   easeTo: (opts: { center: [number, number], zoom: number, duration: number }) => void,
 *   getCanvas?: () => HTMLElement
 * }} map
 * @param {{ sourceId: string, clusterLayerId: string, signal?: AbortSignal | undefined }} options
 * @returns {() => void}
 */
export function attachClusterClickExpansion(map, { sourceId, clusterLayerId, signal }) {
  /** @param {{ point: import('maplibre-gl').PointLike }} event */
  const onClick = async (event) => {
    const features = map.queryRenderedFeatures(event.point, { layers: [clusterLayerId] });
    const hit = features[0];
    const clusterId = Number(hit?.properties?.['cluster_id']);
    if (!Number.isFinite(clusterId)) return;
    const coords = hit?.geometry?.type === 'Point' && Array.isArray(hit.geometry.coordinates)
      ? /** @type {[number, number]} */ ([Number(hit.geometry.coordinates[0]), Number(hit.geometry.coordinates[1])])
      : null;
    if (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return;
    const source = /** @type {{ getClusterExpansionZoom?: (id: number) => Promise<number> | number } | null | undefined} */ (map.getSource(sourceId));
    if (!source?.getClusterExpansionZoom) return;
    try {
      const zoom = await source.getClusterExpansionZoom(clusterId);
      if (!Number.isFinite(zoom)) return;
      const reducedMotion = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
      map.easeTo({ center: coords, zoom, duration: reducedMotion ? 0 : 280 });
    } catch { /* ignore if source unloaded mid-click */ }
  };

  /** @param {string} cursor */
  const setCursor = (cursor) => {
    const canvas = map.getCanvas?.();
    if (canvas) canvas.style.cursor = cursor;
  };
  const onEnter = () => setCursor('pointer');
  const onLeave = () => setCursor('');

  map.on('click', clusterLayerId, onClick);
  map.on('mouseenter', clusterLayerId, onEnter);
  map.on('mouseleave', clusterLayerId, onLeave);

  const cleanup = () => {
    try { map.off('click', clusterLayerId, onClick); } catch { /* ignore */ }
    try { map.off('mouseenter', clusterLayerId, onEnter); } catch { /* ignore */ }
    try { map.off('mouseleave', clusterLayerId, onLeave); } catch { /* ignore */ }
  };
  if (signal) {
    if (signal.aborted) cleanup();
    else signal.addEventListener('abort', cleanup, { once: true });
  }
  return cleanup;
}
