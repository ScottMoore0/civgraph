// @ts-check
/**
 * An election held as party totals only (packages/core/src/party-totals.mjs; owner, 22 Dec 2026,
 * w62-1901-cork): the Cork Corporation's polls of 1929-1967. The elections page's seat chart,
 * share chart and party table over the party rows, the figures as the source prints them, and
 * the notes on what does not add up or how the day is dated. No contests: none are on file. The
 * page makes no summary request (there is none to ask for).
 */
import { hbars, parliamentArc, seatBar } from '../lib/charts.js';
import { appUrl, electionSlug, esc, fmtDate, fmtInt, fmtPct, kindName, systemName } from '../lib/format.js';
import { CHART_TEXT, chartData } from '../lib/chart-data.js';
import { asPrintedHtml, partyChip } from '../lib/party.js';
import { PARTY_TOTALS_TEXT as T, partyTotalsNotes } from '../lib/party-totals.js';

/** An election key's polling day: the date after the double underscore. @param {string} key */
const dayOf = (key) => key.split('__')[1] || '';

/**
 * @param {HTMLElement} root
 * @param {import('../lib/api.js').ElectionDetail} detail
 * @param {{ roundTitle?: (key: string) => string }} [opts]  the title of the Irish local elections round of the same day
 * @returns {string}  the page title
 */
export function renderPartyTotals(root, detail, opts = {}) {
  const key = detail.key;
  const facts = detail.partyTotals;
  const parties = (detail.partySummary || []).filter((p) => p.party);
  const seats = facts?.seats ?? parties.reduce((s, p) => s + (p.seats || 0), 0);
  const chartParties = parties.filter((p) => p.seats > 0).map((p) => ({ party: p.party, seats: p.seats, colour: p.colour }));
  const title = `${seats} seats: ${chartParties.map((p) => `${p.party} ${p.seats}`).join(', ')}`;
  const seatChart = seats >= 30 ? parliamentArc(chartParties, { title }) : seatBar(chartParties, { title });
  const shareParties = parties.filter((p) => p.votes > 0).sort((a, b) => (b.share ?? 0) - (a.share ?? 0)).slice(0, 12)
    .map((p) => ({ label: p.party, value: Math.round((p.share ?? 0) * 10) / 10, colour: p.colour }));
  const shareChart = hbars(shareParties, { title: CHART_TEXT.shareByParty, format: (v) => fmtPct(v) });
  const file = electionSlug(key);
  const seatData = chartData({
    id: 'seats', caption: CHART_TEXT.seatsByParty, file: `${file}-seats`,
    columns: [{ label: CHART_TEXT.party }, { label: CHART_TEXT.seats, num: true, format: fmtInt }],
    rows: chartParties.map((p) => [p.party, p.seats]),
  });
  const shareData = chartData({
    id: 'shares', caption: CHART_TEXT.shareByParty, file: `${file}-shares`,
    columns: [{ label: CHART_TEXT.party }, { label: CHART_TEXT.sharePct, num: true, format: (v) => fmtPct(v) }],
    rows: shareParties.map((p) => [p.label, p.value]),
  });
  const roundTitle = opts.roundTitle || ((/** @type {string} */ k) => k);
  const notes = partyTotalsNotes(facts, { fmtInt, fmtDate, roundTitle }).map((n) => {
    const text = esc(n.text);
    const html = n.link ? text.replace(esc(roundTitle(n.link)), `<a href="${appUrl.election(n.link)}">${esc(roundTitle(n.link))}</a>`) : text;
    return `<p class="el-muted" data-party-totals-note="${esc(n.id)}">${html}</p>`;
  }).join('');
  const dept = facts?.department;
  const deptText = dept ? [dept.electorate !== undefined ? `${T.electorate} ${fmtInt(dept.electorate)}` : '', (dept.validPoll ?? dept.poll) !== undefined ? `${T.validPoll} ${fmtInt(dept.validPoll ?? dept.poll)}` : ''].filter(Boolean).join(' · ') : '';
  const nav = [
    detail.previousKey ? `<a href="${appUrl.election(detail.previousKey)}">← ${esc(fmtDate(dayOf(detail.previousKey)))}</a>` : '',
    detail.nextKey ? `<a href="${appUrl.election(detail.nextKey)}">${esc(fmtDate(dayOf(detail.nextKey)))} →</a>` : '',
  ].join('');
  const refs = (detail.references || []).map((r) => `<li>${r.url ? `<a href="${esc(r.url)}" rel="noopener">${esc(r.label)}</a>` : esc(r.label)}</li>`).join('');
  root.innerHTML = `
    <nav class="el-crumbs" aria-label="Breadcrumb"><a href="/elections/">Elections</a> › ${esc(detail.body)} › ${esc(fmtDate(detail.date))}</nav>
    <header class="el-head">
      <h1>${esc(detail.title)}</h1>
      <p class="el-lead">${[fmtDate(detail.date), kindName(detail.kind, key), systemName(detail.votingSystem)].filter(Boolean).map((t) => esc(t)).join(' · ')}</p>
      <p class="el-nav">${nav}</p>
    </header>
    <p class="cg-notice" data-party-totals-only>${esc(T.notice)}</p>
    <dl class="cg-facts el-stats">
      <div><dt>${esc(T.seats)}</dt><dd>${fmtInt(seats)}</dd></div>
      <div><dt>${esc(T.electorate)}</dt><dd>${fmtInt(facts?.electorate)}</dd></div>
      <div><dt>${esc(T.validPoll)}</dt><dd>${fmtInt(facts?.validPoll)}</dd></div>
      ${deptText ? `<div class="el-stats__wide" data-party-totals-department><dt>${esc(T.department)}</dt><dd>${esc(deptText)}</dd></div>` : ''}
      <div class="el-stats__wide"><dt>Elsewhere</dt><dd><a href="/browse/elections/${esc(electionSlug(key))}">Browse record</a></dd></div>
    </dl>
    ${notes}
    <div class="el-grid">
      ${seatChart ? `<figure class="cg-chart el-seatchart">${seatChart}<figcaption>${esc(T.seatsCaption)}</figcaption>${seatData}</figure>` : ''}
      ${shareChart ? `<figure class="cg-chart">${shareChart}<figcaption>${esc(T.shareCaption)}</figcaption>${shareData}</figure>` : ''}
    </div>
    <section aria-labelledby="el-parties"><h2 id="el-parties">Parties</h2>
      <div class="cg-table-wrap"><table class="cg-table el-parties" data-party-totals-table>
        <thead><tr><th scope="col">Party</th><th scope="col" class="num">Seats</th><th scope="col" class="num">Candidates</th><th scope="col" class="num">Votes</th><th scope="col" class="num">Share</th></tr></thead>
        <tbody>${parties.map((p) => `<tr><th scope="row">${partyChip(p.party, p.colour, p.partyId)}${asPrintedHtml(p.party, p.labels?.[0], esc)}</th>`
          + `<td class="num">${fmtInt(p.seats)}</td><td class="num">${fmtInt(p.stood)}</td><td class="num">${fmtInt(p.votes)}</td><td class="num">${fmtPct(p.share)}</td></tr>`).join('')}</tbody>
      </table></div>
      <p class="el-muted" data-party-totals-labels>${esc(T.labelsAsPrinted)}</p>
    </section>
    <section aria-labelledby="el-sources"><h2 id="el-sources">${esc(T.sources)}</h2>
      <ul class="cg-citations">${refs}</ul>
    </section>`;
  return detail.title;
}
