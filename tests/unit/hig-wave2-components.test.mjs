/**
 * Unit tests for HIG Wave 2 components, pure state machines, reduced-motion map helpers,
 * WCAG 1.4.3 catalogue chip contrast, and Browse token-bar / empty-state rendering.
 *
 *   node --test tests/unit/hig-wave2-components.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bindUndoShortcut,
  createUndoStack,
  isEditableTarget,
  isUndoKeyEvent,
} from '../../packages/ui/assets/undo-stack.js';
import { TOAST_LIFECYCLE } from '../../packages/ui/assets/toast.js';
import {
  SHORTCUTS_DIALOG,
  getShortcutGroups,
  isApplePlatform,
  shortcutPlatformLabels,
  shouldOpenShortcutsDialog,
} from '../../packages/ui/assets/shortcuts-dialog-model.js';
import {
  motionDuration,
  prefersReducedMotion,
  withReducedMotion,
} from '@civgraph/map/renderer/reduced-motion.mjs';
import {
  chipContrastBoost,
  contrastRatio,
  inkOn,
  relativeLuminance,
} from '@civgraph/map/catalogue/util.js';
import { SPECIMENS } from '@civgraph/ui/gallery/route.js';
import { filterPanelHtml } from '../../site/browse/filter-panel.js';
import { listTableHtml } from '../../site/browse/list-render.js';

test('UndoStack: push, undo, redo, maxSize clamping, and clear', () => {
  const log = [];
  const stack = createUndoStack({ maxSize: 2 });
  assert.equal(stack.canUndo(), false);
  assert.equal(stack.canRedo(), false);
  assert.equal(stack.undo(), null);

  stack.push({ label: 'a', undo: () => log.push('undo:a'), redo: () => log.push('redo:a') });
  stack.push({ label: 'b', undo: () => log.push('undo:b'), redo: () => log.push('redo:b') });
  stack.push({ label: 'c', undo: () => log.push('undo:c'), redo: () => log.push('redo:c') });
  assert.equal(stack.size(), 2, 'clamps to maxSize');
  assert.equal(stack.peek()?.label, 'c');

  assert.equal(stack.undo()?.label, 'c');
  assert.equal(stack.canRedo(), true);
  assert.equal(stack.redo()?.label, 'c');
  assert.equal(stack.canRedo(), false);

  assert.equal(stack.undo()?.label, 'c');
  assert.equal(stack.undo()?.label, 'b');
  assert.equal(stack.undo(), null);
  assert.deepEqual(log, ['undo:c', 'redo:c', 'undo:c', 'undo:b']);

  stack.clear();
  assert.equal(stack.canUndo(), false);
  assert.equal(stack.canRedo(), false);
});

test('UndoStack keyboard helpers ignore text inputs and respect AbortSignal cleanup', () => {
  assert.equal(isEditableTarget({ tagName: 'INPUT' }), true);
  assert.equal(isEditableTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isEditableTarget({ tagName: 'SELECT' }), true);
  assert.equal(isEditableTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isEditableTarget({ tagName: 'BUTTON', isContentEditable: false }), false);

  assert.equal(isUndoKeyEvent({ key: 'z', ctrlKey: true, target: { tagName: 'BODY' } }), true);
  assert.equal(isUndoKeyEvent({ key: 'Z', metaKey: true, target: { tagName: 'BODY' } }), true);
  assert.equal(isUndoKeyEvent({ key: 'z', ctrlKey: true, shiftKey: true, target: { tagName: 'BODY' } }), false);
  assert.equal(isUndoKeyEvent({ key: 'z', ctrlKey: true, target: { tagName: 'INPUT' } }), false);

  const stack = createUndoStack();
  let calls = 0;
  stack.push({ label: 'clear', undo: () => { calls += 1; } });

  const target = new EventTarget();
  const ac = new AbortController();
  /** @type {string[]} */
  const undone = [];
  bindUndoShortcut(stack, { target, signal: ac.signal, onUndo: (e) => undone.push(e.label) });

  const ev = Object.assign(new Event('keydown', { cancelable: true }), { key: 'z', ctrlKey: true });
  target.dispatchEvent(ev);
  assert.equal(calls, 1);
  assert.deepEqual(undone, ['clear']);
  assert.equal(ev.defaultPrevented, true);

  // After abort, Ctrl+Z does nothing.
  stack.push({ label: 'second', undo: () => { calls += 1; } });
  ac.abort();
  const ev2 = Object.assign(new Event('keydown', { cancelable: true }), { key: 'z', ctrlKey: true });
  target.dispatchEvent(ev2);
  assert.equal(calls, 1);
});

test('TOAST_LIFECYCLE state machine walks every valid and forbidden transition (R7/C12)', () => {
  for (const from of TOAST_LIFECYCLE.states) {
    for (const to of TOAST_LIFECYCLE.states) {
      const listed = TOAST_LIFECYCLE.transitions[from].includes(to);
      assert.equal(TOAST_LIFECYCLE.can(from, to), listed, `${from} -> ${to}`);
      const run = TOAST_LIFECYCLE.start(from);
      if (listed) assert.equal(run.to(to), to);
      else assert.throws(() => run.to(to), /is not a transition/);
    }
  }
  TOAST_LIFECYCLE.assertPath(['paused', 'visible', 'dismissed']);
  assert.equal(TOAST_LIFECYCLE.start('dismissed').done(), true);
});

test('SHORTCUTS_DIALOG state machine and shortcuts model (R7/R12)', () => {
  for (const from of SHORTCUTS_DIALOG.states) {
    for (const to of SHORTCUTS_DIALOG.states) {
      const listed = SHORTCUTS_DIALOG.transitions[from].includes(to);
      assert.equal(SHORTCUTS_DIALOG.can(from, to), listed, `${from} -> ${to}`);
      const run = SHORTCUTS_DIALOG.start(from);
      if (listed) assert.equal(run.to(to), to);
      else assert.throws(() => run.to(to), /is not a transition/);
    }
  }

  assert.equal(isApplePlatform('MacIntel', ''), true);
  assert.equal(isApplePlatform('Win32', 'Mozilla/5.0 (Windows NT 10.0)'), false);
  assert.equal(shortcutPlatformLabels(true).search, '⌘K');
  assert.equal(shortcutPlatformLabels(false).search, 'Ctrl+K');

  assert.equal(shouldOpenShortcutsDialog({ key: '?', target: { tagName: 'BODY' } }, false), true);
  assert.equal(shouldOpenShortcutsDialog({ key: '?', target: { tagName: 'INPUT' } }, false), false);
  assert.equal(shouldOpenShortcutsDialog({ key: '?', ctrlKey: true, target: { tagName: 'BODY' } }, false), false);
  assert.equal(shouldOpenShortcutsDialog({ key: '?', target: { tagName: 'BODY' } }, true), false);

  const globalFirst = getShortcutGroups({ isApple: false, isMapsPage: false });
  assert.equal(globalFirst[0]?.id, 'global');
  assert.equal(globalFirst[1]?.id, 'maps');
  assert.equal(globalFirst[0]?.items.some((item) => item.description === 'Open global search'), false, 'global search shortcut hidden by default');

  const withSearch = getShortcutGroups({ isApple: true, isMapsPage: true, includeGlobalSearch: true });
  assert.equal(withSearch[0]?.id, 'maps');
  assert.equal(withSearch[1]?.items[0]?.keys[0], '⌘');
  assert.equal(withSearch[1]?.items[0]?.description, 'Open global search');
});

test('MapLibre prefers-reduced-motion helper disables camera animation when reduced', () => {
  assert.equal(prefersReducedMotion({ matchMedia: () => ({ matches: true }) }), true);
  assert.equal(prefersReducedMotion({ matchMedia: () => ({ matches: false }) }), false);
  assert.equal(prefersReducedMotion(null), false);

  assert.equal(motionDuration(400, true), 0);
  assert.equal(motionDuration(400, false), 400);

  const opts = { center: [-6, 54.6], zoom: 14, duration: 600, essential: true };
  assert.deepEqual(withReducedMotion(opts, false), opts);
  const reduced = withReducedMotion(opts, true);
  assert.equal(reduced.duration, 0);
  assert.equal(reduced.animate, false);
  assert.equal('essential' in reduced, false, 'essential: true must not override reduced motion');
});

test('Map catalogue inkOn and chipContrastBoost guarantee >= 4.5:1 WCAG 1.4.3 on orange chips', () => {
  const oranges = ['#ff7f00', '#f97316', '#ff6f00', '#ff6600', '#e8871e', '#d97706', '#ea580c', '#e85d04'];
  for (const hex of oranges) {
    const ink = inkOn(hex);
    const lBg = relativeLuminance(hex);
    const lInk = relativeLuminance(ink);
    assert.ok(lBg !== null && lInk !== null);
    const ratio = contrastRatio(lBg, lInk);
    assert.ok(ratio >= 4.5, `${hex} with ${ink} should be >= 4.5:1, got ${ratio.toFixed(2)}:1`);
  }
  // Mid-tone orange where neither raw ink reaches 4.5:1 triggers a surface contrast boost
  assert.equal(chipContrastBoost('#e65100'), 'light');
  assert.equal(chipContrastBoost('#d35400'), 'dark');
  assert.equal(chipContrastBoost('#1a365d'), '');
});

test('Wave 2 components have gallery specimens and Browse renders token-bar & empty-state', () => {
  const sheets = new Set(SPECIMENS.map((s) => s.stylesheet));
  for (const css of ['toast.css', 'empty-state.css', 'breadcrumbs.css', 'token-bar.css', 'progress.css', 'kbd.css', 'a11y-polish.css']) {
    assert.ok(sheets.has(css), `missing gallery specimen for ${css}`);
  }

  const bar = filterPanelHtml({
    label: 'Filter elections',
    fields: '<label>F</label>',
    status: '12 elections',
    active: 1,
    clear: 'data-list-clear',
    open: false,
    tokens: [{ label: 'Where', value: 'NI', removeAttr: 'data-list-token-remove="filter:scope"' }],
  });
  assert.match(bar, /class="cg-token-bar"/);
  assert.match(bar, /data-list-token-remove="filter:scope"/);
  assert.match(bar, /Clear all/);

  const empty = listTableHtml(
    'elections',
    { q: 'zzzz', filters: {}, from: null, to: null, sort: 'date', dir: 'desc', page: 1, size: 50 },
    { type: 'elections', total: 0, limit: 50, offset: 0, applied: { filters: [], sort: 'date' }, items: [], facets: {}, years: { min: 1801, max: 2026 } },
    { number: String, date: String },
  );
  assert.match(empty, /class="cg-empty-state browse-empty"/);
  assert.match(empty, /Reset filters/);
});
