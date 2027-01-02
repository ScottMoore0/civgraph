/**
 * The election pane as the app sees it: loading the election manager (packages/map/app/election-manager.js) on
 * demand, opening an election, the draggable pane splitter, refitting the map after the pane opens, and
 * which loaded layers belong to the active election.
 *
 * Methods of the map app (Test2App, packages/map/app/app.js), installed on its prototype by installMethods: `this` is the app.
 */

import { parseLayerOrder } from './layer-order.mjs';
import uiController from '../ui-controller.js';
import { unionFlatBbox } from '../renderer/utils.js';
import { loadLazyStylesheet } from '../lazy-stylesheet.mjs';
import { openingPaneHeight } from '../election/pane-height.mjs';

/**
 * The pane's own state, set on first use, and the warm-up latch: a flag field Test2App's
 * constructor defines (defineFlagFields).
 * @typedef {{
 *   _electionRefitObserver?: ResizeObserver | null | undefined,
 *   _electionPaneResizeReady?: boolean | undefined,
 *   _electionPaneHeight?: number | undefined,
 *   syncElectionPaneResizerAria?: (() => void) | undefined,
 *   reclampElectionPaneHeight?: (() => void) | undefined,
 *   electionCatalogueWarmScheduled: boolean
 * }} ElectionPaneState
 */
/** @typedef {import('./map-app').MapApp & ElectionPaneMethods & ElectionPaneState} ElectionPaneApp */
/** @typedef {import('./map-app').MapControllerView} MapControllerView */
/** @typedef {import('../election/election-manager').ElectionHost} ElectionHost */

export class ElectionPaneMethods {
  /**
   * Re-fit the map once the election results pane has taken its space.
   *
   * UX plan T3-08 (#96), "12 of 18 constituencies below the fold". The fit itself was
   * never broken -- loadMap fits correctly, and measured before the pane opens the view
   * contains the whole layer (south edge 51.168 against the layer's 51.389). The pane
   * then opens, the map container goes from 736px to 374px at 1280x800, and MapLibre
   * keeps the camera where it was. The view loses 2.3 degrees of latitude and the
   * southern third of an all-island election is simply off-screen.
   *
   * So this is a RE-fit after a resize, not a first fit.
   *
   * SKIPPED WHILE RESTORING FROM A URL. A viewport in the URL is an explicit request and
   * must win; re-fitting would silently discard the lng/lat/zoom someone shared.
   * A grouped entry passes each member's map; the view takes them all in.
   * @this {ElectionPaneApp}
   * @param {string | string[] | null | undefined} sourceMapId
   */
  refitAfterElectionPane(sourceMapId) {
    const ids = (Array.isArray(sourceMapId) ? sourceMapId : [sourceMapId]).filter((id) => typeof id === 'string' && Boolean(id)).map(String);
    if (!ids.length || this.urlRestore.active) return;
    const map = this.mapController?.map;
    if (!map) return;
    const controller = /** @type {MapControllerView} */ (this.mapController);
    // Several maps (a grouped entry's): the box around them all.
    const fit = () => {
      if (ids.length === 1) return controller.fitToLayer?.(/** @type {string} */ (ids[0]));
      const box = unionFlatBbox(ids.map((id) => controller.resolveLayer?.(id)?.bounds));
      if (box) controller.fitToBounds?.(box, { smooth: false });
    };
    // What is open now, so a fit made for it is not made for what replaced it.
    const openKey = () => String(this.elections?.openElectionEntry?.()?.key || '');
    const key = openKey();
    // Measure the container first. Without this the fit is computed against the
    // pre-pane height and lands in exactly the place this exists to correct.
    map.resize();
    fit();
    // The layout is not finished when the pane opens: the catalogue pane changes width a
    // moment later (packages/map/src/catalogue/split.js) and the pane slides up, so that fit was made for a
    // larger map than the one left. Fit again each time the map's box changes over the next
    // second, then stop listening, so a reader's own panning is never undone.
    const container = map.getContainer?.();
    if (!container || typeof ResizeObserver === 'undefined') return;
    this._electionRefitObserver?.disconnect();
    let last = `${container.clientWidth}x${container.clientHeight}`;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      const size = `${container.clientWidth}x${container.clientHeight}`;
      if (size === last) return;
      last = size;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (openKey() !== key) return;
        map.resize();
        fit();
      });
    });
    this._electionRefitObserver = observer;
    observer.observe(container);
    setTimeout(() => {
      if (this._electionRefitObserver !== observer) return;
      observer.disconnect();
      this._electionRefitObserver = null;
    }, 1200);
  }

  /** @this {ElectionPaneApp} */
  setupElectionPaneResize() {
    if (this._electionPaneResizeReady) return;
    this._electionPaneResizeReady = true;
    const storageKey = 'civgraph:test2:electionPaneHeight';
    const minPaneHeight = 120;
    // A readable height (owner, 18 Dec 2026): a typical contest's party table without a drag
    // (election/pane-height.mjs openingPaneHeight; the stylesheet's --test2-election-pane-height is the same).
    const defaultPaneHeight = () => openingPaneHeight({ viewportHeight: window.innerHeight, minHeight: minPaneHeight, maxHeight: maxPaneHeight() });
    /** @param {unknown} value @param {number} fallback */
    const parseCssPx = (value, fallback) => {
      const number = Number.parseFloat(String(value || '').trim());
      return Number.isFinite(number) ? number : fallback;
    };
    const maxPaneHeight = () => {
      const rootStyle = getComputedStyle(document.body);
      const header = document.querySelector('.app-header')?.getBoundingClientRect().height || parseCssPx(rootStyle.getPropertyValue('--header-height'), 64);
      const mapMin = parseCssPx(rootStyle.getPropertyValue('--map-min-height'), 220);
      const timeline = document.getElementById('timelineSlider');
      const timelineHeight = timeline && !timeline.classList.contains('hidden')
        ? timeline.getBoundingClientRect().height
        : 0;
      // The strips above the timeline (legend.js: the parties, the statistics) come out of the map too.
      const stripHeight = [...document.querySelectorAll('.pane--map > .test2-party-strip')].reduce((sum, strip) => sum + strip.getBoundingClientRect().height, 0);
      return Math.max(minPaneHeight, window.innerHeight - header - mapMin - timelineHeight - stripHeight - 6);
    };
    const isPhoneLayout = () => Boolean(window.matchMedia?.('(max-width: 768px)')?.matches);
    /** @param {number} height */
    const clampPaneHeight = (height) => Math.max(minPaneHeight, Math.min(maxPaneHeight(), Math.round(height)));
    const invalidateMapSize = () => {
      requestAnimationFrame(() => this.mapController?.invalidateSize?.());
    };
    /** @param {number} height */
    const applyPaneHeightCss = (height) => {
      const cssValue = `${height}px`;
      document.documentElement.style.setProperty('--test2-election-pane-height', cssValue);
      document.body.style.setProperty('--test2-election-pane-height', cssValue);
      /** @type {HTMLElement | null} */ (document.querySelector('.app-shell'))?.style.setProperty('--test2-election-pane-height', cssValue);
    };
    /** @param {number} height @param {{ invalidate?: boolean, persist?: boolean } | null} [options] */
    const setPaneHeight = (height, options = {}) => {
      const { invalidate = true, persist = true } = options || {};
      const nextHeight = clampPaneHeight(height);
      this._electionPaneHeight = nextHeight;
      applyPaneHeightCss(nextHeight);
      if (persist) {
        try {
          localStorage.setItem(storageKey, String(nextHeight));
        } catch {
          // Ignore storage failures; resizing must still work in private modes.
        }
      }
      if (invalidate) invalidateMapSize();
      // Set below, before anything sets the height.
      /** @type {() => void} */ (this.syncElectionPaneResizerAria)();
      return nextHeight;
    };
    // The resizer is a separator with a value, so it must always say its value and range, not
    // only once a drag or key press has set them (UX review 2026-10-30, #13).
    /** @type {() => void} */
    this.syncElectionPaneResizerAria = () => {
      const handle = document.querySelector('[data-election-pane-resize]');
      if (!handle) return;
      const pane = document.getElementById('electionResultsPane');
      const now = Math.round(this._electionPaneHeight || pane?.getBoundingClientRect().height || defaultPaneHeight());
      handle.setAttribute('aria-valuemin', String(minPaneHeight));
      handle.setAttribute('aria-valuemax', String(Math.round(maxPaneHeight())));
      handle.setAttribute('aria-valuenow', String(now));
      handle.setAttribute('aria-valuetext', `${now} pixels tall`);
    };
    try {
      const savedHeight = Number.parseFloat(localStorage.getItem(storageKey) || '');
      if (Number.isFinite(savedHeight)) {
        setPaneHeight(savedHeight, { invalidate: false, persist: false });
      }
    } catch {
      // Ignore storage failures; the CSS default remains available.
    }
    const resizeSavedHeight = () => {
      let savedHeight = NaN;
      try {
        savedHeight = parseCssPx(localStorage.getItem(storageKey), NaN);
      } catch {
        savedHeight = NaN;
      }
      const current = this._electionPaneHeight || savedHeight;
      if (Number.isFinite(current)) setPaneHeight(current, { invalidate: true, persist: false });
    };
    window.addEventListener('resize', () => requestAnimationFrame(resizeSavedHeight), { passive: true, signal: this.lifecycle.signal });
    // Something above the pane changed height (the party strip came or went): the limits move.
    /** @type {() => void} */
    this.reclampElectionPaneHeight = () => {
      resizeSavedHeight();
      /** @type {() => void} */ (this.syncElectionPaneResizerAria)();
    };
    /** @param {Element} target what the event was on */
    const getResizeTarget = (target) => {
      const explicit = target.closest?.('[data-election-pane-resize]');
      if (explicit) return explicit;
      const header = target.closest?.('.election-pane__header');
      if (!header) return null;
      const interactive = target.closest?.('button,a,input,select,textarea,[role="button"],[data-election-view],[data-election-entity],[data-election-result-key]');
      return interactive ? null : (document.querySelector('[data-election-pane-resize]') || header);
    };
    /** @param {PointerEvent} event */
    const startDrag = (event) => {
      const handle = getResizeTarget(/** @type {Element} */ (event.target));
      if (!handle) return;
      const pane = document.getElementById('electionResultsPane');
      if (!pane?.classList.contains('election-results-pane--open')) return;
      event.preventDefault();
      event.stopPropagation();
      const phone = isPhoneLayout();
      // On a phone the folded bar opens with the finger once it moves, or to the default
      // height on a plain tap; a tap must not fold it straight back on release.
      let folded = phone && document.body.classList.contains('test2-election-collapsed');
      // Folded or maximised (the header's buttons, ElectionManager.setPaneSize), a drag that moves
      // gives the pane back its own height, then sets it.
      let sized = !folded && Boolean(this.elections) && this.elections?.paneSize() !== 'normal';
      const startY = event.clientY;
      let moved = false;
      try {
        handle.setPointerCapture?.(event.pointerId);
      } catch {
        // Pointer capture can fail on some synthetic/mobile events; window listeners cover it.
      }
      document.body.classList.add('test2-election-pane-resizing');
      handle.setAttribute('aria-valuemin', String(minPaneHeight));
      handle.setAttribute('aria-valuemax', String(maxPaneHeight()));
      /** @param {PointerEvent} moveEvent */
      const onMove = (moveEvent) => {
        moveEvent.preventDefault();
        moveEvent.stopPropagation();
        if (!moved && Math.abs(moveEvent.clientY - startY) < 6) return;
        moved = true;
        if (folded) {
          folded = false;
          this.elections?.setPaneCollapsed?.(false, { refit: false });
        }
        if (sized) {
          sized = false;
          this.elections?.setPaneSize('normal', { refit: false });
        }
        const nextHeight = setPaneHeight(window.innerHeight - moveEvent.clientY, { invalidate: false, persist: false });
        handle.setAttribute('aria-valuenow', String(nextHeight));
      };
      const onEnd = () => {
        document.body.classList.remove('test2-election-pane-resizing');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        const current = this._electionPaneHeight || pane.getBoundingClientRect().height || defaultPaneHeight();
        if (phone && !moved) {
          if (folded) {
            this.elections?.setPaneCollapsed?.(false, { refit: false });
            // A tap opens it to the default: not a height the reader chose, so not remembered.
            setPaneHeight(defaultPaneHeight(), { invalidate: false, persist: false });
            if (this.elections?.activeEntry?.sourceMapId) this.refitAfterElectionPane(this.elections.electionFitLayerIds());
          }
          return;
        }
        if (phone) {
          // Phones snap to three heights: folded to the seat strip, the default, or as tall as
          // the map allows. A free height is fiddly with a thumb and easily left half-way.
          if (current < minPaneHeight + 40) {
            this.elections?.setPaneCollapsed?.(true);
            return;
          }
          const stops = [defaultPaneHeight(), maxPaneHeight()];
          const nearest = /** @type {number} */ (stops.reduce((best, stop) => (Math.abs(stop - current) < Math.abs(best - current) ? stop : best), /** @type {number} */ (stops[0])));
          setPaneHeight(nearest, { invalidate: false, persist: true });
          invalidateMapSize();
          if (this.elections?.activeEntry?.sourceMapId) this.refitAfterElectionPane(this.elections.electionFitLayerIds());
          return;
        }
        setPaneHeight(current, { invalidate: false, persist: true });
        invalidateMapSize();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    };
    document.addEventListener('pointerdown', startDrag, { signal: this.lifecycle.signal });
    document.addEventListener('keydown', (event) => {
      const handle = getResizeTarget(/** @type {Element} */ (event.target));
      if (!handle) return;
      const pane = document.getElementById('electionResultsPane');
      if (!pane?.classList.contains('election-results-pane--open')) return;
      // The resizer's keys work from the pane's own height, not from the maximised column.
      if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) && this.elections?.paneSize() === 'maximised') {
        this.elections.setPaneSize('normal', { refit: false });
      }
      const current = pane.getBoundingClientRect().height || defaultPaneHeight();
      const step = event.shiftKey ? 50 : 20;
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        handle.setAttribute('aria-valuenow', String(setPaneHeight(current + step)));
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        handle.setAttribute('aria-valuenow', String(setPaneHeight(current - step)));
      } else if (event.key === 'Home') {
        event.preventDefault();
        handle.setAttribute('aria-valuenow', String(setPaneHeight(maxPaneHeight())));
      } else if (event.key === 'End') {
        event.preventDefault();
        handle.setAttribute('aria-valuenow', String(setPaneHeight(minPaneHeight)));
      }
    }, { signal: this.lifecycle.signal });
    document.addEventListener('dblclick', (event) => {
      if (!getResizeTarget(/** @type {Element} */ (event.target))) return;
      event.preventDefault();
      setPaneHeight(defaultPaneHeight());
    }, { signal: this.lifecycle.signal });
  }

  /** @this {ElectionPaneApp} @param {{ refreshCatalogue?: boolean }} [options] */
  async ensureElections(options = {}) {
    if (this.elections?.catalogue) return this.elections;
    if (!this.electionModulePromise) {
      /** @type {import('./map-app').MapApp['electionModulePromise']} */
      this.electionModulePromise = import('../../app/election-manager.js');
    }
    // The election pane and trends chart rules are lazy sheets (packages/map/app/election-pane.css
    // and election-trends.css), loaded with the manager's code so its first render is styled.
    const [{ Test2ElectionManager }] = await Promise.all([
      this.electionModulePromise,
      loadLazyStylesheet('election-pane'),
      loadLazyStylesheet('election-trends')
    ]);
    if (!this.elections) {
      // The manager's methods are partly installed from its method modules (installMethods), so the
      // class alone does not show them to the type check: ElectionManager is the class with them.
      /** @type {import('./map-app').ElectionsView | null} */
      this.elections = /** @type {import('../election/election-manager').ElectionManager} */ (new Test2ElectionManager({
        // The map controller and the metadata service are made by init before anything opens an
        // election (scheduleElectionCatalogueWarm waits for the controller).
        app: /** @type {ElectionHost} */ (this),
        mapController: /** @type {MapControllerView} */ (this.mapController),
        onError: (error) => this.showMapError(error)
      }));
      if (window.__civgraphTest2) window.__civgraphTest2['elections'] = this.elections;
    }
    if (!this.electionLoadPromise) {
      /** @type {Promise<unknown> | null} */
      this.electionLoadPromise = this.elections.load();
    }
    await this.electionLoadPromise;
    if (options.refreshCatalogue) this.updateMapList();
    return this.elections;
  }

  /**
   * The election catalogue (4.7 MB of JSON) used to be fetched and parsed on every visit, six
   * seconds after start, whether or not the visitor went near an election (QA 2026-11-11, M8).
   * It is now fetched when it can be wanted: at once when the address names an election, else on
   * the first map drawn (a feature click may show its election results: LayerMethods.loadMap).
   * The catalogue pane's Elections tab and the search read the pane's own data, and opening an
   * election, like every other path that needs the catalogue, loads it on demand (ensureElections).
   * @this {ElectionPaneApp}
   */
  warmElectionCatalogueWhenWanted() {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (this.hasElectionURLState(params, parseLayerOrder(params.get('layers')))) this.scheduleElectionCatalogueWarm();
  }

  /** @this {ElectionPaneApp} */
  scheduleElectionCatalogueWarm() {
    if (this.electionCatalogueWarmScheduled || this.elections?.catalogue) return;
    // Not before init has made the map controller: the election manager is built with it.
    // Asked that early (a test), the next ask does it.
    if (!this.mapController) return;
    this.electionCatalogueWarmScheduled = true;
    const warm = () => {
      this.ensureElections({ refreshCatalogue: true }).catch((error) => {
        console.warn('[Test2] Election catalogue warmup failed', error);
      });
    };
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const hasElectionState = this.hasElectionURLState(params, parseLayerOrder(params.get('layers')));
    const timeout = hasElectionState ? 1200 : 6000;
    this.scheduleIdleTask(warm, { timeout });
  }

  /** Open an election as the catalogue would (loading panel, errors with a Retry, announcements). @this {ElectionPaneApp} @param {string} body @param {string} date */
  openElection(body, date) {
    return uiController.onLoadElection?.(body, date);
  }

  /** @this {ElectionPaneApp} @param {URLSearchParams} params @param {Iterable<string>} [layers] */
  hasElectionURLState(params, layers = []) {
    if ([...layers].some((id) => String(id).startsWith('election-'))) return true;
    return params.has('electionBody') || params.has('electionDate') || params.has('electionMode') || params.has('electionView');
  }

  /** @this {ElectionPaneApp} @param {string} mapId */
  unloadActiveElectionForLayer(mapId) {
    if (!mapId || !this.elections?.activeEntry) return false;
    if (!this.isActiveElectionLayerId(mapId)) return false;
    const backingLayerIds = this.getActiveElectionBackingLayerIds(mapId);
    this.elections.unloadElection({ unloadBackingLayer: false });
    for (const layerId of backingLayerIds) {
      if (/** @type {MapControllerView} */ (this.mapController).getLayerState(layerId) || /** @type {MapControllerView} */ (this.mapController).groupStates?.has(layerId)) {
        /** @type {MapControllerView} */ (this.mapController).unloadLayer(layerId);
      }
    }
    return true;
  }

  /** @this {ElectionPaneApp} @param {string} mapId */
  isActiveElectionLayerId(mapId) {
    if (!mapId || !this.elections?.activeEntry) return false;
    const activeElectionIds = this.getActiveElectionLayerIds();
    const candidateIds = this.getMapUnloadCandidateIds(mapId);
    return [...candidateIds].some((candidateId) => activeElectionIds.has(candidateId));
  }

  /** @this {ElectionPaneApp} @returns {Set<string>} */
  getActiveElectionLayerIds() {
    if (!this.elections?.activeEntry) return new Set();
    const activeEntry = this.elections.activeEntry;
    const activeBundle = this.elections.activeBundle;
    return /** @type {Set<string>} */ (new Set([
      this.elections.getCanonicalLayerId?.(this.elections.openElectionEntry()),
      activeEntry?.sourceMapId,
      activeBundle?.sourceMapId,
      activeBundle?.layerId,
      // A grouped entry's other members' maps are the election's too.
      ...(this.elections.activeGroup ? this.elections.getActiveElectionBackingLayerIds() : [])
    ].filter(Boolean)));
  }

  /** @this {ElectionPaneApp} @param {string} mapId */
  getActiveElectionBackingLayerIds(mapId) {
    const activeEntry = this.elections?.activeEntry;
    const activeBundle = this.elections?.activeBundle;
    const backingIds = /** @type {Set<string>} */ (new Set([
      activeEntry?.sourceMapId,
      activeBundle?.sourceMapId,
      activeBundle?.layerId,
      ...(this.elections?.activeGroup ? this.elections.getActiveElectionBackingLayerIds() : [])
    ].filter(Boolean)));
    const candidateIds = this.getMapUnloadCandidateIds(mapId);
    const requestedBackingIds = [...candidateIds].filter((candidateId) => backingIds.has(candidateId));
    return requestedBackingIds.length ? requestedBackingIds : [...backingIds];
  }
}
