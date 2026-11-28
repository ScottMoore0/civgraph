/**
 * The column menu of the map app's sortable tables (the election pane's results tables, a
 * person's or party's tables in the left pane, a layer's feature table): what its sort items
 * say and how its value list reads for each kind of column. Pure; the three menus in
 * ui-controller.js and app/election-manager.js only render what this returns.
 *
 * A date or year column sorts "Newest to Oldest" / "Oldest to Newest", newest first in the
 * menu, and lists its values as the table shows them ("24 May 2007", not "2007-05-24"); the
 * owner asked for both on 28 Nov 2026.
 */
import { SHORT_MONTHS } from '../../core/src/date-format.mjs';
import { formatElectionDate } from './election-utils.js';

/** @typedef {'numeric' | 'ordinal' | 'text' | 'date' | 'year'} TableColumnKind */
/** @typedef {{ action: 'sort-asc' | 'sort-desc', label: string }} TableSortAction */

/**
 * The two sort items of a column's menu, in menu order.
 * @param {TableColumnKind | string | null | undefined} kind
 * @returns {TableSortAction[]}
 */
export function columnSortActions(kind) {
  if (kind === 'date' || kind === 'year') {
    return [
      { action: 'sort-desc', label: 'Sort Newest to Oldest' },
      { action: 'sort-asc', label: 'Sort Oldest to Newest' }
    ];
  }
  if (kind === 'numeric') {
    return [
      { action: 'sort-asc', label: 'Sort Smallest to Largest' },
      { action: 'sort-desc', label: 'Sort Largest to Smallest' }
    ];
  }
  if (kind === 'ordinal') {
    return [
      { action: 'sort-asc', label: 'Sort Lowest to Highest' },
      { action: 'sort-desc', label: 'Sort Highest to Lowest' }
    ];
  }
  return [
    { action: 'sort-asc', label: 'Sort A to Z' },
    { action: 'sort-desc', label: 'Sort Z to A' }
  ];
}

/**
 * A date as a number that sorts chronologically (milliseconds, UTC), or null. Reads an ISO
 * date (with a referendum's "-question" suffix or a time), a date as the site writes it
 * ("05 Jun 2009", "5 June 2009"), a year-month, a year alone and a span of years.
 * @param {unknown} value
 * @returns {number | null}
 */
export function columnDateValue(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:T.*|-[A-Za-z0-9-]+)?$/.exec(text);
  if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = /^(\d{4})-(\d{2})$/.exec(text);
  if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, 1);
  // A year, or a span of years ("1997", "1997–02", "1898–1902"), from its first year.
  m = /^(\d{4})(?:\s*[–-]\s*\d{2,4})?$/.exec(text);
  if (m) return Date.UTC(Number(m[1]), 0, 1);
  m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\.?,?\s+(\d{4})$/.exec(text);
  if (m) {
    const prefix = String(m[2]).slice(0, 3).toLowerCase();
    const month = SHORT_MONTHS.findIndex((name) => name.toLowerCase() === prefix);
    if (month >= 0) return Date.UTC(Number(m[3]), month, Number(m[1]));
  }
  return null;
}

/**
 * Whether a column holds dates or years, from its header and a sample of its values: a
 * "Year" column of four-digit years is 'year'; a column whose values are mostly dates is
 * 'date'. Anything else is null, and the table's own guess (number, rank, text) stands.
 * @param {readonly string[]} samples the column's non-empty values, as text
 * @param {string} [headerText]
 * @returns {'date' | 'year' | null}
 */
export function chronologicalColumnKind(samples, headerText = '') {
  const header = String(headerText || '').trim().toLowerCase();
  const values = samples.map((value) => String(value ?? '').trim()).filter(Boolean);
  if (!values.length) return null;
  const enough = (/** @type {number} */ hits) => hits / values.length >= 0.8;
  const yearLike = (/** @type {string} */ value) => /^\d{4}(?:\s*[–-]\s*\d{2,4})?$/.test(value);
  if (/\byears?\b/.test(header) && enough(values.filter(yearLike).length)) return 'year';
  const dates = values.filter((value) => !yearLike(value) && columnDateValue(value) !== null).length;
  if (enough(dates)) return 'date';
  if (/\bdate\b/.test(header) && enough(values.filter((value) => columnDateValue(value) !== null).length)) return 'date';
  return null;
}

/**
 * A value as the menu lists it. A date column's raw ISO values read as the table shows them;
 * a value that is already display text, or any other column's, is unchanged.
 * @param {TableColumnKind | string | null | undefined} kind
 * @param {string} value
 * @returns {string}
 */
export function columnValueLabel(kind, value) {
  if (kind !== 'date') return value;
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? String(formatElectionDate(value)) : value;
}

/**
 * Whether a value stays listed for what was typed in the menu's search box: the shown label
 * or the raw value may match, so "Jun", "2009" and "2009-06" all find "05 Jun 2009".
 * @param {TableColumnKind | string | null | undefined} kind
 * @param {string} value
 * @param {string} needle
 * @returns {boolean}
 */
export function columnValueMatches(kind, value, needle) {
  const q = String(needle || '').trim().toLowerCase();
  if (!q) return true;
  return value.toLowerCase().includes(q) || columnValueLabel(kind, value).toLowerCase().includes(q);
}

/**
 * Two values of a column compared for the given kind (ascending). Dates and years compare
 * chronologically, with values that are not dates last; everything else as text with
 * numbers in order. The value list of every column's menu is ordered with this.
 * @param {TableColumnKind | string | null | undefined} kind
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compareColumnValues(kind, a, b) {
  if (kind === 'date' || kind === 'year') {
    const av = columnDateValue(a);
    const bv = columnDateValue(b);
    if (av !== null && bv !== null && av !== bv) return av - bv;
    if (av !== null && bv === null) return -1;
    if (av === null && bv !== null) return 1;
  }
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}
