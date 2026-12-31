import {
  buildCandidateSummary,
  buildPartySummary
} from '../../core/src/election-domain.mjs';
import { escapeHtml } from '../../core/src/html.js';
import { siteNumber } from '../../core/src/format.js';
import { alsoGivenHtml, alsoGivenRows } from '../../core/src/also-given.mjs';
import { OFFICIAL_CHECK_TEXT, contestCheckTable, officialCheckHtml } from '../../core/src/official-check.mjs';
import { citationLinkOrder } from '../../core/src/link-health.mjs';
import { BESIDE_VIEWS, contestAsideHtml, contestNoteLabels, paneLayoutHtml } from './election/contest-aside.mjs';

/** @typedef {import('../../core/src/election-view-model.mjs').ElectionResult} ElectionResult */
/** @typedef {import('../../core/src/election-view-model.mjs').ElectionRecord} ElectionRecord */
/** @typedef {NonNullable<ElectionResult['candidates']>[number]} ResultCandidate */
/**
 * A constituency result's view: 'counts', 'animation' and 'party' draw their own tables, and any
 * other view named (the address keeps an odd one as it is, panel-model.mjs PANEL_VIEWS) draws the
 * candidate table. A derived display kind, not state.
 * @typedef {'counts' | 'animation' | 'party' | 'candidate' | string} ConstituencyTableView
 */

/**
 * Where a contest's figures came from: one entry of the provenance shard the manager attaches
 * to the bundle (packages/map/src/election/transport.mjs loadProvenanceShard), keyed by the
 * contest name lower-cased with everything but letters and digits removed.
 * @typedef {{
 *   source?: {
 *     title?: string,
 *     publisher?: string,
 *     host?: string,
 *     url?: string,
 *     edition?: string,
 *     locator?: string,
 *     scope?: string,
 *     checked?: boolean,
 *     archiveUrl?: string,
 *     urlDead?: boolean
 *   },
 *   status?: string,
 *   relatedWikipedia?: string,
 *   figureNotes?: Array<{ title?: string, text?: string }>
 * }} ProvenanceEntry
 */

/**
 * What the pane asks of its host, the election manager (packages/map/app/election-manager.js):
 * the active election, the pane's settings and the table renderers, each returning HTML.
 * @typedef {{
 *   paneRendererId?: string,
 *   activeLocalMode?: string,
 *   countDetailedView?: boolean,
 *   activeBundle: ElectionRecord & { provenance?: Record<string, ProvenanceEntry> | null },
 *   currentResults: () => ElectionResult[],
 *   formatPaneElectionTitle: () => string,
 *   isLocalGovernmentElection: () => boolean,
 *   isCouncilAggregateResult?: (result: ElectionResult) => boolean,
 *   isSingleSeatFptpResult?: (result: ElectionResult) => boolean,
 *   isReferendumElection?: (result?: ElectionResult | null) => boolean,
 *   isTurnoutGeographyMode?: () => boolean,
 *   isAreaResultsGeographyMode?: () => boolean,
 *   renderAreaResultsGeographyPanel?: () => string,
 *   isForumResult: (result: ElectionResult | null) => boolean,
 *   resultHasAnimation: (result: ElectionResult) => boolean,
 *   withPartyDeltas: (rows: unknown[], options: { mainLike: boolean }) => unknown[],
 *   withCandidateDeltas: (rows: unknown[], options?: { mainLike: boolean }) => unknown[],
 *   renderTrendsPanel?: (result: ElectionResult | null) => string,
 *   renderTurnoutGeographyPanel: () => string,
 *   renderTurnoutConstituencyDetail: (result: ElectionResult) => string,
 *   renderRecallPetitionOverview: (results: ElectionResult[]) => string,
 *   renderRecallPetitionResult: (result: ElectionResult) => string,
 *   renderDistrictResults: (view: string) => string,
 *   renderDataCoverageNotice: () => string,
 *   renderMapDisplayControls: () => string,
 *   renderReferendumConstituencySummaryTable: (results: ElectionResult[]) => string,
 *   renderMainParityPartyTable: (rows: unknown[], results: ElectionResult[], options?: { referendum?: boolean }) => string,
 *   renderCandidateSummaryTable: (rows: unknown[]) => string,
 *   renderLocalPartySummaryTable: (results: ElectionResult[]) => string,
 *   renderCouncilAggregateResults: (result: ElectionResult, view: string) => string,
 *   renderReferendumResultTable: (candidates: ResultCandidate[], result: ElectionResult) => string,
 *   renderSingleSeatFptpResultsTable?: (candidates: ResultCandidate[], result: ElectionResult) => string,
 *   renderConstituencyCandidateTable: (candidates: ResultCandidate[], result: ElectionResult) => string,
 *   renderConstituencyPartyTable: (candidates: ResultCandidate[], result: ElectionResult) => string,
 *   renderCountTable: (result: ElectionResult, candidates: ResultCandidate[]) => string,
 *   renderAnimationNotice: (result: ElectionResult) => string,
 *   renderCandidateEntity: (entity: unknown) => string,
 *   renderPartyEntity: (entity: unknown) => string
 * }} PaneHost
 */

/**
 * Engine-neutral election results pane contract.
 *
 * The main site owns the election pane behaviour. Test2 uses this contract so
 * its MapLibre map can supply drawing/selection state without maintaining a
 * separate election-pane wrapper that drifts from the main UI.
 */
export class MainElectionPaneContract {
  /** @param {PaneHost} host */
  constructor(host) {
    this.host = host;
    this.rendererId = host?.paneRendererId || 'test2-main-pane-contract';
  }

  /** @param {ElectionResult | null} [selectedResult] */
  renderTitle(selectedResult = null) {
    if (selectedResult?.constituency) return selectedResult.constituency;
    return this.host.formatPaneElectionTitle();
  }

  /** @param {ElectionResult | null} [selectedResult] */
  renderHeaderRight(selectedResult = null, activeView = 'party') {
    const isCouncilAggregate = Boolean(selectedResult && this.host.isCouncilAggregateResult?.(selectedResult));
    const isSingleSeatFptp = Boolean(selectedResult && !isCouncilAggregate && this.host.isSingleSeatFptpResult?.(selectedResult));
    const isReferendum = Boolean(this.host.isReferendumElection?.(selectedResult));
    const localModeControl = (!selectedResult || isCouncilAggregate) && this.host.isLocalGovernmentElection() ? `
      <div class="test2-election-local-mode" role="group" aria-label="Local government result level">
        <button type="button" class="${this.host.activeLocalMode === 'dea' ? 'is-active' : ''}" data-election-local-mode="dea">DEA</button>
        <button type="button" class="${this.host.activeLocalMode === 'district' ? 'is-active' : ''}" data-election-local-mode="district">District</button>
      </div>
    ` : '';
    const selectedTabs = isReferendum
      ? [
        ['party', 'Full Results']
      ]
      : isSingleSeatFptp
      ? [
        ['results', 'Results']
      ]
      : isCouncilAggregate
      ? [
        ['party', 'By Party'],
        ['candidate', 'By Candidate'],
        ['local-party', 'By Local Party']
      ]
      : [
        ['party', 'By Party'],
        ['counts', this.host.isForumResult(selectedResult) ? 'By Round' : 'By Count']
      ];
    if (!isSingleSeatFptp && !isCouncilAggregate && selectedResult && this.host.resultHasAnimation(selectedResult)) {
      selectedTabs.push(['animation', this.host.isForumResult(selectedResult) ? 'Allocation' : 'Transfers']);
    }
    if (selectedResult && !selectedTabs.some(([id]) => id === 'trends')) {
      selectedTabs.push(['trends', 'Trends']);
    }
    const headerTabs = selectedResult
      ? selectedTabs
      : isReferendum
      ? [
        ['party', 'Full Results'],
        ['constituency', 'By Constituency'],
        ['trends', 'Trends']
      ]
      : [
        ['party', 'By Party'],
        ['candidate', 'By Candidate'],
        ['local-party', 'By Local Party'],
        ['trends', 'Trends']
      ];
    return `
      ${localModeControl}
      ${headerTabs.map(([id, label]) => `<button type="button" class="election-view-tab${id === activeView ? ' election-view-tab--active' : ''}" data-election-view="${escapeHtml(id)}">${escapeHtml(label)}</button>${selectedResult && !isCouncilAggregate && id === 'counts' ? `<button type="button" id="test2ElectionCountDetail" class="election-detail-toggle-btn election-detail-toggle-btn--header" data-role="detail-toggle" aria-pressed="${this.host.countDetailedView ? 'true' : 'false'}">${this.host.countDetailedView ? 'Detailed View: On' : 'Detailed View: Off'}</button>` : ''}`).join('')}
      <button type="button" id="electionCloseBtn" class="election-pane__close" aria-label="Unload election">&#10005;</button>
    `;
  }

  /** @param {ElectionResult | null} [selectedResult] */
  renderPanelContent(selectedResult = null, view = 'party') {
    // The citation follows the figures it is a citation for. Above the table it sat between the
    // tabs and the results, pushing the first rows down and reading as a heading rather than an
    // attribution; the table's own header row is what stays put while the pane scrolls.
    // Every source (review C4): the manager fills a slot from view=citations, a contest's
    // citations (in the note's own line) or the election's distinct sources (beside the map
    // display controls). Neither takes a line of its own from the results table.
    // Since 18 Dec 2026 (owner) a contest's notes, its source note and every source are one closed
    // line (contest-aside.mjs), beside the table on a wide pane, under it on a narrow one.
    const content = selectedResult
      ? this.renderContestLayout(selectedResult, view)
      : this.renderOverallResults(view);
    return `<div data-election-renderer="${escapeHtml(this.rendererId)}">${content}</div>`;
  }

  /**
   * A contest's table with its notes and sources closed beside or under it (contest-aside.mjs).
   * @param {ElectionResult} result
   * @param {string} [view]
   */
  renderContestLayout(result, view = 'party') {
    const check = view === 'trends' ? null : officialCheckOf(result);
    const given = view === 'trends' ? null : alsoGivenOf(result);
    const notes = view === 'trends' ? [] : withTables(contestNotesOf(result), check, given);
    const aside = contestAsideHtml({
      notesHtml: contestNotesListHtml(notes, check, given),
      sourceNoteHtml: this.renderSourceNote(result),
      noteLabels: contestNoteLabels(notes),
      slotHtml: '<div data-election-sources="contest"></div>'
    });
    return paneLayoutHtml({ main: this.renderConstituencyResultsBody(result, view), aside, beside: BESIDE_VIEWS.includes(view) });
  }

  /**
   * Where this contest's figures come from, and how far that was checked.
   *
   * The election manager attaches the provenance shard to the bundle; most elections have none
   * yet, so the usual outcome is no note at all rather than an empty one. The wording follows the
   * citation's scope, because the two are different claims: a citation given for this contest
   * stands as its source, while one given for the election as a whole was only found to contain
   * these figures. An unchecked citation says so plainly. The Wikipedia article is offered as
   * related reading, never as the citation.
   * @param {ElectionResult | null | undefined} result
   * @param {string} [slotHtml] markup put at the end of the note (the slot for every source)
   */
  renderSourceNote(result, slotHtml = '') {
    const contests = this.host.activeBundle?.provenance;
    const name = /** @type {string} */ (result?.constituency || result?.localBody || '');
    if (!contests || !name) return '';
    const entry = contests[name.toLowerCase().replace(/[^a-z0-9]+/g, '')];
    const source = entry?.source;
    if (!source) return '';
    /**
     * @param {unknown} url
     * @param {unknown} text
     */
    const link = (url, text) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`;
    const label = source.title || source.publisher || source.host || 'the source';
    // A printed volume has no URL; what identifies it is where in it the contest is tabulated,
    // and which edition -- "Walker (ed.), 1978, General election, 1918 (pp. 187-196)".
    const printed = !source.url;
    // A link the link review found dead: its archived copy is cited, the original struck through after it.
    const at = citationLinkOrder(source);
    const cited = printed ? `<cite>${escapeHtml(label)}</cite>`
      : at.main ? `${link(at.main, label)}${at.mainIsArchive ? ' (archived copy)' : ''}` : escapeHtml(label);
    const dead = at.deadOriginal ? ` <s>${link(at.deadOriginal, 'Original link, no longer available')}</s>.` : '';
    const publisher = printed
      ? [source.edition, source.locator].filter(Boolean).map((s) => `, ${escapeHtml(s)}`).join('')
      : source.title && source.publisher ? ` (${escapeHtml(source.publisher)})` : '';
    const attachedHere = source.scope === 'this contest' || source.scope === 'same section';
    const body = source.checked && attachedHere
      ? `Source: ${cited}${publisher}.`
      : source.checked
      ? `Figures confirmed against ${cited}${publisher}, a source for this election.`
      : entry.status === 'recorded'
      ? `Imported from ${cited}${publisher}.`
      : printed
      ? `Also recorded in ${cited}${publisher}. Not yet checked against these figures.`
      : `Cited by Wikipedia: ${cited}${publisher}. Not checked against these figures.`;
    const archived = at.archive ? ` ${link(at.archive, 'Archived copy')}.` : '';
    const related = entry.relatedWikipedia ? ` ${link(entry.relatedWikipedia, 'Related Wikipedia article')}.` : '';
    // A figure a printed volume supplied, or disputes: the reader should know that this
    // electorate came from somewhere else, or that another source gives a different one.
    const figures = (entry.figureNotes || [])
      .map((n) => `<br><cite>${escapeHtml(n.title || '')}</cite>: ${escapeHtml(n.text || '')}.`).join('');
    return `<div class="test2-election-source-note" role="note">${body}${archived}${dead}${related}${figures}${slotHtml}</div>`;
  }

  renderOverallResults(view = 'party') {
    const results = this.host.currentResults();
    if (view === 'trends') return this.host.renderTrendsPanel?.(null) || '<p class="election-no-data">No trend data is available.</p>';
    if (this.host.isTurnoutGeographyMode?.()) return this.host.renderTurnoutGeographyPanel();
    // A national contest by area: the areas' table; an area's own result renders as a contest's.
    if (this.host.isAreaResultsGeographyMode?.() && this.host.renderAreaResultsGeographyPanel) {
      return this.host.renderAreaResultsGeographyPanel();
    }
    if (results.some((result) => result['recallPetition'])) return this.host.renderRecallPetitionOverview(results);
    if (this.host.isLocalGovernmentElection() && this.host.activeLocalMode === 'district') {
      return this.host.renderDistrictResults(view);
    }
    const rows = this.host.activeBundle.mainLikePartySummary?.length
      ? this.host.activeBundle.mainLikePartySummary
      : (this.host.activeBundle.partySummary?.length ? this.host.activeBundle.partySummary : buildPartySummary(results));
    const rowsWithDeltas = this.host.withPartyDeltas(rows, { mainLike: Boolean(this.host.activeBundle.mainLikePartySummary?.length) });
    const candidateRows = this.host.activeBundle.mainLikeCandidateSummary?.length
      ? this.host.withCandidateDeltas(this.host.activeBundle.mainLikeCandidateSummary, { mainLike: true })
      : this.host.withCandidateDeltas(buildCandidateSummary(results));
    if (this.host.isReferendumElection?.()) {
      return `
        ${this.host.renderDataCoverageNotice()}
        ${view === 'constituency' ? this.host.renderReferendumConstituencySummaryTable(results) : this.host.renderMainParityPartyTable(rowsWithDeltas, results, { referendum: true })}
        ${this.renderPaneFoot()}
      `;
    }
    // The map display controls and the election's sources beside the table on a wide pane (owner, 18 Dec 2026).
    return paneLayoutHtml({
      main: `${this.host.renderDataCoverageNotice()}${view === 'candidate' ? this.host.renderCandidateSummaryTable(candidateRows) : view === 'local-party' ? this.host.renderLocalPartySummaryTable(results) : this.host.renderMainParityPartyTable(rowsWithDeltas, results)}`,
      aside: this.renderPaneFoot(),
      beside: BESIDE_VIEWS.includes(view)
    });
  }

  /**
   * The line under an election's overall results: the map display controls and, beside them,
   * the election's sources (filled by the manager; review C4).
   */
  renderPaneFoot() {
    return `<div class="test2-election-pane-foot">${this.host.renderMapDisplayControls()}<div data-election-sources="election"></div></div>`;
  }

  /**
   * @param {ElectionResult} result
   * @param {string} [view]
   */
  renderConstituencyResults(result, view = 'party') {
    const body = this.renderConstituencyResultsBody(result, view);
    return view === 'trends' ? body : body + renderContestNotes(result);
  }

  /**
   * @param {ElectionResult} result
   * @param {string} [view]
   */
  renderConstituencyResultsBody(result, view = 'party') {
    if (view === 'trends') return this.host.renderTrendsPanel?.(result) || '<p class="election-no-data">No trend data is available.</p>';
    if (this.host.isTurnoutGeographyMode?.()) return this.host.renderTurnoutConstituencyDetail(result);
    if (this.host.isCouncilAggregateResult?.(result)) return this.host.renderCouncilAggregateResults(result, view);
    if (result['recallPetition']) return this.host.renderRecallPetitionResult(result);
    const candidates = [...(result.candidates || [])].sort((a, b) => {
      const elected = Number(Boolean(b.elected)) - Number(Boolean(a.elected));
      if (elected) return elected;
      return Number(b.finalVotes ?? b.firstPrefs ?? b.votes ?? 0) - Number(a.finalVotes ?? a.firstPrefs ?? a.votes ?? 0);
    });
    if (this.host.isReferendumElection?.(result)) {
      return this.host.renderReferendumResultTable(candidates, result);
    }
    if (this.host.isSingleSeatFptpResult?.(result)) {
      return this.host.renderSingleSeatFptpResultsTable?.(candidates, result)
        || this.host.renderConstituencyCandidateTable(candidates, result);
    }
    // The table drawn ('counts' | 'animation' | 'party', any other view the candidate table): the
    // view asked for, with an animation the result does not have drawn as the counts.
    /** @type {ConstituencyTableView} */
    const effectiveView = view === 'animation' && !this.host.resultHasAnimation(result) ? 'counts' : view;
    return `
      ${effectiveView === 'counts' ? this.host.renderCountTable(result, candidates) : effectiveView === 'animation' ? this.host.renderAnimationNotice(result) : effectiveView === 'party' ? this.host.renderConstituencyPartyTable(candidates, result) : this.host.renderConstituencyCandidateTable(candidates, result)}
    `;
  }

  /**
   * @param {string} kind
   * @param {unknown} entity
   */
  renderEntityPanel(kind, entity) {
    return kind === 'candidate'
      ? this.host.renderCandidateEntity(entity)
      : this.host.renderPartyEntity(entity);
  }
}

// What the source says about a contest beyond its figures (cause of a by-election, petition,
// right of election...), set by the manifest from the contest file. Closed to a one-line
// bar by default: a long correction note open under the table took the pane's height and
// squeezed the results table to a single row.
/**
 * A contest's notes, as the manifest gives them.
 * @param {ElectionResult} [result]
 * @returns {Array<{ label?: string, text?: string }>}
 */
function contestNotesOf(result = {}) {
  return Array.isArray(result['contestNotes']) ? /** @type {Array<{ label?: string, text?: string }>} */ (result['contestNotes']) : [];
}

/**
 * The notes as a list, inside the pane's closed sources line (contest-aside.mjs).
 * @param {Array<{ label?: string, text?: string }>} notes
 * @param {string | null} [check] the contest's official-results table (officialCheckOf)
 * @param {string | null} [given] the table of what its sources also give (alsoGivenOf)
 */
function contestNotesListHtml(notes, check = null, given = null) {
  // A contest checked against its official results shows the table under "Corrected", above what
  // is left of the note (packages/core/src/official-check.mjs; owner, 24 Dec 2026).
  const corrected = OFFICIAL_CHECK_TEXT.heading;
  if (!notes.length) return '';
  return `<dl class="election-contest-notes__list">${notes
    .map((note) => `<div><dt>${escapeHtml(note.label || 'Note')}</dt><dd>${check && note.label === corrected ? check : ''}${given && note.label === OFFICIAL_CHECK_TEXT.alsoGiven ? given : ''}${note.text ? (check && note.label === corrected ? `<p>${escapeHtml(note.text)}</p>` : escapeHtml(note.text)) : ''}</dd></div>`)
    .join('')}</dl>`;
}

/**
 * The notes with a label for each of the contest's tables to stand under: "Corrected" for the official results, where no note has it, and "Also given".
 * @param {Array<{ label?: string, text?: string }>} notes
 * @param {string | null} check
 * @param {string | null} given
 */
function withTables(notes, check, given) {
  const corrected = check && !notes.some((note) => note.label === OFFICIAL_CHECK_TEXT.heading);
  return [...notes, ...(corrected ? [{ label: OFFICIAL_CHECK_TEXT.heading, text: '' }] : []), ...(given ? [{ label: OFFICIAL_CHECK_TEXT.alsoGiven, text: '' }] : [])];
}

/** A result's figure, or null. @param {ElectionResult} result @param {string} field */
const figureOf = (result, field) => (typeof result[field] === 'number' ? /** @type {number} */ (result[field]) : null);
/** A result's candidates, as the tables compare them. @param {ElectionResult} result */
const comparedCandidates = (result) => (Array.isArray(result['candidates']) ? /** @type {Array<Record<string, unknown>>} */ (result['candidates']) : []).map((c) => ({
  name: String(c['name'] || ''),
  party: String(c['party'] || ''),
  firstPrefs: Number.isFinite(Number(c['firstPrefs'])) && c['firstPrefs'] !== null ? Number(c['firstPrefs']) : null,
  elected: c['elected'] === true || String(c['status'] || '').toLowerCase().startsWith('elected'),
}));

/**
 * What a contest's sources also give, as a table (packages/core/src/also-given.mjs); null when it has none.
 * @param {ElectionResult} [result]
 * @returns {string | null}
 */
function alsoGivenOf(result = {}) {
  const given = /** @type {import('../../core/src/also-given.mjs').AlsoGiven[] | undefined} */ (result['alsoGiven']);
  if (!given?.length) return null;
  const figures = { electorate: figureOf(result, 'electorate'), validPoll: figureOf(result, 'validPoll'), spoiled: figureOf(result, 'spoiled') };
  return alsoGivenHtml(alsoGivenRows(given, comparedCandidates(result), { figures, formatNumber: (n) => siteNumber(n) }), escapeHtml);
}

/**
 * A contest's official-results table as HTML, with Civgraph's figures added up from its candidates; null when it has none.
 * @param {ElectionResult} [result]
 * @returns {string | null}
 */
function officialCheckOf(result = {}) {
  const check = /** @type {import('../../core/src/official-check.mjs').OfficialCheck | import('../../core/src/official-check.mjs').NoteCheck | undefined} */ (result['officialCheck']);
  if (!check) return null;
  const figure = (/** @type {string} */ field) => figureOf(result, field);
  return officialCheckHtml(contestCheckTable(check, comparedCandidates(result), { formatNumber: (n) => siteNumber(n), figures: { electorate: figure('electorate'), seats: figure('seatsTotal'), quota: figure('quota'), spoiled: figure('spoiled'), totalPoll: figure('totalPoll') } }), escapeHtml);
}

/** @param {ElectionResult} [result] */
function renderContestNotes(result = {}) {
  const check = officialCheckOf(result);
  const given = alsoGivenOf(result);
  const notes = withTables(contestNotesOf(result), check, given);
  if (!notes.length) return '';
  const labels = [...new Set(notes.map((note) => note.label).filter(Boolean))].join(', ') || 'Note';
  return `<details class="election-contest-notes">
    <summary><span class="election-contest-notes__label">${escapeHtml(labels)}</span><span class="election-contest-notes__preview">${escapeHtml(/** @type {(typeof notes)[number]} */ (notes[0]).text)}</span></summary>
    ${contestNotesListHtml(notes, check, given)}
  </details>`;
}
