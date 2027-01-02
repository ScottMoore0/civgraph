// Label anchors and bounds for matched features (and the synthetic anchors of non-geographic results).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { deserialize } from 'flatgeobuf/lib/mjs/geojson.js';
import { centreInIreland } from '@civgraph/maps-pipeline/label-data.mjs';
import { fixText } from '../../lib/manifest-name-key.mjs';
import { ROOT, OUT_ANCHOR_DIR } from './context.mjs';
import { clamp, normalizeName, round, unique, readJson, writeJson } from './records.mjs';
import { nameKeys } from './name-keys.mjs';
import { repairFeatureProperties } from '@civgraph/map/renderer/feature-property-repairs.js';
/** @typedef {import('./types.mjs').ElectionEntry} ElectionEntry */
/** @typedef {import('./types.mjs').MapLayer} MapLayer */
/** @typedef {import('./types.mjs').Bounds} Bounds */
/** @typedef {import('./types.mjs').Anchor} Anchor */
/** @typedef {import('./types.mjs').FeatureIndex} FeatureIndex */
/** @typedef {import('./types.mjs').AnchorItem} AnchorItem */
/** @typedef {import('./types.mjs').AnchorIndex} AnchorIndex */
/** @typedef {import('./types.mjs').SyntheticRegion} SyntheticRegion */

/** @type {Map<string, AnchorIndex>} */
const anchorCache = new Map();

/** @returns {Array<[string, AnchorIndex]>} */
export function exportAnchorCache() {
  return [...anchorCache.entries()];
}

/** @param {Array<[string, AnchorIndex]>} entries */
export function seedAnchorCache(entries) {
  for (const [id, anchorIndex] of entries) anchorCache.set(id, anchorIndex);
}

/**
 * @param {MapLayer | null | undefined} layer
 * @param {FeatureIndex | null} featureIndex
 * @returns {Promise<AnchorIndex | null | undefined>}
 */
export async function loadOrBuildAnchorIndex(layer, featureIndex) {
  if (!layer?.id) return null;
  if (anchorCache.has(layer.id)) return anchorCache.get(layer.id);
  const outputPath = path.join(OUT_ANCHOR_DIR, `${layer.id}.json`);
  const sourceFile = layer.sourceFile ? path.join(ROOT, layer.sourceFile) : null;
  if (existsSync(outputPath) && (!sourceFile || !existsSync(sourceFile))) {
    const persisted = readJson(outputPath);
    const anchorIndex = hydrateAnchorIndex(layer, persisted);
    anchorCache.set(layer.id, anchorIndex);
    return anchorIndex;
  }
  /** @type {AnchorItem[]} */
  const items = [];

  let generatedFromSourceGeometry = false;
  if (sourceFile && existsSync(sourceFile) && /\.fgb$/i.test(sourceFile)) {
    try {
      for await (const feature of lonLatFeatures(sourceFile)) {
        // The renderer's source-label repairs (deas-1972), so anchors carry the names the map shows.
        const props = repairFeatureProperties(layer, feature.properties || {});
        // A layer with no labelProperty looks up 'undefined', which no feature has.
        const name = fixText(props[/** @type {string} */ (layer.labelProperty)] || props['NAME'] || props['Name'] || props['name'] || props['label_name'] || '').normalize('NFC');
        const anchor = geometryAnchor(feature.geometry);
        if (!anchor) continue;
        items.push({
          id: props[layer.promoteId || 'id'] ?? props['id'] ?? props['OBJECTID'] ?? null,
          name,
          aliases: name ? [name] : [],
          anchor,
          center: anchor.center,
          area: anchor.area
        });
      }
      // Anchors are lon/lat on the island of Ireland. A source whose coordinates are not
      // (an SRID-0 projected file) falls back to the feature index's centres, which are.
      const outside = items.filter((item) => !centreInIreland(item.center)).length;
      if (outside * 2 > items.length) {
        console.warn(`[test2 elections] ${layer.id}: ${outside} of ${items.length} source anchors are not lon/lat on the island of Ireland; using feature-index anchors`);
        items.length = 0;
      }
      generatedFromSourceGeometry = items.length > 0;
    } catch (error) {
      // What the reader and ogr2ogr throw are Errors.
      console.warn(`[test2 elections] Falling back to feature-index anchors for ${layer.id}: ${/** @type {Error} */ (error).message}`);
    }
  }

  if (!items.length) {
    for (const item of featureIndex?.items || []) {
      if (!Array.isArray(item.center)) continue;
      items.push({
        id: item.id ?? null,
        name: item.name || '',
        aliases: item.aliases || [],
        anchor: { center: item.center, method: 'feature-index-center', area: null },
        center: item.center,
        area: null
      });
    }
  }

  /** @type {Map<string, AnchorItem>} */
  const byName = new Map();
  for (const item of items) {
    for (const key of [item.name, ...(item.aliases || [])].flatMap((name) => nameKeys(name))) {
      if (key && !byName.has(key)) byName.set(key, item);
    }
  }

  /** @type {AnchorIndex} */
  const anchorIndex = {
    schemaVersion: 1,
    layerId: layer.id,
    sourceMapId: layer.sourceMapId || null,
    generatedFrom: layer.sourceFile || layer.featureIndexUrl || null,
    generatedFromSourceGeometry,
    url: `/render/metadata/election-anchors-test2/${layer.id}.json`,
    items,
    byName
  };
  writeJson(outputPath, {
    schemaVersion: anchorIndex.schemaVersion,
    layerId: anchorIndex.layerId,
    sourceMapId: anchorIndex.sourceMapId,
    generatedFrom: anchorIndex.generatedFrom,
    generatedFromSourceGeometry: anchorIndex.generatedFromSourceGeometry,
    items
  });
  anchorCache.set(layer.id, anchorIndex);
  return anchorIndex;
}

// The source's features in lon/lat. A FlatGeobuf in another CRS (dail-1998 is TM65 / Irish
// Grid, EPSG:29902) is read through ogr2ogr reprojected to EPSG:4326; before 11 Nov 2026 its
// metres went straight into the anchors, so the 1997 and 2002 Dail seat circles sat off the map.
/**
 * @param {string} sourceFile
 * @returns {AsyncGenerator<import('geojson').Feature>}
 */
async function* lonLatFeatures(sourceFile) {
  // Set by the header callback; typed so the callback's assignment is not narrowed away.
  let crs = /** @type {import('flatgeobuf/lib/mjs/crs-meta.js').CrsMeta | null} */ (null);
  const sourceBytes = new Uint8Array(readFileSync(sourceFile));
  const features = deserialize(sourceBytes, undefined, (header) => { crs = header?.crs || null; });
  const buffered = [];
  for await (const feature of features) {
    if (!buffered.length && crs && crs.code && Number(crs.code) !== 4326) break;
    buffered.push(feature);
  }
  if (!(crs && crs.code && Number(crs.code) !== 4326)) {
    yield* buffered;
    return;
  }
  const result = spawnSync('ogr2ogr', ['-f', 'GeoJSONSeq', '-t_srs', 'EPSG:4326', '/vsistdout/', sourceFile], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 1024
  });
  if (result.status !== 0) throw new Error(`ogr2ogr could not reproject ${sourceFile} from ${crs.org || 'EPSG'}:${crs.code}: ${result.error?.message || result.stderr || 'failed'}`);
  for (const line of result.stdout.split(/\r?\n/)) {
    const text = line.replace(/^\x1e/, '').trim();
    if (text) yield JSON.parse(text);
  }
}

/**
 * @param {MapLayer} layer
 * @param {Partial<Omit<AnchorIndex, 'byName' | 'url'>> | null} persisted
 * @returns {AnchorIndex}
 */
function hydrateAnchorIndex(layer, persisted) {
  const items = Array.isArray(persisted?.items) ? persisted.items : [];
  /** @type {Map<string, AnchorItem>} */
  const byName = new Map();
  for (const item of items) {
    for (const key of [item.name, ...(item.aliases || [])].flatMap((name) => nameKeys(name))) {
      if (key && !byName.has(key)) byName.set(key, item);
    }
  }
  return {
    schemaVersion: persisted?.schemaVersion || 1,
    layerId: persisted?.layerId || layer.id,
    sourceMapId: persisted?.sourceMapId || layer.sourceMapId || null,
    generatedFrom: persisted?.generatedFrom || layer.sourceFile || layer.featureIndexUrl || null,
    generatedFromSourceGeometry: Boolean(persisted?.generatedFromSourceGeometry),
    url: `/render/metadata/election-anchors-test2/${layer.id}.json`,
    items,
    byName
  };
}

/**
 * @param {AnchorIndex | null | undefined} anchorIndex
 * @param {{ name?: string, aliases?: string[] } | null} match
 * @param {{ matchName?: unknown, constituency?: unknown } | null | undefined} result
 * @returns {Anchor | null}
 */
export function findAnchorForMatch(anchorIndex, match, result) {
  if (!anchorIndex) return null;
  for (const value of [match?.name, ...(match?.aliases || []), result?.matchName, result?.constituency]) {
    for (const key of nameKeys(value)) {
      const hit = anchorIndex.byName.get(key);
      if (hit?.anchor?.center) return hit.anchor;
    }
  }
  return null;
}

/**
 * @param {ElectionEntry} entry
 * @param {unknown} constituency
 */
export function isSyntheticNonGeographicResult(entry, constituency) {
  const name = normalizeName(constituency);
  if (!name) return false;
  if (entry?.body === 'Northern Ireland Forum for Political Dialogue' && name === 'northern ireland') return true;
  return /\buniversity\b|\buniveristy\b|\btrinity college\b/.test(name);
}

/**
 * @param {AnchorIndex | null | undefined} anchorIndex
 * @param {MapLayer | null | undefined} layer
 * @param {string | undefined} name
 * @param {{ count: number }} [state]
 * @returns {SyntheticRegion | null}
 */
export function syntheticNonGeographicMatch(anchorIndex, layer, name, state = { count: 0 }) {
  const bounds = unionAnchorBounds(anchorIndex?.items || []) || layerBounds(layer?.bounds);
  if (!bounds) return null;
  const anchor = northEastSyntheticAnchor(anchorIndex?.items || [], bounds, state.count || 0);
  state.count = (state.count || 0) + 1;
  const center = anchor?.center || boundsCenter(bounds);
  const area = (bounds.east - bounds.west) * (bounds.north - bounds.south);
  const label = syntheticNonGeographicLabel(name);
  return {
    id: `synthetic:non-geographic:${normalizeName(name).replace(/\s+/g, '-')}`,
    name: label,
    aliases: unique([name, label]),
    syntheticRegion: normalizeName(name),
    syntheticNonGeographic: true,
    anchor: {
      center,
      bounds: anchor?.bounds || pointBounds(center) || bounds,
      method: 'synthetic-northeast-non-geographic',
      area: Math.abs(area)
    }
  };
}

/** @param {unknown} name */
function syntheticNonGeographicLabel(name) {
  const normalized = normalizeName(name);
  if (normalized === 'northern ireland') return 'Regional List';
  return fixText(name || '').trim() || 'Non-geographical constituency';
}

/**
 * @param {AnchorItem[]} items
 * @param {Bounds} unionBounds
 * @param {number} [index]
 */
function northEastSyntheticAnchor(items = [], unionBounds, index = 0) {
  const bounds = normalizeBounds(unionBounds);
  if (!bounds) return null;
  const width = Math.max(0.01, bounds.east - bounds.west);
  const height = Math.max(0.01, bounds.north - bounds.south);
  const padLng = width * 0.035;
  const padLat = height * 0.04;
  const stepLat = height * 0.055;
  const stepLng = width * 0.02;
  const neFeature = northEastAnchorItem(items, bounds);
  const featureBounds = normalizeBounds(neFeature?.anchor?.bounds || neFeature?.bounds) || bounds;
  const lng = clamp(featureBounds.east - padLng - (index % 2) * stepLng, bounds.west + padLng, bounds.east - padLng);
  const lat = clamp(featureBounds.north - padLat - Math.floor(index / 2) * stepLat, bounds.south + padLat, bounds.north - padLat);
  const center = [round(lng, 6), round(lat, 6)];
  return {
    center,
    bounds: pointBounds(center)
  };
}

/**
 * @param {AnchorItem[]} items
 * @param {Bounds} bounds
 */
function northEastAnchorItem(items = [], bounds) {
  const normalizedBounds = normalizeBounds(bounds);
  if (!normalizedBounds) return null;
  /** @type {{ item: AnchorItem, bounds: Bounds, score: number } | null} */
  let best = null;
  for (const item of items || []) {
    const itemBounds = normalizeBounds(item?.anchor?.bounds || item?.bounds);
    if (!itemBounds) continue;
    const score = Math.hypot(
      itemBounds.east - normalizedBounds.east,
      itemBounds.north - normalizedBounds.north
    );
    if (!best || score < best.score || (score === best.score && itemBounds.east > best.bounds.east)) {
      best = { item, bounds: itemBounds, score };
    }
  }
  return best?.item || null;
}

/** @param {AnchorItem[]} [items] */
function unionAnchorBounds(items = []) {
  /** @type {Bounds | null} */
  let union = null;
  for (const item of items) {
    const bounds = item?.anchor?.bounds || item?.bounds || null;
    union = mergeBounds(union, bounds);
  }
  return union;
}

/** @param {unknown} bounds */
function layerBounds(bounds) {
  if (!Array.isArray(bounds) || !Array.isArray(bounds[0]) || !Array.isArray(bounds[1])) return null;
  const [[south, west], [north, east]] = bounds;
  return normalizeBounds({ west, south, east, north });
}

/**
 * @param {import('geojson').Geometry | null} geometry
 * @returns {Anchor | null}
 */
function geometryAnchor(geometry) {
  if (!geometry) return null;
  if (geometry.type === 'Point') {
    const bounds = pointBounds(geometry.coordinates);
    return { center: geometry.coordinates, bounds, method: 'point', area: null };
  }
  if (geometry.type === 'MultiPoint' && Array.isArray(geometry.coordinates?.[0])) {
    const bounds = coordinateBounds(geometry.coordinates)?.bounds || pointBounds(geometry.coordinates[0]);
    return { center: geometry.coordinates[0], bounds, method: 'multipoint-first', area: null };
  }
  /** @type {Array<number[][] | undefined>} */
  const rings = [];
  if (geometry.type === 'Polygon') rings.push(geometry.coordinates?.[0]);
  if (geometry.type === 'MultiPolygon') {
    for (const polygon of geometry.coordinates || []) rings.push(polygon?.[0]);
  }
  /** @type {ReturnType<typeof ringStats>} */
  let best = null;
  for (const ring of rings) {
    const stats = ringStats(ring);
    if (!stats) continue;
    if (!best || stats.area > best.area) best = stats;
  }
  if (best) return { center: best.center, bounds: best.bounds, method: 'largest-ring-bounds-center', area: best.area };
  // A GeometryCollection has no coordinates, and flatCoordinates finds none in undefined.
  const bbox = coordinateBounds(flatCoordinates(/** @type {{ coordinates?: unknown }} */ (geometry).coordinates));
  return bbox ? { center: bbox.center, bounds: bbox.bounds, method: 'geometry-bounds-center', area: null } : null;
}

/** @param {number[][] | undefined} ring */
function ringStats(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return null;
  let area = 0;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [lng1, lat1] = /** @type {[number, number]} */ (/** @type {number[]} */ (ring[j]));
    const [lng2, lat2] = /** @type {[number, number]} */ (/** @type {number[]} */ (ring[i]));
    area += (lng1 + lng2) * (lat1 - lat2);
    minLng = Math.min(minLng, lng2);
    maxLng = Math.max(maxLng, lng2);
    minLat = Math.min(minLat, lat2);
    maxLat = Math.max(maxLat, lat2);
  }
  return {
    area: Math.abs(area) * 0.5,
    center: [round((minLng + maxLng) / 2, 6), round((minLat + maxLat) / 2, 6)],
    bounds: normalizeBounds({ west: minLng, south: minLat, east: maxLng, north: maxLat })
  };
}

/**
 * @param {unknown} value
 * @param {number[][]} [out]
 * @returns {number[][]}
 */
function flatCoordinates(value, out = []) {
  if (!Array.isArray(value)) return out;
  if (typeof value[0] === 'number' && typeof value[1] === 'number') {
    out.push(value);
    return out;
  }
  value.forEach((child) => flatCoordinates(child, out));
  return out;
}

/** @param {number[][]} coords */
function coordinateBounds(coords) {
  if (!coords.length) return null;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of /** @type {Array<[number, number]>} */ (coords)) {
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  const bounds = normalizeBounds({ west: minLng, south: minLat, east: maxLng, north: maxLat });
  return { center: boundsCenter(bounds), bounds };
}

/** @param {ArrayLike<unknown> | null | undefined} point */
function pointBounds(point) {
  const lng = Number(point?.[0]);
  const lat = Number(point?.[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  return normalizeBounds({ west: lng, south: lat, east: lng, north: lat });
}

/**
 * @param {{ west?: unknown, south?: unknown, east?: unknown, north?: unknown } | null | undefined} bounds
 * @returns {Bounds | null}
 */
function normalizeBounds(bounds) {
  const west = Number(bounds?.west);
  const south = Number(bounds?.south);
  const east = Number(bounds?.east);
  const north = Number(bounds?.north);
  if (![west, south, east, north].every(Number.isFinite)) return null;
  return {
    west: round(Math.min(west, east), 6),
    south: round(Math.min(south, north), 6),
    east: round(Math.max(west, east), 6),
    north: round(Math.max(south, north), 6)
  };
}

/**
 * @param {Bounds | null} a
 * @param {{ west?: unknown, south?: unknown, east?: unknown, north?: unknown } | null | undefined} b
 */
function mergeBounds(a, b) {
  const right = normalizeBounds(b);
  if (!right) return a ? normalizeBounds(a) : null;
  const left = normalizeBounds(a);
  if (!left) return right;
  return normalizeBounds({
    west: Math.min(left.west, right.west),
    south: Math.min(left.south, right.south),
    east: Math.max(left.east, right.east),
    north: Math.max(left.north, right.north)
  });
}

/** @param {Bounds | null} bounds */
function boundsCenter(bounds) {
  const normalized = normalizeBounds(bounds);
  return normalized
    ? [round((normalized.west + normalized.east) / 2, 6), round((normalized.south + normalized.north) / 2, 6)]
    : null;
}
