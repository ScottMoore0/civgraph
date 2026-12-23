/**
 * The About page: today's year and date in its citation of the whole site (Phelim Birch's
 * "{current year}" and "{current date}"), and the folded list of source licences opened when the
 * address points at a row of it, as a map page's licence link does (#standing-..., #rights-...).
 */
import { dateText } from '../../../pkg/core/src/format.js';

/**
 * A day as the citation gives it: its year, and its date in words.
 * @param {Date} day
 * @returns {{ year: string, date: string }}
 */
export function citationDay(day) {
  const two = (/** @type {number} */ n) => String(n).padStart(2, '0');
  const iso = `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
  return { year: String(day.getFullYear()), date: dateText(iso) };
}

if (typeof document !== 'undefined') {
  const today = citationDay(new Date());
  document.querySelectorAll('[data-today]').forEach((el) => {
    el.textContent = el.getAttribute('data-today') === 'year' ? today.year : today.date;
  });
  const target = location.hash.length > 1 ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
  const fold = target?.closest('details');
  if (fold && !fold.open) {
    fold.open = true;
    target?.scrollIntoView();
  }
}
