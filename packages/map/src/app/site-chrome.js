/**
 * Site chrome on the map page: the theme toggle and the support modal. The page carries the shared
 * site header (packages/ui/src/templates/shell.js, `.app-header[data-site-chrome]`), which owns both
 * (assets/site/site-chrome.js); then the map only follows the theme through the
 * `civgraph:themechange` event, and the rest serves a page without that header. What the map app
 * needs of a shared shell: that marker and event (here), `.app-header` (the phone pane toggle goes
 * into it, mobile-layout.js) and its height or `--header-height` (the election pane, election-pane.js).
 *
 * Methods of the map app (Test2App, packages/map/app/app.js), installed on its prototype by installMethods: `this` is the app.
 */

import { THEME_KEY, THEME_PREFERENCE, nextPreference, preferenceOf, themeFor, themeToggleLabel } from '../../../ui/assets/state/theme.js';

/** @typedef {import('./map-app').MapApp & SiteChromeMethods} SiteChromeApp */

export class SiteChromeMethods {
  /** @this {SiteChromeApp} */
  setupThemeToggle() {
    // The shared site header (packages/ui/src/templates/shell.js) brings its own toggle, wired by
    // assets/site/site-chrome.js. The map only follows the theme, so binding a second click
    // handler here would flip it twice.
    // The base map does not follow the theme: the default is light in both (owner, 27 Nov 2026),
    // so a theme change leaves the map as it is.
    if (document.querySelector('.app-header[data-site-chrome]')) {
      void this.syncBasemapToTheme();
      return;
    }
    const toggles = [document.getElementById('themeToggle'), document.getElementById('themeToggleMobile')].filter((el) => el !== null);
    // The site's one theme table (assets/ui/state/theme.js, UI-05), as the shared header uses it:
    // a stored value other than light or dark, or storage that is blocked, means the system's.
    let stored = null;
    try { stored = localStorage.getItem(THEME_KEY); } catch { /* blocked: follow the system */ }
    let preference = preferenceOf(stored);
    const systemDark = () => Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    const syncLabels = () => {
      const label = themeToggleLabel(preference, systemDark());
      toggles.forEach((toggle) => {
        toggle.setAttribute('aria-label', label);
        toggle.setAttribute('title', label);
      });
    };
    document.documentElement.dataset['themeMode'] = preference;
    document.documentElement.dataset['theme'] = themeFor(preference, systemDark());
    syncLabels();

    // The default base map, light in either theme (owner, 27 Nov 2026). Fire-and-forget:
    // applyBaseMap already handles the map not being ready, and nothing here should block setup.
    void this.syncBasemapToTheme();

    toggles.forEach((toggle) => {
      toggle.addEventListener('click', () => {
        const dark = systemDark();
        const next = nextPreference(preference, dark);
        THEME_PREFERENCE.assertTransition(preference, next);
        preference = next;
        document.documentElement.dataset['themeMode'] = next;
        document.documentElement.dataset['theme'] = themeFor(next, dark);
        try {
          if (next === 'system') localStorage.removeItem(THEME_KEY);
          else localStorage.setItem(THEME_KEY, next);
        } catch { /* blocked: the theme still changes for this page */ }
        syncLabels();
      });
    });
  }

  /** @this {SiteChromeApp} */
  setupSupportModal() {
    // Owned by assets/site/site-chrome.js when the shared site header is present.
    if (document.querySelector('.app-header[data-site-chrome]')) return;
    const modal = document.getElementById('supportModal');
    const buttons = [document.getElementById('supportBtn'), document.getElementById('mobileSupportBtn')].filter((el) => el !== null);
    if (!modal || buttons.length === 0) return;

    // T3-06. The markup already declared role="dialog" aria-modal="true", which PROMISES
    // a keyboard user that focus is confined to the dialog and returns when it closes.
    // Nothing implemented that: focus stayed wherever it was, Tab walked straight out
    // into the page behind, and closing left focus nowhere. aria-modal="true" also tells
    // a screen reader the background is inert, so without this the announcement was
    // simply untrue.
    const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])';
    const isNativeDialog = typeof HTMLDialogElement !== 'undefined' && modal instanceof HTMLDialogElement && typeof modal.showModal === 'function';
    /** @type {(Element & { focus?: () => void }) | null} */
    let lastFocused = null;

    const focusables = () => [.../** @type {NodeListOf<HTMLElement>} */ (modal.querySelectorAll(FOCUSABLE))].filter((el) => el.offsetParent !== null);

    const restoreFocus = () => {
      if (lastFocused && typeof lastFocused.focus === 'function' && document.contains(lastFocused)) {
        lastFocused.focus();
      }
      lastFocused = null;
    };

    const open = () => {
      lastFocused = document.activeElement;
      modal.classList.remove('hidden');
      if (isNativeDialog) {
        if (!modal.open) modal.showModal();
      }
      (focusables()[0] || modal).focus();
    };

    const close = () => {
      if (isNativeDialog) {
        if (modal.open) modal.close();
        else {
          modal.classList.add('hidden');
          restoreFocus();
        }
        return;
      }
      modal.classList.add('hidden');
      restoreFocus();
    };

    buttons.forEach((button) => button.addEventListener('click', (event) => {
      event.preventDefault();
      open();
    }));
    if (isNativeDialog) {
      modal.addEventListener('click', (event) => {
        if (event.target === modal) close();
      }, { signal: this.lifecycle.signal });
      modal.addEventListener('close', () => {
        modal.classList.add('hidden');
        restoreFocus();
      }, { signal: this.lifecycle.signal });
    } else {
      modal.querySelector('.support-modal__backdrop')?.addEventListener('click', close, { signal: this.lifecycle.signal });
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !modal.classList.contains('hidden')) close();
      }, { signal: this.lifecycle.signal });
    }
    modal.querySelector('.support-modal__close')?.addEventListener('click', close);
  }
}
