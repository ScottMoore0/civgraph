// @ts-check
/**
 * Pure model and state machine for Full-Screen Map Focus Mode (R7, R12).
 *
 * Uses defineToggle for the two-state transition table ('normal' <-> 'fullscreen') and guards
 * the 'F' keyboard shortcut so typing in form controls or modifier chords never hijack focus.
 */
import { defineToggle } from '../../../core/src/state-machine.mjs';

/** Two-state toggle for map focus mode (R7). */
export const MAP_FULLSCREEN = defineToggle('map fullscreen mode', ['normal', 'fullscreen']);

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/**
 * Whether a keyboard event should trigger the 'F' full-screen toggle.
 * @param {{ key?: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean, defaultPrevented?: boolean }} event
 * @param {{ tagName?: string, isContentEditable?: boolean } | null | undefined} activeElement
 * @param {{ modalOpen?: boolean }} [options]
 * @returns {boolean}
 */
export function shouldToggleFullscreenKey(event, activeElement, options = {}) {
  if (!event || event.defaultPrevented) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (String(event.key || '').toLowerCase() !== 'f') return false;
  if (options.modalOpen) return false;
  if (activeElement) {
    const tag = String(activeElement.tagName || '').toUpperCase();
    if (EDITABLE_TAGS.has(tag) || activeElement.isContentEditable) return false;
  }
  return true;
}

/**
 * Accessible button metadata for the current fullscreen state.
 * @param {'normal' | 'fullscreen'} state
 * @returns {{ pressed: 'true' | 'false', label: string, title: string }}
 */
export function fullscreenButtonMeta(state) {
  if (state === 'fullscreen') {
    return {
      pressed: 'true',
      label: 'Exit full-screen map',
      title: 'Exit full-screen map (F)',
    };
  }
  return {
    pressed: 'false',
    label: 'Enter full-screen map',
    title: 'Full-screen map (F)',
  };
}
