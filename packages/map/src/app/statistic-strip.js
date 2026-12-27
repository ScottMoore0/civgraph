/**
 * The statistic strip under the map (markup: views/statistic-strip.mjs; owner, 8 Dec 2026): drawn,
 * measured and listened to here, with the boundary maps' key (views/map-key.mjs) and the controls of
 * two maps compared (views/compare-controls.mjs). Loaded, with its styles, when the first of them is
 * wanted (legend.js), so a single boundary map pays nothing for it.
 */
import uiController from '../ui-controller.js';
import { stripPopUp } from './strip-popup.js';
import { compareControlsHtml } from '../views/compare-controls.mjs';
import { approximateNotesHtml, mapKeyHtml } from '../views/map-key.mjs';
import { statisticKeyHtml, statisticStripHtml } from '../views/statistic-strip.mjs';
import { SHOWS, statisticYears } from '../views/statistic-choices.mjs';

/** @typedef {import('../views/statistic-strip.mjs').CensusLegend} CensusLegend */

// The strip width at which it has one line, if its key fits in it (fitKey). Its rules are a lazy
// sheet, packages/map/app/statistic-strip.css (loaded with this module, legend.js), whose container
// queries repeat this width.
const ONE_LINE = 780;
// Narrower than this, a Show menu that would make the strip taller goes to the "More" menu (fitLine).
const SHOW_ROOM = 375;
/** The Show menus gone from their statistic's line, to come back when there is room. @type {WeakMap<HTMLElement, Element>} */
const awayMenus = new WeakMap();

/**
 * Lay a statistic out in as few lines as show its whole key. One line where the strip is wide (two
 * where it is not, which is the sheet's); where the colours would be cut off, two; where they still
 * would be, the unit and the publisher go under them. The named categories of a "Most common" map
 * wrap there where the strip is wide; on two lines they scroll sideways.
 * It depends on the key and the room alone, never on the layout before, so it cannot go to and fro.
 * @param {HTMLElement} item a statistic's line of the strip @param {boolean} twoLines a strip narrower than ONE_LINE
 * @returns {boolean} whether the whole key shows, or can be scrolled to
 */
function fitKey(item, twoLines) {
  const scale = item.querySelector('.test2-statistic-strip__scale');
  const names = Boolean(scale?.querySelector('.test2-statistic-strip__categories'));
  const whole = () => !scale || scale.scrollWidth <= scale.clientWidth;
  delete item.dataset['lines'];
  for (const lines of names && twoLines ? ['2'] : ['2', '3']) {
    if (whole()) return true;
    item.dataset['lines'] = lines;
  }
  return names || whole();
}

/**
 * Lay a statistic out so that each of its menus is whole and clear of the others. Where one would
 * run under the "More" button, on a strip of two lines (narrower than ONE_LINE), the menus go closer together, their arrows
 * under their words ('close'); so and the button beside the colours ('under'); or so and on a line of
 * their own ('own'): the lowest of these in which every menu and every colour is whole. The Show menu,
 * where it says no more than "One category", leaves a strip narrower than SHOW_ROOM for the "More"
 * menu before the strip grows a line for it (openStripMenu). Then its key (fitKey). It depends on the statistic and the room alone, as fitKey does.
 * @param {HTMLElement} item a statistic's line of the strip @param {boolean} twoLines
 */
function fitLine(item, twoLines) {
  delete item.dataset['menus'];
  delete item.dataset['show'];
  const menus = item.querySelector('.stat-choices');
  const away = awayMenus.get(item);
  if (away) menus?.prepend(away);
  awayMenus.delete(item);
  const more = item.querySelector('.test2-statistic-strip__more');
  if (twoLines && menus?.lastElementChild && more) {
    const texts = [...menus.querySelectorAll('.stat-choices__text')];
    const covered = menus.lastElementChild.getBoundingClientRect().right > more.getBoundingClientRect().left
      || texts.some((text) => text.scrollWidth > text.clientWidth);
    if (covered) {
      // The name keeps the 64 px it has, or its own width where that is less.
      const words = /** @type {HTMLElement[]} */ ([...item.querySelectorAll('.test2-statistic-strip__name > *')]);
      item.style.setProperty('--name', `${Math.min(64, Math.max(...words.map((word) => word.offsetWidth)))}px`);
      // Where the menus end, not their scrollWidth: Safari counts a select's own width in it, which nobody sees.
      const inside = () => [...menus.children].every((menu) => menu.getBoundingClientRect().right <= menus.getBoundingClientRect().right + 0.5)
        && texts.every((text) => text.scrollWidth <= text.clientWidth);
      const lowest = () => {
        let best = { layout: 'own', height: Infinity };
        for (const layout of ['close', 'under', 'own']) {
          item.dataset['menus'] = layout;
          const whole = fitKey(item, twoLines) && inside();
          if (whole && item.offsetHeight < best.height) best = { layout, height: item.offsetHeight };
        }
        return best;
      };
      let best = lowest();
      const show = item.querySelector('.stat-choices__choice:has([data-statistic-choice="show"])');
      if (show && best.layout !== 'close' && item.offsetWidth < SHOW_ROOM && show.querySelector('.stat-choices__text')?.textContent === SHOWS[0]) {
        item.dataset['show'] = 'more';
        const without = lowest();
        if (without.height < best.height) {
          best = without;
          awayMenus.set(item, show);
          show.remove();
        } else delete item.dataset['show'];
      }
      item.dataset['menus'] = best.layout;
    }
  }
  fitKey(item, twoLines);
}

export class StatisticStrip {
  /** @param {import('./map-app').MapApp} app */
  constructor(app) {
    this.app = app;
    /** Opened beside an election, where a narrow strip starts as its colours. */
    this.open = false;
    this.cardsAsked = false;
    /** What the strip shows. @type {CensusLegend[]} */
    this.statistics = [];
    /** The room the keys were fitted to (fitKeys). */
    this.room = '';
  }

  /**
   * Draw, refresh or remove the statistic strip: a party strip of its own, above the parties.
   */
  update() {
    const { app } = this;
    // What is on the map now, however many calls waited for this module.
    const loaded = app.getLoadedLayerIds().filter((id) => app.isMapVisible(id)).map((id) => app.mapController?.getCensusOverlayLegend?.(id)).filter(/** @returns {s is CensusLegend} */ (s) => Boolean(s));
    const election = Boolean(app.elections?.legendModel?.());
    // One statistic taking another's place (onMapLoad's replace): never two keys for a moment,
    // which would move the map twice.
    const staying = loaded.filter((s) => !app.mapsBeingReplaced.includes(s.id));
    const statistics = (staying.length ? staying : loaded).map((s) => {
      const card = uiController.statisticCard?.(s.id) || null;
      return { ...s, card, behind: Boolean(card?.behind), credit: card?.credit || s.credit || '' };
    });
    // One statistic of several years: the time slider steps through them (timeline/controls.js).
    const one = statistics.length === 1 ? statistics[0] : null;
    const years = one?.card ? statisticYears(one.card.choices) : null;
    // A statistic of several measures names the one it steps through ("Religion: Catholic").
    const measure = one?.card?.choices.measure;
    app.setStatisticTimeline?.(years && one?.card ? { ...years, name: measure ? `${one.card.name}: ${measure}` : one.card.name } : null);
    let strip = document.getElementById('statisticStrip');
    const pair = uiController.comparison?.() || null;
    const key = app.mapKey;
    // Two boundary maps compared and no other: the compare line has their outlines.
    const inPair = pair && key.layers.every((layer) => layer.id === pair.a || layer.id === pair.b);
    const mapKey = mapKeyHtml({ layers: inPair ? [] : key.layers, approximate: key.approximate });
    if (!statistics.length) this.open = false;
    if (!statistics.length && !pair && !mapKey) {
      if (!strip) return;
      strip.remove();
      document.body.style.removeProperty('--statistic-strip-height');
      this.app.mapController?.invalidateSize?.();
      return;
    }
    // The choices need the catalogue, which a phone may not have loaded.
    if (statistics.some((s) => !s.card) && !this.cardsAsked) {
      this.cardsAsked = true;
      uiController.loadStatisticCards?.().then(() => this.update());
    }
    if (!strip) {
      const timeline = document.getElementById('timelineSlider');
      const parent = timeline?.parentElement || document.getElementById('map')?.parentElement;
      if (!parent) return;
      strip = this.makeStrip(parent);
      parent.insertBefore(strip, document.getElementById('electionPartyStrip') || (timeline && timeline.parentElement === parent ? timeline : null));
    }
    this.drawCompare(strip, pair, key.layers);
    const items = /** @type {HTMLElement} */ (strip.firstElementChild);
    const html = statisticStripHtml(statistics, { folded: election && !this.open }) + mapKey;
    this.statistics = statistics;
    if (items.dataset['html'] === html) {
      this.fitKeys(strip);
      return;
    }
    // A choice made by keyboard keeps the focus while the statistic it chose is drawn.
    const active = /** @type {HTMLElement | null} */ (items.contains(document.activeElement) ? document.activeElement : null);
    const subject = /** @type {HTMLElement | null | undefined} */ (active?.closest('[data-subject]'))?.dataset['subject'];
    const held = active?.dataset['statisticChoice'] ? `[data-statistic-choice="${active.dataset['statisticChoice']}"]` : active?.hasAttribute('data-statistic-more') ? '[data-statistic-more]' : '[data-statistic-key]';
    items.innerHTML = html;
    items.dataset['html'] = html;
    this.fitKeys(strip, true);
    // Its words are a little wider or narrower once a font first used here arrives.
    const drawn = strip;
    if (document.fonts?.status === 'loading') document.fonts.ready.then(() => { if (drawn.isConnected) this.fitKeys(drawn, true); });
    if (active) {
      const lines = /** @type {HTMLElement[]} */ ([...items.children]);
      const line = lines.find((l) => l.dataset['subject'] === subject) || lines[0];
      // The Show menu has gone to the "More" menu (fitLine): so does the focus it had.
      /** @type {HTMLElement | null | undefined} */ (line?.querySelector(held) || (line?.dataset['show'] ? line.querySelector('[data-statistic-more]') : null))?.focus({ preventScroll: true });
    }
  }

  /**
   * Show every menu and every colour of each statistic (fitLine), before the strip is painted: when
   * it is drawn again, and when its width or the compare controls beside it change its room.
   * @param {HTMLElement} strip @param {boolean} [redrawn]
   */
  fitKeys(strip, redrawn = false) {
    const room = `${strip.offsetWidth}${strip.querySelector('.compare-controls') ? ' compared' : ''}`;
    if (!redrawn && room === this.room) return;
    this.room = room;
    for (const item of /** @type {NodeListOf<HTMLElement>} */ (strip.querySelectorAll('[data-census-legend]'))) fitLine(item, strip.offsetWidth < ONE_LINE);
  }

  /** Draw, refresh or remove the compare controls. @param {HTMLElement} strip @param {import('../views/compare-controls.mjs').Comparison | null} pair @param {import('../views/map-key.mjs').KeyLayer[]} layers */
  drawCompare(strip, pair, layers) {
    let controls = /** @type {HTMLElement | null} */ (strip.querySelector('.compare-controls'));
    if (!pair) {
      const held = controls?.contains(document.activeElement);
      controls?.remove();
      if (held) /** @type {HTMLElement | null} */ (strip.querySelector('[data-statistic-key]'))?.focus({ preventScroll: true });
      return;
    }
    if (!controls) {
      controls = document.createElement('div');
      controls.className = 'compare-controls';
      controls.setAttribute('role', 'group');
      controls.setAttribute('aria-label', 'Compare two maps');
      strip.appendChild(controls);
    }
    const html = compareControlsHtml(pair, layers);
    const drawn = controls.dataset['html'] === html;
    if (!drawn) {
      controls.innerHTML = html;
      controls.dataset['html'] = html;
    }
    const slider = /** @type {HTMLInputElement} */ (controls.querySelector('[data-compare-fade]'));
    if (slider.value !== String(pair.value)) slider.value = String(pair.value);
    if (!drawn && pair.focus) slider.focus({ preventScroll: true });
  }

  /** The strip's element, with what its buttons and menus do. @param {HTMLElement} parent where it goes */
  makeStrip(parent) {
    const strip = document.createElement('section');
    strip.id = 'statisticStrip';
    strip.className = 'test2-party-strip test2-statistic-strip';
    strip.setAttribute('aria-label', 'Map key and comparison');
    const items = document.createElement('div');
    items.className = 'test2-statistic-strip__items';
    strip.appendChild(items);
    strip.addEventListener('input', (event) => {
      const slider = /** @type {HTMLInputElement} */ (event.target);
      if (slider.matches('[data-compare-fade]')) uiController.comparison?.()?.fade(Number(slider.value));
    });
    strip.addEventListener('change', (event) => {
      const choice = /** @type {HTMLSelectElement | null} */ (/** @type {Element} */ (event.target).closest('[data-statistic-choice]'));
      if (choice) uiController.changeStatistic?.(choice.value, String(choice.dataset['from']));
    });
    strip.addEventListener('click', (event) => {
      const button = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest('button'));
      if (!button) return;
      const { statisticKey, statisticMore, statisticUnfold, compareFlip, compareEnd } = button.dataset;
      const pair = uiController.comparison?.();
      if (compareFlip !== undefined) pair?.fade(pair.value >= 50 ? 0 : 100);
      if (compareEnd !== undefined) pair?.end();
      if (statisticUnfold !== undefined) this.fold(false);
      if (statisticMore) uiController.openStatisticMenu?.(button, statisticMore, {
        key: () => this.openKey(statisticMore, button),
        catalogue: () => this.app.revealCatalogueOnPhone(),
        show: button.closest('[data-show]') !== null,
        // Beside an election only, and only where the strip is narrow.
        fold: this.open && strip.offsetWidth < ONE_LINE ? () => this.fold(true) : null,
      });
      if (statisticKey) this.openKey(statisticKey, button);
      if (button.hasAttribute('data-approximate-legend')) stripPopUp('statisticStrip', approximateNotesHtml(this.app.mapKey.approximate), 'Approximate boundary', button);
    });
    // Its height follows its width and what it says; the map and the results pane follow it.
    let height = 0;
    const observer = new ResizeObserver(() => {
      if (!strip.isConnected) {
        observer.disconnect();
        return;
      }
      this.fitKeys(strip);
      const now = strip.offsetHeight;
      if (now === height) return;
      height = now;
      document.body.style.setProperty('--statistic-strip-height', `${now}px`);
      this.app.mapController?.invalidateSize?.();
      /** @type {{ reclampElectionPaneHeight?: () => void }} */ (/** @type {unknown} */ (this.app)).reclampElectionPaneHeight?.();
    });
    observer.observe(strip);
    // Its width is its parent's: seen there first, the lines it needs are settled before its height is read.
    observer.observe(parent);
    return strip;
  }

  /** Beside an election, a narrow strip is its colours until opened. @param {boolean} folded */
  fold(folded) {
    this.open = !folded;
    this.update();
    const selector = folded ? '[data-statistic-unfold]' : '[data-statistic-choice]';
    const shown = /** @type {HTMLElement[]} */ ([...document.querySelectorAll(`#statisticStrip ${selector}`)]).find((el) => el.getClientRects().length);
    shown?.focus({ preventScroll: true });
  }

  /** A statistic's exact ranges and notes, over the map. @param {string} id @param {HTMLElement} [anchor] */
  openKey(id, anchor) {
    const statistic = this.statistics.find((s) => s.id === id);
    // A browser without popovers has the same facts on the Details page.
    if (statistic && !stripPopUp('statisticStrip', statisticKeyHtml(statistic), `${statistic.title}: key and notes`, anchor)) this.app.openMapDetails(id);
  }
}
