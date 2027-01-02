/**
 * Pure model for the "?" Keyboard Shortcuts dialog and OS-aware shortcut hints (R7, R12).
 *
 * No DOM or network dependencies. Keeps shortcut labels accurate on macOS/iOS vs Windows/Linux
 * and avoids collisions with browser/OS shortcuts or text-input typing.
 */
import { defineToggle } from './state/machine.js';
import { isEditableTarget } from './undo-stack.js';

/**
 * Open/closed toggle state machine for the keyboard shortcuts dialog (architecture rule R7).
 */
export const SHORTCUTS_DIALOG = defineToggle('keyboard shortcuts dialog', ['closed', 'open']);

/**
 * @typedef {object} ShortcutItem
 * @property {readonly string[]} keys
 * @property {string} description
 */

/**
 * @typedef {object} ShortcutGroup
 * @property {string} id
 * @property {string} heading
 * @property {readonly ShortcutItem[]} items
 */

/**
 * Detect macOS / iOS platforms for displaying ⌘ instead of Ctrl.
 * @param {string | undefined} [platform]
 * @param {string | undefined} [userAgent]
 * @returns {boolean}
 */
export function isApplePlatform(platform = '', userAgent = '') {
  return /(Mac|iPhone|iPad|iPod)/i.test(`${platform || ''} ${userAgent || ''}`);
}

/**
 * Format primary OS-aware shortcut labels.
 * @param {boolean} isApple
 * @returns {{ mod: string, search: string, undo: string, searchAria: string }}
 */
export function shortcutPlatformLabels(isApple) {
  const mod = isApple ? '⌘' : 'Ctrl';
  const search = isApple ? '⌘K' : 'Ctrl+K';
  const undo = isApple ? '⌘Z' : 'Ctrl+Z';
  return {
    mod,
    search,
    undo,
    searchAria: `Search Civgraph (${search})`,
  };
}

/**
 * True when pressing "?" should open the keyboard shortcuts dialog.
 * Never intercepts modified keys, editable inputs, or an already-open modal dialog.
 * @param {{ key?: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean, target?: EventTarget | null, defaultPrevented?: boolean }} event
 * @param {boolean} [modalOpen]
 * @returns {boolean}
 */
export function shouldOpenShortcutsDialog(event, modalOpen = false) {
  if (!event || event.defaultPrevented || modalOpen) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.key !== '?') return false;
  if (isEditableTarget(event.target)) return false;
  return true;
}

/**
 * Build the structured shortcut groups shown inside the "?" dialog.
 * Global Search (`Ctrl+K` / `⌘K`) is included ONLY when the search preview is enabled.
 * @param {{ isApple?: boolean, isMapsPage?: boolean, includeGlobalSearch?: boolean }} [options]
 * @returns {ShortcutGroup[]}
 */
export function getShortcutGroups({ isApple = false, isMapsPage = false, includeGlobalSearch = false } = {}) {
  const mod = isApple ? '⌘' : 'Ctrl';
  /** @type {ShortcutItem[]} */
  const globalItems = [];
  if (includeGlobalSearch) {
    globalItems.push({ keys: [mod, 'K'], description: 'Open global search' });
  }
  globalItems.push(
    { keys: ['/'], description: 'Focus page search' },
    { keys: ['?'], description: 'Show keyboard shortcuts' },
    { keys: ['Esc'], description: 'Close dialog or panel' },
  );

  /** @type {ShortcutGroup} */
  const globalGroup = {
    id: 'global',
    heading: 'Everywhere on Civgraph',
    items: globalItems,
  };

  /** @type {ShortcutGroup} */
  const mapsGroup = {
    id: 'maps',
    heading: isMapsPage ? 'Maps (this page)' : 'Interactive Maps (/maps/)',
    items: [
      { keys: ['F'], description: 'Toggle full-screen map' },
      { keys: ['+', '−'], description: 'Zoom in or out' },
      { keys: ['↑', '↓', '←', '→'], description: 'Pan the map' },
      { keys: [mod, 'Z'], description: 'Undo last layer or filter clear' },
    ],
  };

  return isMapsPage ? [mapsGroup, globalGroup] : [globalGroup, mapsGroup];
}
