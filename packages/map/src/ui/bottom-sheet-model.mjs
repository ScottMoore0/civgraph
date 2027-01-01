// @ts-check
/**
 * Pure model and state machine for the mobile feature-inspector detent bottom sheet (R7, R12).
 *
 * Two detents on narrow screens (<= 640px):
 *   - 'medium' (~45vh): map remains visible above the sheet
 *   - 'full'   (~85vh): expanded inspector for long metrics/properties
 */
import { defineToggle } from '../../../core/src/state-machine.mjs';

/** Two-state detent toggle for the mobile bottom sheet (R7). */
export const SHEET_DETENT = defineToggle('feature sheet detent', ['medium', 'full']);

/** @typedef {'medium' | 'full'} SheetDetent */
/** @typedef {SheetDetent | 'dismiss'} SheetDragOutcome */

export const SHEET_HEIGHT_VH = Object.freeze({
  medium: 45,
  full: 85,
});

const EXPAND_DRAG_PX = 40;
const COLLAPSE_DRAG_PX = 40;
const DISMISS_DRAG_PX = 96;

/**
 * Height in vh for a detent.
 * @param {SheetDetent} detent
 * @returns {number}
 */
export function sheetHeightVh(detent) {
  return detent === 'full' ? SHEET_HEIGHT_VH.full : SHEET_HEIGHT_VH.medium;
}

/**
 * Resolve the next detent (or 'dismiss') from a vertical touch drag delta (positive = dragged down).
 * @param {{ currentDetent: SheetDetent, deltaY: number, viewportHeight?: number }} input
 * @returns {SheetDragOutcome}
 */
export function nextDetentFromDrag({ currentDetent, deltaY, viewportHeight = 812 }) {
  const dy = Number.isFinite(deltaY) ? deltaY : 0;
  const dismissThreshold = Math.max(DISMISS_DRAG_PX, Math.round(viewportHeight * 0.14));
  if (dy <= -EXPAND_DRAG_PX) return 'full';
  if (currentDetent === 'full' && dy >= COLLAPSE_DRAG_PX) return 'medium';
  if (currentDetent === 'medium' && dy >= dismissThreshold) return 'dismiss';
  return currentDetent;
}

/**
 * Accessible label and expanded state for the sheet grabber button.
 * @param {SheetDetent} detent
 * @returns {{ expanded: 'true' | 'false', label: string }}
 */
export function sheetGrabberMeta(detent) {
  if (detent === 'full') {
    return {
      expanded: 'true',
      label: 'Collapse feature details to medium height',
    };
  }
  return {
    expanded: 'false',
    label: 'Expand feature details to full height',
  };
}
