/**
 * The party strip's sideways scrolling (owner, 18 Dec 2026): a button at each end of the chips, and
 * the row dragged with the mouse, with no scroll bar. Pure: the numbers the wiring
 * (packages/map/src/app/strip-scroll.js) reads from the list and writes back.
 */

/** What the list measures. @typedef {{ scrollLeft: number, scrollWidth: number, clientWidth: number }} StripMetrics */

/** A drag shorter than this, in pixels, is a click. */
export const DRAG_THRESHOLD = 4;

/** How much of the visible width a button moves the row, so a chip at the edge stays in view. */
export const PAGE_FRACTION = 0.8;

/**
 * Whether there is more of the row each way: both false when it fits (the buttons are hidden),
 * one false at an end (that button is disabled). A pixel's rounding is not more.
 * @param {StripMetrics} metrics
 * @returns {{ overflow: boolean, back: boolean, forward: boolean }}
 */
export function stripScrollState({ scrollLeft, scrollWidth, clientWidth }) {
  const room = Math.max(0, Math.round(scrollWidth - clientWidth));
  if (room <= 1) return { overflow: false, back: false, forward: false };
  const at = Math.max(0, Math.min(room, scrollLeft));
  return { overflow: true, back: at > 1, forward: at < room - 1 };
}

/**
 * Where a button moves the row: most of a visible width back (-1) or forward (1), within its ends.
 * @param {StripMetrics} metrics
 * @param {-1 | 1} direction
 * @returns {number}
 */
export function stripScrollTarget({ scrollLeft, scrollWidth, clientWidth }, direction) {
  const room = Math.max(0, scrollWidth - clientWidth);
  const step = Math.max(40, Math.round(clientWidth * PAGE_FRACTION));
  return Math.max(0, Math.min(room, Math.round(scrollLeft + direction * step)));
}

/**
 * Where a drag puts the row: it follows the pointer, so moving the pointer left shows what is to
 * the right. Clamped to the row's ends.
 * @param {StripMetrics} start the list when the drag began
 * @param {number} startX the pointer's x then
 * @param {number} x the pointer's x now
 * @returns {number}
 */
export function stripDragScrollLeft(start, startX, x) {
  const room = Math.max(0, start.scrollWidth - start.clientWidth);
  return Math.max(0, Math.min(room, Math.round(start.scrollLeft - (x - startX))));
}

/**
 * Whether the pointer has moved far enough for a drag rather than a click.
 * @param {number} startX
 * @param {number} x
 */
export function isStripDrag(startX, x) {
  return Math.abs(x - startX) >= DRAG_THRESHOLD;
}
