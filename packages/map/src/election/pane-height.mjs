/**
 * The results pane's opening height (owner, 18 Dec 2026). Its own module, with nothing imported,
 * because the map app's resizer (packages/map/src/app/election-pane.js) reads it before the
 * election code is loaded. Pure.
 */

/**
 * The share of the window the results pane opens at when the reader has not set a height, and
 * the least it opens at where the window allows (owner, 18 Dec 2026: at 26 to 30% a contest's party
 * table needed a drag to read; 46% shows a typical STV contest's parties and its totals). The map
 * keeps at least its minimum height: `maxHeight` says what is left above it.
 */
export const READABLE_PANE = Object.freeze({ share: 0.46, least: 380 });

/**
 * The height the results pane opens at: the reader's own, once they have set one (dragged, keyed
 * or double-clicked), else a readable share of the window; within the pane's limits either way.
 * @param {{ viewportHeight: number, minHeight: number, maxHeight: number, saved?: number | null }} facts
 * @returns {number}
 */
export function openingPaneHeight({ viewportHeight, minHeight, maxHeight, saved = null }) {
  const wanted = saved !== null && Number.isFinite(saved) && saved > 0
    ? saved
    : Math.max(READABLE_PANE.least, viewportHeight * READABLE_PANE.share);
  return Math.round(Math.max(minHeight, Math.min(Math.max(minHeight, maxHeight), wanted)));
}
