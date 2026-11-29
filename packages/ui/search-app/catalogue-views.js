/**
 * The library catalogue search apps' shared markup (the Independent QUB Library Search,
 * site/apps/qub-catalogue/, and the Irish University Libraries Search, site/apps/library-search/):
 * the format labels and icons, the topic chips and tick boxes, the scope pill, the format tick boxes,
 * a record page's sectioned field tables and its layout (toolbar, header, jump menu, sections), and a
 * record's place in the loaded results. Pure string functions (no DOM, no fetch), drawn with the
 * apps' shared `qs-` classes (assets/ui/search-app.css); moved here from the QUB app's views.js on
 * 28 Nov 2026 with no change to its markup. What differs between the apps (the holding line, the
 * links to a library's catalogue, the credits) each app's views.js passes in. Served at
 * /pkg/ui/search-app/catalogue-views.js (packages/served.json).
 */
import { escapeHtml as esc } from '../../core/src/html.js';
import { siteNumber } from '../../core/src/format.js';
import { qubFormatGroup, QUB_FORMAT_GROUPS } from '../../core/src/qub-formats.mjs';
import { copyButton, fieldTable, pager } from './templates.js';

/** @typedef {import('./templates.js').PagerNav} PagerNav */
/**
 * A catalogue record as the record endpoints answer it (the QUB item shape, which the libraries
 * endpoint shares).
 * @typedef {import('../../types/index.js').ApiV1.QubRecordRecordAnswer['item']} CatalogueItem
 */

/* ============================== icons ============================== */

/** Lucide icons (ISC licence, as the site header's), drawn inline with currentColor. */
const ICON_PATHS = Object.freeze({
  book: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  journal: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/>',
  map: '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/><path d="M15 5.764v15"/><path d="M9 3.236v15"/>',
  manuscript: '<path d="M15 12h-5"/><path d="M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/>',
  video: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18"/><path d="M3 7.5h4"/><path d="M3 12h18"/><path d="M3 16.5h4"/><path d="M17 3v18"/><path d="M17 7.5h4"/><path d="M17 16.5h4"/>',
  other: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  library: '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>',
  filter: '<path d="M3 6h18"/><path d="M7 12h10"/><path d="M10 18h4"/>',
});

/** An inline Lucide icon. @param {keyof typeof ICON_PATHS} name */
export const icon = (name) => `<svg aria-hidden="true" class="qs-icon" data-icon="lucide" data-icon-name="${name}" width="16" height="16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24">${ICON_PATHS[name]}</svg>`;

/* ============================== small parts ============================== */

/** Topic names by letter, from the figures answer (the server's one list, qub/_query.js QUB_TAGS). */
/** @type {Map<string, string>} */
const TAG_NAMES = new Map();
/** @param {Array<{ tag: string, name: string }>} tags */
export function setTagNames(tags) {
  for (const t of tags) TAG_NAMES.set(t.tag, t.name);
}
/** @param {string} tag */
export const tagName = (tag) => TAG_NAMES.get(tag) || tag;

/** The topic chips. @param {string[]} tags */
export const tagChips = (tags) => tags.map((t) => `<span class="qs-chip" data-tag="${esc(t)}">${esc(tagName(t))}</span>`).join('');

/** The scope pill: every record in the apps is within Civgraph's scope. @param {boolean} inScope */
export const scopePill = (inScope) => (inScope
  ? '<span class="qs-pill">Within Civgraph scope</span>'
  : '<span class="qs-pill qs-pill--out">Outside of Civgraph scope</span>');

/** The format line: a small upper-case label with its icon. @param {string} format */
export function formatLabel(format) {
  const group = qubFormatGroup(format);
  const text = format || 'Other';
  return `<p class="qs-format">${icon(group)}<span>${esc(text)}</span></p>`;
}

/**
 * The topic tick boxes (Civgraph's scope topics).
 * @param {Array<{ tag: string, name: string }>} tags
 * @param {string[]} selected
 */
export function tagFilters(tags, selected) {
  return tags.map((t) => `<label class="qs-check"><input type="checkbox" name="tag" value="${esc(t.tag)}"${selected.includes(t.tag) ? ' checked' : ''}>
    <span>${esc(t.name)}</span></label>`).join('');
}

/** The format tick boxes. @param {string[]} selected */
export function formatFilters(selected) {
  return QUB_FORMAT_GROUPS.map((g) => `<label class="qs-check"><input type="checkbox" name="format" value="${esc(g.id)}"${selected.includes(g.id) ? ' checked' : ''}>
    ${icon(g.id)}<span>${esc(g.label)}</span></label>`).join('');
}

/* ============================== record page ============================== */

/** One field's value: a list as a list, every value escaped. @param {string | string[] | null | undefined} value */
export function fieldValue(value) {
  const list = (Array.isArray(value) ? value : [value]).map((v) => String(v ?? '').trim()).filter(Boolean);
  if (!list.length) return '';
  return list.length === 1 ? esc(list[0]) : `<ul>${list.map((v) => `<li>${esc(v)}</li>`).join('')}</ul>`;
}

/** @typedef {{ id: string, title: string, body: string }} RecordSection */

/**
 * A record page's sections: id, heading and the field table's rows (label, value markup). A section
 * with no field is left out, and the jump menu with it.
 * @param {CatalogueItem} it
 * @param {{ heldTitle: string, heldNote: string, scopeNote: string }} words  the holdings section's heading and
 *   note (what the library's catalogue recorded at the harvest, not live availability), and the note that the scope
 *   label is Civgraph's own
 * @returns {RecordSection[]}
 */
export function recordSections(it, { heldTitle, heldNote, scopeNote }) {
  const table = (/** @type {Array<[string, string]>} */ rows, /** @type {string} */ id) => fieldTable(rows, { cls: 'qs-fields', keepEmpty: false, id: `${id}-table` });
  const value = fieldValue;
  const contributors = it.contributors.map((c) => (c.role ? `${c.name} (${c.role})` : c.name));
  const holdings = it.holdings.map((h) => [h.library, h.location, h.callNumber].filter(Boolean).join(' · ')).filter(Boolean);
  const sections = [
    { id: 'qs-names', title: 'Title and names', body: table([
      ['Title', value(it.title)], ['Author', value(it.author)], ['Other names', value(contributors)],
      ['Uniform title', value(it.uniformTitle)], ['Other titles', value(it.variantTitles)], ['Edition', value(it.edition)],
    ], 'qs-names') },
    { id: 'qs-publication', title: 'Publication', body: table([
      ['Published', value(it.imprint)], ['Date', value(it.dateText || (it.year ? String(it.year) : ''))],
      ['Physical description', value(it.extent)], ['Format', value(it.format)], ['Language', value(it.language)], ['Series', value(it.series)],
    ], 'qs-publication') },
    { id: 'qs-content', title: 'Content and subjects', body: table([
      ['Summary', value(it.summary)], ['Contents', value(it.contents)], ['Notes', value(it.notes)],
      ['Subjects', value(it.subjects)], ['Places', value(it.places)],
    ], 'qs-content') },
    { id: 'qs-identifiers', title: 'Identifiers and classification', body: table([
      ['ISBN', value(it.isbn)], ['ISSN', value(it.issn)], ['OCLC number', value(it.oclc)], ['Government document number', value(it.govDocNumber)],
      ['Library of Congress class', value(it.lcClass)], ['Dewey class', value(it.dewey)], ['Shelf mark', value(it.shelfMark)],
      ['MMS ID', it.mmsId ? `<span class="qs-id">${esc(it.mmsId)}</span> ${copyButton({ cls: 'qs-copy', value: it.mmsId, label: 'Copy', title: 'Copy the MMS ID', aria: 'Copy the record’s MMS ID to the clipboard' })}` : ''],
    ], 'qs-identifiers') },
    { id: 'qs-held', title: heldTitle, body: holdings.length ? `${table(holdings.map((h, i) => [holdings.length > 1 ? `Location ${i + 1}` : 'Location', esc(h)]), 'qs-held')}
      <p class="qs-note">${esc(heldNote)}</p>` : '' },
    { id: 'qs-online', title: 'Online', body: it.online.length ? `<ul class="qs-online">${it.online.map((o) => `<li><a href="${esc(o.url)}" target="_blank" rel="noopener nofollow">${esc(o.label || o.url)} ↗</a></li>`).join('')}</ul>` : '' },
    { id: 'qs-scope', title: 'Civgraph scope', body: `<div class="qs-card__chips">${scopePill(it.inScope)}${tagChips(it.tags)}</div>
      ${it.scopeReason ? `<p class="qs-note">${esc(it.scopeReason)} <span class="qs-muted">(${esc(it.scopeMethod)})</span></p>` : ''}
      <p class="qs-note">${esc(scopeNote)}</p>` },
  ];
  return sections.filter((s) => s.body);
}

/**
 * Where a record sits in the loaded results: its neighbours for the pager.
 * @param {string[]} ids  the loaded results, in order
 * @param {string} id
 * @param {number | null} total  the search's count, when known
 * @returns {PagerNav | null}  null when the record is not among them (a link from elsewhere)
 */
export function resultsNav(ids, id, total) {
  const i = ids.indexOf(id);
  if (i < 0) return null;
  return { prev: ids[i - 1] ?? null, next: ids[i + 1] ?? null, position: i + 1, total: total ?? ids.length };
}

/**
 * A record page: back to the results and the previous/next pager (when it was opened from them),
 * the header (format, title, responsibility, then the app's lines), a jump menu, the sections and
 * the source section last.
 * @param {CatalogueItem} it
 * @param {object} o
 * @param {string} o.back        the results' address
 * @param {PagerNav | null} o.nav
 * @param {(id: string) => string} o.path  a neighbour's address, safe for an attribute
 * @param {string} o.headExtra   markup after the title in the header (the holding line, the catalogue link)
 * @param {RecordSection[]} o.sections
 * @param {string} o.source      the "Source and reuse" section's body (markup)
 */
export function recordLayout(it, { back, nav, path, headExtra, sections, source }) {
  const toolbar = `<div class="qs-rec__toolbar">
    <a class="qs-back" href="${esc(back)}" data-go="${esc(back)}">← Back to results</a>
    ${nav ? pager(nav, { cls: 'qs-pager', path, label: 'Results', ends: false, count: (n) => `${siteNumber(n.position || 0)} of ${siteNumber(n.total || 0)}` }) : ''}
  </div>`;
  const jump = `<nav class="qs-jump" aria-labelledby="qs-jump-h"><p id="qs-jump-h" class="qs-jump__title">On this page</p><ul>${
    sections.map((s) => `<li><a href="#${s.id}" data-jump="${s.id}">${esc(s.title)}</a></li>`).join('')
  }<li><a href="#qs-source" data-jump="qs-source">Source and reuse</a></li></ul></nav>`;
  return `${toolbar}
  <article class="qs-rec">
    <header class="qs-rec__head">
      ${formatLabel(it.format)}
      <h2 class="qs-rec__title" tabindex="-1">${esc(it.title)}</h2>
      ${it.responsibility ? `<p class="qs-rec__resp">${esc(it.responsibility)}</p>` : ''}
      ${headExtra}
    </header>
    <div class="qs-rec__body">
      ${jump}
      <div class="qs-rec__sections">
        ${sections.map((s) => `<section class="qs-section" id="${s.id}" aria-labelledby="${s.id}-h" tabindex="-1"><h3 id="${s.id}-h">${esc(s.title)}</h3>${s.body}</section>`).join('\n        ')}
        <section class="qs-section qs-credit" id="qs-source" aria-labelledby="qs-source-h" tabindex="-1"><h3 id="qs-source-h">Source and reuse</h3>
          ${source}
        </section>
      </div>
    </div>
  </article>`;
}
