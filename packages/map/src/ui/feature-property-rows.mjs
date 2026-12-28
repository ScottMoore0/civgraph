/**
 * The rows of a clicked feature's "All Properties" list (packages/map/src/ui/feature-info.js).
 *
 * The fields a map's labels are drawn from always come first, and are never left out (Phelim
 * Birch, 23 Dec 2026: clicking St. Peter's, Cork, on a Paddy Matthews map did not list the field
 * its label comes from). Until then the list dropped every field called Name, name or NAME,
 * because the feature's name already heads the panel, so on about one map in nine the label's
 * own field was missing. The English label field leads, then the Irish one and the Ulster-Scots
 * one where the map has them; then the feature's other fields, less row ids and GIS bookkeeping.
 * A value that is only a folder or file on somebody's computer is never listed: two publishers'
 * files carry their staff's own paths (28 Dec 2026).
 */
import { isLocalPath } from '../../../core/src/internal-notes.mjs';

/** Fields the list leaves out unless a map's labels come from them. */
export const PANEL_EXCLUDED_KEYS = Object.freeze(['Name', 'name', 'NAME', 'Area', 'area', 'AREA',
  'Perimeter', 'perimeter', 'PERIMETER', 'geometry',
  'minElev_m', 'maxElev_m', 'meanElev_m', 'minElev_ft', 'maxElev_ft', 'meanElev_ft']);

/**
 * Row ids the tiles carry for the renderer (civ_fid, OBJECTID, FID, a numeric id) and GIS
 * bookkeeping fields mean nothing to a reader: "civ_fid 35.00" was the first line a reader opened.
 * @param {string} key
 * @param {unknown} value
 */
export function isInternalKey(key, value) {
  return /^(civ_fid|area_id|fid|objectid(_\d+)?|ogc_fid|shape_{1,2}(area|length|leng)|globalid|st_area\(shape\)|st_length\(shape\))$/i.test(key)
    || (key === 'id' && (typeof value === 'number' || /^\d+$/.test(String(value))));
}

/** Ulster-Scots name fields: OpenStreetMap's name:sco, and fields named for Ulster-Scots. */
const ULSTER_SCOTS_KEY = /^(name[:_]sco|.*ulster[ _-]?scots.*|.*_sco)$/i;

/**
 * A layer's Ulster-Scots name field, where its data has one.
 * @param {{ popupProperties?: unknown, categoricalProperties?: unknown } | null | undefined} layer
 * @param {Record<string, unknown>} [props] the clicked feature's properties
 * @returns {string}
 */
export function ulsterScotsField(layer, props = {}) {
  const keys = [
    ...(Array.isArray(layer?.popupProperties) ? layer.popupProperties : []),
    ...(Array.isArray(layer?.categoricalProperties) ? layer.categoricalProperties : []),
    ...Object.keys(props || {})
  ];
  return /** @type {string | undefined} */ (keys.find((key) => typeof key === 'string' && ULSTER_SCOTS_KEY.test(key))) || '';
}

/**
 * @typedef {{ key: string, value: unknown, label?: 'en' | 'ga' | 'sco' }} PropertyRow
 * @typedef {{ english?: string | string[], irish?: string, ulsterScots?: string }} LabelFields  english: the label
 *   field, or it and its fallbacks in order (the first the feature has is the one its label shows)
 */

/**
 * The rows to list: the label fields first (each with its language), then the rest.
 * @param {Record<string, unknown>} props
 * @param {LabelFields} labelFields
 * @returns {PropertyRow[]}
 */
export function panelPropertyRows(props, labelFields) {
  // Unlike present() in the UI templates' parts, false is listed (a field can say no) and objects are not.
  const listable = (/** @type {unknown} */ value) => value !== null && value !== undefined && value !== '' && typeof value !== 'object' && !isLocalPath(value);
  /** @type {PropertyRow[]} */
  const rows = [];
  const listed = new Set();
  const englishKeys = Array.isArray(labelFields.english) ? labelFields.english : [labelFields.english];
  const english = englishKeys.find((key) => typeof key === 'string' && key && listable(props[key]));
  for (const [lang, key] of /** @type {Array<['en' | 'ga' | 'sco', string | undefined]>} */ ([['en', english], ['ga', labelFields.irish], ['sco', labelFields.ulsterScots]])) {
    if (!key || listed.has(key) || !listable(props[key])) continue;
    listed.add(key);
    rows.push({ key, value: props[key], label: lang });
  }
  for (const [key, value] of Object.entries(props)) {
    if (listed.has(key) || PANEL_EXCLUDED_KEYS.includes(key) || isInternalKey(key, value) || !listable(value)) continue;
    rows.push({ key, value });
  }
  return rows;
}
