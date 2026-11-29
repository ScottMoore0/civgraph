/**
 * Closest results and records (/elections/records/; Elections benchmark improvement 10, approved
 * 29 Nov 2026): the extracts' records table as one table a list, each figure linked to its contest
 * and its first source named. The lists' words and order are lib/records.js.
 */
import { appUrl, esc, fmtDate, fmtInt, fmtPct } from '../lib/format.js';
import { personAppUrl } from '../lib/place-urls.js';
import { RECORDS_TEXT as T, RECORD_LISTS, ranks } from '../lib/records.js';

/**
 * @typedef {import('../lib/tables.js').RecordsTable} RecordsTable
 * @typedef {import('../lib/tables.js').RecordRow} RecordRow
 */

/** @param {number} v @param {'votes' | 'count' | 'pct'} unit */
const figure = (v, unit) => (unit === 'pct' ? fmtPct(v) : Number.isInteger(v) ? fmtInt(v) : fmtInt(Number(v.toFixed(2))));

/**
 * The records page's sections.
 * @param {RecordsTable | null} table
 */
export function recordsHtml(table) {
  if (!table) return `<p class="cg-notice cg-notice--warning">${esc(T.none)}</p>`;
  const nav = `<nav aria-label="${esc(T.title)}"><ul class="el-inline-list">${[...RECORD_LISTS.map((l) => l.key), 'longestCareers'].map((k) => `<li><a href="#el-rec-${k}">${esc(T[/** @type {keyof typeof T} */ (k)])}</a></li>`).join('')}</ul></nav>`;
  const lists = RECORD_LISTS.map(({ key, unit }) => {
    /** @type {RecordRow[]} */
    const rows = table[key] || [];
    const rk = ranks(rows);
    return `<section aria-labelledby="el-rec-${key}" data-record="${key}"><h2 id="el-rec-${key}">${esc(T[key])}</h2>
      <p class="el-muted">${esc(T[/** @type {keyof typeof T} */ (`${key}About`)])}</p>
      <div class="cg-table-wrap"><table class="cg-table cg-table--compact el-records">
        <thead><tr><th scope="col" class="num">${esc(T.rank)}</th><th scope="col">${esc(T.contest)}</th><th scope="col" class="num">${esc(T.figure)}</th><th scope="col">${esc(T.source)}</th></tr></thead>
        <tbody>${rows.map((r, i) => `<tr><td class="num">${rk[i]}</td><th scope="row"><a href="${appUrl.contest(r.election, r.contestSlug)}">${esc(r.contest)}</a><div class="el-muted"><a href="${appUrl.election(r.election)}">${esc(r.electionTitle)}</a> · ${esc(fmtDate(r.date))}</div>${r.note ? `<div class="el-muted">${esc(r.note)}</div>` : ''}</th>`
          + `<td class="num">${esc(figure(r.value, unit))}</td><td>${r.source ? (r.source.url ? `<a href="${esc(r.source.url)}" rel="noopener">${esc(r.source.title)}</a>` : esc(r.source.title)) : ''}</td></tr>`).join('')}</tbody>
      </table></div></section>`;
  }).join('');
  const careers = table.longestCareers || [];
  const careersHtml = `<section aria-labelledby="el-rec-longestCareers" data-record="longestCareers"><h2 id="el-rec-longestCareers">${esc(T.longestCareers)}</h2>
    <p class="el-muted">${esc(T.longestCareersAbout)}</p>
    <div class="cg-table-wrap"><table class="cg-table cg-table--compact el-records">
      <thead><tr><th scope="col" class="num">${esc(T.rank)}</th><th scope="col">${esc(T.person)}</th><th scope="col" class="num">${esc(T.years)}</th><th scope="col" class="num">${esc(T.wins)}</th><th scope="col">${esc(T.span)}</th><th scope="col">${esc(T.bodies)}</th></tr></thead>
      <tbody>${careers.map((p, i) => {
        const url = personAppUrl({ personSlug: p.personSlug, personId: p.personId });
        return `<tr><td class="num">${ranks(careers.map((c) => ({ value: c.years })))[i]}</td><th scope="row">${url ? `<a href="${esc(url)}">${esc(p.name)}</a>` : esc(p.name)}</th><td class="num">${esc(figure(p.years, 'count'))}</td><td class="num">${fmtInt(p.wins)}</td><td>${esc(fmtDate(p.first))} – ${esc(fmtDate(p.last))}</td><td>${esc(p.bodies.join(', '))}</td></tr>`;
      }).join('')}</tbody>
    </table></div></section>`;
  return nav + lists + careersHtml;
}

/** @param {HTMLElement} root @param {import('../lib/route.js').Route} _route @param {import('../app.js').ViewContext} ctx */
export async function render(root, _route, ctx) {
  const { recordsTable } = await import('../lib/tables.js');
  const table = await recordsTable().catch(() => null);
  if (ctx.stale()) return T.title;
  root.innerHTML = `<header class="el-head"><h1>${esc(T.title)}</h1><p class="el-lead">${esc(T.lead)}</p><p class="el-muted">${esc(T.underReview)}</p></header>${recordsHtml(table)}`;
  return T.title;
}
