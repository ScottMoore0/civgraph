/**
 * Pure parser and formatter for the map app's #fit=<mapId>:<feature> hash parameter
 * (architecture rules R8, R12).
 *
 * Used by Elections app deep links (/maps/#layers=<mapId>&fit=<mapId>:<feature>) so the map
 * loads the full boundary layer and frames the requested constituency or area cleanly.
 */

/**
 * @typedef {{ mapId: string, feature: string }} FitTarget
 */

/**
 * Parse a #fit= parameter value of the form "<mapId>:<feature>".
 * Splits on the first colon so feature names containing punctuation stay intact.
 * @param {string | null | undefined} raw
 * @returns {FitTarget | null}
 */
export function parseFitParam(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const colon = text.indexOf(':');
  if (colon <= 0) return null;
  const mapId = text.slice(0, colon).trim();
  const feature = text.slice(colon + 1).trim();
  if (!mapId || !feature) return null;
  return { mapId, feature };
}

/**
 * Format a map id and feature name into a #fit= parameter value.
 * @param {string | null | undefined} mapId
 * @param {string | null | undefined} feature
 * @returns {string}
 */
export function formatFitParam(mapId, feature) {
  const m = String(mapId || '').trim();
  const f = String(feature || '').trim();
  return m && f ? `${m}:${f}` : '';
}
