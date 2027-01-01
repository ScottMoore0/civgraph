/**
 * Map controls: the controls and Active layers panels, Escape handling, clearing a highlight on a click
 * outside the map, and the base map (and following the theme).
 *
 * Methods of the map app (Test2App, packages/map/app/app.js), installed on its prototype by installMethods: `this` is the app.
 */

import uiController from '../ui-controller.js';
import dataService from '../data-service.js';
import { readStored, writeStored } from '../storage-keys.mjs';
import { DEFAULT_BASE_MAP_ID, resolveBaseMapId } from '../renderer/basemap.mjs';
import { mountMapFullscreen } from '../ui/map-fullscreen.js';
import { mountFeaturesInView } from '../ui/features-in-view.js';
import { mountContextualTip } from '../ui/contextual-tip.js';

/**
 * The app as these methods see it: the controls' own state is set on first use.
 * @typedef {import('./map-app').MapApp & MapControlMethods & {
 *   _outsideMapHighlightClearInstalled?: boolean | undefined,
 *   _lastClearedSelection?: import('../renderer/map-controller.js').FeatureSelection | null | undefined,
 *   _fullscreenController?: ReturnType<typeof mountMapFullscreen> | undefined,
 *   _featuresInViewController?: ReturnType<typeof mountFeaturesInView> | undefined,
 *   _contextualTipController?: ReturnType<typeof mountContextualTip> | undefined
 * }} MapControlApp
 */

export class MapControlMethods {
  /**
   * T1-09: Escape closes the map overlays.
   *
   * #supportModal already handled Escape; these three did not, so a keyboard user
   * could open the map controls, the active-layers panel or a feature popup with no
   * way to dismiss it except by finding the close button.
   *
   * One press closes one thing, topmost first, so Escape does not clear the whole
   * screen at once. Ignored while a text field has focus, where Escape usually means
   * "revert what I am typing", and while the support modal is open, since it owns
   * Escape itself.
   * @this {MapControlApp}
   */
  setupOverlayEscape() {
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const el = document.activeElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || /** @type {HTMLElement} */ (el).isContentEditable)) return;
      const modal = document.getElementById('supportModal');
      if (modal && ((typeof HTMLDialogElement !== 'undefined' && modal instanceof HTMLDialogElement && modal.open) || !modal.classList.contains('hidden'))) return;

      const featureInfo = document.getElementById('featureInfo');
      if (featureInfo && !featureInfo.classList.contains('hidden')) {
        uiController.hideFeatureInfo?.();
        return;
      }
      if (this._featuresInViewController?.isOpen()) {
        this._featuresInViewController.close({ focus: true });
        return;
      }
      if (document.getElementById('activeLayersToggle')?.getAttribute('aria-expanded') === 'true') {
        this.setActiveLayersPanelOpen(false);
        document.getElementById('activeLayersToggle')?.focus({ preventScroll: true });
        return;
      }
      if (document.getElementById('mapControlsToggle')?.getAttribute('aria-expanded') === 'true') {
        this.setMapControlsOpen(false);
        document.getElementById('mapControlsToggle')?.focus({ preventScroll: true });
      }
    }, { signal: this.lifecycle.signal });
  }

  /** @this {MapControlApp} */
  setupMapControls() {
    const mapControlsToggle = document.getElementById('mapControlsToggle');
    const mapControlsClose = document.getElementById('mapControlsClose');
    const activeLayersToggle = document.getElementById('activeLayersToggle');
    const activeLayersClose = document.getElementById('activeLayersClose');
    const featureInfoClose = document.getElementById('featureInfoClose');

    mapControlsToggle?.addEventListener('click', () => {
      this.setMapControlsOpen(mapControlsToggle.getAttribute('aria-expanded') !== 'true', { focus: true });
    });
    mapControlsClose?.addEventListener('click', () => this.setMapControlsOpen(false, { focus: true }));

    document.getElementById('baseMapSelect')?.addEventListener('change', async (event) => {
      await this.applyBaseMap(/** @type {HTMLSelectElement} */ (event.target).value || 'osm-standard', { userChoice: true });
      this.updateURLState();
    });

    const outlineSlider = /** @type {HTMLInputElement | null} */ (document.getElementById('transparencySlider'));
    const outlineValue = document.getElementById('transparencyValue');
    outlineSlider?.addEventListener('input', () => {
      const value = Number(outlineSlider.value);
      /** @type {import('./map-app').MapControllerView} */ (this.mapController).setTransparency(value);
      if (outlineValue) outlineValue.textContent = `${value}%`;
      this.updateURLState();
    });

    const fillSlider = /** @type {HTMLInputElement | null} */ (document.getElementById('fillTransparencySlider'));
    const fillValue = document.getElementById('fillTransparencyValue');
    fillSlider?.addEventListener('input', () => {
      const value = Number(fillSlider.value);
      /** @type {import('./map-app').MapControllerView} */ (this.mapController).setFillTransparency(value);
      if (fillValue) fillValue.textContent = `${value}%`;
      this.updateURLState();
    });

    document.getElementById('labelsToggle')?.addEventListener('change', (event) => {
      /** @type {import('./map-app').MapControllerView} */ (this.mapController).setLabelsEnabled(/** @type {HTMLInputElement} */ (event.target).checked);
      this.updateURLState();
    });

    let textScale = Number(readStored('textScale') || '100');
    const textSteps = [50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200];
    const textValue = document.getElementById('textSizeValue');
    const applyTextScale = () => {
      if (textValue) textValue.textContent = `${textScale}%`;
      /** @type {import('./map-app').MapControllerView} */ (this.mapController).setTextScale(textScale);
      writeStored('textScale', textScale);
      this.updateURLState();
    };
    document.getElementById('textSizeDecrease')?.addEventListener('click', () => {
      const index = textSteps.indexOf(textScale);
      textScale = textSteps[Math.max(0, index - 1)] || 100;
      applyTextScale();
    });
    document.getElementById('textSizeIncrease')?.addEventListener('click', () => {
      const index = textSteps.indexOf(textScale);
      textScale = textSteps[Math.min(textSteps.length - 1, index + 1)] || 100;
      applyTextScale();
    });
    applyTextScale();

    activeLayersToggle?.addEventListener('click', () => {
      this.setActiveLayersPanelOpen(activeLayersToggle.getAttribute('aria-expanded') !== 'true', { focus: true });
    });
    activeLayersClose?.addEventListener('click', () => this.setActiveLayersPanelOpen(false, { focus: true }));
    featureInfoClose?.addEventListener('click', () => uiController.hideFeatureInfo());

    document.getElementById('conditionalStylingBtn')?.addEventListener('click', () => {
      this.showMapError(new Error('Conditional styling controls use MapLibre expressions; this route currently supports base opacity, labels, and text scale.'));
    });

    /** @type {import('./map-app').MapControllerView} */ (this.mapController).map?.on('moveend', (event) => {
      if (event?.originalEvent) {
        /** @type {string | null} */
        this.fitTarget = null;
      }
      this.updateURLState();
    });

    // HIG Wave 3: Full-Screen Map Focus Mode ('F' hotkey + toolbar button) and
    // Keyboard-Navigable "Features in view" accessible panel.
    /** @type {ReturnType<typeof mountMapFullscreen>} */
    const fullscreenController = mountMapFullscreen({
      signal: this.lifecycle.signal,
      onResize: () => this.mapController?.invalidateSize?.(),
      announce: (msg) => this.announce?.(msg),
    });
    this._fullscreenController = fullscreenController;

    // HIG Wave 4: Non-blocking, single-line, dismissible contextual tip strip for first-time visitors.
    /** @type {ReturnType<typeof mountContextualTip>} */
    const contextualTipController = mountContextualTip({
      signal: this.lifecycle.signal,
      onResize: () => this.mapController?.invalidateSize?.(),
      announce: (msg) => this.announce?.(msg),
    });
    this._contextualTipController = contextualTipController;

    /** @type {ReturnType<typeof mountFeaturesInView>} */
    const featuresInViewController = mountFeaturesInView({
      signal: this.lifecycle.signal,
      queryRenderedFeatures: () => {
        const map = this.mapController?.map;
        const renderer = this.mapController?.renderer;
        if (!map || typeof map.queryRenderedFeatures !== 'function') return [];
        /** @type {Map<string, string>} */
        const testToMain = new Map();
        if (this.mapController?.mainToTest) {
          for (const [mainId, tId] of this.mapController.mainToTest.entries()) {
            testToMain.set(tId, mainId);
          }
        }
        /** @type {string[]} */
        const queryLayers = [];
        /** @type {Map<string, { mapId: string, layerName: string }>} */
        const styleLayerToMap = new Map();
        if (renderer?.layers) {
          for (const [testId, record] of renderer.layers.entries()) {
            const mapId = testToMain.get(testId) || testId;
            const cfg = dataService.getMapById(mapId);
            const layerName = cfg?.name || record.config?.name || mapId;
            for (const lid of record.layerIds || []) {
              if (!map.getLayer?.(lid)) continue;
              if (lid.endsWith('-hover') || lid.endsWith('-selected') || lid.endsWith('-label')) continue;
              queryLayers.push(lid);
              styleLayerToMap.set(lid, { mapId, layerName });
            }
          }
        }
        if (!queryLayers.length) return [];
        /** @type {Array<{ id?: string | number | undefined, layer?: { id?: string }, properties?: Record<string, unknown>, geometry?: { type?: string } }>} */
        const rendered = map.queryRenderedFeatures(undefined, { layers: queryLayers }) || [];
        return rendered.map((f) => {
          const info = styleLayerToMap.get(f.layer?.id || '');
          return {
            id: f.id,
            mapId: info?.mapId || f.layer?.id || '',
            layerId: info?.mapId || f.layer?.id || '',
            layerName: info?.layerName || f.layer?.id || '',
            geometry: f.geometry || null,
            properties: f.properties || {},
            raw: f,
          };
        });
      },
      getLayerMeta: (layerId) => {
        const cfg = dataService.getMapById(layerId);
        if (!cfg) return null;
        /** @type {import('../ui/features-in-view-model.mjs').ViewLayerMeta} */
        const meta = { id: cfg.id, name: cfg.name };
        if (typeof cfg.labelProperty === 'string' && cfg.labelProperty) {
          meta.labelProperty = cfg.labelProperty;
        }
        if (Array.isArray(cfg.labelPropertyFallbacks)) {
          meta.labelPropertyFallbacks = cfg.labelPropertyFallbacks.filter((k) => typeof k === 'string');
        }
        return meta;
      },
      onSelectFeature: (item) => {
        const testId = this.mapController?.mainToTest?.get(item.layerId) || item.layerId;
        if (item.featureId !== null && item.featureId !== undefined) {
          try {
            this.mapController?.renderer?.selectFeatureById?.(testId, item.featureId, item.properties);
          } catch { /* ignore if source is not highlightable */ }
        }
        const infoFeature = /** @type {import('../ui-controller-types.d.ts').InfoFeature} */ ({
          id: item.featureId ?? item.name,
          mapId: item.layerId,
          layerName: item.layerName,
          properties: item.properties,
          geometry: /** @type {{ geometry?: import('geojson').Geometry | null } | null} */ (item.raw)?.geometry || null,
        });
        uiController.showFeatureInfo([infoFeature], /** @type {import('../ui-controller-types.d.ts').MapRecord[]} */ (dataService.getAllMaps()));
      },
      subscribeViewportChange: (listener, sig) => {
        const map = this.mapController?.map;
        if (!map?.on) return;
        map.on('moveend', listener);
        sig.addEventListener('abort', () => {
          try { map.off?.('moveend', listener); } catch { /* ignore */ }
        }, { once: true });
      },
      announce: (msg) => this.announce?.(msg),
    });
    this._featuresInViewController = featuresInViewController;
  }

  /** @this {MapControlApp} */
  installOutsideMapHighlightClear() {
    if (this._outsideMapHighlightClearInstalled) return;
    this._outsideMapHighlightClearInstalled = true;
    document.addEventListener('pointerdown', (event) => {
      const target = /** @type {Element | null} */ (event.target);
      if (target?.closest?.('#map, .maplibregl-map, .maplibre-dom-label')) return;
      // Kept for "Download SVG": a feature whose details are still showing counts as selected,
      // though reaching the download (in the catalogue or the details box) clears its highlight.
      /** @type {import('../renderer/map-controller.js').FeatureSelection | null | undefined} */
      const selected = this.mapController?.renderer?.selected;
      if (selected) {
        /** @type {import('../renderer/map-controller.js').FeatureSelection | null | undefined} */
        this._lastClearedSelection = selected;
      }
      this.mapController?.clearTransientHighlight?.();
    }, { capture: true, signal: this.lifecycle.signal });
  }

  /**
   * options.focus: the reader opened or closed it (not a restored link), so focus goes with
   * it: into the panel on open, back to its button on close. It used to drop to <body>, leaving
   * a keyboard or screen-reader user at the top of the page (UX-TRIAGE T3-06).
   * @this {MapControlApp}
   * @param {boolean} open
   * @param {{ focus?: boolean }} [options]
   */
  setMapControlsOpen(open, options = {}) {
    const mapControlsToggle = document.getElementById('mapControlsToggle');
    const mapControlPanel = document.getElementById('mapControlPanel');
    mapControlsToggle?.setAttribute('aria-expanded', String(Boolean(open)));
    mapControlPanel?.classList.toggle('map-control-panel--collapsed', !open);
    mapControlPanel?.classList.toggle('map-control-panel--expanded', Boolean(open));
    if (options.focus) this.movePanelFocus(mapControlPanel, mapControlsToggle, open);
    this.updateURLState();
  }

  /** @this {MapControlApp} @param {boolean} open @param {{ focus?: boolean }} [options] */
  setActiveLayersPanelOpen(open, options = {}) {
    const activeLayersToggle = document.getElementById('activeLayersToggle');
    const activeLayers = document.getElementById('activeLayers');
    activeLayersToggle?.setAttribute('aria-expanded', String(Boolean(open)));
    activeLayers?.classList.toggle('hidden', !open);
    if (options.focus) this.movePanelFocus(activeLayers, activeLayersToggle, open);
    this.updateURLState();
  }

  /** @this {MapControlApp} @param {HTMLElement | null} panel @param {HTMLElement | null} toggle @param {boolean} open */
  movePanelFocus(panel, toggle, open) {
    if (!panel) return;
    if (!open) {
      // Only when focus was inside, or would otherwise be lost: a click on the map that
      // closed it should not pull focus back to the button.
      const active = document.activeElement;
      if (!active || active === document.body || panel.contains(active)) toggle?.focus({ preventScroll: true });
      return;
    }
    // After the panel is shown: a hidden element cannot take focus.
    requestAnimationFrame(() => {
      // The focusable elements: an anchor or a [tabindex] element has no `disabled` (undefined).
      const focusable = /** @type {NodeListOf<HTMLElement & { disabled?: boolean }>} */ (panel.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'));
      const target = [...focusable]
        .find((el) => !el.disabled && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
      if (target) target.focus({ preventScroll: true });
      else {
        if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
        panel.focus({ preventScroll: true });
      }
    });
  }

  /**
   * T1-06: apply a basemap, recording whether the user chose it deliberately.
   *
   * `userChoice` matters because the theme toggle also wants to change the
   * basemap, and must never override a deliberate pick. Both the basemap select
   * and a `?base=` URL parameter count as deliberate — a shared link carrying a
   * basemap is someone's choice, even if the person opening it is not the one who
   * made it.
   *
   * An id that is not a base map any more (the Esri, CARTO and Stamen ones, removed 11 Nov 2026,
   * in an address saved before) is the default instead (resolveBaseMapId), and is not counted as a choice.
   * @this {MapControlApp}
   * @param {string} baseMapId
   * @param {{ userChoice?: boolean }} [options]
   */
  async applyBaseMap(baseMapId, { userChoice = false } = {}) {
    this.baseMapId = resolveBaseMapId(baseMapId);
    if (userChoice && this.baseMapId === baseMapId) {
      this.userPickedBasemap = true;
      try { localStorage.setItem('basemapUserChoice', '1'); } catch { /* private mode */ }
    }
    const map = this.mapController?.map;
    if (!map) return;
    // Not map.once('load'): that fires once, on the first frame drawn, so a wait begun after
    // it (a tile still loading makes isStyleLoaded() false) never ended.
    await this.whenStyleLoaded();
    /** @type {import('./map-app').MapControllerView} */ (this.mapController).setBaseMap(this.baseMapId);
  }

  /**
   * Shows the default base map (OpenFreeMap Positron) when the reader has not chosen one. It is the
   * same in the light and the dark theme: a dark base map is never the default (owner, 27 Nov 2026,
   * reversing the styling plan OT22, decision 4), so a theme change no longer calls this
   * (site-chrome.js). A base map the reader chose (Map Settings, or an address naming one) stands.
   * OpenFreeMap Dark is a choice in Map Settings.
   *
   * History: T1-06 first made this follow the theme with CARTO's dark tiles; from 26 Aug 2026
   * dark mode kept the light map, because CARTO began printing "API KEY REQUIRED" across every
   * keyless tile at HTTP 200. OpenFreeMap Dark has the same terms as the light styles (no key, no
   * limits), so the dark map is back, without a key.
   *
   * Returns the base map id when it acted, null when the reader's choice stands.
   * @this {MapControlApp}
   */
  async syncBasemapToTheme() {
    if (this.userPickedBasemap) return null;
    const wanted = DEFAULT_BASE_MAP_ID;
    this.baseMapId = wanted;
    // Light in either theme (basemap.mjs defaultChainFor).
    const theme = 'light';
    const map = this.mapController?.map;
    if (map) await this.whenStyleLoaded();
    // The reader may have chosen a base map while the style loaded: that choice stands.
    if (this.userPickedBasemap) return null;
    // Keep the Map Settings control honest about what is actually displayed.
    const select = /** @type {HTMLSelectElement | null} */ (document.getElementById('baseMapSelect'));
    if (select) select.value = wanted;
    // A choice made while this draws wins there too (BasemapManager draws the latest request).
    if (map) await /** @type {import('./map-app').MapControllerView} */ (this.mapController).useThemeBaseMap?.(theme);
    return wanted;
  }
}
