/**
 * A statistic's choices: the place, year and area its figures are shown for, drawn in the strip
 * under the map (statistic-strip.mjs). Pure.
 *
 * A card (a topic of a series' row) holds one statistic for each combination that exists. Every option
 * carries the id of the statistic it leads to: the combination asked for, or the nearest one there
 * is, so no choice has an empty result. A card that joins several measures (Religion: Catholic,
 * Presbyterian ...) has a fourth choice, the measure; a place without the measure shown leads to
 * that place's first measure, in the card's order.
 *
 * A measure is the figures of one category, the most common of all of them, or an average (SHOWS): the
 * Show choice goes from one to another, for the place, year and area shown, and offers only what there
 * is for them. A card whose question another card answers too (Religion, Religious Community
 * Background) names each one's "Most common", and neither is taken for the reader.
 */
import { escapeHtml } from '../../../core/src/html.js';
import { jurisdictions } from '../../../registries/src/browser/jurisdiction-names.mjs';

/** A statistic's place (index into PLACES), year or years, area type (index into the areas), whether it is a change, and its one short note. @typedef {[place: number, when: string, area: number, change: number, note?: string]} StatisticAt */
/** A statistic of a card, and which of the card's measures it is (0 when the card has one). @typedef {{ id: string, at: StatisticAt, measure?: number }} StatisticItem */
/** An area type: its plain name, its official name and its size, 1 for counties and councils and more for smaller areas. @typedef {[name: string, official: string, size: number]} StatisticArea */
/** One option of a choice: an empty id is a choice the card does not have. @typedef {{ id: string, label: string, short?: string, change?: boolean }} ChoiceOption */
/** @typedef {{ id: string, shows: ChoiceOption[], places: ChoiceOption[], years: ChoiceOption[], areas: ChoiceOption[], measures: ChoiceOption[], measure: string, note: string, official: string }} StatisticChoices */
/** A card's statistics with what each of its measures shows: another that answers the same question. @typedef {{ name: string, items: StatisticItem[], shows: number[], measures?: string[] }} StatisticVersion */

/** What a measure shows: the figures of one category; the category most are in; an average. */
export const SHOWS = Object.freeze(['One category', 'Most common', 'Average']);

/** The places, in the jurisdictions registry's order. */
export const PLACES = Object.freeze(jurisdictions.map((j) => j.choice));
/** The places as the strip shows them; the menu gives them in full. */
const PLACES_SHORT = jurisdictions.map((j) => j.filter);

/** @param {string} when "2021", "2016–2022" */
const endYear = (when) => Number(when.slice(-4));
/** @param {StatisticItem} item */
const measureOf = (item) => item.measure ?? 0;

/** The least of a list by a list of numbers for each, the first of equals. @template T @param {T[]} list @param {(item: T) => number[]} cost @returns {T | undefined} */
function least(list, cost) {
  /** @type {{ item: T, c: number[] } | undefined} */
  let best;
  for (const item of list) {
    const c = cost(item);
    const i = best ? c.findIndex((n, k) => n !== best?.c[k]) : 0;
    if (!best || (i >= 0 && Number(c[i]) < Number(best.c[i]))) best = { item, c };
  }
  return best?.item;
}

/**
 * The statistic nearest to the one asked for. The place holds, if the card has it; then the measure,
 * else the first the card lists there; then a figure or a change, as asked; then the year; then the
 * area type, or the one nearest to it in size. With `first` 'measure' (a change of measure), the
 * measure holds before the place.
 * @param {StatisticItem[]} items @param {StatisticArea[]} areas @param {{ place: number, when: string, change: number, area: number, measure?: number }} want
 * @param {'place' | 'measure'} [first] @param {number[]} [shows] what each measure shows: another place keeps it, if it can
 */
export function nearestStatistic(items, areas, want, first = 'place', shows = []) {
  const size = areas[want.area]?.[2] ?? 1;
  const measure = want.measure ?? 0;
  return least(items, (item) => {
    const [place, when, area, change] = item.at;
    const places = Number(place !== want.place);
    const measures = Number(measureOf(item) !== measure);
    const show = Number((shows[measureOf(item)] ?? 0) !== (shows[measure] ?? 0));
    return [
    ...(first === 'measure' ? [measures, places] : [places, show, measures]),
    measureOf(item),
    Number(change !== want.change),
    Number(when !== want.when),
    Math.abs(endYear(when) - endYear(want.when)),
    -endYear(when),
    Number(area !== want.area),
    Math.abs((areas[area]?.[2] ?? 9) - size),
    areas[area]?.[2] ?? 9,
    ];
  });
}

/**
 * What a card opens on: its first measure there is, the newest figures by county or council (or the
 * nearest size it has), in the place last chosen if it has it.
 * @param {StatisticItem[]} items @param {StatisticArea[]} areas @param {number | null} [place]
 */
export function startingStatistic(items, areas, place = null) {
  const size = (/** @type {number} */ area) => areas[area]?.[2] ?? 9;
  return least(items, (item) => {
    const [p, when, area, change] = item.at;
    return [Number(place !== null && p !== place), p, measureOf(item), change, Math.abs(size(area) - 1), -endYear(when), when.length, area];
  });
}

/**
 * The choices as the card shows them with one of its statistics chosen. `measures` names the card's
 * measures (none for a card of one): those of the place shown first, then those only found elsewhere,
 * each labelled with its place, a choice of which changes the place too.
 * @param {StatisticItem[]} items @param {StatisticArea[]} areas @param {string} id
 * @param {string[]} [measures] the card's measures, in its order
 * @param {{ shows?: number[], name?: string, versions?: StatisticVersion[] }} [modes] what each measure shows (none: one category), the card's name, and the cards that answer its question too
 * @returns {StatisticChoices | null}
 */
export function statisticChoices(items, areas, id, measures = [], { shows = [], name: card = '', versions = [] } = {}) {
  const chosen = items.find((item) => item.id === id);
  if (!chosen) return null;
  const [place, when, area, change, note = ''] = chosen.at;
  const measure = measureOf(chosen);
  const want = { place, when, change, area, measure };
  const here = items.filter((item) => item.at[0] === place && measureOf(item) === measure);
  const places = PLACES.map((label, p) => {
    const to = p === place ? chosen : items.some((item) => item.at[0] === p) ? nearestStatistic(items, areas, { ...want, place: p }, 'place', shows) : undefined;
    // A place without this measure leads to another, and says which.
    const other = to && measureOf(to) !== measure ? measures[measureOf(to)] : '';
    return { label: other ? `${label}: ${other}` : label, short: String(PLACES_SHORT[p]), id: to ? to.id : '' };
  });
  const there = new Set(items.filter((item) => item.at[0] === place).map(measureOf));
  const elsewhere = (/** @type {number} */ m) => items.filter((item) => measureOf(item) === m).map((item) => item.at[0]).sort((a, b) => a - b)[0] ?? place;
  const show = shows[measure] ?? 0;
  const alike = measures.map((label, m) => ({ m, label, here: there.has(m) })).filter((o) => (shows[o.m] ?? 0) === show);
  const options = alike.length > 1 ? alike.filter((o) => o.here || items.some((item) => measureOf(item) === o.m)) : [];
  const measureOptions = [...options.filter((o) => o.here), ...options.filter((o) => !o.here)].map((o) => ({
    label: o.here ? o.label : `${o.label} (${PLACES_SHORT[elsewhere(o.m)]})`,
    short: o.label,
    change: !o.here,
    id: o.m === measure ? id : String(nearestStatistic(items, areas, { ...want, measure: o.m }, 'measure')?.id),
  }));
  const years = [...new Map(here.map((item) => [`${item.at[3]} ${item.at[1]}`, item.at])).values()]
    .sort((a, b) => a[3] - b[3] || endYear(b[1]) - endYear(a[1]) || b[1].localeCompare(a[1]))
    .map((at) => ({
      label: at[3] ? `Change ${at[1]}` : at[1],
      change: Boolean(at[3]),
      id: at[1] === when && at[3] === change ? id : String(nearestStatistic(here, areas, { ...want, when: at[1], change: at[3] })?.id),
    }));
  const now = here.filter((item) => item.at[1] === when && item.at[3] === change).sort((a, b) => a.at[2] - b.at[2]);
  const name = (/** @type {StatisticItem} */ item) => areas[item.at[2]]?.[0] || '';
  // Two measures of one area type (a deprivation rank and its tenths) are told apart by their notes.
  const same = (/** @type {StatisticItem} */ item) => now.filter((x) => name(x) === name(item)).length > 1 && item.at[4];
  return {
    id, shows: showOptions(chosen, { name: card, items, shows, measures }, versions), places, years, note, measures: measureOptions, measure: measures[measure] || '',
    areas: now.map((item) => ({ id: item.id, label: same(item) ? `${name(item)} (${item.at[4]})` : name(item) })),
    official: areas[area]?.[1] || '',
  };
}

/**
 * What the Show menu offers for the statistic shown: each kind of figure its card, or one that
 * answers the same question, has for the same place, year and area. None where there is only one,
 * unless the reader has to be told what it is: the most common category, or an average in a card of other figures.
 * @param {StatisticItem} chosen @param {StatisticVersion} own its card @param {StatisticVersion[]} versions
 * @returns {ChoiceOption[]}
 */
function showOptions(chosen, own, versions) {
  const same = (/** @type {StatisticItem} */ item) => [0, 1, 2, 3].every((i) => item.at[i] === chosen.at[i]);
  const showOf = (/** @type {StatisticVersion} */ { shows }, /** @type {StatisticItem} */ item) => shows[measureOf(item)] ?? 0;
  // One category is the card's own; a card of nothing but the most common has its version's.
  const single = own.items.some((item) => showOf(own, item) === 0) ? [own] : versions;
  const options = SHOWS.flatMap((label, show) => (show ? [own, ...versions] : single).flatMap((card) => {
    const there = card.items.filter((item) => same(item) && showOf(card, item) === show);
    // Two official groupings in one card, and an average beside another card's: each by its own name.
    if (show && (there.length > 1 || (show === 2 && versions.length))) return there.map((item) => { const name = card.measures?.[measureOf(item)] || card.name; return { id: item.id, label: name.startsWith(label) ? name : `${label}: ${name}`, short: label }; });
    const item = card === own && there.includes(chosen) ? chosen : least(there, (x) => [measureOf(x)]);
    return item ? [{ id: item.id, label: show && versions.length ? `${label}: ${card.name}` : label, short: label }] : [];
  }));
  const kind = showOf(own, chosen);
  return options.length > 1 || kind === 1 || (kind === 2 && own.items.some((item) => showOf(own, item) !== 2)) ? options : [];
}

/**
 * The stops of the time slider for a statistic: the years of its figures in its place, oldest first,
 * each leading where its Year menu does (statisticChoices). Null for a change, or a subject with
 * fewer than two years there.
 * @param {StatisticChoices | null | undefined} c
 * @returns {{ id: string, years: { id: string, label: string, year: number }[], index: number } | null}
 */
export function statisticYears(c) {
  const now = c?.years.find((y) => y.id === c.id);
  if (!c || !now || now.change) return null;
  const years = c.years.filter((y) => !y.change && y.id).map((y) => ({ id: y.id, label: y.label, year: endYear(y.label) }))
    .sort((a, b) => a.year - b.year || a.label.localeCompare(b.label));
  return years.length < 2 ? null : { id: c.id, years, index: years.findIndex((y) => y.id === c.id) };
}

/**
 * The statistics to take off the map when one is put on it. Show replaces every other; a change of
 * place, year or area replaces the one it was made from; Compare keeps the last one shown.
 * @param {string[]} loaded the statistics on the map, oldest first
 * @param {string} id @param {{ from?: string, compare?: boolean }} [how]
 */
export function statisticsToRemove(loaded, id, { from = '', compare = false } = {}) {
  const others = loaded.filter((x) => x !== id);
  if (from && others.includes(from)) return [from];
  return compare ? others.slice(0, -1) : others;
}

/** @param {unknown} value */
const esc = (value) => escapeHtml(String(value ?? ''));

/**
 * The options of each choice's menu, as markup: the measures (those found only in another place under
 * their own heading), the places, the years and the areas. The strip and a series' opened row draw
 * their menus from it.
 * @param {StatisticChoices} c
 * @returns {{ show: string, measure: string, place: string, year: string, area: string }}
 */
export function choiceOptionsHtml(c) {
  /** @param {ChoiceOption} o */
  const option = (o) => `<option value="${esc(o.id)}"${o.id === c.id ? ' selected' : ''}${o.id ? '' : ' disabled'}>${esc(o.label)}</option>`;
  /** @param {ChoiceOption[]} list @param {string} heading */
  const grouped = (list, heading) => {
    const apart = list.filter((o) => o.change);
    return list.filter((o) => !o.change).map(option).join('') + (apart.length ? `<optgroup label="${heading}">${apart.map(option).join('')}</optgroup>` : '');
  };
  return { show: c.shows.map(option).join(''), measure: grouped(c.measures, 'In other places'), place: c.places.map(option).join(''), year: grouped(c.years, 'Change between years'), area: c.areas.map(option).join('') };
}

/**
 * The three choices, each a menu whose options are statistics, and before them the measure where the
 * topic has more than one. The menu lies unseen over its short text, so the text can be small without
 * an iPhone zooming the page to the menu.
 * @param {StatisticChoices} c @param {string} name the topic, for a screen reader
 */
export function statisticChoicesHtml(c, name) {
  const options = choiceOptionsHtml(c);
  /** @param {keyof typeof options} kind @param {string} label @param {ChoiceOption[]} list */
  const choice = (kind, label, list) => {
    const now = list.find((o) => o.id === c.id);
    return `<span class="stat-choices__choice"><select data-statistic-choice="${kind}" data-from="${esc(c.id)}" aria-label="${label}">${options[kind]}</select><span class="stat-choices__text" aria-hidden="true">${esc(now?.short || now?.label.replace(/, about .*/, '').replace('–', '⁠–⁠'))}</span></span>`;
  };
  const measures = c.measures.length > 0;
  return `<div class="stat-choices" role="group" aria-label="${esc(name)}: ${measures ? 'measure, ' : ''}place, year and area">${c.shows.length ? choice('show', 'Show', c.shows) : ''}${measures ? choice('measure', 'Measure', c.measures) : ''}${choice('place', 'Place', c.places)}${choice('year', 'Year', c.years)}${choice('area', 'Area', c.areas)}</div>`;
}
