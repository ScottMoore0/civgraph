/**
 * The Statistics section's cards: one a subject, opened on its place, year and area
 * (views/statistic-choices.mjs), with one button that shows it on the map. `c` is the catalogue
 * controller (index.js). The map's legend asks here for the same choices (legendChoices) and
 * changes them the same way (changeStatistic).
 */
import { startingStatistic, statisticChoices, statisticChoicesHtml, statisticsToRemove } from '../views/statistic-choices.mjs';
import dataService from '../data-service.js';
import { icon } from './icons.js';
import { openMenu } from './menu.js';
import { esc, SCOPE_SHORT } from './util.js';

/** @typedef {import('./index.js').CatalogueNext} CatalogueNext */
/** @typedef {import('./catalogue-types.d.ts').CatalogueRow} CatalogueRow */
/** @typedef {import('../views/statistic-choices.mjs').StatisticItem} StatisticItem */
/** @typedef {import('../views/statistic-choices.mjs').StatisticArea} StatisticArea */

/** Whether a row is a card. @param {CatalogueRow | undefined} s */
export const isCard = (s) => Boolean(s?.members[0]?.at);
/** @param {CatalogueRow} s */
const itemsOf = (s) => /** @type {StatisticItem[]} a card's members each have their place */ (s.members);
/** @param {CatalogueNext} c @param {CatalogueRow} s @returns {StatisticArea[]} */
const areasOf = (c, s) => c.subjectById?.get(s.subject)?.areas || [];
/** @param {CatalogueNext} c @param {string | undefined} id */
const cardOf = (c, id) => { const s = c.seriesById?.get(String(c.seriesOfMap?.get(String(id)))); return s && isCard(s) ? s : null; };

/** The statistics on the map, oldest first. @param {CatalogueNext} c */
export const statisticsOnMap = (c) => c.loadedIds().filter((id) => c.rec(id).kind === 'statistic');

/**
 * The statistic a card is set to: the one chosen or linked to, the one on the map, the one a search
 * named ("catholic 1911"), else the newest by county or council in the place last chosen.
 * @param {CatalogueNext} c @param {CatalogueRow} s
 */
export function chosenStatistic(c, s) {
  const items = itemsOf(s);
  const picked = items.find((m) => m.id === c.selected.get(s.id)) || items.find((m) => c.isLoaded(m.id));
  if (picked) return picked.id;
  // A search with a year in it.
  const hits = new Set(/\d{4}/.test(c.query) ? c.hitFor(s)?.members || [] : []);
  const named = hits.size && hits.size < items.length ? items.filter((m) => hits.has(m.id)) : items;
  return String(startingStatistic(named, areasOf(c, s), c.statisticPlace)?.id);
}

/** @param {CatalogueNext} c @param {CatalogueRow} s */
const choicesOf = (c, s, id = chosenStatistic(c, s)) => statisticChoices(itemsOf(s), areasOf(c, s), id);

/** @param {CatalogueNext} c @param {CatalogueRow} s */
export function cardHtml(c, s) {
  const open = c.expanded.has(s.id);
  const places = (s.scopes || [String(s.scope || '')]).map((x) => SCOPE_SHORT[x] || x).join(', ');
  return `<li class="cn-row cn-card${open ? ' cn-row--open' : ''}" data-cn-series="${esc(s.id)}" style="--c:${s.color}">
    <span class="cn-row__stripe" aria-hidden="true"></span>
    <button type="button" class="cn-row__title cn-card__title" data-cn-expand="${esc(s.id)}" aria-expanded="${open}" aria-controls="cn-panel-${esc(s.id)}"><span class="cn-row__text"><span class="cn-row__name">${esc(s.name)}</span><span class="cn-row__meta">${esc(places)}<span class="cn-card__on"> · On the map</span></span></span>${icon('chevron-down', 'cn-icon cn-row__chev')}</button>
    ${open ? `<div class="cn-panel cn-card__panel" id="cn-panel-${esc(s.id)}" data-cn-panel="${esc(s.id)}">${cardPanelHtml(c, s)}</div>` : ''}
  </li>`;
}

/** An opened card: its choices, one line about them and its buttons. @param {CatalogueNext} c @param {CatalogueRow} s */
export function cardPanelHtml(c, s) {
  const choices = choicesOf(c, s);
  if (!choices) return '';
  return `${statisticChoicesHtml(choices, s.name)}
    <p class="cn-card__note">${esc([choices.official, choices.note].filter(Boolean).join('. '))}</p>
    <div class="cn-card__acts" data-cn-card-acts="${esc(s.id)}">${cardActsHtml(c, s, choices.id)}</div>`;
}

/** @param {CatalogueNext} c @param {CatalogueRow} s @param {string} id */
function cardActsHtml(c, s, id) {
  const on = c.isLoaded(id);
  const compare = !on && statisticsOnMap(c).length > 0;
  /** @param {string} act @param {string} cls @param {string} glyph @param {string} text @param {string} [more] */
  const button = (act, cls, glyph, text, more = '') => `<button type="button" class="cn-btn ${cls}" data-cn-act="${act}" data-map="${esc(id)}" data-series="${esc(s.id)}"${more}>${icon(glyph)}<span>${text}</span></button>`;
  return (on ? button('statistic-remove', '', 'x', 'Remove from map') : button('statistic-show', 'cn-btn--primary', 'map', 'Show on map'))
    + (compare ? button('statistic-compare', '', 'columns', 'Compare') : '')
    + button('statistic-more', '', 'ellipsis', 'More', ' aria-haspopup="menu" aria-expanded="false"');
}

/** The buttons of the open cards follow the map; the focus stays where it was. @param {CatalogueNext} c */
export function syncCards(c) {
  for (const acts of /** @type {NodeListOf<HTMLElement>} */ (c.root.querySelectorAll('[data-cn-card-acts]'))) {
    const s = c.seriesById.get(String(acts.dataset['cnCardActs']));
    if (!s) continue;
    const html = cardActsHtml(c, s, chosenStatistic(c, s));
    if (acts.dataset['html'] === html) continue;
    const held = acts.contains(document.activeElement);
    acts.innerHTML = html;
    acts.dataset['html'] = html;
    if (held) acts.querySelector('button')?.focus({ preventScroll: true });
  }
}

/** The subjects most asked for, above the headings. @param {CatalogueNext} c */
export function picksHtml(c) {
  // In the order of the headings.
  const order = (/** @type {CatalogueRow} */ s) => c.subjectById.get(s.subject)?.series.indexOf(s.id) ?? 0;
  const picks = c.data.series.filter((s) => s.pick).sort((a, b) => order(a) - order(b));
  if (c.query || !picks.length) return '';
  return `<div class="cn-picks" role="group" aria-label="Quick picks">${picks.map((s) => `<button type="button" class="cn-chip" data-cn-goto="${esc(s.id)}"><span class="cn-chip__label">${esc(s.pick)}</span></button>`).join('')}</div>`;
}

/**
 * Put a statistic on the map in place of those it replaces (statisticsToRemove). The view is kept.
 * @param {CatalogueNext} c @param {string} id @param {{ from?: string, compare?: boolean }} [how]
 */
export async function showStatistic(c, id, how = {}) {
  if (c.busy.has(id)) return;
  const onMap = statisticsOnMap(c);
  const replace = statisticsToRemove(onMap, id, how);
  const kept = onMap.filter((x) => x !== id && !replace.includes(x));
  // A comparison follows the statistic that changed; any other ends it.
  const pair = c.compare;
  const follows = Boolean(pair && how.from && kept.length && [pair.a, pair.b].includes(how.from));
  if (pair && !follows && replace.some((x) => x === pair.a || x === pair.b)) c.endCompare();
  c.busy.add(id);
  try {
    if (c.isLoaded(id)) for (const x of replace) await c.ui.onMapUnload?.(x);
    else await c.ui.onMapLoad?.(id, { replace });
    const other = kept.at(-1);
    if (other && (how.compare || follows)) c.compareLoaded(other, id);
  } catch {
    // The app has said what went wrong, with a Retry, and put back what was there.
  } finally {
    c.busy.delete(id);
    c.syncState();
  }
}

/**
 * Another place, year or area: the card is set to it, and the map too if the card's statistic is on it.
 * @param {CatalogueNext} c @param {string} id @param {string} from
 */
export async function changeStatistic(c, id, from) {
  const s = cardOf(c, id);
  const at = s && itemsOf(s).find((m) => m.id === id)?.at;
  if (!s || !at || id === from) return;
  c.statisticPlace = at[0];
  c.selected.set(s.id, id);
  const held = /** @type {HTMLElement | null} */ (document.activeElement)?.dataset?.['statisticChoice'];
  const inCard = c.root?.contains(document.activeElement);
  if (c.expanded.has(s.id)) c.rerenderPanel(s.id, held && inCard ? `[data-statistic-choice="${held}"]` : undefined);
  c.replaceRoute();
  if (c.isLoaded(from)) await showStatistic(c, id, { from });
}

/** A card's other actions. @param {CatalogueNext} c @param {HTMLElement} anchor @param {string} id */
export async function openMore(c, anchor, id) {
  await dataService.ensureStatistics(id);
  const s = cardOf(c, id);
  openMenu(anchor, [
    { label: 'Details', icon: 'info', onSelect: () => c.details(id) },
    { label: 'Copy link', icon: 'link', onSelect: () => { c.copyLink(id, anchor); } },
    { label: 'Cite', icon: 'quote', onSelect: () => { c.cite(id, s || undefined, anchor); } },
    { separator: true },
    { heading: 'Download' },
    ...c.downloadsFor(id),
  ], { label: s?.name || 'More' });
}

/**
 * What the legend shows for a statistic on the map: the same choices.
 * @param {CatalogueNext} c @param {string} id
 */
export function legendChoices(c, id) {
  const s = cardOf(c, id);
  const choices = s && choicesOf(c, s, id);
  return choices ? { choices, name: s.name } : null;
}
