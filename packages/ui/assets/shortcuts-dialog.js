/**
 * Civgraph "?" Keyboard Shortcuts native <dialog> (lazy-loaded on first "?" press).
 *
 * Uses native <dialog> showModal() / close() for top-layer stacking, automatic focus trap,
 * Esc dismissal, click-outside backdrop close, and focus restoration to the prior element.
 */
import {
  SHORTCUTS_DIALOG,
  getShortcutGroups,
  isApplePlatform,
} from './shortcuts-dialog-model.js';
import { isSearchPreviewEnabled } from './search-preview-flag.js';

const STYLE_HREF = '/assets/ui/components/kbd.css';
const DIALOG_ID = 'cgShortcutsDialog';

const dialogRun = SHORTCUTS_DIALOG.start();

/** @type {HTMLDialogElement | null} */
let dialogEl = null;
/** @type {HTMLElement | null} */
let bodyEl = null;
/** @type {HTMLElement | null} */
let lastFocused = null;
/** @type {AbortController | null} */
let dialogController = null;

/** Load kbd.css once if the page does not already link components.css or kbd.css. */
function ensureStylesheet() {
  if (document.querySelector('link[data-cg-kbd-css]')) return;
  const links = document.querySelectorAll('link[rel="stylesheet"]');
  for (const link of links) {
    const href = link.getAttribute('href') || '';
    if (href.includes('components.css') || href.includes('kbd.css')) return;
  }
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = STYLE_HREF;
  link.setAttribute('data-cg-kbd-css', '');
  document.head.appendChild(link);
}

/** @returns {boolean} */
function detectApple() {
  const nav = /** @type {Navigator & { userAgentData?: { platform?: string } }} */ (navigator);
  return isApplePlatform(nav.userAgentData?.platform || nav.platform || '', nav.userAgent || '');
}

/** Populate the shortcut groups inside the dialog body. */
function renderGroups() {
  if (!bodyEl) return;
  bodyEl.textContent = '';
  const isApple = detectApple();
  const isMapsPage = window.location.pathname.startsWith('/maps');
  const includeGlobalSearch = isSearchPreviewEnabled();
  const groups = getShortcutGroups({ isApple, isMapsPage, includeGlobalSearch });

  for (const group of groups) {
    const section = document.createElement('section');
    section.className = 'cg-shortcuts-dialog__group';
    section.setAttribute('aria-labelledby', `cg-shortcuts-h-${group.id}`);

    const heading = document.createElement('h3');
    heading.className = 'cg-shortcuts-dialog__heading';
    heading.id = `cg-shortcuts-h-${group.id}`;
    heading.textContent = group.heading;
    section.appendChild(heading);

    const list = document.createElement('dl');
    list.className = 'cg-shortcuts-list';

    for (const item of group.items) {
      const row = document.createElement('div');
      row.className = 'cg-shortcuts-list__row';

      const dt = document.createElement('dt');
      dt.textContent = item.description;

      const dd = document.createElement('dd');
      const seq = document.createElement('span');
      seq.className = 'cg-kbd-seq';
      for (const key of item.keys) {
        const kbd = document.createElement('kbd');
        kbd.className = 'cg-kbd';
        kbd.textContent = key;
        seq.appendChild(kbd);
      }
      dd.appendChild(seq);

      row.append(dt, dd);
      list.appendChild(row);
    }

    section.appendChild(list);
    bodyEl.appendChild(section);
  }
}

/** Build the native <dialog> lazily once. */
function ensureDom() {
  if (dialogEl && document.body.contains(dialogEl)) return;
  ensureStylesheet();

  const dialog = document.createElement('dialog');
  dialog.id = DIALOG_ID;
  dialog.className = 'cg-dialog cg-shortcuts-dialog';
  dialog.setAttribute('aria-labelledby', 'cgShortcutsTitle');

  const header = document.createElement('div');
  header.className = 'cg-shortcuts-dialog__header';

  const title = document.createElement('h2');
  title.id = 'cgShortcutsTitle';
  title.className = 'cg-shortcuts-dialog__title';
  title.textContent = 'Keyboard shortcuts';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'cg-shortcuts-dialog__close';
  closeBtn.setAttribute('aria-label', 'Close keyboard shortcuts');
  closeBtn.textContent = '×';

  header.append(title, closeBtn);

  const body = document.createElement('div');
  body.className = 'cg-shortcuts-dialog__body';

  const footer = document.createElement('div');
  footer.className = 'cg-shortcuts-dialog__footer';
  footer.textContent = 'Shortcuts ignore text inputs and never override browser or OS keys.';

  dialog.append(header, body, footer);
  document.body.appendChild(dialog);

  dialogController?.abort();
  dialogController = new AbortController();
  const { signal } = dialogController;

  closeBtn.addEventListener('click', closeShortcutsDialog, { signal });

  // Clicking on the native ::backdrop hits the <dialog> element itself.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeShortcutsDialog();
  }, { signal });

  dialog.addEventListener('close', () => {
    if (dialogRun.state() === 'open') dialogRun.to('closed');
    if (lastFocused && document.contains(lastFocused)) {
      lastFocused.focus();
    }
    lastFocused = null;
  }, { signal });

  dialogEl = dialog;
  bodyEl = body;
}

/** @returns {boolean} */
export function isShortcutsDialogOpen() {
  return dialogRun.state() === 'open' && Boolean(dialogEl?.open);
}

/** Open the "?" Keyboard Shortcuts native <dialog>. */
export function openShortcutsDialog() {
  ensureDom();
  if (!dialogEl) return;
  if (dialogRun.state() === 'open' && dialogEl.open) return;

  lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  renderGroups();
  dialogRun.to('open');
  if (typeof dialogEl.showModal === 'function') {
    dialogEl.showModal();
  } else {
    dialogEl.setAttribute('open', '');
  }
  const closeBtn = dialogEl.querySelector('.cg-shortcuts-dialog__close');
  if (closeBtn instanceof HTMLElement) closeBtn.focus();
}

/** Close the Keyboard Shortcuts dialog. */
export function closeShortcutsDialog() {
  if (!dialogEl) return;
  if (dialogEl.open && typeof dialogEl.close === 'function') {
    dialogEl.close();
  } else {
    dialogEl.removeAttribute('open');
    if (dialogRun.state() === 'open') dialogRun.to('closed');
    if (lastFocused && document.contains(lastFocused)) lastFocused.focus();
    lastFocused = null;
  }
}
