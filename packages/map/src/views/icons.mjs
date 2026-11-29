/**
 * The stroke icons the map app draws (Lucide, ISC licence): 24px grid, 2px round strokes,
 * currentColor. The catalogue's icon() (packages/map/src/catalogue/icons.js) draws every one of
 * its Lucide icons with strokeIconSvg; the icons the views here need live in this module, so a
 * view and the catalogue draw them from the same paths.
 */

/** Lucide 'maximize': the frame every zoom-to button draws (catalogue rows, layer cards, the timeline's changes). */
export const ZOOM_ICON_PATHS = '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>';

/**
 * Lucide 'rotate-ccw', 'chevron-left', 'play', 'pause', 'chevron-right' and 'download': the SVG
 * transfers view's controls (packages/map/src/stv-transfers.mjs).
 */
export const TRANSFERS_ICON_PATHS = Object.freeze({
  restart: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  previous: '<path d="m15 18-6-6 6-6"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
});

/**
 * A stroke icon's SVG.
 * @param {string} paths its SVG paths (trusted markup from this module or the catalogue's table)
 * @param {string} cls
 * @returns {string}
 */
export function strokeIconSvg(paths, cls) {
  return `<svg aria-hidden="true" class="${cls}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24">${paths}</svg>`;
}
