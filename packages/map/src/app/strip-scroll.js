/**
 * The party strip's scrolling, wired (owner, 18 Dec 2026): the buttons at its two ends scroll the
 * chips a visible width at a time and are hidden when the chips fit, disabled at an end; the row
 * is dragged with a mouse or pen (a finger scrolls it natively, as before); a drag is not a click.
 * The numbers are views/strip-scroll.mjs. Everything here is released when `signal` aborts: the
 * strip is redrawn or removed (legend.js updatePartyStrip).
 */
import { isStripDrag, stripDragScrollLeft, stripScrollState, stripScrollTarget } from '../views/strip-scroll.mjs';
import { setHidden } from '../state-helpers.mjs';

/**
 * @param {HTMLElement} strip the strip (#electionPartyStrip)
 * @param {AbortSignal} signal aborted when the strip's markup is replaced or it goes
 */
export function bindStripScroll(strip, signal) {
  const list = /** @type {HTMLElement | null} */ (strip.querySelector('.test2-party-strip__list'));
  if (!list) return;
  const back = /** @type {HTMLButtonElement | null} */ (strip.querySelector('[data-strip-scroll="back"]'));
  const forward = /** @type {HTMLButtonElement | null} */ (strip.querySelector('[data-strip-scroll="forward"]'));
  const metrics = () => ({ scrollLeft: list.scrollLeft, scrollWidth: list.scrollWidth, clientWidth: list.clientWidth });
  const sync = () => {
    const state = stripScrollState(metrics());
    for (const [button, more] of /** @type {Array<[HTMLButtonElement | null, boolean]>} */ ([[back, state.back], [forward, state.forward]])) {
      if (!button) continue;
      setHidden(button, !state.overflow);
      button.disabled = !more;
    }
    strip.classList.toggle('test2-party-strip--overflow', state.overflow);
  };
  /** @param {-1 | 1} direction */
  const page = (direction) => {
    list.scrollTo({ left: stripScrollTarget(metrics(), direction), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  back?.addEventListener('click', () => page(-1), { signal });
  forward?.addEventListener('click', () => page(1), { signal });
  list.addEventListener('scroll', sync, { passive: true, signal });

  // A mouse or pen drags the row; a finger already scrolls it.
  /** @type {{ id: number, x: number, start: ReturnType<typeof metrics>, dragging: boolean } | null} */
  let drag = null;
  // The click that ends a drag is not a click on a chip: one that comes straight after is dropped.
  let dragEndedAt = -Infinity;
  list.addEventListener('click', (click) => {
    if (performance.now() - dragEndedAt > 300) return;
    click.preventDefault();
    click.stopPropagation();
  }, { capture: true, signal });
  list.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, start: metrics(), dragging: false };
  }, { signal });
  list.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.dragging) {
      if (!isStripDrag(drag.x, event.clientX)) return;
      drag.dragging = true;
      try { list.setPointerCapture(event.pointerId); } catch { /* a synthetic pointer */ }
      list.classList.add('test2-party-strip__list--dragging');
    }
    event.preventDefault();
    list.scrollLeft = stripDragScrollLeft(drag.start, drag.x, event.clientX);
  }, { signal });
  /** @param {PointerEvent} event */
  const end = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dragged = drag.dragging;
    drag = null;
    list.classList.remove('test2-party-strip__list--dragging');
    try { list.releasePointerCapture(event.pointerId); } catch { /* not captured */ }
    if (dragged) dragEndedAt = performance.now();
  };
  list.addEventListener('pointerup', end, { signal });
  list.addEventListener('pointercancel', end, { signal });

  // The strip's width changes with the window and the panes beside the map.
  const observer = new ResizeObserver(() => sync());
  observer.observe(list);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  sync();
}
