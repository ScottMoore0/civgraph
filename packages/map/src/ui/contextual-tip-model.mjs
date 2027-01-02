// @ts-check
/**
 * Pure model and state machine for the non-blocking `/maps/` contextual tip strip
 * (HIG Wave 4: Onboarding & Offering help; R7, R12).
 *
 * Uses `defineToggle` for `'visible' <-> 'dismissed'` state transitions and safely reads/writes
 * dismissal persistence under `civgraph.maps.tipDismissed`.
 */
import { defineToggle } from '../../../core/src/state-machine.mjs';

/** Two-state toggle for the `/maps/` contextual tip strip (R7). */
export const MAPS_CONTEXTUAL_TIP = defineToggle('maps contextual tip', ['visible', 'dismissed']);

/** LocalStorage key persisting dismissal of the `/maps/` contextual tip strip. */
export const MAPS_TIP_STORAGE_KEY = 'civgraph.maps.tipDismissed';

/**
 * @typedef {{
 *   getItem: (key: string) => string | null,
 *   setItem: (key: string, value: string) => void,
 * }} StorageLike
 */

/**
 * @typedef {{
 *   keys: readonly string[],
 *   label: string,
 *   i18nKey: string,
 * }} TipHintItem
 */

/**
 * @typedef {{
 *   regionLabel: string,
 *   dismissLabel: string,
 *   items: readonly TipHintItem[],
 *   actionHint: string,
 * }} ContextualTipSpec
 */

/**
 * Read whether the contextual tip has already been dismissed in storage.
 * Safely tolerates missing or restricted `localStorage` (private browsing, sandboxed iframes).
 *
 * @param {StorageLike | null | undefined} storage
 * @returns {boolean}
 */
export function isTipDismissed(storage) {
  if (!storage || typeof storage.getItem !== 'function') return false;
  try {
    return storage.getItem(MAPS_TIP_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Persist contextual tip dismissal in storage.
 * @param {StorageLike | null | undefined} storage
 * @returns {boolean}
 */
export function persistTipDismissed(storage) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(MAPS_TIP_STORAGE_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/**
 * Detect whether a platform/userAgent string represents an Apple OS for `⌘K` vs `Ctrl+K`.
 * @param {string} [platform]
 * @param {string} [userAgent]
 * @returns {boolean}
 */
export function isApplePlatformHint(platform = '', userAgent = '') {
  return /(Mac|iPhone|iPad|iPod)/i.test(`${platform} ${userAgent}`);
}

/**
 * Return the compact single-line tip specification for `/maps/`.
 * Copy is mirrored in `data/i18n/strings/chrome.txt` (R10).
 * Global search (`⌘K` / `Ctrl+K`) is included ONLY when the search preview is enabled.
 *
 * @param {{ isApple?: boolean, includeGlobalSearch?: boolean }} [options]
 * @returns {ContextualTipSpec}
 */
export function getContextualTipSpec(options = {}) {
  const searchKeys = options.isApple ? ['⌘K'] : ['Ctrl', 'K'];
  /** @type {TipHintItem[]} */
  const items = [];
  if (options.includeGlobalSearch) {
    items.push({ keys: searchKeys, label: 'search', i18nKey: 'maps.tip.search' });
  }
  items.push(
    { keys: ['F'], label: 'full-screen', i18nKey: 'maps.tip.fullscreen' },
    { keys: ['?'], label: 'shortcuts', i18nKey: 'maps.tip.shortcuts' },
  );
  return {
    regionLabel: 'Map tips',
    dismissLabel: 'Dismiss tip',
    items,
    actionHint: 'Click any boundary to inspect',
  };
}

/**
 * Create a pure state-machine-backed controller for the contextual tip strip.
 * @param {{ storage?: StorageLike | null | undefined }} [options]
 */
export function createContextualTipState(options = {}) {
  const storage = options.storage ?? null;
  const initial = isTipDismissed(storage) ? 'dismissed' : 'visible';
  const run = MAPS_CONTEXTUAL_TIP.start(initial);

  return {
    /** @returns {'visible' | 'dismissed'} */
    state: () => /** @type {'visible' | 'dismissed'} */ (run.state()),
    /** @returns {boolean} */
    isVisible: () => run.state() === 'visible',
    /** Transition to dismissed and persist to storage. */
    dismiss: () => {
      if (run.state() === 'visible') {
        run.to('dismissed');
      }
      persistTipDismissed(storage);
    },
  };
}
