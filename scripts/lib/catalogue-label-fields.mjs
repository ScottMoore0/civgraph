/**
 * The label property is the catalogue's: what a map's labels are read from is said once, in
 * data/database/maps.json, and the render record (render/metadata/maps-test.json), which the map
 * draws from, follows it. Until 20 Dec 2026 the two were edited apart, so a map's Details page
 * could name one attribute (or none, or one its data does not have) while its labels showed
 * another (Phelim Birch's review, 1 Dec 2026: "Label property in details page isn't what's actually
 * being used for the labels. Can you make sure all these are synced").
 *
 * maps.json says one of three things:
 *   - labelProperty "NAME": labels are read from NAME, and Details says so;
 *   - labelProperty null: the map has no labels, by decision;
 *   - no labelProperty at all: nothing has been decided, and the render record's stands.
 * Pure: scripts/build/sync-catalogue-display-fields.mjs applies it and its --check holds it.
 */

/** @typedef {{ labelProperty?: unknown, labelPropertyFallbacks?: unknown }} LabelFields */

/**
 * The label fields a layer's render record should have, or null when it has them already (or the
 * catalogue has decided nothing). A layer whose property changes loses its old fallbacks: they were
 * chosen for the attribute it no longer uses.
 * @param {Record<string, unknown>} map the map's record in maps.json
 * @param {LabelFields} layer its render record
 * @returns {{ labelProperty: string | null, labelPropertyFallbacks: string[] } | null}
 */
export function labelFieldsFromCatalogue(map, layer) {
  if (!Object.hasOwn(map, 'labelProperty')) return null;
  const said = map['labelProperty'];
  const wanted = typeof said === 'string' && said.trim() ? said : null;
  const current = typeof layer.labelProperty === 'string' && layer.labelProperty ? layer.labelProperty : null;
  const fallbacks = Array.isArray(layer.labelPropertyFallbacks) ? /** @type {string[]} */ (layer.labelPropertyFallbacks) : [];
  if (wanted === current && (wanted || !fallbacks.length)) return null;
  return { labelProperty: wanted, labelPropertyFallbacks: [] };
}
