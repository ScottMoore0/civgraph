/**
 * The statistic strip under the map (markup: views/statistic-strip.mjs; owner, 8 Dec 2026): drawn,
 * measured and listened to here. Loaded, with its styles, when the first statistic is put on the map
 * (legend.js), so a map without one pays nothing for it.
 */
import uiController from '../ui-controller.js';
import { statisticKeyHtml, statisticStripHtml } from '../views/statistic-strip.mjs';

/** @typedef {import('../views/statistic-strip.mjs').CensusLegend} CensusLegend */

// The strip width at which it has one line.
const ONE_LINE = 780;

// The strip is a party strip (test2.css .test2-party-strip) laid out by its own width, not the
// window's: two lines, or one where the map is wide. --statistic-strip-height, its measured height,
// is left room for by the results pane (test2.css, election-pane.js).
const STYLES = `
.pane--map > .test2-statistic-strip { display: block; container: statistic-strip / inline-size; min-height: 0; padding: 0; }
.test2-statistic-strip__item { position: relative; display: grid; grid-template-columns: minmax(64px, 1fr) auto auto; align-items: center; column-gap: 6px; padding: 0 4px 3px 8px; }
.test2-statistic-strip__item + .test2-statistic-strip__item { border-top: 1px solid var(--border); }
.test2-statistic-strip__name,
.test2-statistic-strip__more { display: inline-flex; align-items: center; min-width: 0; min-height: 30px; margin: 0; padding: 0; border: 0; border-radius: var(--radius-sm); background: none; color: inherit; font: inherit; cursor: pointer; }
.test2-statistic-strip__name { flex-wrap: wrap; align-content: center; column-gap: 6px; font-size: 12px; line-height: 1.1; text-align: start; }
.test2-statistic-strip__subject { display: -webkit-box; overflow: hidden; font-weight: 700; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; }
.test2-statistic-strip__flag { text-decoration: underline; text-underline-offset: 2px; }
.test2-statistic-strip__more { justify-content: center; width: 30px; }
.test2-statistic-strip__name:hover .test2-statistic-strip__subject { text-decoration: underline; }
.test2-statistic-strip__more:hover { background: var(--surface-raised); }
.test2-statistic-strip button:focus-visible,
.test2-statistic-strip__scale:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.stat-choices { display: flex; gap: 4px; min-width: 0; }
.stat-choices__choice { position: relative; display: inline-flex; flex: none; align-items: center; min-height: 28px; }
/* The menu itself, over its text. */
.stat-choices__choice select { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; font-size: 16px; cursor: pointer; }
.stat-choices__text { display: inline-flex; align-items: center; gap: 4px; min-height: 26px; max-width: 150px; padding: 1px 6px; border: 1px solid var(--border-input); border-radius: var(--radius-sm); background: var(--surface-raised); font-size: 12.5px; line-height: 1.05; }
.stat-choices__text::after { flex: none; border: 4px solid transparent; border-top-color: currentColor; border-bottom: 0; content: ""; }
.stat-choices__choice select:hover + .stat-choices__text { border-color: var(--focus-ring); }
.stat-choices__choice select:focus-visible + .stat-choices__text { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.test2-statistic-strip__key { display: flex; grid-column: 1 / -1; align-items: center; gap: 8px; min-width: 0; padding-right: 4px; }
.test2-statistic-strip__scale { display: flex; flex: 1 1 auto; align-items: flex-start; gap: 10px; min-width: 0; overflow-x: auto; overflow-y: hidden; overscroll-behavior-x: contain; scrollbar-width: none; }
.test2-statistic-strip__bar { display: flex; flex: 1 0 auto; max-width: 560px; margin: 0; padding: 0; list-style: none; }
/* Each colour is wide enough for a limit at its joins. */
.test2-statistic-strip__bar li { position: relative; flex: 1 0 calc(var(--limit) * 6.3px + 6px); height: 25px; border-top: 10px solid var(--c); }
.test2-statistic-strip__limit,
.test2-statistic-strip__value { position: absolute; top: 0; left: 0; padding-top: 2px; font-size: 11px; font-variant-numeric: tabular-nums; line-height: 12px; white-space: nowrap; transform: translateX(-50%); }
.test2-statistic-strip__value { left: 50%; }
/* The tick at the join; a change's zero is heavier, through the bar. */
.test2-statistic-strip__limit::before { position: absolute; top: -3px; left: 50%; width: 1px; height: 5px; background: currentColor; content: ""; }
.test2-statistic-strip__limit--zero { font-weight: 800; }
.test2-statistic-strip__limit--zero::before { top: -10px; width: 2px; height: 12px; margin-left: -1px; }
.test2-statistic-strip__none { display: inline-flex; flex: none; align-items: center; gap: 4px; min-height: 25px; font-size: 12px; }
.test2-statistic-strip__none i { width: 14px; height: 10px; border: 1px solid; }
.test2-statistic-strip__unit,
.test2-statistic-strip__credit { flex: none; font-size: 12px; }
/* Gives way to the colours first. */
.test2-statistic-strip__credit { flex: 0 1000 auto; min-width: 0; max-width: 25%; overflow: hidden; color: var(--text-muted); text-overflow: ellipsis; white-space: nowrap; }
.test2-statistic-strip__unfold { position: absolute; inset: 0; border: 0; background: none; cursor: pointer; }
@media (max-width: 768px), (pointer: coarse) {
  .test2-statistic-strip__name,
  .stat-choices__choice { min-height: 44px; }
  .test2-statistic-strip__more { width: 44px; min-height: 44px; }
  .stat-choices__text { box-sizing: border-box; min-width: 44px; min-height: 32px; }
}
@container statistic-strip (max-width: ${ONE_LINE - 1}px) {
  /* Two lines show the one in front: the other's key would be taken for it. */
  .test2-statistic-strip__item[data-behind] { display: none; }
  .stat-choices__text { max-width: 96px; }
  /* Beside an election: the subject and its colours, opened by a tap. */
  .test2-statistic-strip__item:has(> .test2-statistic-strip__unfold) {
    grid-template-columns: minmax(0, 1fr);
    min-height: 44px;
    padding-block: 2px;
    & > .stat-choices,
    & > .test2-statistic-strip__more { display: none; }
    & > .test2-statistic-strip__name { min-height: 0; }
    & .test2-statistic-strip__subject { -webkit-line-clamp: 1; line-clamp: 1; }
  }
}
@container statistic-strip (min-width: 560px) {
  .stat-choices__text { max-width: 180px; }
}
@container statistic-strip (max-width: 359px) {
  .test2-statistic-strip__item { column-gap: 4px; padding-right: 0; }
  .stat-choices { gap: 2px; }
  .test2-statistic-strip__none { width: min-content; font-size: 11px; line-height: 12px; }
  .test2-statistic-strip__none i { flex: none; }
  .stat-choices__text { gap: 3px; max-width: 84px; padding-inline: 4px; font-size: 12px; }
}
@container statistic-strip (min-width: ${ONE_LINE}px) {
  .test2-statistic-strip__item { grid-template-columns: minmax(90px, max-content) auto minmax(0, 1fr) auto; column-gap: 10px; min-height: 40px; padding-block: 2px; }
  .test2-statistic-strip__name { max-width: 210px; }
  .test2-statistic-strip__key { grid-column: 3; grid-row: 1; }
  .test2-statistic-strip__more { grid-column: 4; }
  .test2-statistic-strip__unfold { display: none; }
}
/* Its key and notes, over the map above the strip (the top layer: nothing clips it). */
.test2-statistic-key { position: fixed; inset: auto auto 0 0; box-sizing: border-box; width: min(300px, calc(100vw - 16px)); max-height: 60vh; margin: 0; padding: 10px 12px; overflow-y: auto; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); box-shadow: var(--shadow-md); color: var(--text); font-size: 13px; line-height: 1.35; }
.test2-statistic-key__name { margin: 0 0 4px; font-size: 14px; }
.test2-statistic-key p { margin: 4px 0; }
`;

export class StatisticStrip {
  /** @param {import('./map-app').MapApp} app */
  constructor(app) {
    this.app = app;
    /** Opened beside an election, where a narrow strip starts as its colours. */
    this.open = false;
    this.cardsAsked = false;
    /** What the strip shows. @type {CensusLegend[]} */
    this.statistics = [];
    const style = document.createElement('style');
    style.textContent = STYLES;
    document.head.appendChild(style);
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
    let strip = document.getElementById('statisticStrip');
    if (!statistics.length) {
      this.open = false;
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
      strip = this.makeStrip();
      parent.insertBefore(strip, document.getElementById('electionPartyStrip') || (timeline && timeline.parentElement === parent ? timeline : null));
    }
    const html = statisticStripHtml(statistics, { folded: election && !this.open });
    this.statistics = statistics;
    if (strip.dataset['html'] === html) return;
    // A choice made by keyboard keeps the focus while the statistic it chose is drawn.
    const active = /** @type {HTMLElement | null} */ (strip.contains(document.activeElement) ? document.activeElement : null);
    const subject = /** @type {HTMLElement | null | undefined} */ (active?.closest('[data-subject]'))?.dataset['subject'];
    const held = active?.dataset['statisticChoice'] ? `[data-statistic-choice="${active.dataset['statisticChoice']}"]` : active?.hasAttribute('data-statistic-more') ? '[data-statistic-more]' : '[data-statistic-key]';
    strip.innerHTML = html;
    strip.dataset['html'] = html;
    if (active) {
      const items = /** @type {HTMLElement[]} */ ([...strip.children]);
      /** @type {HTMLElement | null | undefined} */ ((items.find((item) => item.dataset['subject'] === subject) || items[0])?.querySelector(held))?.focus({ preventScroll: true });
    }
  }

  /** The strip's element, with what its buttons and menus do. */
  makeStrip() {
    const strip = document.createElement('section');
    strip.id = 'statisticStrip';
    strip.className = 'test2-party-strip test2-statistic-strip';
    strip.setAttribute('aria-label', 'Statistics key');
    strip.addEventListener('change', (event) => {
      const choice = /** @type {HTMLSelectElement | null} */ (/** @type {Element} */ (event.target).closest('[data-statistic-choice]'));
      if (choice) uiController.changeStatistic?.(choice.value, String(choice.dataset['from']));
    });
    strip.addEventListener('click', (event) => {
      const button = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest('button'));
      if (!button) return;
      const { statisticKey, statisticMore, statisticUnfold } = button.dataset;
      if (statisticUnfold !== undefined) this.fold(false);
      if (statisticMore) uiController.openStatisticMenu?.(button, statisticMore, {
        key: () => this.openKey(statisticMore, button),
        catalogue: () => this.app.revealCatalogueOnPhone(),
        // Beside an election only, and only where the strip has two lines.
        fold: this.open && strip.offsetWidth < ONE_LINE ? () => this.fold(true) : null,
      });
      if (statisticKey) this.openKey(statisticKey, button);
    });
    // Its height follows its width and what it says; the map and the results pane follow it.
    let height = 0;
    new ResizeObserver(() => {
      const now = strip.offsetHeight;
      if (!strip.isConnected || now === height) return;
      height = now;
      document.body.style.setProperty('--statistic-strip-height', `${now}px`);
      this.app.mapController?.invalidateSize?.();
      /** @type {{ reclampElectionPaneHeight?: () => void }} */ (/** @type {unknown} */ (this.app)).reclampElectionPaneHeight?.();
    }).observe(strip);
    return strip;
  }

  /** Beside an election, a narrow strip is its colours until opened. @param {boolean} folded */
  fold(folded) {
    this.open = !folded;
    this.update();
    /** @type {HTMLElement | null} */ (document.querySelector(folded ? '#statisticStrip [data-statistic-unfold]' : '#statisticStrip [data-statistic-choice]'))?.focus({ preventScroll: true });
  }

  /** A statistic's exact ranges and notes, over the map. @param {string} id @param {HTMLElement} [anchor] */
  openKey(id, anchor) {
    const strip = document.getElementById('statisticStrip');
    const statistic = this.statistics.find((s) => s.id === id);
    if (!strip || !statistic) return;
    const key = document.createElement('div');
    // A browser without popovers has the same facts on the Details page.
    if (!key.showPopover) { this.app.openMapDetails(id); return; }
    key.className = 'test2-statistic-key';
    key.popover = 'auto';
    key.tabIndex = -1;
    key.setAttribute('role', 'dialog');
    key.setAttribute('aria-label', `${statistic.title}: key and notes`);
    key.innerHTML = statisticKeyHtml(statistic);
    const at = strip.getBoundingClientRect();
    key.style.left = `${at.left + 8}px`;
    key.style.bottom = `${window.innerHeight - at.top + 6}px`;
    key.addEventListener('toggle', (event) => {
      if (/** @type {ToggleEvent} */ (event).newState !== 'closed') return;
      if (key.contains(document.activeElement) || document.activeElement === document.body) (anchor?.isConnected ? anchor : /** @type {HTMLElement | null} */ (strip.querySelector('[data-statistic-key]')))?.focus({ preventScroll: true });
      key.remove();
    });
    document.body.appendChild(key);
    key.showPopover();
    key.focus({ preventScroll: true });
  }
}
