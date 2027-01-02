/**
 * Unit tests for the w96 Search & Deep Links preview gate (`search-preview-flag.js`).
 *
 * Verifies:
 *   - Strictly OFF by default (no query param, no storage opt-in)
 *   - Enabled by `?preview=search`, `?preview=all`, or comma-separated tokens
 *   - Enabled by `localStorage['civgraph.preview.search'] === '1'`
 *   - Disabled (and storage cleared by syncSearchPreviewStorage) on `?preview=0`, `off`, `none`, `false`, `-search`
 *   - Safe under missing or throwing storage (private browsing / sandboxed iframes)
 *   - Served-path shim (`site/assets/ui/search-preview-flag.js`) exports the same functions
 *
 *   node --test tests/unit/search-preview-flag.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  SEARCH_PREVIEW_PARAM,
  SEARCH_PREVIEW_STORAGE_KEY,
  SEARCH_PREVIEW_VALUE,
  isPreviewDisableTokens,
  isPreviewEnableTokens,
  isSearchPreviewEnabled,
  parsePreviewTokens,
  setSearchPreview,
  syncSearchPreviewStorage,
} from '../../packages/ui/assets/search-preview-flag.js';
import * as servedShim from '../../site/assets/ui/search-preview-flag.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('search preview flag is strictly OFF by default', () => {
  assert.equal(SEARCH_PREVIEW_PARAM, 'preview');
  assert.equal(SEARCH_PREVIEW_VALUE, 'search');
  assert.equal(SEARCH_PREVIEW_STORAGE_KEY, 'civgraph.preview.search');

  const empty = makeStorage();
  assert.equal(isSearchPreviewEnabled({ search: '', storage: empty }), false);
  assert.equal(isSearchPreviewEnabled({ search: '?q=belfast', storage: empty }), false);
  assert.equal(isSearchPreviewEnabled({ search: '?preview=other', storage: empty }), false);
  assert.equal(isSearchPreviewEnabled({ search: '', storage: null }), false);
});

test('search preview flag enables on ?preview=search, ?preview=all, or comma-separated list', () => {
  const empty = makeStorage();
  assert.equal(isSearchPreviewEnabled({ search: '?preview=search', storage: empty }), true);
  assert.equal(isSearchPreviewEnabled({ search: '?preview=SEARCH', storage: empty }), true);
  assert.equal(isSearchPreviewEnabled({ search: '?preview=all', storage: empty }), true);
  assert.equal(isSearchPreviewEnabled({ search: '?preview=places,search', storage: empty }), true);
  assert.equal(isSearchPreviewEnabled({ search: new URLSearchParams('preview=search'), storage: empty }), true);
  assert.deepEqual(parsePreviewTokens('?preview=places, Search '), ['places', 'search']);
  assert.equal(isPreviewEnableTokens(['search']), true);
  assert.equal(isPreviewEnableTokens(['places']), false);
});

test('search preview flag enables via localStorage and clears on ?preview=0 / off / -search', () => {
  const store = makeStorage({ [SEARCH_PREVIEW_STORAGE_KEY]: '1' });
  assert.equal(isSearchPreviewEnabled({ search: '', storage: store }), true);

  for (const disable of ['?preview=0', '?preview=off', '?preview=none', '?preview=false', '?preview=-search', '?preview=all,0']) {
    assert.equal(isSearchPreviewEnabled({ search: disable, storage: store }), false, `${disable} must disable preview`);
    assert.equal(isPreviewDisableTokens(parsePreviewTokens(disable)), true);
  }

  // syncSearchPreviewStorage removes persisted key when ?preview=0 is passed
  assert.equal(syncSearchPreviewStorage({ search: '?preview=0', storage: store }), false);
  assert.equal(store.map.has(SEARCH_PREVIEW_STORAGE_KEY), false);
  assert.equal(isSearchPreviewEnabled({ search: '', storage: store }), false);

  // setSearchPreview persists and removes cleanly
  assert.equal(setSearchPreview(true, store), true);
  assert.equal(store.map.get(SEARCH_PREVIEW_STORAGE_KEY), '1');
  assert.equal(isSearchPreviewEnabled({ search: '', storage: store }), true);
  assert.equal(setSearchPreview(false, store), true);
  assert.equal(store.map.has(SEARCH_PREVIEW_STORAGE_KEY), false);
});

test('search preview flag supports explicit test overrides and tolerates restricted storage', () => {
  const store = makeStorage({ [SEARCH_PREVIEW_STORAGE_KEY]: '1' });
  assert.equal(isSearchPreviewEnabled({ search: '', storage: store, overrides: { search: false } }), false);
  assert.equal(isSearchPreviewEnabled({ search: '?preview=0', storage: null, overrides: { search: true } }), true);

  const throwingStorage = {
    getItem: () => { throw new Error('SecurityError'); },
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => { throw new Error('SecurityError'); },
  };
  assert.equal(isSearchPreviewEnabled({ search: '', storage: throwingStorage }), false);
  assert.equal(isSearchPreviewEnabled({ search: '?preview=search', storage: throwingStorage }), true);
  assert.equal(setSearchPreview(true, throwingStorage), false);
  assert.equal(syncSearchPreviewStorage({ search: '?preview=0', storage: throwingStorage }), false);
});

test('served-path shim and site-chrome.js stay in parity with search-preview-flag.js', () => {
  assert.equal(servedShim.isSearchPreviewEnabled, isSearchPreviewEnabled);
  assert.equal(servedShim.SEARCH_PREVIEW_STORAGE_KEY, SEARCH_PREVIEW_STORAGE_KEY);

  const chrome = readFileSync(path.join(ROOT, 'site', 'assets', 'site', 'site-chrome.js'), 'utf8');
  assert.ok(chrome.includes(`'${SEARCH_PREVIEW_STORAGE_KEY}'`), 'site-chrome.js must use the exact storage key');
  assert.ok(chrome.includes("tokens.indexOf('0')"), 'site-chrome.js must honour ?preview=0');
  assert.ok(chrome.includes("tokens.indexOf('search')"), 'site-chrome.js must honour ?preview=search');
});
