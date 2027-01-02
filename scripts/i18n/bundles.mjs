/**
 * Scoped browser i18n bundles: core shell strings live in `site/assets/i18n/<lang>.json` while
 * route-specific app strings live in `site/assets/i18n/<lang>.<slice>.json` and are loaded on
 * demand by `site/assets/i18n/i18n.js` for the active route.
 *
 * Shared by `scripts/i18n/build-i18n.mjs`, build scripts (`build-catalogue.mjs`,
 * `extract-ui-strings.mjs`) and unit tests that inspect the complete built string table.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Maps each `data/i18n/strings/<surface>.txt` surface that belongs to a route-scoped slice.
 * Surfaces not listed here (`chrome`, `general`, `patterns`, `phrases`, `units`) stay in the
 * core `<lang>.json` bundle loaded on every page.
 * @type {Readonly<Record<string, string>>}
 */
export const SLICE_BY_SURFACE = Object.freeze({
  app: 'maps',
  catalogue: 'maps',
  'catalogue-names': 'maps',
  elections: 'elections',
  browse: 'browse',
  search: 'search',
  lawmakers: 'lawmakers',
  words: 'lawmakers',
  pages: 'pages',
});

/**
 * Ordered list of all route-scoped slice names.
 * @type {readonly string[]}
 */
export const SLICES = Object.freeze(['maps', 'elections', 'browse', 'search', 'lawmakers', 'pages']);

/**
 * The bundle name (`'core'` or a slice name in `SLICES`) for a string source entry.
 * Reusable `{placeholder}` patterns in `catalogue` (election title templates, counted phrases)
 * stay in `'core'` so they translate on every page across the site.
 * @param {string} surface
 * @param {string} [enText]
 * @returns {string}
 */
export function sliceForSurface(surface, enText = '') {
  if (surface === 'catalogue' && enText.includes('{')) return 'core';
  return SLICE_BY_SURFACE[surface] || 'core';
}

/**
 * @typedef {{ _status?: string, _meta?: Record<string, unknown>, strings?: Record<string, string> }} BuiltLanguageDoc
 */

/**
 * Load a built language's complete string table (core `<lang>.json` merged with all of its
 * built `<lang>.<slice>.json` files) under `root`.
 * @param {string} lang
 * @param {string} [root]
 * @returns {{ _status: string, _meta: Record<string, unknown>, strings: Record<string, string> }}
 */
export function loadLanguageStrings(lang, root = process.cwd()) {
  const dir = path.join(root, 'site', 'assets', 'i18n');
  const corePath = path.join(dir, `${lang}.json`);
  /** @type {BuiltLanguageDoc} */
  const core = existsSync(corePath) ? JSON.parse(readFileSync(corePath, 'utf8')) : {};
  /** @type {Record<string, string>} */
  const merged = { ...(core.strings || {}) };
  for (const slice of SLICES) {
    const slicePath = path.join(dir, `${lang}.${slice}.json`);
    if (!existsSync(slicePath)) continue;
    /** @type {BuiltLanguageDoc} */
    const doc = JSON.parse(readFileSync(slicePath, 'utf8'));
    Object.assign(merged, doc.strings || {});
  }
  return {
    _status: core._status || '',
    _meta: core._meta || {},
    strings: merged,
  };
}
