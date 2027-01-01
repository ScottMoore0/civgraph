/**
 * Civgraph Toast Notifications (cg-toast): non-blocking aria-live="polite" viewport-edge
 * confirmations with optional Undo action and hover/focus auto-dismiss pause.
 *
 * Obeys R7 (explicit defineMachine lifecycle), R8 ({ signal } cleanup), R9 (tokens via toast.css).
 */
import { defineMachine } from './state/machine.js';
import { getGlobalUndoStack } from './undo-stack.js';

const STYLE_HREF = '/assets/ui/components/toast.css';
const REGION_ID = 'cgToastRegion';
const DEFAULT_DURATION_MS = 5000;

/**
 * Explicit lifecycle state machine for one toast item (architecture rule R7).
 */
export const TOAST_LIFECYCLE = defineMachine({
  name: 'toast item',
  initial: 'visible',
  transitions: {
    visible: ['paused', 'dismissed'],
    paused: ['visible', 'dismissed'],
    dismissed: [],
  },
});

/**
 * @typedef {'info' | 'success' | 'warning' | 'danger'} ToastTone
 */

/**
 * @typedef {object} ToastOptions
 * @property {string} message
 * @property {ToastTone | undefined} [tone]
 * @property {number | undefined} [duration]  milliseconds before auto-dismiss; 0 keeps it until dismissed
 * @property {string | undefined} [actionLabel]
 * @property {(() => void | Promise<void>) | undefined} [onAction]
 * @property {AbortSignal | undefined} [signal]
 */

/**
 * @typedef {object} ToastHandle
 * @property {() => void} dismiss
 * @property {() => 'visible' | 'paused' | 'dismissed'} state
 * @property {HTMLElement} element
 */

/** Load toast.css once if the page does not already link components.css or toast.css. */
function ensureStylesheet() {
  if (typeof document === 'undefined') return;
  if (document.querySelector('link[data-cg-toast-css]')) return;
  const links = document.querySelectorAll('link[rel="stylesheet"]');
  for (const link of links) {
    const href = link.getAttribute('href') || '';
    if (href.includes('components.css') || href.includes('toast.css')) return;
  }
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = STYLE_HREF;
  link.setAttribute('data-cg-toast-css', '');
  document.head.appendChild(link);
}

/**
 * Ensure the shared polite live region exists in document.body.
 * @returns {HTMLElement}
 */
export function ensureToastRegion() {
  ensureStylesheet();
  const existing = document.getElementById(REGION_ID);
  if (existing) return existing;
  const region = document.createElement('div');
  region.id = REGION_ID;
  region.className = 'cg-toast-region';
  region.setAttribute('role', 'status');
  region.setAttribute('aria-live', 'polite');
  region.setAttribute('aria-atomic', 'false');
  document.body.appendChild(region);
  return region;
}

/**
 * Show a compact non-blocking toast notification.
 * Auto-dismiss pauses while hovered or while a control inside the toast holds keyboard focus.
 * @param {ToastOptions} options
 * @returns {ToastHandle}
 */
export function showToast({
  message,
  tone = 'info',
  duration = DEFAULT_DURATION_MS,
  actionLabel,
  onAction,
  signal,
}) {
  const region = ensureToastRegion();
  const life = TOAST_LIFECYCLE.start();
  const controller = new AbortController();
  const ownSignal = controller.signal;

  const toast = document.createElement('div');
  toast.className = `cg-toast${tone !== 'info' ? ` cg-toast--${tone}` : ''}`;

  const body = document.createElement('p');
  body.className = 'cg-toast__body';
  body.textContent = message;
  toast.appendChild(body);

  const actions = document.createElement('div');
  actions.className = 'cg-toast__actions';

  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  let remaining = Math.max(0, Number(duration) || 0);
  let startedAt = 0;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const dismiss = () => {
    if (life.state() === 'dismissed') return;
    life.to('dismissed');
    clearTimer();
    controller.abort();
    toast.remove();
  };

  const schedule = () => {
    clearTimer();
    if (remaining <= 0 || life.state() !== 'visible') return;
    startedAt = Date.now();
    timer = setTimeout(dismiss, remaining);
  };

  const pause = () => {
    if (life.state() !== 'visible') return;
    life.to('paused');
    if (timer !== null) {
      remaining = Math.max(600, remaining - (Date.now() - startedAt));
      clearTimer();
    }
  };

  const resume = () => {
    if (life.state() !== 'paused') return;
    if (toast.matches(':hover') || toast.contains(document.activeElement)) return;
    life.to('visible');
    schedule();
  };

  if (actionLabel && typeof onAction === 'function') {
    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = 'cg-toast__action';
    actionBtn.textContent = actionLabel;
    actionBtn.addEventListener('click', () => {
      dismiss();
      void onAction();
    }, { signal: ownSignal });
    actions.appendChild(actionBtn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'cg-toast__dismiss';
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', dismiss, { signal: ownSignal });
  actions.appendChild(closeBtn);

  toast.appendChild(actions);

  toast.addEventListener('pointerenter', pause, { signal: ownSignal });
  toast.addEventListener('pointerleave', resume, { signal: ownSignal });
  toast.addEventListener('focusin', pause, { signal: ownSignal });
  toast.addEventListener('focusout', () => {
    // Allow focus to settle on the next element before checking toast.contains(activeElement).
    queueMicrotask(resume);
  }, { signal: ownSignal });

  if (signal) {
    if (signal.aborted) dismiss();
    else signal.addEventListener('abort', dismiss, { once: true, signal: ownSignal });
  }

  region.appendChild(toast);
  schedule();

  return {
    dismiss,
    state: () => life.state(),
    element: toast,
  };
}

/**
 * Push an undoable action onto the shared UndoStack (enabling Ctrl+Z / Cmd+Z) and show a
 * non-blocking toast with an Undo button.
 * @param {{ message: string, onUndo: () => void | Promise<void>, onRedo?: () => void | Promise<void>, undoLabel?: string, undoneMessage?: string, tone?: ToastTone, duration?: number }} options
 * @returns {ToastHandle}
 */
export function showUndoToast({
  message,
  onUndo,
  onRedo,
  undoLabel = 'Undo',
  undoneMessage = 'Restored.',
  tone = 'info',
  duration = 6000,
}) {
  let undone = false;
  const runUndo = () => {
    if (undone) return;
    undone = true;
    void onUndo();
    showToast({ message: undoneMessage, tone: 'success', duration: 3000 });
  };

  const stack = getGlobalUndoStack();
  const entry = stack.push({
    label: message,
    undo: runUndo,
    ...(onRedo ? { redo: onRedo } : {}),
  });

  return showToast({
    message,
    tone,
    duration,
    actionLabel: undoLabel,
    onAction: () => {
      if (stack.peek()?.id === entry.id) {
        stack.undo();
      } else {
        runUndo();
      }
    },
  });
}
