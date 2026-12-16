/**
 * The small maps inside the Where buttons (owner, 28 Nov 2026): the island with its border dotted
 * (All), Northern Ireland and the Republic of Ireland each filled within the island's outline, and
 * the island with no border (All-island, and Pre-partition for elections).
 *
 * Drawn once, offline, on a 24px grid: the island's coast from Natural Earth's land polygons (public
 * domain), Northern Ireland's extent from its boundary in the Irish Grid (EPSG:29902), the island
 * projected to the same grid, both simplified (shapely, 0.45px tolerance) and rounded to 0.1px. They
 * are pictures of the choice, not maps: no line here is published as a boundary. All in
 * currentColor, so they follow the button's text in both themes and on the chosen (green) button.
 */

/** The island's coast. */
const ISLAND = 'M14.9,3L15.4,2.2 18,2 19.3,4.1 18.8,5.1 19.8,5 20.2,5.9 19.5,5.6 19.8,7.2 17.4,8.8 18.6,14.7 17.2,18 17.7,18.5 15.8,19 15.5,18.5 11.8,20.9 10.6,20.6 10.8,21.4 9.2,22.2 5.6,22.7 6.7,21.7 4.7,22.1 6.5,20.6 3.9,20.9 5.5,19.2 3.9,18.7 5.9,18.5 5.5,17.6 6.5,16.8 9.3,16.1 8.7,15.7 5.5,16.7 7.6,13.8 8.9,13.2 5,12 5,11.2 6.3,10.9 5.7,10.2 6.8,9.8 5.7,9.5 5.9,8.2 5.2,7.5 6.9,7 10.2,7.5 10,6.9 11.6,5.2 9.5,5 10.8,3.9 11.1,2.4 13.1,1.8 13.1,3.4 14.2,1.2 15.3,1.9Z';
/** Northern Ireland. */
const NI = 'M14,3L18,2 19.3,4.1 18.7,5.1 20,5.2 20.2,6.2 19.4,5.7 19.9,6.6 19.8,7.2 18.5,8.4 16.5,8.6 15.1,6.5 14.6,7.1 14.8,7.5 14.4,8.1 13.5,8.1 11.5,6.3 12,5.8 13,5.4 12.2,4.9 13.5,4.7Z';
/** The Republic of Ireland. */
const ROI = 'M17.8,8.2L17.4,9.1 18.6,14.7 17.2,18 17.7,18.5 15.8,19 15.5,18.5 11.8,20.9 10.6,20.6 10.6,21.5 7.5,22.7 5.6,22.7 6.5,21.6 4.7,22.1 6.5,20.6 3.9,20.9 5.5,19.2 3.9,18.7 5.9,18.5 5.5,17.6 6.5,16.8 9.3,16.1 8.7,15.7 5.5,16.7 7.6,13.8 8.9,13.2 5,12 5,11.2 6.3,10.9 5.7,10.2 6.8,9.8 5.7,9.5 5.9,8.2 5.3,7.3 10.2,7.5 10,6.9 11.6,5.2 9.5,5 10.8,3.9 11.1,2.4 13.1,1.8 13.1,3.4 14.2,1.2 15.3,1.9 13.9,3.1 13.5,4.7 12.3,4.9 13,5.4 11.4,6.2 13.5,8.1 14.4,8.1 14.8,7.5 14.6,7.1 15.1,6.5 16.5,8.6Z';
/** The land border, from Carlingford Lough to Lough Foyle. */
const BORDER = 'M17.8,8.2L16.5,8.6 15.1,6.5 14.6,7.1 14.8,7.5 14.4,8.1 13.5,8.1 11.5,6.3 12,5.8 13,5.4 12.3,4.9 13.5,4.7 13.9,3.1 14.6,2.9';

const coast = (/** @type {string} */ extra = '') => `<path d="${ISLAND}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"${extra}/>`;

/** Each icon's drawing, by name: the whole map's, and each jurisdiction's `icon` (data/registries/jurisdictions.json; registries-jurisdictions.test). @type {Record<string, string>} */
const DRAWINGS = {
  all: `${coast()}<path d="${BORDER}" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-dasharray="0.1 1.9"/>`,
  ni: `${coast(' opacity=".5"')}<path d="${NI}" fill="currentColor"/>`,
  roi: `${coast(' opacity=".5"')}<path d="${ROI}" fill="currentColor"/>`,
  island: coast(),
};

/**
 * A Where button's icon: 'all' (the island, border dotted), 'ni', 'roi' or 'island'; '' for a name
 * it does not draw.
 * @param {string} name
 * @returns {string}
 */
export function scopeIcon(name) {
  const drawing = DRAWINGS[name];
  return drawing ? `<svg class="cn-scope-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${drawing}</svg>` : '';
}
