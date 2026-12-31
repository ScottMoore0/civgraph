// Stage: one election's bundle (its results matched to features), written beside the manifest.
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import * as ElectionDomain from '@civgraph/core/election-domain.mjs';
import { withCompletePoll } from '@civgraph/core/election-poll.mjs';
import { fixText } from '../../lib/manifest-name-key.mjs';
import { canonicalElectionTitle, isPartyInternalBody } from '../../lib/election-names.mjs';
import { bracketedResultFile, seatTypeResultFile } from '../../lib/election-result-files.mjs';
import { applySubPanels } from '../../lib/candidate-sub-panels.mjs';
import { markSharedFeatureNames } from '@civgraph/map/election/area-join.mjs';
import { petitionNote } from '@civgraph/core/election-petitions.mjs';
import { contestBallotPapers } from '@civgraph/core/ballot-paper-statistics.mjs';
import { electorateNote } from '@civgraph/core/electorate-notes.mjs';
import { ELECTION_TYPES, ROOT, ELECTION_ROOT } from './context.mjs';
import { resultsInPapers } from './paper-values.mjs';
import { normalizeName, slugify, parseNumber, unique, readJson, slash } from './records.mjs';
import { nameKeys } from './name-keys.mjs';
import { listedAreaAnchor, matchEntryForConstituency, matchFeaturesForResult, normalizeFeatureMatch, buildFeatureMatchFields, buildFeatureLookup, firstFeature } from './feature-matching.mjs';
import { loadOrBuildAnchorIndex, findAnchorForMatch, isSyntheticNonGeographicResult, syntheticNonGeographicMatch } from './anchors.mjs';
import { roundCompleteness, electionSourceAliasFile, applyNiLocalValidPollCorrection, applyWalkerCorrections, rawForTotals, stampCandidateParties, applyPartyLabelInterpretations, fillReplacedImport, applySourceCheckedFixes, PETITIONS_BY_CONTEST, BALLOT_PAPERS_BY_ELECTION, ELECTORATE_NOTES, applyBallotDescriptions, applyBallotNames, applyDeclarationSheetWording, applyOrderOfElection, applyPrintedNames, subPanels, repairShiftedUnopposedRows } from './corrections.mjs';
import { enrichDailResultWithOfficialData, enrichDailResultWithWikipediaCounts } from './dail.mjs';
import { attachOfficialPersonIds, applyLifespanEvidence } from './persons.mjs';
import { classifyElection, classifyElectionResult, markUnopposedReturns, contestNotes, formatElectionSubtitle, modeAvailable, electionKey } from './classify.mjs';
/** @typedef {import('./types.mjs').ContestResult} ContestResult */
/** @typedef {import('./types.mjs').BundleResult} BundleResult */
/** @typedef {import('./types.mjs').ElectionEntry} ElectionEntry */
/** @typedef {import('./types.mjs').MapLayer} MapLayer */
/** @typedef {import('./types.mjs').FeatureIndex} FeatureIndex */
/** @typedef {import('./types.mjs').Geography} Geography */
/** @typedef {import('./types.mjs').FeatureMatch} FeatureMatch */

const STYLE_MODES = ['winner', 'leadingParty', 'voteShare', 'turnout', 'majority', 'seats', 'quota'];

/**
 * @param {ElectionEntry} entry
 * @param {Geography} geography
 * @param {MapLayer | null | undefined} layer
 * @param {FeatureIndex | null} featureIndex
 * @param {string | null} [previousKey]
 * @param {{ councilGeography?: Geography | null, councilLayer?: MapLayer | null | undefined }} [options]
 */
export async function buildElectionBundle(entry, geography, layer, featureIndex, previousKey = null, options = {}) {
  const key = electionKey(entry);
  const publicDisplayTitle = entry.displayTitle || canonicalElectionTitle({ ...entry, key });
  const electionMetadata = classifyElection(entry);
  const featureLookup = buildFeatureLookup(featureIndex, geography?.sourceMapId, geography);
  const dateDir = path.join(ELECTION_ROOT, entry.bodySlug, entry.date);
  const dirExists = existsSync(dateDir);
  const singleFeature = geography?.singleConstituency ? firstFeature(featureIndex) : null;
  const anchorIndex = layer ? await loadOrBuildAnchorIndex(layer, featureIndex) : null;
  /** @type {BundleResult[]} */
  const results = [];
  /** @type {import('@civgraph/core/election-domain.mjs').RawResultEntry[]} */
  const rawEntries = [];
  /** @type {Array<string | undefined>} */
  const unmatched = [];
  const syntheticAnchorState = { count: 0 };

  for (const constituency of entry.constituencies || []) {
    const resultPath = electionSourceAliasFile(key, constituency, dateDir) || findResultFile(dateDir, constituency);
    const rawResult = resultPath ? ElectionDomain.withNamesakeIds(fillReplacedImport(resultPath, readJson(resultPath))) : null;
    const officialRawResult = enrichDailResultWithOfficialData(entry, rawResult, constituency);
    const wikiEnrichedRawResult = enrichDailResultWithWikipediaCounts(entry, resultPath, officialRawResult, constituency);
    const enrichedRawResult = applyPrintedNames(entry, resultPath, applyDeclarationSheetWording(resultPath, applyPartyLabelInterpretations(resultPath, applyBallotNames(resultPath, applyBallotDescriptions(resultPath, applySubPanels(subPanels, resultPath && slash(path.relative(ROOT, resultPath)), applySourceCheckedFixes(resultPath, applyWalkerCorrections(resultPath,
      repairShiftedUnopposedRows(applyNiLocalValidPollCorrection(key, constituency, wikiEnrichedRawResult)))), (name) => normalizeName(name)))))));
    const result = ElectionDomain.summarizeResult(applyOrderOfElection(resultPath, enrichedRawResult), constituency);
    if (officialRawResult) rawEntries.push({ constituency, name: result.constituency, raw: rawForTotals(resultPath, officialRawResult, wikiEnrichedRawResult) });
    // A cause supplied by an overlay (Wikipedia's by-election lists) counts as the file's own.
    const notes = contestNotes(rawResult ? {
      ...rawResult,
      cause: rawResult.cause || enrichedRawResult?.cause,
      electorateSource: rawResult.electorateSource || enrichedRawResult?.electorateSource,
      correctionNote: enrichedRawResult?.correctionNote,
      sourceNote: enrichedRawResult?.sourceNote,
      countSourceNote: enrichedRawResult?.countSourceNote,
      dateNote: enrichedRawResult?.dateNote,
      pollDateKind: rawResult.pollDateKind || enrichedRawResult?.pollDateKind,
      Constituency: rawResult.Constituency?.countInfo?.['Total_Electorate'] ? rawResult.Constituency : (enrichedRawResult?.Constituency || rawResult.Constituency),
    } : rawResult);
    // A petition's outcome, as dated facts: the entries for this contest file, and their line.
    const petitions = resultPath ? PETITIONS_BY_CONTEST.get(slash(path.relative(ELECTION_ROOT, resultPath))) || [] : [];
    const petitionLine = petitionNote(petitions);
    if (petitionLine) notes.push(petitionLine);
    // The electorates of 1833-49 count people who had died or gone: said on each contest that has one.
    const rollNote = electorateNote(ELECTORATE_NOTES, { bodySlug: entry.bodySlug, date: entry.date, constituency: result.constituency || constituency, electorate: result.electorate }, (n) => n.toLocaleString('en-GB'));
    if (rollNote) notes.push(rollNote);
    if (petitions.length) result['petitions'] = petitions.map(({ contest: _contest, ...fact }) => fact);
    if (notes.length) result['contestNotes'] = notes;
    // A contest checked against its official results (packages/core/src/official-check.mjs): the table that replaces its correction note.
    if (enrichedRawResult?.officialCheck) result['officialCheck'] = enrichedRawResult.officialCheck;
    // What its sources give beside the figures shown (packages/core/src/also-given.mjs), a row each.
    if (rawResult?.alsoGiven?.length) result['alsoGiven'] = rawResult.alsoGiven;
    // A contest file whose source printed only the members elected says so (losersNotPrinted: true);
    // the Elections app notes it on that contest (site/apps/elections/lib/limits.js).
    if (rawResult?.['losersNotPrinted'] === true) result['losersNotPrinted'] = true;
    // The contest's rejected ballot papers by reason and its postal and proxy votes, where held.
    const ballotPapers = contestBallotPapers(BALLOT_PAPERS_BY_ELECTION.get(key), result.constituency || constituency);
    if (ballotPapers) result['ballotPapers'] = ballotPapers;
    applyLifespanEvidence(entry, result);
    attachOfficialPersonIds(key, result, constituency);
    const resultMetadata = classifyElectionResult(entry, result, electionMetadata);
    // An unopposed return polled nothing: drop the placeholder vote some records carry, so
    // the pane says "Unopposed" rather than "1".
    if (resultMetadata.contestStatus === 'uncontested' && Array.isArray(result.candidates)) {
      result.candidates = result.candidates.map((candidate) => (parseNumber(candidate?.firstPrefs) === 1 ? { ...candidate, firstPrefs: 0 } : candidate));
    }
    markUnopposedReturns(result, resultMetadata);
    // A contest renamed by a source-checked fix ("lg85-NaM-Crotlieve" -> "Crotlieve") is still
    // listed in the elections index under its import name: look its council up by that too.
    const matchEntry = matchEntryForConstituency(entry, result.constituency || constituency, constituency);
    const localBody = entry.bodyGroup === 'local-government' ? matchEntry.body : null;
    if (localBody && Array.isArray(result.candidates)) {
      result.candidates = result.candidates.map((candidate) => ({
        ...candidate,
        localBody,
        district: localBody,
        dea: result.constituency || constituency
      }));
    }
    const matchSet = matchFeaturesForResult(featureLookup, entry, geography, result, matchEntry, singleFeature);
    const match = matchSet[0] || null;
    const syntheticRegion = !match && isSyntheticNonGeographicResult(entry, result.constituency || constituency)
      ? syntheticNonGeographicMatch(anchorIndex, layer, result.constituency || constituency, syntheticAnchorState)
      : null;
    if (!match && !syntheticRegion && !geography?.singleConstituency) unmatched.push(result.constituency || constituency);
    // A synthetic region always makes a match, and filter(Boolean) dropped the nulls.
    const featureMatches = /** @type {FeatureMatch[]} */ (syntheticRegion
      ? [normalizeFeatureMatch(syntheticRegion)]
      : matchSet.map(normalizeFeatureMatch).filter(Boolean));
    const featureMatchFields = buildFeatureMatchFields(featureMatches, match, syntheticRegion);
    results.push({
      ...result,
      ...resultMetadata,
      localBody,
      sourceFile: resultPath ? slash(path.relative(ROOT, resultPath)) : null,
      featureId: match?.id ?? syntheticRegion?.id ?? null,
      featureName: match?.name ?? syntheticRegion?.name ?? null,
      featureAliases: featureMatchFields.featureAliases,
      ...featureMatchFields.extra,
      matchName: match?.name ?? syntheticRegion?.name ?? null,
      anchor: syntheticRegion?.anchor || listedAreaAnchor(geography, result.constituency, match) || (anchorIndex ? findAnchorForMatch(anchorIndex, match, result) : null),
      syntheticRegion: syntheticRegion?.syntheticRegion || null,
      ...(syntheticRegion?.syntheticNonGeographic ? { syntheticNonGeographic: true } : {}),
      matched: Boolean(match || syntheticRegion)
    });
  }

  if (entry.constituencies.length === 0 && dirExists) {
    for (const file of readdirSync(dateDir).filter((name) => name.endsWith('.json') && name !== '_index.json')) {
      const resultPath = path.join(dateDir, file);
      const rawResult = ElectionDomain.withNamesakeIds(fillReplacedImport(resultPath, readJson(resultPath)));
      const constituency = file.replace(/\.json$/, '');
      const officialRawResult = enrichDailResultWithOfficialData(entry, rawResult, constituency);
      const wikiEnrichedRawResult = enrichDailResultWithWikipediaCounts(entry, resultPath, officialRawResult, constituency);
      const enrichedRawResult = applyPrintedNames(entry, resultPath, applyDeclarationSheetWording(resultPath, applyPartyLabelInterpretations(resultPath, applyBallotNames(resultPath, applyBallotDescriptions(resultPath, applySubPanels(subPanels, resultPath && slash(path.relative(ROOT, resultPath)), applySourceCheckedFixes(resultPath, applyWalkerCorrections(resultPath,
        repairShiftedUnopposedRows(applyNiLocalValidPollCorrection(key, constituency, wikiEnrichedRawResult)))), (name) => normalizeName(name)))))));
      const result = ElectionDomain.summarizeResult(applyOrderOfElection(resultPath, enrichedRawResult), constituency);
      rawEntries.push({ constituency, name: result.constituency, raw: rawForTotals(resultPath, officialRawResult, wikiEnrichedRawResult) });
      applyLifespanEvidence(entry, result);
      attachOfficialPersonIds(key, result, constituency);
      const resultMetadata = classifyElectionResult(entry, result, electionMetadata);
      markUnopposedReturns(result, resultMetadata);
      const matchEntry = matchEntryForConstituency(entry, result.constituency);
      const localBody = entry.bodyGroup === 'local-government' ? matchEntry.body : null;
      if (localBody && Array.isArray(result.candidates)) {
        result.candidates = result.candidates.map((candidate) => ({
          ...candidate,
          localBody,
          district: localBody,
          dea: result.constituency || constituency
        }));
      }
      const matchSet = matchFeaturesForResult(featureLookup, entry, geography, result, matchEntry, singleFeature);
      const match = matchSet[0] || null;
      const syntheticRegion = !match && isSyntheticNonGeographicResult(entry, result.constituency)
        ? syntheticNonGeographicMatch(anchorIndex, layer, result.constituency, syntheticAnchorState)
        : null;
      if (!match && !syntheticRegion && !geography?.singleConstituency) unmatched.push(result.constituency);
      // A synthetic region always makes a match, and filter(Boolean) dropped the nulls.
      const featureMatches = /** @type {FeatureMatch[]} */ (syntheticRegion
        ? [normalizeFeatureMatch(syntheticRegion)]
        : matchSet.map(normalizeFeatureMatch).filter(Boolean));
      const featureMatchFields = buildFeatureMatchFields(featureMatches, match, syntheticRegion);
      results.push({
        ...result,
        ...resultMetadata,
        localBody,
        sourceFile: slash(path.relative(ROOT, resultPath)),
        featureId: match?.id ?? syntheticRegion?.id ?? null,
        featureName: match?.name ?? syntheticRegion?.name ?? null,
        featureAliases: featureMatchFields.featureAliases,
        ...featureMatchFields.extra,
        matchName: match?.name ?? syntheticRegion?.name ?? null,
        anchor: syntheticRegion?.anchor || listedAreaAnchor(geography, result.constituency, match) || (anchorIndex ? findAnchorForMatch(anchorIndex, match, result) : null),
        syntheticRegion: syntheticRegion?.syntheticRegion || null,
        ...(syntheticRegion?.syntheticNonGeographic ? { syntheticNonGeographic: true } : {}),
        matched: Boolean(match || syntheticRegion)
      });
    }
  }

  // A result whose area's label another area of the map shares (Victoria in Belfast and in
  // Newtownards) is joined to its area by id on the map, not by that label (area-join.mjs).
  const sharedNames = markSharedFeatureNames(results, featureIndex?.items);
  if (sharedNames) console.warn(`[test2 elections] ${key}: ${sharedNames} result(s) share their area's label with another area of ${geography?.sourceMapId}; joined by feature id`);

  // An election in which every return was unopposed (a president elected unopposed, or an
  // unopposed by-election) is itself uncontested.
  if (results.length && results.every((result) => result['contestStatus'] === 'uncontested')) {
    electionMetadata.contestStatus = 'uncontested';
    electionMetadata.candidateRowsExpected = false;
  }
  const matchedCount = results.filter((result) => result.matched).length;
  const unmatchedCount = results.length - matchedCount;
  const availableStyleModes = STYLE_MODES.filter((mode) => modeAvailable(mode, results));
  const year = Number(String(entry.date).slice(0, 4));
  const previousDate = previousKey ? previousKey.split('__').pop()?.replace(/-/g, '-') : null;
  const mainLikePartySummary = ElectionDomain.buildMainLikePartySummaryFromRawResults(rawEntries);
  const mainLikeCandidateSummary = ElectionDomain.buildMainLikeCandidateSummaryFromRawResults(rawEntries);
  // Summary rows now carry source person ids as well, so the same lifespan evidence has to
  // apply to them: otherwise the 2024 Laois candidate filed under Austin Stack's id would be
  // detached in the results and quietly re-attached through the summary.
  applyLifespanEvidence(entry, { candidates: mainLikeCandidateSummary.rows });
  stampCandidateParties(results, entry);
  stampCandidateParties([{ candidates: mainLikeCandidateSummary.rows }], entry);
  // A party's own ballots have no party summary: every candidate is of one party, and adding up
  // the ballots of an exhaustive ballot would count one vote several times. Every other body,
  // the Dáil included, is summed from the corrected results: the Dáil's table was summed from the
  // raw scraper rows, before the source-checked fixes and the de-duplication, and gave September
  // 1927 161 seats for a 153-seat Dáil (Elections review of 28 Nov 2026, A1).
  // A weighted paper (a Seanad panel's) counts once, and no party share where the election's
  // contests have different electorates (paper-values.mjs).
  const inPapers = resultsInPapers(/** @type {ContestResult[]} */ (results), entry.bodySlug, ELECTION_TYPES);
  // Neither reads localBody, the one field whose type differs (null outside the councils).
  const summed = isPartyInternalBody(entry) ? [] : ElectionDomain.buildPartySummary(inPapers?.results ?? /** @type {ContestResult[]} */ (results));
  const partySummary = inPapers?.mixed ? summed.map((row) => ({ ...row, share: null })) : summed;
  // An election's poll figures too, by the app's turnout rule (a referendum's and a party's own
  // ballot's totals are the source's).
  const pollTotals = electionMetadata.contestType === 'election' && !isPartyInternalBody(entry)
    ? withCompletePoll(mainLikePartySummary.totals, /** @type {Array<Record<string, unknown>>} */ (/** @type {unknown} */ (results)))
    : mainLikePartySummary.totals;
  const entityIndex = ElectionDomain.buildEntityIndex(/** @type {ContestResult[]} */ (results));
  return {
    schemaVersion: 1,
    key,
    body: entry.body,
    bodySlug: entry.bodySlug,
    bodyGroup: entry.bodyGroup,
    ...(entry.bodyType ? { bodyType: entry.bodyType, partyId: entry.partyId } : {}),
    // Only the Republic's local elections carry these, so no other bundle changes.
    ...(entry.bodySlug === 'ireland-local' ? { areaLabel: 'LEA', totalAreas: entry.totalAreas || null } : {}),
    displayTitle: publicDisplayTitle,
    ...electionMetadata,
    localBodies: entry.bodies || null,
    localBodyByConstituency: entry.localBodyByConstituency || null,
    date: entry.date,
    year,
    sourceMapId: geography?.sourceMapId || null,
    layerId: layer?.id || null,
    labelProperty: layer?.labelProperty || null,
    councilSourceMapId: options.councilGeography?.sourceMapId || null,
    councilLayerId: options.councilLayer?.id || null,
    councilLabelProperty: options.councilLayer?.labelProperty || null,
    councilGeometryType: options.councilLayer?.geometryType || null,
    geometryType: layer?.geometryType || null,
    anchorUrl: anchorIndex?.url || null,
    previousKey,
    previousDate,
    loadable: Boolean(layer && geography?.sourceMapId && results.length > 0 && matchedCount > 0),
    displaySubtitle: formatElectionSubtitle(entry, results, unmatchedCount, Boolean(layer && geography?.sourceMapId)),
    ...(roundCompleteness[key]?.text ? { completenessNote: roundCompleteness[key].text } : {}),
    displayProvider: entry.displayProvider || (entry.bodyGroup === 'local-government' ? `Local government: ${entry.body}` : entry.body),
    constituencies: entry.constituencies,
    isByElection: electionMetadata.kind === 'by-election',
    totalConstituencies: results.length,
    matchedCount,
    unmatchedCount,
    unmatchedConstituencies: unique(unmatched),
    availableStyleModes,
    partySummary,
    // The map pane's overall table reads this: the corrected table, as every other view has it.
    mainLikePartySummary: isPartyInternalBody(entry) ? mainLikePartySummary.rows : partySummary,
    // The panels' electors vote in all five, so their polls and electorates are not added up.
    mainLikeTotals: inPapers ? { ...pollTotals, validPoll: inPapers.validPoll, totalPoll: null, totalElectorate: null } : pollTotals,
    mainLikeCandidateSummary: mainLikeCandidateSummary.rows,
    mainLikeCandidateTotals: mainLikeCandidateSummary.totals,
    entityIndex,
    results: results.sort((a, b) => String(a.constituency).localeCompare(String(b.constituency)))
  };
}

/**
 * @param {string} dateDir
 * @param {string} constituency
 * @returns {string | null}
 */
function findResultFile(dateDir, constituency) {
  if (!existsSync(dateDir)) return null;
  // A bracket the file name spells out first ("East Central Ward (Alderman)"): the
  // bracket-dropped file beside it can be the same ward's councillor list (bracketedResultFile).
  const bracketed = bracketedResultFile(dateDir, fixText(constituency));
  if (bracketed) return bracketed;
  const direct = path.join(dateDir, `${slugify(constituency)}.json`);
  if (existsSync(direct)) return direct;
  // "Portadown (councillors)", "Lurgan (aldermen)": the list filed under its seat type. Without
  // this the 23 Lurgan and Portadown results of 1947-67 were built with no candidates.
  const bySeatType = seatTypeResultFile(dateDir, constituency);
  if (bySeatType) return bySeatType;
  // Two more spellings of the file name before any fuzzy match. With the bracket kept:
  // normalizeName drops "(Roscommon)", so both Athlones and all three "County Cork (...
  // Division)" counting areas looked for one file that does not exist. And with accented
  // letters dropped rather than decomposed, as the importer that wrote dn-laoghaire.json did.
  const plain = (/** @type {string} */ s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  for (const name of [
    fixText(constituency).normalize('NFKD').replace(/[̀-ͯ]/g, ''),
    fixText(constituency).replace(/[^\x00-\x7f]/g, '')
  ]) {
    const candidate = path.join(dateDir, `${plain(name)}.json`);
    if (existsSync(candidate)) return candidate;
  }
  const files = readdirSync(dateDir).filter((name) => name.endsWith('.json') && name !== '_index.json');
  const target = normalizeName(constituency);
  for (const file of files) {
    const base = file.replace(/\.json$/, '');
    if (normalizeName(base) === target || nameKeys(base).includes(target)) return path.join(dateDir, file);
  }
  // "King's County" is filed as king-s-county.json (the apostrophe became a hyphen) but
  // slugifies to kings-county: without this every King's and Queen's County contest built
  // with no candidates. Compared with spaces and hyphens ignored, as a last resort.
  const squashed = target.replace(/[\s-]+/g, '');
  for (const file of files) {
    if (normalizeName(file.replace(/\.json$/, '')).replace(/[\s-]+/g, '') === squashed) return path.join(dateDir, file);
  }
  return null;
}
