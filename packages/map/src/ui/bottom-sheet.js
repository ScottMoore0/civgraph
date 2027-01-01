// @ts-check
/**
 * Mobile (<= 640px) detent bottom sheet controller for the `#featureInfo` inspector (HIG Wave 3).
 *
 * Adds a compact drag grabber button (`aria-expanded`) supporting both touch dragging and
 * keyboard/click toggling between medium (~45vh) and full (~85vh) detents, plus swipe-down
 * dismissal. Obeys R7 (SHEET_DETENT) and R8 ({ signal }).
 */
import {
  SHEET_DETENT,
  nextDetentFromDrag,
  sheetGrabberMeta,
} from './bottom-sheet-model.mjs';

/**
 * @typedef {{
 *   panel: HTMLElement,
 *   signal: AbortSignal,
 *   onDismiss?: (() => void) | undefined
 * }} BottomSheetOptions
 */

/**
 * Enhance `#featureInfo` with mobile bottom-sheet detent controls.
 * @param {BottomSheetOptions} options
 */
export function mountFeatureBottomSheet({ panel, signal, onDismiss }) {
  const detentRun = SHEET_DETENT.start();

  let grabberWrap = /** @type {HTMLElement | null} */ (panel.querySelector('.cg-sheet-grabber'));
  let grabberBtn = /** @type {HTMLButtonElement | null} */ (panel.querySelector('.cg-sheet-grabber__btn'));
  if (!grabberWrap) {
    grabberWrap = document.createElement('div');
    grabberWrap.className = 'cg-sheet-grabber';
    grabberBtn = document.createElement('button');
    grabberBtn.type = 'button';
    grabberBtn.className = 'cg-sheet-grabber__btn';
    grabberBtn.innerHTML = '<span class="cg-sheet-grabber__pill" aria-hidden="true"></span>';
    grabberWrap.appendChild(grabberBtn);
    panel.insertBefore(grabberWrap, panel.firstChild);
  }

  /** @param {'medium' | 'full'} target */
  const setDetent = (target) => {
    if (detentRun.state() !== target) detentRun.to(target);
    panel.dataset['detent'] = target;
    const meta = sheetGrabberMeta(target);
    if (grabberBtn) {
      grabberBtn.setAttribute('aria-expanded', meta.expanded);
      grabberBtn.setAttribute('aria-label', meta.label);
      grabberBtn.title = meta.label;
    }
  };

  setDetent('medium');

  grabberBtn?.addEventListener('click', () => {
    setDetent(detentRun.state() === 'full' ? 'medium' : 'full');
  }, { signal });

  /** @type {number | null} */
  let startY = null;
  /** @type {number} */
  let lastDeltaY = 0;

  /** @param {TouchEvent} event */
  const onTouchStart = (event) => {
    const touch = event.touches?.[0];
    if (!touch) return;
    startY = touch.clientY;
    lastDeltaY = 0;
  };

  /** @param {TouchEvent} event */
  const onTouchMove = (event) => {
    if (startY === null) return;
    const touch = event.touches?.[0];
    if (!touch) return;
    lastDeltaY = touch.clientY - startY;
  };

  const onTouchEnd = () => {
    if (startY === null) return;
    const outcome = nextDetentFromDrag({
      currentDetent: detentRun.state(),
      deltaY: lastDeltaY,
      viewportHeight: window.innerHeight || 812,
    });
    startY = null;
    lastDeltaY = 0;
    if (outcome === 'dismiss') {
      setDetent('medium');
      onDismiss?.();
    } else {
      setDetent(outcome);
    }
  };

  const header = panel.querySelector('.feature-info__header');
  for (const handle of [grabberWrap, header]) {
    if (!handle) continue;
    handle.addEventListener('touchstart', /** @type {EventListener} */ (onTouchStart), { passive: true, signal });
    handle.addEventListener('touchmove', /** @type {EventListener} */ (onTouchMove), { passive: true, signal });
    handle.addEventListener('touchend', onTouchEnd, { passive: true, signal });
  }

  return {
    setDetent,
    reset: () => setDetent('medium'),
    getDetent: () => detentRun.state(),
  };
}
