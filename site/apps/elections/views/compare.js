/**
 * Compare two elections (/elections/compare/?a=<election>&b=<election>): seats and votes by
 * party side by side with the change, and contest by contest where the two share contest names.
 * Defaults to an election and the one before it.
 */
import { bodyElections, electionDetail, electionIndex, electionSummary, must } from '../lib/api.js';
import { parliamentArc, seatBar } from '../lib/charts.js';
import { appUrl, electionSlug, esc, fmtDelta, fmtInt, fmtPct, summaryPollStatus } from '../lib/format.js';
import { partyChip, partyKey } from '../lib/party.js';
import { contestWinner, winnerChanged, winnerText } from '../lib/winner.js';
import { partyRows } from './election.js';
import { CHART_TEXT, chartData, fill } from '../lib/chart-data.js';
import { METHOD_NOTE, methodLink, methodNote } from '../lib/methods.js';
import { pickerBodies, toolBodySlugs } from '../lib/body-list.js';
import { extractsIndex } from '../lib/duck.js';
import { bodiesWithPagesOnlyContests, pagesOnlyContest } from '../../../pkg/registries/src/browser/election-type-names.mjs';

/** The note under a comparison that leaves contests out (keys of data/i18n/strings/elections.txt). */
export const COMPARE_TEXT = Object.freeze({
  pagesOnly: "The Seanad's vocational panels are shown on each election's own page only: this comparison leaves them out.",
});

/**
 * An election's party rows for the tools: its own partySummary, or, for a body with contests on
 * their own pages only (the Seanad's vocational panels, owner O7, 29 Nov 2026: the registry's
 * pagesOnly), the rows of its other contests from the pivot extracts, which leave the panels out.
 * @param {import('../lib/api.js').ElectionDetail} detail
 * @param {string} bodySlug
 * @returns {Promise<import('../lib/api.js').ElectionDetail>}
 */
async function toolDetail(detail, bodySlug) {
  if (!bodiesWithPagesOnlyContests.includes(bodySlug)) return detail;
  const { queryBodies } = await import('../lib/duck.js');
  const k = String(detail.key).replace(/'/g, "''");
  const rows = /** @type {Array<{ party: string, party_id: string | null, seats: number, votes: number, stood: number }>} */ (await queryBodies([bodySlug],
    `SELECT party_name AS party, min(party_slug) AS party_id, SUM(seats) AS seats, SUM(COALESCE(votes, 0)) AS votes, COUNT(*) AS stood FROM rows WHERE election_key = '${k}' GROUP BY party_name`));
  const all = rows.reduce((s, r) => s + (Number(r.votes) || 0), 0);
  const colours = new Map((detail.partySummary || []).map((p) => [p.party, p.colour]));
  const partySummary = rows.map((r) => ({ party: r.party, partyId: r.party_id || undefined, seats: Number(r.seats) || 0, votes: Number(r.votes) || 0, share: all ? (100 * (Number(r.votes) || 0)) / all : 0, stood: Number(r.stood) || 0, colour: colours.get(r.party) || '' }))
    .sort((x, y) => y.seats - x.seats || y.votes - x.votes);
  return /** @type {import('../lib/api.js').ElectionDetail} */ ({ ...detail, partySummary });
}

/** @param {import('../lib/api.js').ElectionDetail} d */
const seatChart = (d) => {
  const ps = (d.partySummary || []).filter((p) => p.seats > 0).map((p) => ({ party: p.party, seats: p.seats, colour: p.colour }));
  const n = ps.reduce((s, p) => s + p.seats, 0);
  return n >= 30 ? parliamentArc(ps, { title: `${d.title}: ${n} seats` }) : seatBar(ps, { title: `${d.title}: ${n} seats` });
};

/** The data behind an election's seat chart (lib/chart-data.js). @param {import('../lib/api.js').ElectionDetail} d @param {string} id */
const seatData = (d, id) => chartData({
  id, caption: fill(CHART_TEXT.seatsOf, { name: d.title }), file: `${electionSlug(d.key)}-seats`,
  columns: [{ label: CHART_TEXT.party }, { label: CHART_TEXT.seats, num: true, format: fmtInt }],
  rows: (d.partySummary || []).filter((p) => p.seats > 0).map((p) => [p.party, p.seats]),
});

/**
 * @param {HTMLElement} root
 * @param {import('../lib/route.js').Route} route
 * @param {import('../app.js').ViewContext} ctx
 */
export async function render(root, route, ctx) {
  const index = (await electionIndex()).filter((e) => e.contestType === 'election');
  const find = (/** @type {string | null} */ s) => (s ? index.find((e) => electionSlug(e.key) === s || e.key === s) : null);
  const b = must(find(route.query.get('b')) || index.filter((e) => e.bodySlug === 'northern-ireland-assembly').at(-1) || index.at(-1), 'election');
  const bDetail = await toolDetail(await electionDetail(b.key), b.bodySlug);
  const a = find(route.query.get('a')) || (bDetail.previousKey ? find(bDetail.previousKey) : null) || b;
  if (!a) throw new Error('no election to compare');
  const [aDetailAll, aSumAll, bSumAll, aBody] = await Promise.all([electionDetail(a.key), electionSummary(a.key), electionSummary(b.key), bodyElections(a.bodySlug)]);
  const aDetail = await toolDetail(aDetailAll, a.bodySlug);
  if (ctx.stale()) return 'Compare elections';
  // The contests in the tools: the Seanad's vocational panels are left out (owner O7).
  const inTools = (/** @type {import('../lib/api.js').SummaryAnswer} */ s, /** @type {string} */ body) => ({ ...s, results: (s.results || []).filter((r) => !pagesOnlyContest(body, r.constituency)) });
  const aSum = inTools(aSumAll, a.bodySlug);
  const bSum = inTools(bSumAll, b.bodySlug);
  const leftOut = [a.bodySlug, b.bodySlug].some((s) => bodiesWithPagesOnlyContests.includes(s));
  const bBody = a.bodySlug === b.bodySlug ? aBody : await bodyElections(b.bodySlug);
  const polled = (/** @type {Parameters<typeof summaryPollStatus>[0]} */ r) => summaryPollStatus(r) === 'polled';
  const votesA = (aSum.results || []).some(polled);
  const votesB = (bSum.results || []).some(polled);
  const rows = partyRows(bDetail.partySummary || [], aDetail.partySummary || [], { votes: votesB, prevVotes: votesA });
  const prev = new Map((aDetail.partySummary || []).map((p) => [partyKey(p), p]));
  const aBy = new Map((aSum.results || []).map((r) => [r.constituency, r]));
  const shared = (bSum.results || []).filter((r) => aBy.has(r.constituency));
  const sameLayer = a.layerId && a.layerId === b.layerId;
  const picker = (/** @type {string} */ id, /** @type {import('../lib/api.js').ElectionRow[]} */ list, /** @type {import('../lib/api.js').ElectionRow} */ sel) => `<select id="${id}">${list.map((e) => `<option value="${esc(electionSlug(e.key))}"${e.key === sel.key ? ' selected' : ''}>${esc(e.displayTitle)}</option>`).join('')}</select>`;
  // Only the bodies a comparison means something for (review D1: lib/body-list.js toolBodySlugs);
  // each picker keeps its own election's body.
  const allowed = toolBodySlugs('compare', (await extractsIndex())?.bodies);
  const bodiesFor = (/** @type {string} */ current) => pickerBodies(index, allowed, current);

  root.innerHTML = `
    <header class="el-head"><h1>Compare elections</h1></header>
    <form class="el-controls" id="cmp-form" onsubmit="return false">
      <label>Body <select id="cmp-body-a">${bodiesFor(a.bodySlug).map(([s, n]) => `<option value="${esc(s)}"${s === a.bodySlug ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <label>Earlier ${picker('cmp-a', aBody, a)}</label>
      <label>Body <select id="cmp-body-b">${bodiesFor(b.bodySlug).map(([s, n]) => `<option value="${esc(s)}"${s === b.bodySlug ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <label>Later ${picker('cmp-b', bBody, b)}</label>
    </form>
    ${leftOut ? `<p class="cg-notice" data-limit="pages-only">${esc(COMPARE_TEXT.pagesOnly)}</p>` : ''}
    ${a.bodySlug !== b.bodySlug ? `<p class="cg-notice cg-notice--warning">These are elections to different bodies: the parties are matched by party, not by seat. ${methodLink('party-labels')}</p>` : ''}
    <div class="el-grid">
      <figure class="cg-chart">${seatChart(aDetail)}<figcaption><a href="${appUrl.election(a.key)}">${esc(aDetail.title)}</a></figcaption>${seatData(aDetail, 'seats-earlier')}</figure>
      <figure class="cg-chart">${seatChart(bDetail)}<figcaption><a href="${appUrl.election(b.key)}">${esc(bDetail.title)}</a></figcaption>${seatData(bDetail, 'seats-later')}</figure>
    </div>
    <h2>Parties</h2>
    <div class="cg-table-wrap"><table class="cg-table cg-table--compact">
      <thead><tr><th scope="col">Party</th><th scope="col" class="num">Seats, earlier</th><th scope="col" class="num">Seats, later</th><th scope="col" class="num">±</th>${votesA && votesB ? '<th scope="col" class="num">Share, earlier</th><th scope="col" class="num">Share, later</th><th scope="col" class="num">± pts</th>' : ''}</tr></thead>
      <tbody>${rows.map((p) => { const q = prev.get(partyKey(p)); return `<tr><th scope="row">${partyChip(p.party, p.colour)}</th><td class="num">${fmtInt(q?.seats ?? 0)}</td><td class="num">${fmtInt(p.seats)}</td><td class="num">${fmtDelta(p.seatChange)}</td>${votesA && votesB ? `<td class="num">${fmtPct(q?.share ?? 0)}</td><td class="num">${fmtPct(p.share)}</td><td class="num">${fmtDelta(p.shareChange, 1)}</td>` : ''}</tr>`; }).join('')}</tbody>
    </table></div>
    ${!(votesA && votesB) ? '<p class="el-muted">Vote shares are compared only when both elections have recorded votes.</p>' : ''}
    ${methodNote('change', [METHOD_NOTE.compareChange])}
    <h2>Contest by contest</h2>
    ${shared.length ? `<p class="el-muted">${shared.length} contests have the same name in both elections${sameLayer ? ' and the same boundaries' : '; the boundaries may differ'}. ${sameLayer ? `<a href="/elections/map/?e=${encodeURIComponent(electionSlug(b.key))}&amp;mode=swing&amp;vs=${encodeURIComponent(electionSlug(a.key))}">Map the change</a>.` : ''}</p>
    <div class="cg-table-wrap"><table class="cg-table cg-table--compact"><thead><tr><th scope="col">Contest</th><th scope="col">Earlier</th><th scope="col">Later</th><th scope="col" class="num">Turnout ±</th></tr></thead><tbody>${shared.map((r) => {
      const o = /** @type {import('../lib/api.js').SummaryRow} */ (aBy.get(r.constituency));
      // A multi-member seat's winner is the party with the most seats, or a tie (lib/winner.js).
      const w = (/** @type {import('../lib/api.js').SummaryRow} */ x) => { const v = contestWinner(x); return v.kind === 'single' ? `${esc(v.name || '—')} (${esc(v.parties[0])})` : esc(winnerText(v, fmtInt)); };
      const changed = winnerChanged(contestWinner(o), contestWinner(r));
      const t = Number(r.turnoutPct) > 0 && Number(o.turnoutPct) > 0 ? fmtDelta(Number(r.turnoutPct) - Number(o.turnoutPct), 1) : '';
      return `<tr${changed ? ' class="el-changed"' : ''}><th scope="row">${esc(r.constituency)}</th><td>${w(o)}</td><td>${w(r)}${changed ? ' <span class="cg-badge cg-badge--warning">changed</span>' : ''}</td><td class="num">${t}</td></tr>`;
    }).join('')}</tbody></table></div>` : '<p class="el-muted">No contest has the same name in both elections (boundaries changed). See the notional results view.</p>'}`;

  root.querySelector('#cmp-form')?.addEventListener('change', async (e) => {
    const t = /** @type {HTMLSelectElement} */ (e.target);
    const u = new URLSearchParams({ a: electionSlug(a.key), b: electionSlug(b.key) });
    if (t.id === 'cmp-a') u.set('a', t.value);
    if (t.id === 'cmp-b') u.set('b', t.value);
    if (t.id === 'cmp-body-a' || t.id === 'cmp-body-b') {
      const list = await bodyElections(t.value);
      const last = list.filter((x) => x.kind !== 'by-election').at(-1) || list.at(-1);
      if (last) u.set(t.id === 'cmp-body-a' ? 'a' : 'b', electionSlug(last.key));
    }
    if (!ctx.stale()) ctx.navigate(`/elections/compare/?${u}`, { replace: true, keepScroll: true });
  }, { signal: ctx.signal });
  return `Compare: ${aDetail.title} and ${bDetail.title}`;
}
