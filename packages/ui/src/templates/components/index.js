/**
 * Small templates shared by the record pages: facts, data table, citations, notice, badges,
 * party chip. Each returns html`` (escaped by default) and matches a stylesheet in
 * assets/ui/components/.
 */
import { attrs, html } from '../../../../core/src/html.js';
import { safeUrl } from '../../../../core/src/format.js';

/**
 * @typedef {import('../../../../core/src/html.js').Interpolation} Interpolation
 * @typedef {Interpolation[] | { cells: readonly Interpolation[], className?: string | null }} TableRow
 *   one row of dataTable: its cells, or its cells with a class
 * @typedef {{ label?: string | null | undefined, url?: string | null | undefined, licence?: string | null | undefined, note?: string | null | undefined }} Citation
 */

const present = (/** @type {unknown} */ value) => value !== null && value !== undefined && value !== '' && value !== false
  && !(Array.isArray(value) && !value.length);

/**
 * A <dl> of record facts; rows whose value is empty are left out. rows: [{ label, value }]
 * @param {readonly { label: Interpolation, value: Interpolation }[] | null | undefined} rows
 */
export function facts(rows) {
  const shown = (rows || []).filter((row) => present(row.value));
  if (!shown.length) return '';
  return html`<dl class="cg-facts">${shown.map((row) => html`<dt>${row.label}</dt><dd>${row.value}</dd>`)}</dl>`;
}

/**
 * A complete data table.
 * columns: [{ label, num?: boolean, rowHeader?: boolean }]
 * rows: arrays of cells (strings, numbers or html``), one per column; or { cells, className }
 * @param {{ caption?: string, columns: Array<{ label: string, num?: boolean, rowHeader?: boolean }>, rows: readonly TableRow[] | null | undefined, className?: string, label?: string }} options
 */
export function dataTable({ caption, columns, rows, className = '', label }) {
  if (!rows?.length) return '';
  const head = html`<thead><tr>${columns.map((c) => html`<th scope="col"${attrs({ class: c.num ? 'cg-num' : null })}>${c.label}</th>`)}</tr></thead>`;
  const body = rows.map((row) => {
    const cells = Array.isArray(row) ? row : row.cells;
    return html`<tr${attrs({ class: Array.isArray(row) ? null : row.className || null })}>${cells.map((cell, i) => {
      const col = /** @type {{ label?: string, num?: boolean, rowHeader?: boolean }} */ (columns[i] || {});
      const cls = col.num ? 'cg-num' : null;
      return col.rowHeader ? html`<th scope="row"${attrs({ class: cls })}>${cell}</th>` : html`<td${attrs({ class: cls })}>${cell}</td>`;
    })}</tr>`;
  });
  return html`<div class="cg-table-wrap"${attrs({ role: label ? 'region' : null, 'aria-label': label || null, tabindex: label ? '0' : null })}><table${attrs({ class: `cg-table ${className}`.trim() })}>${caption ? html`<caption>${caption}</caption>` : ''}${head}<tbody>${body}</tbody></table></div>`;
}

/**
 * A link when the URL is safe, plain text otherwise.
 * @param {unknown} url
 * @param {Interpolation} text
 * @param {Record<string, string | null | undefined>} [extra]  more attributes
 */
export function link(url, text, extra = {}) {
  const href = safeUrl(url);
  if (!href) return html`${text}`;
  const external = /^https?:/i.test(href);
  return html`<a${attrs({ href, rel: external ? 'noopener' : null, ...extra })}>${text}</a>`;
}

/**
 * A citation list. items: [{ label, url?, licence?, note? }]
 * @param {readonly (Citation | null | undefined)[] | null | undefined} items
 */
export function citations(items) {
  const shown = /** @type {Citation[]} */ ((items || []).filter((item) => item && (item.label || item.url)));
  if (!shown.length) return '';
  return html`<ol class="cg-citations">${shown.map((item) => html`<li>${link(item.url, item.label || item.url)}${item.note ? html` – ${item.note}` : ''}${item.licence ? html` <span class="cg-citations__licence">(${item.licence})</span>` : ''}</li>`)}</ol>`;
}

/**
 * A callout. tone: info | warning | danger | success
 * @param {{ title?: Interpolation, body: Interpolation, tone?: string }} options
 */
export function notice({ title, body, tone = 'info' }) {
  return html`<div${attrs({ class: tone === 'info' ? 'cg-notice' : `cg-notice cg-notice--${tone}`, role: tone === 'danger' ? 'alert' : null })}>${title ? html`<strong class="cg-notice__title">${title}</strong>` : ''}<p>${body}</p></div>`;
}

/**
 * A list of pills. items: strings or { label, tone }; empty ones are left out.
 * @param {readonly (string | { label: Interpolation, tone?: string } | null | undefined | false)[] | null | undefined} items
 */
export function badges(items) {
  const shown = (items || []).filter(Boolean);
  if (!shown.length) return '';
  return html`<ul class="cg-badge-list">${shown.map((item) => {
    const { label, tone } = /** @type {{ label: Interpolation, tone?: string }} */ (typeof item === 'string' ? { label: item } : item);
    return html`<li><span${attrs({ class: tone ? `cg-badge cg-badge--${tone}` : 'cg-badge' })}>${label}</span></li>`;
  })}</ul>`;
}

/**
 * A person's portrait with its credit line: "Photo: <author>, <licence>, via Wikimedia Commons",
 * the licence linked to its text and Commons to the file's page. `view` is portraitView() of
 * packages/core/src/portrait.mjs; the image loads lazily inside a fixed 3:4 frame.
 * @param {import('../../../../core/src/portrait.mjs').PortraitView | null | undefined} view
 * @param {{ className?: string }} [options]
 */
export function portrait(view, { className = '' } = {}) {
  if (!view) return '';
  const licence = view.licenceUrl ? link(view.licenceUrl, view.licence, { rel: 'license noopener' }) : html`${view.licence}`;
  return html`<figure${attrs({ class: `cg-portrait ${className}`.trim() })}><span class="cg-portrait__frame"><img${attrs({
    src: view.src, width: String(view.width), height: String(view.height), alt: view.alt, loading: 'lazy', decoding: 'async',
  })}></span><figcaption class="cg-portrait__credit"><span>Photo:</span> ${view.author ? html`${view.author}, ` : ''}${licence}, <span>via</span> ${link(view.source, 'Wikimedia Commons')}</figcaption></figure>`;
}

/**
 * A party name with its swatch. The colour is data from the palette module; only a plain
 * hex colour is written into the style attribute.
 * @param {Interpolation} name
 * @param {string | null} [colour]
 */
export function partyChip(name, colour) {
  if (!name) return '';
  const safe = /^#[0-9a-f]{3,8}$/i.test(String(colour || '')) ? colour : null;
  return html`<span class="cg-party">${safe ? html`<span class="cg-party__swatch"${attrs({ style: `--party-colour:${safe}` })}></span>` : ''}${name}</span>`;
}
