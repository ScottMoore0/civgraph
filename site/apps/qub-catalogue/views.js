/**
 * The Independent QUB Library Search's markup: pure string functions (no DOM, no fetch), so the
 * unit test qub-app.test.mjs checks them and app.js only puts them on the page (rule R12). The
 * shared parts (the pager, the field tables, the copy button, the export bar, the result count)
 * are the search apps' shared templates (packages/ui/search-app/templates.js), drawn with this
 * app's `qs-` classes.
 *
 * Every result and record page links to the record in QUB's catalogue: the condition of QUB's
 * metadata reuse policy. The catalogue is a snapshot (November 2026): nothing here reads as live
 * availability, and nothing borrows QUB's own service labels or marks.
 */
import { escapeHtml as esc } from '../../pkg/core/src/html.js';
import { siteNumber } from '../../pkg/core/src/format.js';
import { qubFormatGroup, QUB_FORMAT_GROUPS } from '../../pkg/core/src/qub-formats.mjs';
import { copyButton, exportBar, fieldTable, pager, resultCount } from '../../pkg/ui/search-app/templates.js';
import { recordPath } from './url-state.js';
import { EXPORT_CAP, LINKS, SNAPSHOT } from './config.js';

/** @typedef {import('./api.js').ResultRow} ResultRow */
/** @typedef {import('./api.js').RecordAnswer} RecordAnswer */
/** @typedef {import('./api.js').StatsAnswer} StatsAnswer */
/** @typedef {import('../../pkg/ui/search-app/templates.js').PagerNav} PagerNav */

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

/** Topic names by letter, from the figures answer (the server's one list, _query.js QUB_TAGS). */
/** @type {Map<string, string>} */
const TAG_NAMES = new Map();
/** @param {StatsAnswer['tags']} tags */
export function setTagNames(tags) {
  for (const t of tags) TAG_NAMES.set(t.tag, t.name);
}
/** @param {string} tag */
export const tagName = (tag) => TAG_NAMES.get(tag) || tag;

/** The topic chips. @param {string[]} tags */
export const tagChips = (tags) => tags.map((t) => `<span class="qs-chip" data-tag="${esc(t)}">${esc(tagName(t))}</span>`).join('');

/** The scope pill: every record in the app is within Civgraph's scope. @param {boolean} inScope */
export const scopePill = (inScope) => (inScope
  ? '<span class="qs-pill">Within Civgraph scope</span>'
  : '<span class="qs-pill qs-pill--out">Outside of Civgraph scope</span>');

/** The format line: a small upper-case label with its icon. @param {string} format */
export function formatLabel(format) {
  const group = qubFormatGroup(format);
  const text = format || 'Other';
  return `<p class="qs-format">${icon(group)}<span>${esc(text)}</span></p>`;
}

/** The snapshot holding line: what the November 2026 catalogue recorded, not live availability. */
export const heldLine = () => `<p class="qs-held">${icon('library')}<span>Held at QUB (${esc(SNAPSHOT)})</span></p>`;

/** The links every page carries: the whole catalogue on the Internet Archive, and QUB Library's own catalogue. */
export const catalogueLinks = () => `<p class="qs-links"><a href="${esc(LINKS.archive)}" target="_blank" rel="noopener">Full QUB catalogue records (all 1.67 million) on the Internet Archive ↗</a>
  <a href="${esc(LINKS.qub)}" target="_blank" rel="noopener">QUB Library’s own catalogue ↗</a></p>`;

/** QUB's Primo permalink for an MMS ID (the same address as the server's qubRecordUrl). @param {string} id */
export const qubRecordLink = (id) => `https://qub.primo.exlibrisgroup.com/discovery/fulldisplay?docid=alma${encodeURIComponent(id)}&context=L&vid=44QSUB_INST%3AQUB&lang=en`;

/* ============================== search page ============================== */

/**
 * One result card: format, title, author, publisher and date, scope and topics, the snapshot
 * holding line, and the link to the record in QUB's catalogue.
 * @param {ResultRow} r
 */
export function resultCard(r) {
  const path = esc(recordPath(r.mmsId));
  const pub = r.imprint || (r.year ? String(r.year) : '');
  return `<li class="qs-card" data-id="${esc(r.mmsId)}">
    ${formatLabel(r.format)}
    <h3 class="qs-card__title"><a href="${path}" data-go="${path}">${esc(r.title)}</a></h3>
    ${r.author ? `<p class="qs-card__author">${esc(r.author)}</p>` : ''}
    ${pub ? `<p class="qs-card__pub">${esc(pub)}</p>` : ''}
    <div class="qs-card__chips">${scopePill(r.inScope)}${tagChips(r.tags)}</div>
    <div class="qs-card__foot">${heldLine()}
      <a class="qs-card__qub" href="${esc(r.qubUrl)}" target="_blank" rel="noopener">QUB catalogue record ↗</a></div>
  </li>`;
}

/**
 * The status line above the results.
 * @param {number | null} total
 * @param {boolean} capped
 */
export function statusLine(total, capped) {
  if (total === null) return '';
  return resultCount(total, { capped, fmt: siteNumber, none: 'No records match. Try fewer words or filters.', noun: ['record', 'records'] });
}

/** The figures line in the search band. @param {StatsAnswer} s */
export const statsLine = (s) => `${siteNumber(s.inScope)} records within Civgraph scope, of the ${siteNumber(s.total)} in QUB Library’s catalogue (${esc(SNAPSHOT)}).`;

/**
 * The topic tick boxes (Civgraph's scope topics).
 * @param {StatsAnswer['tags']} tags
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

/** The export bar (the shared template). */
export const exportBarHtml = () => exportBar({
  cls: 'qs-export', buttonCls: 'qs-btn qs-btn--quiet', resultsId: 'exportResults', resultsLabel: '⭳ Export results (CSV)',
  allId: 'exportAll', allLabel: '⭳ Export all (CSV, Internet Archive) ↗', allHref: LINKS.archive,
  note: `Export results downloads the records matching your search (at most ${siteNumber(EXPORT_CAP)}); Export all is the full QUB catalogue file, all 1.67 million records, on the Internet Archive.`,
});

/* ============================== record page ============================== */

/** One field's value: a list as a list, every value escaped. @param {string | string[] | null | undefined} value */
function value(value) {
  const list = (Array.isArray(value) ? value : [value]).map((v) => String(v ?? '').trim()).filter(Boolean);
  if (!list.length) return '';
  return list.length === 1 ? esc(list[0]) : `<ul>${list.map((v) => `<li>${esc(v)}</li>`).join('')}</ul>`;
}

/**
 * A record page's sections: id, heading and the field table's rows (label, value markup). A section
 * with no field is left out, and the jump menu with it.
 * @param {RecordAnswer} a
 * @returns {Array<{ id: string, title: string, body: string }>}
 */
export function recordSections(a) {
  const it = a.item;
  const table = (/** @type {Array<[string, string]>} */ rows, /** @type {string} */ id) => fieldTable(rows, { cls: 'qs-fields', keepEmpty: false, id: `${id}-table` });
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
    { id: 'qs-held', title: `Held at QUB (${SNAPSHOT})`, body: holdings.length ? `${table(holdings.map((h, i) => [holdings.length > 1 ? `Location ${i + 1}` : 'Location', esc(h)]), 'qs-held')}
      <p class="qs-note">Where QUB Library’s catalogue placed this record in November 2026: not live availability. QUB Library’s own catalogue says where it is now.</p>` : '' },
    { id: 'qs-online', title: 'Online', body: it.online.length ? `<ul class="qs-online">${it.online.map((o) => `<li><a href="${esc(o.url)}" target="_blank" rel="noopener nofollow">${esc(o.label || o.url)} ↗</a></li>`).join('')}</ul>` : '' },
    { id: 'qs-scope', title: 'Civgraph scope', body: `<div class="qs-card__chips">${scopePill(it.inScope)}${tagChips(it.tags)}</div>
      ${it.scopeReason ? `<p class="qs-note">${esc(it.scopeReason)} <span class="qs-muted">(${esc(it.scopeMethod)})</span></p>` : ''}
      <p class="qs-note">“Within Civgraph scope” is Civgraph’s own label, made by rules and review: not QUB’s.</p>` },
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
 * The record page: back to the results and the previous/next pager (when it was opened from
 * them), the format, title and responsibility, the snapshot line, the link to QUB's catalogue,
 * a jump menu, and the sectioned field table.
 * @param {RecordAnswer} a
 * @param {{ back: string, nav: PagerNav | null }} o  back: the results' address
 */
export function recordPage(a, { back, nav }) {
  const it = a.item;
  const sections = recordSections(a);
  const toolbar = `<div class="qs-rec__toolbar">
    <a class="qs-back" href="${esc(back)}" data-go="${esc(back)}">← Back to results</a>
    ${nav ? pager(nav, { cls: 'qs-pager', path: (id) => esc(recordPath(id)), label: 'Results', ends: false, count: (n) => `${siteNumber(n.position || 0)} of ${siteNumber(n.total || 0)}` }) : ''}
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
      ${heldLine()}
      <p class="qs-rec__actions"><a class="qs-btn" href="${esc(a.qubUrl)}" target="_blank" rel="noopener">View this record in QUB Library’s catalogue ↗</a></p>
    </header>
    <div class="qs-rec__body">
      ${jump}
      <div class="qs-rec__sections">
        ${sections.map((s) => `<section class="qs-section" id="${s.id}" aria-labelledby="${s.id}-h" tabindex="-1"><h3 id="${s.id}-h">${esc(s.title)}</h3>${s.body}</section>`).join('\n        ')}
        <section class="qs-section qs-credit" id="qs-source" aria-labelledby="qs-source-h" tabindex="-1"><h3 id="qs-source-h">Source and reuse</h3>
          <p>${esc(a.credit)}</p>
          ${a.sharedSource ? '<p>This record derives at least in part from a shared cataloguing source (such as OCLC WorldCat).</p>' : ''}
          <p><a href="${esc(a.qubUrl)}" target="_blank" rel="noopener">The record in QUB Library’s catalogue ↗</a> is the authoritative version.</p>
          ${catalogueLinks()}
        </section>
      </div>
    </div>
  </article>`;
}

/**
 * The record page for an id this app does not hold (outside Civgraph scope, or not a QUB record).
 * @param {string} id @param {string} back the results' address
 */
export const recordMissing = (id, back) => `<div class="qs-rec__toolbar"><a class="qs-back" href="${esc(back)}" data-go="${esc(back)}">← Back to results</a></div>
  <article class="qs-rec qs-rec--missing"><h2 class="qs-rec__title">Not in this app</h2>
  <p>Record ${esc(id)} is not among the records within Civgraph scope. If it is a QUB record, it is in the full
    catalogue file, and <a href="${esc(qubRecordLink(id))}" target="_blank" rel="noopener">in QUB Library’s catalogue ↗</a>.</p>
  ${catalogueLinks()}</article>`;
