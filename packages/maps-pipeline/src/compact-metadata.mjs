// @ts-check
/**
 * Compact one-line-per-record JSON formatting and lossless default-pruning for
 * `render/metadata/maps-test.json` and `render/metadata/cdn-upload-manifest.json`.
 *
 * Keeps git diffs readable (one compact JSON line per layer or CDN asset) while removing
 * megabytes of indentation and repeated default/derived fields that readers already resolve
 * from defaults or top-level layer properties.
 */

const LEGACY_MAX_GITHUB_BYTES = 99614720;

/**
 * Default `labelStyle` keys filled by `packages/map/src/renderer/labels.js` (`getLabelStyle`).
 * `haloWidth` (`1.4` default vs `1.2` in metadata) and `selectedColor` (`MAP_COLOURS.labelSelected`
 * vs `#111827` in metadata) are deliberately excluded so `getLabelStyle()` produces identical output.
 * @type {Record<string, string | number>}
 */
export const DEFAULT_LABEL_STYLE_FIELDS = Object.freeze({
  hoverColor: '#ff7a1a',
  haloColor: '#ffffff',
  haloBlur: 0,
  fontSize: 12,
  fontWeight: 'bold',
  maxWidth: 14,
  lineHeight: 1.25
});

/**
 * Identity, bilingual, and administrative code columns always retained in `categoricalValues`
 * alongside each layer's own `labelProperty`, `labelPropertyFallbacks`, `idProperty`,
 * `promoteId`, and `labelCanonicalProperty`.
 */
export const RETAINED_CATEGORICAL_VALUE_FIELDS = new Set([
  'ENGLISH',
  'GAEILGE',
  'IRISH',
  'COUNTY',
  'COUNTYNAME',
  'AdministrativeArea',
  'NUTS_ID',
  'NUTS_ID_2016',
  'ITL_ID',
  'ITL1_ID',
  'ITL2_ID'
]);

const NULL_PRUNABLE_FIELDS = ['dateAdded', 'dateEffective', 'labelMaxZoom'];
const EMPTY_ARRAY_PRUNABLE_FIELDS = ['numericProperties'];

/**
 * Prune redundant default, null/empty, and derived fields from a single `maps-test.json` layer
 * record without changing any rendered output or breaking any consumer/validator.
 *
 * Fields required by `data/registries/layer-types.json` (`group`, `description`, `references`,
 * `labelPropertyFallbacks`, `labelStyle`) are always preserved.
 *
 * @template {Record<string, unknown>} T
 * @param {T} layer
 * @returns {T}
 */
export function pruneLayerMetadataDefaults(layer) {
  if (!layer || typeof layer !== 'object') return layer;
  /** @type {Record<string, unknown>} */
  const out = { ...layer };

  for (const key of NULL_PRUNABLE_FIELDS) {
    if (out[key] === null) delete out[key];
  }
  for (const key of EMPTY_ARRAY_PRUNABLE_FIELDS) {
    if (Array.isArray(out[key]) && out[key].length === 0) delete out[key];
  }

  // `getLabelStyle()` fills defaults and draws text in the layer's line colour (`style.color`).
  // Keep `labelStyle` as `{}` when all keys match defaults so `layer-types.json` requiredFields hold.
  const rawLabelStyle = out['labelStyle'];
  if (rawLabelStyle && typeof rawLabelStyle === 'object' && !Array.isArray(rawLabelStyle)) {
    const styleObj = out['style'] && typeof out['style'] === 'object' && !Array.isArray(out['style'])
      ? /** @type {Record<string, unknown>} */ (out['style'])
      : null;
    /** @type {Record<string, unknown>} */
    const compactLabelStyle = {};
    for (const [k, v] of Object.entries(rawLabelStyle)) {
      if (k === 'color' && styleObj && v === styleObj['color']) continue;
      if (Object.hasOwn(DEFAULT_LABEL_STYLE_FIELDS, k) && v === DEFAULT_LABEL_STYLE_FIELDS[k]) continue;
      compactLabelStyle[k] = v;
    }
    out['labelStyle'] = compactLabelStyle;
  }

  // Prune `tilePackage` keys that duplicate top-level fields or constant legacy defaults.
  const rawTilePackage = out['tilePackage'];
  if (rawTilePackage && typeof rawTilePackage === 'object' && !Array.isArray(rawTilePackage)) {
    /** @type {Record<string, unknown>} */
    const tp = { ...rawTilePackage };
    if (tp['preferred'] === true) delete tp['preferred'];
    if (tp['maxGithubBytes'] === LEGACY_MAX_GITHUB_BYTES) delete tp['maxGithubBytes'];
    if (typeof tp['cdnUrl'] === 'string' && tp['cdnUrl'] === out['tileUrl']) delete tp['cdnUrl'];
    const localPath = typeof tp['localPath'] === 'string' ? tp['localPath'] : '';
    if (localPath && tp['localUrl'] === `/${localPath}`) delete tp['localUrl'];
    if (localPath && tp['url'] === `/${localPath}`) delete tp['url'];
    if (typeof tp['fallback'] === 'string' && (tp['fallback'] === out['tiles'] || tp['fallback'] === out['tilesFallback'])) {
      delete tp['fallback'];
    }
    out['tilePackage'] = tp;
  }

  // Retain `categoricalValues` only on non-alias layers and only for identity/label/code columns.
  // `categoricalProperties` is kept intact so field-name lookups (e.g. Irish second-line labels)
  // continue to see every categorical column name.
  const rawCatValues = out['categoricalValues'];
  if (rawCatValues && typeof rawCatValues === 'object' && !Array.isArray(rawCatValues)) {
    if (out['aliasOf'] || out['cloneOf']) {
      delete out['categoricalValues'];
    } else {
      const fallbacks = Array.isArray(layer['labelPropertyFallbacks']) ? layer['labelPropertyFallbacks'] : [];
      const keep = new Set([
        out['labelProperty'],
        ...fallbacks,
        out['idProperty'],
        out['promoteId'],
        out['labelCanonicalProperty']
      ].filter((value) => typeof value === 'string' && value.length > 0));
      /** @type {Record<string, unknown>} */
      const kept = {};
      for (const [k, v] of Object.entries(rawCatValues)) {
        if (keep.has(k) || RETAINED_CATEGORICAL_VALUE_FIELDS.has(k)) kept[k] = v;
      }
      if (Object.keys(kept).length > 0) out['categoricalValues'] = kept;
      else delete out['categoricalValues'];
    }
  }

  if (Array.isArray(out['categoricalProperties']) && out['categoricalProperties'].length === 0) {
    delete out['categoricalProperties'];
  }

  return /** @type {T} */ (out);
}

/**
 * Serialize a top-level JSON object with one compact JSON line per item in each named array
 * or plain-object map collection (`collectionKeys`), eliminating multi-megabyte indentation while
 * preserving clean line-oriented git diffs.
 *
 * @param {Record<string, unknown>} doc
 * @param {readonly string[]} collectionKeys
 * @returns {string}
 */
export function formatCompactCollectionJson(doc, collectionKeys) {
  const expanded = new Set(collectionKeys);
  const parts = [];
  for (const [key, value] of Object.entries(doc)) {
    if (expanded.has(key) && Array.isArray(value)) {
      if (value.length === 0) {
        parts.push(`${JSON.stringify(key)}:[]`);
      } else {
        const rows = value.map((entry) => JSON.stringify(entry)).join(',\n');
        parts.push(`${JSON.stringify(key)}:[\n${rows}\n]`);
      }
    } else if (expanded.has(key) && value && typeof value === 'object') {
      const entries = Object.entries(value);
      if (entries.length === 0) {
        parts.push(`${JSON.stringify(key)}:{}`);
      } else {
        const rows = entries.map(([entryKey, entryVal]) => `${JSON.stringify(entryKey)}:${JSON.stringify(entryVal)}`).join(',\n');
        parts.push(`${JSON.stringify(key)}:{\n${rows}\n}`);
      }
    } else {
      parts.push(`${JSON.stringify(key)}:${JSON.stringify(value)}`);
    }
  }
  return `{\n${parts.join(',\n')}\n}\n`;
}

/**
 * Normalize and format a `maps-test.json` document into compact one-line-per-layer JSON.
 *
 * @param {Record<string, unknown> & { layers?: Record<string, unknown>[] }} doc
 * @returns {string}
 */
export function formatMapsTestJson(doc) {
  const next = Array.isArray(doc.layers)
    ? { ...doc, layers: doc.layers.map((layer) => pruneLayerMetadataDefaults(layer)) }
    : doc;
  return formatCompactCollectionJson(next, ['layers']);
}
