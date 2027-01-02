#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { ELECTION_BUNDLE_DIR, ELECTION_REPORT, ELECTION_SUMMARY_DIR } from '@civgraph/loader/paths.mjs';
import { carry, declareKeyed, declareOutput, declareRoot, inUnit, mayKeep, readUnitCache, unitPlan, writeUnitCache } from '@civgraph/loader/units.mjs';
import { electionBody } from '@civgraph/registries/election-bodies.mjs';
import { areaResultsFirst, areaResultsSubtitle } from '@civgraph/core/area-results.mjs';
import { writeNewGeneratedJson } from '../lib/stable-generated-json.mjs';
import { ROOT, OUT_ANCHOR_DIR, OUT_MANIFEST, ELECTION_BODIES, ELECTION_ROOT } from './election-manifest/context.mjs';
import { readJson, writeJson } from './election-manifest/records.mjs';
import { buildLayerLookup, featureIndexForLayer, loadFeatureIndexes } from './election-manifest/feature-indexes.mjs';
import { resultsOnlyElection, electionKey, compareElectionEntries } from './election-manifest/classify.mjs';
import { resolveElectionGeography, buildReferendumGeographyModes, buildAreaResultsGeographyModes, resolveLocalGovernmentCouncilGeography } from './election-manifest/geography.mjs';
import { exportAnchorCache, loadOrBuildAnchorIndex, seedAnchorCache } from './election-manifest/anchors.mjs';
import { assertFeatureIndexesPresent } from './election-manifest/feature-index-check.mjs';
import { buildUniqueElectionEntries, preserveExistingSummaryUrls, buildPreviousElectionKeyLookup } from './election-manifest/entries.mjs';
import { buildElectionBundle } from './election-manifest/bundle.mjs';
import { buildUnmatchedDetails, summarizeResiduals, summarizeClosure } from './election-manifest/report.mjs';
/** @typedef {import('./election-manifest/types.mjs').ElectionIndex} ElectionIndex */
/** @typedef {import('./election-manifest/types.mjs').MapLayer} MapLayer */
/** @typedef {import('./election-manifest/types.mjs').ElectionBundle} ElectionBundle */
/** @typedef {import('./election-manifest/types.mjs').ElectionEntry} ElectionEntry */
/** @typedef {import('./election-manifest/types.mjs').FeatureIndex} FeatureIndex */
/**
 * One election as the manifest takes it: what the bundle gave the manifest and the report, and the
 * digest of the arguments it was built from (the unit cache, @civgraph/loader/units.mjs).
 * @typedef {{ key: string, summaryUrl?: string, loadable?: boolean, placeholder?: boolean, bodySlug?: string | null, date?: string } & Record<string, unknown>} UnitManifestEntry
 * @typedef {{ key: string, unmatchedDetails?: Array<{ code?: string, parityStatus?: string }>, bodySlug?: string | null, date?: string } & Record<string, unknown>} UnitReportEntry
 * @typedef {{ args: string, matched: number, unmatched: number, manifestEntry: UnitManifestEntry, reportEntry: UnitReportEntry | null }} ElectionUnit
 */

const ELECTION_INDEX = path.join(ROOT, 'data/elections-source', 'data', 'elections_index.json');
const MAP_METADATA = path.join(ROOT, 'render', 'metadata', 'maps-test.json');
const OUT_DIR = ELECTION_BUNDLE_DIR;
const OUT_REPORT = ELECTION_REPORT;
/** The unit cache's name (units.mjs); build-test2-election-summaries.mjs and the stamps read its rebuilt list. */
const UNIT_CACHE = 'elections-manifest';

/**
 * Build one election's bundle and write it; what the manifest and the report take from it.
 * @param {ElectionEntry} entry
 * @param {string | null} previousKey
 * @param {string} args
 * @param {{ layerBySource: Map<string, MapLayer>, featureIndexes: Map<string, FeatureIndex>, freshDir?: boolean }} shared
 * @returns {Promise<ElectionUnit>}
 */
async function buildUnit(entry, previousKey, args, { layerBySource, featureIndexes, freshDir = false }) {
  const geography = resolveElectionGeography(entry);
  const councilGeography = resolveLocalGovernmentCouncilGeography(entry);
  const layer = geography?.sourceMapId ? layerBySource.get(geography.sourceMapId) : null;
  const councilLayer = councilGeography?.sourceMapId ? layerBySource.get(councilGeography.sourceMapId) : null;
  const featureIndex = featureIndexForLayer(featureIndexes, layer);
  /** @type {ElectionBundle} */
  const bundle = await buildElectionBundle(entry, geography, layer, featureIndex, previousKey, {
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
  if (freshDir) writeNewGeneratedJson(bundlePath, bundle);
  else writeJson(bundlePath, bundle);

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
  /** @type {Record<string, unknown> | null} */
  let reportEntry = null;
  if (!bundle.loadable || bundle.unmatchedCount > 0) {
    const unmatchedDetails = buildUnmatchedDetails(bundle);
    reportEntry = {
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
    };
  }
  // As JSON, as a kept unit comes back from the cache: the two are then the same values.
  return JSON.parse(JSON.stringify({ args, matched: bundle.matchedCount, unmatched: bundle.unmatchedCount, manifestEntry, reportEntry }));
}

async function main() {
  // Units (records:build, @civgraph/loader/units.mjs): an election is kept, bundle and all, when
  // nothing it read changed and its arguments (its index entry and its previous election) are the
  // same; else it is built again. Outside records:build every election is built.
  const plan = unitPlan();
  for (const root of [ELECTION_ROOT, OUT_DIR, ELECTION_SUMMARY_DIR]) declareRoot(root);
  declareKeyed(ELECTION_INDEX);
  declareOutput(OUT_MANIFEST);
  declareOutput(OUT_REPORT);
  /** @type {{ units?: Record<string, ElectionUnit> } | null} */
  const cached = readUnitCache(plan, UNIT_CACHE);
  const keeping = Boolean(cached?.units);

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

  // Kept units leave their bundles in place; a full run starts from an empty folder.
  if (!keeping) rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(OUT_ANCHOR_DIR, { recursive: true });

  const manifestEntries = [];
  const reportEntries = [];
  let totalMatched = 0;
  let totalUnmatched = 0;
  /** @type {Record<string, ElectionUnit>} */
  const units = {};

  /** @typedef {{ idx: number, id: string, entry: ElectionEntry, previousKey: string | null, args: string }} BuildTask */
  /** @type {Array<ElectionUnit | null>} */
  const builtUnits = new Array(buildable.length).fill(null);
  /** @type {BuildTask[]} */
  const toBuild = [];

  for (let idx = 0; idx < buildable.length; idx += 1) {
    const entry = /** @type {ElectionEntry} */ (buildable[idx]);
    const id = electionKey(entry);
    const previousKey = previousKeyByKey.get(id) || null;
    const args = createHash('sha1').update(JSON.stringify({ entry, previousKey })).digest('hex');
    const before = keeping ? cached?.units?.[id] : undefined;
    if (before && before.args === args && mayKeep(plan, id) && existsSync(path.join(OUT_DIR, `${id}.json`))) {
      carry(id);
      builtUnits[idx] = before;
    } else {
      toBuild.push({ idx, id, entry, previousKey, args });
    }
  }

  /** @type {string[]} */
  const rebuilt = toBuild.map((task) => task.id);
  const freshDir = !keeping;
  const workerCount = Math.min(Math.max(1, availableParallelism()), 16, Math.ceil(toBuild.length / 16));

  if (workerCount <= 1 || toBuild.length < 32) {
    for (const task of toBuild) {
      builtUnits[task.idx] = await inUnit(task.id, () => buildUnit(task.entry, task.previousKey, task.args, { layerBySource, featureIndexes, freshDir }));
    }
  } else {
    // Pre-warm anchor caches on the main thread so workers never race writing OUT_ANCHOR_DIR
    // and never re-parse FlatGeobuf geometry files redundantly.
    const warmedLayers = new Set();
    /** @type {Map<string, FeatureIndex>} */
    const workerFeatureIndexes = new Map();
    const attachIndex = (/** @type {MapLayer | null | undefined} */ layer) => {
      if (!layer) return;
      const fi = featureIndexForLayer(featureIndexes, layer);
      if (!fi) return;
      if (layer.id) workerFeatureIndexes.set(layer.id, fi);
      if (layer.sourceMapId) workerFeatureIndexes.set(layer.sourceMapId, fi);
      if (layer.aliasTargetLayerId) workerFeatureIndexes.set(layer.aliasTargetLayerId, fi);
    };
    for (const task of toBuild) {
      const geography = resolveElectionGeography(task.entry);
      const layer = geography?.sourceMapId ? layerBySource.get(geography.sourceMapId) : null;
      if (layer?.id && !warmedLayers.has(layer.id)) {
        warmedLayers.add(layer.id);
        attachIndex(layer);
        await loadOrBuildAnchorIndex(layer, featureIndexForLayer(featureIndexes, layer));
      }
      const councilGeography = resolveLocalGovernmentCouncilGeography(task.entry);
      const councilLayer = councilGeography?.sourceMapId ? layerBySource.get(councilGeography.sourceMapId) : null;
      if (councilLayer?.id && !warmedLayers.has(councilLayer.id)) {
        warmedLayers.add(councilLayer.id);
        attachIndex(councilLayer);
      }
    }
    const anchorEntries = exportAnchorCache();
    // Prune MapLayer objects to the fields the election manifest uses so structuredClone to
    // workers takes milliseconds instead of cloning 10 MB of map style/paint metadata per worker.
    /** @type {Map<string, MapLayer>} */
    const slimLayerBySource = new Map();
    /** @type {Map<MapLayer, MapLayer>} */
    const slimmed = new Map();
    for (const [k, l] of layerBySource) {
      let s = slimmed.get(l);
      if (!s) {
        s = {
          id: l.id,
          ...(l.sourceMapId !== undefined ? { sourceMapId: l.sourceMapId } : {}),
          ...(l.labelProperty !== undefined ? { labelProperty: l.labelProperty } : {}),
          ...(l.geometryType !== undefined ? { geometryType: l.geometryType } : {}),
          ...(l.promoteId !== undefined ? { promoteId: l.promoteId } : {}),
          ...(l.sourceFile !== undefined ? { sourceFile: l.sourceFile } : {}),
          ...(l.featureIndexUrl !== undefined ? { featureIndexUrl: l.featureIndexUrl } : {}),
          ...(l.aliasOf !== undefined ? { aliasOf: l.aliasOf } : {}),
          ...(l.aliasTargetLayerId !== undefined ? { aliasTargetLayerId: l.aliasTargetLayerId } : {}),
        };
        slimmed.set(l, s);
      }
      slimLayerBySource.set(k, s);
    }

    // Longest-processing-time (LPT) bin packing by constituency count balances large local elections evenly.
    const ordered = [...toBuild].sort((a, b) => (b.entry.constituencies?.length || 1) - (a.entry.constituencies?.length || 1));
    /** @type {BuildTask[][]} */
    const buckets = Array.from({ length: workerCount }, () => []);
    const bucketLoads = new Array(workerCount).fill(0);
    for (const task of ordered) {
      let best = 0;
      for (let w = 1; w < workerCount; w += 1) {
        if (bucketLoads[w] < bucketLoads[best]) best = w;
      }
      /** @type {BuildTask[]} */ (buckets[best]).push(task);
      bucketLoads[best] += Math.max(1, task.entry.constituencies?.length || 1);
    }

    const baseTrace = process.env['CIVGRAPH_TRACE_FILE'];
    const scriptUrl = new URL(import.meta.url);
    /** @type {string[]} */
    const workerTraceFiles = [];
    /** @type {Worker[]} */
    const workers = [];
    /** @type {Array<{ idx: number, unit: ElectionUnit, warnings: string[] }>} */
    const completed = [];

    try {
      const results = await Promise.all(buckets.map((tasks, wIdx) => new Promise((resolve, reject) => {
        const wTrace = baseTrace ? `${baseTrace}.w${wIdx}` : undefined;
        if (wTrace) {
          rmSync(wTrace, { force: true });
          workerTraceFiles.push(wTrace);
        }
        const env = wTrace ? { ...process.env, CIVGRAPH_TRACE_FILE: wTrace } : process.env;
        const worker = new Worker(scriptUrl, {
          env,
          workerData: { tasks, layerBySource: slimLayerBySource, featureIndexes: workerFeatureIndexes, anchorEntries, freshDir }
        });
        workers.push(worker);
        /** @type {Array<{ idx: number, unit: ElectionUnit, warnings: string[] }> | null} */
        let payload = null;
        worker.on('message', (msg) => { payload = /** @type {Array<{ idx: number, unit: ElectionUnit, warnings: string[] }>} */ (msg); });
        worker.on('error', reject);
        worker.on('exit', (code) => {
          if (code !== 0) reject(new Error(`election-manifest worker ${wIdx} exited ${code}`));
          else resolve(payload || []);
        });
      })));
      for (const batch of /** @type {Array<Array<{ idx: number, unit: ElectionUnit, warnings: string[] }>>} */ (results)) {
        completed.push(...batch);
      }
    } finally {
      await Promise.allSettled(workers.map((w) => w.terminate()));
      if (baseTrace) {
        for (const wTrace of workerTraceFiles) {
          if (existsSync(wTrace)) {
            appendFileSync(baseTrace, readFileSync(wTrace, 'utf8'));
            rmSync(wTrace, { force: true });
          }
        }
      }
    }

    completed.sort((a, b) => a.idx - b.idx);
    for (const item of completed) {
      for (const warning of item.warnings) console.warn(warning);
      builtUnits[item.idx] = item.unit;
    }
  }

  for (let idx = 0; idx < buildable.length; idx += 1) {
    const entry = /** @type {ElectionEntry} */ (buildable[idx]);
    const id = electionKey(entry);
    const unit = /** @type {ElectionUnit} */ (builtUnits[idx]);
    units[id] = unit;
    totalMatched += unit.matched;
    totalUnmatched += unit.unmatched;
    manifestEntries.push(unit.manifestEntry);
    if (unit.reportEntry) reportEntries.push(unit.reportEntry);
  }
  // A kept run removes the bundles of elections it no longer has (a full run emptied the folder).
  if (keeping) {
    for (const file of readdirSync(OUT_DIR)) {
      if (file.endsWith('.json') && !Object.hasOwn(units, file.slice(0, -5))) rmSync(path.join(OUT_DIR, file), { force: true });
    }
  }
  writeUnitCache(plan, UNIT_CACHE, { units, rebuilt });
  if (plan) console.log(`- elections built: ${rebuilt.length} of ${buildable.length}${keeping ? ' (the rest kept: unchanged inputs)' : ''}`);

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

async function runWorker() {
  const { tasks, layerBySource, featureIndexes, anchorEntries, freshDir } = /** @type {{ tasks: Array<{ idx: number, id: string, entry: ElectionEntry, previousKey: string | null, args: string }>, layerBySource: Map<string, MapLayer>, featureIndexes: Map<string, FeatureIndex>, anchorEntries: Array<[string, import('./election-manifest/types.mjs').AnchorIndex]>, freshDir: boolean }} */ (workerData);
  seedAnchorCache(anchorEntries);
  /** @type {Array<{ idx: number, unit: ElectionUnit, warnings: string[] }>} */
  const out = [];
  const origWarn = console.warn;
  /** @type {string[]} */
  let currentWarnings = [];
  console.warn = (...args) => {
    currentWarnings.push(args.map(String).join(' '));
  };
  try {
    for (const task of tasks) {
      currentWarnings = [];
      const unit = await inUnit(task.id, () => buildUnit(task.entry, task.previousKey, task.args, { layerBySource, featureIndexes, freshDir }));
      out.push({ idx: task.idx, unit, warnings: currentWarnings });
    }
  } finally {
    console.warn = origWarn;
  }
  parentPort?.postMessage(out);
}

if (!isMainThread && parentPort) {
  runWorker().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
} else {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
