/**
 * A contest (/elections/<election-slug>/<contest-slug>/): the full count sheet where the records
 * hold stage totals, the transfers of each stage, quota progress, an honest "Returned unopposed",
 * and the contest's sources with what each one covers.
 */
import { contestCitations, contestResult, electionDetail } from '../lib/api.js';
import { quotaBars } from '../lib/charts.js';
import { cellAt, countSheet, fptpMajority, isListSystem, listContestRows, quotaProgress } from '../lib/count.js';
import {
  appUrl, electionSlug, esc, fmtDate, fmtDelta, fmtInt, fmtPct, isStv, keyOfSlug, num, systemName, turnoutOf,
} from '../lib/format.js';
import { NOTE, contestLimits, electorateNoteLimits, firstPrefsOnlyLimit, limitHtml, underReviewLimit, unionRoll, votesMissingNote, winnersOnly } from '../lib/limits.js';
import { asPrintedHtml, nameAsPrintedHtml, partyChip } from '../lib/party.js';
import { CHART_TEXT, chartData } from '../lib/chart-data.js';
import { METHOD_NOTE, methodLink, methodNote } from '../lib/methods.js';
import { checkedFact, comparedOn } from '../lib/checked.js';
import { areaContextSection, contestLinker, mountAreaContext } from './area-context.js';
import { embedOfferSection, mountEmbedOffer } from './embed-offer.js';
import { personAppUrl, withMapFit } from '../lib/place-urls.js';
import { mountContestNav } from './contest-nav.js';
import { SHEET_TABLE } from '../state-machines.js';
import { STV_VIEW_TEXT, ntLabelHtml, ntNoteHtml, stvParts, wireStepper } from './stv-contest.js';
import { ORDER_TEXT, countEvents, countLabel, fill, orderText, quotaFraction, wordText } from '../lib/stv.js';
import { SOURCE_WORDS, sourceWords, sourcesLead, strongestFirst } from '../lib/source-words.js';
import { citationLinkOrder } from '../../../pkg/core/src/link-health.mjs';
import { anyParty, BALLOT_TEXT, ballotTable } from '../../../pkg/core/src/repeated-ballots.mjs';
import { statusKind } from '../../../pkg/core/src/election-domain.mjs';
import { NO_POLL_OUTCOME } from '../../../pkg/core/src/unopposed.mjs';
import { exclusionShownAt, lastCountNumber } from '../../../pkg/core/src/stv-stages.mjs';
import { referendumContestHtml } from './referendum.js';
import { recallPetitionHtml } from './recall-petition.js';
import { contestBallotPapersHtml } from '../lib/ballot-papers.js';
import { contestChangeFrame, mountContestChange } from './seat-change.js';
import { votesWentHtml } from './transfers.js';
import { LINKS_TEXT, literatureHtml, volumeFor } from '../lib/links-out.js';
import { resultVolumes } from '../../../pkg/registries/src/browser/election-context-facts.mjs';
import { alsoGivenHtml, alsoGivenRows } from '../../../pkg/core/src/also-given.mjs';
import { OFFICIAL_CHECK_TEXT, contestCheckTable, officialCheckHtml } from '../../../pkg/core/src/official-check.mjs';
import { icon } from '../lib/icons.js';
import { chamberColour } from '../lib/chambers.js';
import { isSearchPreviewEnabled } from '../../../assets/ui/search-preview-flag.js';

/** A party-list contest's table (keys of data/i18n/strings/elections.txt). */
export const LIST_TEXT = Object.freeze({ list: 'List', seats: 'Seats won', members: 'Members elected' });

/** @type {Record<string, string>} */
const KIND_NOTE = {
  stages: 'The full count, stage by stage, as the sources give it.',
  order: 'The sources give the first preferences and the count at which each candidate was elected or excluded, but not the totals at each count, so no transfers are shown.',
  ballots: '',
  single: '',
  unopposed: 'No poll was held: the members below were returned unopposed.',
  none: 'No votes are recorded for this contest in the sources Civgraph holds; only the candidates are known.',
};

/** @param {HTMLElement} root @param {import('../lib/route.js').Route} route @param {import('../app.js').ViewContext} ctx */
export async function render(root, route, ctx) {
  const eslug = /** @type {string} */ (route.election);
  const cslug = /** @type {string} */ (route.contest);
  // The contest is asked for with its election, at the key the address gives; an old address's
  // election has another key, and its contest is then read at that.
  const guess = keyOfSlug(eslug);
  const early = contestResult(guess, cslug).catch(() => null);
  const detail = await electionDetail(eslug);
  const result = (detail.key === guess ? await early : null) ?? await contestResult(detail.key, cslug);
  const cites = await contestCitations(detail.key, Number(result.constituency?.['seq'])).catch(() => ({ citations: [], literature: [] }));
  const c = result.constituency || {};
  // The contest's own system, which can differ from its election's: Dublin University in 1918 (STV
  // at a first-past-the-post election), Cork City's two seats then (block vote). The 1996 Forum's
  // regional pool is filed as 'ordinal', the registry's name for a referendum, so it takes the
  // election's.
  const system = c['votingSystem'] && c['votingSystem'] !== 'ordinal' ? String(c['votingSystem']) : detail.votingSystem;
  const stv = isStv(system) && !c['ballots'];
  // A party-list contest (the 1996 Forum): its lists, their seats and members, no majority (fix 6).
  const list = isListSystem(c['votingSystem'] || detail.votingSystem);
  const sheet = countSheet(/** @type {Array<Record<string, unknown>>} */ (result.candidates || []), {
    quota: c['quota'], validPoll: c['validPoll'] ?? c['totalVotes'], seatsTotal: c['seatsTotal'], nonTransferable: c['nonTransferable'],
    contestStatus: c['contestStatus'] || detail.contestStatus, bodySlug: detail.bodySlug, name: c['constituency'] ?? c['name'],
    votingSystem: c['votingSystem'] || detail.votingSystem, showValues: route.query.get('values') === '1', ballots: c['ballots'],
  });
  const valid = sheet.validPoll;
  const share = (/** @type {number | null} */ v) => (v !== null && valid ? (100 * v) / valid : null);
  // EL2: each limit of this contest's data, noted on it (lib/limits.js). Without its losers a
  // contest has no runner-up, so no majority.
  const limits = contestLimits(sheet, c);
  const votesNote = votesMissingNote(limits.votesMissing, fmtInt);
  const majority = !stv && !list && !sheet.ballots && !limits.losersMissing && !limits.votesMissing ? (num(c['majority']) ?? fptpMajority(sheet)) : null;
  // The source's turnout, else worked out from the total or the valid poll (lib/format.js turnoutOf).
  const turnoutFigure = turnoutOf({ ...c, validPoll: num(c['validPoll']) ?? (limits.losersMissing || limits.votesMissing ? null : num(c['totalVotes'])) }, c['votingSystem'] || detail.votingSystem);
  const turnout = turnoutFigure ? turnoutFigure.pct : null;
  // Figures this page works out, rather than reads: each says so beside it (lib/methods.js).
  const derived = {
    turnout: turnoutFigure !== null && turnoutFigure.basis !== 'source',
    majority: majority !== null && num(c['majority']) === null,
    valid: valid !== null && num(c['validPoll']) === null && num(c['totalVotes']) === null,
  };
  const how = (/** @type {boolean} */ on, /** @type {import('../lib/methods.js').MethodId} */ id, /** @type {string} */ sentence) => (on ? methodNote(id, [sentence], 'el-muted el-method el-method--fact') : '');
  const title = `${c['name'] || c['constituency']} – ${detail.title}`;
  // A contest whose sources name only the winners, or a seat filed at the Union (no poll), has its
  // own note (limits), not the kind's.
  const union = unionRoll(c);
  const kindNote = winnersOnly(c) || union || list ? '' : KIND_NOTE[sheet.kind];

  const facts = [
    ['Seats', fmtInt(c['seatsTotal'])],
    num(c['electorate']) !== null ? ['Electorate', fmtInt(c['electorate'])] : null,
    sheet.kind !== 'unopposed' && num(c['totalPoll']) !== null ? ['Total poll', fmtInt(c['totalPoll'])] : null,
    sheet.kind !== 'unopposed' && num(c['spoiled']) !== null ? ['Spoiled ballots', fmtInt(c['spoiled'])] : null,
    sheet.kind !== 'unopposed' && valid !== null ? ['Valid poll', `${fmtInt(valid)}${how(derived.valid, 'shares', METHOD_NOTE.validDerived)}`] : null,
    sheet.kind !== 'unopposed' && turnout !== null ? ['Turnout', `${fmtPct(turnout)}${how(derived.turnout, 'turnout', turnoutFigure?.basis === 'valid-poll' ? METHOD_NOTE.turnoutFromValid : METHOD_NOTE.turnoutDerived)}`] : null,
    sheet.ballots ? [BALLOT_TEXT.heading, fmtInt(sheet.ballots.length)] : null,
    stv && sheet.quota !== null ? ['Quota', fmtInt(sheet.quota)] : null,
    majority !== null && sheet.kind !== 'unopposed' ? ['Majority', `${fmtInt(majority)}${valid ? ` (${fmtPct((100 * majority) / valid)})` : ''}${how(derived.majority, 'majority', METHOD_NOTE.majorityDerived)}`] : null,
  ].filter(Boolean);

  let table = '';
  if (list) {
    const lists = listContestRows(/** @type {Array<Record<string, unknown>>} */ (result.candidates || []), /** @type {{ rows?: Array<Record<string, unknown>> } | null} */ (c['forum'] ?? null));
    table = `<div class="cg-table-wrap"><table class="cg-table el-sheet el-lists"><thead><tr><th scope="col">${esc(LIST_TEXT.list)}</th><th scope="col" class="num">Votes</th><th scope="col" class="num">Share</th><th scope="col" class="num">${esc(LIST_TEXT.seats)}</th><th scope="col">${esc(LIST_TEXT.members)}</th></tr></thead><tbody>${
      lists.map((l) => `<tr${l.seats ? ' class="cg-elected"' : ''}><th scope="row">${partyChip(l.party, l.colour, l.partyId)}${asPrintedHtml(l.party, l.partyAsPrinted, esc)}</th><td class="num">${fmtInt(l.votes)}</td><td class="num">${fmtPct(l.share)}</td><td class="num">${fmtInt(l.seats)}</td><td>${l.members.map((m) => personLink(m)).join(', ')}</td></tr>`).join('')
    }</tbody></table></div>`;
  } else if (sheet.kind === 'unopposed' || sheet.kind === 'none') {
    table = `<div class="cg-table-wrap"><table class="cg-table el-sheet"><thead><tr><th scope="col">Candidate</th><th scope="col">Party</th><th scope="col">Result</th></tr></thead><tbody>${
      sheet.rows.map((r) => `<tr${r.elected ? ' class="cg-elected"' : ''}><th scope="row">${personLink(r)}</th><td>${partyChip(r.party, r.colour, r.partyId)}${asPrintedHtml(r.party, r.partyAsPrinted, esc)}</td><td>${r.elected ? (union ? '<span class="cg-badge cg-badge--success">Member at the Union</span>' : sheet.kind === 'unopposed' ? '<span class="cg-badge cg-badge--success">Returned unopposed</span>' : '<span class="cg-badge cg-badge--success">Elected</span>') : esc(r.status || 'Not elected')}${sheet.kind === 'none' ? ' <span class="el-muted">votes not recorded</span>' : ''}</td></tr>`).join('')
    }</tbody></table></div>`;
  } else if (sheet.kind === 'ballots') {
    table = ballotsTableHtml(sheet);
  } else if (sheet.kind === 'stages') {
    table = `<div class="cg-table-wrap el-sheet-wrap" id="el-sheet-full">${stageTableHtml(sheet, stv)}</div>`;
  } else {
    table = `<div class="cg-table-wrap"><table class="cg-table el-sheet"><thead><tr><th scope="col">Candidate</th><th scope="col">Party</th><th scope="col" class="num">${stv ? 'First preferences' : 'Votes'}</th><th scope="col" class="num">Share</th><th scope="col">Outcome</th></tr></thead><tbody>${
      [...sheet.rows].sort((a, b) => (b.firstPrefs ?? -1) - (a.firstPrefs ?? -1)).map((r) => `<tr${r.elected ? ' class="cg-elected"' : ''}><th scope="row">${personLink(r)}</th><td>${partyChip(r.party, r.colour, r.partyId)}${asPrintedHtml(r.party, r.partyAsPrinted, esc)}</td><td class="num">${limits.votesMissing && r.firstPrefs === null && !r.unopposed && !r.autoReturned ? `<span class="el-muted">${esc(NOTE.votesNotRecorded)}</span>` : fmtInt(r.firstPrefs)}</td><td class="num">${fmtPct(share(r.firstPrefs))}</td><td>${outcome(r, sheet.kind === 'order', sheet)}</td></tr>`).join('')
    }</tbody></table></div>`;
  }

  // The order of election, where it is derived rather than printed, says so once under the table.
  const orderNote = sheet.rows.some((r) => r.electedOrderBasis === 'derived') ? `<p class="el-muted" data-order-note>${esc(ORDER_TEXT.derived)}</p>` : '';
  // el-stv: what each count did, the stepper, the transfers and the whole count as a flow (views/stv-contest.js).
  const stvp = stv ? stvParts(sheet, route.query, `${electionSlug(detail.key)}-${cslug}-transfers`) : null;
  const quota = stv && sheet.quota && (sheet.kind === 'stages' || sheet.kind === 'single' || sheet.kind === 'order') ? quotaProgress(sheet) : [];
  // Strongest first: an official return before a book, a book before a results website (fix 10).
  const citations = strongestFirst((cites.citations || []).map((c) => ({ ...c, checked: c.checked === 1, check: c.checkNote ?? null })));
  const quotaData = quota.length ? chartData({
    id: 'quota', caption: CHART_TEXT.quotaProgress, file: `${electionSlug(detail.key)}-${cslug}-quota`,
    columns: [{ label: CHART_TEXT.candidate }, { label: CHART_TEXT.votes, num: true, format: fmtInt }, { label: STV_VIEW_TEXT.quotas, num: true, format: (v) => (v === null || v === undefined ? '' : quotaFraction(Number(v))), csv: (v) => (v === null || v === undefined ? '' : Number(Number(v).toFixed(4))) }],
    // el-stv: in quotas, as the bars are, never as a percentage.
    rows: quota.map((r) => [r.name, r.total, r.ratio]),
  }) : '';
  // Benchmark improvement 9: the official result volume, and the contest's election literature read
  // with its citations (w40-leaflets), linked (lib/links-out.js).
  const volume = volumeFor(resultVolumes, detail.key);
  const linksOut = (volume ? `<p data-result-volume>${esc(LINKS_TEXT.volume)}: <a href="${esc(volume.url)}" rel="noopener">${esc(volume.title)}</a> <span class="el-muted">${esc(volume.publisher)}</span></p>` : '')
    + literatureHtml(cites.literature);
  const feature = /** @type {{ layerId?: string | null, featureName?: string | null } | null} */ (result.feature);
  const searchPreview = isSearchPreviewEnabled();
  const contestMapHref = searchPreview && detail.interactiveUrl && (feature?.layerId || detail.layerId)
    ? withMapFit(detail.interactiveUrl, feature?.layerId || detail.layerId, feature?.featureName || String(c['name'] || c['constituency'] || ''))
    : (detail.interactiveUrl && detail.layerId ? detail.interactiveUrl : '');
  const sources = `<section aria-labelledby="el-sources" class="el-sources-section"><details class="el-fold el-sources"><summary><h2 id="el-sources">Sources</h2></summary>
      <div class="el-fold__body">
      ${citations.length ? `<p>${esc(sourcesLead(citations))}</p><ol class="cg-citations el-cites">${citations.map(citation).join('')}</ol>`
        : '<p class="cg-notice cg-notice--warning">No source is recorded for this contest yet.</p>'}
      ${linksOut}
      <p class="el-muted"><a href="/browse/elections/${esc(electionSlug(detail.key))}-${esc(cslug)}">Browse record</a>${contestMapHref ? ` · <a href="${esc(contestMapHref)}">on the map</a>` : ''}</p>
      </div></details>
    </section>`;
  // Rejected ballot papers by reason, and postal and proxy votes, where held (lib/ballot-papers.js).
  const ballotPapers = contestBallotPapersHtml(/** @type {import('../lib/ballot-papers.js').ContestBallotPapers | null} */ (c['ballotPapers'] ?? null), detail.ballotPaperStatistics, { esc, fmtInt, fmtPct, fmtDate });
  // A referendum's area has options, not candidates or seats (views/referendum.js).
  if (detail.contestType === 'referendum') {
    root.innerHTML = referendumContestHtml({ detail, contest: /** @type {Record<string, unknown>} */ (c), rows: sheet.rows, ballotPapers, sources });
    return title;
  }
  // A recall petition is signed, not voted in (views/recall-petition.js).
  if (c['recallPetition']) {
    root.innerHTML = recallPetitionHtml({ detail, petition: /** @type {import('./recall-petition.js').RecallPetition} */ (c['recallPetition']), name: String(c['name'] || c['constituency'] || ''), onContest: true, sources });
    return title;
  }

  // O10: Northern Ireland's council results 1921-67 are under review (lib/limits.js).
  const review = underReviewLimit(detail);
  // Where the contest or its round is on file in part (owner, 6 Dec 2026, "Do 1-3", item 3): a
  // pre-1973 council round's completeness line, and an STV count with first preferences only.
  const partial = [
    typeof detail.completenessNote === 'string' && detail.completenessNote ? /** @type {import('../lib/limits.js').Limit} */ ({ id: 'completeness', sentences: [detail.completenessNote] }) : null,
    kindNote ? null : firstPrefsOnlyLimit(sheet, system),
    // The electorates of 1833-49 (lib/limits.js electorateNoteLimits), beside the figure they qualify.
    ...electorateNoteLimits(c['contestNotes']),
  ].filter((l) => l !== null).map((l) => limitHtml(/** @type {import('../lib/limits.js').Limit} */ (l), esc, 'cg-notice', l?.id === 'first-prefs-only' ? methodLink('coverage') : '')).join('');
  root.innerHTML = `
    <nav class="el-crumbs" aria-label="Breadcrumb"><a href="/elections/">Elections</a> › <a href="${appUrl.body(detail.bodySlug)}">${esc(detail.body)}</a> › <a href="${appUrl.election(detail.key)}">${esc(detail.title)}</a> › ${esc(c['name'] || c['constituency'])}</nav>
    <header class="el-head el-head--chamber" style="--chamber:${chamberColour(detail.bodySlug)}">
      <div class="el-head__main">
      <h1>${esc(c['name'] || c['constituency'])}</h1>
      <p class="el-lead"><a href="${appUrl.election(detail.key)}">${esc(detail.title)}</a> · ${esc(fmtDate(detail.date))}${systemName(system) ? ` · <span data-system>${stv ? `<button type="button" class="cg-glossary-term" data-glossary-term="stv" aria-haspopup="dialog" aria-expanded="false">${esc(systemName(system))}</button>` : esc(systemName(system))}</span>` : ''}</p>
      </div>
      <span class="el-head__glyph" aria-hidden="true">${icon('hemicycle', { size: 34 })}</span>
    </header>
    ${review ? limitHtml(review, esc, 'cg-notice cg-notice--warning') : ''}
    <dl class="cg-facts el-stats">${/** @type {string[][]} */ (facts).map(([k, v]) => `<div><dt>${k === 'Quota' ? '<button type="button" class="cg-glossary-term" data-glossary-term="droop-quota" aria-haspopup="dialog" aria-expanded="false">Quota</button>' : esc(k)}</dt><dd>${v}</dd></div>`).join('')}${checkedFact(citations) ? `<div class="el-stats__wide">${checkedFact(citations)}</div>` : ''}</dl>
    ${kindNote ? `<p class="cg-notice${sheet.kind === 'none' ? ' cg-notice--warning' : ''}">${esc(kindNote)}</p>` : ''}${partial}
    ${limits.notes.map((l) => limitHtml(l, esc, 'cg-notice', l.id === 'losers' ? methodLink('losers') : '')).join('')}${votesNote ? limitHtml(votesNote, esc) : ''}
    <section aria-labelledby="el-result"><h2 id="el-result">${sheet.kind === 'stages' ? 'Count sheet' : sheet.kind === 'ballots' ? BALLOT_TEXT.heading : 'Result'}</h2>${valuesSwitchHtml(sheet)}${stvp?.stepper ? `<p class="el-narrow-only"><button type="button" class="cg-button" data-sheet-toggle aria-expanded="false" aria-controls="el-sheet-full">${esc(STV_VIEW_TEXT.fullTable)}</button></p>` : ''}${table}${orderNote}${ntNoteHtml(sheet)}${stvp ? stvp.afterSheet : ''}</section>
    ${stvp ? stvp.stepper : ''}
    ${quota.length ? `<section aria-labelledby="el-quota"><h2 id="el-quota">Progress to the quota</h2><figure class="cg-chart">${quotaBars(quota, /** @type {number} */ (sheet.quota))}<figcaption>Each candidate's votes at ${sheet.kind === 'stages' ? 'their last count' : 'the first count'}, against the quota of ${fmtInt(sheet.quota)}. ${methodLink('majority')}</figcaption>${quotaData}</figure></section>` : ''}
    ${stvp ? stvp.sections : ''}
    ${stvp ? votesWentHtml(stvp.events, sheet) : ''}
    ${officialCheckSection(c, /** @type {Array<Record<string, unknown>>} */ (result.candidates || []))}${alsoGivenSection(c, /** @type {Array<Record<string, unknown>>} */ (result.candidates || []))}
    ${ballotPapers}
    ${contestChangeFrame()}
    ${areaContextSection()}
    ${embedOfferSection({ election: electionSlug(detail.key), contest: cslug, title })}
    ${sources}`;
  // el-context: the area in the census (filled after the page draws), and the embed panel when on.
  mountAreaContext(root, { layerId: feature?.layerId || detail.layerId, area: feature?.featureName || String(c['name'] || c['constituency'] || ''), date: detail.date }, ctx, { linkFor: contestLinker(detail.key, detail.resultEntries || []) });
  mountEmbedOffer(root, ctx);
  // Benchmark improvement 1: each party's share against the previous general election (views/seat-change.js).
  void mountContestChange(root, { detail, name: String(c['name'] || c['constituency'] || ''), rows: sheet.rows, stv }, ctx);
  // Arrows to the contests before and after this one under the same name (el-places).
  void mountContestNav(root, { electionKey: detail.key, contestSlug: cslug, seq: Number(c['seq']), name: String(c['name'] || c['constituency']), bodySlug: detail.bodySlug, stale: ctx.stale });
  wireSheet(root, sheet, stv, ctx);
  if (stvp) wireStepper(root, sheet, stvp.events, route.query, ctx);
  // The Seanad panels' switch between votes and the printed values (?values=1).
  root.querySelector('[data-values-switch]')?.addEventListener('change', (e) => {
    const q = new URLSearchParams(route.query);
    if (/** @type {HTMLInputElement} */ (e.target).checked) q.set('values', '1'); else q.delete('values');
    const s = q.toString();
    ctx.navigate(`${location.pathname}${s ? `?${s}` : ''}`, { replace: true, keepScroll: true });
  }, { signal: ctx.signal });
  return title;
}

/**
 * A contest checked against its official results (packages/core/src/official-check.mjs; owner, 24 Dec
 * 2026): the table that replaces its correction note, under the note's own label, with Civgraph's
 * figures added up from the candidates on this page. What the table cannot hold stays as the note's
 * sentences, beneath it.
 * @param {Record<string, unknown>} c the contest
 * @param {Array<Record<string, unknown>>} candidates
 */
export function officialCheckSection(c, candidates) {
  const check = /** @type {import('../../../pkg/core/src/official-check.mjs').OfficialCheck | import('../../../pkg/core/src/official-check.mjs').NoteCheck | undefined} */ (c['officialCheck']);
  if (!check) return '';
  const table = contestCheckTable(check, comparedCandidates(candidates), { formatNumber: fmtInt, figures: { electorate: num(c['electorate']), seats: num(c['seatsTotal']), quota: num(c['quota']), spoiled: num(c['spoiled']), totalPoll: num(c['totalPoll']) } });
  const notes = Array.isArray(c['contestNotes']) ? /** @type {Array<{ label?: string, text?: string }>} */ (c['contestNotes']) : [];
  const left = notes.filter((n) => n.label === OFFICIAL_CHECK_TEXT.heading && n.text).map((n) => `<p>${esc(n.text)}</p>`).join('');
  return `<section aria-labelledby="el-corrected" class="el-official-check"><h2 id="el-corrected">${esc(OFFICIAL_CHECK_TEXT.heading)}</h2>${officialCheckHtml(table, esc)}${left}</section>`;
}

/**
 * A contest decided by repeated ballots: each candidate's votes at each ballot, and under them what
 * the source gives of each. A name not on a ballot is a dash, never 0 and never blank.
 * @param {ReturnType<typeof countSheet>} sheet
 */
export function ballotsTableHtml(sheet) {
  const table = ballotTable(sheet.rows, sheet.ballots || [], (r) => ({ elected: r.elected, counts: r.cells }));
  const party = anyParty(sheet.rows.map((r) => r.party));
  const absent = `<td class="num el-absent"><span role="img" aria-label="${esc(BALLOT_TEXT.absent)}">–</span></td>`;
  return `<div class="cg-table-wrap" tabindex="0" role="region" aria-label="${esc(BALLOT_TEXT.heading)}"><table class="cg-table cg-table--compact cg-table--sticky-first cg-table--ballots el-sheet">
      <thead><tr><th scope="col">Candidate</th>${party ? '<th scope="col">Party</th>' : ''}${table.columns.map((h) => `<th scope="col" class="num">${esc(h)}</th>`).join('')}<th scope="col">Outcome</th></tr></thead>
      <tbody>${table.rows.map(({ row, votes }) => `<tr${row.elected ? ' class="cg-elected"' : ''}><th scope="row">${personLink(row)}</th>${party ? `<td>${partyChip(row.party, row.colour, row.partyId)}${asPrintedHtml(row.party, row.partyAsPrinted, esc)}</td>` : ''}${
        votes.map((v) => (v === null ? absent : `<td class="num">${typeof v === 'number' ? fmtInt(v) : esc(v)}</td>`)).join('')}<td>${outcome(row, false)}</td></tr>`).join('')}${
        table.facts.map((f) => `<tr class="cg-table__fact"><th scope="row">${esc(f.label)}</th>${party ? '<td></td>' : ''}${
        f.cells.map((v) => `<td class="num">${v === null ? esc(BALLOT_TEXT.notRecorded) : typeof v === 'number' ? fmtInt(v) : esc(v)}</td>`).join('')}<td></td></tr>`).join('')}</tbody>
    </table></div><p class="el-muted" data-ballots-key>– ${esc(BALLOT_TEXT.absent)}</p>`;
}

/** The contest's candidates, as its tables compare them. @param {Array<Record<string, unknown>>} candidates */
const comparedCandidates = (candidates) => candidates.map((k) => ({
  name: String(k['name'] || ''),
  party: String(k['party'] || ''),
  shownParty: String(k['partyName'] || k['party'] || ''),
  firstPrefs: num(k['firstPrefs']),
  elected: k['elected'] === 1 || k['elected'] === true,
}));

/**
 * What a contest's sources give beside its figures (packages/core/src/also-given.mjs), as a table.
 * @param {Record<string, unknown>} c the contest
 * @param {Array<Record<string, unknown>>} candidates
 */
export function alsoGivenSection(c, candidates) {
  const given = /** @type {import('../../../pkg/core/src/also-given.mjs').AlsoGiven[] | undefined} */ (c['alsoGiven']);
  if (!given?.length) return '';
  const rows = alsoGivenRows(given, comparedCandidates(candidates), { formatNumber: fmtInt, figures: { electorate: num(c['electorate']), validPoll: num(c['validPoll']), spoiled: num(c['spoiled']) } });
  return `<section aria-labelledby="el-also-given" class="el-official-check"><h2 id="el-also-given">${esc(OFFICIAL_CHECK_TEXT.alsoGiven)}</h2>${alsoGivenHtml(rows, esc)}</section>`;
}

/** How many counts fit across a printed page (portrait A4). */
const PRINTED_COUNTS = 5;

/**
 * The count sheet's table: every candidate at every count; or, for print, at the counts from
 * `from` up to `to` (the party on the first part, the outcome on the last).
 * @param {ReturnType<typeof countSheet>} sheet @param {boolean} stv @param {number} [from] @param {number} [to]
 */
export function stageTableHtml(sheet, stv, from = 0, to = sheet.stages.length) {
  const stages = sheet.stages;
  const nt = sheet.nonTransferable;
  const party = from === 0;
  const last = to >= stages.length;
  const shown = stages.map((s, i) => /** @type {[number, number]} */ ([s, i])).slice(from, to);
  // Each stage's header says what it did, in the body's word: "Stage 3 Exclusion of A, B",
  // "Count 2 Transfer of A's surplus" (lib/stv.js countLabel; owner, 28 Nov 2026).
  const heads = stv ? countEvents(sheet).map((ev) => countLabel(ev, sheet)) : stages.map((s) => fill(wordText(sheet).column, { count: s }));
  return `<table class="cg-table cg-table--compact cg-table--sticky-first el-sheet">
      <caption class="el-sr">Count sheet: each candidate's total at each count, with the transfer received (+) or distributed (−) above it.</caption>
      <thead><tr><th scope="col">Candidate</th>${party ? '<th scope="col">Party</th>' : ''}${shown.map(([s, i]) => `<th scope="col" class="num el-stage-head">${esc(heads[i] || fill(wordText(sheet).column, { count: s }))}</th>`).join('')}${last ? '<th scope="col">Outcome</th>' : ''}</tr></thead>
      <tbody>${sheet.rows.map((r) => `<tr${r.elected ? ' class="cg-elected"' : ''}><th scope="row">${personLink(r)}</th>${party ? `<td>${partyChip(r.party, r.colour, r.partyId)}${asPrintedHtml(r.party, r.partyAsPrinted, esc)}</td>` : ''}${
        shown.map(([s, i]) => {
          const k = cellAt(r, s);
          if (!k || k.total === null) return '<td class="num el-blank"></td>';
          const prev = i ? cellAt(r, stages[i - 1]) : null;
          const t = i ? (k.transfers ?? (prev && prev.total !== null ? k.total - prev.total : null)) : null;
          const done = (r.excludedAt !== null && s > r.excludedAt) || (r.elected && r.electedAt !== null && s > r.electedAt && t === 0);
          return `<td class="num${done ? ' el-done' : ''}${r.electedAt === s ? ' el-at-elected' : ''}${r.excludedAt === s ? ' el-at-excluded' : ''}">${t ? `<span class="el-transfer ${t > 0 ? 'cg-delta--positive' : 'cg-delta--negative'}">${fmtDelta(t, Number.isInteger(t) ? 0 : 2)}</span>` : ''}${fmtInt(k.total)}</td>`;
        }).join('')
      }${last ? `<td>${outcome(r, true, sheet)}</td>` : ''}</tr>`).join('')}
      ${nt.size ? `<tr class="el-nt"><th scope="row">${ntLabelHtml(sheet)}</th>${party ? '<td></td>' : ''}${shown.map(([s]) => { const v = nt.get(s); return `<td class="num">${v && v.total !== null ? fmtInt(v.total) : ''}</td>`; }).join('')}${last ? '<td></td>' : ''}</tr>` : ''}
      </tbody></table>`;
}

/** The whole count sheet for paper: as many tables as its counts need, one under another. @param {ReturnType<typeof countSheet>} sheet @param {boolean} stv */
export function printedSheetHtml(sheet, stv) {
  /** @type {string[]} */
  const parts = [];
  for (let from = 0; from < sheet.stages.length; from += PRINTED_COUNTS) parts.push(stageTableHtml(sheet, stv, from, from + PRINTED_COUNTS));
  return parts.join('');
}

/**
 * The count sheet's two wirings: its button on a phone, where the stepper stands in for the wide
 * table; and print, which takes the whole sheet in parts that fit the page, whatever is on screen.
 * @param {HTMLElement} root @param {ReturnType<typeof countSheet>} sheet @param {boolean} stv @param {{ signal: AbortSignal }} ctx
 */
function wireSheet(root, sheet, stv, ctx) {
  const full = /** @type {HTMLElement | null} */ (root.querySelector('#el-sheet-full'));
  if (!full) return;
  const button = root.querySelector('[data-sheet-toggle]');
  const shown = SHEET_TABLE.start();
  button?.addEventListener('click', () => {
    shown.to(shown.state() === 'open' ? 'closed' : 'open');
    const open = shown.state() === 'open';
    button.setAttribute('aria-expanded', String(open));
    full.toggleAttribute('data-open', open);
  }, { signal: ctx.signal });
  const clear = () => root.querySelector('.el-print-sheet')?.remove();
  window.addEventListener('beforeprint', () => {
    clear();
    const copy = document.createElement('div');
    copy.className = 'el-print-sheet';
    copy.innerHTML = printedSheetHtml(sheet, stv);
    full.after(copy);
  }, { signal: ctx.signal });
  window.addEventListener('afterprint', () => { clear(); }, { signal: ctx.signal });
}

/**
 * The Seanad panels' switch (owner, 28 Nov 2026): each ballot paper is valued at 1,000 in the
 * printed figures; the sheet shows votes unless the reader asks for the values.
 * @param {ReturnType<typeof countSheet>} sheet
 */
export function valuesSwitchHtml(sheet) {
  if (sheet.paper <= 1) return '';
  return `<label class="el-values-switch"><input type="checkbox" data-values-switch${sheet.showsValues ? ' checked' : ''}> ${esc(fill(VALUES_TEXT.show, { n: fmtInt(sheet.paper) }))}</label>`
    + `<p class="el-muted" data-values-note>${esc(fill(sheet.showsValues ? VALUES_TEXT.values : VALUES_TEXT.votes, { n: fmtInt(sheet.paper) }))}</p>`;
}

/** The switch's words (data/i18n/strings/elections.txt). */
export const VALUES_TEXT = Object.freeze({
  show: 'Show values ({n} per vote)',
  votes: 'Figures are votes: the printed values divided by {n}.',
  values: 'Figures are the printed values: {n} for each vote.',
});

/** @param {{ name: string, personId?: string | null, personSlug?: string | null, nameAsPrinted?: string | null }} r */
function personLink(r) {
  // The person's career in the app (el-places), which links on to their Browse page.
  const url = personAppUrl(r);
  // The name as printed beside it where it differs (decision O5), as Browse shows it.
  return (url ? `<a href="${esc(url)}">${esc(r.name)}</a>` : esc(r.name)) + nameAsPrintedHtml(r.name, r.nameAsPrinted, esc);
}

/**
 * A candidate's outcome. With `order`, the stage: "Elected Stage 1" (the stage they reached the
 * quota at), "Excluded Stage 2/6" (the stage at whose end they were lowest, of the stages), in the
 * body's word (owner, 28 Nov 2026); a candidate still in the count when the seats were filled is
 * "Not elected".
 * @param {import('../lib/count.js').SheetRow} r @param {boolean} [order] @param {ReturnType<typeof countSheet> | null} [sheet]
 */
export function outcome(r, order = true, sheet = null) {
  if (r.unopposed) return `<span class="cg-badge cg-badge--success">${NO_POLL_OUTCOME.unopposed}</span>`;
  if (r.autoReturned) return `<span class="cg-badge cg-badge--success">${NO_POLL_OUTCOME['auto-returned']}</span> <span class="el-muted">outgoing Ceann Comhairle, no poll for this seat</span>`;
  const text = wordText(sheet);
  const total = lastCountNumber(sheet?.kind === 'stages' ? sheet.stages : [], [r, ...(sheet?.rows || [])].flatMap((x) => [x.electedAt || 0, x.excludedAt || 0]));
  const place = r.electedOrder ? ` <span class="el-muted" data-elected-order>${esc(orderText(r.electedOrder))}</span>` : '';
  if (r.elected) return `<span class="cg-badge cg-badge--success">${esc(order && r.electedAt ? fill(text.electedBadge, { count: r.electedAt }) : 'Elected')}</span>${place}`;
  // The count whose column passes the votes on, as its header says (O4, fix 7); an order-only
  // sheet has no such column and keeps the count the source gives.
  const shownAt = sheet?.kind === 'stages' ? exclusionShownAt(r.excludedAt, sheet.stages) : r.excludedAt;
  if (r.excludedAt) return `<span data-outcome="excluded">${esc(order ? fill(text.excludedBadge, { count: shownAt ?? r.excludedAt, total }) : 'Excluded')}</span>`;
  // A source's "Excluded" with no stage to it is a candidate left over when the seats were filled.
  const kind = statusKind(r.status);
  return esc(!r.status || kind === 'not-elected' || kind === 'excluded' ? 'Not elected' : r.status);
}

/** One citation: title (linked), publisher, kind and what it covers, and how it was checked (lib/source-words.js). */
/** A citation whose link the link review found dead (urlDead) shows its archived copy first and the original struck through (citationLinkOrder). */
/** @param {{ url?: string | null, title?: string | null, host?: string | null, archiveUrl?: string | null, urlDead?: number | boolean | null, publisher?: string | null, kind?: string | null, scope?: string | null, basis?: string | null, check?: string | null, checked?: boolean, accessed?: string | null }} ci */
export function citation(ci) {
  const w = sourceWords(ci);
  const at = citationLinkOrder(ci);
  const link = (at.main ? `<a href="${esc(at.main)}" rel="noopener">${esc(w.title)}</a>` : esc(w.title))
    + (at.mainIsArchive ? ` (${esc(SOURCE_WORDS.archivedCopy)})` : '');
  const archive = (at.archive ? ` (<a href="${esc(at.archive)}" rel="noopener">${esc(SOURCE_WORDS.archivedCopy)}</a>)` : '')
    + (at.deadOriginal ? ` <span class="el-muted" data-link="dead"><s><a href="${esc(at.deadOriginal)}" rel="noopener">${esc(SOURCE_WORDS.deadOriginal)}</a></s></span>` : '');
  const bits = [
    ci.publisher && !w.title.includes(String(ci.publisher)) ? esc(ci.publisher) : '',
    w.kind ? esc(w.kind) : '',
    w.scope ? esc(w.scope) : '',
  ].filter(Boolean).join(' · ');
  const badge = `<span class="cg-badge${w.badge === 'checked' ? ' cg-badge--success' : ''}" data-check="${w.badge}">${esc(w.badgeText)}</span>`;
  const check = w.note || ci.checked || w.badge === 'partly' ? `<div class="el-check">${badge}${w.note ? ` ${esc(w.note)}` : ''}${comparedOn(ci)}</div>` : '';
  const drawerBtn = isSearchPreviewEnabled()
    ? `<button type="button" class="cg-source-trigger" data-source-drawer data-source-title="${esc(w.title)}" data-source-publisher="${esc(ci.publisher || '')}" data-source-url="${esc(at.main || ci.url || '')}" data-source-archive-url="${esc(at.archive || ci.archiveUrl || '')}" data-source-kind="${esc(w.kind || '')}" data-source-note="${esc(w.note || w.scope || '')}">Details</button>`
    : '';
  return `<li>${link}${archive}${drawerBtn}${bits ? `<div class="el-muted">${bits}</div>` : ''}${check}</li>`;
}
