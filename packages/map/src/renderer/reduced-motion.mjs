/**
 * Pure prefers-reduced-motion helper for MapLibre GL camera transitions (WCAG 2.3.3 / HIG Motion).
 *
 * When the reader prefers reduced motion, camera animations (flyTo, easeTo, fitBounds, zoomIn/Out)
 * jump immediately (duration: 0, animate: false) rather than smoothly animating.
 */

/**
 * True when the environment reports prefers-reduced-motion: reduce.
 * @param {{ matchMedia?: (query: string) => { matches?: boolean } } | null | undefined} [win]
 * @returns {boolean}
 */
export function prefersReducedMotion(win = typeof window !== 'undefined' ? window : undefined) {
  try {
    return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

/**
 * Return 0 when reduced motion is active, otherwise the requested duration in ms.
 * @param {number} defaultMs
 * @param {boolean} [reduced]
 * @returns {number}
 */
export function motionDuration(defaultMs, reduced = prefersReducedMotion()) {
  if (reduced) return 0;
  return Number.isFinite(defaultMs) && defaultMs > 0 ? defaultMs : 0;
}

/**
 * Return a MapLibre camera options object with animation disabled when reduced motion is preferred.
 * Removes `essential: true` when reduced motion is on so MapLibre does not override the preference.
 * @template {Record<string, unknown>} T
 * @param {T} options
 * @param {boolean} [reduced]
 * @returns {T & { duration?: number, animate?: boolean }}
 */
export function withReducedMotion(options, reduced = prefersReducedMotion()) {
  if (!reduced) return options;
  const copy = /** @type {Record<string, unknown>} */ ({ ...options });
  delete copy['essential'];
  copy['duration'] = 0;
  copy['animate'] = false;
  return /** @type {T & { duration?: number, animate?: boolean }} */ (copy);
}
