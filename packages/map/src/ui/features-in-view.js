// @ts-check
/**
 * Keyboard-navigable "Features in view" accessible panel for the WebGL map (HIG Wave 3).
 *
 * Queries rendered features currently in the MapLibre viewport, deduplicates by layer+name
 * (features-in-view-model.mjs), lets keyboard and screen-reader users filter/navigate with
 * ArrowUp/ArrowDown, and highlights & opens the feature inspector on Enter or click.
 * Obeys R7 (FEATURES_IN_VIEW_PANEL) and R8 ({ signal }).
 */
import { escapeHtml } from '../../../core/src/html.js';
import {
  FEATURES_IN_VIEW_PANEL,
  extractFeaturesInView,
  filterFeaturesInView,
  formatFeaturesInViewSummary,
} from './features-in-view-model.mjs';
import { ensureMapErgoToolbar } from './map-fullscreen.js';

/** @typedef {import('./features-in-view-model.mjs').RenderedViewFeature} RenderedViewFeature */
/** @typedef {import('./features-in-view-model.mjs').ViewLayerMeta} ViewLayerMeta */
/** @typedef {import('./features-in-view-model.mjs').FeatureInViewItem} FeatureInViewItem */

const LIST_ICON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>';
const CLOSE_ICON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

/**
 * @typedef {{
 *   signal: AbortSignal,
 *   queryRenderedFeatures: () => RenderedViewFeature[],
 *   getLayerMeta?: ((layerId: string) => ViewLayerMeta | null | undefined) | undefined,
 *   onSelectFeature: (item: FeatureInViewItem) => void,
 *   subscribeViewportChange?: ((listener: () => void, signal: AbortSignal) => void) | undefined,
 *   announce?: ((message: string) => void) | undefined
 * }} FeaturesInViewOptions
 */

/**
 * Mount the "Features in view" button and accessible panel on the map pane.
 * @param {FeaturesInViewOptions} options
 */
export function mountFeaturesInView({
  signal,
  queryRenderedFeatures,
  getLayerMeta,
  onSelectFeature,
  subscribeViewportChange,
  announce,
}) {
  const mapPane = /** @type {HTMLElement | null} */ (document.querySelector('.pane--map'));
  const mapEl = document.getElementById('map');
  if (!mapPane || !mapEl) return null;

  const panelRun = FEATURES_IN_VIEW_PANEL.start();

  let toggleBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('featuresInViewToggle'));
  if (!toggleBtn) {
    toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.id = 'featuresInViewToggle';
    toggleBtn.className = 'map-ergo-btn features-in-view-toggle';
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.setAttribute('aria-controls', 'featuresInViewPanel');
    toggleBtn.setAttribute('aria-label', 'Features in view');
    toggleBtn.title = 'Features in view';
    toggleBtn.innerHTML = LIST_ICON_SVG;
    const host = ensureMapErgoToolbar(mapEl);
    host.appendChild(toggleBtn);
  }

  let panel = /** @type {HTMLElement | null} */ (document.getElementById('featuresInViewPanel'));
  if (!panel) {
    panel = document.createElement('section');
    panel.id = 'featuresInViewPanel';
    panel.className = 'cg-features-in-view cg-map-hud-pill';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Features in view');
    panel.hidden = true;
    panel.innerHTML = `
      <div class="cg-features-in-view__header">
        <div class="cg-features-in-view__heading">
          <h2 class="cg-features-in-view__title">Features in view</h2>
          <p class="cg-features-in-view__summary" id="featuresInViewSummary" aria-live="polite"></p>
        </div>
        <div class="cg-features-in-view__actions">
          <button type="button" class="cg-features-in-view__refresh" id="featuresInViewRefresh" aria-label="Refresh features in view" title="Refresh">↻</button>
          <button type="button" class="cg-features-in-view__close" id="featuresInViewClose" aria-label="Close features in view" title="Close">${CLOSE_ICON_SVG}</button>
        </div>
      </div>
      <div class="cg-features-in-view__search">
        <input type="search" id="featuresInViewFilter" class="cg-features-in-view__input" placeholder="Filter visible features…" aria-label="Filter features in view" enterkeyhint="search" autocomplete="off">
      </div>
      <div class="cg-features-in-view__body" id="featuresInViewBody"></div>
    `;
    mapPane.appendChild(panel);
  }

  const summaryEl = /** @type {HTMLElement | null} */ (panel.querySelector('#featuresInViewSummary'));
  const filterInput = /** @type {HTMLInputElement | null} */ (panel.querySelector('#featuresInViewFilter'));
  const bodyEl = /** @type {HTMLElement | null} */ (panel.querySelector('#featuresInViewBody'));
  const refreshBtn = /** @type {HTMLButtonElement | null} */ (panel.querySelector('#featuresInViewRefresh'));
  const closeBtn = /** @type {HTMLButtonElement | null} */ (panel.querySelector('#featuresInViewClose'));

  /** @type {FeatureInViewItem[]} */
  let currentItems = [];
  let currentTotalUnique = 0;
  let currentTruncated = false;
  /** @type {FeatureInViewItem[]} */
  let renderedItems = [];

  const renderList = () => {
    if (!bodyEl || !summaryEl) return;
    const query = filterInput?.value || '';
    renderedItems = filterFeaturesInView(currentItems, query);
    const isFiltered = Boolean(query.trim());
    summaryEl.textContent = formatFeaturesInViewSummary({
      shown: renderedItems.length,
      filteredTotal: renderedItems.length,
      totalUnique: currentTotalUnique,
      truncated: currentTruncated && !isFiltered,
      isFiltered,
    });

    if (!renderedItems.length) {
      const emptyMsg = currentTotalUnique === 0
        ? 'No rendered features in the current viewport. Load a map layer or pan over data.'
        : 'No visible features match that filter.';
      bodyEl.innerHTML = `<p class="cg-features-in-view__empty">${escapeHtml(emptyMsg)}</p>`;
      return;
    }

    const rows = renderedItems.map((item, idx) => (
      `<tr>`
      + `<th scope="row"><button type="button" class="cg-features-in-view__pick" data-fiv-index="${idx}">${escapeHtml(item.name)}</button></th>`
      + `<td class="cg-features-in-view__layer">${escapeHtml(item.layerName)}</td>`
      + `</tr>`
    )).join('');

    bodyEl.innerHTML = `<table class="cg-table cg-table--compact cg-features-in-view__table">`
      + `<thead><tr><th scope="col">Feature</th><th scope="col">Layer</th></tr></thead>`
      + `<tbody>${rows}</tbody></table>`;
  };

  const refresh = () => {
    const raw = queryRenderedFeatures() || [];
    const extracted = extractFeaturesInView(raw, getLayerMeta ? { getLayerMeta } : {});
    currentItems = extracted.items;
    currentTotalUnique = extracted.totalUnique;
    currentTruncated = extracted.truncated;
    renderList();
  };

  /** @param {boolean} open @param {{ focus?: boolean }} [opts] */
  const setOpen = (open, { focus = false } = {}) => {
    const target = open ? 'open' : 'closed';
    if (panelRun.state() === target) {
      if (open) refresh();
      return;
    }
    panelRun.to(target);
    if (panel) panel.hidden = !open;
    toggleBtn?.setAttribute('aria-expanded', String(open));
    if (open) {
      refresh();
      if (focus) {
        requestAnimationFrame(() => filterInput?.focus({ preventScroll: true }));
      }
      announce?.(summaryEl?.textContent || 'Features in view opened');
    } else if (focus) {
      toggleBtn?.focus({ preventScroll: true });
    }
  };

  toggleBtn.addEventListener('click', () => {
    setOpen(panelRun.state() !== 'open', { focus: true });
  }, { signal });

  closeBtn?.addEventListener('click', () => setOpen(false, { focus: true }), { signal });
  refreshBtn?.addEventListener('click', () => refresh(), { signal });
  filterInput?.addEventListener('input', () => renderList(), { signal });

  bodyEl?.addEventListener('click', (event) => {
    const btn = /** @type {HTMLElement | null} */ (/** @type {Element | null} */ (event.target)?.closest?.('[data-fiv-index]'));
    if (!btn) return;
    const item = renderedItems[Number(btn.dataset['fivIndex'])];
    if (item) onSelectFeature(item);
  }, { signal });

  // Keyboard navigation between rows with ArrowDown / ArrowUp / Home / End
  panel.addEventListener('keydown', (event) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const buttons = /** @type {HTMLButtonElement[]} */ ([...(bodyEl?.querySelectorAll('.cg-features-in-view__pick') || [])]);
    if (!buttons.length) return;
    const active = /** @type {HTMLElement | null} */ (document.activeElement);
    if (active === filterInput && event.key === 'ArrowDown') {
      event.preventDefault();
      buttons[0]?.focus({ preventScroll: false });
      return;
    }
    const idx = buttons.indexOf(/** @type {HTMLButtonElement} */ (active));
    if (idx === -1) return;
    event.preventDefault();
    if (event.key === 'ArrowDown') buttons[Math.min(buttons.length - 1, idx + 1)]?.focus();
    else if (event.key === 'ArrowUp') {
      if (idx === 0) filterInput?.focus();
      else buttons[idx - 1]?.focus();
    } else if (event.key === 'Home') buttons[0]?.focus();
    else if (event.key === 'End') buttons[buttons.length - 1]?.focus();
  }, { signal });

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let refreshTimer;
  subscribeViewportChange?.(() => {
    if (panelRun.state() !== 'open') return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => refresh(), 160);
  }, signal);

  signal.addEventListener('abort', () => {
    clearTimeout(refreshTimer);
  }, { once: true });

  return {
    open: (opts = {}) => setOpen(true, opts),
    close: (opts = {}) => setOpen(false, opts),
    isOpen: () => panelRun.state() === 'open',
    refresh,
  };
}
