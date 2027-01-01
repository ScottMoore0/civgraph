// @ts-check
/**
 * Pure model for the keyboard-navigable "Features in view" accessible panel (R7, R12).
 *
 * Deduplicates rendered MapLibre features by (layerId, normalized feature name), resolves human-
 * readable labels using layer config fallbacks, caps displayed rows sensibly while reporting the
 * true unique total, and filters by query. No DOM, no MapLibre dependency.
 */
import { defineToggle } from '../../../core/src/state-machine.mjs';

/** Open/closed toggle for the Features in View panel (R7). */
export const FEATURES_IN_VIEW_PANEL = defineToggle('features in view panel', ['closed', 'open']);

export const DEFAULT_FEATURES_IN_VIEW_LIMIT = 100;

const COMMON_NAME_KEYS = [
  'Name', 'name', 'NAME',
  'FinalR_DEA', 'DEA', 'DEANAME', 'WARDNAME', 'LGDNAME',
  'CONSTITUENCY', 'COUNTY', 'PARISH', 'BARONY', 'TITLE', 'title', 'LABEL', 'label',
];

/**
 * @typedef {{
 *   id?: string | number | null | undefined,
 *   mapId?: string | undefined,
 *   layerId?: string | undefined,
 *   layerName?: string | undefined,
 *   geometry?: { type?: string } | null | undefined,
 *   properties?: Record<string, unknown> | null | undefined,
 *   raw?: unknown
 * }} RenderedViewFeature
 */

/**
 * @typedef {{
 *   id?: string,
 *   name?: string,
 *   labelProperty?: string,
 *   labelPropertyFallbacks?: string[]
 * }} ViewLayerMeta
 */

/**
 * @typedef {{
 *   key: string,
 *   layerId: string,
 *   layerName: string,
 *   name: string,
 *   featureId: string | number | null,
 *   geometryType: string,
 *   properties: Record<string, unknown>,
 *   raw: unknown
 * }} FeatureInViewItem
 */

/**
 * Resolve a readable feature name from properties and optional layer metadata.
 * @param {RenderedViewFeature} feature
 * @param {ViewLayerMeta | null | undefined} [layerMeta]
 * @returns {string}
 */
export function resolveFeatureLabel(feature, layerMeta = null) {
  const props = feature?.properties || {};
  /** @type {string[]} */
  const keys = [];
  if (layerMeta?.labelProperty) keys.push(layerMeta.labelProperty);
  if (Array.isArray(layerMeta?.labelPropertyFallbacks)) keys.push(...layerMeta.labelPropertyFallbacks);
  keys.push(...COMMON_NAME_KEYS);

  /** @type {Set<string>} */
  const seen = new Set();
  for (const key of keys) {
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const val = props[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  for (const [key, val] of Object.entries(props)) {
    if (typeof val === 'string' && val.trim() && /(name|title|label|dea|ward|district|constituency|county|townland|parish)/i.test(key)) {
      return val.trim();
    }
  }
  if (feature?.id !== undefined && feature?.id !== null && String(feature.id).trim()) {
    return `Feature ${String(feature.id).trim()}`;
  }
  return 'Unnamed feature';
}

/**
 * Normalize a key part for deduplication across tiled vector fragments.
 * @param {string} value
 * @returns {string}
 */
function normalizeKeyPart(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Deduplicate and cap rendered features currently visible in the viewport.
 * @param {ReadonlyArray<RenderedViewFeature>} rawFeatures
 * @param {{
 *   limit?: number,
 *   getLayerMeta?: (layerId: string) => ViewLayerMeta | null | undefined
 * }} [options]
 * @returns {{
 *   items: FeatureInViewItem[],
 *   totalUnique: number,
 *   truncated: boolean,
 *   layerCount: number
 * }}
 */
export function extractFeaturesInView(rawFeatures, options = {}) {
  const limit = Math.max(1, Number(options.limit) || DEFAULT_FEATURES_IN_VIEW_LIMIT);
  const getLayerMeta = typeof options.getLayerMeta === 'function' ? options.getLayerMeta : () => null;

  /** @type {Map<string, FeatureInViewItem>} */
  const unique = new Map();
  /** @type {Set<string>} */
  const layers = new Set();

  for (const feature of rawFeatures || []) {
    if (!feature) continue;
    const layerId = String(feature.mapId || feature.layerId || '').trim();
    if (!layerId) continue;
    const meta = getLayerMeta(layerId);
    const layerName = String(feature.layerName || meta?.name || layerId).trim();
    const name = resolveFeatureLabel(feature, meta);
    const dedupeKey = `${normalizeKeyPart(layerId)}::${normalizeKeyPart(name)}`;
    layers.add(layerId);
    if (unique.has(dedupeKey)) continue;
    unique.set(dedupeKey, {
      key: dedupeKey,
      layerId,
      layerName,
      name,
      featureId: feature.id ?? null,
      geometryType: String(feature.geometry?.type || ''),
      properties: feature.properties ? { ...feature.properties } : {},
      raw: feature.raw ?? feature,
    });
  }

  const sorted = [...unique.values()].sort((a, b) => (
    a.layerName.localeCompare(b.layerName) || a.name.localeCompare(b.name)
  ));

  return {
    items: sorted.slice(0, limit),
    totalUnique: sorted.length,
    truncated: sorted.length > limit,
    layerCount: layers.size,
  };
}

/**
 * Filter extracted features-in-view items by feature name or layer name.
 * @param {ReadonlyArray<FeatureInViewItem>} items
 * @param {string} query
 * @returns {FeatureInViewItem[]}
 */
export function filterFeaturesInView(items, query) {
  const needle = normalizeKeyPart(query);
  if (!needle) return [...items];
  return items.filter((item) => (
    normalizeKeyPart(item.name).includes(needle)
    || normalizeKeyPart(item.layerName).includes(needle)
  ));
}

/**
 * Build a concise summary status line for screen readers and panel headers.
 * @param {{ shown: number, filteredTotal: number, totalUnique: number, truncated: boolean, isFiltered?: boolean }} stats
 * @returns {string}
 */
export function formatFeaturesInViewSummary({ shown, filteredTotal, totalUnique, truncated, isFiltered = false }) {
  if (totalUnique === 0) return 'No visible features in current view';
  if (filteredTotal === 0) return `0 matches of ${totalUnique} visible features`;
  if (truncated && !isFiltered) return `Showing ${shown} of ${totalUnique} visible features`;
  if (isFiltered || filteredTotal !== totalUnique) return `${filteredTotal} matching of ${totalUnique} visible features`;
  return `${totalUnique} visible ${totalUnique === 1 ? 'feature' : 'features'}`;
}
