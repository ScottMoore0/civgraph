/**
 * Religion of borough voters, 1832–84 (/elections/voters-religion/): Hoppen's figures as a chart
 * and tables, with what he says of their limits. The figures and words: lib/voters-religion.js.
 */
import { boroughReligion } from '../lib/api.js';
import { chartCsv, csvFileName, csvHref, CHART_DATA_TEXT, fill } from '../lib/chart-data.js';
import { hbars } from '../lib/charts.js';
import { esc, fmtPct } from '../lib/format.js';
import { HOPPEN_QUOTES, VOTERS_RELIGION_TEXT as T, boroughRows, boroughUrl, denominationRows, shareDigits } from '../lib/voters-religion.js';

/** @typedef {import('../lib/voters-religion.js').VotersReligion} VotersReligion @typedef {import('../lib/voters-religion.js').BoroughRow} BoroughRow */

/** A row's share in words: "35.4%", "about 53%", and the other figure of his text where it differs: "52.6% (52.8% in his text)". @param {BoroughRow} r */
const shareWords = (r) => {
  const share = r.approx ? fill(T.about, { share: fmtPct(r.protestant, shareDigits(r)) }) : fmtPct(r.protestant, shareDigits(r));
  return r.inText === undefined ? share : fill(T.inText, { share, text: fmtPct(r.inText, shareDigits(r)) });
};

/** The page's sections. @param {VotersReligion} data */
export function votersReligionHtml(data) {
  const rows = boroughRows(data);
  const label = (/** @type {BoroughRow} */ r) => fill(r.approx ? T.rowApprox : T.row, { borough: r.borough, year: r.year });
  const chart = hbars(rows.map((r) => ({ label: label(r), value: r.protestant })), { max: 100, title: T.chart, format: (v) => fmtPct(v, Number.isInteger(v) ? 0 : 1) });
  const csv = chartCsv({
    columns: [{ label: T.borough }, { label: T.year }, { label: `${T.voters} (%)` }, { label: T.approx }, { label: `${T.people} (%)` }, { label: T.page }],
    rows: rows.map((r) => [r.borough, r.year, r.protestant, r.approx ? T.yes : '', r.population ?? '', r.page]),
  });
  const s = data.source;
  return `<section><h2 id="el-vr-chart">${esc(T.chart)}</h2>
      <figure class="cg-chart">${chart}</figure>
      <div class="cg-table-wrap" tabindex="0" role="region" aria-labelledby="el-vr-chart"><table class="cg-table cg-table--compact" data-voters-religion>
        <caption>${esc(T.known)}</caption>
        <thead><tr><th scope="col">${esc(T.borough)}</th><th scope="col" class="num">${esc(T.year)}</th><th scope="col" class="num">${esc(T.voters)}</th><th scope="col" class="num">${esc(T.people)}</th><th scope="col" class="num">${esc(T.page)}</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><th scope="row"><a href="${esc(boroughUrl(r.area))}">${esc(r.borough)}</a></th><td class="num">${r.year}</td><td class="num">${esc(shareWords(r))}</td><td class="num">${esc(fmtPct(r.population))}</td><td class="num">${esc(r.page)}</td></tr>`).join('')}</tbody>
      </table></div>
      <p class="el-chart-data__csv"><a href="${esc(csvHref(csv))}" download="${esc(csvFileName('civgraph-religion-of-borough-voters-1832-84'))}">${esc(CHART_DATA_TEXT.download)}</a></p></section>
    <section><h2 id="el-vr-denominations">${esc(T.byDenomination)}</h2>
      <div class="cg-table-wrap" tabindex="0" role="region" aria-labelledby="el-vr-denominations"><table class="cg-table cg-table--compact" aria-labelledby="el-vr-denominations">
        <thead><tr><th scope="col">${esc(T.borough)}</th><th scope="col" class="num">${esc(T.year)}</th><th scope="col">${esc(T.denomination)}</th><th scope="col" class="num">${esc(T.share)}</th><th scope="col" class="num">${esc(T.page)}</th></tr></thead>
        <tbody>${denominationRows(data).map((r) => `<tr><th scope="row"><a href="${esc(boroughUrl(r.area))}">${esc(r.borough)}</a></th><td class="num">${r.year}</td><td>${esc(T[r.denomination])}</td><td class="num">${esc(fmtPct(r.share))}</td><td class="num">${esc(r.page)}</td></tr>`).join('')}</tbody>
      </table></div></section>
    <h2>${esc(T.aboutFigures)}</h2>
    <dl class="cg-facts"><div><dt>${esc(T.hoppenSources)}</dt><dd>${esc(T.sourcesList)}</dd></div><div><dt>${esc(T.people)}</dt><dd>${esc(HOPPEN_QUOTES.people)}</dd></div></dl>
    <ul class="el-notes">${[T.noteElectors, HOPPEN_QUOTES.registers].map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
    <p class="el-muted">${esc(fill(T.source, s))}</p>`;
}

/** @param {HTMLElement} root @param {import('../lib/route.js').Route} _route @param {import('../app.js').ViewContext} ctx */
export async function render(root, _route, ctx) {
  const data = await boroughReligion();
  if (ctx.stale()) return T.title;
  root.innerHTML = `<header class="el-head"><h1>${esc(T.title)}</h1></header>${votersReligionHtml(data)}`;
  return T.title;
}
