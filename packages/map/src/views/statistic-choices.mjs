/**
 * A statistic's choices: the place, year and area its figures are shown for. The catalogue's card
 * and the map's legend both draw them (statisticChoicesHtml). Pure.
 *
 * A card (a catalogue row) holds one statistic for each combination that exists. Every option
 * carries the id of the statistic it leads to: the combination asked for, or the nearest one there
 * is, so no choice has an empty result.
 */
import { escapeHtml } from '../../../core/src/html.js';

/** A statistic's place (index into PLACES), year or years, area type (index into the areas), whether it is a change, and its one short note. @typedef {[place: number, when: string, area: number, change: number, note?: string]} StatisticAt */
/** @typedef {{ id: string, at: StatisticAt }} StatisticItem */
/** An area type: its plain name, its official name and its size, 1 for counties and councils and more for smaller areas. @typedef {[name: string, official: string, size: number]} StatisticArea */
/** One option of a choice: an empty id is a choice the card does not have. @typedef {{ id: string, label: string, change?: boolean }} ChoiceOption */
/** @typedef {{ id: string, places: ChoiceOption[], years: ChoiceOption[], areas: ChoiceOption[], note: string, official: string }} StatisticChoices */

export const PLACES = Object.freeze(['Northern Ireland', 'Republic of Ireland', 'All Ireland']);

/** @param {string} when "2021", "2016–2022" */
const endYear = (when) => Number(when.slice(-4));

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
 * The statistic nearest to the one asked for. The place holds, if the card has it; then a figure or
 * a change, as asked; then the year; then the area type, or the one nearest to it in size.
 * @param {StatisticItem[]} items @param {StatisticArea[]} areas @param {{ place: number, when: string, change: number, area: number }} want
 */
export function nearestStatistic(items, areas, want) {
  const size = areas[want.area]?.[2] ?? 1;
  return least(items, ({ at: [place, when, area, change] }) => [
    Number(place !== want.place),
    Number(change !== want.change),
    Number(when !== want.when),
    Math.abs(endYear(when) - endYear(want.when)),
    -endYear(when),
    Number(area !== want.area),
    Math.abs((areas[area]?.[2] ?? 9) - size),
    areas[area]?.[2] ?? 9,
  ]);
}

/**
 * What a card opens on: the newest figures by county or council (or the nearest size it has), in
 * the place last chosen if it has it.
 * @param {StatisticItem[]} items @param {StatisticArea[]} areas @param {number | null} [place]
 */
export function startingStatistic(items, areas, place = null) {
  const size = (/** @type {number} */ area) => areas[area]?.[2] ?? 9;
  return least(items, ({ at: [p, when, area, change] }) => [
    Number(place !== null && p !== place), p, change, Math.abs(size(area) - 1), -endYear(when), when.length, area,
  ]);
}

/**
 * The choices as the card shows them with one of its statistics chosen.
 * @param {StatisticItem[]} items @param {StatisticArea[]} areas @param {string} id
 * @returns {StatisticChoices | null}
 */
export function statisticChoices(items, areas, id) {
  const chosen = items.find((item) => item.id === id);
  if (!chosen) return null;
  const [place, when, area, change, note = ''] = chosen.at;
  const want = { place, when, change, area };
  const here = items.filter((item) => item.at[0] === place);
  const places = PLACES.map((label, p) => ({
    label,
    id: p === place ? id : items.some((item) => item.at[0] === p) ? String(nearestStatistic(items, areas, { ...want, place: p })?.id) : '',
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
    id, places, years, note,
    areas: now.map((item) => ({ id: item.id, label: same(item) ? `${name(item)} (${item.at[4]})` : name(item) })),
    official: areas[area]?.[1] || '',
  };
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

/** "Northern Ireland, 2021, council". @param {StatisticChoices} c */
export function choiceSummary(c) {
  const of = (/** @type {ChoiceOption[]} */ list) => list.find((o) => o.id === c.id)?.label || '';
  return [of(c.places), of(c.years), of(c.areas)].filter(Boolean).join(' · ');
}

/**
 * The three choices, each a menu whose options are statistics.
 * @param {StatisticChoices} c @param {string} name the subject, for a screen reader
 */
export function statisticChoicesHtml(c, name) {
  /** @param {ChoiceOption} o */
  const option = (o) => `<option value="${esc(o.id)}"${o.id === c.id ? ' selected' : ''}${o.id ? '' : ' disabled'}>${esc(o.label)}</option>`;
  /** @param {string} kind @param {string} label @param {string} options */
  const choice = (kind, label, options) => `<label class="stat-choices__row"><span class="stat-choices__label">${label}</span><select class="stat-choices__select" data-statistic-choice="${kind}" data-from="${esc(c.id)}">${options}</select></label>`;
  const changes = c.years.filter((y) => y.change);
  const years = c.years.filter((y) => !y.change).map(option).join('') + (changes.length ? `<optgroup label="Change between years">${changes.map(option).join('')}</optgroup>` : '');
  return `<div class="stat-choices" role="group" aria-label="${esc(name)}">
    ${choice('place', 'Place', c.places.map(option).join(''))}
    ${choice('year', 'Year', years)}
    ${choice('area', 'Area', c.areas.map(option).join(''))}
  </div>`;
}
