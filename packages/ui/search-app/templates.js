/**
 * The search apps' shared markup: the record page's field table and previous/next pager, the copy
 * button, the export bar and the result count. Pure string functions (no DOM, no fetch), so the
 * server render (packages/api/src/handlers/proni/page.js, through the PRONI record view), the
 * browser apps and the unit tests all write the same markup. Served at
 * /pkg/ui/search-app/templates.js (packages/served.json).
 *
 * Every function takes the app's class names, so each app keeps its own stylesheet (the Independent
 * PRONI Search draws `ps-*`, the Independent QUB Library Search `qs-*`): the look is the app's
 * config, the markup and behaviour are written once.
 */
import { escapeHtml as esc } from '../../core/src/html.js';

/**
 * Where a record sits among its neighbours: its siblings in an archive (PRONI's `nav`), or its
 * place in the loaded search results (QUB). A missing target draws a disabled button.
 * @typedef {{ first?: string | null, last?: string | null, prev?: string | null, next?: string | null, total?: number, position?: number }} PagerNav
 */

/** The pager's button labels. */
export const PAGER_LABELS = Object.freeze({ first: '« First', prev: '‹ Previous', next: 'Next ›', last: 'Last »' });

/**
 * The previous/next pager of a record page.
 * @param {PagerNav} nav
 * @param {object} options
 * @param {string} options.cls            the pager's class (its buttons are `<cls>__btn`, the count `<cls>__count`)
 * @param {(id: string) => string} options.path   a neighbour's address (already safe to put in an attribute)
 * @param {string} options.label          the navigation's accessible name
 * @param {(nav: PagerNav) => string} [options.count]  the count's text (default "3 of 120")
 * @param {boolean} [options.ends]        draw First and Last (default true)
 * @param {Partial<typeof PAGER_LABELS>} [options.labels]
 */
export function pager(nav, { cls, path, label, count = (n) => `${n.position || 0} of ${n.total || 0}`, ends = true, labels = {} }) {
  const text = { ...PAGER_LABELS, ...labels };
  const btn = (/** @type {string} */ name, /** @type {string | null | undefined} */ target, /** @type {boolean} */ disabled) => disabled || !target
    ? `<span class="${cls}__btn is-disabled">${name}</span>`
    : `<a class="${cls}__btn" href="${path(target)}" data-go="${path(target)}">${name}</a>`;
  return `<div class="${cls}" role="navigation" aria-label="${esc(label)}">
    ${ends ? `${btn(text.first, nav.first, !nav.prev)}
    ` : ''}${btn(text.prev, nav.prev, !nav.prev)}
    <span class="${cls}__count">${esc(count(nav))}</span>
    ${btn(text.next, nav.next, !nav.next)}${ends ? `
    ${btn(text.last, nav.last, !nav.next)}` : ''}
  </div>`;
}

/**
 * A record's field table: one row per field, the label as a row header. Values are markup the
 * caller has already escaped (a field may hold a link or a copy button).
 * @param {Array<[string, string | null | undefined]>} rows  [label markup, value markup]
 * @param {{ cls: string, keepEmpty?: boolean, id?: string }} options  keepEmpty: draw a field with no value as an empty row (PRONI's table always lists its fields)
 */
export function fieldTable(rows, { cls, keepEmpty = true, id }) {
  const kept = keepEmpty ? rows : rows.filter(([, v]) => v);
  if (!kept.length) return '';
  return `<table class="${cls}"${id ? ` id="${esc(id)}"` : ''}><tbody>${
    kept.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v || ''}</td></tr>`).join('')
  }</tbody></table>`;
}

/**
 * A copy-to-clipboard button: the app's controller (controller.js bindCopy) copies `data-copy`.
 * @param {{ cls: string, value: string, label: string, title: string, aria: string }} b  label is markup
 */
export const copyButton = ({ cls, value, label, title, aria }) => `<button type="button" class="${cls}" data-copy="${esc(value)}" title="${esc(title)}" aria-label="${esc(aria)}">${label}</button>`;

/**
 * The export bar: a button that downloads the current search's matches (enabled by the controller
 * when there is a search), a link to the whole catalogue (when there is one file of it), and a note.
 * @param {{ cls: string, buttonCls: string, resultsId: string, resultsLabel: string, allId?: string, allLabel?: string, allHref?: string, note: string, noteId?: string }} b  labels are markup
 */
export const exportBar = (b) => `<div class="${b.cls}">
  <button type="button" id="${esc(b.resultsId)}" class="${b.buttonCls}" disabled>${b.resultsLabel}</button>
  ${b.allHref ? `<a id="${esc(b.allId || '')}" class="${b.buttonCls}" href="${esc(b.allHref)}" target="_blank" rel="noopener">${b.allLabel || ''}</a>
  ` : ''}<span class="${b.cls}__note"${b.noteId ? ` id="${esc(b.noteId)}"` : ''}>${esc(b.note)}</span>
</div>`;

/**
 * The result count of the status line: "No matching records.", "1 result", "More than 10,000 results".
 * @param {number} n
 * @param {{ capped?: boolean, fmt: (n: number) => string, none?: string, noun?: [string, string] }} options
 */
export function resultCount(n, { capped = false, fmt, none = 'No matching records.', noun = ['result', 'results'] }) {
  if (!n && !capped) return none;
  return capped ? `More than ${fmt(n)} ${noun[1]}` : `${fmt(n)} ${n === 1 ? noun[0] : noun[1]}`;
}
