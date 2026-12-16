/**
 * The Irish University Libraries Search's markup: pure string functions (no DOM, no fetch), so the
 * unit test library-app.test.mjs checks them and app.js only puts them on the page (rule R12). The
 * record page's sections, the format labels, the topic and format filters and the scope pill are the
 * library apps' shared views (packages/ui/search-app/catalogue-views.js), the pager, field tables,
 * export bar and result count the search apps' shared templates, all drawn with the `qs-` classes.
 *
 * One result is one title: the records of one publication from several libraries, grouped by the
 * build (scripts/records/library/combine.py). A card and a record page show ONE library's record,
 * as that library catalogued it, and say whose it is; the "Held by" list names every library that
 * holds the title, each linking to its own record in that library's catalogue (QUB's reuse
 * condition, and the courtesy for the others). The catalogues are snapshots: nothing here reads as
 * live availability. The libraries' names and credits are data (the figures answer).
 */
import { escapeHtml as esc } from '../../pkg/core/src/html.js';
import { siteNumber } from '../../pkg/core/src/format.js';
import { exportBar, fieldTable, resultCount } from '../../pkg/ui/search-app/templates.js';
import {
  formatFilters, formatLabel, icon, recordLayout, recordSections, resultsNav, scopePill, setTagNames, tagChips, tagFilters, tagName,
} from '../../pkg/ui/search-app/catalogue-views.js';
import { keyPath, recordKey, recordPath, SOURCES_PATH } from './url-state.js';
import { EXPORT_CAP } from './config.js';

/** @typedef {import('./api.js').ResultRow} ResultRow */
/** @typedef {import('./api.js').RecordAnswer} RecordAnswer */
/** @typedef {import('./api.js').StatsAnswer} StatsAnswer */
/** @typedef {import('./api.js').Library} Library */
/** @typedef {import('./api.js').LibraryCount} LibraryCount */
/** @typedef {import('../../pkg/ui/search-app/templates.js').PagerNav} PagerNav */

export { formatFilters, resultsNav, setTagNames, tagFilters, tagName };

/* ============================== the libraries ============================== */

/** The libraries by id, from the figures answer (lib_source: the build's one list). @type {Map<string, Library>} */
const LIBRARIES = new Map();
/** @param {Library[]} libraries */
export function setLibraries(libraries) {
  for (const l of libraries) LIBRARIES.set(l.id, l);
}
/** A library's short name ("QUB", "UL"), or its id before the figures arrive. @param {string} id */
export const libraryShort = (id) => LIBRARIES.get(id)?.short || id.toUpperCase();
/** A library's name ("Glucksman Library, University of Limerick"). @param {string} id */
export const libraryName = (id) => LIBRARIES.get(id)?.library || libraryShort(id);

/**
 * The "Held by" list: every library holding the title, each a link to its own record in that
 * library's catalogue.
 * @param {ResultRow['heldBy']} heldBy
 */
export function heldByList(heldBy) {
  return `<p class="qs-held qs-heldby">${icon('library')}<span>Held by</span></p>
    <ul class="qs-heldby__list">${heldBy.map((h) => `<li><a href="${esc(h.holdingUrl)}" target="_blank" rel="noopener" title="${esc(`The record in ${libraryName(h.library)}’s catalogue`)}">${esc(libraryShort(h.library))} ↗</a></li>`).join('')}</ul>`;
}

/* ============================== search page ============================== */

/**
 * One result card: format, title, author, publisher and date, whose record it shows, scope and
 * topics, and the "Held by" list.
 * @param {ResultRow} r
 */
export function resultCard(r) {
  const path = esc(recordPath(r.library, r.mmsId));
  const pub = r.imprint || (r.year ? String(r.year) : '');
  return `<li class="qs-card" data-id="${esc(recordKey(r.library, r.mmsId))}">
    ${formatLabel(r.format)}
    <h3 class="qs-card__title"><a href="${path}" data-go="${path}">${esc(r.title)}</a></h3>
    ${r.author ? `<p class="qs-card__author">${esc(r.author)}</p>` : ''}
    ${pub ? `<p class="qs-card__pub">${esc(pub)}</p>` : ''}
    <p class="qs-card__from">${esc(`Record from ${libraryShort(r.library)}`)}</p>
    <div class="qs-card__chips">${scopePill(true)}${tagChips(r.tags)}</div>
    <div class="qs-card__foot">${heldByList(r.heldBy)}</div>
  </li>`;
}

/**
 * The status line above the results.
 * @param {number | null} total
 * @param {boolean} capped
 */
export function statusLine(total, capped) {
  if (total === null) return '';
  return resultCount(total, { capped, fmt: siteNumber, none: 'No titles match. Try fewer words or filters.', noun: ['title', 'titles'] });
}

/** The figures line in the search band. @param {StatsAnswer} s */
export const statsLine = (s) => `${siteNumber(s.works)} titles within Civgraph scope from ${siteNumber(s.libraries.length)} university library catalogues (${siteNumber(s.records)} records; ${siteNumber(s.multiHeld)} titles held by more than one library).`;

/**
 * The library tick boxes, each with its count: for the current search when known (what ticking it
 * alone would show), else the titles the library holds.
 * @param {Library[]} libraries
 * @param {string[]} selected
 * @param {LibraryCount[]} [counts]
 */
export function libraryFilters(libraries, selected, counts = []) {
  return libraries.map((l) => {
    const c = counts.find((x) => x.library === l.id);
    let n = siteNumber(c ? c.n : l.works);
    if (c?.capped) n = `more than ${n}`;
    return `<label class="qs-check"><input type="checkbox" name="lib" value="${esc(l.id)}"${selected.includes(l.id) ? ' checked' : ''}>
    <span>${esc(l.name)} <span class="qs-count" data-lib-count="${esc(l.id)}">(${esc(n)})</span></span></label>`;
  }).join('');
}

/** The export bar (the shared template; there is no one file of the whole catalogues). */
export const exportBarHtml = () => exportBar({
  cls: 'qs-export', buttonCls: 'qs-btn qs-btn--quiet', resultsId: 'exportResults', resultsLabel: '⭳ Export results (CSV)',
  note: `Export results downloads every library’s record of the titles matching your search (at most ${siteNumber(EXPORT_CAP)} records), each with its link to the library’s own catalogue.`,
});

/* ============================== record page ============================== */

/**
 * The "Held by" section of a record page: every library that holds the title, its record here (this
 * one marked) and its record in the library's own catalogue.
 * @param {RecordAnswer} a
 */
export function heldBySection(a) {
  const rows = a.heldBy.map((h) => {
    const self = h.library === a.library.id && h.mmsId === a.item.mmsId;
    const here = self ? '<span class="qs-muted">This record</span>' : `<a href="${esc(h.url)}" data-go="${esc(h.url)}">${esc(`${h.short}’s record`)}</a>`;
    return /** @type {[string, string]} */ ([esc(h.name), `${here} · <a href="${esc(h.holdingUrl)}" target="_blank" rel="noopener">${esc(`In ${h.short}’s catalogue`)} ↗</a>`]);
  });
  return { id: 'qs-heldby', title: 'Held by', body: fieldTable(rows, { cls: 'qs-fields', keepEmpty: false, id: 'qs-heldby-table' }) };
}

/**
 * The record page: back to the results and the previous/next pager (when it was opened from
 * them), the format, title and responsibility, the snapshot line, the link to the library's
 * catalogue, a jump menu, the "Held by" section and the record's sections.
 * @param {RecordAnswer} a
 * @param {{ back: string, nav: PagerNav | null }} o  back: the results' address
 */
export function recordPage(a, { back, nav }) {
  const lib = a.library;
  const sections = [heldBySection(a), ...recordSections(a.item, {
    heldTitle: `Held at ${lib.short} (${lib.snapshot})`,
    heldNote: `Where ${lib.library}’s catalogue placed this record when it was harvested: not live availability. The library’s own catalogue says where it is now.`,
    scopeNote: `“Within Civgraph scope” is Civgraph’s own label, made by rules and review: not ${lib.short}’s.`,
  })];
  return recordLayout(a.item, {
    back, nav, path: (key) => esc(keyPath(key)), sections,
    headExtra: `<p class="qs-held">${icon('library')}<span>${esc(`Held at ${lib.short} (${lib.snapshot})`)}</span></p>
      <p class="qs-rec__actions"><a class="qs-btn" href="${esc(a.holdingUrl)}" target="_blank" rel="noopener">${esc(`View this record in ${lib.library}’s catalogue`)} ↗</a></p>`,
    source: `<p>${esc(a.credit)}</p>
          ${a.sharedSource ? '<p>This record derives at least in part from a shared cataloguing source (such as OCLC WorldCat).</p>' : ''}
          <p data-i18n-phrase><a href="${esc(a.holdingUrl)}" target="_blank" rel="noopener">The record in ${esc(lib.library)}’s catalogue ↗</a> is the authoritative version.</p>
          <p><a href="${esc(SOURCES_PATH)}" data-go="${esc(SOURCES_PATH)}">The libraries and their credits</a></p>`,
  });
}

/**
 * The record page for a record this app does not hold.
 * @param {string} library @param {string} id @param {string} back the results' address
 */
export const recordMissing = (library, id, back) => `<div class="qs-rec__toolbar"><a class="qs-back" href="${esc(back)}" data-go="${esc(back)}">← Back to results</a></div>
  <article class="qs-rec qs-rec--missing"><h2 class="qs-rec__title">Not in this app</h2>
  <p>${esc(`Record ${id} of ${libraryName(library)} is not among the records within Civgraph scope.`)}</p>
  <p><a href="${esc(SOURCES_PATH)}" data-go="${esc(SOURCES_PATH)}">The libraries and their credits</a></p></article>`;

/* ============================== sources page ============================== */

/**
 * The libraries and their credits: for each, where its records come from, how many are here, and
 * that every record links to its record in the library's own catalogue.
 * @param {StatsAnswer} s
 * @param {string} back the results' address
 */
export function sourcesPage(s, back) {
  const libs = s.libraries.map((l) => `<section class="qs-section qs-source" id="qs-src-${esc(l.id)}" aria-labelledby="qs-src-${esc(l.id)}-h">
      <h3 id="qs-src-${esc(l.id)}-h">${esc(l.name)}</h3>
      ${fieldTable([
        ['Library', esc(l.library)],
        ['Records here', esc(l.catalogueTotal ? `${siteNumber(l.records)} within Civgraph scope, of ${siteNumber(l.catalogueTotal)} in its catalogue` : `${siteNumber(l.records)} within Civgraph scope`)],
        ['Harvested', esc(l.snapshot)],
        ['Credit', esc(l.credit)],
        ['Its catalogue', l.catalogueUrl ? `<a href="${esc(l.catalogueUrl)}" target="_blank" rel="noopener">${esc(`${l.library}’s own catalogue`)} ↗</a>` : ''],
      ], { cls: 'qs-fields', keepEmpty: false, id: `qs-src-${l.id}-table` })}
    </section>`).join('\n    ');
  return `<div class="qs-rec__toolbar"><a class="qs-back" href="${esc(back)}" data-go="${esc(back)}">← Back to results</a></div>
  <article class="qs-rec qs-sources">
    <header class="qs-rec__head"><h2 class="qs-rec__title" tabindex="-1">The libraries and their credits</h2></header>
    <p>Each record is the library’s own catalogue record, harvested from its public catalogue, with a link to the record in that catalogue. Holdings are as harvested, not live availability.</p>
    <p>Records with the same OCLC number, ISBN, LCCN or ISSN, or else the same title, first author, year, format and page count, are shown as one title.</p>
    ${libs}
  </article>`;
}
