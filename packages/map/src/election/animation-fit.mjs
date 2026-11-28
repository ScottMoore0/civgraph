/**
 * How the transfers animation fits its pane (owner-approved 28 Nov 2026, map UI review item 4).
 *
 * The animation (the classic engine, site/app/election-viewer-package/js/stages2.js) draws fixed-size
 * rows. It used to be shrunk to the pane's width by a CSS transform, to no less than 0.45, never to
 * its height: a phone cut off the right-hand columns, a laptop showed five candidates of thirteen,
 * and at 0.45 the names were 11px and the figures 9px. Now:
 *
 *   - it is fitted to the pane's width AND height;
 *   - a fit that keeps the text readable (a scale of 0.6 or more) is still a transform, which is
 *     cheap and does not restart the count;
 *   - below that, the engine lays the animation out again at the size it has (its rows, columns and
 *     fonts scaled by `layoutScale`, never below 0.55, so no text is under about 11px), in a compact
 *     form on a phone (no percentage column, no "+ transfer" figures);
 *   - what is still taller than the pane scrolls with the pane, never clipped.
 *
 * Pure: the map app measures, this decides, the app applies (ElectionManager.fitAnimationToPane).
 */

export const ANIMATION_FIT = Object.freeze({
  /** A transform smaller than this would make the text too small: lay out again instead. */
  minCssScale: 0.6,
  /** The smallest layout scale: the figures are 20px at 1, so 11px here. */
  minLayoutScale: 0.55,
  /** Narrower than this (a phone, a narrow pane), the compact layout. */
  compactWidth: 480,
  /** A layout scale this close to the one drawn is kept (no restart for a pixel). */
  layoutTolerance: 0.04
});

/** @typedef {{ width: number, height: number }} Size */
/**
 * The layout the animation is drawn at: its scale, whether it is the compact one, whether it is a
 * fitted layout at all (false: the engine's own, at scale 1), and the width it was laid out to.
 * @typedef {{ scale: number, compact: boolean, fitted: boolean, width?: number }} AnimationLayout
 */
/**
 * What to do: nothing (no room measured yet), a transform of the drawn layout, or a new layout.
 * @typedef {{ mode: 'none' } | { mode: 'css', scale: number } | { mode: 'layout', layout: AnimationLayout }} AnimationFitPlan
 */

/**
 * The fit for an animation of `natural` size, drawn at `current`, in a pane with `available` room.
 * A height of 0 or less means the height is not known (the pane is folded): width alone counts.
 * @param {{ available: Size, natural: Size, current: AnimationLayout }} sizes
 * @returns {AnimationFitPlan}
 */
export function planAnimationFit({ available, natural, current }) {
  if (!(available.width > 0) || !(natural.width > 0) || !(natural.height > 0)) return { mode: 'none' };
  const compact = available.width < ANIMATION_FIT.compactWidth;
  const byWidth = available.width / natural.width;
  const byHeight = available.height > 0 ? available.height / natural.height : Infinity;
  const engineLayout = current.scale >= 1 && !current.compact && !current.fitted;
  // A fitted layout fills the width it is given whatever its scale, so its width limits the scale
  // only when something runs past it; its height always does.
  const room = engineLayout || natural.width > available.width + 1 ? Math.min(byWidth, byHeight) : byHeight;
  // The engine's own layout fits well enough: a transform, which does not restart the count.
  if (engineLayout && !compact && room >= ANIMATION_FIT.minCssScale) return { mode: 'css', scale: Math.min(1, room) };
  // A layout at the scale the room allows (more room: larger, up to the engine's own sizes), never
  // below the readable minimum; what is still taller than the pane scrolls with it. Once fitted it
  // stays fitted, so a resize never flips between the two.
  const wanted = Math.max(ANIMATION_FIT.minLayoutScale, Math.min(1, current.scale * room));
  const sameWidth = Math.abs((current.width ?? available.width) - available.width) <= 8;
  if (!engineLayout && current.compact === compact && sameWidth && Math.abs(wanted - current.scale) <= ANIMATION_FIT.layoutTolerance) return { mode: 'css', scale: 1 };
  return { mode: 'layout', layout: { scale: Math.round(wanted * 100) / 100, compact, fitted: true, width: available.width } };
}
