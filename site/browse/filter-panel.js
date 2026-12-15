/**
 * The bar over a Browse list: its filters, how many records it holds, and the button that clears
 * the filters. On a screen no wider than 600px the filters fold behind a "Filters" button that says
 * how many are set (browse.css); wider screens always show them. Pure, so the browse-list-view unit
 * test holds it; router.js opens and closes it (state-machines.js FILTER_PANEL).
 */
import { escapeHtml } from '../pkg/core/src/html.js';

/** The fields' id, which the button controls (aria-controls). */
export const FILTER_FIELDS_ID = 'browseFilters';

/** The button's words: "Filters", or "Filters (2 set)". @param {number} active */
export const filterButtonText = (active) => (active > 0 ? `Filters (${active} set)` : 'Filters');

/**
 * @param {{ label: string, fields: string, status: string, active: number, clear: string, open: boolean }} options
 *   fields: the controls' HTML ('' for a list with none: the bar is then its status alone);
 *   status: how many records, as text; active: how many filters are set; clear: the attribute the
 *   Clear button is found by, '' when there is nothing to clear; open: whether a phone shows the fields
 */
export function filterPanelHtml({ label, fields, status, active, clear, open }) {
  const line = `<p class="browse-controls__status"><span>${escapeHtml(status)}</span>${clear ? ` <button type="button" class="browse-btn" ${clear}>Clear filters</button>` : ''}</p>`;
  if (!fields.trim()) return `<div class="browse-controls">${line}</div>`;
  return `
    <section class="browse-controls" aria-label="${escapeHtml(label)}">
      <button type="button" class="browse-btn browse-controls__toggle" data-filters-toggle aria-expanded="${open}" aria-controls="${FILTER_FIELDS_ID}">${escapeHtml(filterButtonText(active))}</button>
      <div id="${FILTER_FIELDS_ID}" class="browse-controls__fields"${open ? ' data-open' : ''}>${fields}</div>
      ${line}
    </section>`;
}
