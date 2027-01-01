/**
 * Civgraph Global Search Command Palette (lazy-loaded on first Ctrl+K / Cmd+K or header button click).
 *
 * Uses the shared site API client (site-api.js) and pure model (command-palette-model.js).
 * Proper ARIA dialog + combobox + listbox semantics, focus trapping, Escape cleanup, and full
 * keyboard navigation (ArrowUp / ArrowDown / Enter / Esc).
 */
import { suggestAll } from './site-api.js';
import {
  PALETTE_DIALOG,
  buildJumpGroup,
  groupSearchResults,
  nextActiveIndex,
} from './command-palette-model.js';

/** @typedef {import('./command-palette-model.js').PaletteGroup} PaletteGroup */
/** @typedef {import('./command-palette-model.js').PaletteEntry} PaletteEntry */

const STYLE_HREF = '/assets/ui/components/command-palette.css';
const DEBOUNCE_MS = 150;
const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

const dialogRun = PALETTE_DIALOG.start();

/** @type {HTMLElement | null} */
let rootEl = null;
/** @type {HTMLInputElement | null} */
let inputEl = null;
/** @type {HTMLElement | null} */
let listEl = null;
/** @type {HTMLElement | null} */
let statusEl = null;
/** @type {HTMLElement | null} */
let lastFocused = null;
/** @type {AbortController | null} */
let sessionController = null;
/** @type {AbortController | null} */
let searchController = null;
/** @type {number | null} */
let debounceTimer = null;
/** @type {PaletteEntry[]} */
let flatEntries = [];
let activeIndex = -1;

/** Load the component stylesheet once if the page did not already link it via components.css. */
function ensureStylesheet() {
  if (document.querySelector('link[data-cg-command-palette-css]')) return;
  const links = document.querySelectorAll('link[rel="stylesheet"]');
  for (const link of links) {
    const href = link.getAttribute('href') || '';
    if (href.includes('components.css') || href.includes('command-palette.css')) return;
  }
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = STYLE_HREF;
  link.setAttribute('data-cg-command-palette-css', '');
  document.head.appendChild(link);
}

/** Build the dialog DOM once, lazily on first open. */
function ensureDom() {
  if (rootEl && document.body.contains(rootEl)) return;
  ensureStylesheet();

  const overlay = document.createElement('div');
  overlay.className = 'cg-cmdk';
  overlay.id = 'cgCommandPalette';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Search Civgraph');
  overlay.hidden = true;

  const backdrop = document.createElement('div');
  backdrop.className = 'cg-cmdk__backdrop';
  backdrop.setAttribute('data-cmdk-close', '');

  const panel = document.createElement('div');
  panel.className = 'cg-cmdk__panel';

  const header = document.createElement('div');
  header.className = 'cg-cmdk__header';

  const iconWrap = document.createElement('span');
  iconWrap.className = 'cg-cmdk__icon';
  iconWrap.setAttribute('aria-hidden', 'true');
  iconWrap.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path></svg>';

  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'cg-cmdk__input';
  input.id = 'cgCommandPaletteInput';
  input.placeholder = 'Search people, elections, maps, places, sources…';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-controls', 'cg-cmdk-list');
  input.setAttribute('aria-label', 'Search Civgraph');

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'cg-cmdk__close';
  closeBtn.setAttribute('aria-label', 'Close search');
  closeBtn.setAttribute('data-cmdk-close', '');
  closeBtn.textContent = 'Esc';

  header.append(iconWrap, input, closeBtn);

  const live = document.createElement('div');
  live.className = 'visually-hidden';
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');

  const list = document.createElement('div');
  list.className = 'cg-cmdk__list';
  list.id = 'cg-cmdk-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Search results');

  const footer = document.createElement('div');
  footer.className = 'cg-cmdk__footer';
  footer.innerHTML = '<span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>Enter</kbd> Open</span><span><kbd>Esc</kbd> Close</span><span><kbd>?</kbd> Shortcuts</span>';

  panel.append(header, live, list, footer);
  overlay.append(backdrop, panel);
  document.body.appendChild(overlay);

  rootEl = overlay;
  inputEl = input;
  listEl = list;
  statusEl = live;
}

/** @returns {HTMLElement[]} */
function backgroundSiblings() {
  /** @type {HTMLElement[]} */
  const out = [];
  for (const el of Array.from(document.body.children)) {
    if (el !== rootEl && el instanceof HTMLElement) out.push(el);
  }
  return out;
}

/** @param {boolean} inert */
function setBackgroundInert(inert) {
  for (const el of backgroundSiblings()) {
    if (inert) {
      el.setAttribute('aria-hidden', 'true');
      if ('inert' in el) el.inert = true;
    } else {
      el.removeAttribute('aria-hidden');
      if ('inert' in el) el.inert = false;
    }
  }
}

/**
 * Render groups into the listbox and reset keyboard selection.
 * @param {PaletteGroup[]} groups
 * @param {{ loading?: boolean, emptyNote?: string }} [opts]
 */
function renderGroups(groups, { loading = false, emptyNote = '' } = {}) {
  if (!listEl || !inputEl) return;
  listEl.textContent = '';
  flatEntries = [];
  activeIndex = -1;
  inputEl.removeAttribute('aria-activedescendant');

  if (loading) {
    const note = document.createElement('p');
    note.className = 'cg-cmdk__status';
    note.textContent = 'Searching Civgraph…';
    listEl.appendChild(note);
  } else if (emptyNote) {
    const note = document.createElement('p');
    note.className = 'cg-cmdk__status';
    note.textContent = emptyNote;
    listEl.appendChild(note);
  }

  for (const group of groups) {
    if (!group.items.length) continue;
    const section = document.createElement('div');
    section.className = 'cg-cmdk__group';
    section.setAttribute('role', 'group');
    const headingId = `cg-cmdk-group-${group.id}`;
    section.setAttribute('aria-labelledby', headingId);

    const heading = document.createElement('div');
    heading.className = 'cg-cmdk__group-heading';
    heading.id = headingId;
    const labelSpan = document.createElement('span');
    labelSpan.textContent = group.label;
    heading.appendChild(labelSpan);
    if (group.total > group.items.length) {
      const countSpan = document.createElement('span');
      countSpan.className = 'cg-cmdk__group-count';
      countSpan.textContent = `${group.total}`;
      heading.appendChild(countSpan);
    }
    section.appendChild(heading);

    for (const item of group.items) {
      const entryIndex = flatEntries.length;
      flatEntries.push(item);

      const option = document.createElement('a');
      option.className = 'cg-cmdk__option';
      option.id = item.id;
      option.href = item.href;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.dataset['cmdkIndex'] = String(entryIndex);

      const main = document.createElement('span');
      main.className = 'cg-cmdk__option-main';

      const title = document.createElement('span');
      title.className = 'cg-cmdk__option-title';
      title.textContent = item.title;
      main.appendChild(title);

      if (item.subtitle) {
        const sub = document.createElement('span');
        sub.className = 'cg-cmdk__option-sub';
        sub.textContent = item.subtitle;
        main.appendChild(sub);
      }

      const trail = document.createElement('span');
      trail.className = 'cg-cmdk__option-trail';

      if (item.meta) {
        const meta = document.createElement('span');
        meta.className = 'cg-cmdk__option-meta';
        meta.textContent = item.meta;
        trail.appendChild(meta);
      }

      if (item.badge) {
        const badge = document.createElement('span');
        badge.className = 'cg-cmdk__badge';
        badge.textContent = item.badge;
        trail.appendChild(badge);
      }

      option.append(main, trail);
      section.appendChild(option);
    }

    listEl.appendChild(section);
  }

  if (flatEntries.length > 0) setActive(0);
}

/** @param {number} index */
function setActive(index) {
  if (!listEl || !inputEl) return;
  activeIndex = index;
  const options = listEl.querySelectorAll('[role="option"]');
  options.forEach((opt, i) => {
    opt.setAttribute('aria-selected', i === activeIndex ? 'true' : 'false');
  });
  const active = activeIndex >= 0 ? options[activeIndex] : null;
  if (active instanceof HTMLElement) {
    inputEl.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  } else {
    inputEl.removeAttribute('aria-activedescendant');
  }
}

/** @param {string} text */
function announce(text) {
  if (statusEl) statusEl.textContent = text;
}

/** @param {string} rawQuery */
async function runSearch(rawQuery) {
  searchController?.abort();
  const q = rawQuery.trim();
  const jumpGroup = buildJumpGroup(q);

  if (q.replace(/\s+/g, '').length < 2) {
    renderGroups([jumpGroup]);
    announce(q ? 'Type at least two characters to search Civgraph records.' : 'Quick navigation destinations shown.');
    return;
  }

  const controller = new AbortController();
  searchController = controller;
  renderGroups([jumpGroup], { loading: true });

  const answer = await suggestAll(q, controller.signal);
  if (controller.signal.aborted || !inputEl || inputEl.value.trim() !== q) return;

  const entityGroups = answer ? groupSearchResults(answer.items, answer.counts) : [];
  const allGroups = [...entityGroups, jumpGroup];
  const matchedCount = entityGroups.reduce((sum, g) => sum + g.items.length, 0);
  const emptyNote = matchedCount === 0
    ? (answer ? `No direct Civgraph record matches for “${q}”. Try an archive search below.` : `Quick search links for “${q}”.`)
    : '';
  renderGroups(allGroups, { emptyNote });
  announce(matchedCount > 0 ? `${matchedCount} matching records across ${entityGroups.length} categories.` : emptyNote);
}

/** @param {KeyboardEvent} event */
function handleKeydown(event) {
  if (!rootEl || dialogRun.state() !== 'open') return;

  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeCommandPalette();
    return;
  }

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    setActive(nextActiveIndex(activeIndex, 1, flatEntries.length));
    return;
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault();
    setActive(nextActiveIndex(activeIndex, -1, flatEntries.length));
    return;
  }

  if (event.key === 'Enter') {
    const selected = activeIndex >= 0 ? flatEntries[activeIndex] : null;
    if (selected) {
      event.preventDefault();
      closeCommandPalette();
      window.location.assign(selected.href);
    } else if (inputEl && inputEl.value.trim().length >= 2) {
      event.preventDefault();
      const q = inputEl.value.trim();
      closeCommandPalette();
      window.location.assign(`/browse/?q=${encodeURIComponent(q)}`);
    }
    return;
  }

  if (event.key === 'Tab') {
    const items = Array.from(rootEl.querySelectorAll(FOCUSABLE_SELECTOR))
      .filter((el) => el instanceof HTMLElement && el.offsetParent !== null);
    if (!items.length) return;
    const first = /** @type {HTMLElement} */ (items[0]);
    const last = /** @type {HTMLElement} */ (items[items.length - 1]);
    if (event.shiftKey && (document.activeElement === first || !rootEl.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !rootEl.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  }
}

/** @returns {boolean} */
export function isCommandPaletteOpen() {
  return dialogRun.state() === 'open';
}

/**
 * Open the Global Search Command Palette.
 * @param {{ initialQuery?: string }} [options]
 */
export function openCommandPalette({ initialQuery } = {}) {
  if (dialogRun.state() === 'open') {
    inputEl?.focus();
    return;
  }
  ensureDom();
  if (!rootEl || !inputEl || !listEl) return;

  lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  dialogRun.to('open');
  rootEl.hidden = false;
  setBackgroundInert(true);

  sessionController?.abort();
  sessionController = new AbortController();
  const { signal } = sessionController;

  document.addEventListener('keydown', handleKeydown, { capture: true, signal });

  rootEl.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('[data-cmdk-close]')) {
      event.preventDefault();
      closeCommandPalette();
      return;
    }
    if (target.closest('[role="option"]')) {
      closeCommandPalette();
    }
  }, { signal });

  listEl.addEventListener('mousemove', (event) => {
    const option = event.target instanceof Element ? event.target.closest('[role="option"]') : null;
    if (!(option instanceof HTMLElement)) return;
    const idx = Number(option.dataset['cmdkIndex']);
    if (Number.isInteger(idx) && idx !== activeIndex) setActive(idx);
  }, { signal });

  inputEl.addEventListener('input', () => {
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    const val = inputEl ? inputEl.value : '';
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      void runSearch(val);
    }, DEBOUNCE_MS);
  }, { signal });

  if (typeof initialQuery === 'string') inputEl.value = initialQuery;
  void runSearch(inputEl.value);
  inputEl.focus();
  inputEl.select();
}

/** Close the Global Search Command Palette and restore prior focus. */
export function closeCommandPalette() {
  if (dialogRun.state() !== 'open') return;
  dialogRun.to('closed');
  if (debounceTimer !== null) {
    window.clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  searchController?.abort();
  searchController = null;
  sessionController?.abort();
  sessionController = null;
  if (rootEl) rootEl.hidden = true;
  setBackgroundInert(false);
  if (lastFocused && document.contains(lastFocused)) {
    lastFocused.focus();
  }
  lastFocused = null;
}
