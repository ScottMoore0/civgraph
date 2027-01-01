/**
 * Icons for the rebuilt catalogue: Lucide (ISC licence), drawn the way the rest of the site draws
 * them (packages/map/src/ui-controller.js, lucideIcon) -- 24px grid, 2px round strokes, currentColor. The four
 * section icons are the same paths as the current pane's section bar.
 */
import { CUSTOM_ICONS, CUSTOM_ICONS_24 } from './custom-icons.js';
import { SHELF_COLOURS } from '../views/colours.mjs';
import { ZOOM_ICON_PATHS, strokeIconSvg } from '../views/icons.mjs';

/** Lucide icon name -> its SVG markup. @type {Record<string, string>} */
const PATHS = {
  // Sections, as in the current pane
  // Owner-supplied, 17 Nov 2026, drawn on the same 24px grid.
  'historic-maps': '<path d="M4 2.5V4M4 20v1.5M20 2.5V4M20 20v1.5"/><rect x="2" y="4" width="4" height="16" rx="2"/><rect x="18" y="4" width="4" height="16" rx="2"/><path d="M6 6c2 .8 4 .8 6 0s4-.8 6 0"/><path d="M6 18c2 .8 4 .8 6 0s4-.8 6 0"/><path d="M15 10.5c0 2.2-3 5-3 5s-3-2.8-3-5a3 3 0 0 1 6 0z"/><path d="M12 10.5h0"/>',
  vote: '<path d="m9 12 2 2 4-4"/><path d="M5 7c0-1.1.9-2 2-2h10a2 2 0 0 1 2 2v12H5V7Z"/><path d="M22 19H2"/>',
  map: '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/><path d="M15 5.764v15"/><path d="M9 3.236v15"/>',
  'book-open': '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  table: '<path d="M12 3v18"/><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>',
  // Book categories, as in the current pane
  'clipboard-list': '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
  landmark: '<path d="M10 18v-7"/><path d="M11.12 2.198a2 2 0 0 1 1.76.006l7.866 3.847c.476.233.31.949-.22.949H3.474c-.53 0-.695-.716-.22-.949z"/><path d="M14 18v-7"/><path d="M18 18v-7"/><path d="M3 22h18"/><path d="M6 18v-7"/>',
  'chart-column': '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  scale: '<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
  library: '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>',
  // Shelves
  'layout-grid': '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  house: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
  castle: '<path d="M10 5V3"/><path d="M14 5V3"/><path d="M15 21v-3a3 3 0 0 0-6 0v3"/><path d="M18 3v8"/><path d="M18 5H6"/><path d="M22 11H2"/><path d="M22 9v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9"/><path d="M6 3v8"/>',
  building: '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/>',
  droplets: '<path d="M7 16.3c2.2 0 4-1.83 4-4.05 0-1.16-.57-2.26-1.71-3.19S7.29 6.75 7 5.3c-.29 1.45-1.14 2.84-2.29 3.76S3 11.1 3 12.25c0 2.22 1.8 4.05 4 4.05z"/><path d="M12.56 6.6A10.97 10.97 0 0 0 14 3.02c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.91 4.97"/>',
  leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
  mountain: '<path d="m8 3 4 8 5-5 5 15H2L8 3z"/>',
  split: '<path d="M16 3h5v5"/><path d="M8 3H3v5"/><path d="M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3"/><path d="m15 9 6-6"/>',
  // Actions
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  menu: '<path d="M4 12h16"/><path d="M4 6h16"/><path d="M4 18h16"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  'eye-off': '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
  download: '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  ellipsis: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'chevron-left': '<path d="m15 18-6-6 6-6"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  maximize: ZOOM_ICON_PATHS,
  quote: '<path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/>',
  columns: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/>',
  crosshair: '<circle cx="12" cy="12" r="10"/><path d="M22 12h-4"/><path d="M6 12H2"/><path d="M12 6V2"/><path d="M12 22v-4"/>',
  layers: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/>',
  'map-pin': '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  'file-text': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  sliders: '<path d="M21 4h-7"/><path d="M10 4H3"/><path d="M21 12h-9"/><path d="M8 12H3"/><path d="M21 20h-5"/><path d="M12 20H3"/><path d="M14 2v4"/><path d="M8 10v4"/><path d="M16 18v4"/>',
  // The filter button beside the section tabs, and the Provider list's order (owner, 28 Nov 2026).
  funnel: '<path d="M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z"/>',
  'arrow-down': '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  'arrow-left-right':'<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>',
};

/**
 * An icon's SVG markup: a CivGraph icon when one has the name, else Lucide's (the map icon when neither does).
 * @param {string} name
 * @param {string} [cls]
 * @returns {string}
 */
export function icon(name, cls = 'cn-icon') {
  // The hand-drawn icons (custom-icons.js) are drawn on a 512px grid and filled.
  if (CUSTOM_ICONS[name]) return `<svg aria-hidden="true" class="${cls}" fill="currentColor" viewBox="0 0 512 512">${CUSTOM_ICONS[name]}</svg>`;
  // His Statistics icons are drawn on the 24px grid with 1.4px strokes.
  if (CUSTOM_ICONS_24[name]) return `<svg aria-hidden="true" class="${cls}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24">${CUSTOM_ICONS_24[name]}</svg>`;
  return strokeIconSvg(PATHS[name] || /** @type {string} */ (PATHS['map']), cls);
}

/** Each shelf's icon and colour: the colour marks the shelf's icon and heading, nothing else. */
/** @type {Record<string, [string, string]>} [icon name, colour] by shelf id */
export const SHELF_LOOK = {
  'land-divisions': ['open-atlas', SHELF_COLOURS['land-divisions']],
  'government-and-administration': ['landmark', SHELF_COLOURS['government-and-administration']],
  'elections-and-representation': ['vote', SHELF_COLOURS['elections-and-representation']],
  'people-and-places': ['users', SHELF_COLOURS['people-and-places']],
  'planning-and-property': ['cadastral-map', SHELF_COLOURS['planning-and-property']],
  transport: ['route', SHELF_COLOURS.transport],
  'heritage-and-culture': ['castle-harp', SHELF_COLOURS['heritage-and-culture']],
  'local-services-and-amenities': ['building', SHELF_COLOURS['local-services-and-amenities']],
  water: ['droplets', SHELF_COLOURS.water],
  'environment-and-land-use': ['leaf', SHELF_COLOURS['environment-and-land-use']],
  'earth-and-terrain': ['mountain', SHELF_COLOURS['earth-and-terrain']],
  'regional-divides': ['split', SHELF_COLOURS['regional-divides']],
  environment: ['leaf', SHELF_COLOURS.environment],
};

/** A shelf's icon in a section that renames it (view-maps.js shelfName): under Boundaries, the
 * census and statistical areas. */
/** @type {Record<string, Record<string, string>>} */
export const SHELF_ICON_IN = { boundaries: { 'people-and-places': 'census-statistics' } };

/** Shelves a section shows as one (Phelim Birch's review, 2026-10-11): Boundaries has a few rows
 * on each of these, so they share an Environment shelf there. Water is not merged: its boundary
 * rows have a Water shelf of their own, as in Places & routes (his comment of 15 Nov 2026). */
/** @type {Record<string, Record<string, { name: string, shelves: string[], before?: string }>>} */
export const MERGED_SHELVES = {
  boundaries: { environment: { name: 'Environment', shelves: ['local-services-and-amenities', 'environment-and-land-use', 'earth-and-terrain'], before: 'water' } },
};

/** Sections that list their rows straight, with no shelf or subject headings. */
export const FLAT_SECTIONS = new Set(['historic']);

/** A category of the Statistics section, as a shelf: its id. @param {string} category */
export const categoryShelfId = (category) => `statistics-${category}`;

/**
 * Each series of the Statistics section: the icon for it (17 Dec 2026, CUSTOM_ICONS_24).
 * @type {Record<string, string>} icon name by row id
 */
export const STATISTICS_ICONS = {
  'statistics-census-population': 'stat-population',
  'statistics-census-housing': 'stat-housing',
  'statistics-census-birthplace-identity': 'stat-birthplace-identity',
  'statistics-census-language': 'stat-language',
  'statistics-census-health': 'stat-health',
  'statistics-census-education': 'stat-education',
  'statistics-census-work': 'stat-work',
  'statistics-other-mid-year-estimates': 'stat-mid-year-estimates',
  'statistics-other-births-deaths': 'stat-births-deaths',
  'census-statistics-life-expectancy': 'stat-life-expectancy',
  'statistics-other-housing': 'stat-house-prices',
  'statistics-other-health': 'stat-health-services',
  'statistics-other-education': 'stat-schools',
  'census-statistics-recorded-crimes': 'stat-recorded-crimes',
  'statistics-other-benefits': 'stat-benefits',
  'census-statistics-ni-multiple-deprivation-measure': 'stat-deprivation',
  'statistics-other-multiple-deprivation-measure': 'stat-deprivation',
  'roads-and-traffic-psni-road-traffic-collisions': 'stat-road-collisions',
  // The seven rows of maps Phelim Birch moved here from other shelves (Dec 2026) have no drawing of
  // their own yet: each takes the icon of the shelf it came from.
  'water-quality-wfd-status--boundaries': 'droplets',
  'water-quality-pollution-risk--boundaries': 'droplets',
  'water-quality-river-water-quality': 'droplets',
  'water-quality-river-water-quality-south-dublin': 'droplets',
  'flooding-and-coastal-risk-extreme-sea-levels': 'droplets',
  'geophysics-and-geochemical-survey-tellus-rural-soil': 'mountain',
  'municipal-services-and-utilities-authorised-waste-sites': 'building',
  // The Local Government series (the 1901 return of local government electors, w62-1901-cork, and the
  // electors of 1971, w64-harrison) has no drawing of its own yet: it takes the icon of Government &
  // Administration, where the local government boundaries are. The series has had this id since the
  // two were one row (w64-combined); the 1901 return's own id is a statistic of it now.
  'statistics-other-local-government': 'landmark',
};

/** Each category of the Statistics section (Census, Other), as a shelf: its icon. @type {Record<string, string>} */
const STATISTICS_CATEGORY_ICONS = { 'statistics-census': 'stat-section-census', 'statistics-other': 'stat-section-other' };

/** @param {string} id @returns {[string, string] | undefined} */
export const shelfLook = (id) => (STATISTICS_CATEGORY_ICONS[id] ? [STATISTICS_CATEGORY_ICONS[id], SHELF_COLOURS['people-and-places']] : SHELF_LOOK[id]);

/** Book category id -> icon, as in the current pane. */
/** @type {Record<string, string>} */
export const BOOK_CATEGORY_ICONS = {
  'boundary-reports': 'clipboard-list',
  'parliamentary-debates': 'landmark',
  'election-results': 'vote',
  'census-reports': 'chart-column',
  legislation: 'scale',
  other: 'library',
};
