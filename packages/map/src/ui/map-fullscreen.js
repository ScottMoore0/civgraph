// @ts-check
/**
 * Full-Screen Map Focus Mode controller (HIG Wave 3, R7/R8).
 *
 * Adds a compact toggle button inside the map toolbar and binds the 'F' keyboard shortcut
 * (ignored while typing in form inputs or while a modal/command palette is open). Uses native
 * Element.requestFullscreen() when available and allowed, falling back cleanly to the CSS
 * full-viewport `.map-fullscreen-active` mode so zoom, layers, settings, legend, features-in-view,
 * and exit controls stay accessible everywhere.
 */
import {
  MAP_FULLSCREEN,
  fullscreenButtonMeta,
  shouldToggleFullscreenKey,
} from './map-fullscreen-model.mjs';

const EXPAND_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
const COMPRESS_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';

/**
 * @typedef {{
 *   signal: AbortSignal,
 *   onResize?: (() => void) | undefined,
 *   announce?: ((msg: string) => void) | undefined
 * }} FullscreenControllerOptions
 */

/**
 * Mount the full-screen toggle button and 'F' keyboard shortcut for the map pane.
 * @param {FullscreenControllerOptions} options
 */
export function mountMapFullscreen({ signal, onResize, announce }) {
  const mapPane = /** @type {HTMLElement | null} */ (document.querySelector('.pane--map'));
  const mapEl = document.getElementById('map');
  if (!mapPane || !mapEl) return null;

  const state = MAP_FULLSCREEN.start();
  let button = /** @type {HTMLButtonElement | null} */ (document.getElementById('mapFullscreenToggle'));
  if (!button) {
    button = document.createElement('button');
    button.type = 'button';
    button.id = 'mapFullscreenToggle';
    button.className = 'map-ergo-btn map-fullscreen-toggle';
    const host = ensureMapErgoToolbar(mapEl);
    host.appendChild(button);
  }

  /** @param {'normal' | 'fullscreen'} next */
  const applyVisualState = (next) => {
    const active = next === 'fullscreen';
    document.documentElement.classList.toggle('map-fullscreen-active', active);
    mapPane.classList.toggle('pane--map-fullscreen', active);
    const meta = fullscreenButtonMeta(next);
    if (button) {
      button.setAttribute('aria-pressed', meta.pressed);
      button.setAttribute('aria-label', meta.label);
      button.title = meta.title;
      button.innerHTML = active ? COMPRESS_SVG : EXPAND_SVG;
    }
    requestAnimationFrame(() => onResize?.());
    setTimeout(() => onResize?.(), 180);
  };

  /** @param {'normal' | 'fullscreen'} target */
  const transitionTo = (target) => {
    if (state.state() === target) return;
    state.to(target);
    applyVisualState(target);
    announce?.(target === 'fullscreen' ? 'Entered full-screen map mode' : 'Exited full-screen map mode');
  };

  const enter = async () => {
    if (state.state() === 'fullscreen') return;
    transitionTo('fullscreen');
    if (typeof mapPane.requestFullscreen === 'function' && !document.fullscreenElement) {
      try {
        await mapPane.requestFullscreen();
      } catch {
        // Native Fullscreen API rejected (e.g. headless browser or sandboxed iframe);
        // CSS `.map-fullscreen-active` fallback is already active.
      }
    }
  };

  const exit = async () => {
    if (state.state() === 'normal') return;
    transitionTo('normal');
    if (document.fullscreenElement === mapPane && typeof document.exitFullscreen === 'function') {
      try {
        await document.exitFullscreen();
      } catch { /* ignore */ }
    }
  };

  const toggle = () => {
    if (state.state() === 'fullscreen') return exit();
    return enter();
  };

  applyVisualState('normal');

  button.addEventListener('click', () => { void toggle(); }, { signal });

  document.addEventListener('fullscreenchange', () => {
    const nativeActive = document.fullscreenElement === mapPane;
    if (!nativeActive && state.state() === 'fullscreen' && document.documentElement.classList.contains('map-fullscreen-active')) {
      // Only sync exit when native fullscreen actually ended after entering native mode.
      transitionTo('normal');
    }
  }, { signal });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.state() === 'fullscreen' && !document.fullscreenElement) {
      // Allow Escape to exit CSS-fallback full-screen when no top-layer map dialog is open.
      const featureOpen = !document.getElementById('featureInfo')?.classList.contains('hidden');
      const fivOpen = document.getElementById('featuresInViewPanel')?.hidden === false;
      const layersOpen = document.getElementById('activeLayersToggle')?.getAttribute('aria-expanded') === 'true';
      const controlsOpen = document.getElementById('mapControlsToggle')?.getAttribute('aria-expanded') === 'true';
      if (!featureOpen && !fivOpen && !layersOpen && !controlsOpen) {
        event.preventDefault();
        void exit();
      }
      return;
    }
    const supportOpen = Boolean(document.getElementById('supportModal') && !document.getElementById('supportModal')?.classList.contains('hidden'));
    const cmdkOpen = Boolean(document.getElementById('cgCommandPalette') && !document.getElementById('cgCommandPalette')?.hidden);
    if (!shouldToggleFullscreenKey(event, /** @type {HTMLElement | null} */ (document.activeElement), { modalOpen: supportOpen || cmdkOpen })) {
      return;
    }
    event.preventDefault();
    void toggle();
  }, { signal });

  signal.addEventListener('abort', () => {
    document.documentElement.classList.remove('map-fullscreen-active');
    mapPane.classList.remove('pane--map-fullscreen');
  }, { once: true });

  return {
    toggle,
    enter,
    exit,
    isFullscreen: () => state.state() === 'fullscreen',
  };
}

/**
 * Shared floating map ergonomics toolbar host (top-right beside active layers or top-left stack).
 * Keeping both Full-Screen and Features-in-View buttons in one compact pill bar avoids clutter.
 * @param {HTMLElement} mapEl
 * @returns {HTMLElement}
 */
export function ensureMapErgoToolbar(mapEl) {
  let bar = /** @type {HTMLElement | null} */ (mapEl.querySelector('.map-ergo-toolbar'));
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'map-ergo-toolbar cg-map-hud-pill';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Map view tools');
    mapEl.appendChild(bar);
  }
  return bar;
}
