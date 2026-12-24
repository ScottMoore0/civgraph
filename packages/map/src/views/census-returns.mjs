/**
 * The census returns of a townland or electoral division (packages/core/src/census-returns.mjs), as the feature panel and the
 * feature's page show them: a closed box, filled when a reader opens it (ui/census-returns.js). Pure.
 */
import { escapeHtml } from '../../../core/src/html.js';

/** @typedef {import('../../../core/src/census-returns.mjs').ReturnsGroup} ReturnsGroup */

const SOURCE = '<a href="https://nationalarchives.ie/collections/search-the-census/" target="_blank" rel="noopener">The National Archives, Ireland, 1901 and 1911 censuses</a>';
const LICENCE = '<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>';

export const censusReturnsSourceHtml = `<p class="feature-info__statistic-source" data-i18n-phrase>Source: ${SOURCE}, ${LICENCE}. Totals calculated by Civgraph.</p>`;

/** The box, closed: its figures are fetched when it is opened. */
export const censusReturnsBoxHtml = () => '<details class="feature-info__details catalogue-detail__section census-returns" data-census-returns><summary class="feature-info__summary">Census returns, 1901 and 1911</summary><div data-census-returns-body aria-live="polite"><p>Loading the figures…</p></div></details>';

export const censusReturnsNoneHtml = '<p>There are no figures from the returns for this place.</p>';
export const censusReturnsFailedHtml = '<p>The figures could not be loaded. Close this and open it again to retry.</p>';

/**
 * A place's figures, a table with a row for each and a column a census.
 * @param {ReturnsGroup[]} groups @param {string} name the place, for screen readers
 */
export function censusReturnsTableHtml(groups, name) {
  const body = groups.map(({ title, rows }) => `<tbody><tr><th colspan="3" scope="rowgroup">${escapeHtml(title)}</th></tr>${rows.map(({ label, texts }) => `<tr><th scope="row">${escapeHtml(label)}</th>${texts.map((text) => `<td>${escapeHtml(text)}</td>`).join('')}</tr>`).join('')}</tbody>`).join('');
  return `<table class="census-returns__table"><caption class="visually-hidden">${escapeHtml(name)}</caption><thead><tr><td></td><th scope="col">1901</th><th scope="col">1911</th></tr></thead>${body}</table>`;
}

/**
 * The box's content: the table, its notes and, for a division, its townlands and streets, each closed until asked for.
 * @param {object} view
 * @param {ReturnsGroup[]} view.groups @param {string} view.name
 * @param {string[]} view.notes
 * @param {{ name: string, people: string[] }[]} view.within
 * @param {string} view.page the townland's page, or ''
 */
export function censusReturnsHtml({ groups, name, notes, within, page }) {
  const places = within.length
    ? `<h4>Townlands and streets (${within.length})</h4><p class="census-returns__note">People in 1901 and 1911</p>${within.map((place, at) => `<details class="census-returns__place" data-census-place="${at}"><summary><span translate="no">${escapeHtml(place.name)}</span> <b>${place.people.map(escapeHtml).join(' · ')}</b></summary></details>`).join('')}`
    : '';
  return `${groups.length ? censusReturnsTableHtml(groups, name) : censusReturnsNoneHtml}${notes.map((note) => `<p class="census-returns__note">${escapeHtml(note)}</p>`).join('')}${page ? `<p class="census-returns__note"><a href="${escapeHtml(page)}">Census figures from 1841 to 1911</a></p>` : ''}${places}${censusReturnsSourceHtml}`;
}
