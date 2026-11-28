/**
 * A pane that floats over the map, inside its container: the timeline's list of changes, the map
 * legend, a notice. Two fingers on a trackpad over the list of changes zoomed the map instead of
 * scrolling the list (Phelim Birch, 28 Nov 2026): MapLibre's own handlers listen on the canvas, so
 * they never saw it, but the map controller's gesture fallbacks (map-controller.js) listen on the
 * whole container and took the pane for map. A marked pane is the page's, not the map's: the
 * fallbacks skip it (MOBILE_GESTURE_CHROME_SELECTOR holds MAP_OVERLAY_SELECTOR), its wheel and
 * touch moves stop at it, a pinch over it (ctrl + wheel) neither zooms the map nor the page, and
 * the stylesheet keeps its scroll from running on into the page (test2.css, [data-map-overlay]).
 */

/** The attribute that marks a pane over the map. */
export const MAP_OVERLAY_ATTRIBUTE = 'data-map-overlay';
/** Its selector, for the gesture fallbacks. */
export const MAP_OVERLAY_SELECTOR = `[${MAP_OVERLAY_ATTRIBUTE}]`;

/** @param {WheelEvent} event */
function keepWheel(event) {
  // A trackpad pinch arrives as ctrl + wheel: over a pane it would zoom the page.
  if (event.ctrlKey && event.cancelable) event.preventDefault();
  event.stopPropagation();
}

/** @param {TouchEvent} event */
function keepTouchMove(event) {
  event.stopPropagation();
}

/**
 * Marks a pane over the map so that scrolling and swiping it scroll the pane, not the map. The
 * listeners are the pane's own and go with it. Marking twice does nothing more.
 * @template {HTMLElement} T
 * @param {T} element
 * @returns {T}
 */
export function containMapOverlay(element) {
  if (element.hasAttribute(MAP_OVERLAY_ATTRIBUTE)) return element;
  element.setAttribute(MAP_OVERLAY_ATTRIBUTE, '');
  element.addEventListener('wheel', keepWheel, { passive: false });
  element.addEventListener('touchmove', keepTouchMove, { passive: true });
  return element;
}
