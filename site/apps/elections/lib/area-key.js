/**
 * The areas of a boundary map a contest fills, as keys, and the MapLibre expressions that read them.
 *
 * An area is found by its label (upper case), except where two areas of the map have the same one:
 * Roscommon and Westmeath each had an electoral area named Athlone in 2009, and joined by name both
 * were filled with Westmeath's result. The bundle marks such a contest `featureNameShared`
 * (packages/map/src/election/area-join.mjs, which the main map joins by); its areas are found by the
 * tiles' feature id, the layer's `promoteId`, instead.
 *
 * Pure: no DOM, no map. Expressions are plain arrays.
 */

/**
 * The part of a layer record the join reads.
 * @typedef {{ labelProperty?: string, label_property?: string, promoteId?: string }} JoinLayer
 */

/** Before a feature id in a key: no label begins with it. */
const BY_ID = '\u0000id:';

/** The key of an area found by its feature id. @param {unknown} id */
export const areaIdKey = (id) => `${BY_ID}${id}`;

/** The key of an area found by its label. @param {unknown} label */
export const areaLabelKey = (label) => String(label ?? '').toUpperCase();

/**
 * The keys of a contest's areas, the first its own: none when it is on no area of the map, or when
 * its area shares its name and the bundle gives no id (better no fill than another area's).
 * @param {{ [field: string]: unknown }} r a bundle's result
 * @returns {string[]}
 */
export function contestAreaKeys(r) {
  if (!r['featureName']) return [];
  const list = (/** @type {unknown} */ v) => (Array.isArray(v) ? v : []);
  const keys = r['featureNameShared']
    ? [r['featureId'], ...list(r['featureIds'])].filter((id) => id !== null && id !== undefined && id !== '').map(areaIdKey)
    : [r['featureName'], ...list(r['featureNames'])].map(areaLabelKey);
  return [...new Set(keys)];
}

/** The property a layer's areas are labelled by. @param {JoinLayer} rec */
export const areaLabelProperty = (rec) => rec.labelProperty || rec.label_property || 'name';

/**
 * A MapLibre expression with each area's value by its key, and `fallback` for the others. Ids are
 * asked first; a layer that names no id property (promoteId) has only its labels.
 * @template V, F
 * @param {JoinLayer} rec @param {Iterable<[string, V]>} values @param {F} fallback
 * @returns {F | unknown[]}
 */
export function areaExpression(rec, values, fallback) {
  /** @type {unknown[]} */ const ids = [];
  /** @type {unknown[]} */ const labels = [];
  for (const [key, value] of values) {
    if (key.startsWith(BY_ID)) ids.push(key.slice(BY_ID.length), value); else labels.push(key, value);
  }
  const byLabel = labels.length ? ['match', ['upcase', ['to-string', ['get', areaLabelProperty(rec)]]], ...labels, fallback] : fallback;
  if (!ids.length || !rec.promoteId) return byLabel;
  return ['match', ['to-string', ['get', rec.promoteId]], ...ids, byLabel];
}

/**
 * The value of one area of the tiles, read as areaExpression reads it.
 * @template V
 * @param {JoinLayer} rec @param {Map<string, V> | undefined} values @param {Record<string, unknown> | null | undefined} properties
 * @returns {V | undefined}
 */
export function areaValue(rec, values, properties) {
  const byId = rec.promoteId ? values?.get(areaIdKey(properties?.[rec.promoteId])) : undefined;
  return byId ?? values?.get(areaLabelKey(properties?.[areaLabelProperty(rec)]));
}
