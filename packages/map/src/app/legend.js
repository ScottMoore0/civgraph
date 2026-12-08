/**
 * The map legend: the election key, layer swatches, statistics and the approximate-stretch entries of
 * reconstructed editions (packages/map/src/renderer/approximate-segments.js). The markup is
 * packages/map/src/views/legend-view.mjs's; these methods gather its parts from the app.
 *
 * Methods of the map app (Test2App, packages/map/app/app.js), installed on its prototype by installMethods: `this` is the app.
 */

import layerTypes from '../../../registries/src/browser/layer-types.mjs';
import { electionKeptInBox, legendBodyHtml, legendShellHtml, legendSummaryText } from '../views/legend-view.mjs';
import { partyStripHtml } from '../views/party-strip-view.mjs';

// Layers with no vector features to colour, so no swatch: rasters, images, terrain and point
// clouds (the layer-types registry's rasterSource and threeD types).
const NO_SWATCH_SOURCE_TYPES = new Set([...layerTypes.behaviour.rasterSource, ...layerTypes.behaviour.threeD]);
import { MAP_COLOURS } from '../views/colours.mjs';
import uiController from '../ui-controller.js';
import { containMapOverlay } from '../renderer/map-overlay.mjs';

/** @typedef {import('./map-app').MapApp & LegendMethods & { legendChoicesOpen?: Map<string, boolean> | undefined }} LegendApp */
/** @typedef {import('../views/legend-view.mjs').CensusLegend} CensusLegend */
/** @typedef {import('../views/legend-view.mjs').ApproximateLegend} ApproximateLegend */

export class LegendMethods {
  /**
   * The map's legend (UX review 2026-10-30, #6). An election's colours were explained only in
   * a container inside the results pane's secondary views, so the map itself had no key: not
   * for the winner fills, not for the seat dots, and FF and SF are both greens. It now sits on
   * the map, open on a desktop and folded to a "Legend" button on a phone. Boundary maps are
   * listed by their colours when there is more than one to tell apart, or beside an election.
   * @this {LegendApp}
   */
  updateMapLegend() {
    const host = this.mapController?.map?.getContainer?.() || document.getElementById('map');
    if (!host) return;
    const elections = this.elections;
    const election = elections?.legendModel?.() || null;
    const backing = new Set(election && elections ? elections.getActiveElectionBackingLayerIds?.() || [] : []);
    // Census statistics are keyed by their classes, not listed as outlines.
    const statistics = this.getLoadedLayerIds()
      .filter((id) => this.isMapVisible(id))
      .map((id) => this.mapController?.getCensusOverlayLegend?.(id))
      .filter(/** @returns {s is CensusLegend} */ (s) => Boolean(s))
      // Its place, year and area, as its card has them; open on a phone, where the key is opened by a tap, unless two are compared.
      .map((s, _i, all) => { const card = uiController.statisticCard?.(s.id); return { ...s, card: card ? { ...card, open: this.legendChoicesOpen?.get(card.name) ?? (this.isPhoneLayout() && all.length === 1) } : null }; });
    const statisticIds = new Set(statistics.map((s) => s.id));
    const layers = this.getLoadedLayerIds()
      .filter((id) => !backing.has(id) && !statisticIds.has(id) && this.isMapVisible(id))
      .map((id) => ({ id, name: this.mapLabel(id), colour: this.layerColour(id), role: this.editionRoles?.get(id) || null }))
      .filter((layer) => layer.colour);
    const showLayers = layers.length > 1 || Boolean((election || statistics.length) && layers.length > 0);
    // Reconstructed editions draw their approximate stretches dotted (boundary audit, 7 Nov 2026); the
    // legend says so even for a single map, with the edition's own note.
    const approximate = this.getLoadedLayerIds()
      .filter((id) => this.isMapVisible(id))
      .map((id) => this.approximateSegmentsLegend(id))
      .filter(/** @returns {entry is ApproximateLegend} */ (entry) => Boolean(entry));
    // The election's parties are a strip of chips above the timeline (party-strip-view.mjs); the
    // box over the map keeps what is not a party list.
    const electionMapId = election && elections ? elections.getActiveElectionStyleSourceMapId?.() || null : null;
    const strip = election && elections ? elections.partyStripModel?.(electionMapId) || null : null;
    this.updatePartyStrip(strip);
    let legend = document.getElementById('test2MapLegend');
    const body = (election || showLayers || statistics.length || approximate.length)
      ? legendBodyHtml({ election, statistics, layers, showLayers, approximate, electionMapId, partyStrip: Boolean(strip) })
      : '';
    if (!body) {
      legend?.remove();
      return;
    }
    if (!legend) {
      legend = document.createElement('section');
      legend.id = 'test2MapLegend';
      legend.className = 'test2-map-legend';
      legend.setAttribute('aria-label', 'Map legend');
      // Folded on a phone, or over a short map (a laptop with the election pane up), where an
      // open key would cover much of what it explains.
      const roomy = !this.isPhoneLayout() && host.getBoundingClientRect().height >= 420;
      legend.innerHTML = legendShellHtml(roomy);
      // A statistic's Details page (statisticKeyHtml).
      legend.addEventListener('click', (event) => {
        const id = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest('[data-legend-details]'))?.dataset['legendDetails'];
        if (id) this.openMapDetails(id);
        // The reader opened or closed a statistic's choices: kept as the key is drawn again.
        const box = /** @type {HTMLDetailsElement | null} */ (/** @type {Element} */ (event.target).closest('[data-legend-choices] > summary')?.parentElement);
        if (box) (this.legendChoicesOpen ||= new Map()).set(String(box.dataset['legendChoices']), !box.open);
      });
      legend.addEventListener('change', (event) => {
        const choice = /** @type {HTMLSelectElement | null} */ (/** @type {Element} */ (event.target).closest('[data-statistic-choice]'));
        if (choice) uiController.changeStatistic?.(choice.value, String(choice.dataset['from']));
      });
      // Toggle does not bubble. The choices need the catalogue, which a phone may not have loaded.
      legend.addEventListener('toggle', (event) => {
        const box = /** @type {HTMLDetailsElement} */ (event.target);
        if (box.parentElement === legend && box.open) uiController.loadStatisticCards?.().then(() => this.updateMapLegend());
      }, true);
      // A long key scrolls itself, not the map.
      containMapOverlay(legend);
      host.appendChild(legend);
    }
    // Statistics without an election take the small, see-through box.
    legend.classList.toggle('test2-map-legend--small', Boolean(statistics.length) && !election);
    const holder = /** @type {HTMLElement} */ (legend.querySelector('.test2-map-legend__body'));
    // The same markup again changes nothing, so an opened note stays open.
    if (holder.dataset['html'] !== body) {
      // A choice made by keyboard keeps the focus while the statistic it chose is drawn.
      const active = /** @type {HTMLElement | null} */ (holder.contains(document.activeElement) ? document.activeElement : null);
      const held = active?.dataset['statisticChoice'];
      const subject = /** @type {HTMLElement | null | undefined} */ (active?.closest('[data-legend-choices]'))?.dataset['legendChoices'];
      holder.innerHTML = body;
      holder.dataset['html'] = body;
      const boxes = /** @type {NodeListOf<HTMLElement>} */ (holder.querySelectorAll('[data-legend-choices]'));
      if (held) /** @type {HTMLElement | null | undefined} */ ([...boxes].find((box) => box.dataset['legendChoices'] === subject)?.querySelector(`[data-statistic-choice="${held}"]`))?.focus({ preventScroll: true });
      this.bindMapImageExport(legend);
    }
    // With the parties in the strip, the box names the election only when it still keys it.
    const boxElection = election && (!strip || electionKeptInBox(election)) ? election : null;
    /** @type {HTMLElement} */ (legend.querySelector('.test2-map-legend__summary span')).textContent = legendSummaryText(boxElection, statistics);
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
      strip.innerHTML = html;
      strip.dataset['html'] = html;
      const list = strip.querySelector('.test2-party-strip__list');
      if (list) list.scrollLeft = scroll;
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
}
