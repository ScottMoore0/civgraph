/**
 * The site theme preference (state-machine catalogue UI-05): the one table.
 *
 * The preference is what the reader asked for: `system` (follow prefers-color-scheme, nothing
 * saved), `light`, or `dark`, saved under localStorage `theme` (removed for `system`). The theme
 * shown on <html data-theme> is the preference, or the system's when the preference is `system`;
 * <html data-theme-mode> holds the preference itself (`system` | `light` | `dark`).
 *
 * Clicking the header toggle cycles cleanly through all three modes while always changing the
 * visible theme on the first click:
 *   - when the OS prefers light: `system` (light) -> `dark` -> `light` -> `system`;
 *   - when the OS prefers dark:  `system` (dark)  -> `light` -> `dark` -> `system`.
 *
 * Three places act on it, and none of them can import this module before first paint:
 *   - the head bootstrap, packages/ui/src/templates/shell.js THEME_BOOTSTRAP (inline, before any
 *     stylesheet), stamped into every page by the shell and by scripts/build/build-site-partials.mjs;
 *   - the shared header's toggle, assets/site/site-chrome.js (a classic script, which carries a
 *     copy of this table in THEME_TRANSITIONS and guards its click with it);
 *   - the map app's fallback for a page without the shared header, packages/map/src/app/site-chrome.js.
 * tests/unit/ui-theme.test.mjs runs the first two against this module for every stored value
 * and system setting, and fails when the copied table drifts.
 *
 * Pure: no DOM, no storage.
 */
import { defineMachine } from './machine.js';

/** The localStorage key of the saved preference. */
export const THEME_KEY = 'theme';

/** @typedef {'system' | 'light' | 'dark'} ThemePreference */
/** @typedef {'light' | 'dark'} Theme */

export const THEME_PREFERENCE = defineMachine({
  name: 'site theme preference',
  initial: /** @type {ThemePreference} */ ('system'),
  transitions: {
    system: /** @type {ThemePreference[]} */ (['light', 'dark']),
    light: /** @type {ThemePreference[]} */ (['dark', 'system']),
    dark: /** @type {ThemePreference[]} */ (['light', 'system']),
  },
});

/** @type {Readonly<Record<ThemePreference, string>>} */
const PREFERENCE_LABELS = Object.freeze({
  system: 'System',
  light: 'Light',
  dark: 'Dark',
});

/**
 * The preference a stored value means: anything but `light` or `dark` (nothing saved, `system`,
 * an old or foreign value, storage blocked) is `system`.
 * @param {unknown} stored
 * @returns {ThemePreference}
 */
export function preferenceOf(stored) {
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

/**
 * The theme a preference shows.
 * @param {ThemePreference} preference
 * @param {boolean} systemDark   prefers-color-scheme: dark matches
 * @returns {Theme}
 */
export function themeFor(preference, systemDark) {
  if (preference === 'light' || preference === 'dark') return preference;
  return systemDark ? 'dark' : 'light';
}

/**
 * The next preference in the 3-state cycle: leaves `system` for the opposite of the OS theme so
 * the first click always produces a visible change, then steps to the other explicit theme, then
 * returns to `system`.
 * @param {ThemePreference} preference
 * @param {boolean} systemDark   prefers-color-scheme: dark matches
 * @returns {ThemePreference}
 */
export function nextPreference(preference, systemDark) {
  if (preference === 'system') return systemDark ? 'light' : 'dark';
  if (preference === 'light') return systemDark ? 'dark' : 'system';
  return systemDark ? 'system' : 'light';
}

/**
 * Accessible name and tooltip for the theme button, announcing both the current mode and the
 * mode the next click will switch to (WCAG 4.1.2).
 * @param {ThemePreference} preference
 * @param {boolean} systemDark   prefers-color-scheme: dark matches
 * @returns {string}
 */
export function themeToggleLabel(preference, systemDark) {
  const next = nextPreference(preference, systemDark);
  return `Theme: ${PREFERENCE_LABELS[preference]} (switch to ${next})`;
}

/**
 * Where a two-state flip goes from the theme shown: the other one.
 * @param {Theme} shown
 * @returns {Theme}
 */
export function toggledFrom(shown) {
  return shown === 'dark' ? 'light' : 'dark';
}
