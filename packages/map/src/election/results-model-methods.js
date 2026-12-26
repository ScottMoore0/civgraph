/**
 * The manager's delegates to the pure result model (results-model.mjs, seam E1): how an election
 * and a result are classified, the changes since the previous election, and the councils' totals.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { averageNumbers, buildCandidateDelta as modelBuildCandidateDelta, buildCouncilSummary, candidateDeltaAreaKey as modelCandidateDeltaAreaKey, candidateDeltaLookupKey as modelCandidateDeltaLookupKey, candidateDeltasEligible as modelCandidateDeltasEligible, candidateFirstPrefPct as modelCandidateFirstPrefPct, candidateFirstPrefValue as modelCandidateFirstPrefValue, isCouncilAggregateResult as modelIsCouncilAggregateResult, isForumResult as modelIsForumResult, isLocalGovernmentElection as modelIsLocalGovernmentElection, isPluralityElection as modelIsPluralityElection, isPluralityResult as modelIsPluralityResult, isReferendumElection as modelIsReferendumElection, isSingleSeatFptpResult as modelIsSingleSeatFptpResult, numberOrZero, previousResultsForCouncil as modelPreviousResultsForCouncil, referendumOutcomeRows as modelReferendumOutcomeRows, referendumStats as modelReferendumStats, pollOfResults, sumNumbers, withCandidateDeltas as modelWithCandidateDeltas, withCouncilDeltas as modelWithCouncilDeltas, withLocalPartyDeltas as modelWithLocalPartyDeltas, withPartyDeltas as modelWithPartyDeltas } from './results-model.mjs';
import { contestMatcher, councilFeatureAliases, normalizeName, resultKeys } from './result-match.mjs';
import { formatNumber, formatPercent, formatSignedPercent } from './pane-format.mjs';
import { buildPartySummary } from '../../../core/src/election-domain.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionResult} ElectionResult */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */
/** @typedef {import('../../app/election-manager.js').ResultRow} ResultRow */
/** @typedef {import('../../app/election-manager.js').LocalPartyRow} LocalPartyRow */
/** @typedef {import('../../app/election-manager.js').CandidateRow} CandidateRow */
/** @typedef {import('../../app/election-manager.js').PartyRow} PartyRow */
/** @typedef {import('../../app/election-manager.js').CouncilSummaryRow} CouncilSummaryRow */
/** @typedef {import('../../app/election-manager.js').CouncilRow} CouncilRow */

/** @type {BundleResult[]} */
const NO_RESULTS = [];
/** The last matcher made for each previous election's rows. @type {WeakMap<BundleResult[], { peers: BundleResult[], at: ReturnType<typeof contestMatcher> }>} */
const matchers = new WeakMap();

export class ResultsModelMethods {
  /**
   * Plurality voting (first past the post, block vote): voters mark an X, so a table counts
   * votes, not first preferences. Westminster results were all headed "1st preferences".
   * Decided per result, because an election can mix systems (the university seats were STV
   * until 1945), and an election counts as plurality only when every result is.
   */
  /**
   * What the results model reads from the manager (packages/map/src/election/results-model.mjs).
   * @this {ElectionManager}
   */
  electionContext() {
    return { bundle: this.activeBundle, entry: this.activeEntry, previousBundle: this.previousBundle };
  }

  // Result classification delegates to packages/map/src/election/results-model.mjs (seam E1);
  // packages/map/src/election-main-pane-contract.mjs calls these on the manager.
  /**
   * @param {ElectionResult} [result]
   * @this {ElectionManager}
   */
  isPluralityResult(result = {}) {
    return modelIsPluralityResult(result, this.electionContext());
  }

  /**
   * @param {ElectionResult[]} [results]
   * @this {ElectionManager}
   */
  isPluralityElection(results = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).activeBundle?.results || []) {
    return modelIsPluralityElection(results, this.electionContext());
  }

  /**
   * @param {ElectionResult} [result]
   * @this {ElectionManager}
   */
  isSingleSeatFptpResult(result = {}) {
    return modelIsSingleSeatFptpResult(result, this.electionContext());
  }

  /**
   * @param {ElectionResult | null} [result]
   * @this {ElectionManager}
   */
  isReferendumElection(result = null) {
    return modelIsReferendumElection(result, this.electionContext());
  }

  /**
   * @param {ElectionResult} [result]
   * @param {ResultRow[]} [rows]
   * @this {ElectionManager}
   */
  referendumStats(result = {}, rows = []) {
    return modelReferendumStats(result, rows);
  }

  /**
   * @param {ResultRow[]} [sourceRows]
   * @param {number | null} [validPoll]
   * @this {ElectionManager}
   */
  referendumOutcomeRows(sourceRows = [], validPoll = null) {
    return modelReferendumOutcomeRows(sourceRows, validPoll, this.usesMainRoiPartyPalette());
  }

  /**
   * @param {BundleResult} [result]
   * @returns {BundleResult | null}
   * @this {ElectionManager}
   */
  findPreviousSelectedResult(result = {}) {
    const rows = this.previousBundle?.results || NO_RESULTS;
    const peers = this.activeBundle?.results || NO_RESULTS;
    // Asked for every candidate of every table drawn: the rows are indexed once for each election open.
    let known = matchers.get(rows);
    if (known?.peers !== peers) matchers.set(rows, known = { peers, at: contestMatcher(rows, peers) });
    return rows[known.at(result)] || null;
  }

  /** @this {ElectionManager} */
  isLocalGovernmentElection() {
    return modelIsLocalGovernmentElection(this.electionContext());
  }

  /** @this {ElectionManager} */
  localBodyCount() {
    return Number(this.activeBundle?.localBodies?.length || this.activeEntry?.localBodies?.length || 0);
  }

  /**
   * @param {ElectionResult | null} [result]
   * @this {ElectionManager}
   */
  isForumResult(result = null) {
    return modelIsForumResult(result);
  }

  /**
   * @param {unknown} value
   * @this {ElectionManager}
   */
  formatNumberForPane(value) {
    return formatNumber(value);
  }

  /**
   * @param {unknown} value
   * @this {ElectionManager}
   */
  formatPercentForPane(value) {
    return formatPercent(value);
  }

  /**
   * @param {unknown} value
   * @this {ElectionManager}
   */
  formatSignedPercentForPane(value) {
    return formatSignedPercent(value);
  }

  // Change-since-last-election helpers delegate to packages/map/src/election/results-model.mjs (seam E1).
  /**
   * @template {PartyRow} R
   * @param {R[]} [rows]
   * @param {{ previousRows?: PartyRow[], previousResults?: ElectionResult[], mainLike?: boolean }} [options]
   * @this {ElectionManager}
   */
  withPartyDeltas(rows = [], options = {}) {
    return modelWithPartyDeltas(rows, options, this.electionContext());
  }

  /**
   * @param {ElectionResult} [result]
   * @this {ElectionManager}
   */
  candidateDeltasEligible(result = {}) {
    return modelCandidateDeltasEligible(result, this.electionContext());
  }

  /**
   * @param {ResultRow} [row]
   * @param {ElectionResult} [result]
   * @this {ElectionManager}
   */
  candidateDeltaAreaKey(row = {}, result = {}) {
    return modelCandidateDeltaAreaKey(row, result);
  }

  /**
   * @param {ResultRow} [row]
   * @param {ElectionResult} [result]
   * @this {ElectionManager}
   */
  candidateDeltaLookupKey(row = {}, result = {}) {
    return modelCandidateDeltaLookupKey(row, result);
  }

  /**
   * @param {ResultRow} [row]
   * @this {ElectionManager}
   */
  candidateFirstPrefValue(row = {}) {
    return modelCandidateFirstPrefValue(row);
  }

  /**
   * @param {ResultRow} [row]
   * @param {ElectionResult} [result]
   * @this {ElectionManager}
   */
  candidateFirstPrefPct(row = {}, result = {}) {
    return modelCandidateFirstPrefPct(row, result);
  }

  /**
   * @param {ResultRow} [row]
   * @param {ResultRow | null} [previous]
   * @param {ElectionResult} [result]
   * @param {ElectionResult} [previousResult]
   * @this {ElectionManager}
   */
  buildCandidateDelta(row = {}, previous = null, result = {}, previousResult = {}) {
    return modelBuildCandidateDelta(row, previous, result, previousResult);
  }

  /**
   * @param {CandidateRow} [candidate]
   * @param {BundleResult} [result]
   * @this {ElectionManager}
   */
  candidateDeltaForResultCandidate(candidate = {}, result = {}) {
    if (!this.candidateDeltasEligible(result)) return { previous: null, deltas: null };
    const previousResult = this.findPreviousSelectedResult(result);
    if (!previousResult) return { previous: null, deltas: null };
    /** @type {ResultRow} */
    const rowWithArea = {
      ...candidate,
      constituency: candidate['constituency'] || candidate['area'] || result?.constituency || result?.matchName || result?.['name'] || ''
    };
    const key = this.candidateDeltaLookupKey(rowWithArea, result);
    if (!key) return { previous: null, deltas: null };
    /** @type {ResultRow | null} */
    const explicitPrevious = candidate.previous && this.candidateDeltaLookupKey(candidate.previous, previousResult) === key
      ? candidate.previous
      : null;
    const previousRows = Array.isArray(previousResult.candidates) ? previousResult.candidates : [];
    const previous = explicitPrevious || previousRows.find((row) => this.candidateDeltaLookupKey(row, previousResult) === key) || null;
    return this.buildCandidateDelta(rowWithArea, previous, result, previousResult);
  }

  /**
   * @template {CandidateRow} R
   * @param {R[]} [rows]
   * @param {{ result?: ElectionResult, previousResults?: ElectionResult[], previousRows?: CandidateRow[], mainLike?: boolean }} [options]
   * @this {ElectionManager}
   */
  withCandidateDeltas(rows = [], options = {}) {
    return modelWithCandidateDeltas(rows, options, this.electionContext());
  }

  /**
   * @param {CouncilSummaryRow[]} [rows]
   * @this {ElectionManager}
   */
  withCouncilDeltas(rows = []) {
    return modelWithCouncilDeltas(rows, this.electionContext());
  }

  /**
   * @param {LocalPartyRow[]} [rows]
   * @param {{ previousResults?: ElectionResult[] }} [options]
   * @this {ElectionManager}
   */
  withLocalPartyDeltas(rows = [], options = {}) {
    return modelWithLocalPartyDeltas(rows, options, this.electionContext());
  }

  /**
   * @param {ElectionResult | null} [result]
   * @this {ElectionManager}
   */
  isCouncilAggregateResult(result = null) {
    return modelIsCouncilAggregateResult(result, this.electionContext());
  }

  /**
   * @param {unknown} councilName
   * @param {CouncilRow | null} [summaryRow]
   * @returns {BundleResult | null}
   * @this {ElectionManager}
   */
  buildCouncilAggregateResult(councilName, summaryRow = null) {
    const normalized = normalizeName(councilName);
    if (!normalized) return null;
    const memberResults = this.currentResults().filter((result) => normalizeName(result.localBody || '') === normalized);
    if (!memberResults.length) return null;
    const row = summaryRow || this.withCouncilDeltas(buildCouncilSummary(this.currentResults()))
      .find((item) => normalizeName(item.council) === normalized);
    const partyRows = buildPartySummary(memberResults);
    const leadingParty = row?.leadingParty || partyRows[0]?.party || '';
    const colour = this.mainPanePartyColour(leadingParty, row?.colour || partyRows[0]?.colour || '');
    // A council's results drawn as one contest.
    const poll = pollOfResults(memberResults);
    return /** @type {BundleResult} */ (/** @type {unknown} */ ({
      aggregateType: this.localBodyCount() > 1 ? 'council' : 'district',
      constituency: councilName,
      matchName: councilName,
      featureName: councilName,
      featureAliases: councilFeatureAliases(councilName),
      localBody: councilName,
      matched: true,
      memberResults,
      winnerParty: leadingParty,
      leadingParty,
      winnerName: leadingParty,
      leadingName: leadingParty,
      leadingColour: colour,
      colour,
      leadingPct: row?.share ?? partyRows[0]?.share ?? null,
      seatsWon: row?.seats ?? partyRows.reduce((sum, item) => sum + numberOrZero(item.seats), 0),
      seatsTotal: row?.seats ?? memberResults.reduce((sum, result) => sum + numberOrZero(result.seatsTotal ?? result.seatsWon), 0),
      validPoll: row?.validPoll ?? sumNumbers(memberResults, 'validPoll'),
      totalPoll: poll.totalPoll,
      electorate: poll.electorate,
      spoiled: poll.spoiled,
      turnoutPct: row?.turnoutPct ?? averageNumbers(memberResults, 'turnoutPct'),
      deas: row?.deas ?? memberResults.length,
      previous: row?.previous || null,
      deltas: row?.deltas || null
    }));
  }

  /**
   * @returns {BundleResult[]}
   * @this {ElectionManager}
   */
  buildCouncilAggregateResults() {
    // filter(Boolean) leaves only results.
    return /** @type {BundleResult[]} */ (this.withCouncilDeltas(buildCouncilSummary(this.currentResults()))
      .map((row) => this.buildCouncilAggregateResult(row.council, row))
      .filter(Boolean));
  }

  /**
   * @param {unknown} name
   * @this {ElectionManager}
   */
  findCouncilAggregateResultByName(name) {
    const normalized = normalizeName(name);
    if (!normalized) return null;
    return this.buildCouncilAggregateResults().find((result) => resultKeys(result).includes(normalized)) || null;
  }

  /**
   * @param {unknown} councilName
   * @this {ElectionManager}
   */
  previousResultsForCouncil(councilName) {
    return modelPreviousResultsForCouncil(councilName, this.electionContext());
  }
}
