/**
 * Numbers, lists and dates as the election results texts write them (data/registries/election-text.json).
 * Pure.
 */
import { dateText, siteNumber } from '../format.js';

const ONES = 'no one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'x x twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

/** A number under 100 in words, for the start of a sentence; figures from 100. @param {number} n */
export function spelled(n) {
  if (n < 20) return /** @type {string} */ (ONES[n]);
  if (n >= 100) return siteNumber(n);
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`;
}

/** Under ten in words, then figures. @param {number} n */
export const small = (n) => (n < 10 ? /** @type {string} */ (ONES[n]) : siteNumber(n));

/** "one seat", "12 seats". @param {number} n */
export const seatsInWords = (n) => `${small(n)} seat${n === 1 ? '' : 's'}`;

/** "1st", "12th", "53rd". @param {number} n */
export function ordinal(n) {
  const teen = n % 100 >= 10 && n % 100 <= 20;
  return `${n}${(!teen && { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10]) || 'th'}`;
}

/**
 * A share to one decimal place, halves rounded up, worked out in whole numbers: "63.0%".
 * @param {number} part
 * @param {number} whole
 */
export function shareText(part, whole) {
  const tenths = Math.floor((part * 2000 + whole) / (2 * whole));
  return `${Math.floor(tenths / 10)}.${tenths % 10}%`;
}

/** "a, b and c". @param {string[]} items */
export const joined = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/** @param {string} text */
export const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** Sentences in order, each with a capital; empty ones are left out. @param {string[]} items */
export const sentences = (items) => items.filter(Boolean).map(capital).join(' ');

/** "4 July 2024", "March 1971", "1940"; without its year, "4 July". @param {string} date @param {boolean} [year] */
export const longDate = (date, year = true) => (year ? dateText(date) : dateText(date).replace(/ ?\d{4}$/, ''));

/** "June" of "06" or 6. @param {string | number} month */
export const monthText = (month) => longDate(`2000-${String(month).padStart(2, '0')}`, false);

/** Whole days from one ISO date to another. @param {string} from @param {string} to */
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

/** Months from one ISO date to another, to the nearest. @param {string} from @param {string} to */
export const monthsBetween = (from, to) => Math.round(daysBetween(from, to) / 30.44);

/** Plain order of two texts, the same on every computer. @param {string} a @param {string} b */
export const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
