/**
 * The returns of about 1659 (packages/core/src/returns-1659.mjs), as the feature panel, the feature's page and the
 * Townlands page show them: a closed box, filled when a reader opens it (ui/returns-1659.js). Pure.
 */
import { escapeHtml } from '../../../core/src/html.js';
import { siteNumber } from '../../../core/src/format.js';
import { NO_FIGURE_1659, noReturn, QUOTATIONS_1659, TEXT_1659 } from '../../../core/src/returns-1659.mjs';

/** @typedef {import('../../../core/src/returns-1659.mjs').Found1659} Found1659 */
/** @typedef {import('../../../core/src/returns-1659.mjs').Entry1659} Entry1659 */

const figure = (/** @type {number | null} */ value) => (value === null ? NO_FIGURE_1659 : siteNumber(value));
const note = (/** @type {string} */ text) => (text ? `<p class="census-returns__note">${escapeHtml(text)}</p>` : '');
/** The introduction's own words on the figures: in English whatever the page's language. */
const quotationsHtml = QUOTATIONS_1659.map((words) => `<p class="census-returns__note" translate="no">${escapeHtml(words)}</p>`).join('');
const printed = (/** @type {string} */ text) => `<span translate="no">${escapeHtml(text)}</span>`;
const closed = (/** @type {string} */ title, /** @type {number} */ count, /** @type {string} */ body) => `<details class="census-returns__place"><summary><span>${escapeHtml(title)}</span> <b>${siteNumber(count)}</b></summary>${body}</details>`;

/** The box, closed: its figures are fetched when it is opened. */
export const returns1659BoxHtml = () => `<details class="feature-info__details catalogue-detail__section census-returns" data-returns-1659><summary class="feature-info__summary">${escapeHtml(TEXT_1659.title)}</summary><div data-returns-1659-body aria-live="polite"><p>Loading the figures…</p></div></details>`;
export const returns1659FailedHtml = '<p>The figures could not be loaded. Close this and open it again to retry.</p>';

/** Where the figures are from, with the page, and the table of every place. @param {string} table its address @param {string} [page] */
export const returns1659SourceHtml = (table, page = '') => `<p class="feature-info__statistic-source" data-i18n-phrase>Source: Séamus Pender (ed.), <cite>A Census of Ireland, circa 1659</cite> (Dublin, 1939)${page ? `, ${/[–,]/.test(page) ? 'pp.' : 'p.'} ${escapeHtml(page)}` : ''}. <a href="${escapeHtml(table)}" download>${escapeHtml(TEXT_1659.all_places)}</a></p>`;

/** One return: its people under the book's own headings. @param {Entry1659} entry */
function entryHtml(entry) {
  const [people, settlers, irish] = entry.figures;
  const row = (/** @type {string} */ label, /** @type {number | null} */ value) => `<tr><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(figure(value))}</td></tr>`;
  return `<table class="census-returns__table"><caption>${printed(entry.title)}${entry.where ? `, ${printed(entry.where)}` : ''}</caption><tbody>${row(TEXT_1659.people, people)}${row(entry.settlers, settlers)}${row(entry.irish, irish)}</tbody></table>${entry.notes.map(note).join('')}${entry.names ? `<p class="census-returns__note">${escapeHtml(TEXT_1659.principal)}: ${printed(entry.names)}</p>` : ''}`;
}

/**
 * The box's content. @param {Found1659 | null} found @param {string} table the address of the table of every place
 */
export function returns1659Html(found, table) {
  if (!found) return `${note(TEXT_1659.none)}${returns1659SourceHtml(table)}`;
  const pages = [...new Set(found.entries.map((entry) => entry.page).filter(Boolean))].join(', ');
  const people = found.people ? closed(found.people.title, found.people.count, `<dl class="returns-1659__people">${found.people.rows.map(({ name, text }) => `<dt>${printed(name)}</dt><dd>${printed(text)}</dd>`).join('')}</dl>`) : '';
  const surnames = found.surnames.length ? closed(TEXT_1659.surnames, found.surnames.reduce((n, list) => n + list.names.length, 0), found.surnames.map(({ title, names }) => `<h4>${printed(title)}</h4><p>${names.map(([name, count]) => `${printed(name)} ${siteNumber(count)}`).join(', ')}</p>`).join('')) : '';
  const units = found.units.length ? closed(TEXT_1659.returns, found.units.length, `<table class="census-returns__table"><thead><tr><td></td><th scope="col">${escapeHtml(TEXT_1659.people)}</th><th scope="col">${escapeHtml(found.entries[0]?.settlers || TEXT_1659.settlers)}</th><th scope="col">${escapeHtml(TEXT_1659.irish)}</th></tr></thead><tbody>${found.units.map((unit) => `<tr><th scope="row">${printed(unit.name)}</th>${unit.figures.map((value) => `<td>${figure(value)}</td>`).join('')}</tr>`).join('')}</tbody></table>`) : '';
  const commissioners = found.commissioners.map(([ordinance, areas]) => closed(`${TEXT_1659.commissioners}, ${ordinance}`, areas.reduce((n, [, , names]) => n + names.length, 0), areas.map(([area, page, names]) => `<h4>${printed(area)}</h4><p>${names.map(printed).join('; ')} (${/[–,]/.test(String(page)) ? 'pp.' : 'p.'} ${escapeHtml(page)})</p>`).join(''))).join('');
  const own = found.entries.length ? found.entries.map(entryHtml).join('') + quotationsHtml : note(found.returns === 'none' ? noReturn(found.county) : TEXT_1659.none);
  return `${own}${people}${surnames}${units}${commissioners}${returns1659SourceHtml(table, pages)}`;
}
