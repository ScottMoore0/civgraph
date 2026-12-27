/**
 * The party and candidate tables of an election and of one constituency (seam E4): overall
 * results, the main-parity party table, single-seat first-past-the-post tables and vote graphic.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { firstPrefsUnknown, numberOrZero, papersAreVotes, pollOfResults, selectedPaneStatusKind, sumNumbers } from './results-model.mjs';
import { buildPartySummary, countRowCandidateId, isNonTransferableRow, NO_LABEL, normalizeParty } from '../../../core/src/election-domain.mjs';
import { candidatePartyDisplay, candidatePartyKey, knownChange, partyControlChange, seatLeader, seatShortfall, shareOf, turnoutFigures } from './pane-figures.mjs';
import { candidateReturnWithoutPoll, contestPollStatus, isUnionRollRecord, missingFirstPrefs, partyHadNoPoll, partyVotesNotRecorded, UNOPPOSED_SEATS_NOTE } from '../../../core/src/unopposed.mjs';
import { escapeHtml, formatChange, formatFixedPercent, formatNumber, NO_POLL_LABELS, NO_VOTES_CELL, NOT_RECORDED_CELL, rankLabel, valueWithChange } from './pane-format.mjs';
import { partyAbbreviation, partyFullName } from '../../../core/src/party-names.mjs';
import { paperValueOfResult } from './count-words.mjs';
import { normalizeName } from './result-match.mjs';
import { safeCssColour } from './palette.mjs';
import { siteNumber } from '../../../core/src/format.js';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionResult} ElectionResult */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */
/** @typedef {import('../../app/election-manager.js').ResultRow} ResultRow */
/** @typedef {import('../../app/election-manager.js').MainLikeTotals} MainLikeTotals */
/** @typedef {import('../../app/election-manager.js').PartyTableOptions} PartyTableOptions */
/** @typedef {import('../../app/election-manager.js').ResultCandidate} ResultCandidate */
/** @typedef {import('../../app/election-manager.js').DeltaRow} DeltaRow */

/**
 * The note under a seats-and-votes table, when some seat in it was returned unopposed.
 * @param {Array<{ unopposedSeats?: unknown } | null | undefined>} [rows]
 */
function unopposedSeatsNoteHtml(rows = []) {
  const seats = rows.reduce((sum, row) => sum + (Number(row?.unopposedSeats) || 0), 0);
  if (!seats) return '';
  const note = seats === 1
    ? `${siteNumber(seats)} seat was returned unopposed. ${UNOPPOSED_SEATS_NOTE}`
    : `${siteNumber(seats)} seats were returned unopposed. ${UNOPPOSED_SEATS_NOTE}`;
  return `<p class="election-table-note">${note}</p>`;
}

/**
 * A table's total poll, electorate and spoilt votes: the election's own totals, a null there being
 * unknown, else the contests' added up (pollOfResults). Null where a contest that went to a
 * poll has no figure.
 * @param {MainLikeTotals | null} totals
 * @param {Array<{ [field: string]: unknown }>} results
 * @returns {{ totalPoll: number | null, totalElectorate: number | null, totalSpoiled: number | null }}
 */
export function overallPoll(totals, results) {
  /** @param {unknown} value @param {number | null} otherwise */
  const given = (value, otherwise) => (value === null ? null : value !== undefined && Number.isFinite(Number(value)) ? Number(value) : otherwise);
  const poll = pollOfResults(results);
  return {
    totalPoll: given(totals?.totalPoll, poll.totalPoll),
    totalElectorate: given(totals?.totalElectorate, poll.electorate),
    totalSpoiled: given(totals?.totalSpoiled, poll.spoiled),
  };
}

/** @param {ResultRow} [row] */
function isMainStyleCandidateRow(row = {}) {
  // The older files leave Candidate_Id blank; the name below says whether the row is a candidate's.
  const candidateName = mainStyleCandidateDisplayName(row);
  if (isNonTransferableRow(row, String(row['Candidate_Id'] || ''), candidateName, String(row['Party_Name'] || ''))) return false;
  if (!candidateName) return false;
  if (candidateName.toLowerCase() === 'party') return false;
  const party = String(row['Party_Name'] || '').trim().toLowerCase();
  if (party === 'party') return false;
  return true;
}

/** @param {ResultRow} [row] */
function mainStyleCandidateDisplayName(row = {}) {
  return String(
    row['candidateName']
    || `${row['Firstname'] || ''} ${row['Surname'] || ''}`.trim()
    || ''
  )
    .replace(/[�]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * The party-control line under a constituency's party table: a hold or a gain when the party
 * with most seats is known now and last time; nothing otherwise (review A11: it always said
 * "No change in party control").
 * @param {Array<{ key?: string, party?: string, seats?: number }>} currentRows
 * @param {Array<{ key?: string, party?: string, seats?: number }> | null} previousRows
 */
function partyControlNoteRow(currentRows, previousRows) {
  if (!previousRows) return '';
  const change = partyControlChange(seatLeader(currentRows), seatLeader(previousRows));
  if (!change) return '';
  const text = change.kind === 'hold' ? `${change.party} hold` : `${change.party} gain from ${change.from}`;
  return `<tr class="election-table-note-row"><td class="election-rank-col">-</td><td></td><td colspan="5"><strong>${escapeHtml(text)}</strong></td></tr>`;
}

/** @param {{ seats: number, named: number, missing: number }} shortfall */
function seatShortfallText(shortfall) {
  return `Winners not recorded for ${shortfall.missing} of ${shortfall.seats} seats`;
}

/**
 * The ballot labels a party row's candidates stood under, where they differ from the party's
 * name (owner, O3: "as printed" beside the merged party).
 * @param {string[] | undefined} labels
 */
function labelsAsPrintedHtml(labels) {
  if (!labels?.length) return '';
  return ` <span class="election-label-as-printed" title="As printed">(${escapeHtml(labels.join('; '))})</span>`;
}

export class PartyTablesMethods {
  /**
   * @param {string} [view]
   * @this {ElectionManager}
   */
  renderOverallResults(view = 'party') {
    return this.mainPaneContract.renderOverallResults(view);
  }

  /**
   * @param {string} [view]
   * @this {ElectionManager}
   */
  renderMainCompatibleOverallResults(view = 'party') {
    return this.mainPaneContract.renderOverallResults(view);
  }

  /**
   * @param {BundleResult} result
   * @param {string} [view]
   * @this {ElectionManager}
   */
  renderConstituencyResults(result, view = 'party') {
    return this.mainPaneContract.renderConstituencyResults(result, view);
  }

  /**
   * @param {BundleResult} result
   * @param {string} [view]
   * @this {ElectionManager}
   */
  renderMainCompatibleConstituencyResults(result, view = 'party') {
    return this.mainPaneContract.renderConstituencyResults(result, view);
  }

  /**
   * @param {DeltaRow[]} [rowsWithDeltas]
   * @param {ElectionResult[]} [results]
   * @param {PartyTableOptions} [options]
   * @this {ElectionManager}
   */
  renderMainParityPartyTable(rowsWithDeltas = [], results = [], options = {}) {
    if (!rowsWithDeltas.length) return '<div class="election-no-data">No results data available.</div>';
    if (options.referendum || this.isReferendumElection()) {
      return this.renderReferendumFullResultsTable(rowsWithDeltas);
    }
    const orderedRows = this.orderPartyRowsLikeMain(rowsWithDeltas);
    // Each total below is read from the totals only when they hold it (a finite number).
    const mainLikeTotals = options.ignoreMainLikeTotals ? null : (options.totals || this.activeBundle?.mainLikeTotals || null);
    const totalSeats = Number.isFinite(Number(mainLikeTotals?.totalSeats))
      ? Number(/** @type {MainLikeTotals} */ (mainLikeTotals).totalSeats)
      : rowsWithDeltas.reduce((sum, row) => sum + numberOrZero(row.seats), 0);
    const totalValid = Number.isFinite(Number(mainLikeTotals?.validPoll))
      ? Number(/** @type {MainLikeTotals} */ (mainLikeTotals).validPoll)
      : (sumNumbers(results, 'validPoll') || rowsWithDeltas.reduce((sum, row) => sum + numberOrZero(row.votes), 0));
    const { totalPoll, totalElectorate, totalSpoiled } = overallPoll(mainLikeTotals, results);
    const previousResults = Array.isArray(options.previousResults) ? options.previousResults : null;
    const prevRows = Array.isArray(options.previousRows)
      ? options.previousRows
      : previousResults
      ? buildPartySummary(previousResults)
      : this.previousBundle?.mainLikePartySummary?.length
      ? this.previousBundle.mainLikePartySummary
      : this.previousBundle?.partySummary?.length
      ? this.previousBundle.partySummary
      : (this.previousBundle?.results?.length ? buildPartySummary(this.previousBundle.results) : []);
    const prevMainLikeTotals = previousResults ? null : (this.previousBundle?.mainLikeTotals || null);
    const prevRowSeatTotal = prevRows.reduce((sum, row) => sum + numberOrZero(row.seats), 0);
    const prevTotalSeats = Number.isFinite(Number(prevMainLikeTotals?.totalSeats)) && Number(/** @type {MainLikeTotals} */ (prevMainLikeTotals).totalSeats) > 0
      ? Number(/** @type {MainLikeTotals} */ (prevMainLikeTotals).totalSeats)
      : prevRowSeatTotal;
    const prevTotalValid = Number.isFinite(Number(prevMainLikeTotals?.validPoll))
      ? Number(/** @type {MainLikeTotals} */ (prevMainLikeTotals).validPoll)
      : previousResults
      ? (sumNumbers(previousResults, 'validPoll') || prevRows.reduce((sum, row) => sum + numberOrZero(row.votes), 0))
      : this.previousBundle?.results?.length
      ? (sumNumbers(this.previousBundle.results, 'validPoll') || prevRows.reduce((sum, row) => sum + numberOrZero(row.votes), 0))
      : 0;
    const { totalPoll: prevTotalPoll, totalElectorate: prevTotalElectorate, totalSpoiled: prevTotalSpoiled } = overallPoll(
      prevMainLikeTotals, previousResults ?? this.previousBundle?.results ?? []);
    /**
     * @param {number} value
     * @param {number} denominator
     */
    const pct = (value, denominator) => shareOf(value, denominator);
    // Unknown totals stay unknown (review A10): no 0, 0.00% or 100.00% for a figure no source gives.
    const now = turnoutFigures({ electorate: totalElectorate, totalPoll, validPoll: totalValid, spoiled: totalSpoiled, papersAreVotes: papersAreVotes(results) });
    const before = turnoutFigures({ electorate: prevTotalElectorate, totalPoll: prevTotalPoll, validPoll: prevTotalValid, spoiled: prevTotalSpoiled, papersAreVotes: papersAreVotes(previousResults ?? this.previousBundle?.results ?? []) });
    // The Valid row's Candidates cell is the candidates standing, as in the party rows above
    // (review A13: it showed how many constituencies matched the map).
    const candidateCount = orderedRows.reduce((sum, row) => sum + numberOrZero(row.stood), 0);
    // Totals change only against an election that has them: with none (a series' first
    // election) the change is "no previous result", not the whole figure.
    const hasPreviousTotals = prevRows.length > 0 || prevTotalValid > 0 || numberOrZero(prevTotalElectorate) > 0;
    /**
     * @param {number | null} current
     * @param {number | null} previous
     */
    const change = (current, previous) => (hasPreviousTotals ? knownChange(current, previous) : null);
    return `
      <div class="election-summary election-summary--niwide">
        <div class="election-party-wrapper election-party-wrapper--pane-sticky">
          <table class="election-party-table election-party-table--grouped">
            <thead>
              <tr>
                <th rowspan="2" data-leaf-col-idx="0">#</th>
                <th rowspan="2" data-leaf-col-idx="1">Party</th>
                <th colspan="1"><span class="election-th-full">Candidates</span><span class="election-th-short" title="Candidates">Cands.</span></th>
                <th colspan="2">Seats</th>
                <th colspan="2">${this.isPluralityElection() ? 'Votes' : '1st preferences'}</th>
              </tr>
              <tr>
                ${this.renderMainParityLeafTh('No.', 2, 'Candidates, with change')}
                ${this.renderMainParityLeafTh('No.', 3, 'Seats, with change')}
                ${this.renderMainParityLeafTh('%', 4, 'Seats percentage, with change')}
                ${this.renderMainParityLeafTh('No.', 5, 'First preference votes, with change')}
                ${this.renderMainParityLeafTh('%', 6, 'First preference vote share, with change')}
              </tr>
            </thead>
            <tbody>
              ${orderedRows.map((row, index) => {
                const seatPct = pct(numberOrZero(row.seats), totalSeats);
                const prevSeatPct = row.previous ? pct(numberOrZero(row.previous['seats']), prevTotalSeats) : null;
                const votePct = row.share !== null && row.share !== undefined && Number.isFinite(Number(row.share)) ? Number(row.share) : pct(numberOrZero(row.votes), totalValid);
                const prevVotePct = row.previous ? pct(numberOrZero(row.previous['votes']), prevTotalValid) : null;
                // Every candidate returned unopposed: no votes and no share, not 0 and 0%.
                const noPoll = partyHadNoPoll(row);
                const unknown = partyVotesNotRecorded(row);
                return `
                  <tr>
                    <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                    <td${this.partyCellAttrs(this.mainPanePartyColour(row.party, row['colour']))}>${this.renderElectionEntityButton('party', row.party, this.partyLabel(row.party), 'election-cell-wrap')}</td>
                    <td class="election-num">${valueWithChange(formatNumber(row.stood), row.deltas?.['stood'])}</td>
                    <td class="election-num">${valueWithChange(formatNumber(row.seats), row.deltas?.['seats'])}</td>
                    <td class="election-num">${seatPct === null ? NOT_RECORDED_CELL : valueWithChange(formatFixedPercent(seatPct), knownChange(seatPct, prevSeatPct), 'percent')}</td>
                    <td class="election-num">${noPoll ? NO_VOTES_CELL : unknown ? NOT_RECORDED_CELL : valueWithChange(formatNumber(row.votes), row.deltas?.['votes'])}</td>
                    <td class="election-num">${noPoll ? NO_VOTES_CELL : unknown || votePct === null ? NOT_RECORDED_CELL : valueWithChange(formatFixedPercent(votePct), prevVotePct === null ? (row.deltas?.['share'] ?? null) : votePct - prevVotePct, 'percent')}</td>
                  </tr>
                `;
              }).join('')}
              ${this.renderMainParitySummaryRow('Valid', candidateCount || null, totalSeats || null, totalSeats > 0 ? formatFixedPercent(100) : null, false, now.validPoll, change(now.validPoll, before.validPoll), now.validPct, change(now.validPct, before.validPct))}
              ${this.renderMainParitySummaryRow('Turnout', null, null, null, false, now.totalPoll, change(now.totalPoll, before.totalPoll), now.turnoutPct, change(now.turnoutPct, before.turnoutPct))}
              ${this.renderMainParitySummaryRow('Spoiled', null, null, null, false, now.spoiled, change(now.spoiled, before.spoiled), now.spoiledPct, change(now.spoiledPct, before.spoiledPct))}
              ${this.renderMainParitySummaryRow('No vote', null, null, null, false, now.didNotVote, change(now.didNotVote, before.didNotVote), now.didNotVotePct, change(now.didNotVotePct, before.didNotVotePct))}
              ${this.renderMainParitySummaryRow('Electorate', null, null, null, false, now.electorate, change(now.electorate, before.electorate), now.electoratePct, false)}
            </tbody>
          </table>
        </div>
        ${unopposedSeatsNoteHtml(orderedRows)}
        ${this.partyKeyHtml(orderedRows.map((row) => row.party))}
      </div>
    `;
  }

  /**
   * The abbreviations a table uses, spelled out beneath it (UX review 2026-10-31, L7). The full
   * name is on hover in an <abbr>, which a touch screen cannot do, so "AO" or "Ind O" meant
   * nothing on a phone.
   * @param {unknown[]} [parties]
   * @this {ElectionManager}
   */
  partyKeyHtml(parties = []) {
    const seen = new Map();
    for (const party of parties) {
      const abbreviation = partyAbbreviation(party, this.activeBundle?.date);
      const fullName = partyFullName(party, this.activeBundle?.date);
      if (abbreviation && fullName && abbreviation !== fullName && !seen.has(abbreviation)) seen.set(abbreviation, fullName);
    }
    if (!seen.size) return '';
    return `<details class="election-party-key"><summary>Party abbreviations</summary><dl>${[...seen.entries()]
      .map(([abbreviation, fullName]) => `<div><dt>${escapeHtml(abbreviation)}</dt><dd>${escapeHtml(fullName)}</dd></div>`).join('')}</dl></details>`;
  }

  /**
   * @param {ResultCandidate[]} [candidates]
   * @param {BundleResult} [result]
   * @this {ElectionManager}
   */
  renderConstituencyCandidateTable(candidates = [], result = {}) {
    if (!candidates.length) return '<p class="election-no-data">No candidate-level result table is available for this entry.</p>';
    const validPoll = candidates.some((candidate) => firstPrefsUnknown(candidate)) ? numberOrZero(result.validPoll) : numberOrZero(result.validPoll) || candidates.reduce((sum, candidate) => sum + numberOrZero(candidate.firstPrefs ?? candidate.votes), 0);
    return `
      ${this.printedLabelsToggle()}
      <div class="election-party-wrapper election-party-wrapper--pane-sticky">
        <table class="election-party-table election-party-table--grouped election-party-table--candidate-sticky3 election-results-table--fixed election-results-table--nonlocal">
          <thead>
            <tr>
              <th rowspan="2" data-leaf-col-idx="0">#</th>
              <th rowspan="2" data-leaf-col-idx="1">Candidate</th>
              <th rowspan="2" data-leaf-col-idx="2">Party</th>
              ${this.printedLabelHeader(2)}
              <th colspan="2">${this.isPluralityResult(result) ? 'Votes' : '1st preferences'}</th>
              <th colspan="2">Final count</th>
            </tr>
            <tr>
              ${this.renderMainParityLeafTh('No.', 3, 'First preference votes, with change')}
              ${this.renderMainParityLeafTh('%', 4, 'First preference vote share, with change')}
              ${this.renderMainParityLeafTh('No.', 5, 'Final count votes')}
              ${this.renderMainParityLeafTh('Status', 6, 'Final count status')}
            </tr>
          </thead>
          <tbody>
            ${candidates.map((candidate, index) => {
              const firstPrefs = numberOrZero(candidate.firstPrefs ?? candidate.votes);
              const unknown = firstPrefsUnknown(candidate);
              const firstPrefPct = unknown || candidate['firstPrefPct'] === null ? null : Number.isFinite(Number(candidate['firstPrefPct'])) ? Number(candidate['firstPrefPct']) : (validPoll ? firstPrefs / validPoll * 100 : null);
              const finalVotes = candidate.finalVotes ?? candidate['total'] ?? candidate.firstPrefs ?? candidate.votes ?? null;
              const candidateDelta = this.candidateDeltaForResultCandidate(candidate, result);
              // Returned unopposed (or the Ceann Comhairle, returned automatically): no votes.
              const noPoll = candidateReturnWithoutPoll(candidate);
              return `
                <tr class="${candidate.elected ? 'election-row--elected test2-election-table__elected' : ''}">
                  <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                  <td>${this.candidateNameCell(candidate, this.candidateEntityKey(candidate))}</td>
                  <td${this.partyCellAttrs(this.mainPanePartyColour(candidate.party, candidate.colour))}>${this.renderElectionEntityButton('party', candidate.party, this.partyLabel(candidate.party), 'election-cell-wrap')}${this.ballotDescriptionHtml(candidate)}</td>
                  ${this.printedLabelCell(candidate)}
                  <td class="election-num">${noPoll ? escapeHtml(NO_POLL_LABELS[noPoll]) : unknown ? NOT_RECORDED_CELL : valueWithChange(formatNumber(firstPrefs), candidateDelta.deltas?.firstPrefs ?? null)}</td>
                  <td class="election-num">${noPoll ? '' : firstPrefPct === null ? NOT_RECORDED_CELL : valueWithChange(formatFixedPercent(firstPrefPct), candidateDelta.deltas?.firstPrefPct ?? null, 'percent')}</td>
                  <td class="election-num">${noPoll ? '' : finalVotes === null ? NOT_RECORDED_CELL : formatNumber(finalVotes)}</td>
                  <td>${candidate.elected ? (noPoll === 'unopposed' ? 'Elected unopposed' : 'Elected') : escapeHtml(candidate.status || '')}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /**
   * @param {ResultCandidate[]} [candidates]
   * @param {BundleResult} [result]
   * @this {ElectionManager}
   */
  renderSingleSeatFptpResultsTable(candidates = [], result = {}) {
    if (!candidates.length) return '<p class="election-no-data">No result table is available for this entry.</p>';
    const validPoll = candidates.some((candidate) => firstPrefsUnknown(candidate)) ? numberOrZero(result.validPoll) : numberOrZero(result.validPoll) || candidates.reduce((sum, candidate) => sum + numberOrZero(candidate.firstPrefs ?? candidate.votes ?? candidate.finalVotes ?? candidate['total']), 0);
    const currentPartyRows = this.buildMainStyleConstituencyPartyRows(result, candidates).rows || [];
    const currentPartyByParty = new Map(currentPartyRows.map((row) => [row.key, row]));
    const previousResult = this.findPreviousSelectedResult(result);
    const previousPartyRows = previousResult ? (this.buildMainStyleConstituencyPartyRows(previousResult, previousResult.candidates || []).rows || []) : [];
    const previousPartyByParty = new Map(previousPartyRows.map((row) => [row.key, row]));
    const hasPreviousElection = Boolean(previousResult);
    const isWestminster = this.isWestminsterElection();
    // No vote was polled: every candidate was returned unopposed. Showing 0 votes, and a
    // fall of thousands against the last contested election, misreads that as a collapse.
    // A contest with no votes that was NOT returned unopposed has its votes missing from the
    // sources: "Not recorded", never "Unopposed" (core's one rule, packages/core/src/unopposed.mjs).
    const poll = contestPollStatus({ ...result, candidates, validPoll });
    const unopposed = poll === 'unopposed';
    const notRecorded = poll === 'not-recorded';
    const rows = candidates.map((candidate, index) => {
      const candidateDelta = this.candidateDeltaForResultCandidate(candidate, result);
      const votes = numberOrZero(candidate.firstPrefs ?? candidate.votes ?? candidate.finalVotes ?? candidate['total']);
      const unknown = firstPrefsUnknown(candidate);
      const votePct = unknown || candidate['firstPrefPct'] === null ? null : Number.isFinite(Number(candidate['firstPrefPct'])) ? Number(candidate['firstPrefPct']) : (validPoll ? votes / validPoll * 100 : null);
      const statusKind = candidate.elected ? 'elected' : selectedPaneStatusKind(candidate.status || candidate['Status']);
      const statusText = candidate.elected
        ? (unopposed && candidateReturnWithoutPoll(candidate) === 'unopposed' ? 'Elected unopposed' : 'Elected')
        : (candidate.status || candidate['Status'] || (statusKind === 'elected' ? 'Elected' : 'Not elected'));
      const candidateVoteDelta = candidateDelta.deltas?.firstPrefs ?? null;
      const candidatePctDelta = candidateDelta.deltas?.firstPrefPct ?? null;
      // The key buildMainStyleConstituencyPartyRows groups the candidate's party under.
      const partyRowKey = normalizeName(candidate.partyId ? candidatePartyKey(candidate) : (normalizeParty(candidate.party) || NO_LABEL));
      const currentParty = currentPartyByParty.get(partyRowKey);
      // A party that did not stand here last time has no previous result, so no change.
      const previousParty = hasPreviousElection ? previousPartyByParty.get(partyRowKey) || null : null;
      const partyVoteDelta = currentParty && previousParty ? numberOrZero(currentParty.firstPrefs) - numberOrZero(previousParty.firstPrefs) : null;
      const partyPctDelta = currentParty && previousParty && currentParty.pct !== null && currentParty.pct !== undefined && previousParty.pct !== null && previousParty.pct !== undefined
        ? numberOrZero(currentParty.pct) - numberOrZero(previousParty.pct)
        : null;
      const colour = safeCssColour(this.mainPanePartyColour(candidate.party, candidate.colour));
      return {
        candidate,
        index,
        votes,
        votePct,
        unknown,
        statusKind,
        statusText,
        candidateVoteDelta,
        candidatePctDelta,
        partyVoteDelta,
        partyPctDelta,
        colour,
        name: candidate.name || candidate['candidate'] || '',
        party: candidate.party || ''
      };
    });
    return `
      ${this.printedLabelsToggle()}
      <div class="test2-fptp-results-layout">
        <div class="test2-fptp-results-layout__table election-party-wrapper election-party-wrapper--pane-inline">
          <table class="election-party-table election-party-table--grouped election-party-table--candidate-sticky3 election-results-table--fixed election-results-table--nonlocal election-results-table--single-seat-fptp">
            <thead>
              <tr>
                <th rowspan="2" data-leaf-col-idx="0">#</th>
                <th rowspan="2" data-leaf-col-idx="1">Candidate</th>
                <th rowspan="2" data-leaf-col-idx="2">Party</th>
                ${this.printedLabelHeader(2)}
                <th colspan="2">Votes</th>
                ${isWestminster ? '<th rowspan="2" class="election-col-elected" data-leaf-col-idx="5">Elected</th>' : '<th rowspan="2" data-leaf-col-idx="5">Result</th>'}
              </tr>
              <tr>
                ${this.renderMainParityLeafTh('No.', 3, 'Votes, with party and candidate change')}
                ${this.renderMainParityLeafTh('%', 4, 'Vote share, with party and candidate change')}
              </tr>
            </thead>
            <tbody>
              ${rows.map((row) => {
                const { candidate, index, votes, votePct, statusKind, statusText, partyVoteDelta, candidateVoteDelta, partyPctDelta, candidatePctDelta } = row;
                return `
                  <tr class="${statusKind === 'elected' ? 'election-row--elected test2-election-table__elected' : ''}">
                    <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                    <td>${this.candidateNameCell(candidate, this.candidateEntityKey({ ...candidate, name: row.name || candidate.name, party: row.party || candidate.party }))}</td>
                    <td${this.partyCellAttrs(row.colour)}>${this.renderElectionEntityButton('party', row.party, this.partyLabel(row.party), 'election-cell-wrap')}${this.ballotDescriptionHtml(candidate)}</td>
                    ${this.printedLabelCell(candidate)}
                    <td class="election-num">${unopposed ? (isUnionRollRecord(result) ? 'No poll (Union)' : 'Unopposed') : notRecorded ? '<span class="election-delta--none" title="No votes are recorded for this contest in the sources">Not recorded</span>' : row.unknown ? NOT_RECORDED_CELL : this.valueWithPartyAndCandidateChange(formatNumber(votes), partyVoteDelta, candidateVoteDelta, 'count')}</td>
                    <td class="election-num">${unopposed || notRecorded ? '' : votePct === null ? NOT_RECORDED_CELL : this.valueWithPartyAndCandidateChange(formatFixedPercent(votePct), partyPctDelta, candidatePctDelta, 'percent')}</td>
                    ${isWestminster ? `<td class="election-col-elected">${this.electedMark(statusKind === 'elected')}</td>` : `<td>${escapeHtml(statusText)}</td>`}
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
        ${unopposed || notRecorded ? '' : this.renderSingleSeatFptpVoteGraphic(rows, validPoll)}
      </div>
    `;
  }

  /**
   * A single-seat FPTP vote cell: the value, then the party's change and the candidate's own
   * change beneath it, each labelled, since both are small signed figures. A missing change is
   * "no previous result" (an en dash), as in valueWithChange.
   * @param {string | number} valueHtml
   * @param {unknown} partyChange
   * @param {unknown} candidateChange
   * @param {string} [kind]
   * @this {ElectionManager}
   */
  valueWithPartyAndCandidateChange(valueHtml, partyChange, candidateChange, kind = 'count') {
    /**
     * @param {string} label
     * @param {unknown} change
     */
    const line = (label, change) => {
      const known = change !== null && change !== undefined && Number.isFinite(Number(change));
      return `<span class="election-cell-change election-cell-change--labelled">`
        + `<span class="election-cell-change__label">${label}<span class="visually-hidden"> change</span></span> `
        + (known
          ? formatChange(change, kind)
          : '<span class="visually-hidden">no previous result</span><span class="election-delta election-delta--none" aria-hidden="true">\u2013</span>')
        + '</span>';
    };
    return `<span class="election-cell-stack"><span class="election-cell-value">${valueHtml}</span>`
      + `${line('Party', partyChange)}${line('Cand.', candidateChange)}</span>`;
  }

  /**
   * @param {Array<ResultRow & { votes: number, index: number }>} [rows]  the result table's rows
   * @param {number} [validPoll]
   * @this {ElectionManager}
   */
  renderSingleSeatFptpVoteGraphic(rows = [], validPoll = 0) {
    const visibleRows = rows.filter((row) => !row['unknown']).filter((row) => row['name'] || row['party'] || row.votes > 0);
    if (!visibleRows.length) return '';
    const maxVotes = Math.max(1, ...visibleRows.map((row) => numberOrZero(row.votes)));
    const totalVotes = visibleRows.reduce((sum, row) => sum + numberOrZero(row.votes), 0);
    return `
      <aside class="test2-fptp-vote-graphic transfer-animation-preview preview-westminster" aria-label="Static candidate vote graphic">
        <div class="preview-stage">
          <div class="test2-fptp-vote-graphic__title">Candidate votes</div>
          <div class="test2-fptp-vote-graphic__animation" role="list">
            ${visibleRows.map((row) => {
              const barWidth = Math.max(row.votes > 0 ? 6 : 0, Math.min(100, row.votes / maxVotes * 100));
              const share = Number.isFinite(Number(row['votePct'])) ? Number(row['votePct']) : (validPoll ? row.votes / validPoll * 100 : (totalVotes ? row.votes / totalVotes * 100 : null));
              const label = row['name'] || row['party'] || `Candidate ${row.index + 1}`;
              const ariaParts = [
                label,
                row['party'] ? `${row['party']}` : '',
                `${formatNumber(row.votes)} votes`,
                share === null ? '' : `${formatFixedPercent(share)}`
              ].filter(Boolean);
              return `
                <div class="test2-fptp-vote-graphic__candidate${row['statusKind'] === 'elected' ? ' test2-fptp-vote-graphic__candidate--elected' : ''}" role="listitem" aria-label="${escapeHtml(ariaParts.join(', '))}">
                  <div class="test2-fptp-vote-graphic__candidate-label" title="${escapeHtml(label)}">${escapeHtml(label)}</div>
                  <div class="test2-fptp-vote-graphic__bar" style="--vote-width:${barWidth.toFixed(2)}%;--vote-colour:${escapeHtml(row['colour'])};">
                    <span>${formatNumber(row.votes)}</span>
                  </div>
                  <div class="test2-fptp-vote-graphic__meta">${share === null ? '' : formatFixedPercent(share)}</div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </aside>
    `;
  }

  /**
   * @param {ResultCandidate[]} [candidates]
   * @param {BundleResult} [result]
   * @this {ElectionManager}
   */
  renderConstituencyPartyTable(candidates = [], result = {}) {
    if (!candidates.length) return '<p class="election-no-data">No party-level result table is available for this entry.</p>';
    const current = this.buildMainStyleConstituencyPartyRows(result, candidates);
    const previousResult = this.findPreviousSelectedResult(result);
    const previous = this.buildMainStyleConstituencyPartyRows(previousResult, previousResult?.candidates || []);
    const previousByParty = new Map(previous.rows.map((row) => [row.key, row]));
    // No previous contest for this area (a series' first election), or a party that did not
    // stand in it: the changes are null -- shown as an en dash -- not the whole figure again.
    // A party that stood and won nothing keeps its real zero, so its gain still reads +N.
    const rows = current.rows.map((row) => {
      const previousRow = previousResult ? previousByParty.get(row.key) || null : null;
      return {
        ...row,
        stoodDelta: previousRow ? row.stood - numberOrZero(previousRow.stood) : null,
        electedDelta: previousRow ? row.seats - numberOrZero(previousRow.seats) : null,
        firstPrefsDelta: previousRow && !previousRow.votesNotRecorded ? row.firstPrefs - numberOrZero(previousRow.firstPrefs) : null,
        pctDelta: previousRow ? knownChange(row.pct, previousRow.pct) : null
      };
    }).sort((a, b) => {
      if (numberOrZero(b.seats) !== numberOrZero(a.seats)) return numberOrZero(b.seats) - numberOrZero(a.seats);
      if (numberOrZero(b.firstPrefs) !== numberOrZero(a.firstPrefs)) return numberOrZero(b.firstPrefs) - numberOrZero(a.firstPrefs);
      return String(a.party || '').localeCompare(String(b.party || ''));
    });
    const maxSeats = Math.max(0, ...rows.map((row) => numberOrZero(row.seats)));
    const maxFirstPrefs = Math.max(0, ...rows.map((row) => numberOrZero(row.firstPrefs)));
    // A contest returned without a poll, or whose votes no source gives, has no votes and no
    // shares: not 0 and 0.00% (review A10).
    const noPoll = contestPollStatus({ ...result, candidates, validPoll: current.validPoll }) !== 'polled';
    /**
     * @param {number | null} currentValue
     * @param {number | null} previousValue
     */
    const knownDelta = (currentValue, previousValue) => previousResult && currentValue !== null && previousValue !== null ? currentValue - previousValue : null;
    const validDelta = knownDelta(current.validPoll, previous.validPoll);
    const turnoutDelta = knownDelta(current.totalPoll, previous.totalPoll);
    const spoiledDelta = knownDelta(current.spoiled, previous.spoiled);
    const didNotVoteDelta = knownDelta(current.didNotVote, previous.didNotVote);
    const electorateDelta = knownDelta(current.electorate, previous.electorate);
    /**
     * @param {unknown} currentValue
     * @param {unknown} previousValue
     */
    const shouldRenderSummary = (currentValue, previousValue) => currentValue !== null || previousValue !== null;
    return `
      <div class="election-party-wrapper election-party-wrapper--pane-sticky">
        <table class="election-party-table election-results-table--constituency-party">
          <thead>
            <tr>
              <th data-sort-key="rank">#</th>
              <th class="election-colour-col"></th>
              <th data-sort-key="party">Party</th>
              <th class="election-num" data-sort-key="stood" aria-label="Stood, with change">Stood</th>
              <th class="election-num" data-sort-key="elected" aria-label="Elected, with change">Elected</th>
              <th class="election-num" data-sort-key="firstPrefs" aria-label="${this.isPluralityElection() ? 'Votes' : '1st prefs'}, with change">${this.isPluralityElection() ? 'Votes' : '1st prefs'}</th>
              <th class="election-num" data-sort-key="firstPrefsPct" aria-label="${this.isPluralityElection() ? 'Vote share' : '1st prefs %'}, with change">${this.isPluralityElection() ? 'Votes %' : '1st prefs %'}</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((row, index) => {
              const isSeatWinner = row.seats === maxSeats && maxSeats > 0;
              const isFirstPrefWinner = row.firstPrefs === maxFirstPrefs && maxFirstPrefs > 0;
              return `
                <tr class="election-party-row"
                  data-rank="${index + 1}"
                  data-party="${escapeHtml(row.party)}"
                  data-stood="${row.stood}"
                  data-stooddelta="${row.stoodDelta ?? ''}"
                  data-elected="${row.seats}"
                  data-electeddelta="${row.electedDelta ?? ''}"
                  data-firstprefs="${row.firstPrefs}"
                  data-firstprefsdelta="${row.firstPrefsDelta ?? ''}"
                  data-firstprefspct="${row.pct}"
                  data-firstprefspctdelta="${row.pctDelta ?? ''}">
                  <td class="election-rank-col${isSeatWinner ? ' election-party-emphasis' : ''}">${escapeHtml(rankLabel(index))}</td>
                  <td class="election-colour-col"${this.colourTabStyle(this.mainPanePartyColour(row.party, row.colour))}></td>
                  <td class="${isSeatWinner ? ' election-party-emphasis' : ''}">${this.renderElectionEntityButton('party', row.party, this.partyLabel(row.party), 'election-cell-wrap')}${labelsAsPrintedHtml(row.labelsAsPrinted)}</td>
                  <td class="election-num">${valueWithChange(formatNumber(row.stood), row.stoodDelta)}</td>
                  <td class="election-num${isSeatWinner ? ' election-party-emphasis' : ''}">${valueWithChange(formatNumber(row.seats), row.electedDelta)}</td>
                  <td class="election-num${isFirstPrefWinner ? ' election-party-emphasis' : ''}">${noPoll ? NO_VOTES_CELL : partyVotesNotRecorded(row) ? NOT_RECORDED_CELL : valueWithChange(formatNumber(row.firstPrefs), row.firstPrefsDelta)}</td>
                  <td class="election-num${isFirstPrefWinner ? ' election-party-emphasis' : ''}">${noPoll ? NO_VOTES_CELL : row.pct === null ? NOT_RECORDED_CELL : valueWithChange(formatFixedPercent(row.pct), row.pctDelta, 'points')}</td>
                </tr>
              `;
            }).join('')}
            ${partyControlNoteRow(current.rows, previousResult ? previous.rows : null)}
            ${current.seatShortfall.missing > 0 ? `<tr class="election-table-note-row"><td class="election-rank-col">-</td><td></td><td colspan="5">${escapeHtml(seatShortfallText(current.seatShortfall))}</td></tr>` : ''}
            ${this.renderSelectedPartySummaryRow('Valid', current.totalStood, current.totalElected, current.validPoll, validDelta, current.validPct, knownDelta(current.validPct, previous.validPct))}
            ${shouldRenderSummary(current.totalPoll, previous.totalPoll) ? this.renderSelectedPartySummaryRow('Turnout', null, null, current.totalPoll, turnoutDelta, current.turnoutPct, knownDelta(current.turnoutPct, previous.turnoutPct)) : ''}
            ${shouldRenderSummary(current.spoiled, previous.spoiled) ? this.renderSelectedPartySummaryRow('Spoiled', null, null, current.spoiled, spoiledDelta, current.spoiledPct, knownDelta(current.spoiledPct, previous.spoiledPct)) : ''}
            ${shouldRenderSummary(current.didNotVote, previous.didNotVote) ? this.renderSelectedPartySummaryRow('No vote', null, null, current.didNotVote, didNotVoteDelta, current.didNotVotePct, knownDelta(current.didNotVotePct, previous.didNotVotePct)) : ''}
            ${shouldRenderSummary(current.electorate, previous.electorate) ? this.renderSelectedPartySummaryRow('Electorate', null, null, current.electorate, electorateDelta, current.electorate ? 100 : null, false) : ''}
          </tbody>
        </table>
      </div>
    `;
  }

  /**
   * @param {BundleResult | null} [result]
   * @param {ResultCandidate[]} [fallbackCandidates]
   * @this {ElectionManager}
   */
  buildMainStyleConstituencyPartyRows(result = {}, fallbackCandidates = []) {
    // The API's lite bundle omits countGroup, because it is byte-identical to the count
    // rows inside animationPayload and shipping both doubled a third of the payload.
    // Static bundles still carry it, so prefer it when present.
    const countGroup = Array.isArray(result?.countGroup)
      ? result.countGroup
      : (result?.animationPayload?.Constituency?.countGroup || []);
    const countInfo = result?.countInfo || {};
    const printedPoll = numberOrZero(countInfo['Valid_Poll']) || numberOrZero(result?.validPoll);
    // The Seanad panels value each paper at 1,000: votes here, as in the count table.
    const paperValue = paperValueOfResult(this.activeBundle || this.activeEntry, { votingSystem: result?.['votingSystem'], validPoll: printedPoll });
    const validPoll = printedPoll / paperValue;
    const { totalPoll, electorate, spoiled, didNotVote, turnoutPct, validPct, spoiledPct, didNotVotePct } = turnoutFigures({
      electorate: numberOrZero(countInfo['Total_Electorate']) || numberOrZero(result?.electorate),
      totalPoll: numberOrZero(countInfo['Total_Poll']) || numberOrZero(result?.totalPoll),
      validPoll,
      spoiled: (numberOrZero(countInfo['Spoiled']) || numberOrZero(result?.spoiled)) || null,
      papersAreVotes: papersAreVotes([result])
    });
    const partyMap = new Map();
    const seenCandidates = new Set();
    const electedCandidates = new Set();
    const candidateMetaById = new Map();
    // The canonical party each candidate stands for (partyId and partyName, from the records),
    // by candidate id, so count rows group by party, not by each ballot's printed label.
    /** @type {Map<string, ResultCandidate>} */
    const candidateById = new Map();
    (Array.isArray(result?.candidates) && result.candidates.length ? result.candidates : fallbackCandidates)
      .forEach((candidate, index) => candidateById.set(String(candidate.id || candidate['candidateId'] || String(index + 1)), candidate));
    // The fallback carries the candidate's name because isMainStyleCandidateRow rejects a
    // row without one. Before it did, every fallback row was discarded and the party table
    // came up with only its summary lines -- which on the API path, where countGroup is
    // absent until a constituency's detail arrives, was every constituency table.
    const rows = countGroup.length ? countGroup : fallbackCandidates.map((candidate, index) => ({
      Candidate_Id: candidate.id || candidate['candidateId'] || String(index + 1),
      candidateName: candidate.name || candidate['candidate'] || '',
      Count_Number: '1',
      Party_Name: candidate.party || NO_LABEL,
      Party_Colour: this.mainPanePartyColour(candidate.party, candidate.colour),
      Status: candidate.elected ? 'Elected' : candidate.status || '',
      Total_Votes: candidate.firstPrefs ?? candidate.votes ?? 0
    }));
    const withoutVotes = new Set(missingFirstPrefs([...candidateById.values()], result?.seatsTotal));
    const missing = new Set([...candidateById].filter(([, candidate]) => withoutVotes.has(candidate)).map(([id]) => id));
    for (const row of rows) {
      if (!isMainStyleCandidateRow(row)) continue;
      const candidateId = String(countRowCandidateId(row));
      const candidate = candidateById.get(candidateId);
      const label = normalizeParty(row.Party_Name) || NO_LABEL;
      // Grouped by the canonical party when the records give one (owner, O3), shown by its
      // name with the label as printed beside it where that differs; else by the label.
      const display = candidate?.partyId ? candidatePartyDisplay(candidate) : null;
      const party = display?.name || label;
      const partyKey = normalizeName(candidate?.partyId ? candidatePartyKey(candidate) : label);
      const totalVotes = numberOrZero(row.Total_Votes) / paperValue;
      // parseInt reads its argument as a string.
      const countNumber = parseInt(/** @type {string} */ (row.Count_Number), 10) || 1;
      if (!partyMap.has(partyKey)) {
        partyMap.set(partyKey, {
          key: partyKey,
          party,
          colour: this.mainPanePartyColour(label, row.Party_Colour),
          stood: 0,
          seats: 0,
          firstPrefs: 0,
          votesNotRecorded: 0,
          pct: 0,
          /** @type {string[]} */
          labelsAsPrinted: []
        });
      }
      const partyRow = partyMap.get(partyKey);
      if (display?.asPrinted && !partyRow.labelsAsPrinted.includes(display.asPrinted)) partyRow.labelsAsPrinted.push(display.asPrinted);
      if (!candidateMetaById.has(candidateId)) candidateMetaById.set(candidateId, { party: partyKey, excluded: false });
      if (countNumber === 1 && !seenCandidates.has(candidateId)) {
        seenCandidates.add(candidateId);
        partyRow.firstPrefs += totalVotes;
        if (missing.has(candidateId)) partyRow.votesNotRecorded += 1;
        partyRow.stood += 1;
      }
      /** @type {import('./results-model.mjs').SelectedPaneStatusKind} */
      const status = selectedPaneStatusKind(row.Status);
      if (status === 'excluded') candidateMetaById.get(candidateId).excluded = true;
      // Or the candidate's own record says so: some count sheets stop before the last seats are given.
      if ((status === 'elected' || candidate?.elected) && !electedCandidates.has(candidateId)) {
        electedCandidates.add(candidateId);
        partyRow.seats += 1;
      }
    }
    // Seats whose winners the data does not name are stated, never handed to the best-placed
    // candidates not marked elected (review A12: that invented winners).
    const shortfall = seatShortfall(countInfo['Number_Of_Seats'] ?? result?.seatsTotal ?? result?.seatsWon, electedCandidates.size);
    const outputRows = [...partyMap.values()].map((row) => ({
      ...row,
      pct: validPoll > 0 && !row.votesNotRecorded ? (row.firstPrefs / validPoll * 100) : null
    }));
    const totalStood = outputRows.reduce((sum, row) => sum + numberOrZero(row.stood), 0);
    const totalElected = outputRows.reduce((sum, row) => sum + numberOrZero(row.seats), 0);
    return {
      rows: outputRows,
      validPoll,
      totalPoll,
      electorate,
      spoiled,
      didNotVote,
      turnoutPct,
      validPct,
      spoiledPct,
      didNotVotePct,
      totalStood,
      totalElected,
      seatShortfall: shortfall
    };
  }

  // A summary line of renderConstituencyPartyTable. voteDelta and pctDelta follow
  // valueWithChange: a number, null for "no previous result", or false for nothing to compare.
  /**
   * @param {string} label
   * @param {unknown} stoodValue
   * @param {unknown} electedValue
   * @param {unknown} voteValue
   * @param {unknown} voteDelta
   * @param {unknown} pctValue
   * @param {unknown} pctDelta
   * @this {ElectionManager}
   */
  renderSelectedPartySummaryRow(label, stoodValue, electedValue, voteValue, voteDelta, pctValue, pctDelta) {
    const present = (/** @type {unknown} */ value) => value !== null && value !== undefined;
    return `<tr class="election-table-summary-row"><td class="election-rank-col">-</td><td></td><td><strong>${escapeHtml(label)}</strong></td>`
      + `<td class="election-num">${present(stoodValue) ? formatNumber(stoodValue) : '-'}</td>`
      + `<td class="election-num">${present(electedValue) ? formatNumber(electedValue) : '-'}</td>`
      + `<td class="election-num election-cell-strong">${voteValue ? valueWithChange(formatNumber(voteValue), voteDelta) : NOT_RECORDED_CELL}</td>`
      + `<td class="election-num election-cell-strong">${pctValue !== null && pctValue !== undefined && pctValue !== '' && Number.isFinite(Number(pctValue)) ? valueWithChange(formatFixedPercent(pctValue), pctDelta, 'points') : NOT_RECORDED_CELL}</td></tr>`;
  }
}
