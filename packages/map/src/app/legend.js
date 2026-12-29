/**
 * The map's keys, in strips under it: an election's (views/party-strip-view.mjs), and the statistics'
 * and boundary maps' with the approximate stretches of reconstructed editions (statistic-strip.js,
 * renderer/approximate-segments.js). These methods gather their parts from the app.
 *
 * Methods of the map app (Test2App, packages/map/app/app.js), installed on its prototype by installMethods: `this` is the app.
 */

import layerTypes from '../../../registries/src/browser/layer-types.mjs';
import uiController from '../ui-controller.js';
import { electionNotesHtml, partyStripHtml } from '../views/party-strip-view.mjs';
import { stripPopUp } from './strip-popup.js';
import { bindStripScroll } from './strip-scroll.js';
import { loadLazyStylesheet } from '../lazy-stylesheet.mjs';

// Layers with no vector features to colour, so no swatch: rasters, images, terrain and point
// clouds (the layer-types registry's rasterSource and threeD types).
const NO_SWATCH_SOURCE_TYPES = new Set([...layerTypes.behaviour.rasterSource, ...layerTypes.behaviour.threeD]);
import { MAP_COLOURS } from '../views/colours.mjs';

/** @typedef {import('./map-app').MapApp & LegendMethods & { statisticStrip?: import('./statistic-strip.js').StatisticStrip, partyStripScroll?: AbortController | null }} LegendApp */
/** @typedef {import('../views/statistic-strip.mjs').CensusLegend} CensusLegend */
/** @typedef {import('../views/map-key.mjs').ApproximateKey} ApproximateLegend */

/** @param {LegendApp} app */
async function drawStatisticStrip(app) {
  // Its rules come with it (packages/map/app/statistic-strip.css), before it is first drawn.
  const [{ StatisticStrip }] = await Promise.all([import('./statistic-strip.js'), loadLazyStylesheet('statistic-strip')]);
  app.statisticStrip ||= new StatisticStrip(app);
  app.statisticStrip.update();
}

export class LegendMethods {
  /**
   * The map's keys, all in strips under it (owner, 9 Dec 2026; a box over the map before): an
   * election's parties, colour scale and hatching; the statistics; and the boundary maps, named by
   * their colours when there is more than one to tell apart, or beside an election or a statistic.
   * @this {LegendApp}
   */
  updateMapLegend() {
    if (!this.mapController?.map && !document.getElementById('map')) return;
    const elections = this.elections;
    const election = elections?.legendModel?.() || null;
    const backing = new Set(election && elections ? elections.getActiveElectionBackingLayerIds?.() || [] : []);
    // Census statistics are keyed by their classes, not listed as outlines.
    const statistics = this.getLoadedLayerIds()
      .filter((id) => this.isMapVisible(id))
      .map((id) => this.mapController?.getCensusOverlayLegend?.(id))
      .filter(/** @returns {s is CensusLegend} */ (s) => Boolean(s));
    const statisticIds = new Set(statistics.map((s) => s.id));
    const layers = this.getLoadedLayerIds()
      .filter((id) => !backing.has(id) && !statisticIds.has(id) && this.isMapVisible(id))
      .map((id) => ({ id, name: this.mapLabel(id), colour: this.layerColour(id), role: this.editionRoles?.get(id) || null, bands: this.layerBands(id) }))
      .filter((layer) => layer.colour);
    // A map shaded in bands says what each shade is, even alone on the map.
    const showLayers = layers.length > 1 || layers.some((layer) => layer.bands.length) || Boolean((election || statistics.length) && layers.length > 0);
    // Reconstructed editions draw their approximate stretches dotted (boundary audit, 7 Nov 2026); the
    // legend says so even for a single map, with the edition's own note.
    const approximate = this.getLoadedLayerIds()
      .filter((id) => this.isMapVisible(id))
      .map((id) => this.approximateSegmentsLegend(id))
      .filter(/** @returns {entry is ApproximateLegend} */ (entry) => Boolean(entry));
    // Keyed in the strip under the map (statistic-strip.js), loaded with the first of them or comparison.
    /** @type {import('./map-app').MapApp} */ (this).mapKey = { layers: showLayers ? layers : [], approximate };
    if (statistics.length || showLayers || approximate.length || this.statisticStrip || uiController.comparison?.()) drawStatisticStrip(this);
    // The election's parties are a strip of chips above the timeline (party-strip-view.mjs), with its
    // other keys.
    const electionMapId = election && elections ? elections.getActiveElectionStyleSourceMapId?.() || null : null;
    const strip = election && elections ? elections.partyStripModel?.(electionMapId) || null : null;
    this.updatePartyStrip(strip);
  }

  /**
   * Draw, refresh or remove the party strip above the timeline slider. Its height comes out of the
   * map, so the results pane's limits are measured again (election-pane.js maxPaneHeight).
   * @this {LegendApp}
   * @param {import('../views/party-strip-view.mjs').PartyStripModel | null} model
   */
  updatePartyStrip(model) {
    const html = partyStripHtml(model);
    let strip = document.getElementById('electionPartyStrip');
    const hadStrip = Boolean(strip);
    if (!html) {
      this.partyStripScroll?.abort();
      this.partyStripScroll = null;
      strip?.remove();
      document.body.classList.remove('test2-party-strip-open');
      if (hadStrip) this.mapController?.invalidateSize?.();
      return;
    }
    if (!strip) {
      const timeline = document.getElementById('timelineSlider');
      const parent = timeline?.parentElement || document.getElementById('map')?.parentElement;
      if (!parent) return;
      strip = document.createElement('section');
      strip.id = 'electionPartyStrip';
      strip.className = 'test2-party-strip';
      strip.setAttribute('aria-label', 'Election key: parties');
      parent.insertBefore(strip, timeline && timeline.parentElement === parent ? timeline : null);
    }
    // The same markup again changes nothing (updateMapLegend runs on every layer change).
    if (strip.dataset['html'] !== html) {
      const scroll = strip.querySelector('.test2-party-strip__list')?.scrollLeft || 0;
      // The switch's button that was pressed keeps the focus in the new markup.
      const active = /** @type {HTMLElement | null} */ (document.activeElement);
      const focused = active && strip.contains(active) ? active.dataset['electionColouring'] : '';
      strip.innerHTML = html;
      strip.dataset['html'] = html;
      const list = strip.querySelector('.test2-party-strip__list');
      if (list) list.scrollLeft = scroll;
      // The scroll buttons and the drag (strip-scroll.js), released with the markup they were bound to.
      this.partyStripScroll?.abort();
      this.partyStripScroll = new AbortController();
      bindStripScroll(strip, this.partyStripScroll.signal);
      const key = /** @type {HTMLElement | null} */ (strip.querySelector('[data-election-notes]'));
      key?.addEventListener('click', () => { if (model) stripPopUp('electionPartyStrip', electionNotesHtml(model), 'Map key', key); });
      /** @type {NodeListOf<HTMLElement>} */ (strip.querySelectorAll('[data-election-colouring]')).forEach((button) => {
        const mode = String(button.dataset['electionColouring']);
        button.addEventListener('click', () => this.elections?.setStylingMode(mode));
        if (mode === focused) button.focus({ preventScroll: true });
      });
      this.bindMapImageExport(strip);
    }
    document.body.classList.add('test2-party-strip-open');
    if (!hadStrip) {
      this.mapController?.invalidateSize?.();
      /** @type {{ reclampElectionPaneHeight?: () => void }} */ (/** @type {unknown} */ (this)).reclampElectionPaneHeight?.();
    }
  }

  /**
   * Wire an SVG download button in the legend or the strip.
   * @this {LegendApp}
   * @param {ParentNode} root
   */
  bindMapImageExport(root) {
    root.querySelector('[data-map-image-export]')?.addEventListener('click', (event) => {
      const button = /** @type {HTMLElement} */ (event.currentTarget);
      this.exportMapImage(/** @type {string} */ (button.dataset['mapImageExport']), 'svg', { trigger: button });
    });
  }

  /**
   * The legend entry for a loaded map's approximate stretches, or null (packages/map/src/renderer/approximate-segments.js).
   * @this {LegendApp}
   * @param {string} mapId
   * @returns {ApproximateLegend | null}
   */
  approximateSegmentsLegend(mapId) {
    const testId = this.mapController?.mainToTest?.get(mapId) || mapId;
    const record = this.mapController?.renderer?.layers?.get(testId);
    const approx = record?.config?.approximateSegments;
    if (!record || !approx || !this.mapController?.map?.getLayer?.(`${testId}-approx`)) return null;
    const older = this.editionRoles?.get(mapId) === 'older';
    return { name: this.mapLabel(mapId), colour: older ? MAP_COLOURS.olderEdition : (record.color || MAP_COLOURS.layerLine), note: approx.note || '' };
  }

  /**
   * The outline colour a loaded layer is drawn in, or '' (rasters and point clouds have none).
   * @this {LegendApp}
   * @param {string} mapId
   * @returns {string}
   */
  layerColour(mapId) {
    const testId = this.mapController?.mainToTest?.get(mapId) || mapId;
    const record = this.mapController?.renderer?.layers?.get(testId);
    if (!record || NO_SWATCH_SOURCE_TYPES.has(record.config?.sourceType || '')) return '';
    return record.color || record.fillColor || '';
  }

  /** The bands a map is shaded in, each with its label (its layer's `style.key`: the noise maps,
   * scripts/build/noise-band-colours.mjs). @this {LegendApp} @param {string} mapId @returns {import('../views/map-key.mjs').KeyBand[]} */
  layerBands(mapId) {
    const record = this.mapController?.renderer?.layers?.get(this.mapController?.mainToTest?.get(mapId) || mapId);
    return /** @type {{ key?: import('../views/map-key.mjs').KeyBand[] } | undefined} */ (record?.config?.style)?.key || [];
  }
}
