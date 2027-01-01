/**
 * The Statistics section's rows: one a series (Population), drawn as every map row is (view-maps.js),
 * with its topics (Age, Sex ...) as its chips and in its "Details for" menu (Phelim Birch, 21 Dec
 * 2026). This file holds which statistic a topic's chip and the opened row stand for, and the menus of
 * its measure, place, year and area. The strip under the map (views/statistic-strip.mjs) shows one
 * topic, and asks here for its choices (stripCard), its menu (openStripMenu), and to change them
 * (changeStatistic). `c` is the catalogue controller (index.js).
 */
import { jurisdictions } from '../../../registries/src/browser/jurisdiction-names.mjs';
import { choiceOptionsHtml, startingStatistic, statisticChoices, statisticsToRemove } from '../views/statistic-choices.mjs';
import dataService from '../data-service.js';
import { icon } from './icons.js';
import { openMenu } from './menu.js';
import { statisticName, topicMeasures, topicOf, topicShows } from './row-model.mjs';
import { chipContrastBoost, esc, inkOn, shortProvider } from './util.js';

/** @typedef {import('./index.js').CatalogueNext} CatalogueNext */
/** @typedef {import('./catalogue-types.d.ts').CatalogueRow} CatalogueRow */
/** @typedef {import('./catalogue-types.d.ts').CatalogueTopic} CatalogueTopic */
/** @typedef {import('./search.js').SearchHit} SearchHit */
/** @typedef {import('../views/statistic-choices.mjs').StatisticItem} StatisticItem */
/** @typedef {import('../views/statistic-choices.mjs').StatisticArea} StatisticArea */

/** Whether a row is a series of statistics. @param {CatalogueRow | undefined} s @returns {s is CatalogueRow & { topics: [CatalogueTopic, ...CatalogueTopic[]] }} */
export const isCard = (s) => Boolean(s?.topics);
/** @param {CatalogueNext} c @param {CatalogueRow} s @returns {StatisticArea[]} */
const areasOf = (c, s) => c.subjectById?.get(s.subject)?.areas || [];
/** @param {CatalogueNext} c @param {string | undefined} id */
const cardOf = (c, id) => { const s = c.seriesById?.get(String(c.seriesOfMap?.get(String(id)))); return s && isCard(s) ? s : null; };
/** @param {CatalogueRow} s @param {string} id */
const memberOf = (s, id) => s.members.find((m) => m.id === id);
/** @param {CatalogueRow} s @param {string} id */
const topicOfMap = (s, id) => { const m = memberOf(s, id); return m && topicOf(s, m); };

/** Each topic's statistics, worked out once: a series can hold hundreds. @type {WeakMap<CatalogueTopic, StatisticItem[]>} */
const itemsByTopic = new WeakMap();

/** A topic's statistics, their measures counted within the topic. @param {CatalogueRow} s @param {CatalogueTopic} t */
function itemsOf(s, t) {
  let items = itemsByTopic.get(t);
  if (!items) {
    items = s.members.filter((m) => topicOf(s, m) === t).map((m) => ({ id: m.id, at: /** @type {StatisticItem['at']} each statistic has its place */ (m.at), measure: (m.measure ?? 0) - t.from }));
    itemsByTopic.set(t, items);
  }
  return items;
}

/** A topic's statistics and what each of its measures shows. @param {CatalogueRow} s @param {CatalogueTopic} t @returns {import('../views/statistic-choices.mjs').StatisticVersion} */
const versionOf = (s, t) => ({ name: t.name, items: itemsOf(s, t), shows: topicShows(s, t) });

/** The choices of a topic with one of its statistics chosen. @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueTopic} topic @param {string} id */
const choicesOf = (c, s, topic, id) => statisticChoices(itemsOf(s, topic), areasOf(c, s), id, topicMeasures(s, topic), {
  ...versionOf(s, topic), versions: (s.topics || []).filter((t) => topic.versions?.includes(t.id)).map((t) => versionOf(s, t)),
});

/** The statistics on the map, oldest first. @param {CatalogueNext} c */
export const statisticsOnMap = (c) => c.loadedIds().filter((id) => c.rec(id).kind === 'statistic');

/** What a topic opens on: the newest by county or council in the place last chosen. @param {CatalogueNext} c @param {CatalogueRow} s @param {StatisticItem[]} items */
const startOf = (c, s, items) => String(startingStatistic(items, areasOf(c, s), c.statisticPlace)?.id || '');

/** Whether a search found this topic. @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueTopic} t */
const found = (c, s, t) => Boolean(c.hitFor(s)?.topics?.includes(t.id));

/**
 * A topic's statistics, or those a search named: by a year in it ("catholic 1911"), or by some of its
 * measures only ("presbyterian" under Religion).
 * @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueTopic} t
 */
function named(c, s, t) {
  const all = itemsOf(s, t);
  const ids = new Set(found(c, s, t) ? c.hitFor(s)?.members : []);
  const hits = all.filter((m) => ids.has(m.id));
  const measures = new Set(hits.map((m) => m.measure));
  return hits.length && (/\d{4}/.test(c.query) || measures.size < topicMeasures(s, t).length) ? hits : all;
}

/**
 * The statistic a topic's chip puts on the map: the one of it that is there (which the chip takes
 * off), the one the opened row shows, one a search named, else the one the topic opens on.
 * @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueTopic} t
 */
function topicStatistic(c, s, t) {
  const items = itemsOf(s, t);
  const linked = c.selected.get(s.id);
  return (items.find((m) => c.isLoaded(m.id)) || items.find((m) => m.id === linked))?.id || startOf(c, s, named(c, s, t));
}

/**
 * The statistic an opened series shows: the one chosen in it or by a link, the one on the map, the
 * best a search found, else its first topic's.
 * @param {CatalogueNext} c @param {CatalogueRow} s
 */
export function chosenStatistic(c, s) {
  const linked = c.selected.get(s.id);
  if (linked && memberOf(s, linked)) return linked;
  const on = c.loadedIds().findLast((id) => memberOf(s, id));
  const best = c.hitFor(s)?.topics?.[0];
  return on || topicStatistic(c, s, /** @type {CatalogueTopic} a series has a topic */ (s.topics?.find((t) => t.id === best) || s.topics?.[0]));
}

/**
 * The statistic an old link opens on: that of a topic which had a row of its own, or of a row that is
 * now one of a topic's measures (catalogue.json `formerly`), in the place last chosen. A link that
 * redirected to one of those rows before (seriesRedirects) opens where that one does. '' for any other.
 * @param {CatalogueNext} c @param {CatalogueRow} s @param {string} old the old row's id
 */
export function formerStatistic(c, s, old) {
  const redirects = c.data.seriesRedirects || {};
  const seen = new Set();
  for (let id = /** @type {string | undefined} */ (old); id && !seen.has(id); id = redirects[id]) {
    seen.add(id);
    const measure = s.formerly?.[id];
    const topic = measure === undefined ? s.topics?.find((t) => t.id === id) : topicOf(s, { id, label: '', measure });
    if (topic) return startOf(c, s, itemsOf(s, topic).filter((m) => measure === undefined || m.measure === measure - topic.from));
  }
  return '';
}

/** A statistic drawn: the link or menu that chose it has done its work. @param {CatalogueNext} c @param {string} id */
export function drawn(c, id) {
  const s = cardOf(c, id);
  if (s) c.selected.delete(s.id);
}

/** A place chosen in an opened series: the next topic opened, or added, starts in it. @param {CatalogueNext} c @param {string} id the statistic that place led to */
export function choosePlace(c, id) {
  const s = cardOf(c, id);
  const at = s && memberOf(s, id)?.at;
  if (at) c.statisticPlace = at[0];
}

/** Whether the filters (Where, Years) leave any of a topic's statistics. @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueTopic} t */
const passes = (c, s, t) => itemsOf(s, t).some((m) => (!c.filters.scope || jurisdictions[m.at[0]]?.name === c.filters.scope) && c.editionInYears(m.id));
/** How many of a series' topics the filters leave. @param {CatalogueNext} c @param {CatalogueRow} s */
export const topicsLeft = (c, s) => (s.topics || []).filter((t) => passes(c, s, t)).length;

/** What a chip draws. @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueTopic} t */
function target(c, s, t) {
  const id = topicStatistic(c, s, t);
  return { id, name: `${statisticName(s, memberOf(s, id))}: on the map` };
}

/** @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueTopic} t @param {string} [state] */
function chipHtml(c, s, t, state = '') {
  const { id, name } = target(c, s, t);
  const boost = chipContrastBoost(s.color);
  return `<button type="button" class="cn-chip${state}" data-cn-toggle="${esc(id)}" data-series="${esc(s.id)}" data-topic="${esc(t.id)}"${boost ? ` data-cn-boost="${boost}"` : ''} aria-pressed="${String(c.isLoaded(id))}" aria-label="${esc(name)}" style="--c:${s.color};--on:${inkOn(String(s.color))}"><span class="cn-chip__dot" aria-hidden="true"></span>${icon('check', 'cn-icon cn-chip__check')}<span class="cn-chip__label">${esc(t.name)}</span></button>`;
}

/**
 * A series' chips: its topics, each putting its statistic on the map in one click, those a search
 * found first, then those the filters leave.
 * @param {CatalogueNext} c @param {CatalogueRow} s
 */
export function topicChipsHtml(c, s) {
  const topics = s.topics || [];
  const some = topics.some((t) => !found(c, s, t));
  const list = topics.map((t) => ({ t, hit: some && found(c, s, t), out: !passes(c, s, t) }));
  return list.sort((a, b) => Number(b.hit) - Number(a.hit) || Number(a.out) - Number(b.out))
    .map((x) => chipHtml(c, s, x.t, `${x.hit ? ' cn-chip--hit' : ''}${x.out ? ' cn-chip--out' : ''}`)).join('');
}

/** The statistic a search named by more than its topic ("catholic 1911"), said on the row; '' when it named none. @param {CatalogueNext} c @param {CatalogueRow} s */
export function askedLabel(c, s) {
  const topic = s.topics?.find((t) => t.id === c.hitFor(s)?.topics?.[0]);
  const id = topic ? topicStatistic(c, s, topic) : '';
  return topic && id !== startOf(c, s, itemsOf(s, topic)) ? statisticName(s, memberOf(s, id)) : '';
}

/**
 * What an opened series shows (view-maps.js): the chosen statistic, its topic, the lines of the
 * "Details for" menu (each leading to where that topic opens), and the menus of its measure, place,
 * year and area.
 * @param {CatalogueNext} c @param {CatalogueRow} s
 */
export function panelOf(c, s) {
  const id = chosenStatistic(c, s);
  const topic = /** @type {CatalogueTopic} a statistic is in a topic */ (topicOfMap(s, id));
  const list = (s.topics || []).map((t) => ({ id: t === topic ? id : startOf(c, s, itemsOf(s, t)), label: t.name }));
  return { id, topic, list, menus: choiceMenusHtml(c, s, topic, id) };
}

/** @param {CatalogueNext} c @param {CatalogueRow} s @param {CatalogueTopic} topic @param {string} id */
function choiceMenusHtml(c, s, topic, id) {
  const choices = choicesOf(c, s, topic, id);
  if (!choices) return '';
  const options = choiceOptionsHtml(choices);
  /** @param {keyof typeof options} kind @param {string} label */
  const menu = (kind, label) => `<label class="cn-choice"><span class="cn-label">${label}</span><select class="cn-picker__select" data-cn-pick-edition="${esc(s.id)}" data-cn-choice="${kind}">${options[kind]}</select></label>`;
  const measures = choices.measures.length > 0;
  return `<div class="cn-choices" role="group" aria-label="${esc(topic.name)}: ${measures ? 'measure, ' : ''}place, year and area">${choices.shows.length ? menu('show', 'Show') : ''}${measures ? menu('measure', 'Measure') : ''}${menu('place', 'Place')}${menu('year', 'Year')}${menu('area', 'Area')}</div>`;
}

/** The rows, their opened panels and the quick picks follow the map and the place last chosen. @param {CatalogueNext} c */
export function syncCards(c) {
  for (const shown of /** @type {NodeListOf<HTMLElement>} */ (c.root.querySelectorAll('[data-statistic]'))) {
    const s = cardOf(c, shown.dataset['statistic']);
    if (!s) continue;
    // A statistic taken off the map stays the one its opened series shows.
    const wasOn = shown.querySelector('.cn-add[aria-pressed="true"]');
    if (wasOn && !c.selected.has(s.id) && !s.members.some((m) => c.isLoaded(m.id))) c.selected.set(s.id, String(shown.dataset['statistic']));
    if (shown.dataset['statistic'] !== chosenStatistic(c, s)) c.rerenderPanel(s.id);
  }
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (c.root.querySelectorAll('.cn-chip[data-topic]'))) {
    const s = c.seriesById.get(String(button.dataset['series']));
    const t = s?.topics?.find((x) => x.id === button.dataset['topic']);
    if (!s || !t || button.getAttribute('aria-busy')) continue;
    const { id, name } = target(c, s, t);
    if (button.dataset['cnToggle'] === id) continue;
    button.dataset['cnToggle'] = id;
    button.setAttribute('aria-label', name);
  }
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
  const at = s?.members.find((m) => m.id === id)?.at;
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

/** The chosen statistic's actions beyond its buttons, in an opened series. @param {CatalogueNext} c @param {HTMLElement} anchor @param {string} id */
export async function openMore(c, anchor, id) {
  await dataService.ensureStatistics(id);
  const s = cardOf(c, id);
  const compare = !c.isLoaded(id) && statisticsOnMap(c).length > 0;
  openMenu(anchor, [
    ...(compare ? [{ label: 'Compare with the one on the map', icon: 'columns', onSelect: () => { showStatistic(c, id, { compare: true }); } }] : []),
    ...linkAndCite(c, anchor, id, s),
  ], { label: (s && topicOfMap(s, id)?.name) || 'More' });
}

/** What the strip itself does for its menu; `show` where it has no room for the Show menu, fold where it can be folded. @typedef {{ key: () => void, catalogue: () => void, show?: boolean, fold?: (() => void) | null }} StripActions */

/** The strip's menu for a statistic on the map. @param {CatalogueNext} c @param {HTMLElement} anchor @param {string} id @param {StripActions} strip */
export async function openStripMenu(c, anchor, id, strip) {
  await dataService.ensureStatistics(id);
  const s = cardOf(c, id);
  const topic = s && topicOfMap(s, id);
  const choices = topic && choicesOf(c, s, topic, id);
  const others = choices ? [...choices.shows, ...choices.measures, ...choices.years, ...choices.places].filter((o) => o.id && o.id !== id) : [];
  /** @type {import('./menu.js').MenuItem[]} */
  const compare = [
    { heading: `Compare ${topic?.name || ''} with` },
    ...others.map((o) => ({ label: o.label, icon: 'columns', onSelect: () => { showStatistic(c, o.id, { compare: true }); } })),
    { label: 'Another subject', icon: 'info', onSelect: () => { c.go('statistics'); strip.catalogue(); } },
  ];
  openMenu(anchor, [
    { label: 'Key and notes', icon: 'info', onSelect: strip.key },
    ...(strip.show && choices ? [{ heading: 'Show' }, ...choices.shows.filter((o) => o.id && o.id !== id).map((o) => ({ label: o.label, icon: 'layers', onSelect: () => { changeStatistic(c, o.id, id); } })), { separator: true }] : []),
    ...(statisticsOnMap(c).length < 2 ? [{ label: 'Compare', icon: 'columns', onSelect: () => openMenu(anchor, compare, { label: 'Compare with' }) }] : []),
    { label: 'Remove from map', icon: 'x', onSelect: () => { c.toggleMap(id); } },
    ...(strip.fold ? [{ label: 'Fold to the colours', icon: 'chevron-down', onSelect: strip.fold }] : []),
    { separator: true },
    { label: 'Details', icon: 'info', onSelect: () => c.details(id) },
    ...linkAndCite(c, anchor, id, s),
    { separator: true },
    { heading: 'Download' },
    ...c.downloadsFor(id),
  ], { label: topic?.name || 'More' });
}

/**
 * Two statistics' names side by side in as few words as tell them apart: their topics, measures,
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
 * What the strip shows for a statistic: its topic, its choices, its publishers' short names, and
 * whether it is the one behind in a comparison.
 * @param {CatalogueNext} c @param {string} id
 */
export function stripCard(c, id) {
  const s = cardOf(c, id);
  const topic = s && topicOfMap(s, id);
  const choices = topic && choicesOf(c, s, topic, id);
  if (!choices) return null;
  const pair = c.compare;
  return { choices, name: topic.name, credit: [dataService.getStatistic(id)?.provider || []].flat().map(shortProvider).join(', '), behind: Boolean(pair && id === (pair.value >= 50 ? pair.a : pair.b)) };
}
