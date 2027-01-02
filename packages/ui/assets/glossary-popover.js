/**
 * Shared viewport-clamped Glossary Popover controller (HIG Wave 4).
 *
 * Obeys R7 (GLOSSARY_POPOVER defineToggle), R8 ({ signal } cleanup), R9 (tokens only via
 * glossary.css), R10 (optional runtime i18n lookup via window.civgraphI18n), and R11 (strict JSDoc).
 *
 * Single-active popover at a time: clicking or activating via Enter/Space on any
 * `[data-glossary-term]` button opens the shared floating popover; pressing Escape closes it and
 * restores focus to the trigger; clicking outside closes it cleanly.
 */
import {
  GLOSSARY_CATEGORY_LABELS,
  GLOSSARY_POPOVER,
  computeGlossaryPosition,
  getGlossaryEntry,
} from './glossary-model.js';

const STYLE_HREF = '/assets/ui/components/glossary.css';
const POPOVER_ID = 'cgGlossaryPopover';

/**
 * @typedef {{
 *   openForTrigger: (trigger: HTMLElement) => boolean,
 *   close: (opts?: { restoreFocus?: boolean }) => void,
 *   isOpen: () => boolean,
 *   activeTerm: () => string | null,
 *   dispose: () => void,
 * }} GlossaryController
 */

/**
 * Optional runtime translation helper when the language preview is active (R10).
 * @param {string} key
 * @param {string} fallback
 * @returns {string}
 */
function translate(key, fallback) {
  const g = /** @type {{ civgraphI18n?: { t?: (k: string, fb?: string) => string } }} */ (window);
  if (g.civgraphI18n && typeof g.civgraphI18n.t === 'function') {
    const out = g.civgraphI18n.t(key, fallback);
    if (out) return out;
  }
  return fallback;
}

/** Load glossary.css once if the page does not already link components.css or glossary.css. */
function ensureStylesheet() {
  if (document.querySelector('link[data-cg-glossary-css]')) return;
  const links = document.querySelectorAll('link[rel="stylesheet"]');
  for (const link of links) {
    const href = link.getAttribute('href') || '';
    if (href.includes('components.css') || href.includes('glossary.css')) return;
  }
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = STYLE_HREF;
  link.setAttribute('data-cg-glossary-css', '');
  document.head.appendChild(link);
}

/** @type {GlossaryController | null} */
let singleton = null;

/**
 * Initialize delegated glossary popover handling inside `root`.
 * Calling this multiple times on `document` returns the active controller without double-binding.
 *
 * @param {Document | HTMLElement} [root]
 * @param {{ signal?: AbortSignal | undefined }} [options]
 * @returns {GlossaryController}
 */
export function initGlossaryPopovers(root = document, options = {}) {
  if (root === document && singleton) return singleton;

  const controller = new AbortController();
  const { signal } = controller;
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }
  }

  const run = GLOSSARY_POPOVER.start();
  /** @type {HTMLElement | null} */
  let popoverEl = null;
  /** @type {HTMLElement | null} */
  let titleEl = null;
  /** @type {HTMLElement | null} */
  let categoryEl = null;
  /** @type {HTMLElement | null} */
  let bodyEl = null;
  /** @type {HTMLElement | null} */
  let activeTrigger = null;
  /** @type {string | null} */
  let currentKey = null;

  function ensurePopover() {
    if (popoverEl && document.body.contains(popoverEl)) return popoverEl;
    ensureStylesheet();

    const existing = document.getElementById(POPOVER_ID);
    if (existing) existing.remove();

    const el = document.createElement('div');
    el.id = POPOVER_ID;
    el.className = 'cg-glossary-popover';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'false');
    el.setAttribute('aria-labelledby', 'cgGlossaryTitle');
    el.setAttribute('aria-describedby', 'cgGlossaryBody');
    el.hidden = true;

    const header = document.createElement('div');
    header.className = 'cg-glossary-popover__header';

    const headingWrap = document.createElement('div');
    headingWrap.className = 'cg-glossary-popover__heading';

    const cat = document.createElement('span');
    cat.className = 'cg-glossary-popover__category';

    const title = document.createElement('h3');
    title.id = 'cgGlossaryTitle';
    title.className = 'cg-glossary-popover__title';

    headingWrap.append(cat, title);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'cg-glossary-popover__close';
    closeBtn.setAttribute('aria-label', translate('glossary.close', 'Close definition'));
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      close({ restoreFocus: true });
    }, { signal });

    header.append(headingWrap, closeBtn);

    const body = document.createElement('p');
    body.id = 'cgGlossaryBody';
    body.className = 'cg-glossary-popover__body';

    el.append(header, body);
    document.body.appendChild(el);

    popoverEl = el;
    titleEl = title;
    categoryEl = cat;
    bodyEl = body;
    return el;
  }

  function reposition() {
    if (!popoverEl || !activeTrigger || popoverEl.hidden) return;
    if (!document.contains(activeTrigger)) {
      close();
      return;
    }
    const triggerRect = activeTrigger.getBoundingClientRect();
    const popRect = popoverEl.getBoundingClientRect();
    const pos = computeGlossaryPosition(
      triggerRect,
      { width: popRect.width || 288, height: popRect.height || 110 },
      { width: window.innerWidth, height: window.innerHeight }
    );
    popoverEl.style.top = `${pos.top}px`;
    popoverEl.style.insetInlineStart = `${pos.left}px`;
    popoverEl.dataset['placement'] = pos.placement;
  }

  /** @param {{ restoreFocus?: boolean }} [opts] */
  function close(opts = {}) {
    const prevTrigger = activeTrigger;
    if (prevTrigger) {
      prevTrigger.setAttribute('aria-expanded', 'false');
    }
    activeTrigger = null;
    currentKey = null;
    if (popoverEl) {
      popoverEl.hidden = true;
    }
    if (run.state() === 'open') {
      run.to('closed');
    }
    if (opts.restoreFocus && prevTrigger && document.contains(prevTrigger)) {
      prevTrigger.focus({ preventScroll: true });
    }
  }

  /**
   * Open the glossary popover for a `[data-glossary-term]` trigger element (or toggle it closed if
   * the same trigger is already open).
   * @param {HTMLElement} trigger
   * @returns {boolean}
   */
  function openForTrigger(trigger) {
    const rawKey = trigger.dataset['glossaryTerm'] || trigger.getAttribute('data-glossary-term');
    const entry = getGlossaryEntry(rawKey);
    if (!entry) return false;

    if (run.state() === 'open' && activeTrigger === trigger) {
      close({ restoreFocus: false });
      return false;
    }

    if (activeTrigger && activeTrigger !== trigger) {
      activeTrigger.setAttribute('aria-expanded', 'false');
    }

    const el = ensurePopover();
    if (titleEl) titleEl.textContent = translate(entry.i18nTermKey, entry.term);
    if (categoryEl) {
      const catLabel = GLOSSARY_CATEGORY_LABELS[entry.category] || entry.category;
      categoryEl.textContent = translate(`glossary.category.${entry.category}`, catLabel);
    }
    if (bodyEl) bodyEl.textContent = translate(entry.i18nSummaryKey, entry.summary);

    activeTrigger = trigger;
    currentKey = entry.key;
    trigger.setAttribute('aria-controls', POPOVER_ID);
    trigger.setAttribute('aria-expanded', 'true');

    el.hidden = false;
    if (run.state() === 'closed') {
      run.to('open');
    }
    reposition();
    return true;
  }

  root.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const trigger = target ? /** @type {HTMLElement | null} */ (target.closest('[data-glossary-term]')) : null;
    if (trigger) {
      event.preventDefault();
      event.stopPropagation();
      openForTrigger(trigger);
      return;
    }
    if (run.state() === 'open' && popoverEl && (!target || !popoverEl.contains(target))) {
      close({ restoreFocus: false });
    }
  }, { signal });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || run.state() !== 'open') return;
    event.preventDefault();
    event.stopPropagation();
    close({ restoreFocus: true });
  }, { signal });

  window.addEventListener('resize', () => {
    if (run.state() === 'open') reposition();
  }, { passive: true, signal });

  window.addEventListener('scroll', () => {
    if (run.state() === 'open') reposition();
  }, { passive: true, capture: true, signal });

  /** @type {GlossaryController} */
  const api = {
    openForTrigger,
    close,
    isOpen: () => run.state() === 'open',
    activeTerm: () => currentKey,
    dispose: () => {
      close();
      controller.abort();
      if (popoverEl) {
        popoverEl.remove();
        popoverEl = null;
      }
      if (singleton === api) singleton = null;
    },
  };

  if (root === document) singleton = api;
  return api;
}

/**
 * Convenience entry point for lazy-loading from `site-chrome.js`: initializes the singleton
 * document controller (if not already bound) and opens the popover for `trigger`.
 *
 * @param {HTMLElement} trigger
 * @param {{ signal?: AbortSignal | undefined }} [options]
 * @returns {boolean}
 */
export function openGlossaryForTrigger(trigger, options = {}) {
  const api = initGlossaryPopovers(document, options);
  return api.openForTrigger(trigger);
}
