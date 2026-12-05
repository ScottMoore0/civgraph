// Browse's table and panel renderers shared by the record pages; moved verbatim from browse.js
// (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { isEmptyValue } from './technical.js';
import { escapeAttr, formatNumber, statusLabel } from './util.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').Json} Json
 * @typedef {import('./browse-types.js').TableHeader} TableHeader
 * @typedef {import('./browse-types.js').TableOptions} TableOptions
 */

// "1945–1948", "1932" (from that year; the source gives no end), "to 1969", or blank.
/**
 * @param {BrowseItem} row
 */
export function formatHeldYears(row) {
  if (row['start'] && row['end']) return row['start'] === row['end'] ? String(row['start']) : `${row['start']}–${row['end']}`;
  if (row['start']) return String(row['start']);
  if (row['end']) return `to ${row['end']}`;
  return '';
}

/**
 * @param {string} title
 * @param {TableHeader[]} headers
 * @param {Json[]} rows
 * @param {(row: BrowseItem, index: number) => string[]} mapper
 * @param {TableOptions} [options]
 */
export function renderSimpleTable(title, headers, rows, mapper, options = {}) {
  if (!rows?.length) return '';
  return renderTablePanel(title, headers, rows.map(mapper), options);
}

/**
 * @param {string} title
 * @param {string} bodyHtml
 * @param {string} [summaryText]
 * @param {{ className?: string, open?: boolean }} [options]
 */
export function renderCollapsiblePanel(title, bodyHtml, summaryText = '', options = {}) {
  if (!bodyHtml) return '';
  const className = ['browse-detail__panel', 'browse-collapsible-panel', options.className].filter(Boolean).join(' ');
  return `
    <section class="${escapeAttr(className)}">
      <details class="browse-collapsible"${options.open ? ' open' : ''}>
        <summary>
          <h2 class="browse-collapsible__title">${escapeHtml(title)}</h2>
          ${summaryText ? `<small>${escapeHtml(summaryText)}</small>` : ''}
        </summary>
        ${bodyHtml}
      </details>
    </section>
  `;
}

// A wide table scrolls inside its wrapper, which is a focusable, named region (tabindex,
// role, aria-label) so a keyboard user can scroll it too, as in every table wrapper here.
// A header is its label, or { label, className } for a column with a class of its own (the
// "As printed" column, which CSS shows only when the reader asks). `options.before` is HTML put
// above the table (the "Show labels as printed" control).
/**
 * @param {string} title
 * @param {TableHeader[]} headers
 * @param {Json[][]} rows
 * @param {TableOptions} [options]
 */
export function renderTablePanel(title, headers, rows, options = {}) {
  if (!rows?.length) return '';
  const label = (/** @type {TableHeader} */ header) => (header && typeof header === 'object' ? header.label : header);
  const classAttr = (/** @type {number} */ index) => {
    const header = headers[index];
    return header && typeof header === 'object' && header.className ? ` class="${escapeAttr(header.className)}"` : '';
  };
  return `
    <section class="browse-detail__panel">
      <h2>${escapeHtml(title)}</h2>
      ${options.before || ''}
      <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr(title)}">
        <table class="browse-table">
          <thead><tr>${headers.map((header, index) => `<th scope="col"${classAttr(index)}>${escapeHtml(label(header))}</th>`).join('')}</tr></thead>
          <tbody>${rows.map((row) => `<tr>${row.map((cell, index) => `<td${classAttr(index)}>${cell ?? ''}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>
    </section>
  `;
}

/**
 * @param {string} title
 * @param {string[]} headers
 * @param {Json[][]} rows
 */
export function renderInlineTable(title, headers, rows) {
  if (!rows?.length) return '';
  return `
    <section class="browse-inline-table">
      <h3>${escapeHtml(title)}</h3>
      <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr(title)}">
        <table class="browse-table browse-table--compact">
          <thead><tr>${headers.map((header) => `<th scope="col">${escapeHtml(header)}</th>`).join('')}</tr></thead>
          <tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell ?? ''}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>
    </section>
  `;
}

// Field-ownership guard: build a set of the (lowercased) labels a higher panel
// has already shown, so secondary panels can drop any field that is a duplicate.
// The first panel to render a field owns it; later panels skip it.
/**
 * @param {Json[][]} rows
 */
export function summaryLabelSet(rows) {
  return new Set(
    (rows || [])
      .filter(([, value]) => !isEmptyValue(value))
      .map(([label]) => String(label).toLowerCase())
  );
}

/**
 * @param {Json[][]} rows
 * @param {string} [className]
 */
export function renderDefinitionRows(rows, className = 'browse-detail__meta') {
  const filtered = rows.filter(([, value]) => value !== null && value !== undefined && value !== '');
  if (!filtered.length) return '';
  // Numbers with thousands separators ("14,808", not "14808").
  const text = (/** @type {Json} */ value) => (typeof value === 'number' ? formatNumber(value) : String(value));
  return `<dl class="${escapeAttr(className)}">${filtered.map(([key, value]) => `<div><dt>${escapeHtml(key)}</dt><dd>${escapeHtml(text(value))}</dd></div>`).join('')}</dl>`;
}

/**
 * @param {BrowseItem} item
 */
export function renderBadges(item) {
  // Not "Placeholder" (the pipeline's word), and no status where the page links the map.
  const badges = [];
  if (item['status'] && !item['interactiveUrl']) badges.push(statusLabel(item['status']));
  if (!badges.length) return '';
  return `<div class="browse-badges">${badges.map((badge) => `<span class="browse-badge">${escapeHtml(badge)}</span>`).join('')}</div>`;
}
