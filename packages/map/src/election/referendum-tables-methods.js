/**
 * The referendum tables (seam E4): the proposal's result, the full results, one area's result
 * and the areas' summary.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { contestKey, normalizeName } from './result-match.mjs';
import { escapeHtml, formatFixedPercent, formatNumber, rankLabel } from './pane-format.mjs';
import { numberOrZero } from './results-model.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */
/** @typedef {import('../../app/election-manager.js').ResultRow} ResultRow */
/** @typedef {import('../../app/election-manager.js').ReferendumOutcomeRow} ReferendumOutcomeRow */
/** @typedef {import('../../app/election-manager.js').DeltaRow} DeltaRow */

export class ReferendumTablesMethods {
  /**
   * @param {{ outcome?: unknown } | null} [winner]
   * @this {ElectionManager}
   */
  referendumProposalResultText(winner = null) {
    return normalizeName(winner?.outcome) === 'yes' ? 'Proposal passed' : 'Proposal did not pass';
  }

  /**
   * @param {ReferendumOutcomeRow | null} [winner]
   * @param {number} [colspan]
   * @this {ElectionManager}
   */
  renderReferendumProposalRow(winner = null, colspan = 4) {
    if (!winner) return '';
    return `
      <tr class="election-table-note-row election-table-note-row--referendum">
        <td class="election-rank-col">-</td>
        <td class="election-colour-col"${this.colourTabStyle(this.mainPanePartyColour(winner.outcome, winner.colour))}></td>
        <td colspan="${colspan}"><strong>${escapeHtml(this.referendumProposalResultText(winner))}</strong></td>
      </tr>
    `;
  }

  /**
   * @param {string} label
   * @param {unknown} value
   * @param {unknown} [pct]
   * @param {{ strong?: boolean, labelColspan?: number, trailingCell?: boolean }} [options]
   * @this {ElectionManager}
   */
  renderReferendumSummaryRow(label, value, pct = null, options = {}) {
    if (value === null || value === undefined || value === '') return '';
    const valueClass = options.strong ? ' election-cell-strong' : '';
    const labelColspan = Math.max(1, Number(options.labelColspan || 2));
    const trailingCell = options.trailingCell ? '<td></td>' : '';
    return `
      <tr class="election-table-summary-row">
        <td class="election-rank-col">-</td>
        <td></td>
        <td colspan="${labelColspan}"><strong>${escapeHtml(label)}</strong></td>
        <td class="election-num${valueClass}">${formatNumber(value)}</td>
        <td class="election-num">${pct === null || pct === undefined ? '-' : formatFixedPercent(pct)}</td>
        ${trailingCell}
      </tr>
    `;
  }

  /**
   * @param {DeltaRow[]} [rowsWithDeltas]
   * @this {ElectionManager}
   */
  renderReferendumFullResultsTable(rowsWithDeltas = []) {
    const stats = this.referendumStats({ mainLikeTotals: this.activeBundle?.mainLikeTotals || {} }, rowsWithDeltas);
    const rows = this.referendumOutcomeRows(rowsWithDeltas, stats.validPoll);
    if (!rows.length) return '<div class="election-no-data">No referendum result data available.</div>';
    const winner = rows[0] || null;
    const validPct = stats.electorate && stats.validPoll !== null ? stats.validPoll / stats.electorate * 100 : null;
    const spoiledPct = stats.totalPoll && stats.spoiled !== null ? stats.spoiled / stats.totalPoll * 100 : null;
    return `
      <div class="election-summary election-summary--referendum">
        <div class="election-party-wrapper election-party-wrapper--pane-sticky">
          <table class="election-party-table election-party-table--grouped election-results-table--referendum">
            <thead>
              <tr>
                <th data-leaf-col-idx="0">#</th>
                <th class="election-colour-col" data-leaf-col-idx="1"></th>
                <th data-leaf-col-idx="2">Outcome</th>
                <th class="election-num" data-leaf-col-idx="3">Constituencies</th>
                <th class="election-num" data-leaf-col-idx="4">Votes</th>
                <th class="election-num" data-leaf-col-idx="5">%</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map((row, index) => `
                <tr class="${row.elected || row === winner ? 'election-row--elected test2-election-table__elected' : ''}">
                  <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                  <td class="election-colour-col"${this.colourTabStyle(row.colour)}></td>
                  <td>${this.renderElectionEntityButton('party', row.outcome, escapeHtml(row.outcome), 'election-cell-wrap')}</td>
                  <td class="election-num">${row.constituencies === null ? '-' : formatNumber(row.constituencies)}</td>
                  <td class="election-num election-cell-strong">${formatNumber(row.votes)}</td>
                  <td class="election-num election-cell-strong">${row.share === null ? '-' : formatFixedPercent(row.share)}</td>
                </tr>
              `).join('')}
              ${this.renderReferendumProposalRow(winner, 4)}
              ${this.renderReferendumSummaryRow('Valid', stats.validPoll, validPct, { strong: true })}
              ${this.renderReferendumSummaryRow('Turnout', stats.totalPoll, stats.turnoutPct)}
              ${this.renderReferendumSummaryRow('Spoiled', stats.spoiled, spoiledPct)}
              ${this.renderReferendumSummaryRow('Electorate', stats.electorate, 100)}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  /**
   * @param {ResultRow[]} [candidates]
   * @param {BundleResult} [result]
   * @this {ElectionManager}
   */
  renderReferendumResultTable(candidates = [], result = {}) {
    const stats = this.referendumStats(result, candidates);
    const rows = this.referendumOutcomeRows(candidates, stats.validPoll);
    if (!rows.length) return '<p class="election-no-data">No referendum result table is available for this constituency.</p>';
    const winner = rows[0] || null;
    const validPct = stats.electorate && stats.validPoll !== null ? stats.validPoll / stats.electorate * 100 : null;
    const spoiledPct = stats.totalPoll && stats.spoiled !== null ? stats.spoiled / stats.totalPoll * 100 : null;
    return `
      <div class="election-party-wrapper election-party-wrapper--pane-sticky">
        <table class="election-party-table election-party-table--grouped election-results-table--referendum">
          <thead>
            <tr>
              <th data-leaf-col-idx="0">#</th>
              <th class="election-colour-col" data-leaf-col-idx="1"></th>
              <th data-leaf-col-idx="2">Outcome</th>
              <th class="election-num" data-leaf-col-idx="3">Votes</th>
              <th class="election-num" data-leaf-col-idx="4">%</th>
              <th data-leaf-col-idx="5">Result</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((row, index) => `
              <tr class="${row.elected || row === winner ? 'election-row--elected test2-election-table__elected' : ''}">
                <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                <td class="election-colour-col"${this.colourTabStyle(row.colour)}></td>
                <td>${this.renderElectionEntityButton('party', row.outcome, escapeHtml(row.outcome), 'election-cell-wrap')}</td>
                <td class="election-num election-cell-strong">${formatNumber(row.votes)}</td>
                <td class="election-num election-cell-strong">${row.share === null ? '-' : formatFixedPercent(row.share)}</td>
                <td>${row === winner ? `<strong>${escapeHtml(this.referendumProposalResultText(winner))}</strong>` : ''}</td>
              </tr>
            `).join('')}
            ${this.renderReferendumProposalRow(winner, 4)}
            ${this.renderReferendumSummaryRow('Valid', stats.validPoll, validPct, { strong: true, labelColspan: 1, trailingCell: true })}
            ${this.renderReferendumSummaryRow('Turnout', stats.totalPoll, stats.turnoutPct, { labelColspan: 1, trailingCell: true })}
            ${this.renderReferendumSummaryRow('Spoiled', stats.spoiled, spoiledPct, { labelColspan: 1, trailingCell: true })}
            ${this.renderReferendumSummaryRow('Electorate', stats.electorate, 100, { labelColspan: 1, trailingCell: true })}
          </tbody>
        </table>
      </div>
    `;
  }

  /**
   * @param {BundleResult[]} [results]
   * @this {ElectionManager}
   */
  renderReferendumConstituencySummaryTable(results = []) {
    if (!results.length) return '<p class="election-no-data">No constituency referendum results are available.</p>';
    const rows = results
      .map((result) => {
        const stats = this.referendumStats(result, result.candidates || []);
        const outcomes = this.referendumOutcomeRows(result.candidates || [], stats.validPoll);
        const yes = outcomes.find((row) => normalizeName(row.outcome) === 'yes') || null;
        const no = outcomes.find((row) => normalizeName(row.outcome) === 'no') || null;
        const winner = outcomes[0] || null;
        const majority = yes && no ? Math.abs(numberOrZero(yes.votes) - numberOrZero(no.votes)) : null;
        return { result, stats, outcomes, yes, no, winner, majority };
      })
      .sort((a, b) => String(a.result.constituency || a.result.matchName || '').localeCompare(String(b.result.constituency || b.result.matchName || ''), undefined, { numeric: true, sensitivity: 'base' }));
    return `
      <div class="election-party-wrapper election-party-wrapper--pane-sticky">
        <table class="election-party-table election-party-table--grouped election-results-table--referendum-constituencies">
          <thead>
            <tr>
              <th data-leaf-col-idx="0">#</th>
              <th data-leaf-col-idx="1">Constituency</th>
              <th data-leaf-col-idx="2">Result</th>
              <th class="election-num" data-leaf-col-idx="3">Yes</th>
              <th class="election-num" data-leaf-col-idx="4">Yes %</th>
              <th class="election-num" data-leaf-col-idx="5">No</th>
              <th class="election-num" data-leaf-col-idx="6">No %</th>
              <th class="election-num" data-leaf-col-idx="7">Majority</th>
              <th class="election-num" data-leaf-col-idx="8">Spoiled</th>
              <th class="election-num" data-leaf-col-idx="9">Electorate</th>
              <th class="election-num" data-leaf-col-idx="10">Turnout</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((row, index) => {
              const name = row.result.constituency || row.result.matchName || row.result.featureName || '';
              const winner = row.winner;
              return `
                <tr>
                  <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                  <td><button type="button" class="election-entity-link election-cell-wrap" data-election-result-key="${escapeHtml(contestKey({ constituency: name }))}">${escapeHtml(name)}</button></td>
                  <td${winner ? this.partyCellAttrs(winner.colour) : ''}>${winner ? escapeHtml(this.referendumProposalResultText(winner)) : '-'}</td>
                  <td class="election-num">${row.yes ? formatNumber(row.yes.votes) : '-'}</td>
                  <td class="election-num">${row.yes?.share === null || row.yes?.share === undefined ? '-' : formatFixedPercent(row.yes.share)}</td>
                  <td class="election-num">${row.no ? formatNumber(row.no.votes) : '-'}</td>
                  <td class="election-num">${row.no?.share === null || row.no?.share === undefined ? '-' : formatFixedPercent(row.no.share)}</td>
                  <td class="election-num">${row.majority === null ? '-' : formatNumber(row.majority)}</td>
                  <td class="election-num">${row.stats.spoiled === null ? '-' : formatNumber(row.stats.spoiled)}</td>
                  <td class="election-num">${row.stats.electorate === null ? '-' : formatNumber(row.stats.electorate)}</td>
                  <td class="election-num">${row.stats.turnoutPct === null ? '-' : formatFixedPercent(row.stats.turnoutPct)}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }
}
