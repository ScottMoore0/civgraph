/**
 * The site theme preference (state-machine catalogue UI-05).
 *
 * assets/ui/state/theme.js holds the table (THEME_PREFERENCE) and the rules: a stored value
 * means a preference, a preference shows a theme, and clicking cycles cleanly through
 * system / light / dark (always flipping the visible theme on the first click from system).
 * Two scripts act on it without importing it, because both must run before or without modules:
 *   - the head bootstrap, THEME_BOOTSTRAP in packages/ui/src/templates/shell.js;
 *   - the shared header's toggle, assets/site/site-chrome.js, which carries a copy of the table.
 * This test runs both, in a vm with stubbed storage and media queries, for every stored value
 * and system setting, and requires them to agree with the module; it fails when the copied
 * table drifts, and walks the moves the table forbids.
 *
 *   node --test tests/unit/ui-theme.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { THEME_BOOTSTRAP } from '@civgraph/ui/templates/shell.js';
import { nextPreference, preferenceOf, THEME_KEY, THEME_PREFERENCE, themeFor, themeToggleLabel } from '@civgraph/ui/assets/state/theme.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHROME = readFileSync(path.join(ROOT, 'site/assets/site/site-chrome.js'), 'utf8');

const STORED = [null, 'system', 'light', 'dark', 'sepia', 'BLOCKED'];
const SYSTEM = [true, false, undefined]; // prefers dark, prefers light, no matchMedia

/** A browser-ish global: localStorage (or one that throws), matchMedia, <html>, events. */
function sandbox({ stored, systemDark, header = null, theme, themeMode } = {}) {
  const store = new Map(stored == null || stored === 'BLOCKED' ? [] : [[THEME_KEY, stored]]);
  const localStorage = {
    getItem(key) { if (stored === 'BLOCKED') throw new Error('blocked'); return store.has(key) ? store.get(key) : null; },
    setItem(key, value) { if (stored === 'BLOCKED') throw new Error('blocked'); store.set(key, String(value)); },
    removeItem(key) { if (stored === 'BLOCKED') throw new Error('blocked'); store.delete(key); },
  };
  const events = [];
  const dataset = {};
  if (theme) dataset.theme = theme;
  if (themeMode) dataset.themeMode = themeMode;
  const documentElement = { dataset, style: { setProperty() {} } };
  const document = {
    documentElement,
    readyState: 'complete',
    querySelector: (sel) => (sel === '.app-header[data-site-chrome]' ? header : null),
    querySelectorAll: () => [],
    getElementById: () => null,
    addEventListener() {},
    dispatchEvent: (event) => { events.push(event); return true; },
  };
  let darkMatches = Boolean(systemDark);
  const darkListeners = [];
  const window = { addEventListener() {} };
  if (systemDark !== undefined) {
    window.matchMedia = (q) => ({
      get matches() { return q === '(prefers-color-scheme: dark)' && darkMatches; },
      addEventListener(type, fn) { if (q === '(prefers-color-scheme: dark)' && type === 'change') darkListeners.push(fn); },
    });
  }
  const setSystemDark = (next) => {
    darkMatches = Boolean(next);
    for (const fn of darkListeners) fn({ matches: darkMatches });
  };
  class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } }
  const context = vm.createContext({ window, document, localStorage, CustomEvent, AbortController });
  return { context, store, events, documentElement, setSystemDark };
}

/** A shared header with one theme button; returns its click and recorded attributes. */
function headerWithToggle() {
  let onClick = null;
  const attrs = new Map();
  const button = {
    addEventListener: (type, fn) => { if (type === 'click') onClick = fn; },
    setAttribute: (name, value) => { attrs.set(name, String(value)); },
    getAttribute: (name) => attrs.get(name) ?? null,
  };
  const header = {
    dataset: { headerLayout: 'app' },
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === '[data-theme-toggle]' ? [button] : []),
  };
  return { header, button, click: () => onClick() };
}

test('the 3-state theme preference table allows switching between system, light and dark, and forbids self-loops', () => {
  assert.deepEqual(THEME_PREFERENCE.states, ['system', 'light', 'dark']);
  assert.equal(THEME_PREFERENCE.initial, 'system');
  THEME_PREFERENCE.assertPath(['light', 'dark', 'system']);
  THEME_PREFERENCE.assertPath(['dark', 'light', 'system']);
  THEME_PREFERENCE.assertPath(['light', 'system', 'dark', 'system']);
  const forbidden = [['light', 'light'], ['dark', 'dark'], ['system', 'system']];
  for (const [from, to] of forbidden) {
    assert.equal(THEME_PREFERENCE.can(/** @type {any} */ (from), /** @type {any} */ (to)), false, `${from} -> ${to}`);
    assert.throws(() => THEME_PREFERENCE.assertTransition(/** @type {any} */ (from), /** @type {any} */ (to)), /is not a transition/);
  }
});

test('nextPreference and themeToggleLabel cycle all 3 modes cleanly for light and dark OS defaults', () => {
  // OS prefers dark: system -> light -> dark -> system
  assert.equal(nextPreference('system', true), 'light');
  assert.equal(nextPreference('light', true), 'dark');
  assert.equal(nextPreference('dark', true), 'system');
  assert.equal(themeToggleLabel('system', true), 'Theme: System (switch to light)');
  assert.equal(themeToggleLabel('light', true), 'Theme: Light (switch to dark)');
  assert.equal(themeToggleLabel('dark', true), 'Theme: Dark (switch to system)');

  // OS prefers light: system -> dark -> light -> system (immediate visible flip on first click)
  assert.equal(nextPreference('system', false), 'dark');
  assert.equal(nextPreference('dark', false), 'light');
  assert.equal(nextPreference('light', false), 'system');
  assert.equal(themeToggleLabel('system', false), 'Theme: System (switch to dark)');
  assert.equal(themeToggleLabel('dark', false), 'Theme: Dark (switch to light)');
  assert.equal(themeToggleLabel('light', false), 'Theme: Light (switch to system)');
});

test('site/assets/site/site-chrome.js carries the same table as assets/ui/state/theme.js', () => {
  const literal = CHROME.match(/var THEME_TRANSITIONS = (\{[^\n]*\});/)?.[1];
  assert.ok(literal, 'THEME_TRANSITIONS not found in site-chrome.js');
  const copy = vm.runInNewContext(`(${literal})`);
  assert.deepEqual(JSON.parse(JSON.stringify(copy)), JSON.parse(JSON.stringify(THEME_PREFERENCE.transitions)));
});

test('the head bootstrap sets data-theme and data-theme-mode for every stored value and system setting', () => {
  const script = THEME_BOOTSTRAP.replace(/^<script>/, '').replace(/<\/script>$/, '');
  for (const stored of STORED) {
    for (const systemDark of SYSTEM) {
      const { context, documentElement } = sandbox({ stored, systemDark });
      vm.runInContext(script, context);
      const expectedMode = preferenceOf(stored === 'BLOCKED' ? null : stored);
      const expectedTheme = themeFor(expectedMode, Boolean(systemDark));
      assert.equal(documentElement.dataset.themeMode, expectedMode, `mode: stored ${stored}, system dark ${systemDark}`);
      assert.equal(documentElement.dataset.theme, expectedTheme, `theme: stored ${stored}, system dark ${systemDark}`);
    }
  }
});

test('site-chrome.js, on a page without the head bootstrap, shows the same theme and mode', () => {
  for (const stored of STORED) {
    for (const systemDark of SYSTEM) {
      const { context, documentElement } = sandbox({ stored, systemDark });
      vm.runInContext(CHROME, context);
      const expectedMode = preferenceOf(stored === 'BLOCKED' ? null : stored);
      const expectedTheme = themeFor(expectedMode, Boolean(systemDark));
      assert.equal(documentElement.dataset.themeMode, expectedMode, `mode: stored ${stored}, system dark ${systemDark}`);
      assert.equal(documentElement.dataset.theme, expectedTheme, `theme: stored ${stored}, system dark ${systemDark}`);
    }
  }
});

test('the header toggle cycles all 3 modes, persists storage, updates aria-label/title, and announces changes', () => {
  for (const stored of STORED) {
    for (const systemDark of SYSTEM) {
      const startMode = preferenceOf(stored === 'BLOCKED' ? null : stored);
      const startTheme = themeFor(startMode, Boolean(systemDark));
      const { header, button, click } = headerWithToggle();
      const { context, store, events, documentElement } = sandbox({
        stored, systemDark, header, theme: startTheme, themeMode: startMode,
      });
      vm.runInContext(CHROME, context);
      assert.equal(button.getAttribute('aria-label'), themeToggleLabel(startMode, Boolean(systemDark)));
      assert.equal(button.getAttribute('title'), themeToggleLabel(startMode, Boolean(systemDark)));

      const run = THEME_PREFERENCE.start(startMode);
      let mode = startMode;
      const visited = new Set([mode]);
      for (let i = 0; i < 3; i += 1) {
        click();
        mode = nextPreference(mode, Boolean(systemDark));
        const shown = themeFor(mode, Boolean(systemDark));
        run.to(mode);
        visited.add(mode);
        assert.equal(documentElement.dataset.themeMode, mode, `click ${i + 1}, stored ${stored}`);
        assert.equal(documentElement.dataset.theme, shown, `click ${i + 1}, stored ${stored}`);
        assert.equal(button.getAttribute('aria-label'), themeToggleLabel(mode, Boolean(systemDark)));
        assert.equal(button.getAttribute('title'), themeToggleLabel(mode, Boolean(systemDark)));
        assert.equal(events.at(-1)?.type, 'civgraph:themechange');
        assert.equal(events.at(-1)?.detail.theme, shown);
        assert.equal(events.at(-1)?.detail.mode, mode);
        if (stored !== 'BLOCKED') {
          if (mode === 'system') assert.equal(store.has(THEME_KEY), false);
          else assert.equal(store.get(THEME_KEY), mode);
        }
      }
      assert.deepEqual([...visited].sort(), ['dark', 'light', 'system']);
      assert.equal(mode, startMode, '3 clicks complete a full cycle back to start');
      assert.equal(events.length, 3);
    }
  }
});

test('system preference changes live-update data-theme and labels only while in system mode', () => {
  const { header, button, click } = headerWithToggle();
  const { context, events, documentElement, setSystemDark } = sandbox({
    stored: null, systemDark: false, header, theme: 'light', themeMode: 'system',
  });
  vm.runInContext(CHROME, context);
  assert.equal(documentElement.dataset.theme, 'light');
  setSystemDark(true);
  assert.equal(documentElement.dataset.theme, 'dark');
  assert.equal(documentElement.dataset.themeMode, 'system');
  assert.equal(button.getAttribute('aria-label'), 'Theme: System (switch to light)');
  assert.equal(events.at(-1)?.detail.theme, 'dark');
  assert.equal(events.at(-1)?.detail.mode, 'system');

  // Explicit choice: OS changes must not override it.
  click(); // system (dark OS) -> light
  assert.equal(documentElement.dataset.themeMode, 'light');
  assert.equal(documentElement.dataset.theme, 'light');
  const countBefore = events.length;
  setSystemDark(false);
  assert.equal(documentElement.dataset.theme, 'light');
  assert.equal(events.length, countBefore);
});

test('the toggle still works when another tab saved a theme after this page drew', () => {
  const { header, click } = headerWithToggle();
  const { context, store, documentElement } = sandbox({ stored: 'light', systemDark: false, header, theme: 'dark' });
  vm.runInContext(CHROME, context);
  click();
  assert.equal(documentElement.dataset.theme, 'dark');
  assert.equal(documentElement.dataset.themeMode, 'dark');
  assert.equal(store.get(THEME_KEY), 'dark');
  click();
  assert.equal(documentElement.dataset.theme, 'light');
  assert.equal(documentElement.dataset.themeMode, 'light');
  assert.equal(store.get(THEME_KEY), 'light');
});
