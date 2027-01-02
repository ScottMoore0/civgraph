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
  /** @typedef {'light' | 'dark'} Theme */
  /** @typedef {HTMLElement & { dataset: { theme?: string, themeMode?: string, headerLayout?: string } }} ChromeElement  an element and the data attributes read here */
  var root = /** @type {ChromeElement} */ (document.documentElement);
  var THEME_KEY = 'theme';
  // The theme preference (state-machine catalogue UI-05): a copy of THEME_PREFERENCE in
  // assets/ui/state/theme.js, which this classic script cannot import. `system` is nothing saved
  // (follow prefers-color-scheme); clicking cycles cleanly through system, light and dark.
  // tests/unit/ui-theme.test.mjs fails when the two tables differ.
  var THEME_TRANSITIONS = { system: ['light', 'dark'], light: ['dark', 'system'], dark: ['light', 'system'] };
  /** @type {Record<ThemePreference, string>} */
  var THEME_LABELS = { system: 'System', light: 'Light', dark: 'Dark' };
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

  /** @returns {boolean} */
  function systemIsDark() {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  /** @returns {Theme} */
  function systemTheme() {
    return systemIsDark() ? 'dark' : 'light';
  }

  /**
   * @param {ThemePreference} preference
   * @param {boolean} dark
   * @returns {ThemePreference}
   */
  function nextPreference(preference, dark) {
    if (preference === 'system') return dark ? 'light' : 'dark';
    if (preference === 'light') return dark ? 'dark' : 'system';
    return dark ? 'system' : 'light';
  }

  /**
   * @param {ThemePreference} preference
   * @param {boolean} dark
   * @returns {Theme}
   */
  function resolveTheme(preference, dark) {
    if (preference === 'light' || preference === 'dark') return preference;
    return dark ? 'dark' : 'light';
  }

  /**
   * @param {ThemePreference} preference
   * @param {boolean} dark
   * @returns {string}
   */
  function toggleLabel(preference, dark) {
    return 'Theme: ' + THEME_LABELS[preference] + ' (switch to ' + nextPreference(preference, dark) + ')';
  }

  // the shell head (packages/ui/src/templates/shell.js) stamps the theme before first paint; this covers a page
  // that loads the script without it.
  if (root.dataset.themeMode !== 'system' && root.dataset.themeMode !== 'light' && root.dataset.themeMode !== 'dark') {
    var saved = storedTheme();
    if (root.dataset.theme !== 'dark' && root.dataset.theme !== 'light') {
      root.dataset.themeMode = saved || 'system';
      root.dataset.theme = saved || systemTheme();
    } else {
      root.dataset.themeMode = saved && saved === root.dataset.theme ? saved : 'system';
    }
  } else if (root.dataset.theme !== 'dark' && root.dataset.theme !== 'light') {
    root.dataset.theme = resolveTheme(/** @type {ThemePreference} */ (root.dataset.themeMode), systemIsDark());
  }

  // The preference the page is honouring: `data-theme-mode` when set, otherwise the saved theme
  // when it matches what is shown, otherwise `system`.
  /** @returns {ThemePreference} */
  function themePreference() {
    var currentMode = root.dataset.themeMode;
    if (currentMode === 'system' || currentMode === 'light' || currentMode === 'dark') return currentMode;
    var stored = storedTheme();
    return stored && stored === root.dataset.theme ? stored : 'system';
  }

  /** @param {NodeListOf<Element>} buttons */
  function syncThemeButtons(buttons) {
    var label = toggleLabel(themePreference(), systemIsDark());
    buttons.forEach(function (button) {
      button.setAttribute('aria-label', label);
      button.setAttribute('title', label);
    });
  }

  /** @param {ChromeElement} header */
  function setupTheme(header) {
    var buttons = header.querySelectorAll('[data-theme-toggle]');
    syncThemeButtons(buttons);
    buttons.forEach(function (button) {
      button.addEventListener('click', function () {
        /** @type {ThemePreference} */
        var current = themePreference();
        var dark = systemIsDark();
        /** @type {ThemePreference} */
        var next = nextPreference(current, dark);
        if (THEME_TRANSITIONS[current].indexOf(next) === -1) return;
        var shown = resolveTheme(next, dark);
        root.dataset.themeMode = next;
        root.dataset.theme = shown;
        try {
          if (next === 'system') localStorage.removeItem(THEME_KEY);
          else localStorage.setItem(THEME_KEY, next);
        } catch (error) { /* private mode */ }
        syncThemeButtons(buttons);
        document.dispatchEvent(new CustomEvent('civgraph:themechange', { detail: { theme: shown, mode: next } }));
      });
    });

    if (window.matchMedia) {
      var darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
      var onSystemChange = function () {
        if (themePreference() !== 'system') return;
        var shown = systemTheme();
        root.dataset.theme = shown;
        syncThemeButtons(buttons);
        document.dispatchEvent(new CustomEvent('civgraph:themechange', { detail: { theme: shown, mode: 'system' } }));
      };
      if (darkQuery.addEventListener) darkQuery.addEventListener('change', onSystemChange, { signal: pageLifetime.signal });
      else if (darkQuery.addListener) darkQuery.addListener(onSystemChange);
    }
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
    var modal = document.getElementById('supportModal');
    var openers = document.querySelectorAll('[data-support-open]');
    if (!modal || !openers.length) return;

    var FOCUSABLE = 'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])';
    var isNativeDialog = typeof HTMLDialogElement !== 'undefined' && modal instanceof HTMLDialogElement && typeof modal.showModal === 'function';
    /** @type {HTMLElement | null} */
    var lastFocused = null;

    function focusables() {
      if (!modal) return [];
      return Array.prototype.filter.call(modal.querySelectorAll(FOCUSABLE), function (el) {
        return el.offsetParent !== null;
      });
    }

    function restoreFocus() {
      if (lastFocused && typeof lastFocused.focus === 'function' && document.contains(lastFocused)) {
        lastFocused.focus();
      }
      lastFocused = null;
    }

    function open() {
      if (!modal) return;
      lastFocused = /** @type {HTMLElement | null} */ (document.activeElement);
      modal.classList.remove('hidden');
      if (isNativeDialog) {
        var dlg = /** @type {HTMLDialogElement} */ (modal);
        if (!dlg.open) dlg.showModal();
      }
      (focusables()[0] || modal).focus();
    }

    function close() {
      if (!modal) return;
      if (isNativeDialog) {
        var dlg = /** @type {HTMLDialogElement} */ (modal);
        if (dlg.open) dlg.close();
        else {
          modal.classList.add('hidden');
          restoreFocus();
        }
        return;
      }
      if (modal.classList.contains('hidden')) return;
      modal.classList.add('hidden');
      restoreFocus();
    }

    Array.prototype.forEach.call(openers, function (button) {
      button.addEventListener('click', /** @param {Event} event */ function (event) {
        event.preventDefault();
        open();
      });
    });

    if (isNativeDialog) {
      modal.addEventListener('click', function (event) {
        if (event.target === modal) close();
      }, { signal: pageLifetime.signal });
      modal.addEventListener('close', function () {
        if (modal) modal.classList.add('hidden');
        restoreFocus();
      }, { signal: pageLifetime.signal });
    } else {
      var backdrop = modal.querySelector('.support-modal__backdrop');
      if (backdrop) backdrop.addEventListener('click', close);
    }

    var closeButton = modal.querySelector('.support-modal__close');
    if (closeButton) closeButton.addEventListener('click', close);
  }

  function isApplePlatform() {
    var nav = /** @type {Navigator & { userAgentData?: { platform?: string } }} */ (navigator);
    var p = (nav.userAgentData && nav.userAgentData.platform) || nav.platform || '';
    return /(Mac|iPhone|iPad|iPod)/i.test(p + ' ' + (nav.userAgent || ''));
  }

  /** @param {EventTarget | null} target */
  function isEditableTarget(target) {
    if (!(target instanceof Element)) return false;
    var tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return target instanceof HTMLElement && (target.isContentEditable || Boolean(target.closest('[contenteditable="true"], [contenteditable=""]')));
  }

  function hasOpenModal() {
    if (document.querySelector('dialog[open]')) return true;
    var cmdk = document.getElementById('cgCommandPalette');
    if (cmdk && !cmdk.hidden) return true;
    var drawer = document.getElementById('cgSourceDrawer');
    if (drawer && !drawer.hidden) return true;
    return false;
  }

  // Preview gate for Global Search Command Palette, Citation Source Drawer and cross-app deep links.
  // Mirrors packages/ui/assets/search-preview-flag.js (classic script cannot statically import ES modules);
  // tests/unit/search-preview-flag.test.mjs holds parity. Strictly OFF by default.
  var SEARCH_PREVIEW_KEY = 'civgraph.preview.search';

  /** @returns {boolean} */
  function syncSearchPreviewFlag() {
    var tokens = null;
    try {
      var params = new URLSearchParams(window.location.search || '');
      var raw = params.get('preview');
      if (raw !== null) {
        tokens = raw.split(',').map(function (part) { return part.trim().toLowerCase(); }).filter(Boolean);
      }
    } catch (error) { /* ignore malformed query */ }
    if (tokens && tokens.length) {
      if (tokens.indexOf('0') !== -1 || tokens.indexOf('off') !== -1 || tokens.indexOf('none') !== -1
        || tokens.indexOf('false') !== -1 || tokens.indexOf('-search') !== -1) {
        try { localStorage.removeItem(SEARCH_PREVIEW_KEY); } catch (error) { /* private mode */ }
        return false;
      }
      if (tokens.indexOf('search') !== -1 || tokens.indexOf('all') !== -1) {
        return true;
      }
    }
    try {
      return localStorage.getItem(SEARCH_PREVIEW_KEY) === '1';
    } catch (error) {
      return false;
    }
  }

  /** @param {boolean} searchPreview */
  function syncHeaderSearchButton(searchPreview) {
    var btn = document.getElementById('headerSearchBtn');
    if (!btn) return;
    btn.hidden = !searchPreview;
    if (!searchPreview) return;
    var apple = isApplePlatform();
    var hint = apple ? '\u2318K' : 'Ctrl+K';
    var label = 'Search Civgraph (' + hint + ')';
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
    var kbd = btn.querySelector('.header-search-btn__kbd');
    if (kbd) kbd.textContent = hint;
  }

  function openPalette() {
    void import('/assets/ui/command-palette.js').then(function (mod) {
      mod.openCommandPalette();
    });
  }

  function openShortcuts() {
    void import('/assets/ui/shortcuts-dialog.js').then(function (mod) {
      mod.openShortcutsDialog();
    });
  }

  function focusPageSearch() {
    var candidates = ['#q', '#browseSearch', '#catalogueSearch', '#el-search-q', 'main input[type="search"]'];
    for (var i = 0; i < candidates.length; i += 1) {
      var input = document.querySelector(/** @type {string} */ (candidates[i]));
      if (input instanceof HTMLElement && input.offsetParent !== null) {
        input.focus();
        return true;
      }
    }
    return false;
  }

  /** @param {boolean} searchPreview */
  function setupKeyboardAndSearch(searchPreview) {
    syncHeaderSearchButton(searchPreview);

    document.addEventListener('keydown', function (event) {
      if (searchPreview && (event.ctrlKey || event.metaKey) && !event.altKey && String(event.key || '').toLowerCase() === 'k') {
        event.preventDefault();
        openPalette();
        return;
      }
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target) || hasOpenModal()) return;

      if (event.key === '?') {
        event.preventDefault();
        openShortcuts();
        return;
      }
      if (event.key === '/') {
        if (focusPageSearch()) {
          event.preventDefault();
        } else if (searchPreview) {
          event.preventDefault();
          openPalette();
        }
      }
    }, { signal: pageLifetime.signal });

    if (searchPreview) {
      document.addEventListener('click', function (event) {
        var target = event.target instanceof Element ? event.target.closest('[data-command-palette-open]') : null;
        if (!target) return;
        event.preventDefault();
        openPalette();
      }, { signal: pageLifetime.signal });
    }
  }

  function setupSourceDrawer() {
    document.addEventListener('click', function (event) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      var trigger = target.closest('[data-source-drawer], [data-source-slug], .cg-ref a[href^="#ref-"]');
      if (!trigger) return;
      var matchedTrigger = trigger;
      event.preventDefault();
      void import('/assets/ui/source-drawer.js').then(function (mod) {
        void mod.openSourceDrawer(mod.extractSourceTrigger(matchedTrigger));
      });
    }, { signal: pageLifetime.signal });
  }

  function ensureGlossaryStylesheet() {
    if (document.querySelector('link[data-cg-glossary-css]')) return;
    var links = document.querySelectorAll('link[rel="stylesheet"]');
    for (var i = 0; i < links.length; i += 1) {
      var item = links[i];
      var href = (item && item.getAttribute('href')) || '';
      if (href.indexOf('components.css') !== -1 || href.indexOf('glossary.css') !== -1) return;
    }
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/assets/ui/components/glossary.css';
    link.setAttribute('data-cg-glossary-css', '');
    document.head.appendChild(link);
  }

  function setupGlossaryPopovers() {
    if (document.querySelector('[data-glossary-term]')) {
      ensureGlossaryStylesheet();
    }
    var glossaryLoaded = false;
    document.addEventListener('click', function (event) {
      if (glossaryLoaded || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      var trigger = target.closest('[data-glossary-term]');
      if (!(trigger instanceof HTMLElement)) return;
      var matchedTrigger = trigger;
      event.preventDefault();
      event.stopPropagation();
      glossaryLoaded = true;
      void import('/assets/ui/glossary-popover.js').then(function (mod) {
        mod.openGlossaryForTrigger(matchedTrigger, { signal: pageLifetime.signal });
      });
    }, { signal: pageLifetime.signal });
  }

  function init() {
    var searchPreview = syncSearchPreviewFlag();
    setupKeyboardAndSearch(searchPreview);
    if (searchPreview) setupSourceDrawer();
    setupGlossaryPopovers();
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
