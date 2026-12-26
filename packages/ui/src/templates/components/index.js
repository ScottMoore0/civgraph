/**
 * Small templates shared by the record pages: facts, data table, citations, notice, badges,
 * party chip, and (record.js) the record-page anatomy. Each returns html`` (escaped by default)
 * and matches a stylesheet in assets/ui/components/.
 */
import { attrs, html } from '../../../../core/src/html.js';
import { dateText } from '../../../../core/src/format.js';
import { citationLine, link, present } from './parts.js';

export { link };
export * from './record.js';

/**
 * @typedef {import('../../../../core/src/html.js').Interpolation} Interpolation
 * @typedef {Interpolation[] | { cells: readonly Interpolation[], className?: string | null }} TableRow
 *   one row of dataTable: its cells, or its cells with a class
 * @typedef {import('./parts.js').Citation} Citation
 */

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
 * columns: [{ label, num?: boolean, rowHeader?: boolean, className?: string }]; a column's
 *   className is set on its header and every cell (cg-table__nowrap: table.css)
 * rows: arrays of cells (strings, numbers or html``), one per column; or { cells, className }
 * cards: below 600 px each row becomes a card, its cells labelled by their column (the
 *   cg-table--cards class and a data-label on every body cell), so it never scrolls sideways
 * @param {{ caption?: string, columns: Array<{ label: string, num?: boolean, rowHeader?: boolean, className?: string }>, rows: readonly TableRow[] | null | undefined, className?: string, label?: string, cards?: boolean }} options
 */
export function dataTable({ caption, columns, rows, className = '', label, cards = false }) {
  if (!rows?.length) return '';
  const colClass = (/** @type {{ num?: boolean, className?: string }} */ c) => [c.num ? 'cg-num' : '', c.className || ''].filter(Boolean).join(' ') || null;
  const head = html`<thead><tr>${columns.map((c) => html`<th scope="col"${attrs({ class: colClass(c) })}>${c.label}</th>`)}</tr></thead>`;
  const body = rows.map((row) => {
    const cells = Array.isArray(row) ? row : row.cells;
    return html`<tr${attrs({ class: Array.isArray(row) ? null : row.className || null })}>${cells.map((cell, i) => {
      const col = /** @type {{ label?: string, num?: boolean, rowHeader?: boolean, className?: string }} */ (columns[i] || {});
      const cellAttrs = attrs({ class: colClass(col), 'data-label': cards ? col.label || null : null });
      return col.rowHeader ? html`<th scope="row"${cellAttrs}>${cell}</th>` : html`<td${cellAttrs}>${cell}</td>`;
    })}</tr>`;
  });
  return html`<div class="cg-table-wrap"${attrs({ role: label ? 'region' : null, 'aria-label': label || null, tabindex: label ? '0' : null })}><table${attrs({ class: `cg-table${cards ? ' cg-table--cards' : ''} ${className}`.trim() })}>${caption ? html`<caption>${caption}</caption>` : ''}${head}<tbody>${body}</tbody></table></div>`;
}

/**
 * A citation list. items: [{ label, url?, licence?, note? }]
 * @param {readonly (Citation | null | undefined)[] | null | undefined} items
 */
export function citations(items) {
  const shown = /** @type {Citation[]} */ ((items || []).filter((item) => item && (item.label || item.url)));
  if (!shown.length) return '';
  return html`<ol class="cg-citations">${shown.map((item) => html`<li>${citationLine(item)}</li>`)}</ol>`;
}

/**
 * One quotation with its source, as data/catalogue/election-context-quotations.json holds it and
 * scripts/lib/election-about.mjs hands it on, its licence spelt out so that no copy loses it.
 * @typedef {object} Quotation
 * @property {'wikipedia' | 'uk-commons' | 'ni-commons' | 'dail' | 'official-report' | 'book'} source
 * @property {string} text  copied exactly; … marks a cut
 * @property {string} by  the speaker or author
 * @property {string} [role]  the party or office the speaker held then
 * @property {string} work  the article, debates or book
 * @property {string} [editor]  the editor of a book whose chapters have authors of their own
 * @property {string} [publisher]
 * @property {string} [date]
 * @property {string} [column]  as printed: "354" or "1039–1040"
 * @property {string} [page]
 * @property {number} [revision]  the Wikipedia revision quoted
 * @property {string} [url]  where it can be read; a book may have none
 * @property {{ name: string, url?: string }} licence
 */

/** "column 354", "pages 22–23", or nothing. @param {string} word @param {string | undefined} value */
const placeInWork = (word, value) => (value ? html`, <span>${/\d\D+\d/.test(value) ? `${word}s` : word}</span> ${value}` : '');

/**
 * A quotation's source line: Wikipedia is named first and its exact revision linked; a speech has its
 * speaker, party, day and column; a book its author, editor, publisher, year and page. The licence
 * comes last, linked.
 * @param {Quotation} q
 */
function quotationSource(q) {
  const { licence } = q;
  const terms = html`<span class="cg-quotation__licence">${licence.url ? link(licence.url, licence.name, { rel: 'license noopener' }) : html`<span>${licence.name}</span>`}</span>`;
  const work = q.url ? link(q.url, q.work) : q.work;
  if (q.source === 'wikipedia') return html`Wikipedia, “${work}”, <span>revision</span> ${String(q.revision)}. ${terms}`;
  const report = q.source === 'official-report';
  const who = report ? '' : html`${q.by}${q.role ? ` (${q.role})` : ''}, `;
  const book = [q.editor, report ? q.by : q.publisher].filter(Boolean).map((name) => `, ${name}`).join('');
  return html`${who}${work}${book}${q.date ? `, ${dateText(q.date)}` : ''}${placeInWork('column', q.column)}${placeInWork('page', q.page)}. ${terms}`;
}

/**
 * Quotations, each with its source line under it.
 * @param {readonly Quotation[] | null | undefined} list
 */
export function quotations(list) {
  if (!list?.length) return '';
  return html`${list.map((q) => html`<figure class="cg-quotation"><blockquote class="cg-citation-block"${attrs({ cite: q.url || null })}><p>${q.text}</p></blockquote><figcaption class="cg-quotation__source">${quotationSource(q)}</figcaption></figure>`)}`;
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
 * @param {string | null} [partyId]  the party's record, for a page that links the chip (Elections app party-links.js)
 */
export function partyChip(name, colour, partyId) {
  if (!name) return '';
  const safe = /^#[0-9a-f]{3,8}$/i.test(String(colour || '')) ? colour : null;
  return html`<span class="cg-party"${attrs({ 'data-party-id': partyId || null })}>${safe ? html`<span class="cg-party__swatch"${attrs({ style: `--party-colour:${safe}` })}></span>` : ''}${name}</span>`;
}
