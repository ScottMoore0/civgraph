/**
 * Unified Share / Cite popover controller (HIG Wave 3, R7/R8/R11).
 *
 * Provides compact, reusable sharing actions (`Copy link`, `Copy citation`, `Print / Save PDF`,
 * and progressive `navigator.share()` on capable devices) anchored to a trigger button.
 */
import {
  SHARE_POPOVER,
  buildCitationText,
  buildShareActions,
} from './share-popover-model.js';

/** @typedef {import('./share-popover-model.js').ShareActionId} ShareActionId */

/**
 * @typedef {{
 *   title?: string | undefined,
 *   url?: string | undefined,
 *   citation?: string | undefined,
 *   publisher?: string | undefined,
 *   date?: string | undefined,
 *   signal?: AbortSignal | undefined
 * }} SharePopoverOptions
 */

/**
 * Copy text to clipboard with fallback to execCommand where Clipboard API is blocked.
 * @param {string} text
 * @returns {Promise<boolean>}
 */
async function copyText(text) {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback below */ }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Mount a Share / Cite popover menu onto a trigger button.
 * @param {HTMLElement} trigger
 * @param {SharePopoverOptions} [options]
 */
export function mountSharePopover(trigger, options = {}) {
  const controller = new AbortController();
  const signal = options.signal || controller.signal;
  if (options.signal) {
    options.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  const run = SHARE_POPOVER.start();
  const panelId = trigger.getAttribute('aria-controls') || `cg-share-popover-${Math.random().toString(36).slice(2, 8)}`;
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', panelId);

  const panel = document.createElement('div');
  panel.id = panelId;
  panel.className = 'cg-popover cg-share-popover';
  panel.setAttribute('role', 'menu');
  panel.hidden = true;

  const statusEl = document.createElement('p');
  statusEl.className = 'cg-share-popover__status';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');

  const resolvePayload = () => {
    const url = options.url || trigger.dataset['shareUrl'] || window.location.href;
    const title = options.title || trigger.dataset['shareTitle'] || document.title || 'Civgraph';
    const publisher = options.publisher || trigger.dataset['sharePublisher'] || 'Civgraph';
    const date = options.date || trigger.dataset['shareDate'] || '';
    const citation = options.citation || trigger.dataset['shareCitation']
      || buildCitationText({ title, url, publisher, date });
    return { url, title, citation };
  };

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const actions = buildShareActions({ canNativeShare });
  const list = document.createElement('ul');
  list.className = 'cg-menu';

  for (const action of actions) {
    const li = document.createElement('li');
    li.setAttribute('role', 'none');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    btn.dataset['shareAction'] = action.id;
    btn.textContent = action.label;
    li.appendChild(btn);
    list.appendChild(li);
  }
  panel.append(list, statusEl);
  trigger.insertAdjacentElement('afterend', panel);

  /** @param {boolean} open @param {{ restoreFocus?: boolean }} [opts] */
  const setOpen = (open, { restoreFocus = false } = {}) => {
    const next = open ? 'open' : 'closed';
    if (run.state() === next) return;
    run.to(next);
    panel.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) {
      statusEl.textContent = '';
      const first = /** @type {HTMLElement | null} */ (panel.querySelector('[role="menuitem"]'));
      requestAnimationFrame(() => first?.focus({ preventScroll: true }));
    } else if (restoreFocus) {
      trigger.focus({ preventScroll: true });
    }
  };

  /** @param {ShareActionId} actionId */
  const runAction = async (actionId) => {
    const { url, title, citation } = resolvePayload();
    if (actionId === 'copy-link') {
      const ok = await copyText(url);
      statusEl.textContent = ok ? 'Link copied' : 'Unable to copy link';
      return;
    }
    if (actionId === 'copy-citation') {
      const ok = await copyText(citation);
      statusEl.textContent = ok ? 'Citation copied' : 'Unable to copy citation';
      return;
    }
    if (actionId === 'print') {
      setOpen(false);
      window.print();
      return;
    }
    if (actionId === 'native-share' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text: citation, url });
        setOpen(false);
      } catch {
        // User cancelled native share sheet.
      }
    }
  };

  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    setOpen(run.state() !== 'open');
  }, { signal });

  panel.addEventListener('click', (event) => {
    const btn = /** @type {HTMLElement | null} */ (/** @type {Element | null} */ (event.target)?.closest?.('[data-share-action]'));
    if (!btn) return;
    const action = /** @type {ShareActionId} */ (btn.dataset['shareAction']);
    void runAction(action);
  }, { signal });

  panel.addEventListener('keydown', (event) => {
    const items = /** @type {HTMLElement[]} */ ([...panel.querySelectorAll('[role="menuitem"]')]);
    if (!items.length) return;
    const idx = items.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false, { restoreFocus: true });
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(idx + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(idx - 1 + items.length) % items.length]?.focus();
    }
  }, { signal });

  document.addEventListener('click', (event) => {
    if (run.state() !== 'open') return;
    const target = /** @type {Node | null} */ (event.target);
    if (target && (panel.contains(target) || trigger.contains(target))) return;
    setOpen(false);
  }, { signal });

  return {
    open: () => setOpen(true),
    close: () => setOpen(false),
    isOpen: () => run.state() === 'open',
    dispose: () => {
      controller.abort();
      panel.remove();
    },
  };
}

/**
 * Auto-bind every `[data-share-popover]` button inside a root element.
 * @param {ParentNode} root
 * @param {{ signal?: AbortSignal | undefined }} [options]
 */
export function initSharePopovers(root = document, options = {}) {
  const buttons = /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-share-popover]'));
  const handles = [];
  for (const btn of buttons) {
    if (btn.dataset['sharePopoverMounted'] === '1') continue;
    btn.dataset['sharePopoverMounted'] = '1';
    handles.push(mountSharePopover(btn, { signal: options.signal }));
  }
  return handles;
}
