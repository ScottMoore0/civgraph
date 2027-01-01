/**
 * Pure Undo/Redo stack and keyboard shortcut helper (architecture rule R12).
 *
 * Used alongside cg-toast so common destructive actions (clearing active map layers,
 * resetting Browse or PRONI filters) execute immediately and remain recoverable via
 * the toast's Undo button or Ctrl+Z / Cmd+Z (outside text inputs).
 */

/**
 * One undoable action on the stack.
 * @typedef {object} UndoEntry
 * @property {string} id
 * @property {string} label
 * @property {() => void | Promise<void>} undo
 * @property {(() => void | Promise<void>) | undefined} [redo]
 */

/**
 * Input passed to stack.push().
 * @typedef {object} UndoActionInput
 * @property {string} label
 * @property {() => void | Promise<void>} undo
 * @property {(() => void | Promise<void>) | undefined} [redo]
 */

/**
 * Public API returned by createUndoStack().
 * @typedef {object} UndoStack
 * @property {(action: UndoActionInput) => UndoEntry} push
 * @property {() => UndoEntry | null} undo
 * @property {() => UndoEntry | null} redo
 * @property {() => boolean} canUndo
 * @property {() => boolean} canRedo
 * @property {() => UndoEntry | null} peek
 * @property {() => number} size
 * @property {() => void} clear
 */

/**
 * Create a bounded, pure in-memory undo/redo stack.
 * @param {{ maxSize?: number }} [options]
 * @returns {UndoStack}
 */
export function createUndoStack({ maxSize = 20 } = {}) {
  const limit = Math.max(1, Math.floor(maxSize));
  /** @type {UndoEntry[]} */
  const undoEntries = [];
  /** @type {UndoEntry[]} */
  const redoEntries = [];
  let seq = 0;

  return {
    push(action) {
      seq += 1;
      /** @type {UndoEntry} */
      const entry = {
        id: `undo-${seq}`,
        label: String(action.label || 'Last action'),
        undo: action.undo,
        ...(action.redo ? { redo: action.redo } : {}),
      };
      undoEntries.push(entry);
      if (undoEntries.length > limit) undoEntries.shift();
      redoEntries.length = 0;
      return entry;
    },
    undo() {
      const entry = undoEntries.pop();
      if (!entry) return null;
      void entry.undo();
      if (entry.redo) redoEntries.push(entry);
      return entry;
    },
    redo() {
      const entry = redoEntries.pop();
      if (!entry || !entry.redo) return null;
      void entry.redo();
      undoEntries.push(entry);
      return entry;
    },
    canUndo: () => undoEntries.length > 0,
    canRedo: () => redoEntries.length > 0,
    peek: () => undoEntries[undoEntries.length - 1] ?? null,
    size: () => undoEntries.length,
    clear() {
      undoEntries.length = 0;
      redoEntries.length = 0;
    },
  };
}

/**
 * True when an event target is a text-entry control where Ctrl+Z / Cmd+Z belongs to
 * native browser editing rather than application undo.
 * @param {EventTarget | null | undefined} target
 * @returns {boolean}
 */
export function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const el = /** @type {{ tagName?: string, isContentEditable?: boolean, closest?: (s: string) => unknown }} */ (target);
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  if (typeof el.closest === 'function' && el.closest('[contenteditable="true"], [contenteditable=""]')) return true;
  return false;
}

/**
 * True when a keyboard event represents plain Ctrl+Z or Cmd+Z (not Shift+Z redo or Alt+Z).
 * @param {{ key?: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean, shiftKey?: boolean, target?: EventTarget | null }} event
 * @returns {boolean}
 */
export function isUndoKeyEvent(event) {
  if (!event) return false;
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return false;
  if (String(event.key || '').toLowerCase() !== 'z') return false;
  if (isEditableTarget(event.target)) return false;
  return true;
}

/**
 * Bind Ctrl+Z / Cmd+Z on a target (default document) to an UndoStack, cleaned up via AbortSignal (R8).
 * @param {UndoStack} stack
 * @param {{ target?: EventTarget, signal?: AbortSignal, onUndo?: (entry: UndoEntry) => void }} [options]
 */
export function bindUndoShortcut(stack, { target = document, signal, onUndo } = {}) {
  /** @param {Event} rawEvent */
  const handler = (rawEvent) => {
    const event = /** @type {KeyboardEvent} */ (rawEvent);
    if (event.defaultPrevented || !stack.canUndo() || !isUndoKeyEvent(event)) return;
    event.preventDefault();
    const entry = stack.undo();
    if (entry && onUndo) onUndo(entry);
  };
  target.addEventListener('keydown', handler, signal ? { signal } : undefined);
}

/** @type {UndoStack | null} */
let sharedStack = null;
let sharedShortcutBound = false;

/**
 * Return the page-wide shared UndoStack and bind Ctrl+Z / Cmd+Z once when running in a browser.
 * @param {{ onUndo?: (entry: UndoEntry) => void, signal?: AbortSignal }} [options]
 * @returns {UndoStack}
 */
export function getGlobalUndoStack({ onUndo, signal } = {}) {
  if (!sharedStack) sharedStack = createUndoStack({ maxSize: 20 });
  if (!sharedShortcutBound && typeof document !== 'undefined') {
    sharedShortcutBound = true;
    bindUndoShortcut(sharedStack, {
      ...(signal ? { signal } : {}),
      ...(onUndo ? { onUndo } : {}),
    });
  }
  return sharedStack;
}
