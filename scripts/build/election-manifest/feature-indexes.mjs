// The boundary layers' feature indexes: which layer an election draws on and whether its index is present.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { FEATURE_INDEX_DIR } from './context.mjs';
import { readJson } from './records.mjs';
/** @typedef {import('./types.mjs').MapLayer} MapLayer */
/** @typedef {import('./types.mjs').FeatureIndex} FeatureIndex */

/**
 * @param {MapLayer[]} layers
 * @returns {Map<string, MapLayer>}
 */
export function buildLayerLookup(layers) {
  /** @type {Map<string, MapLayer>} */
  const lookup = new Map();
  /** @type {Map<string, MapLayer>} */
  const defaultVariantByParent = new Map();
  for (const layer of layers) {
    if (layer.id) lookup.set(layer.id, layer);
    if (layer.sourceMapId) {
      lookup.set(layer.sourceMapId, layer);
      const parentSourceMapId = parentMapIdForVariant(layer.sourceMapId);
      if (parentSourceMapId && !defaultVariantByParent.has(parentSourceMapId)) {
        defaultVariantByParent.set(parentSourceMapId, layer);
      }
    }
  }
  for (const [sourceMapId, layer] of defaultVariantByParent) {
    if (!lookup.has(sourceMapId)) lookup.set(sourceMapId, layer);
  }
  return lookup;
}

/** @param {unknown} sourceMapId */
function parentMapIdForVariant(sourceMapId) {
  const match = String(sourceMapId || '').match(/^(.*)-v\d+$/);
  return match ? match[1] : null;
}

/**
 * Feature index for a layer, following an alias when it has one.
 *
 * Alias layers deliberately carry no geometry of their own -- assembly-areas-1970 is an
 * alias of pc-1970 because the boundaries are identical -- so they never get their own
 * index. The three lookups below used to check only layer.id and layer.sourceMapId, so
 * nine alias layers resolved to no index and their 18 elections matched nothing, while
 * the index they needed was sitting under the alias target the whole time.
 */
/**
 * @param {Map<string, FeatureIndex>} featureIndexes
 * @param {MapLayer | null | undefined} layer
 * @param {string | null} [extraKey]
 * @returns {FeatureIndex | null}
 */
export function featureIndexForLayer(featureIndexes, layer, extraKey = null) {
  if (!layer) return null;
  // A layer with no sourceMapId looks up undefined, which finds nothing.
  const cached = featureIndexes.get(layer.id)
    || featureIndexes.get(/** @type {string} */ (layer.sourceMapId))
    || (layer.aliasTargetLayerId ? featureIndexes.get(layer.aliasTargetLayerId) : null)
    || (extraKey ? featureIndexes.get(extraKey) : null);
  if (cached) return cached;
  // Lazy-load on demand for secondary layers (e.g. referendum/area-results modes in workers).
  const file = path.join(FEATURE_INDEX_DIR, `${layer.id}.json`);
  const aliasFile = layer.aliasOf ? path.join(FEATURE_INDEX_DIR, `${layer.aliasOf}-vector.json`) : null;
  const indexFile = existsSync(file) ? file : aliasFile && existsSync(aliasFile) ? aliasFile : null;
  if (!indexFile) return null;
  const index = readJson(indexFile);
  featureIndexes.set(layer.id, index);
  if (layer.sourceMapId) featureIndexes.set(layer.sourceMapId, index);
  return index;
}

/**
 * @param {MapLayer[]} layers
 * @returns {Map<string, FeatureIndex>}
 */
export function loadFeatureIndexes(layers) {
  /** @type {Map<string, FeatureIndex>} */
  const indexes = new Map();
  for (const layer of layers) {
    const file = path.join(FEATURE_INDEX_DIR, `${layer.id}.json`);
    const aliasFile = layer.aliasOf ? path.join(FEATURE_INDEX_DIR, `${layer.aliasOf}-vector.json`) : null;
    const indexFile = existsSync(file) ? file : aliasFile && existsSync(aliasFile) ? aliasFile : null;
    if (!indexFile) continue;
    const index = readJson(indexFile);
    indexes.set(layer.id, index);
    if (layer.sourceMapId) indexes.set(layer.sourceMapId, index);
  }
  return indexes;
}
