/**
 * The pieces the two component modules share (index.js and record.js): the rule for an empty
 * value, a safe link and one citation's markup. Here so that neither module imports the other;
 * index.js re-exports link().
 */
import { SafeHtml, attrs, html } from '../../../../core/src/html.js';
import { aroundLink, safeUrl } from '../../../../core/src/format.js';

/**
 * @typedef {import('../../../../core/src/html.js').Interpolation} Interpolation
 * @typedef {{ label?: string | null | undefined, linked?: string | null | undefined, url?: string | null | undefined, licence?: string | null | undefined, note?: string | null | undefined }} Citation
 */

/**
 * Whether a value is worth a row: not null, undefined, '', false or an empty array.
 * @param {unknown} value
 */
export const present = (value) => value !== null && value !== undefined && value !== '' && value !== false
  && !(Array.isArray(value) && !value.length)
  // html`` that rendered nothing (a join of no items) is as empty as ''.
  && !(value instanceof SafeHtml && value.value === '');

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
 * One citation's markup, the content of its list item: the label (linked, or only its `linked` part), the note, the licence.
 * @param {Citation} item
 */
export function citationLine(item) {
  const [before, linked, after] = aroundLink(item.label || '', item.linked);
  return html`${linked ? html`${before}${link(item.url, linked)}${after}` : link(item.url, item.label || item.url)}${item.note ? html` – ${item.note}` : ''}${item.licence ? html` <span class="cg-citations__licence">(${item.licence})</span>` : ''}`;
}
