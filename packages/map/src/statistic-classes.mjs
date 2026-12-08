/**
 * The classes a statistic is shaded in: their limits, their labels and their place on the ramp.
 *
 * A limit belongs to the class above it, and a figure is put in its class after it is rounded to
 * the precision the labels show: with classes "10–19.9%" and "20–29.9%", 19.94 is in the first and
 * 19.95 (20.0 to one place) in the second. So the labels neither overlap nor leave a gap, and every
 * figure is in the class whose label covers it.
 *
 * The limits are the entry's own (entry.breaks), or fitted to the figures: round numbers, no class
 * empty, the areas spread over the classes. Figures either side of zero (a change) always have a
 * limit at zero. Pure: no DOM, no colours (census-overlay.mjs gives each class its colour).
 */
import { siteNumber } from '../../core/src/format.js';

/** @typedef {'plain' | 'percent' | 'pounds' | 'euro'} FigureForm how a figure is written */
/**
 * @typedef {object} ClassOptions
 * @property {number[] | undefined} [breaks]  the limits, rising; kept as they are, even if a class is empty
 * @property {FigureForm} [form]
 * @property {boolean} [whole]     the figures are whole numbers (a count)
 * @property {boolean} [signed]    write a plus sign (a change)
 * @property {boolean} [skewed]    prefer limits that grow (1, 2, 5, 10 ...)
 * @property {number | undefined} [most]  the most classes
 * @property {number | undefined} [step]  equal limits of this size only (a ramp whose middle means a value)
 */
/**
 * A class: figures from min (inclusive) to max (exclusive), once rounded to `decimals` places.
 * `side`, for figures that cross zero or are a change, is which side of zero the class is on,
 * counted in classes from zero: -1 just below it, 1 just above, 0 across it; null for other figures.
 * `from` is the limit it starts at, written alone ('' for the first).
 * @typedef {{ min: number, max: number, decimals: number, label: string, from: string, side: number | null }} StatisticClass
 */

const MOST_CLASSES = 6;
const MINUS = '−';

/**
 * Rounded half away from zero, as a reader would: 19.95 to one place is 20, though the binary
 * number is just under it.
 * @param {number} value
 * @param {number} decimals
 */
export function roundTo(value, decimals) {
  const factor = 10 ** decimals;
  const rounded = Math.round(Math.abs(value) * factor * (1 + 1e-12)) / factor;
  return value < 0 && rounded ? -rounded : rounded;
}

/** @param {number} n */
const tidy = (n) => Number(n.toPrecision(12));

/** @param {number} n */
function decimalsOf(n) {
  const text = String(tidy(Math.abs(n)));
  const small = /e-(\d+)$/.exec(text);
  return small ? Number(small[1]) : (text.split('.')[1] || '').length;
}

/** @param {number} n  @returns {number} 9250 -> 3, 0.05 -> 1 */
const significantFigures = (n) => String(tidy(Math.abs(n))).replace(/e.*$/, '').replace('.', '').replace(/^0+|0+$/g, '').length;

/**
 * The places the labels show: enough to write every limit, at least one for figures that are not
 * whole, and enough for a class to hold more than one figure ("2.3–2.39", not "2.3–2.3").
 * @param {number[]} limits
 * @param {boolean} whole
 */
function labelDecimals(limits, whole) {
  let places = Math.max(whole ? 0 : 1, ...limits.map(decimalsOf));
  if (whole) return places;
  const gaps = limits.slice(1).map((limit, i) => limit - Number(limits[i]));
  while (places < 6 && gaps.some((gap) => gap < 1.5 * 10 ** -places)) places += 1;
  return places;
}

/**
 * How many rising `values` are below each limit's class, as one count a class.
 * @param {number[]} limits
 * @param {number[]} values  rising, already rounded
 */
function countsOf(limits, values) {
  const counts = [];
  let from = 0;
  for (const limit of limits) {
    let lo = from;
    let hi = values.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (Number(values[mid]) < limit) lo = mid + 1; else hi = mid;
    }
    counts.push(lo - from);
    from = lo;
  }
  counts.push(values.length - from);
  return counts;
}

/**
 * The limits with none that leaves a class empty. The limit at zero goes only when every figure is
 * on one side of it.
 * @param {number[]} limits
 * @param {(limits: number[]) => number[]} count
 */
function withoutEmpty(limits, count) {
  let out = limits;
  for (;;) {
    const counts = count(out);
    const i = counts.indexOf(0);
    if (i < 0 || !out.length) return out;
    // Class i lies between limits i - 1 and i. The first and last take in the empty end; another
    // joins the class above, or the one below when zero is between them.
    const drop = i === 0 ? 0 : i === out.length ? i - 1 : out[i] === 0 ? i - 1 : i;
    out = out.filter((_, at) => at !== drop);
  }
}

/** @param {number} low @param {number} high @returns {number[]} the round steps from low to high */
function roundSteps(low, high) {
  const out = [];
  for (let power = Math.floor(Math.log10(low)); power <= Math.ceil(Math.log10(high)); power += 1) {
    for (const m of [1, 2, 2.5, 5]) {
      const step = tidy(m * 10 ** power);
      if (step >= low && step <= high) out.push(step);
    }
  }
  return out;
}

/** @param {number} step @param {number} from @param {number} to @returns {number[]} the multiples of step after `from`, up to `to` */
function multiples(step, from, to) {
  const out = [];
  for (let k = Math.floor(from / step) + 1; k * step <= to && out.length < 60; k += 1) out.push(tidy(k * step));
  return out;
}

/** @param {number[]} values  rising @param {number} share  0 to 1 */
const quantile = (values, share) => Number(values[Math.min(values.length - 1, Math.max(0, Math.round(share * (values.length - 1))))]);

/**
 * Round limits fitted to the figures. Several sets are tried (equal steps, limits that grow,
 * rounded shares of the areas); the one that spreads the areas best wins, with a preference for
 * the regular ones, which are easier to read.
 * @param {number[]} figures  rising
 * @param {ClassOptions} options
 * @returns {number[]}
 */
export function fittedLimits(figures, { whole = false, skewed = false, most, step } = {}) {
  const low = Number(figures[0]);
  const high = Number(figures[figures.length - 1]);
  const distinct = new Set(figures).size;
  if (distinct < 2) return [];
  /** @type {Map<number, number[]>} */
  const rounded = new Map();
  const count = (/** @type {number[]} */ limits) => {
    const places = labelDecimals(limits, whole);
    if (!rounded.has(places)) rounded.set(places, figures.map((v) => roundTo(v, places)));
    return countsOf(limits, /** @type {number[]} */ (rounded.get(places)));
  };
  // The highest figure gets no class of its own: 100% is in "90%+".
  if (step) return withoutEmpty(multiples(step, low, high).filter((limit) => limit < high), count);

  const target = Math.max(2, Math.min(most || MOST_CLASSES, Math.ceil(distinct / 2)));
  /** @type {{ limits: number[], score: number }} */
  let best = { limits: [], score: -Infinity };
  const consider = (/** @type {number[]} */ candidate, /** @type {number} */ preference) => {
    if (whole && candidate.some((limit) => !Number.isInteger(limit))) return;
    const limits = withoutEmpty(candidate, count);
    if (!limits.length || limits.length + 1 > target) return;
    const spread = count(limits).reduce((sum, n) => sum - (n / figures.length) * Math.log(n / figures.length), 0);
    // A limit of three figures ("9,250") or a label of two decimal places is harder to read.
    const fussy = Math.max(0, ...limits.map((limit) => significantFigures(limit) - 2)) + (whole ? 0 : Math.max(0, labelDecimals(limits, whole) - 1));
    const score = spread / Math.log(target) + preference - 0.07 * fussy;
    if (score > best.score + 1e-9) best = { limits, score };
  };

  if (low < 0 && high > 0) {
    // The same limits either side of zero, so a rise and a fall of one size are shaded alike.
    const size = Math.max(-low, high);
    for (const unit of roundSteps(size / 500, size)) {
      for (const ladder of [[1], [1, 2], [1, 2, 3], [1, 2, 4], [1, 2, 5], [1, 3]]) {
        const up = ladder.map((m) => tidy(m * unit));
        consider([...up.map((v) => -v).reverse(), 0, ...up], ladder.length > 1 && ladder[1] === 2 ? 0.05 : 0);
      }
    }
    if (best.limits.includes(0)) return best.limits;
    return [0];
  }

  const span = high - low;
  for (const unit of roundSteps(span / 60, span)) {
    consider(multiples(unit, low, high), 0.15);
    consider(multiples(unit, quantile(figures, 0.05), quantile(figures, 0.95)), 0.15);
  }
  if (low >= 0 && high / Math.max(quantile(figures, 0.1), high / 1e6) >= 8) {
    for (const ladder of [[1, 2, 5], [1, 2.5, 5], [1, 5], [1, 3], [1], [2], [5]]) {
      const grown = [];
      for (let power = -3; power <= 9; power += 1) for (const m of ladder) grown.push(tidy(m * 10 ** power));
      const within = grown.filter((v) => v > low && v <= high);
      // A window of the ladder: the ends may be left to the open classes.
      for (let size = Math.min(target - 1, within.length); size >= 2; size -= 1) {
        for (let from = 0; from + size <= within.length; from += 1) consider(within.slice(from, from + size), skewed ? 0.2 : 0.06);
      }
    }
  }
  for (let n = target; n >= 2; n -= 1) {
    const cuts = Array.from({ length: n - 1 }, (_, i) => quantile(figures, (i + 1) / n));
    const limits = cuts.map((cut, i) => {
      const gap = Math.min(...[Number(cuts[i - 1] ?? low), Number(cuts[i + 1] ?? high)].map((v) => Math.abs(cut - v)).filter(Boolean), span);
      const unit = Number(roundSteps(gap / 1000, gap).filter((u) => u <= gap / 2).pop() || gap / 2);
      return tidy(Math.round(cut / unit) * unit);
    });
    consider([...new Set(limits)].sort((a, b) => a - b).filter((v) => v > low && v <= high), 0);
  }
  // Figures so few or so close that no set fits: one limit, the upper half's lowest figure.
  return best.limits.length ? best.limits : [quantile(figures, 0.5) > low ? quantile(figures, 0.5) : high];
}

/**
 * A figure as a label writes it: "1,234", "12.5", "−3", "+3" (a change).
 * @param {number} value
 * @param {{ decimals: number, signed?: boolean }} options
 */
function figure(value, { decimals, signed = false }) {
  const text = siteNumber(Math.abs(value), { maximumFractionDigits: decimals });
  return `${value < 0 ? MINUS : signed && value > 0 ? '+' : ''}${text}`;
}

/**
 * The classes of a statistic, low to high.
 * @param {unknown[]} figures  every area's figure, in any order; what is not a number is left out
 * @param {ClassOptions} [options]
 * @returns {StatisticClass[]}
 */
export function statisticClasses(figures, options = {}) {
  const { breaks, form = 'plain', whole = false, signed = false } = options;
  const values = /** @type {number[]} */ (figures.filter((v) => Number.isFinite(v))).sort((a, b) => a - b);
  const limits = breaks?.length ? [...breaks] : fittedLimits(values, options);
  const decimals = labelDecimals(limits, whole);
  const before = { plain: '', percent: '', pounds: '£', euro: '€' }[form];
  const after = form === 'percent' ? '%' : '';
  const write = (/** @type {number} */ value) => {
    const text = figure(value, { decimals, signed });
    return before ? text.replace(/^([+−]?)/, `$1${before}`) : text;
  };
  if (!limits.length) return [{ min: -Infinity, max: Infinity, decimals, label: values.length ? `${write(roundTo(Number(values[0]), decimals))}${after}` : '', from: '', side: signed ? 0 : null }];
  const crosses = signed || limits.some((limit) => limit < 0);
  // The classes wholly below zero, and the first wholly at or above it.
  const below = limits.filter((limit) => limit <= 0).length;
  const above = limits.findIndex((limit) => limit >= 0) + 1 || Infinity;
  return Array.from({ length: limits.length + 1 }, (_, i) => {
    const min = i ? Number(limits[i - 1]) : -Infinity;
    const max = i < limits.length ? Number(limits[i]) : Infinity;
    const side = !crosses ? null : i < below ? i - below : i >= above ? i - above + 1 : 0;
    let label;
    if (i === 0) label = `<${write(max)}${after}`;
    else if (i === limits.length) label = `${write(min)}${after}+`;
    else {
      const last = roundTo(max - 10 ** -decimals, decimals);
      // "−20 to −10.1%": a dash beside a minus or a plus sign is hard to read.
      label = last <= min ? `${write(min)}${after}` : `${write(min)}${signed || min < 0 ? ' to ' : '–'}${write(last)}${after}`;
    }
    return { min, max, decimals, label, from: i ? write(min) : '', side };
  });
}
