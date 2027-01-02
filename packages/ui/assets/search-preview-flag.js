/**
 * Search & Deep Links preview gate (OFF by default; R7, R8, R11, R12).
 *
 * Keeps the Global Search Command Palette (`cg-cmdk`), Citation Source Drawer
 * (`cg-source-drawer`), and w96 cross-app deep links strictly hidden unless explicitly
 * opted in via:
 *   - URL query parameter `?preview=search` (or `?preview=all`, comma-separated), OR
 *   - `localStorage.getItem('civgraph.preview.search') === '1'`
 *
 * Passing `?preview=0`, `?preview=off`, `?preview=none`, `?preview=false`, or
 * `?preview=-search` disables the preview regardless of storage (and clears any stored
 * opt-in when synced via `syncSearchPreviewStorage`).
 *
 * Pure browser + Node module: no direct DOM dependency.
 */

export const SEARCH_PREVIEW_PARAM = 'preview';
export const SEARCH_PREVIEW_VALUE = 'search';
export const SEARCH_PREVIEW_STORAGE_KEY = 'civgraph.preview.search';

/**
 * Minimal storage interface matching `window.localStorage` or an in-memory map in tests.
 * @typedef {{
 *   getItem?: (key: string) => string | null,
 *   setItem?: (key: string, value: string) => void,
 *   removeItem?: (key: string) => void,
 * }} PreviewStorageLike
 */

/**
 * Options for evaluating the search preview flag.
 * @typedef {object} SearchPreviewEvalOptions
 * @property {string | URLSearchParams | null} [search]
 * @property {PreviewStorageLike | null} [storage]
 * @property {{ search?: boolean } | null} [overrides]
 */

/**
 * Read the current runtime query string safely.
 * @returns {string}
 */
function defaultSearch() {
  const g = /** @type {{ location?: { search?: string } }} */ (globalThis);
  return typeof g.location?.search === 'string' ? g.location.search : '';
}

/**
 * Read the current runtime localStorage safely.
 * @returns {PreviewStorageLike | null}
 */
function defaultStorage() {
  const g = /** @type {{ localStorage?: PreviewStorageLike }} */ (globalThis);
  try {
    return g.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Parse comma-separated lower-case tokens from `?preview=...`, or `null` when absent.
 * @param {string | URLSearchParams | null | undefined} search
 * @returns {string[] | null}
 */
export function parsePreviewTokens(search) {
  const rawSearch = search === undefined ? defaultSearch() : search;
  const params = rawSearch instanceof URLSearchParams
    ? rawSearch
    : new URLSearchParams(
        typeof rawSearch === 'string'
          ? (rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch)
          : '',
      );
  const raw = params.get(SEARCH_PREVIEW_PARAM);
  if (raw === null) return null;
  return raw
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * True when `?preview=...` explicitly disables the search preview.
 * @param {readonly string[] | null} tokens
 * @returns {boolean}
 */
export function isPreviewDisableTokens(tokens) {
  if (!tokens || !tokens.length) return false;
  return tokens.includes('0')
    || tokens.includes('off')
    || tokens.includes('none')
    || tokens.includes('false')
    || tokens.includes(`-${SEARCH_PREVIEW_VALUE}`);
}

/**
 * True when `?preview=...` explicitly enables the search preview.
 * @param {readonly string[] | null} tokens
 * @returns {boolean}
 */
export function isPreviewEnableTokens(tokens) {
  if (!tokens || !tokens.length) return false;
  return tokens.includes(SEARCH_PREVIEW_VALUE) || tokens.includes('all');
}

/**
 * Read a key from storage without throwing when storage is unavailable or blocked.
 * @param {PreviewStorageLike | null | undefined} storage
 * @param {string} key
 * @returns {string | null}
 */
function safeStorageGet(storage, key) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * True ONLY when the Search & Deep Links preview is explicitly enabled.
 * Always `false` by default until owner approval to turn on publicly.
 *
 * Precedence:
 *   1. Explicit `options.overrides.search` boolean
 *   2. Query parameter `?preview=...` (`0`/`off`/`none`/`false`/`-search` -> false; `search`/`all` -> true)
 *   3. `storage.getItem('civgraph.preview.search') === '1'`
 *   4. Default `false`
 *
 * @param {SearchPreviewEvalOptions} [options]
 * @returns {boolean}
 */
export function isSearchPreviewEnabled(options = {}) {
  const override = options.overrides?.search;
  if (typeof override === 'boolean') return override;

  const tokens = parsePreviewTokens(options.search);
  if (isPreviewDisableTokens(tokens)) return false;
  if (isPreviewEnableTokens(tokens)) return true;

  const store = options.storage === undefined ? defaultStorage() : options.storage;
  return safeStorageGet(store, SEARCH_PREVIEW_STORAGE_KEY) === '1';
}

/**
 * Persist or clear the search preview opt-in in storage.
 * @param {boolean} enabled
 * @param {PreviewStorageLike | null | undefined} [storage]
 * @returns {boolean}
 */
export function setSearchPreview(enabled, storage) {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return false;
  try {
    if (enabled && typeof store.setItem === 'function') {
      store.setItem(SEARCH_PREVIEW_STORAGE_KEY, '1');
      return true;
    }
    if (!enabled && typeof store.removeItem === 'function') {
      store.removeItem(SEARCH_PREVIEW_STORAGE_KEY);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Synchronise `?preview=0` (or other disable tokens) against storage so clearing the preview via
 * URL also clears any persisted `localStorage['civgraph.preview.search']`, then return the active
 * flag state.
 * @param {SearchPreviewEvalOptions} [options]
 * @returns {boolean}
 */
export function syncSearchPreviewStorage(options = {}) {
  const tokens = parsePreviewTokens(options.search);
  if (isPreviewDisableTokens(tokens)) {
    const store = options.storage === undefined ? defaultStorage() : options.storage;
    setSearchPreview(false, store);
  }
  return isSearchPreviewEnabled(options);
}
