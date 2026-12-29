/**
 * The statistic strip: the key of the statistics on the map, in a row under it, beside the party
 * strip (party-strip-view.mjs) and in its look (owner, 8 Dec 2026). One line where the map is wide
 * enough, two where it is not (test2.css, by the strip's own width): the subject, its place, year
 * and area choices (statistic-choices.mjs), its classes as one bar with their limits at the joins,
 * the unit and the publisher. The exact ranges are each colour's title, in a list for a screen
 * reader and in the key (statisticKeyHtml), which the subject's name opens.
 *
 * Pure: the app's updateStatisticStrip (app/legend.js) gathers the model and writes the markup.
 */
import { escapeHtml } from '../../../core/src/html.js';
import { MAP_COLOURS } from './colours.mjs';
import { statisticChoicesHtml } from './statistic-choices.mjs';
import { statisticNoteFactsHtml } from './statistic-notes.mjs';

/**
 * A class of a statistic: its colour, its exact range, how many areas are in it, and the limit it
 * starts at as the bar writes it ('' for the first; none for a scale of names or tenths).
 * @typedef {{ colour: string, label: string, count: number, from?: string | undefined }} KeyClass
 */
/**
 * A statistic on the map, keyed by its classes (the map controller's getCensusOverlayLegend).
 * @typedef {object} CensusLegend
 * @property {string} id
 * @property {string} name its full name
 * @property {string} title its short name: topic and year
 * @property {string} [unit] what its figures count ("%", "people", "per 1,000")
 * @property {string} [credit] who published it
 * @property {string[]} [notes] what a reader needs to know not to misread it
 * @property {import('./statistic-notes.mjs').StatisticNoteFacts} [noteFacts] the same as fields and a table
 * @property {boolean} [estimate]
 * @property {KeyClass[]} classes
 * @property {number} [areaCount]
 * @property {boolean} [noFigure] some areas have no figure, and are outlined, not shaded
 * @property {{ choices: import('./statistic-choices.mjs').StatisticChoices, name: string } | null} [card] its
 *   subject and its place, year and area, once the catalogue has loaded
 * @property {MostCommonKey} [mostCommon] a "Most common" map: keyed by its categories, not by classes
 * @property {boolean} [behind] the one behind in a comparison: left out where the strip has two lines
 */

/**
 * The key of a "Most common" map (packages/map/src/most-common.mjs): the categories in front
 * somewhere, the shades of their shares, and the areas of ties and near ties.
 * @typedef {{ categories: { colour: string, label: string, name: string, count: number }[], shades: { colour: string, label: string, from: string }[], ties: number, nearTies: number, nearTie: number }} MostCommonKey
 */

/** @param {unknown} value */
const esc = (value) => escapeHtml(String(value ?? ''));
const DOTS = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';

/** @param {CensusLegend} stat */
const subjectOf = (stat) => stat.card?.name || stat.title;

/**
 * The short word that warns of a figure not to be taken at its face: an estimate, a new question,
 * the ages asked; "Note" for what else the choice says it counts; '' for none.
 * @param {CensusLegend} stat
 */
export function statisticFlag(stat) {
  const note = stat.card?.choices.note || '';
  const words = [
    /\baged \d[^;,]*/i.exec(note)?.[0] || '',
    /new question/i.test(note) ? 'New question' : '',
    stat.estimate || /\bestimate$/i.test(note) ? 'Estimate' : '',
  ].filter(Boolean);
  return words.map((word, i) => (i ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1))).join(', ') || (note ? 'Note' : '');
}

/**
 * The limits as the bar writes them: long ones in thousands ("50k", "1.5m"), so every colour fits a
 * phone's width; as they are if any would lose a digit. The key has them in full.
 * @param {KeyClass[]} classes
 * @returns {KeyClass[]}
 */
export function shortLimits(classes) {
  if (Math.max(...classes.map((cls) => cls.from?.length || 0)) < 6) return classes;
  const short = classes.map((cls) => {
    const [, sign = '', digits = ''] = /^([+−-]?[£€]?)(\d[\d,]*)$/.exec(cls.from || '') || [];
    const n = Number(digits.replace(/,/g, ''));
    if (!cls.from || n < 1000) return cls;
    const [size, letter] = n >= 1e6 ? [1e6, 'm'] : [1000, 'k'];
    return { ...cls, from: Number.isInteger((n / size) * 100) ? `${sign}${n / size}${letter}` : '' };
  });
  return short.some((cls, i) => !cls.from && classes[i]?.from) ? classes : short;
}

/** @param {number} n */
const areas = (n) => `${n} ${n === 1 ? 'area' : 'areas'}`;
/** @param {CensusLegend} stat */
const noFigureHtml = ({ noFigure }) => (noFigure ? `<span class="test2-statistic-strip__none"><i style="border-color:${MAP_COLOURS.legendLine}" aria-hidden="true"></i>No figure</span>` : '');

/** Stripes of two colours, as the map draws a tie (equal) or a near tie (the second thin). @param {string} a @param {string} b @param {number} thin the second's part of a stripe */
const stripes = (a, b, thin) => `repeating-linear-gradient(135deg,${a} 0 ${6 - thin}px,${b} ${6 - thin}px 6px)`;
/** The two marks of a "Most common" map, in the colours of its first two categories. @param {MostCommonKey} key @returns {{ label: string, count: number, background: string }[]} */
function marksOf({ categories, ties, nearTies, nearTie }) {
  const [a, b = { colour: 'transparent' }] = categories.map((c) => ({ colour: esc(c.colour) }));
  return a ? [{ label: 'Tie', count: ties, background: stripes(a.colour, b.colour, 3) }, { label: `Within ${nearTie} points`, count: nearTies, background: stripes(a.colour, b.colour, 1.5) }].filter((mark) => mark.count) : [];
}

/** The categories in front somewhere, then the marks and the shades. @param {CensusLegend} stat @param {MostCommonKey} key */
function categoriesHtml(stat, key) {
  const item = (/** @type {string} */ background, /** @type {string} */ name, /** @type {string} */ label, /** @type {number} */ count) => `<li title="${esc(label)}: ${areas(count)}"><i style="background:${background}" aria-hidden="true"></i>${esc(name)}<span class="visually-hidden">: ${areas(count)}</span></li>`;
  return `<div class="test2-statistic-strip__scale" tabindex="0" role="group" aria-label="Colours"><ul class="test2-statistic-strip__categories">`
    + key.categories.map((c) => item(esc(c.colour), c.name, c.label, c.count)).join('')
    + marksOf(key).map((mark) => item(mark.background, mark.label, mark.label, mark.count)).join('')
    + `</ul>${noFigureHtml(stat)}</div>`
    + (key.shades.length ? `<ul class="test2-statistic-strip__bar test2-statistic-strip__bar--shades" style="--limit:2" aria-label="Share">${key.shades.map(limitHtml).join('')}</ul>` : '');
}

/** One colour of a bar: its exact range, and its limit at the join. @param {{ colour: string, label: string, from?: string | undefined, count?: number }} cls */
function limitHtml(cls) {
  const says = cls.count === undefined ? cls.label : `${cls.label}: ${areas(cls.count)}`;
  return `<li title="${esc(says)}" style="--c:${esc(cls.colour)}"><span class="visually-hidden">${esc(says)}</span>`
    + (cls.from === undefined ? `<span class="test2-statistic-strip__value" aria-hidden="true">${esc(cls.label)}</span>` : cls.from ? `<span class="test2-statistic-strip__limit${/^0[.0]*$/.test(cls.from) ? ' test2-statistic-strip__limit--zero' : ''}" aria-hidden="true">${esc(cls.from)}</span>` : '')
    + '</li>';
}

/** The classes as one bar, each limit at the join it belongs to. @param {CensusLegend} stat */
function barHtml(stat) {
  if (stat.mostCommon) return categoriesHtml(stat, stat.mostCommon);
  const { classes: all } = stat;
  const classes = shortLimits(all);
  // Wide enough for the longest limit: a bar too wide for its strip scrolls, the text is never shrunk.
  const longest = Math.max(1, ...classes.map((cls) => (cls.from ?? cls.label).length));
  return `<div class="test2-statistic-strip__scale" tabindex="0" role="group" aria-label="Colours">`
    + `<ul class="test2-statistic-strip__bar" style="--limit:${longest}">${classes.map(limitHtml).join('')}</ul>`
    + `${noFigureHtml(stat)}</div>`;
}

/** @param {CensusLegend} stat @param {boolean} folded */
function statisticHtml(stat, folded) {
  const subject = subjectOf(stat);
  const flag = statisticFlag(stat);
  return `<div class="test2-statistic-strip__item" data-census-legend="${esc(stat.id)}" data-subject="${esc(subject)}" role="group" aria-label="${esc(subject)}"${stat.behind ? ' data-behind' : ''}>`
    + `<button type="button" class="test2-statistic-strip__name" data-statistic-key="${esc(stat.id)}" aria-haspopup="dialog" title="${esc(stat.name)}" aria-label="${esc([subject, flag].filter(Boolean).join('. '))}. Key and notes"><span class="test2-statistic-strip__subject">${esc(subject)}</span>${flag ? `<span class="test2-statistic-strip__flag">${esc(flag)}</span>` : ''}</button>`
    + (stat.card ? statisticChoicesHtml(stat.card.choices, subject) : '')
    + `<button type="button" class="test2-statistic-strip__more" data-statistic-more="${esc(stat.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="More for ${esc(subject)}" title="More">${DOTS}</button>`
    + `<div class="test2-statistic-strip__key">${barHtml(stat)}`
    + (stat.unit ? `<span class="test2-statistic-strip__unit">${esc(stat.unit)}</span>` : '')
    + (stat.credit ? `<span class="test2-statistic-strip__credit" title="${esc(stat.credit)}">${esc(stat.credit)}</span>` : '')
    + '</div>'
    + (folded ? `<button type="button" class="test2-statistic-strip__unfold" data-statistic-unfold aria-expanded="false" aria-label="${esc(subject)}: show the place, year and area"></button>` : '')
    + '</div>';
}

/**
 * The strip's markup, '' with no statistic on the map.
 * @param {CensusLegend[]} statistics
 * @param {{ folded?: boolean }} [options] folded: beside an election, a narrow strip is its colour bar until tapped
 */
export const statisticStripHtml = (statistics, { folded = false } = {}) => statistics.map((stat) => statisticHtml(stat, folded)).join('');

/** The key's lines: the classes, or a "Most common" map's categories, marks and shades. @param {CensusLegend} stat @returns {{ background: string, label: string, count?: number }[]} */
function keyRows({ classes, mostCommon }) {
  if (!mostCommon) return classes.map((cls) => ({ background: esc(cls.colour), label: cls.label, count: cls.count }));
  return [
    ...mostCommon.categories.map((c) => ({ background: esc(c.colour), label: c.label, count: c.count })),
    ...marksOf(mostCommon),
    ...mostCommon.shades.map((shade) => ({ background: esc(shade.colour), label: shade.label })),
  ];
}

/** The key: the exact ranges, what is counted, by which areas, and the notes. @param {CensusLegend} stat */
export function statisticKeyHtml(stat) {
  const { noFigure, notes = [], noteFacts = {}, unit, credit, card } = stat;
  const about = [card?.choices.official, card?.choices.note].filter(Boolean).join('. ');
  return `<h2 class="test2-statistic-key__name">${esc(stat.title)}</h2>`
    + (about ? `<p>${esc(about)}</p>` : '')
    + (unit && unit !== '%' ? `<p>${esc(unit)}</p>` : '')
    + `<ul class="test2-map-legend__list">${keyRows(stat).map((row) => `<li><span class="test2-map-legend__swatch" style="background:${row.background}" aria-hidden="true"></span><span class="test2-map-legend__name">${esc(row.label)}</span><span class="test2-map-legend__count">${row.count ?? ''}</span></li>`).join('')}`
    + (noFigure ? `<li><span class="test2-map-legend__swatch test2-map-legend__swatch--line" style="border-color:${MAP_COLOURS.legendLine}" aria-hidden="true"></span><span class="test2-map-legend__name">No figure</span></li>` : '')
    + `</ul>${notes.map((note) => `<p>${esc(note)}</p>`).join('')}${statisticNoteFactsHtml(noteFacts, esc)}${credit ? `<p>${esc(credit)}</p>` : ''}`;
}
