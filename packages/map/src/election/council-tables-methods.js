/**
 * The local-government tables (seam E4): district and council results, the councils' summary,
 * a council's party table, the local party summary, the view tabs and the data-coverage notice.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { buildCandidateSummary, buildPartySummary } from '../../../core/src/election-domain.mjs';
import { buildCouncilSummary, buildLocalPartySummary, numberOrZero, pollOfResults, sumNumbers } from './results-model.mjs';
import { escapeHtml, formatNumber, formatPercent, formatSignedPercent, NO_VOTES_CELL, NOT_RECORDED_CELL, rankLabel, valueWithChange } from './pane-format.mjs';
import { normalizeName } from './result-match.mjs';
import { partyHadNoPoll, partyVotesNotRecorded } from '../../../core/src/unopposed.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionEntry} ElectionEntry */
/** @typedef {import('../../app/election-manager.js').ElectionResult} ElectionResult */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */
/** @typedef {import('../../app/election-manager.js').CouncilRow} CouncilRow */
/** @typedef {import('../../app/election-manager.js').DeltaRow} DeltaRow */

/** @param {unknown} value */
function formatSigned(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  return `${number > 0 ? '+' : ''}${number.toLocaleString()}`;
}

export class CouncilTablesMethods {
  /**
   * @param {string} [view]
   * @this {ElectionManager}
   */
  renderDistrictResults(view = 'party') {
    const results = this.currentResults();
    const partyRows = this.withPartyDeltas(buildPartySummary(results));
    const candidates = this.withCandidateDeltas(buildCandidateSummary(results));
    const councilRows = this.withCouncilDeltas(buildCouncilSummary(results));
    const totalSeats = partyRows.reduce((sum, row) => sum + numberOrZero(row.seats), 0);
    const validPoll = sumNumbers(results, 'validPoll');
    const { totalPoll, electorate, spoiled } = pollOfResults(results);
    return `
      <section class="test2-election-panel" aria-label="${escapeHtml(/** @type {ElectionEntry} */ (this.activeBundle).body)} district results">
        ${this.renderViewTabs([
          ['party', 'By Party'],
          ['candidate', 'By Candidate'],
          ['local-party', 'By Local Party'],
          ['constituency', 'By DEA']
        ], view)}
        <div class="test2-election-panel__summary">
          <dl class="test2-election-panel__stats">
            <div><dt>District</dt><dd>${escapeHtml(/** @type {ElectionEntry} */ (this.activeBundle).displayTitle || /** @type {ElectionEntry} */ (this.activeBundle).body)}</dd></div>
            ${this.localBodyCount() > 1 ? `<div><dt>Councils</dt><dd>${formatNumber(councilRows.length)}</dd></div>` : ''}
            <div><dt>DEAs</dt><dd>${formatNumber(results.length)}</dd></div>
            ${totalSeats ? `<div><dt>Seats</dt><dd>${formatNumber(totalSeats)}</dd></div>` : ''}
            ${validPoll ? `<div><dt>Valid poll</dt><dd>${formatNumber(validPoll)}</dd></div>` : ''}
            ${totalPoll ? `<div><dt>Total poll</dt><dd>${formatNumber(totalPoll)}</dd></div>` : ''}
            ${spoiled ? `<div><dt>Spoiled</dt><dd>${formatNumber(spoiled)}</dd></div>` : ''}
            ${electorate ? `<div><dt>Electorate</dt><dd>${formatNumber(electorate)}</dd></div>` : ''}
            ${electorate && totalPoll ? `<div><dt>Turnout</dt><dd>${formatPercent(totalPoll / electorate * 100)}</dd></div>` : ''}
          </dl>
          <div id="test2ElectionLegend" class="test2-election-panel__legend"></div>
        </div>
        ${this.renderDataCoverageNotice()}
        ${view === 'candidate' ? this.renderCandidateSummaryTable(candidates)
          : view === 'local-party' ? this.renderLocalPartySummaryTable(results)
          : this.renderMainParityPartyTable(partyRows, results)}
      </section>
    `;
  }

  /**
   * @param {BundleResult} result
   * @param {string} [view]
   * @this {ElectionManager}
   */
  renderCouncilAggregateResults(result, view = 'party') {
    const memberResults = Array.isArray(result?.['memberResults']) ? result['memberResults'] : [];
    if (!memberResults.length) return '<p class="election-no-data">No council-level result data is available for this entry.</p>';
    const previousResults = this.previousResultsForCouncil(result.constituency || result.localBody || result.matchName);
    const partyRows = this.withPartyDeltas(buildPartySummary(memberResults), { previousResults });
    const candidateRows = this.withCandidateDeltas(buildCandidateSummary(memberResults), { previousResults });
    /** @type {'party' | 'candidate' | 'local-party'} the table drawn: any other view is the party table */
    const effectiveView = ['party', 'candidate', 'local-party'].includes(view) ? /** @type {'party' | 'candidate' | 'local-party'} */ (view) : 'party';
    return `
      ${effectiveView === 'candidate' ? this.renderCandidateSummaryTable(candidateRows, { results: memberResults, previousResults, widePercentLabel: '% of District' })
        : effectiveView === 'local-party' ? this.renderLocalPartySummaryTable(memberResults, { previousResults, areaLabel: 'DEA', districtPercentLabel: '% of District' })
        : this.renderMainParityPartyTable(partyRows, memberResults, {
          ignoreMainLikeTotals: true,
          previousResults,
          constituencyCount: memberResults.length,
          totalLabel: 'Valid'
        })}
    `;
  }

  /**
   * @param {string} [view]
   * @this {ElectionManager}
   */
  renderCouncilResults(view = 'party') {
    const results = this.currentResults();
    const councilRows = this.withCouncilDeltas(buildCouncilSummary(results));
    const rows = this.withPartyDeltas(buildPartySummary(results));
    const candidates = buildCandidateSummary(results);
    const totalSeats = rows.reduce((sum, row) => sum + numberOrZero(row.seats), 0);
    const validPoll = sumNumbers(results, 'validPoll');
    const { electorate } = pollOfResults(results);
    return `
      <section class="test2-election-panel" aria-label="${escapeHtml(/** @type {ElectionEntry} */ (this.activeBundle).displayTitle || /** @type {ElectionEntry} */ (this.activeBundle).body)} council results">
        ${this.renderViewTabs([
          ['party', 'By Party'],
          ['council', 'By Council'],
          ['candidate', 'By Candidate'],
          ['local-party', 'By Local Party'],
          ['constituency', 'By DEA']
        ], view)}
        <div class="test2-election-panel__summary">
          <dl class="test2-election-panel__stats">
            <div><dt>Councils</dt><dd>${formatNumber(councilRows.length)}</dd></div>
            <div><dt>DEAs</dt><dd>${formatNumber(results.length)}</dd></div>
            ${totalSeats ? `<div><dt>Seats</dt><dd>${formatNumber(totalSeats)}</dd></div>` : ''}
            ${validPoll ? `<div><dt>Valid poll</dt><dd>${formatNumber(validPoll)}</dd></div>` : ''}
            ${electorate ? `<div><dt>Electorate</dt><dd>${formatNumber(electorate)}</dd></div>` : ''}
          </dl>
          <div id="test2ElectionLegend" class="test2-election-panel__legend"></div>
        </div>
        ${this.renderDataCoverageNotice()}
        ${view === 'council' ? this.renderCouncilSummaryTable(councilRows)
          : view === 'candidate' ? this.renderCandidateSummaryTable(candidates)
          : view === 'local-party' ? this.renderLocalPartySummaryTable(results)
          : view === 'constituency' ? this.renderConstituencySummaryTable(results)
          : this.renderDistrictPartyTable(rows)}
      </section>
    `;
  }

  /**
   * @param {CouncilRow[]} [rows]
   * @this {ElectionManager}
   */
  renderCouncilSummaryTable(rows = []) {
    return `
      <div class="election-party-wrapper election-party-wrapper--pane-sticky">
        <table class="election-party-table election-party-table--grouped election-results-table--fixed" aria-label="Council summary including Seat change and Turnout change">
          <thead>
            <tr>
              <th rowspan="2" data-leaf-col-idx="0">#</th>
              <th rowspan="2" data-leaf-col-idx="1">Council</th>
              <th rowspan="2" data-leaf-col-idx="2">DEAs</th>
              <th rowspan="2" data-leaf-col-idx="3">Leading party</th>
              <th colspan="1">Seats</th>
              <th colspan="1">Valid</th>
              <th colspan="1">Turnout</th>
            </tr>
            <tr>
              ${this.renderMainParityLeafTh('No.', 4, 'Seats, with change')}
              ${this.renderMainParityLeafTh('No.', 5, 'Valid, with change')}
              ${this.renderMainParityLeafTh('%', 6, 'Turnout percentage, with change')}
            </tr>
          </thead>
          <tbody>
            ${rows.map((row, index) => `
              <tr>
                <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                <td><button type="button" class="election-entity-link election-cell-wrap" data-election-result-key="${escapeHtml(normalizeName(row.council))}">${escapeHtml(row.council)}</button></td>
                <td class="election-num">${formatNumber(row.deas)}</td>
                <td${this.partyCellAttrs(this.mainPanePartyColour(row.leadingParty, row.colour))}>${this.renderElectionEntityButton('party', row.leadingParty, this.partyLabel(row.leadingParty || ''), 'election-cell-wrap')}</td>
                <td class="election-num">${valueWithChange(formatNumber(row.seats), row.deltas?.seats ?? null)}</td>
                <td class="election-num">${valueWithChange(formatNumber(row.validPoll), row.deltas?.validPoll ?? null)}</td>
                <td class="election-num">${valueWithChange(formatPercent(row.turnoutPct), row.deltas?.turnoutPct ?? null, 'percent')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /**
   * @param {DeltaRow[]} [rows]
   * @this {ElectionManager}
   */
  renderDistrictPartyTable(rows = []) {
    return `
      <div class="test2-election-table-wrap">
        <table class="test2-election-table catalogue-detail__entity-table">
          <thead><tr><th>Party</th><th>Candidates</th><th>Seats</th><th>Seat change</th><th>First prefs</th><th>Vote share</th><th>Vote change</th></tr></thead>
          <tbody>
            ${rows.map((row) => `
              <tr>
                <td${this.partyCellAttrs(row['colour'])}><button type="button" class="test2-election-link" data-election-entity="party" data-election-entity-key="${escapeHtml(this.partyRecordKey(row.party))}">${this.partyLabel(row.party)}</button></td>
                <td>${formatNumber(row.stood)}</td>
                <td>${formatNumber(row.seats)}</td>
                <td>${row.deltas ? formatSigned(row.deltas['seats']) : ''}</td>
                <td>${formatNumber(row.votes)}</td>
                <td>${formatPercent(row.share)}</td>
                <td>${row.deltas ? `${formatSigned(row.deltas['votes'])}${row.deltas['share'] !== null ? ` (${formatSignedPercent(row.deltas['share'])})` : ''}` : ''}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /**
   * @param {ElectionResult[]} [results]
   * @this {ElectionManager}
   */
  renderRecallPetitionOverview(results = []) {
    return this.sharedRenderer.renderRecallPetitionOverview(results);
  }

  /**
   * @param {Array<[string, string]>} tabs
   * @param {string} active
   * @this {ElectionManager}
   */
  renderViewTabs(tabs, active) {
    return this.sharedRenderer.renderViewTabs(tabs, active);
  }

  /**
   * @param {ElectionResult[]} results
   * @param {{ previousResults?: ElectionResult[], areaLabel?: string, districtPercentLabel?: string }} [options]
   * @this {ElectionManager}
   */
  renderLocalPartySummaryTable(results, options = {}) {
    const rows = this.withLocalPartyDeltas(buildLocalPartySummary(results), options);
    if (!rows.length) return '<p class="election-no-data">No local-party summary is available for this election.</p>';
    const areaLabel = options.areaLabel || (this.isLocalGovernmentElection() ? 'DEA' : 'Constituency');
    // Single-seat Westminster constituencies: a party's seat share is always 100% or 0%, and its
    // change +100%, -100% or 0%, so those two columns are left out.
    const singleSeat = this.isWestminsterElection() && results.length > 0
      && results.every((result) => numberOrZero(result.seatsTotal ?? result.seatsWon ?? 1) <= 1);
    const prefStart = singleSeat ? 6 : 7;
    return `
      <div class="election-party-wrapper election-party-wrapper--pane-sticky">
        <table class="election-party-table election-party-table--grouped election-party-table--district-sticky3 election-party-table--district-local-party-sticky4 election-results-table--fixed election-results-table--district">
          <thead>
            <tr>
              <th rowspan="2" data-leaf-col-idx="0">#</th>
              <th rowspan="2" colspan="2" data-leaf-col-idx="2">Party</th>
              <th rowspan="2" data-leaf-col-idx="3">${escapeHtml(areaLabel)}</th>
              <th colspan="1">Candidates</th>
              <th colspan="${singleSeat ? 1 : 2}">Seats</th>
              <th colspan="2">${this.isPluralityElection(results) ? 'Votes' : '1st preferences'}</th>
            </tr>
            <tr>
              ${this.renderMainParityLeafTh('No.', 4, 'Candidates, with change')}
              ${this.renderMainParityLeafTh('No.', 5, 'Seats, with change')}
              ${singleSeat ? '' : this.renderMainParityLeafTh('%', 6, 'Seats percentage, with change')}
              ${this.renderMainParityLeafTh('No.', prefStart, 'First preference votes, with change')}
              ${this.renderMainParityLeafTh('%', prefStart + 1, 'First preference vote share, with change')}
            </tr>
          </thead>
          <tbody>
            ${rows.map((row, index) => `
              <tr>
                <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                <td class="election-colour-col"${this.colourTabStyle(this.mainPanePartyColour(row.party, row.colour))}></td>
                <td>${this.renderElectionEntityButton('party', row.party, this.partyLabel(row.party), 'election-cell-wrap')}</td>
                <td><button type="button" class="election-entity-link election-cell-wrap" data-election-result-key="${escapeHtml(row.resultKey)}">${escapeHtml(row.constituency)}</button></td>
                <td class="election-num">${valueWithChange(formatNumber(row.stood), row.deltas?.stood ?? null)}</td>
                <td class="election-num">${valueWithChange(formatNumber(row.seats), row.deltas?.seats ?? null)}</td>
                ${singleSeat ? '' : `<td class="election-num">${valueWithChange(formatPercent(row.seatShare), row.deltas?.seatShare ?? null, 'percent')}</td>`}
                <td class="election-num">${partyHadNoPoll(row) ? NO_VOTES_CELL : partyVotesNotRecorded(row) ? NOT_RECORDED_CELL : valueWithChange(formatNumber(row.firstPrefs), row.deltas?.firstPrefs ?? null)}</td>
                <td class="election-num">${partyHadNoPoll(row) ? NO_VOTES_CELL : partyVotesNotRecorded(row) ? NOT_RECORDED_CELL : valueWithChange(formatPercent(row.share), row.deltas?.share ?? null, 'percent')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /** @this {ElectionManager} */
  renderDataCoverageNotice() {
    return this.sharedRenderer.renderDataCoverageNotice();
  }
}
