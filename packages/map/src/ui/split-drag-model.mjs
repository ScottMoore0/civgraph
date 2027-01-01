// @ts-check
/**
 * Pure model for keyboard and pointer pane splitting on /maps/ (architecture rule R12).
 *
 * Computes clamped percentages, keyboard arrow steps (24px normal, 72px with Shift), Home/End
 * collapse/expand targets, and the corresponding split state name. No DOM.
 */

export const DEFAULT_SPLIT_PERCENT = 50;
export const SPLIT_STEP_PX = 24;
export const SPLIT_SHIFT_STEP_PX = 72;
export const SPLIT_EDGE_BUFFER_PX = 5;

/** @typedef {'map-full' | 'map-75' | 'balanced' | 'info-75' | 'info-full'} SplitStateId */

/**
 * Clamp a split percentage inside the container width while leaving a small edge buffer.
 * @param {number} percent
 * @param {number} containerWidthPx
 * @param {number} [edgeBufferPx]
 * @returns {number}
 */
export function clampSplitPercent(percent, containerWidthPx, edgeBufferPx = SPLIT_EDGE_BUFFER_PX) {
  const safePercent = Number.isFinite(percent) ? percent : DEFAULT_SPLIT_PERCENT;
  const width = Number.isFinite(containerWidthPx) && containerWidthPx > 0 ? containerWidthPx : 0;
  if (!width) return Math.max(0, Math.min(100, safePercent));
  const buffer = Math.max(0, Math.min(edgeBufferPx, width / 4));
  const minPercent = (buffer / width) * 100;
  const maxPercent = 100 - minPercent;
  return Math.max(minPercent, Math.min(maxPercent, safePercent));
}

/**
 * Step the split percentage by a pixel delta (positive expands catalogue, negative expands map).
 * @param {number} currentPercent
 * @param {number} deltaPx
 * @param {number} containerWidthPx
 * @param {number} [edgeBufferPx]
 * @returns {number}
 */
export function stepSplitPercent(currentPercent, deltaPx, containerWidthPx, edgeBufferPx = SPLIT_EDGE_BUFFER_PX) {
  const width = Number.isFinite(containerWidthPx) && containerWidthPx > 0 ? containerWidthPx : 1000;
  const deltaPercent = (deltaPx / width) * 100;
  return clampSplitPercent(currentPercent + deltaPercent, width, edgeBufferPx);
}

/**
 * Resolve a keyboard navigation action on the vertical pane separator.
 * Returns null if the key is not handled by the separator.
 * @param {{ key: string, shiftKey?: boolean }} event
 * @param {number} currentPercent
 * @param {number} containerWidthPx
 * @returns {{ percent: number, stateId: SplitStateId } | null}
 */
export function resolveSplitKeyAction(event, currentPercent, containerWidthPx) {
  const step = event.shiftKey ? SPLIT_SHIFT_STEP_PX : SPLIT_STEP_PX;
  if (event.key === 'ArrowLeft') {
    const percent = stepSplitPercent(currentPercent, -step, containerWidthPx);
    return { percent, stateId: splitStateForPercent(percent) };
  }
  if (event.key === 'ArrowRight') {
    const percent = stepSplitPercent(currentPercent, step, containerWidthPx);
    return { percent, stateId: splitStateForPercent(percent) };
  }
  if (event.key === 'Home') {
    return { percent: 0, stateId: 'map-full' };
  }
  if (event.key === 'End') {
    return { percent: 100, stateId: 'info-full' };
  }
  if (event.key === 'Enter' || event.key === ' ') {
    return { percent: DEFAULT_SPLIT_PERCENT, stateId: 'balanced' };
  }
  return null;
}

/**
 * Map a split percentage to the semantic split state id.
 * @param {number} percent
 * @returns {SplitStateId}
 */
export function splitStateForPercent(percent) {
  if (percent < 10) return 'map-full';
  if (percent < 30) return 'map-75';
  if (percent < 60) return 'balanced';
  if (percent < 85) return 'info-75';
  return 'info-full';
}

/**
 * Default percentage representation for a named split state (used for aria-valuenow sync).
 * @param {string} stateId
 * @returns {number}
 */
export function percentForSplitState(stateId) {
  switch (stateId) {
    case 'map-full': return 0;
    case 'map-75': return 25;
    case 'info-75': return 75;
    case 'info-full': return 100;
    default: return DEFAULT_SPLIT_PERCENT;
  }
}
