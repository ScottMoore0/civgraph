/**
 * The Statistics section's rows: one a subject, with the one button that puts it on the map. Its
 * place, year and area are chosen in the strip under the map (views/statistic-strip.mjs), which asks
 * here for them (stripCard), for its menu (openStripMenu), and to change them (changeStatistic).
 * `c` is the catalogue controller (index.js).
 */
import { startingStatistic, statisticChoices, statisticsToRemove } from '../views/statistic-choices.mjs';
import dataService from '../data-service.js';
import { icon } from './icons.js';
import { openMenu } from './menu.js';
import { esc, inkOn, SCOPE_SHORT, shortProvider, span } from './util.js';

/** @typedef {import('./index.js').CatalogueNext} CatalogueNext */
/** @typedef {import('./catalogue-types.d.ts').CatalogueRow} CatalogueRow */
/** @typedef {import('../views/statistic-choices.mjs').StatisticItem} StatisticItem */
/** @typedef {import('../views/statistic-choices.mjs').StatisticArea} StatisticArea */

/** Whether a row is a subject of statistics. @param {CatalogueRow | undefined} s */
export const isCard = (s) => Boolean(s?.members[0]?.at);
/** @param {CatalogueRow} s */
const itemsOf = (s) => /** @type {StatisticItem[]} a subject's members each have their place */ (s.members);
/** @param {CatalogueNext} c @param {CatalogueRow} s @returns {StatisticArea[]} */
const areasOf = (c, s) => c.subjectById?.get(s.subject)?.areas || [];
/** @param {CatalogueNext} c @param {string | undefined} id */
const cardOf = (c, id) => { const s = c.seriesById?.get(String(c.seriesOfMap?.get(String(id)))); return s && isCard(s) ? s : null; };

/** The statistics on the map, oldest first. @param {CatalogueNext} c */
export const statisticsOnMap = (c) => c.loadedIds().filter((id) => c.rec(id).kind === 'statistic');

/**
 * The statistic a row's button acts on: the one on the map, the one a link opened, the one a search
 * named by its year ("catholic 1911"), else the newest by county or council in the place last chosen.
 * @param {CatalogueNext} c @param {CatalogueRow} s
 */
export function chosenStatistic(c, s) {
  const named = items(c, s);
  const linked = named.find((m) => m.id === c.selected.get(s.id));
  return itemsOf(s).find((m) => c.isLoaded(m.id))?.id || linked?.id || String(startingStatistic(named, areasOf(c, s), c.statisticPlace)?.id);
}

/**
 * A subject's statistics, or those a search found: one with a year in it ("catholic 1911"), or one
 * that names some of its measures only ("presbyterian" under Religion).
 * @param {CatalogueNext} c @param {CatalogueRow} s
 */
function items(c, s) {
  const hits = new Set(c.query ? c.hitFor(s)?.members || [] : []);
  const measures = new Set(itemsOf(s).filter((m) => hits.has(m.id)).map((m) => m.measure ?? 0));
  const part = /\d{4}/.test(c.query) || (measures.size > 0 && measures.size < (s.measures?.length || 1));
  return part && hits.size && hits.size < s.members.length ? itemsOf(s).filter((m) => hits.has(m.id)) : itemsOf(s);
}

/**
 * The statistic an old link to one of a statistic's measures opens on (catalogue.json `formerly`):
 * the one that measure starts on, in the place last chosen. '' for a row it did not join.
 * @param {CatalogueNext} c @param {CatalogueRow} s @param {string} old the old row's id
 */
export function formerStatistic(c, s, old) {
  const measure = s.formerly?.[old];
  if (measure === undefined || !isCard(s)) return '';
  return String(startingStatistic(itemsOf(s).filter((m) => (m.measure ?? 0) === measure), areasOf(c, s), c.statisticPlace)?.id || '');
}

/** A statistic drawn: the link that chose it has done its work. @param {CatalogueNext} c @param {string} id */
export function drawn(c, id) {
  const s = cardOf(c, id);
  if (s) c.selected.delete(s.id);
}

/** What a row's button draws, as its attributes. @param {CatalogueNext} c @param {CatalogueRow} s */
function target(c, s) {
  const id = chosenStatistic(c, s);
  const label = s.members.find((m) => m.id === id)?.label || '';
  // Said on the row only when a link or a search chose it.
  const asked = !c.isLoaded(id) && id !== startingStatistic(itemsOf(s), areasOf(c, s), c.statisticPlace)?.id;
  return { id, name: `${s.name}, ${label}: on the map`, asked: asked ? label : '' };
}

/** The subject's name under its heading: "Catholic" under Religion. A search has no headings to lean on. @param {CatalogueNext} c @param {CatalogueRow} s */
function nameUnderHeading(c, s) {
  const heading = `${c.themeOf(s)?.name}: `;
  if (c.query || !s.name.startsWith(heading)) return s.name;
  const rest = s.name.slice(heading.length);
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/**
 * A statistic's row, drawn as a map's is in Boundaries, Places and Historic (Phelim Birch, 16 Dec
 * 2026): thumbnail, name, its places and years, its publishers, and the same buttons. What it
 * measures is chosen in the strip under the map, not listed here.
 * @param {CatalogueNext} c @param {CatalogueRow} s
 * @param {(id: string) => string} tools a map's own buttons (view-maps.js mapToolsHtml); Zoom is in the row's menu
 */
export function cardHtml(c, s, tools) {
  const { id, name, asked } = target(c, s);
  const places = (s.scopes || [String(s.scope || '')]).map((x) => SCOPE_SHORT[x] || x).join(', ');
  const short = nameUnderHeading(c, s);
  const dot = '<span class="cn-row__dot" aria-hidden="true">·</span>';
  const meta = [places, span(s.years)].filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join(dot);
  const credit = [s.provider || []].flat().map(shortProvider).join(', ');
  return `<li class="cn-row cn-stat" data-cn-series="${esc(s.id)}" style="--c:${s.color};--on:${inkOn(String(s.color))}">
    <span class="cn-row__stripe" aria-hidden="true"></span>
    <span class="cn-row__thumb">${c.thumb(s.thumb)}</span>
    <div class="cn-row__title cn-row__title--static"><span class="cn-row__text"><span class="cn-row__name"${short === s.name ? '' : ` title="${esc(s.name)}"`}>${short === s.name ? '' : `<span class="visually-hidden">${esc(s.name.slice(0, -short.length))}</span>`}${esc(short)}</span><span class="cn-row__facts"><span class="cn-row__meta">${meta}</span><span class="cn-row__credit">${esc(credit)}</span></span><span class="cn-row__asked" data-cn-asked>${esc(asked)}</span></span></div>
    <span class="cn-row__end" role="group" aria-label="${esc(s.name)}: actions"><button type="button" class="cn-add" data-cn-toggle="${esc(id)}" data-series="${esc(s.id)}" aria-pressed="${String(c.isLoaded(id))}" aria-label="${esc(name)}">${icon('plus', 'cn-icon cn-when-off')}${icon('check', 'cn-icon cn-when-on')}<span class="cn-when-off">Add</span><span class="cn-when-on">On map</span></button>${tools(id)}<button type="button" class="cn-iconbtn" data-cn-act="statistic-more" data-map="${esc(id)}" aria-haspopup="menu" aria-expanded="false" aria-label="More for ${esc(s.name)}" title="More">${icon('ellipsis')}</button></span>
  </li>`;
}

/** The rows and quick picks follow the map and the place last chosen. @param {CatalogueNext} c */
export function syncCards(c) {
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (c.root.querySelectorAll('.cn-stat .cn-add, .cn-picks .cn-chip'))) {
    const s = c.seriesById.get(String(button.dataset['series']));
    if (!s || button.getAttribute('aria-busy')) continue;
    const { id, name, asked } = target(c, s);
    if (button.dataset['cnToggle'] === id && button.getAttribute('aria-label') === name) continue;
    button.dataset['cnToggle'] = id;
    button.setAttribute('aria-label', name);
    const row = button.closest('.cn-stat');
    if (!row) continue;
    for (const tool of /** @type {NodeListOf<HTMLElement>} */ (row.querySelectorAll('[data-map]'))) tool.dataset['map'] = id;
    /** @type {HTMLElement} */ (row.querySelector('[data-cn-asked]')).textContent = asked;
  }
}

/** The subjects most asked for, above the headings: one tap puts each on the map. @param {CatalogueNext} c */
export function picksHtml(c) {
  // In the order of the headings.
  const order = (/** @type {CatalogueRow} */ s) => c.subjectById.get(s.subject)?.series.indexOf(s.id) ?? 0;
  const picks = c.data.series.filter((s) => s.pick).sort((a, b) => order(a) - order(b));
  if (c.query || !picks.length) return '';
  return `<div class="cn-picks" role="group" aria-label="Quick picks">${picks.map((s) => {
    const { id, name } = target(c, s);
    return `<button type="button" class="cn-chip" data-cn-toggle="${esc(id)}" data-series="${esc(s.id)}" aria-pressed="${String(c.isLoaded(id))}" aria-label="${esc(name)}" style="--c:${s.color};--on:${inkOn(String(s.color))}">${icon('check', 'cn-icon cn-chip__check')}<span class="cn-chip__label">${esc(s.pick)}</span></button>`;
  }).join('')}</div>`;
}

/**
 * Put a statistic on the map in place of those it replaces (statisticsToRemove). The view is kept.
 * @param {CatalogueNext} c @param {string} id @param {{ from?: string, compare?: boolean }} [how]
 */
async function showStatistic(c, id, how = {}) {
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
    drawn(c, id);
    const other = kept.at(-1);
    // Another may have taken its place while it was being drawn.
    if (other && c.isLoaded(id) && (how.compare || follows)) c.compareLoaded(other, id);
  } catch {
    // The app has said what went wrong, with a Retry, and put back what was there.
  } finally {
    c.busy.delete(id);
    c.syncState();
  }
}

/**
 * Another place, year or area for a statistic on the map. The next one added starts in its place.
 * @param {CatalogueNext} c @param {string} id @param {string} from
 */
export async function changeStatistic(c, id, from) {
  const s = cardOf(c, id);
  const at = s && itemsOf(s).find((m) => m.id === id)?.at;
  if (!at) return;
  // A choice made while a statistic is on its way to the map, or the one chosen is still leaving
  // it, waits its turn: the last choice made is the one drawn.
  const turn = (c.statisticTurns.get(from) || 0) + 1;
  c.statisticTurns.set(from, turn);
  while ([...c.busy].some((x) => cardOf(c, x) && !c.isLoaded(x))) await new Promise((resolve) => { setTimeout(resolve, 40); });
  if (c.statisticTurns.get(from) !== turn || (id === from && c.isLoaded(id))) return;
  c.statisticPlace = at[0];
  // Chosen before the strip was drawn for the last choice: it takes the place of that one.
  const last = c.isLoaded(from) ? from : statisticsOnMap(c).findLast((x) => cardOf(c, x) === s);
  await showStatistic(c, id, { from: last || from });
}

/** A statistic's link and citation, in both menus. @param {CatalogueNext} c @param {HTMLElement} anchor @param {string} id @param {CatalogueRow | null} s @returns {import('./menu.js').MenuItem[]} */
const linkAndCite = (c, anchor, id, s) => [
  { label: 'Copy link', icon: 'link', onSelect: () => { c.copyLink(id, anchor); } },
  { label: 'Cite', icon: 'quote', onSelect: () => { c.cite(id, s || undefined, anchor); } },
];

/** A row's actions beyond its buttons. @param {CatalogueNext} c @param {HTMLElement} anchor @param {string} id */
export async function openMore(c, anchor, id) {
  await dataService.ensureStatistics(id);
  const s = cardOf(c, id);
  const compare = !c.isLoaded(id) && statisticsOnMap(c).length > 0;
  openMenu(anchor, [
    ...(compare ? [{ label: 'Compare with the one on the map', icon: 'columns', onSelect: () => { showStatistic(c, id, { compare: true }); } }] : []),
    ...(c.boundsOf(id) ? [{ label: 'Zoom to', icon: 'maximize', onSelect: () => { c.zoom(id); } }] : []),
    ...linkAndCite(c, anchor, id, s),
  ], { label: s?.name || 'More' });
}

/** What the strip itself does for its menu; fold where it can be folded. @typedef {{ key: () => void, catalogue: () => void, fold?: (() => void) | null }} StripActions */

/** The strip's menu for a statistic on the map. @param {CatalogueNext} c @param {HTMLElement} anchor @param {string} id @param {StripActions} strip */
export async function openStripMenu(c, anchor, id, strip) {
  await dataService.ensureStatistics(id);
  const s = cardOf(c, id);
  const choices = s && statisticChoices(itemsOf(s), areasOf(c, s), id, s.measures);
  const others = choices ? [...choices.measures, ...choices.years, ...choices.places].filter((o) => o.id && o.id !== id) : [];
  /** @type {import('./menu.js').MenuItem[]} */
  const compare = [
    { heading: `Compare ${s?.name || ''} with` },
    ...others.map((o) => ({ label: o.label, icon: 'columns', onSelect: () => { showStatistic(c, o.id, { compare: true }); } })),
    { label: 'Another subject', icon: 'info', onSelect: () => { c.go('statistics'); strip.catalogue(); } },
  ];
  openMenu(anchor, [
    { label: 'Key and notes', icon: 'info', onSelect: strip.key },
    ...(statisticsOnMap(c).length < 2 ? [{ label: 'Compare', icon: 'columns', onSelect: () => openMenu(anchor, compare, { label: 'Compare with' }) }] : []),
    { label: 'Remove from map', icon: 'x', onSelect: () => { c.toggleMap(id); } },
    ...(strip.fold ? [{ label: 'Fold to the colours', icon: 'chevron-down', onSelect: strip.fold }] : []),
    { separator: true },
    { label: 'Details', icon: 'info', onSelect: () => c.details(id) },
    ...linkAndCite(c, anchor, id, s),
    { separator: true },
    { heading: 'Download' },
    ...c.downloadsFor(id),
  ], { label: s?.name || 'More' });
}

/**
 * Two statistics' names side by side in as few words as tell them apart: their subjects, measures,
 * years, places or areas, the first that differs. Null for other maps.
 * @param {CatalogueNext} c @param {string} a @param {string} b @returns {[string, string] | null}
 */
export function shortPair(c, a, b) {
  const [x, y] = [a, b].map((id) => {
    const card = stripCard(c, id);
    return card && [card.name, card.choices.measure, ...[card.choices.years, card.choices.places, card.choices.areas].map((options) => { const o = options.find((option) => option.id === id); return o?.short || o?.label || ''; })];
  });
  const at = x && y ? x.findIndex((word, i) => word !== y[i]) : -1;
  return x && y && at >= 0 ? [x[at] || '', y[at] || ''] : null;
}

/**
 * What the strip shows for a statistic: its subject, its choices, its publishers' short names, and
 * whether it is the one behind in a comparison.
 * @param {CatalogueNext} c @param {string} id
 */
export function stripCard(c, id) {
  const s = cardOf(c, id);
  const choices = s && statisticChoices(itemsOf(s), areasOf(c, s), id, s.measures);
  if (!choices) return null;
  const pair = c.compare;
  return { choices, name: s.name, credit: [dataService.getStatistic(id)?.provider || []].flat().map(shortProvider).join(', '), behind: Boolean(pair && id === (pair.value >= 50 ? pair.a : pair.b)) };
}
