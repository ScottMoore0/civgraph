/*
 * Shared behaviour for the site chrome: the header, the Support Us popup and the footer
 * (markup: packages/ui/src/templates/shell.js).
 *
 * Every page that carries the shared header loads this one script, so the theme toggle,
 * the collapsed mobile navigation and the popup behave identically everywhere. The map
 * app (app/src/app.js) does not bind its own handlers when the shared header is present;
 * its base map does not follow the theme (light in both: owner, 27 Nov 2026).
 */
(function () {
  'use strict';

  // The page's lifetime (R8): the listeners the chrome puts on document and window pass its signal.
  var pageLifetime = new AbortController();

  /** @typedef {'system' | 'light' | 'dark'} ThemePreference */
  /** @typedef {HTMLElement & { dataset: { theme?: string, headerLayout?: string } }} ChromeElement  an element and the data attributes read here */
  var root = /** @type {ChromeElement} */ (document.documentElement);
  var THEME_KEY = 'theme';
  // The theme preference (state-machine catalogue UI-05): a copy of THEME_PREFERENCE in
  // assets/ui/state/theme.js, which this classic script cannot import. `system` is nothing saved
  // (follow prefers-color-scheme); there is no way back to it once the toggle has saved a theme.
  // tests/unit/ui-theme.test.mjs fails when the two tables differ.
  var THEME_TRANSITIONS = { system: ['light', 'dark'], light: ['dark'], dark: ['light'] };
  // Must match the collapsed-navigation media queries in site-chrome.css.
  var COLLAPSED_NAV = '(max-width: 900px), (hover: none) and (pointer: coarse) and (max-width: 1180px)';

  /** @returns {'light' | 'dark' | null} */
  function storedTheme() {
    try {
      var value = localStorage.getItem(THEME_KEY);
      return value === 'dark' || value === 'light' ? value : null;
    } catch (error) {
      return null;
    }
  }

  function systemTheme() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  // the shell head (packages/ui/src/templates/shell.js) stamps the theme before first paint; this covers a page
  // that loads the script without it.
  if (root.dataset.theme !== 'dark' && root.dataset.theme !== 'light') {
    root.dataset.theme = storedTheme() || systemTheme();
  }

  // The preference the page is honouring: the saved theme when it is the one shown, otherwise
  // the system's (nothing saved, storage blocked, or another tab saved one since this page drew).
  /** @returns {ThemePreference} */
  function themePreference() {
    var stored = storedTheme();
    return stored && stored === root.dataset.theme ? stored : 'system';
  }

  /** @param {ChromeElement} header */
  function setupTheme(header) {
    header.querySelectorAll('[data-theme-toggle]').forEach(function (button) {
      button.addEventListener('click', function () {
        var next = root.dataset.theme === 'dark' ? 'light' : 'dark';
        if (THEME_TRANSITIONS[themePreference()].indexOf(next) === -1) return;
        root.dataset.theme = next;
        try { localStorage.setItem(THEME_KEY, next); } catch (error) { /* private mode */ }
        document.dispatchEvent(new CustomEvent('civgraph:themechange', { detail: { theme: next } }));
      });
    });
  }

  /** @param {ChromeElement} header */
  function setupNavigation(header) {
    // Both are checked just below; the functions here run only once they are there.
    var toggle = /** @type {HTMLElement} */ (header.querySelector('.mobile-menu-toggle'));
    var nav = /** @type {Element} */ (header.querySelector('.app-header__nav'));
    if (!toggle || !nav) return;

    function isOpen() {
      return header.classList.contains('nav-open');
    }

    /** @param {boolean} open */
    function setOpen(open) {
      header.classList.toggle('nav-open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
      // Home and About stagger the menu items in with GSAP; other pages have no hook.
      if (typeof window.civgraphAnimateMenu === 'function') window.civgraphAnimateMenu(open, nav);
    }

    toggle.addEventListener('click', function () {
      setOpen(!isOpen());
    });

    nav.addEventListener('click', function (event) {
      if (/** @type {Element} */ (event.target).closest('a')) setOpen(false);
    });

    document.addEventListener('click', function (event) {
      if (isOpen() && !header.contains(/** @type {Node | null} */ (event.target))) setOpen(false);
    }, { signal: pageLifetime.signal });

    // Only when the menu is open: Escape with it closed must not pull focus to the toggle.
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' || !isOpen()) return;
      setOpen(false);
      toggle.focus();
    }, { signal: pageLifetime.signal });

    var collapsed = window.matchMedia(COLLAPSED_NAV);
    var onChange = function () {
      if (!collapsed.matches) setOpen(false);
    };
    if (collapsed.addEventListener) collapsed.addEventListener('change', onChange);
    else if (collapsed.addListener) collapsed.addListener(onChange);
  }

  /** @param {ChromeElement} header */
  function setupHeaderHeight(header) {
    // The map app pins its header to --header-height and lays the panes out from it, so
    // measuring there would feed the constraint back into itself.
    if (header.dataset.headerLayout === 'app') return;

    function sync() {
      root.style.setProperty('--header-height', header.getBoundingClientRect().height.toFixed(1) + 'px');
    }

    sync();
    window.addEventListener('resize', sync, { passive: true, signal: pageLifetime.signal });
    if ('ResizeObserver' in window) new ResizeObserver(sync).observe(header);
  }

  function setupSupportModal() {
    // Checked just below; the functions here run only once it is there.
    var modal = /** @type {HTMLElement} */ (document.getElementById('supportModal'));
    var openers = document.querySelectorAll('[data-support-open]');
    if (!modal || !openers.length) return;

    // role="dialog" aria-modal="true" promises that focus stays inside the dialog, the
    // background is inert, and focus returns to the opener on close (T3-06).
    var FOCUSABLE = 'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])';
    /** @type {HTMLElement | null} */
    var lastFocused = null;

    function focusables() {
      return Array.prototype.filter.call(modal.querySelectorAll(FOCUSABLE), function (el) {
        return el.offsetParent !== null;
      });
    }

    // Computed on open rather than cached: the map shell adds body children at runtime.
    function backgroundSiblings() {
      return Array.prototype.filter.call(document.body.children, function (el) {
        return el !== modal;
      });
    }

    /** @param {KeyboardEvent} event */
    function onKeydown(event) {
      if (event.key === 'Escape') {
        // Captured and stopped here, so nothing behind the dialog (an open menu, a map
        // pane) also reacts and takes focus away from the opener.
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      var items = focusables();
      if (!items.length) return;
      var first = items[0];
      var last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }

    function open() {
      lastFocused = /** @type {HTMLElement | null} */ (document.activeElement);
      modal.classList.remove('hidden');
      backgroundSiblings().forEach(function (el) {
        el.setAttribute('aria-hidden', 'true');
        if ('inert' in el) el.inert = true;
      });
      document.addEventListener('keydown', onKeydown, true);
      (focusables()[0] || modal).focus();
    }

    function close() {
      if (modal.classList.contains('hidden')) return;
      modal.classList.add('hidden');
      backgroundSiblings().forEach(function (el) {
        el.removeAttribute('aria-hidden');
        if ('inert' in el) el.inert = false;
      });
      document.removeEventListener('keydown', onKeydown, true);
      if (lastFocused && typeof lastFocused.focus === 'function' && document.contains(lastFocused)) {
        lastFocused.focus();
      }
      lastFocused = null;
    }

    Array.prototype.forEach.call(openers, function (button) {
      button.addEventListener('click', /** @param {Event} event */ function (event) {
        event.preventDefault();
        open();
      });
    });
    var backdrop = modal.querySelector('.support-modal__backdrop');
    var closeButton = modal.querySelector('.support-modal__close');
    if (backdrop) backdrop.addEventListener('click', close);
    if (closeButton) closeButton.addEventListener('click', close);
  }

  function openPalette() {
    void import('/assets/ui/command-palette.js').then(function (mod) {
      mod.openCommandPalette();
    });
  }

  function setupCommandPalette() {
    document.addEventListener('keydown', function (event) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (String(event.key || '').toLowerCase() !== 'k') return;
      event.preventDefault();
      openPalette();
    }, { signal: pageLifetime.signal });

    document.addEventListener('click', function (event) {
      var target = event.target instanceof Element ? event.target.closest('[data-command-palette-open]') : null;
      if (!target) return;
      event.preventDefault();
      openPalette();
    }, { signal: pageLifetime.signal });
  }

  function setupSourceDrawer() {
    document.addEventListener('click', function (event) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      var trigger = target.closest('[data-source-drawer], .cg-ref a[href^="#ref-"]');
      if (!trigger) return;
      var matchedTrigger = trigger;
      event.preventDefault();
      void import('/assets/ui/source-drawer.js').then(function (mod) {
        void mod.openSourceDrawer(mod.extractSourceTrigger(matchedTrigger));
      });
    }, { signal: pageLifetime.signal });
  }

  function init() {
    setupCommandPalette();
    setupSourceDrawer();
    var header = /** @type {ChromeElement | null} */ (document.querySelector('.app-header[data-site-chrome]'));
    if (!header) return;
    setupTheme(header);
    setupNavigation(header);
    setupHeaderHeight(header);
    setupSupportModal();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
