/**
 * Keep site/llms.txt's headline catalogue counts in sync with site/agent/maps-index.json.
 * Called by scripts/build/agent-index.mjs on every build and verified by llms-txt.test.mjs
 * inside npm run check:fast so site/llms.txt cannot drift as maps or statistical overlays change.
 */

/**
 * @typedef {{
 *   count: number,
 *   withGeometry: number,
 *   singleFgb: number,
 *   dataOverlayCount: number,
 * }} LlmsCounts
 */

/**
 * @typedef {{
 *   count?: number,
 *   withGeometry?: number,
 *   dataOverlayCount?: number,
 *   maps?: Array<{ geometry?: unknown }>,
 * }} MapsIndexDoc
 */

/** Public multi-page routes documented in site/llms.txt and verified against the site tree. */
export const LIVE_SITE_ROUTES = Object.freeze([
  '/maps/',
  '/browse/',
  '/catalogue/',
  '/records/',
  '/apps/',
  '/elections/',
  '/lawmakers/',
  '/proni',
  '/qub',
  '/pages/downloads',
  '/pages/api',
  '/pages/census-explorer',
  '/pages/townlands',
  '/pages/about',
  '/pages/status',
]);

/** Format an integer with comma grouping in en-GB / en-US style (deterministic across locales). @param {number} n */
export function formatCount(n) {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Derive the exact llms.txt counts from the built maps-index.json object.
 * @param {MapsIndexDoc} index
 * @returns {LlmsCounts}
 */
export function llmsTxtCountsFromIndex(index) {
  const maps = Array.isArray(index.maps) ? index.maps : [];
  const count = typeof index.count === 'number' ? index.count : maps.length;
  const withGeometry = typeof index.withGeometry === 'number'
    ? index.withGeometry
    : maps.filter((m) => m.geometry).length;
  const singleFgb = maps.length
    ? maps.filter((m) => (/** @type {{ format?: string } | null | undefined} */ (m.geometry))?.format === 'flatgeobuf').length
    : withGeometry;
  const dataOverlayCount = typeof index.dataOverlayCount === 'number' ? index.dataOverlayCount : 0;
  return { count, withGeometry, singleFgb, dataOverlayCount };
}

/**
 * Replace one exact pattern in `text`, throwing if the anchor phrase is missing so drift or
 * accidental rewording is caught immediately at build/test time.
 * @param {string} text
 * @param {RegExp} pattern
 * @param {string} replacement
 * @param {string} label
 * @returns {string}
 */
function replaceExact(text, pattern, replacement, label) {
  if (!pattern.test(text)) {
    throw new Error(`site/llms.txt is missing expected sync anchor (${label})`);
  }
  return text.replace(pattern, replacement);
}

/**
 * Return `text` with all dynamic map/geometry/overlay counts updated to match `counts`.
 * @param {string} text
 * @param {LlmsCounts} counts
 * @returns {string}
 */
export function syncLlmsTxt(text, counts) {
  const total = formatCount(counts.count);
  const withGeom = formatCount(counts.withGeometry);
  const singleFgb = formatCount(counts.singleFgb);
  const overlays = formatCount(counts.dataOverlayCount);

  let out = text;
  out = replaceExact(
    out,
    /[\d,]+ catalogued map layers \((?:[\d,]+) with fetchable geometry\)/,
    `${total} catalogued map layers (${withGeom} with fetchable geometry)`,
    'lead map count',
  );
  out = replaceExact(
    out,
    /[\d,]+ statistical overlays/,
    `${overlays} statistical overlays`,
    'lead statistical overlays count',
  );
  out = replaceExact(
    out,
    /\*\*Statistical overlays\*\* \([\d,]+ tables,/,
    `**Statistical overlays** (${overlays} tables,`,
    'data section statistical overlays count',
  );
  out = replaceExact(
    out,
    /Most layers \([\d,]+ of [\d,]+\) have a single fetchable `\.fgb`\./,
    `Most layers (${singleFgb} of ${total}) have a single fetchable \`.fgb\`.`,
    'single-file .fgb ratio',
  );
  return out;
}
