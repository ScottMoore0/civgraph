/**
 * The candidates' tables (seam E4): the candidate summary, the constituency summary, the count
 * table with its stages, and a recall petition's result.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { buildStvTransferContext, finiteNumber, firstPrefsUnknown, isStvResult, normalizedCountSequence, numberOrZero, papersAreVotes, previousSourceCount, shouldDashAfterTerminalTransfer, sumNumbers, terminalTransferOutCount, terminalTransferOutDisplayRow } from './results-model.mjs';
import { escapeHtml, formatFixedPercent, formatNumber, NO_POLL_LABELS, NO_VOTES_CELL, NOT_RECORDED_CELL, rankLabel, valueWithChange } from './pane-format.mjs';
import { COUNT_WORDS_TEXT, countFiguresAsVotes, countWordOfElection, electedOrderText, nonTransferableNote, paperValueOfResult, statusText, transferOutLabel } from './count-words.mjs';
import { candidateReturnWithoutPoll } from '../../../core/src/unopposed.mjs';
import { contestKey, normalizeName } from './result-match.mjs';
import { contestStages, electionOrder } from '../../../core/src/stv-stages.mjs';
import { knownChange, shareOf, turnoutFigures } from './pane-figures.mjs';
import { siteNumber } from '../../../core/src/format.js';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionResult} ElectionResult */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */
/** @typedef {import('../../app/election-manager.js').ResultRow} ResultRow */
/** @typedef {import('../../app/election-manager.js').StvCandidate} StvCandidate */
/** @typedef {import('../../app/election-manager.js').DeltaRow} DeltaRow */

/**
 * @param {unknown} transfer
 * @param {{ negativeAbs?: unknown, positive?: unknown } | number | string | null | undefined} denominator
 */
function formatTransferShare(transfer, denominator) {
  const transferValue = finiteNumber(transfer);
  if (transferValue === null || Math.abs(transferValue) <= 0.0001) return '-';
  const denominatorValue = denominator && typeof denominator === 'object'
    ? (transferValue < 0 ? finiteNumber(denominator.negativeAbs) : finiteNumber(denominator.positive))
    : finiteNumber(denominator);
  if (denominatorValue === null || denominatorValue <= 0) return '-';
  return formatMainPercentDelta((transferValue / denominatorValue) * 100);
}

/** @param {unknown} value */
function formatMainDelta(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  const className = number > 0 ? 'election-delta election-delta--pos' : number < 0 ? 'election-delta election-delta--neg' : 'election-delta';
  return `<span class="${className}">${number > 0 ? '+' : ''}${siteNumber(number)}</span>`;
}

// Share changes carry `election-delta--share` so the pane can colour them alone: a table where
// every count change is also green or red says nothing about which change matters.
/** @param {unknown} value */
function formatMainPercentDelta(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  const className = number > 0 ? 'election-delta election-delta--share election-delta--pos' : number < 0 ? 'election-delta election-delta--share election-delta--neg' : 'election-delta election-delta--share';
  return `<span class="${className}">${number > 0 ? '+' : ''}${number.toFixed(2)}%</span>`;
}

/**
 * @param {StvCandidate[]} [candidates]
 * @param {unknown[]} [countNumbers]
 */
function inferCountEvents(candidates = [], countNumbers = []) {
  const events = [];
  for (const count of countNumbers) {
    const elected = [];
    const excluded = [];
    for (const candidate of candidates) {
      const row = (candidate.counts || []).find((item) => Number(item['count']) === Number(count));
      const status = normalizeName(row?.['status'] || '');
      if (/not elected/.test(status)) continue;
      if (/elected|quota/.test(status) && Number(candidate.electedAt) === Number(count)) elected.push(candidate['name']);
      if (/excluded|eliminated/.test(status) && Number(candidate.excludedAt) === Number(count)) excluded.push(candidate['name']);
    }
    const labels = [];
    if (elected.length) labels.push(`${elected.length === 1 ? elected[0] : `${elected.length} candidates`} elected`);
    if (excluded.length) labels.push(`${excluded.length === 1 ? excluded[0] : `${excluded.length} candidates`} excluded`);
    if (labels.length) events.push({ count: Number(count), label: labels.join('; ') });
  }
  return events;
}

/**
 * @param {ElectionResult} [result]
 * @param {StvCandidate[]} [candidates]
 * @param {unknown[]} [countNumbers]
 */
function inferCountTransferOutEvents(result = {}, candidates = [], countNumbers = []) {
  const events = [];
  const normalizedCounts = normalizedCountSequence(countNumbers);
  for (const count of normalizedCounts) {
    if (Number(count) <= 1) continue;
    const elected = [];
    const excluded = [];
    for (const candidate of candidates || []) {
      const counts = new Map((candidate.counts || []).map((row) => [Number(row['count']), row]));
      const row = terminalTransferOutDisplayRow(candidate, count, counts, result, normalizedCounts, counts.get(Number(count)));
      const transfer = finiteNumber(row?.['transfers']);
      if (transfer === null || transfer >= -0.01) continue;
      const surname = candidateEventSurname(candidate['name']);
      if (!surname) continue;
      if (classifyTransferOutEvent(candidate, row, result, count, normalizedCounts) === 'elected') elected.push(surname);
      else excluded.push(surname);
    }
    // Whose votes the stage passes on (owner, 28 Nov 2026): "Exclusion of Smyth, Jones" (everyone
    // excluded together in one header) or "Transfer of Long's surplus" -- a surplus is passed on by
    // a candidate already elected, at the stage they reached the quota or earlier.
    const label = transferOutLabel({ surpluses: uniqueNames(elected), exclusions: uniqueNames(excluded) });
    if (label) events.push({ count: Number(count), label });
  }
  return events;
}

/**
 * @param {StvCandidate} [candidate]
 * @param {ResultRow | null} [row]
 * @param {ElectionResult} [result]
 * @param {unknown} [count]
 * @param {unknown[]} [countNumbers]
 */
function classifyTransferOutEvent(candidate = {}, row = {}, result = {}, count, countNumbers = []) {
  const status = normalizeName(row?.['status'] || candidate['status'] || '');
  if (status.includes('excluded') || status.includes('eliminated')) return 'excluded';
  if (status.includes('elected') || status.includes('surplus') || status.includes('quota')) return 'elected';
  const total = finiteNumber(row?.['total'] ?? row?.['firstPrefs']);
  if (total !== null && total <= 0.01) return 'excluded';
  const quota = finiteNumber(result.quota ?? result['Quota'] ?? result.countInfo?.['Quota'] ?? candidate.quota);
  if (quota !== null && quota > 0 && total !== null && Math.abs(total - quota) <= 0.01) return 'elected';
  const previousCount = previousSourceCount(countNumbers, Number(count));
  if (Number(candidate.excludedAt || 0) === previousCount || Number(candidate.excludedAt || 0) === Number(count)) return 'excluded';
  if (Number(candidate.electedAt || 0) === previousCount || Number(candidate.electedAt || 0) === Number(count)) return 'elected';
  return 'excluded';
}

/** @param {unknown} [name] */
function candidateEventSurname(name = '') {
  const tokens = String(name || '')
    .replace(/\([^)]*\)/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!tokens.length) return '';
  const last = tokens[tokens.length - 1];
  const previous = tokens[tokens.length - 2] || '';
  if (/^(o|ó|ua|mac|mc|nic|ní)$/i.test(previous)) return `${previous} ${last}`;
  return last;
}

/** The names once each, in order. @param {string[]} [names] @returns {string[]} */
function uniqueNames(names = []) {
  const seen = new Set();
  return names.filter((name) => {
    const key = normalizeName(name);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export class CountTableMethods {
  /**
   * @param {DeltaRow[]} candidates
   * @param {{ widePercentLabel?: string, results?: ElectionResult[], previousResults?: ElectionResult[] }} [options]
   * @this {ElectionManager}
   */
  renderCandidateSummaryTable(candidates, options = {}) {
    if (!candidates.length) return '<p class="election-no-data">No candidate summary is available for this election.</p>';
    const isLocal = this.isLocalGovernmentElection();
    const isWestminster = !isLocal && this.isWestminsterElection();
    const widePercentLabel = options.widePercentLabel || this.getElectionWidePercentLabel();
    const resultsForTotals = Array.isArray(options.results) ? options.results : this.currentResults();
    const previousResultsForTotals = Array.isArray(options.previousResults) ? options.previousResults : (this.previousBundle?.results || []);
    // No total is worked out while some candidate's votes are not in the sources.
    const totalValid = sumNumbers(resultsForTotals, 'validPoll')
      || (candidates.some((candidate) => firstPrefsUnknown(candidate)) ? 0 : candidates.reduce((sum, candidate) => sum + numberOrZero(candidate['firstPrefs'] ?? candidate.votes), 0));
    const previousCandidateTotalValid = sumNumbers(previousResultsForTotals, 'validPoll')
      || (this.previousBundle?.mainLikeCandidateSummary || []).reduce((sum, candidate) => sum + numberOrZero(candidate.firstPrefs ?? candidate.votes), 0);
    const ordered = [...candidates].sort((a, b) => {
      const pctDelta = numberOrZero(b['firstPrefPct']) - numberOrZero(a['firstPrefPct']);
      if (Math.abs(pctDelta) > 1e-9) return pctDelta;
      return numberOrZero(b['firstPrefs'] ?? b.votes) - numberOrZero(a['firstPrefs'] ?? a.votes)
        || String(a['name'] || '').localeCompare(String(b['name'] || ''), undefined, { numeric: true, sensitivity: 'base' });
    });
    const geographyHeaders = isLocal
      ? '<th colspan="2">Geography</th>'
      : '<th rowspan="2" data-leaf-col-idx="3">Constituency</th>';
    // Westminster: one "Elected" column (tick or cross) replaces Status > Outcome / Count.
    const leafStart = isLocal ? 7 : (isWestminster ? 5 : 6);
    return `
      ${this.printedLabelsToggle()}
      <div class="election-count-wrapper election-count-wrapper--pane-sticky" tabindex="0" role="region" aria-label="Candidates by count">
        <table class="election-count-table election-count-table--grouped election-count-table--candidate-sticky3 election-results-table--fixed${isLocal ? ' election-results-table--local' : ' election-results-table--nonlocal'}">
          <thead>
            <tr>
              <th rowspan="2" data-leaf-col-idx="0">#</th>
              <th rowspan="2" data-leaf-col-idx="1">Name</th>
              <th rowspan="2" data-leaf-col-idx="2">Party</th>
              ${this.printedLabelHeader(2)}
              ${geographyHeaders}
              ${isWestminster ? '<th rowspan="2" class="election-col-elected" data-leaf-col-idx="4">Elected</th>' : '<th colspan="2">Status</th>'}
              <th colspan="2">${this.isPluralityElection(resultsForTotals) ? 'Votes' : '1st preferences'}</th>
              <th colspan="1">${escapeHtml(widePercentLabel)}</th>
            </tr>
            <tr>
              ${isLocal ? `<th data-leaf-col-idx="3">District</th><th data-leaf-col-idx="4">DEA</th>` : ''}
              ${isWestminster ? '' : `<th data-leaf-col-idx="${isLocal ? 5 : 4}">Outcome</th>
              <th class="election-num election-col-status-count" data-leaf-col-idx="${isLocal ? 6 : 5}">${escapeHtml(COUNT_WORDS_TEXT[countWordOfElection(/** @type {{ bodySlug?: unknown, key?: unknown }} */ (this.activeBundle || this.activeEntry || {}))].word)}</th>`}
              ${this.renderMainParityLeafTh('No.', leafStart, 'First preference votes, with change')}
              ${this.renderMainParityLeafTh('%', leafStart + 1, 'First preference vote share, with change')}
              ${this.renderMainParityLeafTh('%', leafStart + 2, `${widePercentLabel}, with change`)}
            </tr>
          </thead>
          <tbody>
            ${ordered.map((candidate, index) => {
              const firstPrefs = numberOrZero(candidate['firstPrefs'] ?? candidate.votes);
              const niPct = totalValid > 0 ? firstPrefs / totalValid * 100 : null;
              const previousFirstPrefs = candidate.previous ? numberOrZero(candidate.previous['firstPrefs'] ?? candidate.previous['votes']) : null;
              const previousNiPct = candidate.previous && previousCandidateTotalValid > 0 ? /** @type {number} */ (previousFirstPrefs) / previousCandidateTotalValid * 100 : null;
              const niPctDelta = candidate.deltas && previousNiPct !== null && niPct !== null ? niPct - previousNiPct : null;
              const status = candidate['elected'] ? 'Elected' : (candidate['excluded'] ? 'Excluded' : (candidate['status'] || 'Not Elected'));
              const countValue = candidate['countDisplay']
                || (candidate['electedAt'] || candidate['excludedAt'] || candidate['finalCount']
                  ? `${candidate['electedAt'] || candidate['excludedAt'] || candidate['finalCount']}/${candidate.countNumbers?.length || candidate.counts?.length || ''}`.replace(/\/$/, '')
                  : '');
              const localBody = candidate['localBody'] || candidate['council'] || candidate['district'] || '';
              const noPoll = candidateReturnWithoutPoll(candidate);
              const unknown = firstPrefsUnknown(candidate);
              return `
                <tr class="${candidate['elected'] ? 'election-row--elected' : ''}">
                  <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                  <td>${this.renderElectionEntityButton('candidate', this.candidateEntityKey(candidate), escapeHtml(candidate['name'] || ''), 'election-cell-wrap')}</td>
                  <td${this.partyCellAttrs(this.mainPanePartyColour(candidate.party, candidate['colour']))}>${this.renderElectionEntityButton('party', candidate.party, this.partyLabel(candidate.party), 'election-cell-wrap')}${this.ballotDescriptionHtml(candidate)}</td>
                  ${this.printedLabelCell(candidate)}
                  ${isLocal ? `<td><span class="election-cell-wrap">${escapeHtml(localBody)}</span></td>` : ''}
                  <td><button type="button" class="election-entity-link election-cell-wrap" data-election-result-key="${escapeHtml(contestKey({ constituency: candidate['constituency'] }))}">${escapeHtml(candidate['constituency'] || '')}</button></td>
                  ${isWestminster ? `<td class="election-col-elected">${this.electedMark(candidate['elected'])}</td>` : `<td><span class="election-cell-wrap">${status === 'Elected' ? '<strong>Elected</strong>' : escapeHtml(status)}</span></td>
                  <td class="election-num election-col-status-count"><span class="election-cell-wrap">${escapeHtml(countValue)}</span></td>`}
                  <td class="election-num election-cell-strong election-col-votes">${noPoll ? escapeHtml(NO_POLL_LABELS[noPoll]) : unknown ? NOT_RECORDED_CELL : valueWithChange(formatNumber(firstPrefs), candidate.deltas?.['firstPrefs'] ?? null)}</td>
                  <td class="election-num election-col-pct-main">${noPoll ? NO_VOTES_CELL : unknown || candidate['firstPrefPct'] === null ? NOT_RECORDED_CELL : valueWithChange(formatFixedPercent(candidate['firstPrefPct']), candidate.deltas?.['firstPrefPct'] ?? null, 'percent')}</td>
                  <td class="election-num election-col-pct-small">${noPoll ? NO_VOTES_CELL : unknown || niPct === null ? NOT_RECORDED_CELL : valueWithChange(formatFixedPercent(niPct), niPctDelta, 'percent')}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /**
   * @param {ElectionResult[]} results
   * @this {ElectionManager}
   */
  renderConstituencySummaryTable(results) {
    return this.sharedRenderer.renderConstituencySummaryTable(results);
  }

  /**
   * A contest's counts as the count table numbers them: the source's count numbers, the counts
   * that moved votes (a count that moved none is not a stage of its own), and the stage a source
   * count is shown as ("Elected, Stage 3/7"). The count table and the seat-dot hover card
   * (seatHoverCard) both read it, so "elected at count N" follows the table.
   * @param {BundleResult} result
   * @param {StvCandidate[]} [candidates]
   * @this {ElectionManager}
   */
  countStages(result, candidates = /** @type {StvCandidate[]} */ (result.candidates || [])) {
    const sourceCountNumbers = result.countNumbers?.length
      ? result.countNumbers
      // The count numbers the candidates' rows carry.
      : /** @type {number[]} */ ([...new Set(candidates.flatMap((candidate) => (candidate.counts || []).map((count) => count['count'])))]).sort((a, b) => a - b);
    const rawCountNumbers = sourceCountNumbers;
    const stvResult = isStvResult(result);
    const countEvents = !rawCountNumbers.length ? [] : stvResult
      ? inferCountTransferOutEvents(result, candidates, rawCountNumbers)
      : inferCountEvents(candidates, rawCountNumbers);
    const transferContext = stvResult && rawCountNumbers.length
      ? buildStvTransferContext(result, candidates, rawCountNumbers)
      : {
        nonTransferable: new Map((result.nonTransferable || []).map((row) => [Number(row['count']), row])),
        transferDenominators: new Map()
      };
    const nonTransferable = transferContext.nonTransferable;
    const visibleCounts = rawCountNumbers.filter((count) => {
      const n = Number(count);
      if (n <= 1) return false;
      if (countEvents.some((event) => Number(event.count) === n)) return true;
      const hasCandidateTransfer = candidates.some((candidate) => {
        const row = (candidate.counts || []).find((entry) => Number(entry['count']) === n);
        return Math.abs(Number(row?.['transfers']) || 0) > 0.0001;
      });
      if (hasCandidateTransfer) return true;
      return Math.abs(Number(nonTransferable.get(n)?.transfers) || 0) > 0.0001;
    });
    /** @param {unknown} rawCount */
    const displayCountForRaw = (rawCount) => {
      const raw = Number(rawCount) || 1;
      if (raw <= 1) return 1;
      return 1 + visibleCounts.filter((count) => Number(count) <= raw).length;
    };
    return { rawCountNumbers, stvResult, countEvents, transferContext, visibleCounts, totalCountCount: visibleCounts.length + 1, displayCountForRaw };
  }

  /**
   * @param {BundleResult} result
   * @param {StvCandidate[]} candidates
   * @this {ElectionManager}
   */
  renderCountTable(result, candidates) {
    // The Seanad panels value each paper at 1,000: shown as votes unless the reader asks for the values.
    const election = /** @type {{ bodySlug?: unknown, key?: unknown }} */ (this.activeBundle || this.activeEntry || {});
    const paperValue = paperValueOfResult(election, /** @type {{ votingSystem?: unknown, validPoll?: unknown }} */ (result));
    const valuesSwitch = paperValue > 1
      ? `<label class="election-values-switch"><input type="checkbox" data-election-paper-values${this.paperValues.on ? ' checked' : ''}> ${escapeHtml(COUNT_WORDS_TEXT.showValues.replace('{n}', formatNumber(paperValue)))}</label>`
      : '';
    if (paperValue > 1 && !this.paperValues.on) ({ result, candidates } = countFiguresAsVotes(result, candidates, paperValue));
    const ntNote = nonTransferableNote(election, /** @type {{ votingSystem?: unknown }} */ (result));
    const { rawCountNumbers, stvResult, countEvents, transferContext, visibleCounts, totalCountCount, displayCountForRaw } = this.countStages(result, candidates);
    if (!rawCountNumbers.length) return '<p class="election-no-data">No count-by-count data is available for this entry.</p>';
    // The body's word for one round of the count ("Stage" in Northern Ireland, "Count" in Ireland),
    // and each candidate's stages by the shared rules (owner, 28 Nov 2026; src/election/count-words.mjs).
    const countWord = countWordOfElection(/** @type {{ bodySlug?: unknown, key?: unknown }} */ (this.activeBundle || this.activeEntry || {}), /** @type {{ constituency?: unknown }} */ (result).constituency);
    const words = COUNT_WORDS_TEXT[countWord];
    /** @param {unknown} count */
    const stageColumn = (count) => words.column.replace('{count}', formatNumber(count));
    const stagesOf = new Map(stvResult
      ? contestStages(candidates, { quota: result.quota ?? result.countInfo?.['Quota'] ?? null, lastStage: Number(rawCountNumbers[rawCountNumbers.length - 1]) || null }).map((stage, i) => [candidates[i], stage])
      : []);
    // The order of election (owner, 28 Nov 2026): the records' where they carry one, else derived
    // from the count where unambiguous (core electionOrder), and then said to be derived.
    const derivedOrders = stvResult && !candidates.some((c) => c['electedOrder'])
      ? electionOrder(candidates.map((c) => ({ elected: c['elected'], electedAt: stagesOf.get(c)?.electedAt ?? null, counts: (c.counts || []).map((k) => ({ count: Number(k['count']), total: finiteNumber(k['total']), transfers: finiteNumber(k['transfers']) })) })), { quota: result.quota ?? null })
      : [];
    /** @type {Map<unknown, { order: number | null, derived: boolean }>} */
    const orderOf = new Map(candidates.map((c, i) => [c, c['electedOrder']
      ? { order: Number(c['electedOrder']), derived: c['electedOrderBasis'] === 'derived' }
      : { order: derivedOrders[i]?.order ?? null, derived: true }]));
    const nonTransferable = transferContext.nonTransferable;
    const transferDenominators = transferContext.transferDenominators;
    const orderedCandidates = [...candidates].sort((a, b) => {
      if (!result['syntheticCountGroup']) {
        const elected = Number(Boolean(b['elected'])) - Number(Boolean(a['elected']));
        if (elected) return elected;
        const aCount = Number(a.electedAt || a['finalCount'] || 999);
        const bCount = Number(b.electedAt || b['finalCount'] || 999);
        if (a['elected'] && b['elected'] && aCount !== bCount) return aCount - bCount;
      }
      return numberOrZero(b['finalVotes'] ?? b['firstPrefs'] ?? b['votes']) - numberOrZero(a['finalVotes'] ?? a['firstPrefs'] ?? a['votes'])
        || String(a['name'] || '').localeCompare(String(b['name'] || ''), undefined, { numeric: true, sensitivity: 'base' });
    });
    const validPoll = numberOrZero(result.validPoll);
    // Each total is null when no source gives it (review A10): a dash, never 0 or 100%.
    const now = turnoutFigures({ electorate: result.electorate, totalPoll: result.totalPoll, validPoll: result.validPoll, spoiled: result.spoiled, papersAreVotes: papersAreVotes([result]) });
    // The previous contest for this area, as the party table finds it (it carries the poll,
    // spoiled and electorate figures); else the bundle's own, slimmer link to it.
    const previousContest = this.findPreviousSelectedResult(result) || result['previous'] || null;
    const prev = /** @type {ResultRow} */ (previousContest || {});
    // A previous figure exists only where the area was contested before: with no previous
    // contest (a series' first election) every change is "no previous result", not the value.
    /** @param {unknown} value */
    const previousFigure = (value) => (previousContest && value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
      ? Number(value)
      : null);
    const prevValidPoll = previousFigure(prev['validPoll']);
    const prevSpoiled = previousFigure(prev['spoiled']);
    const prevTotalPoll = previousFigure(prev['totalPoll']);
    const prevElectorate = previousFigure(prev['electorate']);
    const before = turnoutFigures({ electorate: prevElectorate, totalPoll: prevTotalPoll, validPoll: prevValidPoll, spoiled: prevSpoiled, papersAreVotes: papersAreVotes([previousContest && prev]) });
    /**
     * @param {string} label
     * @param {number | null} value
     * @param {number | null} previousValue
     * @param {number | null} pctValue
     * @param {number | null} previousPctValue
     */
    const appendSummaryRow = (label, value, previousValue, pctValue, previousPctValue) => `
      <tr class="election-table-summary-row">
        <td class="election-rank-col">-</td>
        <td></td>
        <td><strong>${escapeHtml(label)}</strong></td>
        <td>-</td>
        <td class="election-col-printed"></td>
        <td>-</td>
        <td class="election-num">${pctValue === null ? NOT_RECORDED_CELL : valueWithChange(formatFixedPercent(pctValue), this.countDetailedView ? knownChange(pctValue, previousPctValue) : false, 'percent')}</td>
        <td class="election-num election-cell-strong">${value === null ? NOT_RECORDED_CELL : valueWithChange(formatNumber(value), knownChange(value, previousValue))}</td>
        ${visibleCounts.map(() => this.countDetailedView ? '<td class="election-num">-</td><td class="election-num">-</td><td class="election-num">-</td><td class="election-num">-</td>' : '<td class="election-num">-</td>').join('')}
      </tr>
    `;
    return `
      ${this.printedLabelsToggle()}
      ${valuesSwitch}
      <div class="election-count-wrapper election-count-wrapper--pane-sticky" tabindex="0" role="region" aria-label="Count by count">
        <table class="election-count-table election-results-table--fixed${this.isLocalGovernmentElection() ? ' election-results-table--local' : ' election-results-table--nonlocal'}">
          <thead>
            <tr>
              <th data-leaf-col-idx="0">#</th>
              <th class="election-colour-col" data-leaf-col-idx="1"></th>
              <th class="election-col-name" data-leaf-col-idx="2">Name</th>
              <th class="election-col-party" data-leaf-col-idx="3">Party</th>
              ${this.printedLabelHeader()}
              <th class="election-col-status" data-leaf-col-idx="4">Status</th>
              <th class="election-num" data-leaf-col-idx="5" aria-label="${this.countDetailedView ? 'First preference share, with change' : 'First preference share'}">${this.renderTwoLineHeader('1st', 'pref %')}</th>
              <th class="election-num" data-leaf-col-idx="6" aria-label="First preferences, with change">${this.renderTwoLineHeader('1st', 'pref')}</th>
              ${visibleCounts.map((count, index) => {
                const event = countEvents.find((item) => Number(item.count) === Number(count));
                const base = this.countDetailedView ? 7 + (index * 4) : 7 + index;
                return `
                  <th class="election-num election-count-col" data-leaf-col-idx="${base}">${this.renderTwoLineHeader(this.countDetailedView ? stageColumn(count) : words.word, this.countDetailedView && event ? event.label : formatNumber(displayCountForRaw(count)))}</th>
                  ${this.countDetailedView ? `<th class="election-num election-count-col" data-leaf-col-idx="${base + 1}">${this.renderTwoLineHeader(stageColumn(count), '%')}</th><th class="election-num election-count-col" data-leaf-col-idx="${base + 2}">${this.renderTwoLineHeader(stageColumn(count), '+/- %')}</th><th class="election-num election-count-col" data-leaf-col-idx="${base + 3}">${this.renderTwoLineHeader(stageColumn(count), '+/-')}</th>` : ''}
                `;
              }).join('')}
            </tr>
          </thead>
          <tbody>
            ${orderedCandidates.map((candidate, index) => {
              const counts = new Map((candidate.counts || []).map((count) => [Number(count['count']), count]));
              const transferTerminalCount = stvResult ? terminalTransferOutCount(candidate, counts, result, rawCountNumbers) : null;
              const syntheticFirstCount = result['syntheticCountGroup'] ? counts.get(1) : null;
              const candidateDelta = this.candidateDeltaForResultCandidate(candidate, result);
              const firstPrefs = result['syntheticCountGroup']
                ? numberOrZero(syntheticFirstCount?.['firstPrefs'] ?? syntheticFirstCount?.['total'])
                : numberOrZero(candidate['firstPrefs'] ?? candidate['votes']);
              const unknown = !result['syntheticCountGroup'] && firstPrefsUnknown(candidate);
              const firstPrefPct = validPoll > 0 && !unknown ? firstPrefs / validPoll * 100 : null;
              const terminalCount = candidate.electedAt || candidate.excludedAt || candidate['finalCount'] || rawCountNumbers[rawCountNumbers.length - 1];
              const stage = stagesOf.get(candidate);
              const place = orderOf.get(candidate);
              const placeHtml = place?.order ? `<br><span class="election-elected-order"${place.derived ? ` title="${escapeHtml(COUNT_WORDS_TEXT.orderDerived)}"` : ''}>${escapeHtml(electedOrderText(place.order))}</span>` : '';
              const statusCount = stage
                ? `${escapeHtml(statusText(stage, Boolean(candidate['elected']), { word: countWord, total: totalCountCount, display: displayCountForRaw }))}${placeHtml}`
                : candidate['elected']
                ? `Elected<br>${escapeHtml(words.word)} ${displayCountForRaw(candidate.electedAt || candidate['finalCount'] || rawCountNumbers[rawCountNumbers.length - 1])}/${totalCountCount}`
                : candidate['excluded']
                ? `Excluded<br>${escapeHtml(words.word)} ${displayCountForRaw(candidate.excludedAt || candidate['finalCount'] || rawCountNumbers[rawCountNumbers.length - 1])}/${totalCountCount}`
                : `Not Elected<br>${escapeHtml(words.word)} ${displayCountForRaw(terminalCount)}/${totalCountCount}`;
              return `
                <tr class="election-count-row${candidate['elected'] ? ' election-count-row--elected' : ''}">
                  <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                  <td class="election-colour-col"${this.colourTabStyle(this.mainPanePartyColour(candidate['party'], candidate['colour']))}></td>
                  <td class="election-col-name">${this.candidateNameCell(candidate, this.candidateEntityKey(candidate), 'election-cell-wrap--count-name')}</td>
                  <td class="election-col-party">${this.renderElectionEntityButton('party', candidate['party'], this.partyLabel(candidate['party'] || ''), 'election-cell-wrap election-cell-wrap--count-party')}${this.ballotDescriptionHtml(candidate)}</td>
                  ${this.printedLabelCell(candidate)}
                  <td class="election-col-status"><span class="election-cell-wrap election-cell-wrap--count-status">${statusCount}</span></td>
                  <td class="election-num">${firstPrefPct === null ? NOT_RECORDED_CELL : valueWithChange(formatFixedPercent(firstPrefPct), this.countDetailedView ? (result['syntheticCountGroup'] ? null : candidateDelta.deltas?.firstPrefPct ?? null) : false, 'percent')}</td>
                  <td class="election-num">${unknown ? NOT_RECORDED_CELL : valueWithChange(formatNumber(firstPrefs), result['syntheticCountGroup'] ? null : candidateDelta.deltas?.firstPrefs ?? null)}</td>
                  ${visibleCounts.map((count) => {
                    const row = counts.get(Number(count));
                    const displayRow = stvResult
                      ? terminalTransferOutDisplayRow(candidate, count, counts, result, rawCountNumbers, row)
                      : row;
                    if (shouldDashAfterTerminalTransfer(count, transferTerminalCount)) {
                      return this.countDetailedView
                        ? '<td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td>'
                        : '<td class="election-num election-count-col">-</td>';
                    }
                    if (!displayRow) {
                      return this.countDetailedView
                        ? '<td class="election-num election-count-col">&nbsp;</td><td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td>'
                        : '<td class="election-num election-count-col">&nbsp;</td>';
                    }
                    const value = displayRow['total'] ?? displayRow['firstPrefs'];
                    const transfer = Number(displayRow['transfers']);
                    const known = value !== null && value !== undefined && value !== '';
                    const votePct = known && validPoll > 0 ? Number(value) / validPoll * 100 : null;
                    const transferDenominator = transferDenominators.get(Number(count));
                    if (!this.countDetailedView) return `<td class="election-num election-count-col">${known ? formatNumber(value) : NOT_RECORDED_CELL}</td>`;
                    return `<td class="election-num election-count-col">${known ? formatNumber(value) : NOT_RECORDED_CELL}</td><td class="election-num election-count-col">${votePct === null ? NOT_RECORDED_CELL : formatFixedPercent(votePct)}</td><td class="election-num election-count-col">${formatTransferShare(transfer, transferDenominator)}</td><td class="election-num election-count-col">${transfer ? formatMainDelta(transfer) : '-'}</td>`;
                  }).join('')}
                </tr>
              `;
            }).join('')}
            ${(stvResult || nonTransferable.size) ? `
              <tr class="election-table-summary-row">
                <td class="election-rank-col">-</td>
                <td></td>
                <td><strong>${ntNote ? `<span class="election-nt-tip" tabindex="0" data-tip="${escapeHtml(ntNote)}" aria-label="${escapeHtml(`Non-transferable: ${ntNote}`)}">Non-<br>transferable</span>` : 'Non-<br>transferable'}</strong></td>
                <td>-</td>
                <td class="election-col-printed"></td>
                <td>-</td>
                <td class="election-num">-</td>
                <td class="election-num">-</td>
                ${visibleCounts.map((count) => {
                  const row = nonTransferable.get(Number(count)) || (stvResult ? { total: 0, transfers: 0 } : null);
                  if (!row) return this.countDetailedView ? '<td class="election-num election-count-col">&nbsp;</td><td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td>' : '<td class="election-num election-count-col">&nbsp;</td>';
                  const transferDenominator = transferDenominators.get(Number(count));
                  return this.countDetailedView
                    ? `<td class="election-num election-count-col">${formatNumber(row.total)}</td><td class="election-num election-count-col">${validPoll > 0 ? formatFixedPercent(Number(row.total) / validPoll * 100) : '-'}</td><td class="election-num election-count-col">${formatTransferShare(row.transfers, transferDenominator)}</td><td class="election-num election-count-col">${row.transfers ? formatMainDelta(row.transfers) : '-'}</td>`
                    : `<td class="election-num election-count-col">${formatNumber(row.total)}</td>`;
                }).join('')}
              </tr>
            ` : ''}
            ${appendSummaryRow('Valid', now.validPoll, before.validPoll, shareOf(now.validPoll, now.totalPoll), shareOf(before.validPoll, before.totalPoll))}
            ${appendSummaryRow('Spoiled', now.spoiled, before.spoiled, shareOf(now.spoiled, now.totalPoll), shareOf(before.spoiled, before.totalPoll))}
            ${appendSummaryRow('Turnout', now.totalPoll, before.totalPoll, now.turnoutPct, before.turnoutPct)}
            ${appendSummaryRow('No vote', now.didNotVote, before.didNotVote, now.didNotVotePct, before.didNotVotePct)}
            ${appendSummaryRow('Electorate', now.electorate, before.electorate, now.electoratePct, before.electoratePct)}
          </tbody>
        </table>
      </div>
    `;
  }

  /**
   * @param {ElectionResult} result
   * @this {ElectionManager}
   */
  renderRecallPetitionResult(result) {
    return this.sharedRenderer.renderRecallPetitionResult(result);
  }
}
