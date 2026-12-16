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
import { exportBar, resultCount } from '../../pkg/ui/search-app/templates.js';
import {
  formatFilters, formatLabel, icon, recordLayout, recordSections as sharedSections, resultsNav, scopePill, setTagNames, tagChips,
  tagFilters, tagName,
} from '../../pkg/ui/search-app/catalogue-views.js';
import { recordPath } from './url-state.js';
import { EXPORT_CAP, LINKS, SNAPSHOT } from './config.js';

/** @typedef {import('./api.js').ResultRow} ResultRow */
/** @typedef {import('./api.js').RecordAnswer} RecordAnswer */
/** @typedef {import('./api.js').StatsAnswer} StatsAnswer */
/** @typedef {import('../../pkg/ui/search-app/templates.js').PagerNav} PagerNav */

// The parts the library search apps share (packages/ui/search-app/catalogue-views.js), as this app has always exported them.
export { formatFilters, formatLabel, icon, resultsNav, scopePill, setTagNames, tagChips, tagFilters, tagName };

/* ============================== small parts ============================== */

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

/** The export bar (the shared template). */
export const exportBarHtml = () => exportBar({
  cls: 'qs-export', buttonCls: 'qs-btn qs-btn--quiet', resultsId: 'exportResults', resultsLabel: '⭳ Export results (CSV)',
  allId: 'exportAll', allLabel: '⭳ Export all (CSV, Internet Archive) ↗', allHref: LINKS.archive,
  note: `Export results downloads the records matching your search (at most ${siteNumber(EXPORT_CAP)}); Export all is the full QUB catalogue file, all 1.67 million records, on the Internet Archive.`,
});

/* ============================== record page ============================== */

/**
 * A record page's sections (the shared ones, with QUB's holdings heading and notes).
 * @param {RecordAnswer} a
 */
export const recordSections = (a) => sharedSections(a.item, {
  heldTitle: `Held at QUB (${SNAPSHOT})`,
  heldNote: 'Where QUB Library’s catalogue placed this record in November 2026: not live availability. QUB Library’s own catalogue says where it is now.',
  scopeNote: '“Within Civgraph scope” is Civgraph’s own label, made by rules and review: not QUB’s.',
});

/**
 * The record page: back to the results and the previous/next pager (when it was opened from
 * them), the format, title and responsibility, the snapshot line, the link to QUB's catalogue,
 * a jump menu, and the sectioned field table.
 * @param {RecordAnswer} a
 * @param {{ back: string, nav: PagerNav | null }} o  back: the results' address
 */
export function recordPage(a, { back, nav }) {
  return recordLayout(a.item, {
    back, nav, path: (id) => esc(recordPath(id)), sections: recordSections(a),
    headExtra: `${heldLine()}
      <p class="qs-rec__actions"><a class="qs-btn" href="${esc(a.qubUrl)}" target="_blank" rel="noopener">View this record in QUB Library’s catalogue ↗</a></p>`,
    source: `<p>${esc(a.credit)}</p>
          ${a.sharedSource ? '<p>This record derives at least in part from a shared cataloguing source (such as OCLC WorldCat).</p>' : ''}
          <p data-i18n-phrase><a href="${esc(a.qubUrl)}" target="_blank" rel="noopener">The record in QUB Library’s catalogue ↗</a> is the authoritative version.</p>
          ${catalogueLinks()}`,
  });
}

/**
 * The record page for an id this app does not hold (outside Civgraph scope, or not a QUB record).
 * @param {string} id @param {string} back the results' address
 */
export const recordMissing = (id, back) => `<div class="qs-rec__toolbar"><a class="qs-back" href="${esc(back)}" data-go="${esc(back)}">← Back to results</a></div>
  <article class="qs-rec qs-rec--missing"><h2 class="qs-rec__title">Not in this app</h2>
  <p data-i18n-phrase>Record ${esc(id)} is not among the records within Civgraph scope. If it is a QUB record, it is in the full
    catalogue file, and <a href="${esc(qubRecordLink(id))}" target="_blank" rel="noopener">in QUB Library’s catalogue ↗</a>.</p>
  ${catalogueLinks()}</article>`;
