/**
 * The search apps' shared behaviour: the browser wiring the Independent PRONI Search
 * (site/apps/proni-search/app.js) and the Independent QUB Library Search
 * (site/apps/qub-catalogue/app.js) both run, written once. Each app supplies its config (its
 * elements, labels, API adapter and renderers); nothing here knows either catalogue. Served at
 * /pkg/ui/search-app/controller.js (packages/served.json).
 *
 *   createRouter          client routing: go, back (to the app's home when the reader arrived on a
 *                         deep link), popstate, a route token so a stale render changes nothing
 *   createModal           the record dialog: open, close, Escape, [data-close], the page held still
 *   copyText, createCopyFlash   copy to the clipboard (with the focus-keeping fallback) and the
 *                         "Copied" confirmation's timer
 *   onClicks, isModified  one delegated click handler, rules in order, a modified click left to
 *                         the browser from a given rule on
 *   bindSortDirection     the A–Z / Z–A sort-direction button
 *   bindDisclosure        a show/hide button (advanced search, the filter panel on a phone)
 *   observeSentinel, nearSentinel   endless scroll: load the next page as the end comes near
 *   createPagedResults    a search's results, page by page, with a run per query
 *   bindExport            the "Export results" button: a CSV download of the current search
 *
 * Rule R8: every listener takes the app's AbortSignal; the observer, timers and in-flight requests
 * are released when it aborts.
 */

/**
 * A machine run (packages/core/src/state-machine.mjs `start()`).
 * @template {string} S
 * @typedef {{ state: () => S, to: (next: S) => S }} MachineRun
 */

/* ============================== routing ============================== */

/**
 * @param {object} o
 * @param {string} o.home                  the app's home address, for back() on a deep link
 * @param {(token: number) => void} o.onRoute  draw the view the address names; `token` is this route's
 * @param {() => void} [o.beforeGo]         run before each in-app navigation (close a dialog)
 * @param {AbortSignal} o.signal
 */
export function createRouter({ home, onRoute, beforeGo, signal }) {
  let token = 0;
  let inAppNavs = 0;
  const run = () => { token += 1; onRoute(token); };
  /** @param {string | null} url @param {boolean} [replace] replace the history entry instead of adding one */
  const go = (url, replace) => {
    beforeGo?.();
    if (replace) history.replaceState(null, '', url); else history.pushState(null, '', url);
    inAppNavs += 1;
    run();
  };
  window.addEventListener('popstate', run, { signal });
  return {
    go,
    run,
    /** Back to where the reader was in the app, or to its home when they arrived here directly. */
    back: () => { if (inAppNavs > 0) history.back(); else go(home, true); },
    /** The current route's token: a render that began under an older one is stale. */
    token: () => token,
  };
}

/* ============================== dialog ============================== */

/**
 * @param {object} o
 * @param {HTMLElement} o.root     the dialog's outer element (<dialog> or hidden container); [data-close] inside it closes it
 * @param {HTMLElement} o.body     where its content goes
 * @param {MachineRun<'closed' | 'open'>} o.machine
 * @param {AbortSignal} o.signal
 */
export function createModal({ root, body, machine, signal }) {
  const isNativeDialog = typeof HTMLDialogElement !== 'undefined' && root instanceof HTMLDialogElement && typeof root.showModal === 'function';
  /** @type {HTMLElement | null} */
  let lastFocused = null;

  const restoreFocus = () => {
    if (lastFocused && typeof lastFocused.focus === 'function' && document.contains(lastFocused)) {
      lastFocused.focus();
    }
    lastFocused = null;
  };

  /** @param {boolean} open */
  const show = (open) => {
    const next = open ? 'open' : 'closed';
    if (open) {
      if (machine.state() !== 'open') {
        lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        machine.to('open');
      }
      if (isNativeDialog) {
        const dlg = /** @type {HTMLDialogElement} */ (root);
        root.hidden = false;
        if (!dlg.open) dlg.showModal();
        const closeBtn = root.querySelector('[data-close]');
        if (closeBtn instanceof HTMLElement) closeBtn.focus();
      } else {
        root.hidden = false;
        document.body.style.overflow = 'hidden';
      }
      return;
    }

    if (isNativeDialog) {
      const dlg = /** @type {HTMLDialogElement} */ (root);
      if (dlg.open) {
        dlg.close();
        return;
      }
    }
    if (machine.state() !== next) machine.to(next);
    root.hidden = true;
    document.body.style.overflow = '';
    restoreFocus();
  };

  root.addEventListener('click', (e) => {
    const target = /** @type {Element | null} */ (e.target);
    if (isNativeDialog && target === root) {
      show(false);
      return;
    }
    if (target?.closest('[data-close]')) show(false);
  }, { signal });

  if (isNativeDialog) {
    root.addEventListener('close', () => {
      if (machine.state() !== 'closed') machine.to('closed');
      root.hidden = true;
      document.body.style.overflow = '';
      restoreFocus();
    }, { signal });
  } else {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && machine.state() === 'open') show(false);
    }, { signal });
  }

  return {
    /** Open it with `html` in it. @param {string} html */
    open(html) { body.innerHTML = html; show(true); },
    /** Replace its content (a load that finished). @param {string} html */
    fill(html) { body.innerHTML = html; },
    close: () => show(false),
    isOpen: () => machine.state() === 'open',
  };
}

/* ============================== clipboard ============================== */

/**
 * Copy with a hidden textarea where the Clipboard API is refused. Focus goes back where it was:
 * the textarea has to take it for execCommand('copy'), and leaving it on <body> lost a keyboard
 * reader's place in the results.
 * @param {string} text
 */
function fallbackCopy(text) {
  const previous = /** @type {HTMLElement | null} */ (document.activeElement);
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.focus(); ta.select();
  try { document.execCommand('copy'); } catch { /* no-op */ }
  document.body.removeChild(ta);
  if (previous && typeof previous.focus === 'function' && document.contains(previous)) previous.focus();
}

/** Copy text to the clipboard. @param {string} text */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); } catch { fallbackCopy(text); }
}

/**
 * The copy confirmation of each element. `flash(el, ms, show)` puts it up with `show()`, which
 * returns what takes it down; a second copy while it shows only restarts the timer (so a button
 * never saves "Copied" as the label to put back).
 * @param {{ start: () => MachineRun<'idle' | 'copied'> }} machine  copyFlashMachine(name)
 * @param {AbortSignal} [signal]  clears the timers
 */
export function createCopyFlash(machine, signal) {
  /** @type {WeakMap<Element, { run: MachineRun<'idle' | 'copied'>, timer: ReturnType<typeof setTimeout> | undefined, hide: () => void }>} */
  const flashes = new WeakMap();
  /** @type {Set<ReturnType<typeof setTimeout>>} */
  const timers = new Set();
  signal?.addEventListener('abort', () => { for (const t of timers) clearTimeout(t); timers.clear(); }, { once: true });
  /** @param {Element} el @param {number} ms @param {() => () => void} show */
  return function flash(el, ms, show) {
    let current = flashes.get(el);
    if (!current) {
      current = { run: machine.start(), timer: undefined, hide: () => {} };
      flashes.set(el, current);
    }
    const f = current;
    if (f.run.state() === 'idle') {
      f.run.to('copied');
      f.hide = show();
    }
    if (f.timer !== undefined) { clearTimeout(f.timer); timers.delete(f.timer); }
    f.timer = setTimeout(() => {
      if (f.timer !== undefined) timers.delete(f.timer);
      f.run.to('idle');
      f.hide();
    }, ms);
    timers.add(f.timer);
  };
}

/* ============================== clicks ============================== */

/** A click with a modifier or another button: the browser's (a new tab), not the app's. @param {MouseEvent} e */
export const isModified = (e) => e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;

/**
 * One delegated click handler. Rules run in order and the first whose selector matches handles the
 * click. From the first rule marked `plain` on, a modified click is left to the browser.
 * @param {EventTarget} root
 * @param {Array<{ sel: string, run: (el: HTMLElement, e: MouseEvent) => void, plain?: boolean, keepDefault?: boolean }>} rules
 *   keepDefault: do not preventDefault (a close button)
 * @param {AbortSignal} signal
 */
export function onClicks(root, rules, signal) {
  root.addEventListener('click', (raw) => {
    const e = /** @type {MouseEvent} */ (raw);
    const target = /** @type {Element | null} */ (e.target);
    if (!target || typeof target.closest !== 'function') return;
    for (const rule of rules) {
      if (rule.plain && isModified(e)) return;
      const el = /** @type {HTMLElement | null} */ (target.closest(rule.sel));
      if (!el) continue;
      if (!rule.keepDefault) e.preventDefault();
      rule.run(el, e);
      return;
    }
  }, { signal });
}

/* ============================== controls ============================== */

/** The sort-direction button's texts. */
export const SORT_DIRECTION_TEXT = Object.freeze({
  asc: { label: 'A–Z', arrow: '▲', title: 'Sort ascending - click for descending', aria: 'Sort direction: ascending' },
  desc: { label: 'Z–A', arrow: '▼', title: 'Sort descending - click for ascending', aria: 'Sort direction: descending' },
});

/**
 * Draw the sort-direction button for a direction (its `data-dir`, label, arrow, title, name).
 * @param {HTMLElement} button  holds `labelSel` and `arrowSel`
 * @param {'asc' | 'desc'} dir
 * @param {{ labelSel: string, arrowSel: string }} sel
 */
export function setSortDirection(button, dir, { labelSel, arrowSel }) {
  const t = SORT_DIRECTION_TEXT[dir];
  button.dataset['dir'] = dir;
  const label = button.querySelector(labelSel);
  const arrow = button.querySelector(arrowSel);
  if (!label || !arrow) throw new TypeError('the sort-direction button lacks its label or arrow');
  label.textContent = t.label;
  arrow.textContent = t.arrow;
  button.title = t.title;
  button.setAttribute('aria-label', t.aria);
}

/**
 * The sort-direction button: each press flips `data-dir` and calls onChange.
 * @param {HTMLElement} button
 * @param {{ labelSel: string, arrowSel: string, onChange: (dir: 'asc' | 'desc') => void, signal: AbortSignal }} o
 */
export function bindSortDirection(button, { labelSel, arrowSel, onChange, signal }) {
  button.addEventListener('click', () => {
    const next = button.dataset['dir'] === 'asc' ? 'desc' : 'asc';
    setSortDirection(button, next, { labelSel, arrowSel });
    onChange(next);
  }, { signal });
}

/**
 * A show/hide button for a panel: `aria-expanded`, the panel's `hidden`, and the button's text.
 * @param {HTMLElement} button
 * @param {HTMLElement} panel
 * @param {{ text?: (open: boolean) => string, onToggle?: (open: boolean) => void, signal: AbortSignal }} o
 */
export function bindDisclosure(button, panel, { text, onToggle, signal }) {
  button.addEventListener('click', () => {
    const open = panel.hidden;
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (text) button.textContent = text(open);
    onToggle?.(open);
  }, { signal });
}

/* ============================== endless scroll ============================== */

/**
 * Call `onVisible` whenever the sentinel (an empty element after the results) comes within
 * `rootMargin` of the screen; the observer is released when the signal aborts.
 * @param {Element} sentinel
 * @param {() => void} onVisible
 * @param {{ rootMargin?: string, signal: AbortSignal }} o
 */
export function observeSentinel(sentinel, onVisible, { rootMargin = '600px', signal }) {
  const observer = new IntersectionObserver((entries) => {
    if (/** @type {IntersectionObserverEntry} */ (entries[0]).isIntersecting) onVisible();
  }, { rootMargin });
  observer.observe(sentinel);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  return observer;
}

/**
 * Is the end of the results on screen or nearly (a short page leaves the sentinel in view, and the
 * observer, which fires on a change, would never fire again)?
 * @param {Element} sentinel @param {number} [margin] px below the screen
 */
export const nearSentinel = (sentinel, margin = 300) => sentinel.getBoundingClientRect().top < window.innerHeight + margin;

/**
 * A page of results, as the app's API adapter answers it.
 * @template R
 * @typedef {{ rows: R[], more: boolean, total?: number | null, capped?: boolean }} ResultsPage
 */

/**
 * A search's results, page by page: a new query starts a run (and aborts the last one's request),
 * the next page loads as the sentinel comes near, and pages keep loading until the screen is full.
 * A stale answer changes nothing.
 * @template R
 * @param {object} o
 * @param {MachineRun<'idle' | 'loading' | 'done' | 'failed'>} o.machine  resultsMachine(name).start()
 * @param {Element} o.sentinel
 * @param {(offset: number, signal: AbortSignal) => Promise<ResultsPage<R>>} o.fetchPage
 * @param {(page: ResultsPage<R>, first: boolean, offset: number) => void} o.render  draw a page (first: replace)
 * @param {(error: Error) => void} o.onError
 * @param {(loading: boolean) => void} [o.onLoading]
 * @param {() => boolean} o.isActive   is the results view shown (no loading behind a record page)
 * @param {AbortSignal} o.signal
 */
export function createPagedResults({ machine, sentinel, fetchPage, render, onError, onLoading, isActive, signal }) {
  /** @type {AbortController | null} */
  let run = null;
  let offset = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let fill;
  const stop = () => { run?.abort(); clearTimeout(fill); };
  signal.addEventListener('abort', stop, { once: true });

  /** @param {boolean} first */
  async function load(first) {
    if (signal.aborted) return;
    if (first) {
      stop();
      run = new AbortController();
      offset = 0;
      machine.to('idle');
    } else if (!run || machine.state() !== 'idle') return;
    const current = /** @type {AbortController} */ (run);
    machine.to('loading');
    onLoading?.(true);
    /** @type {ResultsPage<R>} */
    let page;
    try {
      page = await fetchPage(offset, current.signal);
    } catch (error) {
      if (current.signal.aborted) return;
      machine.to('failed');
      onLoading?.(false);
      onError(/** @type {Error} */ (error));
      return;
    }
    if (current.signal.aborted) return;
    render(page, first, offset);
    offset += page.rows.length;
    machine.to(page.more ? 'idle' : 'done');
    onLoading?.(false);
    if (page.more && isActive() && nearSentinel(sentinel)) fill = setTimeout(() => { void load(false); }, 80);
  }

  observeSentinel(sentinel, () => { if (isActive() && machine.state() === 'idle') void load(false); }, { signal });
  return {
    /** Start the current query from its first page. */
    reset: () => load(true),
    /** Load the next page, if there is one and none is loading. */
    more: () => load(false),
    /** Stop the current query (the view moved away). */
    stop,
    state: () => machine.state(),
  };
}

/* ============================== export ============================== */

/**
 * The "Export results" button: enabled while `href()` names a download, which a press starts.
 * @param {HTMLButtonElement} button
 * @param {{ href: () => string | null, signal: AbortSignal }} o
 */
export function bindExport(button, { href, signal }) {
  button.addEventListener('click', () => {
    const url = href();
    if (url) window.location.href = url; // a streamed CSV download
  }, { signal });
  return { refresh: () => { button.disabled = !href(); } };
}
