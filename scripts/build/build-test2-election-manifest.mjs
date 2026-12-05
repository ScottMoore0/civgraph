#!/usr/bin/env node
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { ELECTION_BUNDLE_DIR, ELECTION_REPORT } from '@civgraph/loader/paths.mjs';
import { electionBody } from '@civgraph/registries/election-bodies.mjs';
import { areaResultsFirst, areaResultsSubtitle } from '@civgraph/core/area-results.mjs';
import { ROOT, OUT_ANCHOR_DIR, OUT_MANIFEST, ELECTION_BODIES } from './election-manifest/context.mjs';
import { readJson, writeJson } from './election-manifest/records.mjs';
import { buildLayerLookup, featureIndexForLayer, loadFeatureIndexes } from './election-manifest/feature-indexes.mjs';
import { resultsOnlyElection, electionKey, compareElectionEntries } from './election-manifest/classify.mjs';
import { resolveElectionGeography, buildReferendumGeographyModes, buildAreaResultsGeographyModes, resolveLocalGovernmentCouncilGeography } from './election-manifest/geography.mjs';
import { assertFeatureIndexesPresent } from './election-manifest/feature-index-check.mjs';
import { buildUniqueElectionEntries, preserveExistingSummaryUrls, buildPreviousElectionKeyLookup } from './election-manifest/entries.mjs';
import { buildElectionBundle } from './election-manifest/bundle.mjs';
import { buildUnmatchedDetails, summarizeResiduals, summarizeClosure } from './election-manifest/report.mjs';
/** @typedef {import('./election-manifest/types.mjs').ElectionIndex} ElectionIndex */
/** @typedef {import('./election-manifest/types.mjs').MapLayer} MapLayer */
/** @typedef {import('./election-manifest/types.mjs').ElectionBundle} ElectionBundle */

const ELECTION_INDEX = path.join(ROOT, 'data/elections-source', 'data', 'elections_index.json');
const MAP_METADATA = path.join(ROOT, 'render', 'metadata', 'maps-test.json');
const OUT_DIR = ELECTION_BUNDLE_DIR;
const OUT_REPORT = ELECTION_REPORT;



async function main() {
  /** @type {ElectionIndex} */
  const electionIndex = readJson(ELECTION_INDEX);
  /** @type {{ layers?: MapLayer[] }} */
  const mapMetadata = readJson(MAP_METADATA);
  const layers = Array.isArray(mapMetadata.layers) ? mapMetadata.layers : [];
  const layerBySource = buildLayerLookup(layers);
  const featureIndexes = loadFeatureIndexes(layers);
  const entries = buildUniqueElectionEntries(electionIndex);

  // Before the wipe, not after. Refusing to build is only an improvement if the previous
  // good output survives the refusal; checking after rmSync would delete every bundle and
  // then decline to replace them, which is worse than the silent corruption it guards
  // against. I made exactly that mistake in the first version of this check.
  const withheld = assertFeatureIndexesPresent(entries, layerBySource, featureIndexes);
  const buildable = withheld.size ? entries.filter((entry) => !withheld.has(electionKey(entry))) : entries;
  // Chained over the BUILDABLE set, not every entry. A withheld election must not
  // become some later election's `previous`: the trend would point at a bundle that
  // was never written, and the comparison would silently come back empty.
  const previousKeyByKey = buildPreviousElectionKeyLookup(buildable);

  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(OUT_ANCHOR_DIR, { recursive: true });

  const manifestEntries = [];
  const reportEntries = [];
  let totalMatched = 0;
  let totalUnmatched = 0;

  for (const entry of buildable) {
    const geography = resolveElectionGeography(entry);
    const councilGeography = resolveLocalGovernmentCouncilGeography(entry);
    const layer = geography?.sourceMapId ? layerBySource.get(geography.sourceMapId) : null;
    const councilLayer = councilGeography?.sourceMapId ? layerBySource.get(councilGeography.sourceMapId) : null;
    const featureIndex = featureIndexForLayer(featureIndexes, layer);
    /** @type {ElectionBundle} */
    const bundle = await buildElectionBundle(entry, geography, layer, featureIndex, previousKeyByKey.get(electionKey(entry)) || null, {
      councilGeography,
      councilLayer
    });
    const builtModes = await buildReferendumGeographyModes(entry, bundle, layerBySource, featureIndexes)
      || await buildAreaResultsGeographyModes(entry, bundle, layerBySource, featureIndexes);
    // A national contest counted by area (a presidential election by Dáil constituency) opens on
    // its areas: their mode comes first (the default geography), the manifest entry names their
    // map (the one the election opens on, its thumbnail in the catalogue) and the subtitle counts
    // them ("43 constituencies", not "1 constituencies"). The bundle keeps the national result's
    // own map, which its results and the records tables are keyed by.
    const geographyModes = builtModes ? areaResultsFirst(builtModes) : null;
    /** @type {{ sourceMapId?: string, layerId?: string, labelProperty?: string, stylingModes?: string[] } | null} */
    const areaMode = /** @type {{ sourceMapId?: string, layerId?: string, labelProperty?: string, stylingModes?: string[] } | undefined} */ (geographyModes?.find((mode) => mode['dataKind'] === 'area-results')) || null;
    if (geographyModes) bundle.geographyModes = geographyModes;
    const areaResults = electionBody(ELECTION_BODIES, entry.bodySlug)?.areaResults;
    const areaSubtitle = areaResultsSubtitle(geographyModes, areaResults?.units, areaResults?.unit);
    if (areaSubtitle) bundle.displaySubtitle = areaSubtitle;
    const bundlePath = path.join(OUT_DIR, `${bundle.key}.json`);
    writeJson(bundlePath, bundle);

    totalMatched += bundle.matchedCount;
    totalUnmatched += bundle.unmatchedCount;
    const manifestEntry = {
      key: bundle.key,
      body: bundle.body,
      date: bundle.date,
      bodySlug: bundle.bodySlug,
      bodyGroup: bundle.bodyGroup,
      ...(bundle.bodyType ? { bodyType: bundle.bodyType, partyId: bundle.partyId } : {}),
      displayTitle: bundle.displayTitle,
      displaySubtitle: bundle.displaySubtitle,
      displayProvider: bundle.displayProvider,
      contestType: bundle.contestType,
      kind: bundle.kind,
      votingSystem: bundle.votingSystem,
      contestStatus: bundle.contestStatus,
      candidateRowsExpected: bundle.candidateRowsExpected,
      transferDataExpected: bundle.transferDataExpected,
      votesPerElector: bundle.votesPerElector,
      localBodies: bundle.localBodies,
      constituencies: bundle.constituencies,
      isByElection: bundle.isByElection,
      sourceMapId: areaMode?.sourceMapId || bundle.sourceMapId,
      layerId: areaMode?.layerId || bundle.layerId,
      labelProperty: areaMode?.labelProperty || bundle.labelProperty,
      councilSourceMapId: bundle.councilSourceMapId,
      councilLayerId: bundle.councilLayerId,
      councilLabelProperty: bundle.councilLabelProperty,
      loadable: bundle.loadable,
      // An RoI local election with results but no boundary layer for its year (1991-2004:
      // the LEA maps are not yet obtained). Not loadable -- nothing to draw -- but not a
      // placeholder either: the catalogue lists it and the election pane shows its results
      // with no map layer.
      resultsOnly: resultsOnlyElection(bundle),
      placeholder: !bundle.loadable && !resultsOnlyElection(bundle),
      matchedCount: bundle.matchedCount,
      unmatchedCount: bundle.unmatchedCount,
      totalConstituencies: bundle.totalConstituencies,
      unmatchedConstituencySample: bundle.unmatchedConstituencies.slice(0, 30),
      unmatchedConstituencySampleLimit: 30,
      unmatchedConstituencies: bundle.unmatchedConstituencies.length <= 30 ? bundle.unmatchedConstituencies : undefined,
      resultUrl: `/render/metadata/elections-test2/${bundle.key}.json`,
      anchorUrl: bundle.anchorUrl,
      previousKey: bundle.previousKey,
      previousDate: bundle.previousDate,
      stylingModes: areaMode?.stylingModes || bundle.availableStyleModes,
      geographyModes: geographyModes
        ? geographyModes.map(({ results, mainLikeTotals, ...meta }) => meta)
        : undefined
    };
    manifestEntries.push(manifestEntry);
    if (!bundle.loadable || bundle.unmatchedCount > 0) {
      const unmatchedDetails = buildUnmatchedDetails(bundle);
      reportEntries.push({
        key: bundle.key,
        body: bundle.body,
        date: bundle.date,
        bodyGroup: bundle.bodyGroup,
        sourceMapId: bundle.sourceMapId,
        layerId: bundle.layerId,
        loadable: bundle.loadable,
        matchedCount: bundle.matchedCount,
        unmatchedCount: bundle.unmatchedCount,
        unmatchedConstituencies: bundle.unmatchedConstituencies,
        unmatchedDetails,
        residualSummary: summarizeResiduals(unmatchedDetails)
      });
    }
  }

  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    source: 'data/elections-source/data/elections',
    totals: {
      elections: manifestEntries.length,
      loadable: manifestEntries.filter((entry) => entry.loadable).length,
      placeholders: manifestEntries.filter((entry) => entry.placeholder).length,
      matchedConstituencies: totalMatched,
      unmatchedConstituencies: totalUnmatched
    },
    elections: preserveExistingSummaryUrls(manifestEntries).sort(compareElectionEntries)
  };

  const report = {
    schemaVersion: 1,
    generatedAt: manifest.generatedAt,
    totals: manifest.totals,
    unmatchedElections: reportEntries.length,
    residualSummary: summarizeResiduals(reportEntries.flatMap((entry) => entry.unmatchedDetails || [])),
    closureSummary: summarizeClosure(reportEntries.flatMap((entry) => entry.unmatchedDetails || [])),
    entries: reportEntries.sort(compareElectionEntries)
  };

  writeJson(OUT_MANIFEST, manifest);
  writeJson(OUT_REPORT, report);

  console.log('Test2 election manifest');
  console.log(`- elections: ${manifest.totals.elections}`);
  console.log(`- loadable: ${manifest.totals.loadable}`);
  console.log(`- placeholders: ${manifest.totals.placeholders}`);
  console.log(`- matched constituencies: ${manifest.totals.matchedConstituencies}`);
  console.log(`- unmatched constituencies: ${manifest.totals.unmatchedConstituencies}`);
  console.log(`- report: ${path.relative(ROOT, OUT_REPORT)}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
