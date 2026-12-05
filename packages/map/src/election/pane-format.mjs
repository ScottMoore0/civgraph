/**
 * The results pane's formatting helpers: numbers, percentages and changes as the tables print
 * them, and the small pieces of markup they share.
 *
 * Moved verbatim out of packages/map/app/election-manager.js (R8b).
 */
import { siteNumber } from '../../../core/src/format.js';
import { formatDisplayDate } from '../../../core/src/date-format.mjs';

/** What a votes cell says for a seat returned without a poll (QA H4: never "0"). */
export const NO_POLL_LABELS = { unopposed: 'Unopposed', 'auto-returned': 'Returned automatically' };

export const NO_VOTES_CELL = '<span class="election-delta--none" title="No poll: returned unopposed">\u2013</span>';

/** What a cell says for a figure no source records (review A10: never 0, 0.00% or 100.00%). */
export const NOT_RECORDED_CELL = '<span class="election-delta--none" title="Not recorded">–</span>';

/** @param {unknown} value */
export function formatNumber(value) {
  if (value === null || value === undefined || value === '') return '';
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString() : String(value);
}

/** @param {unknown} value */
export function formatPercent(value) {
  if (value === null || value === undefined || value === '') return '';
  const number = Number(value);
  return Number.isFinite(number) ? `${number.toFixed(2).replace(/\.00$/, '')}%` : String(value);
}

/** @param {unknown} value */
export function formatSignedPercent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  return `${number > 0 ? '+' : ''}${number.toFixed(2).replace(/\.00$/, '')}%`;
}

/** @param {unknown} value */
export function formatFixedPercent(value) {
  const number = Number(value);
  return Number.isFinite(number) ? `${number.toFixed(2)}%` : '';
}

// A change since the previous comparable election, for the second line of a value's cell.
// `kind` keeps each table's existing form: 'count' (+1,234), 'percent' (+2.10%) or 'points'
// (+2.10). The sign is a real minus, and the classes are the ones the separate +/- columns
// carried, so share changes keep their green and red and count changes stay muted.
/**
 * @param {unknown} value
 * @param {string} [kind]
 */
export function formatChange(value, kind = 'count') {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  const share = kind !== 'count';
  const direction = number > 0 ? ' election-delta--pos' : number < 0 ? ' election-delta--neg' : '';
  const magnitude = Math.abs(number);
  const digits = kind === 'count' ? siteNumber(magnitude) : magnitude.toFixed(2);
  const text = `${number > 0 ? '+' : number < 0 ? '−' : ''}${digits}${kind === 'percent' ? '%' : ''}`;
  return `<span class="election-delta${share ? ' election-delta--share' : ''}${direction}">${text}</span>`;
}

/**
 * A value with its change beneath it, in one cell: the change used to be a column of its own
 * beside every value, which doubled the width of the party tables.
 *
 * `change` is a number, `null` or `false`. A number is shown as a signed change (`kind` as in
 * formatChange). `null` (or undefined) means there is NO previous comparable result -- a
 * series' first election, or a party or area that did not contest the previous one -- and
 * shows an en dash, never a change equal to the value. `false` means the row has no change to
 * show at all (a total, or a summary line with nothing to compare), so the cell holds only
 * the value.
 *
 * The change is announced as "change +2" (or "no previous result"), so a screen reader does
 * not run the two figures together; sorting reads the value alone (.election-cell-value).
 * @param {string | number} valueHtml
 * @param {unknown} change
 * @param {string} [kind]
 */
export function valueWithChange(valueHtml, change, kind = 'count') {
  if (change === false) return valueHtml;
  const hasChange = change !== null && change !== undefined && Number.isFinite(Number(change));
  const changeHtml = hasChange
    ? `<span class="visually-hidden">change </span>${formatChange(change, kind)}`
    : '<span class="visually-hidden">no previous result</span><span class="election-delta election-delta--none" aria-hidden="true">–</span>';
  return `<span class="election-cell-stack"><span class="election-cell-value">${valueHtml}</span>`
    + `<span class="election-cell-change">${changeHtml}</span></span>`;
}

// Plain numbers in the # column. The ordinal suffix (1st, 2nd, 3rd) cost width in the
// narrowest column of every table and told the reader nothing the column heading does not.
/** @param {unknown} index */
export function rankLabel(index) {
  return String(Number(index) + 1);
}

/** @param {unknown} name */
export function shortElectionBody(name) {
  const value = String(name || '');
  const map = new Map([
    ['Dáil Éireann', 'Dáil'],
    ['DÃ¡il Ã‰ireann', 'Dáil'],
    ['House of Commons of the United Kingdom', 'Westminster'],
    ['Northern Ireland Assembly', 'Assembly'],
    ['Northern Ireland Constitutional Convention', 'Convention'],
    ['Northern Ireland Forum for Political Dialogue', 'Forum'],
    ['European Parliament (Ireland)', 'European (Republic of Ireland)'],
    ['European Parliament', 'European'],
    ['President of Ireland', 'President'],
    ['Referendum (Ireland)', 'Referendum']
  ]);
  return map.get(value) || value;
}

/** @param {unknown} value */
export function formatElectionDate(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(value || '');
  return formatDisplayDate(match[0]);
}

/** @param {unknown} value */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => /** @type {string} */ (/** @type {Record<string, string>} */ ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]));
}
