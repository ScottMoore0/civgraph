/**
 * A browser that cannot draw the map. WebGL may be off from the start (graphics acceleration
 * turned off, or the browser gave up on it after its graphics process crashed) or be lost while the
 * page is open. The map's pane then says so in plain words, and the rest of the page (catalogue,
 * search, Details and record pages) works without it. Reported by Phelim Birch, 8 Dec 2026: the
 * whole page stopped, with MapLibre's error printed as JSON.
 *
 * Methods of the map app (Test2App, packages/map/app/app.js), installed on its prototype by installMethods: `this` is the app.
 */

import uiController from '../ui-controller.js';
import { containMapOverlay } from '../renderer/map-overlay.mjs';
import { setHidden } from '../state-helpers.mjs';

/** How long a lost WebGL context may take to come back before the reader is told. */
const CONTEXT_RESTORE_MS = 4000;
const PANEL_ID = 'mapUnavailable';
const TITLE_ID = 'map-unavailable-title';
const TITLE = 'The map can’t be drawn in this browser';

/** @typedef {import('./map-app').MapAppReady & MapUnavailableMethods} MapUnavailableApp */

export class MapUnavailableMethods {
  /** Makes the map. False, with the reader told, when the browser gives it no WebGL. @this {MapUnavailableApp} */
  startMap() {
    try {
      this.mapController.init('map');
    } catch (error) {
      if (this.mapController.map) throw error;
      console.error('[Test2] The map could not be made', error);
      this.showMapUnavailable();
      this.wireUiWithoutMap();
      return false;
    }
    const map = /** @type {import('maplibre-gl').Map} */ (/** @type {unknown} */ (this.mapController.map));
    let timer = 0;
    map.on('webglcontextlost', () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => this.showMapUnavailable(), CONTEXT_RESTORE_MS);
    });
    map.on('webglcontextrestored', () => {
      window.clearTimeout(timer);
      const panel = document.getElementById(PANEL_ID);
      if (panel) setHidden(panel, true);
    });
    return true;
  }

  /** The message in the map's pane, with what to do about it. @this {MapUnavailableApp} */
  showMapUnavailable() {
    let panel = document.getElementById(PANEL_ID);
    if (!panel) {
      panel = document.createElement('div');
      panel.id = PANEL_ID;
      panel.className = 'map-unavailable';
      panel.setAttribute('role', 'group');
      panel.setAttribute('aria-labelledby', TITLE_ID);
      panel.innerHTML = `
        <div class="map-unavailable__box">
          <h2 id="${TITLE_ID}">${TITLE}</h2>
          <p>The browser has turned off the graphics (WebGL) the map needs. The catalogue, search and Details pages still work.</p>
          <ol>
            <li>Close every window of this browser, then open it again.</li>
            <li>If the map is still missing, turn on graphics (or hardware) acceleration in the browser’s settings, under System.</li>
            <li>If that does not help, update the browser or try another one.</li>
          </ol>
          <button type="button" class="map-unavailable__retry">Try again</button>
        </div>`;
      // The address still names the maps and election asked for (url-state.js), so they come back.
      panel.querySelector('button')?.addEventListener('click', () => window.location.reload());
      containMapOverlay(panel);
      document.getElementById('map')?.appendChild(panel);
    }
    setHidden(panel, false);
    this.announce(TITLE);
  }

  /**
   * The page without a map: whatever would draw on one says why it cannot instead (on a phone the
   * map's pane, with the message, comes forward). Set over wireUiCallbacks' own.
   * @this {MapUnavailableApp}
   */
  wireUiWithoutMap() {
    const refuse = async () => {
      this.showMapUnavailable();
      this.dismissMobileCatalogueAfterLoad();
      return null;
    };
    // Thrown, as a failed load is: the catalogue puts its button back, and does not go on to compare.
    uiController.onMapLoad = async () => {
      await refuse();
      throw new Error(TITLE);
    };
    uiController.onLoadElection = refuse;
    uiController.onFeatureLoad = refuse;
    uiController.onLoadSingleFeature = refuse;
    uiController.onExpandToFullMap = refuse;
    uiController.onExportMapImage = refuse;
    uiController.onAddressSelect = refuse;
    uiController.onZoomToBbox = refuse;
    uiController.onHighlightFeature = refuse;
    uiController.onCheckIntersection = async () => [];
  }
}

/** What an address says about the page beside the map; the rest of it describes the map. */
const PAGE_PARAMS = new Set(['q', 'detail', 'page', 'cat']);

/** An address's params without the map's: what can be restored with no map. @param {URLSearchParams} params */
export const withoutMapParams = (params) => new URLSearchParams([...params].filter(([key]) => PAGE_PARAMS.has(key)));

/** `next` with the map's params of `current` kept, so "Try again" restores them. @param {URLSearchParams} next @param {URLSearchParams} current */
export const keepMapParams = (next, current) => new URLSearchParams([
  ...[...current].filter(([key]) => !PAGE_PARAMS.has(key)),
  ...withoutMapParams(next)
]);
