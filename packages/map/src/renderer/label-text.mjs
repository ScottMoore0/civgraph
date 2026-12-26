/**
 * What a map label says and where it sits: the styling plan's label choices (OT22, approved by
 * Phelim Birch 21 Nov and the owner 23 Nov 2026; plan PLAN.md section 7). Pure: no DOM, no fetch.
 *
 *   - Title case at display time: an all-caps official name ("MALONE UPPER (MAIN PORTION)") is
 *     drawn "Malone Upper (Main Portion)", and so are the capitals words of a name that mixes
 *     cases ("St ANNE'S" -> "St Anne's"). Only the drawn label changes: the data, the details
 *     pane, search and downloads keep the official form (packages/core/src/place-name-case.mjs).
 *   - Bilingual labels: the English name first, the Irish name on a second, smaller italic line,
 *     for a layer whose data carries one (assets/i18n/place-name-fields.json). The map shows it
 *     for every reader (labels.js irishSecondLineField; owner, 24 Nov 2026).
 *   - Label points: a layer's label-point file (labelPointsUrl, built by
 *     packages/maps-pipeline/src/tiles/label-points.mjs) gives each area one point inside it, and
 *     its area, so a label sits inside its area and larger areas are placed first.
 */
import { titleCaseCaps } from '../../../core/src/place-name-case.mjs';
import { SITE } from '../../../config/src/config.js';

const REPLACEMENT_CHAR = '�';

/** @typedef {{ primary: string, secondary: string }} LabelLines */

/**
 * The two lines of a label: the English name, title-cased, and under it the Irish name when the
 * layer has one that says something else. A name the source spoiled (U+FFFD where a fada was
 * lost) is left off rather than drawn broken; with no English name the Irish one is the label.
 * @param {string} english  the cleaned value of the layer's label field
 * @param {string} irish    the cleaned value of its Irish-name field ('' when none)
 * @returns {LabelLines}
 */
export function bilingualLines(english, irish) {
  const primary = titleCaseCaps(String(english || '').trim());
  let secondary = titleCaseCaps(String(irish || '').trim().normalize('NFC'));
  if (secondary.includes(REPLACEMENT_CHAR)) secondary = '';
  if (!primary) return { primary: secondary, secondary: '' };
  if (secondary && secondary.toLowerCase() === primary.toLowerCase()) secondary = '';
  return { primary, secondary };
}

/** One area's label point. @typedef {{ lngLat: [number, number], area: number }} LabelPoint */

/**
 * A label-point file (a GeoJSON FeatureCollection of points with `id` and `area_m2`) as
 * feature id -> point. Features without an id or finite coordinates are skipped.
 * @param {{ features?: Array<{ properties?: Record<string, unknown> | null, geometry?: { coordinates?: unknown } | null }> } | null | undefined} doc
 * @returns {Map<string, LabelPoint>}
 */
export function indexLabelPoints(doc) {
  /** @type {Map<string, LabelPoint>} */
  const out = new Map();
  for (const f of doc?.features || []) {
    const id = f?.properties?.['id'];
    const c = f?.geometry?.coordinates;
    if (id === undefined || id === null || !Array.isArray(c)) continue;
    const lng = Number(c[0]);
    const lat = Number(c[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    out.set(String(id), { lngLat: [lng, lat], area: Number(f?.properties?.['area_m2']) || 0 });
  }
  return out;
}

const DATA_ORIGIN = `${SITE.dataOrigin}/`;

/**
 * The address to fetch a layer's label-point file from ('' when it has none): its labelPointsUrl,
 * through the dev server's /_r/ proxy on localhost, because the bucket's CORS rules do not admit
 * localhost (as approximate-segments.js does for its files).
 * @param {{ labelPointsUrl?: unknown } | null | undefined} layer
 * @param {Pick<Location, 'hostname' | 'origin'> | null} [loc]
 * @returns {string}
 */
export function resolveLabelPointsUrl(layer, loc = (typeof location !== 'undefined' ? location : null)) {
  const url = layer?.labelPointsUrl;
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return '';
  if (loc?.hostname === 'localhost' && url.startsWith(DATA_ORIGIN)) return `${loc.origin}/_r/${url.slice(DATA_ORIGIN.length)}`;
  return url;
}
