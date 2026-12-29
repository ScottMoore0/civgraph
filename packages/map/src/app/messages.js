/**
 * Messages to the user (the live region, map errors, a map's readable name) and downloads (the map
 * image export, packages/map/app/map-image-export.js).
 *
 * Methods of the map app (Test2App, packages/map/app/app.js), installed on its prototype by installMethods: `this` is the app.
 */

import uiController from '../ui-controller.js';
import dataService from '../data-service.js';
import { setHidden } from '../state-helpers.mjs';
import { timelineLevelName } from './timeline/dates.mjs';
import { containMapOverlay } from '../renderer/map-overlay.mjs';
import { siteNumber } from '../../../core/src/format.js';

/**
 * The app, with the export in progress (set here, not in Test2App's constructor).
 * @typedef {import('./map-app').MapApp & MessageMethods & { _mapImageExport?: Promise<unknown> | null }} MessageApp
 */
/** What a notice may offer: its kind, and a Retry with its label. @typedef {{ kind?: string, retry?: () => unknown, retryLabel?: string }} NoticeOptions */

export class MessageMethods {
  /** @this {MessageApp} @param {string} url @param {string} [filename] */
  triggerDownload(url, filename) {
    const link = document.createElement('a');
    link.href = url;
    if (filename) link.download = filename;
    // The `download` attribute is ignored for cross-origin URLs, and our FGBs
    // live on data.civgraph.net / archive.org (a different origin from the app).
    // Without this, a plain click is treated as a top-level navigation and the
    // whole app is replaced by the raw file URL — which reads as "the download
    // button does nothing". Open cross-origin targets in a new tab instead so the
    // app is preserved; the file downloads if the host sends an attachment
    // disposition, otherwise it opens for the user to save.
    let crossOrigin = false;
    try {
      crossOrigin = new URL(url, window.location.href).origin !== window.location.origin;
    } catch { /* relative/blob URL — treat as same-origin */ }
    if (crossOrigin) {
      link.target = '_blank';
      link.rel = 'noopener';
    }
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  /**
   * "Download SVG" / "Download PNG": the map in the current view as a Wikipedia-style locator
   * map (packages/map/app/map-image-export.js), the selected feature red, an election's areas in their
   * party colours. Large layers take a moment, so the trigger shows a busy state and the map
   * says what is happening; a view with too many features is refused with a reason.
   * options: { trigger?: HTMLElement, selection?: { properties, name } }
   * @this {MessageApp} @param {string} mapId @param {string} [format] @param {{ trigger?: HTMLElement & { disabled?: boolean }, selection?: { properties: Record<string, unknown>, name: string } }} [options]
   */
  async exportMapImage(mapId, format = 'svg', options = {}) {
    if (!mapId) return null;
    if (this._mapImageExport) {
      this.showMapError(new Error('A map image is already being prepared.'), { kind: 'info' });
      return null;
    }
    const trigger = options.trigger || null;
    const label = trigger?.querySelector?.('[data-export-label]') || trigger;
    const original = label?.textContent;
    if (trigger) {
      trigger.setAttribute('aria-busy', 'true');
      trigger.disabled = true;
      if (label) label.textContent = 'Preparing…';
    }
    /** @param {string} text */
    const progress = (text) => this.showMapError(new Error(text), { kind: 'info' });
    const work = (async () => {
      progress(`Preparing the ${format.toUpperCase()} of ${this.mapLabel(mapId)}…`);
      const { buildMapSvg, svgToPng } = await import('../../app/map-image-export.js');
      // The app is what the export reads (map-image-export.js ExportApp: its election manager, map controller and
      // FlatGeobuf runtime); MapApp declares only what the method modules use of them, so the two do not overlap.
      const result = await buildMapSvg(/** @type {import('../../app/map-image-export.js').ExportApp} */ (/** @type {unknown} */ (this)), mapId, { selection: options.selection || null, onProgress: progress, name: uiController._catalogueNext?.shortIdOf?.(mapId) });
      if (format === 'png') {
        const png = await svgToPng(result.svg, result.width, result.height, 2);
        uiController.triggerBlobDownload(png, result.filename.replace(/\.svg$/, '.png'));
      } else {
        uiController.triggerBlobDownload(new Blob([result.svg], { type: 'image/svg+xml;charset=utf-8' }), result.filename);
      }
      const file = result.filename.replace(/\.svg$/, `.${format}`);
      const count = siteNumber(result.featureCount);
      progress(result.selectedName
        ? `Downloaded ${file}: ${count} features with ${result.selectedName} highlighted.`
        : `Downloaded ${file}: ${count} features.`);
      return result;
    })();
    this._mapImageExport = work;
    try {
      return await work;
    } catch (error) {
      this.showMapError(error);
      return null;
    } finally {
      this._mapImageExport = null;
      if (trigger) {
        trigger.removeAttribute('aria-busy');
        trigger.disabled = false;
        if (label && original !== undefined) label.textContent = original;
      }
    }
  }

  /** Say something to screen readers through the page's live region. Cleared first so the
   * @this {MessageApp} @param {string} message
   * same words twice ("… loaded" for two maps of one name) are still read out. */
  announce(message) {
    const announcer = document.getElementById('announcer');
    if (!announcer || !message) return;
    announcer.textContent = '';
    setTimeout(() => { announcer.textContent = message; }, 30);
  }

  /**
   * A failure the reader can see, dismiss and, where it makes sense, retry (UX review
   * 2026-10-30, #15). It used to be a line of text pinned over the map with no way to close it,
   * and most failures did not reach it at all: a layer whose tiles never came still said "On
   * map", and a bad id in a shared link was dropped from the address without a word.
   *
   * options.retry: called by the Retry button, after the notice closes.
   * options.kind: 'error' (default, role=alert) or 'info' (role=status, for what a link asked
   *   for that does not exist: nothing failed, but the reader should know).
   * An error marked nothingToRetry (an election that has no map) is shown as 'info', without a Retry,
   *   whichever step met it.
   * @this {MessageApp} @param {unknown} error @param {NoticeOptions} [asked]
   */
  showMapError(error, asked = {}) {
    const options = /** @type {{ nothingToRetry?: boolean } | null | undefined} */ (error)?.nothingToRetry ? { kind: 'info' } : asked;
    if (options.kind !== 'info') console.warn('[Test2]', error);
    const message = /** @type {{ message?: string } | null | undefined} */ (error)?.message || String(error || '') || 'Map layer is not available in MapLibre yet.';
    let status = document.getElementById('test2Status');
    if (!status) {
      status = document.createElement('div');
      status.id = 'test2Status';
      containMapOverlay(status);
      // On the map itself: the election pane covers the foot of .pane--map.
      (document.getElementById('map') || document.querySelector('.pane--map'))?.appendChild(status);
    }
    status.className = `map-error${options.kind === 'info' ? ' map-error--info' : ''}`;
    status.setAttribute('role', 'group');
    status.setAttribute('aria-label', options.kind === 'info' ? 'Message' : 'Error');
    setHidden(status, false);
    status.innerHTML = '';
    const shownAt = Date.now();
    status.dataset['shownAt'] = String(shownAt);
    // A note (not an error) clears itself after a while; an error waits to be dismissed or retried.
    if (options.kind === 'info') {
      setTimeout(() => {
        if (status.dataset['shownAt'] === String(shownAt)) { setHidden(status, true); status.innerHTML = ''; }
      }, 15000);
    }
    const text = document.createElement('span');
    text.className = 'map-error__text';
    text.textContent = message;
    status.appendChild(text);
    const close = () => {
      setHidden(status, true);
      status.innerHTML = '';
    };
    if (typeof options.retry === 'function') {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'map-error__retry';
      retry.textContent = options.retryLabel || 'Retry';
      retry.addEventListener('click', () => {
        close();
        Promise.resolve().then(options.retry).catch((err) => this.showMapError(err, options));
      });
      status.appendChild(retry);
    }
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'map-error__close';
    dismiss.setAttribute('aria-label', 'Dismiss this message');
    dismiss.textContent = '×';
    dismiss.addEventListener('click', close);
    status.appendChild(dismiss);
    // Said through the page's one live region, as "… loaded" is, so a screen reader hears the
    // failure where it heard the success; the box itself is not a second live region.
    this.announce(message);
  }

  /** Hide the map message if it has been up for a moment: one raised by the step now starting
   * @this {MessageApp} @param {number} [minAgeMs]
   * is newer than that, and stays. */
  dismissStaleMapMessage(minAgeMs = 1500) {
    const status = document.getElementById('test2Status');
    if (!status || status.hidden) return;
    const shownAt = Number(status.dataset['shownAt'] || 0);
    if (Date.now() - shownAt >= minAgeMs) this.hideMapError();
  }

  /** @this {MessageApp} */
  hideMapError() {
    const status = document.getElementById('test2Status');
    if (status) { setHidden(status, true); status.innerHTML = ''; }
  }

  /** A map's name, for a message: its series and edition as the catalogue shows them
   * @this {MessageApp} @param {string} mapId
   * ("Townlands, Ireland"), else its catalogue name, else its id. */
  mapLabel(mapId) {
    const named = uiController._catalogueNext?.mapLabel?.(mapId);
    if (named) return named;
    const config = dataService.getMapById(mapId);
    return String(config?.name || this.metadataService?.getLayer?.(mapId)?.name || mapId).replace(/\s+/g, ' ').trim();
  }

  /** The catalogue category (row) a map is in, by its name ("Counties"); '' for a map in no row.
   * @this {MessageApp} @param {string} mapId */
  mapCategoryName(mapId) {
    const cat = uiController._catalogueNext;
    // A map in no series looks up undefined, which names no series.
    return cat?.seriesById?.get(/** @type {string} */ (cat.seriesOfMap?.get(mapId)))?.name || '';
  }

  /** What the timeline a map is on is called: its own name where several share one ("NUTS 2",
   * dates.mjs timelineLevelName), else its category's. The first needs no catalogue, which a phone
   * loads only when it is opened.
   * @this {MessageApp} @param {string} mapId */
  timelineName(mapId) {
    const all = dataService.getTimeSeriesChains().map((chain) => chain.name);
    return timelineLevelName(dataService.getChainForMap(mapId)?.name, all) || this.mapCategoryName(mapId);
  }
}
