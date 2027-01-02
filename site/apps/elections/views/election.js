/**
 * An election overview (/elections/<election-slug>/): seats and votes by party with the change
 * since the previous election, a seat chart, turnout, and every contest. Reads the election's
 * Browse detail (party summary, totals, contests) and summary (one row per contest); the
 * previous election's detail for the change.
 */
import { bodyElections, contestCitations, contestResult, electionDetail, electionLiterature, electionSummary } from '../lib/api.js';
import { ROI_LOCAL_BODY_SLUG, isRoiStaggeredRound } from '../../../pkg/core/src/roi-local-years.mjs';
import { hbars, parliamentArc, seatBar } from '../lib/charts.js';
import { BALLOT_TEXT } from '../../../pkg/core/src/repeated-ballots.mjs';
import {
  appUrl, electionSlug, esc, fmtDate, fmtDelta, fmtInt, fmtPct, isStv, kindName, num, positive, summaryPollStatus, systemName,
} from '../lib/format.js';
import { NOTE, counted, electionCoverageLimits, limitHtml, summaryLosersMissing, underReviewLimit, unionRoll } from '../lib/limits.js';
import { asPrintedHtml, partyChip, partyKey, rowLabelsAsPrinted } from '../lib/party.js';
import { CHART_TEXT, chartData, fill } from '../lib/chart-data.js';
import { chartTakeawayHtml, seatTakeaway, shareTakeaway } from '../lib/chart-takeaway.js';
import { METHOD_NOTE, methodLink, methodNote } from '../lib/methods.js';
import { ELECTION_TURNOUT_TEXT as SUMS, electionTurnoutText, rowTurnout, separatePolls } from '../lib/election-turnout.js';
import { embedOfferSection, mountEmbedOffer } from './embed-offer.js';
import { mountOtherSystems, otherSystemsSection } from './other-systems.js';
import { transfersOpen } from '../lib/stv.js';
import { electionStvHtml, wireElectionStv } from './stv-election.js';
import { winnerCellHtml } from '../lib/winner.js';
import { renderReferendum } from './referendum.js';
import { recallPetitionHtml } from './recall-petition.js';
import { ballotPapersHtml } from '../lib/ballot-papers.js';
import { modelTransfersFrame, wireModelTransfers } from './transfers.js';
import { LINKS_TEXT, agreeingArticlesHtml, literatureHtml, sourceTextsHtml, volumeFor } from '../lib/links-out.js';
import { pagesOnlyContest, paperValueFor } from '../../../pkg/registries/src/browser/election-type-names.mjs';
import { resultVolumes, sourceTextsFor } from '../../../pkg/registries/src/browser/election-context-facts.mjs';
import { areaResultsFrame, mountAreaResults } from './area-results.js';
import { electedGenderFrame, mountElectedGender } from './elected-gender.js';
import { mountOutgoing, outgoingFrame } from './outgoing.js';
import { designationHtml, mountSeatChanges, seatChangeFigure, seatChangesFrame } from './seat-change.js';
import { COUNCIL_STATS_TEXT, councilStatisticsHtml } from '../lib/council-statistics.js';
import { sourcesLead, strongestFirst } from '../lib/source-words.js';
import { partyVotesNotRecorded } from '../../../pkg/core/src/unopposed.mjs';
import { isPartyTotalsKey } from '../../../pkg/core/src/party-totals.mjs';
import { renderPartyTotals } from './party-totals.js';
import { icon } from '../lib/icons.js';
import { chamberColour } from '../lib/chambers.js';
import { isSearchPreviewEnabled } from '../../../assets/ui/search-preview-flag.js';

/**
 * The party table rows with change against the previous election.
 * Rows are matched by party id where the records carry one (lib/party.js partyKey), else by name.
 * @param {Array<{ party: string, partyId?: string | null, labels?: string[], seats: number, stood: number, votes: number, share?: number | null, colour: string, votesNotRecorded?: number }>} parties
 * @param {Array<{ party: string, partyId?: string | null, seats: number, share?: number | null, colour?: string, votesNotRecorded?: number }> | null} previous
 * @param {{ votes: boolean, prevVotes: boolean }} has
 * @returns {Array<{ party: string, partyId?: string | null | undefined, seats: number, stood: number, votes: number, share?: number | null, colour: string, seatChange: number | null, shareChange: number | null, isNew: boolean, gone?: boolean, votesNotRecorded?: number }>}
 */
export function partyRows(parties, previous, has) {
  const prev = new Map((previous || []).map((p) => [partyKey(p), p]));
  const rows = parties.map((p) => {
    const q = prev.get(partyKey(p));
    return {
      ...p,
      seatChange: previous ? (num(p.seats) || 0) - (num(q?.seats) || 0) : null,
      shareChange: previous && has.votes && has.prevVotes && !partyVotesNotRecorded(p) && !partyVotesNotRecorded(q) ? (num(p.share) || 0) - (num(q?.share) || 0) : null,
      isNew: !!previous && !q,
    };
  });
  // Parties that stood last time and not now: shown with their losses.
  const gone = previous ? previous.filter((q) => !parties.some((p) => partyKey(p) === partyKey(q)) && (num(q.seats) || 0) > 0)
    .map((q) => ({ party: q.party, seats: 0, stood: 0, votes: 0, share: 0, partyId: q.partyId, colour: q.colour || '', seatChange: -(num(q.seats) || 0), shareChange: has.votes && has.prevVotes ? -(num(q.share) || 0) : null, isNew: false, gone: true })) : [];
  return [...rows, ...gone].sort((a, b) => (b.seats || 0) - (a.seats || 0) || (b.votes || 0) - (a.votes || 0));
}

/**
 * Each party's colour by its merged name and by every label as printed it counts.
 * @param {Array<{ party: string, labels?: string[] | undefined, colour: string }>} parties
 * @returns {Map<string, string>}
 */
export function partyColours(parties) {
  return new Map([...parties.flatMap((p) => (p.labels || []).map((l) => /** @type {[string, string]} */ ([l, p.colour]))), ...parties.map((p) => /** @type {[string, string]} */ ([p.party, p.colour]))]);
}

/** An ireland-local round's slug: its poll date. */
const STAGGERED_DAY = /^ireland-local-(\d{4}-\d{2}-\d{2})$/;

/** @param {HTMLElement} root @param {import('../lib/route.js').Route} route @param {import('../app.js').ViewContext} ctx */
export async function render(root, route, ctx) {
  const slug = /** @type {string} */ (route.election);
  // The election literature about the election as a whole (w40-leaflets): none when the read fails.
  // A polling day of a staggered year (1928, 1934, 1955, 1960; core roi-local-years.mjs) may be held
  // as council statistics only, with no summary (no contests): its summary is asked for only once its
  // detail says it is not, so the page makes no request that answers 404. Every other election asks
  // for both at once.
  const staggered = isRoiStaggeredRound({ bodySlug: ROI_LOCAL_BODY_SLUG, date: STAGGERED_DAY.exec(slug)?.[1] || '' });
  // An election held as party totals only has no summary either (core party-totals.mjs).
  const partyTotals = isPartyTotalsKey(slug);
  const summaryRead = staggered || partyTotals ? null : electionSummary(slug);
  summaryRead?.catch(() => {});
  const [detail, literature] = await Promise.all([electionDetail(slug), electionLiterature(slug).catch(() => [])]);
  if (detail.statisticsOnly) return renderStatisticsOnly(root, detail);
  if (detail.partyTotalsOnly) {
    // The Irish local elections round of the same day, by its title, for the note that links it.
    const same = detail.partyTotals?.sameDayRound;
    const sameDetail = same ? await electionDetail(same).catch(() => null) : null;
    return renderPartyTotals(root, detail, { roundTitle: (k) => (sameDetail && k === same ? sameDetail.title : k) });
  }
  const summary = await (summaryRead || electionSummary(slug));
  const index = await bodyElections(detail.bodySlug);
  const key = detail.key;
  const results = summary.results || [];
  const prevKey = detail.previousKey || null;
  const prevAny = prevKey ? await electionDetail(prevKey).catch(() => null) : null;
  // Change is shown between general elections only: a by-election's "previous election" is the
  // body's last general election, a different set of seats.
  const prevDetail = prevAny && detail.kind !== 'by-election' && prevAny.kind !== 'by-election' ? prevAny : null;
  const sameBody = index.filter((e) => e.bodySlug === detail.bodySlug).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const pos = sameBody.findIndex((e) => e.key === key);
  const before = pos > 0 ? /** @type {(typeof sameBody)[number]} */ (sameBody[pos - 1]) : null;
  const after = pos >= 0 && pos < sameBody.length - 1 ? /** @type {(typeof sameBody)[number]} */ (sameBody[pos + 1]) : null;
  // A referendum has options, not parties or seats: its own template (views/referendum.js).
  if (detail.contestType === 'referendum') return renderReferendum(root, { detail, summary, before, after, slugsByName: contestSlugs(detail.resultEntries || []) });
  // A recall petition is signed, not voted in: its one constituency's figures (views/recall-petition.js).
  if (detail.contestType === 'recall-petition') return renderRecallPetition(root, detail);

  const parties = (detail.partySummary || []).filter((p) => p.party);
  // Core's one rule (packages/core/src/unopposed.mjs): polled, returned unopposed, or votes not recorded.
  const pollOf = new Map(results.map((r) => [r, summaryPollStatus(r)]));
  const withVotes = results.filter((r) => pollOf.get(r) === 'polled').length;
  const unopposed = results.filter((r) => pollOf.get(r) === 'unopposed').length;
  // A Seanad panel's printed figures give each paper 1,000 votes: shown as votes, as its own page does.
  const papers = (/** @type {{ constituency: string, validPoll?: unknown }} */ r, /** @type {unknown} */ v) => {
    const n = num(v);
    return n === null || !pagesOnlyContest(detail.bodySlug, r.constituency) ? n : n / paperValueFor({ bodySlug: detail.bodySlug, votingSystem: detail.votingSystem, contest: r.constituency, validPoll: r.validPoll });
  };
  const apart = separatePolls(detail.bodySlug, results, (r) => papers(r, r.validPoll));
  const polls = withVotes > 0;
  // Votes and shares by party only where the contests are one poll (not the Seanad: lib/election-turnout.js).
  const votes = polls && !apart;
  const prevVotes = !!prevDetail && (num(prevDetail.totals?.validPoll) || 0) > 0;
  const rows = partyRows(parties, prevDetail ? prevDetail.partySummary || [] : null, { votes, prevVotes });
  const seats = num(detail.totals?.seats) ?? parties.reduce((s, p) => s + (p.seats || 0), 0);
  const turnoutByRow = new Map(results.map((r) => [r, rowTurnout(r, detail.votingSystem)]));
  const referendum = detail.contestType && detail.contestType !== 'election';

  const chartParties = parties.filter((p) => p.seats > 0).map((p) => ({ party: p.party, seats: p.seats, colour: p.colour }));
  const shareParties = parties.filter((p) => p.votes > 0 && !partyVotesNotRecorded(p)).sort((a, b) => (b.share ?? 0) - (a.share ?? 0)).slice(0, 12).map((p) => ({ label: p.party, value: Math.round((p.share ?? 0) * 10) / 10, colour: p.colour }));
  const seatChart = referendum ? '' : seats >= 30 ? parliamentArc(chartParties, { title: `${seats} seats: ${chartParties.map((p) => `${p.party} ${p.seats}`).join(', ')}` })
    : seatBar(chartParties, { title: `${seats} seats: ${chartParties.map((p) => `${p.party} ${p.seats}`).join(', ')}` });
  const shareChart = votes && !referendum && shareParties.length ? hbars(shareParties, { title: 'Share of the vote by party', format: (v) => fmtPct(v) }) : '';
  // The data behind each chart, as a table and a CSV (lib/chart-data.js).
  const file = electionSlug(key);
  const seatData = seatChart ? chartData({
    id: 'seats', caption: CHART_TEXT.seatsByParty, file: `${file}-seats`,
    columns: [{ label: CHART_TEXT.party }, { label: CHART_TEXT.seats, num: true, format: fmtInt }],
    rows: chartParties.map((p) => [p.party, p.seats]),
  }) : '';
  const shareData = shareChart ? chartData({
    id: 'shares', caption: CHART_TEXT.shareByParty, file: `${file}-shares`,
    columns: [{ label: CHART_TEXT.party }, { label: CHART_TEXT.sharePct, num: true, format: (v) => fmtPct(v) }],
    rows: shareParties.map((p) => [p.label, p.value]),
  }) : '';

  // EL2: contests whose losing candidates are not on file, marked in the list and counted where
  // the party votes are given (lib/limits.js).
  const losersMissing = new Set(results.filter(summaryLosersMissing));
  const losersNote = votes && losersMissing.size ? limitHtml({ id: 'election-losers', sentences: [counted('electionLosers', losersMissing.size, fmtInt)] }, esc, 'el-muted', methodLink('losers')) : '';
  // Where the election is on file in part, said where it applies and counted from this page's data
  // (owner, 6 Dec 2026, "Do 1-3", item 3; lib/limits.js electionCoverageLimits).
  const coverage = electionCoverageLimits(detail, results, fmtInt);
  const coverageNotes = coverage.map((l) => limitHtml(l, esc, l.id === 'coverage-votes' ? 'el-muted' : 'cg-notice', l.id === 'stages' || l.id === 'areas' ? methodLink('coverage') : '')).join('');

  // A contest's own URL: the detail's result entries, paired with the summary's rows by name
  // (both list the contests in the same order; same-named contests are taken in turn).
  const slugsByName = contestSlugs(detail.resultEntries || []);
  // A summary row names a party by its label as printed ("DUP"), the party table by its merged name.
  const colourOf = partyColours(parties);
  const idOf = new Map(parties.flatMap((p) => [...(p.labels || []), p.party].map((l) => [l, p.partyId])));
  const contestRows = results.map((r) => {
    const cslug = slugsByName.get(r.constituency)?.shift() || null;
    const name = cslug ? `<a href="${appUrl.contest(key, cslug)}">${esc(r.constituency)}</a>` : esc(r.constituency);
    const un = pollOf.get(r) === 'unopposed';
    const polled = pollOf.get(r) === 'polled';
    const result = un ? `<span class="cg-badge">${unionRoll(r) ? 'No poll (Union)' : 'Returned unopposed'}</span> <span class="el-muted">${esc(r.winnerName || '')}</span>`
      : !polled ? `${esc(r.winnerName || '—')} <span class="el-muted">votes not recorded</span>`
      : Number(r.ballots) > 0 ? `${esc(r.winnerName || '—')} <span class="el-muted">${esc(BALLOT_TEXT.count.replace('{n}', fmtInt(r.ballots)))}</span>`
      : winnerCellHtml(r, (p) => partyChip(p, colourOf.get(p), idOf.get(p)), esc, fmtInt);
    const limit = losersMissing.has(r) ? ` <span class="el-muted" data-limit="losers">${esc(NOTE.losersMarker)}</span>` : '';
    return `<tr><th scope="row">${name}</th><td class="num">${fmtInt(r.seatsTotal)}</td><td>${result}${limit}</td>`
      + `<td class="num">${polled ? fmtInt(papers(r, positive(r.validPoll))) : '—'}</td><td class="num">${fmtPct(turnoutByRow.get(r)?.pct ?? null)}</td>`
      + `<td class="num">${!polled ? '—' : isStv(detail.votingSystem) ? fmtInt(papers(r, positive(r.quota))) : fmtInt(positive(r.majority))}</td></tr>`;
  }).join('');

  // el-stv: an STV election's party-to-party transfers and closest last seats, read on demand (views/stv-election.js).
  const stvTransfers = isStv(detail.votingSystem) && !referendum && withVotes > 0;
  // Benchmark improvement 9: the official result volume, where a held source links it (lib/links-out.js).
  const volume = volumeFor(resultVolumes, key);
  const showSourceDrawer = isSearchPreviewEnabled();
  const refs = (detail.references || []).map((r) => `<li><a href="${esc(r.url)}" rel="noopener">${esc(r.label)}</a>${r.note ? ` <span class="el-muted">${esc(r.note)}</span>` : ''}${showSourceDrawer ? `<button type="button" class="cg-source-trigger" data-source-drawer data-source-title="${esc(r.label)}" data-source-url="${esc(r.url || '')}" data-source-note="${esc(r.note || '')}">Details</button>` : ''}</li>`).join('');

  // O10: Northern Ireland's council results 1921-67 are under review (lib/limits.js).
  const review = underReviewLimit(detail);
  root.innerHTML = `
    <nav class="el-crumbs" aria-label="Breadcrumb"><a href="/elections/">Elections</a> › <a href="${appUrl.body(detail.bodySlug)}">${esc(detail.body)}</a> › ${esc(fmtDate(detail.date))}</nav>
    <header class="el-head el-head--chamber" style="--chamber:${chamberColour(detail.bodySlug)}">
      <div class="el-head__main">
      <h1>${esc(detail.title)}</h1>
      <p class="el-lead">${[fmtDate(detail.date), referendum ? '' : kindName(detail.kind, key), systemName(detail.votingSystem)].filter(Boolean).map((t) => esc(t)).join(' · ')}</p>
      <p class="el-nav">${before ? `<a href="${appUrl.election(before.key)}">← ${esc(before.displayTitle)}</a>` : ''}${after ? `<a href="${appUrl.election(after.key)}">${esc(after.displayTitle)} →</a>` : ''}</p>
      </div>
      <span class="el-head__glyph" aria-hidden="true">${icon('hemicycle', { size: 34 })}</span>
    </header>
    ${review ? limitHtml(review, esc, 'cg-notice cg-notice--warning') : ''}
    <dl class="cg-facts el-stats">
      <div><dt>Seats</dt><dd>${fmtInt(seats)}</dd></div>
      <div><dt>Contests</dt><dd>${fmtInt(results.length)}${unopposed ? ` (${unopposed} returned unopposed)` : ''}</dd></div>
      ${polls ? `<div${apart ? ' class="el-stats__wide"' : ''}><dt>Valid votes</dt><dd>${apart ? esc(fill(SUMS.separateVotes, { panels: fmtInt(apart.panels), others: fmtInt(apart.others) })) : fmtInt(positive(detail.totals?.validPoll))}</dd></div>` : ''}
      <div class="el-stats__wide"><dt>Turnout</dt><dd data-election-turnout>${electionTurnoutText(detail, results).map((t) => esc(t)).join(' · ')} · ${methodLink('turnout')}</dd></div>
      ${prevAny ? `<div class="el-stats__wide"><dt>Previous</dt><dd><a href="${appUrl.election(String(prevKey))}">${esc(prevAny.title)}</a></dd></div>` : ''}
      <div class="el-stats__wide"><dt>Elsewhere</dt><dd><a href="/browse/elections/${esc(electionSlug(key))}">Browse record</a>${detail.interactiveUrl && detail.layerId ? ` · <a href="${esc(detail.interactiveUrl)}">on the map</a>` : ''} · <a href="/elections/map/?e=${encodeURIComponent(electionSlug(key))}">results map</a> · <a href="/elections/pivot/?body=${encodeURIComponent(detail.bodySlug)}&amp;election=${encodeURIComponent(key)}">pivot</a></dd></div>
      ${referendum ? '' : `<div class="el-stats__wide"><dt>Data</dt><dd><a href="/elections/data/?key=${encodeURIComponent(key)}">CSV and JSON</a> · <a href="/api/v1/elections?view=open-data&key=${encodeURIComponent(key)}">API</a></dd></div>`}
    </dl>
    ${coverageNotes}${losersNote}
    <div class="el-grid">
      ${seatChart ? `<figure class="cg-chart el-seatchart">${chartTakeawayHtml(seatTakeaway(chartParties, seats))}${seatChart}<figcaption>Seats won${prevDetail ? ' (the table gives the change since the previous election)' : ''}.</figcaption>${seatData}</figure>` : ''}
      ${prevDetail && !referendum ? seatChangeFigure(rows, { title: prevDetail.title, file }) : ''}
      ${shareChart ? `<figure class="cg-chart">${chartTakeawayHtml(shareTakeaway(shareParties))}${shareChart}<figcaption>Share of the vote${withVotes < results.length ? ' in contests with a poll' : ''}. ${methodLink('shares')}</figcaption>${shareData}</figure>` : ''}
    </div>
    <section aria-labelledby="el-parties"><h2 id="el-parties">${referendum ? 'Result' : 'Parties'}</h2>
      <div class="cg-table-wrap"><table class="cg-table el-parties">
        <thead><tr><th scope="col">Party</th><th scope="col" class="num">Seats</th>${prevDetail ? '<th scope="col" class="num">±</th>' : ''}<th scope="col" class="num">Candidates</th>${votes ? '<th scope="col" class="num">Votes</th><th scope="col" class="num">Share</th>' : ''}${votes && prevVotes ? '<th scope="col" class="num">± pts</th>' : ''}</tr></thead>
        <tbody>${rows.map((p) => `<tr${p.gone ? ' class="el-gone"' : ''}><th scope="row">${partyChip(p.party, p.colour, p.partyId)}${asPrintedHtml(p.party, rowLabelsAsPrinted(p), esc)}${p.isNew ? ' <span class="cg-badge">new</span>' : ''}${p.gone ? ' <span class="el-muted">(did not stand)</span>' : ''}</th>`
          + `<td class="num">${fmtInt(p.seats)}</td>${prevDetail ? `<td class="num ${deltaClass(p.seatChange)}">${fmtDelta(p.seatChange)}</td>` : ''}<td class="num">${p.gone ? '' : fmtInt(p.stood)}</td>`
          + `${votes ? `<td class="num">${p.gone ? '' : partyVotesNotRecorded(p) ? `<span class="el-muted">${esc(NOTE.votesNotRecorded)}</span>` : fmtInt(p.votes)}</td><td class="num">${p.gone ? '' : fmtPct(p.share)}</td>` : ''}${votes && prevVotes ? `<td class="num ${deltaClass(p.shareChange)}">${fmtDelta(p.shareChange, 1)}</td>` : ''}</tr>`).join('')}</tbody>
      </table></div>
      ${polls && apart ? `<p class="el-muted" data-separate-polls>${esc(SUMS.separateShares)}</p>` : ''}
      ${prevDetail && votes && !prevVotes ? '<p class="el-muted">No vote change is given: the previous election has no recorded votes.</p>' : ''}
      ${referendum ? '' : methodNote('party-labels', [METHOD_NOTE.partyGrouped])}${prevDetail ? methodNote('change', [METHOD_NOTE.changeSince]) : ''}
    </section>
    ${referendum ? '' : designationHtml(detail, prevDetail)}
    ${prevDetail && !referendum ? seatChangesFrame() : ''}
    ${outgoingFrame(detail)}
    ${electedGenderFrame(detail)}
    ${councilStatisticsHtml(detail.councilStatistics, { esc, fmtInt, fmtPct, fmtDate, electionUrl: appUrl.election })}
    <section aria-labelledby="el-contests"><h2 id="el-contests">Contests</h2>
      <div class="cg-table-wrap"><table class="cg-table cg-table--compact el-contests">
        <thead><tr><th scope="col">Contest</th><th scope="col" class="num">Seats</th><th scope="col">Result</th><th scope="col" class="num">Valid poll</th><th scope="col" class="num">Turnout</th><th scope="col" class="num">${isStv(detail.votingSystem) ? 'Quota' : 'Majority'}</th></tr></thead>
        <tbody>${contestRows}</tbody>
      </table></div>
    </section>
    ${areaResultsFrame(detail)}
    ${ballotPapersHtml(detail.ballotPaperStatistics, { esc, fmtInt, fmtPct, fmtDate }, file)}
    ${stvTransfers ? electionStvHtml(transfersOpen(route.query)) : ''}
    ${stvTransfers ? modelTransfersFrame() : ''}
    ${referendum ? '' : otherSystemsSection(detail.votingSystem, results)}
    ${embedOfferSection({ election: electionSlug(key), title: detail.title })}
    <section aria-labelledby="el-sources" class="el-sources-section"><details class="el-fold el-sources"><summary><h2 id="el-sources">Sources</h2></summary>
      <div class="el-fold__body">
      <p>Each contest page lists the sources of its own figures. For the election as a whole:</p>
      ${volume ? `<p data-result-volume>${esc(LINKS_TEXT.volume)}: <a href="${esc(volume.url)}" rel="noopener">${esc(volume.title)}</a> <span class="el-muted">${esc(volume.publisher)}. ${esc(LINKS_TEXT.volumeNote)}</span></p>` : ''}
      <ul class="cg-citations">${refs || '<li>No election-level references recorded.</li>'}</ul>
      ${sourceTextsHtml(sourceTextsFor({ bodySlug: detail.bodySlug, from: detail.date, to: detail.date }))}
      ${agreeingArticlesHtml(detail.agreeingArticles)}
      ${literatureHtml(literature)}
      </div></details>
    </section>`;
  // el-context: "same votes, other systems" (loads when opened) and the embed panel when on.
  mountOtherSystems(root, detail, ctx);
  mountEmbedOffer(root, ctx);
  if (ctx) void mountAreaResults(root, detail, ctx);
  if (ctx) void mountOutgoing(root, detail, ctx);
  if (ctx) void mountElectedGender(root, detail, ctx);
  if (prevDetail && !referendum && ctx) void mountSeatChanges(root, { detail, prevDetail, results, slugsByName: contestSlugs(detail.resultEntries || []), contestUrl: (s) => appUrl.contest(key, s) }, ctx);
  if (stvTransfers && ctx) wireModelTransfers(root, detail, ctx);
  if (stvTransfers && ctx) wireElectionStv(root, detail, contestSlugs(detail.resultEntries || []), ctx);
  return detail.title;
}

/**
 * A recall petition's page: its one constituency's figures, with the election's references.
 * @param {HTMLElement} root
 * @param {import('../lib/api.js').ElectionDetail} detail
 * @returns {Promise<string>}
 */
async function renderRecallPetition(root, detail) {
  const [name, slugs] = [...contestSlugs(detail.resultEntries || [])][0] || ['', []];
  const { constituency } = await contestResult(detail.key, slugs[0] || '');
  // Its one constituency's sources (the Petition Officer's notice) are the petition's own, so they are
  // listed here as they are there, ahead of the election-level references.
  const [{ citation }, cites] = await Promise.all([import('./contest.js'), contestCitations(detail.key, Number(constituency?.['seq'])).catch(() => ({ citations: [] }))]);
  const own = strongestFirst((cites.citations || []).map((c) => ({ ...c, checked: c.checked === 1, check: c.checkNote ?? null })));
  const refs = (detail.references || []).map((r) => `<li><a href="${esc(r.url)}" rel="noopener">${esc(r.label)}</a></li>`).join('');
  const sources = `<section aria-labelledby="el-sources"><h2 id="el-sources">Sources</h2>
      ${own.length ? `<p>${esc(sourcesLead(own))}</p><ol class="cg-citations el-cites">${own.map(citation).join('')}</ol>` : ''}
      ${refs || !own.length ? `<ul class="cg-citations">${refs || '<li>No election-level references recorded.</li>'}</ul>` : ''}</section>`;
  root.innerHTML = recallPetitionHtml({ detail, petition: /** @type {import('./recall-petition.js').RecallPetition} */ (constituency?.['recallPetition'] || {}), name, onContest: false, sources });
  return detail.title;
}

/**
 * A polling day of 1934, 1955 or 1960 held as council statistics only (w52-local-stat-dates): the
 * Department's table for the councils that polled that day, how the day is dated, and the year's
 * other days. No seats, contests or party table: none are on file.
 * @param {HTMLElement} root
 * @param {import('../lib/api.js').ElectionDetail} detail
 * @returns {string}
 */
function renderStatisticsOnly(root, detail) {
  const key = detail.key;
  root.innerHTML = `
    <nav class="el-crumbs" aria-label="Breadcrumb"><a href="/elections/">Elections</a> › <a href="${appUrl.body(detail.bodySlug)}">${esc(detail.body)}</a> › ${esc(fmtDate(detail.date))}</nav>
    <header class="el-head">
      <h1>${esc(detail.title)}</h1>
      <p class="el-lead">${[fmtDate(detail.date), kindName(detail.kind, key)].filter(Boolean).map((t) => esc(t)).join(' · ')}</p>
    </header>
    <p class="cg-notice" data-statistics-only>${esc(COUNCIL_STATS_TEXT.statisticsOnly)}</p>
    <dl class="cg-facts el-stats">
      <div class="el-stats__wide"><dt>Elsewhere</dt><dd><a href="/browse/elections/${esc(electionSlug(key))}">Browse record</a></dd></div>
    </dl>
    ${councilStatisticsHtml(detail.councilStatistics, { esc, fmtInt, fmtPct, fmtDate, electionUrl: appUrl.election })}`;
  return detail.title;
}

/**
 * Contest slugs by contest name, from an election detail's result entries (the overall entry
 * left out). A key is "<election key>::<contest slug>".
 * @param {Array<{ key?: string, resultName?: string, resultKind?: string }>} entries
 */
export function contestSlugs(entries) {
  /** @type {Map<string, string[]>} */
  const out = new Map();
  for (const e of entries) {
    if (e.resultKind && e.resultKind !== 'constituency-result') continue;
    const slug = String(e.key || '').split('::')[1];
    if (!slug || !e.resultName) continue;
    if (!out.has(e.resultName)) out.set(e.resultName, []);
    /** @type {string[]} */ (out.get(e.resultName)).push(slug);
  }
  return out;
}

const deltaClass = (/** @type {number | null} */ v) => (v === null ? '' : (v > 0 ? 'cg-delta--positive' : v < 0 ? 'cg-delta--negative' : ''));
