// The check that every election's boundary layer has a feature index (gaps allowed only by the baseline).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, FEATURE_INDEX_DIR, FEATURE_INDEX_BASELINE } from './context.mjs';
import { featureIndexForLayer } from './feature-indexes.mjs';
import { electionKey } from './classify.mjs';
import { resolveElectionGeography } from './geography.mjs';
/** @typedef {import('./types.mjs').ElectionEntry} ElectionEntry */
/** @typedef {import('./types.mjs').MapLayer} MapLayer */
/** @typedef {import('./types.mjs').FeatureIndex} FeatureIndex */

/**
 * Refuse to build when an election's geography layer has no feature index.
 *
 * Without an index every constituency falls through to unmatched, so the bundle is
 * written with matchedCount 0, unmatchedCount equal to the constituency count, and
 * loadable false -- and the build exits 0. Nothing distinguishes that from an election
 * that genuinely has no matching geography.
 *
 * On 2026-08-03 a build on a machine with an incomplete render/metadata/feature-indexes/
 * rewrote 246 elections that way. It was caught only because the diff was inspected by
 * hand; committed, it would have taken the constituency layer off every affected election
 * while leaving the site apparently healthy.
 *
 * Only 80 feature indexes are tracked, so this also states plainly that the committed
 * election data cannot currently be reproduced from a clean checkout. Better to stop with
 * a list of what is missing than to emit plausible, wrong output.
 */
function readBaselinedFeatureIndexGaps() {
  if (!existsSync(FEATURE_INDEX_BASELINE)) return new Set();
  try {
    /** @type {{ layers?: Array<{ layerId?: string }> }} */
    const doc = JSON.parse(readFileSync(FEATURE_INDEX_BASELINE, 'utf8'));
    return new Set((doc.layers || []).map((entry) => entry.layerId).filter(Boolean));
  } catch {
    return new Set();
  }
}

/**
 * Returns the election keys to withhold from this build (empty unless asked).
 * @param {ElectionEntry[]} entries
 * @param {Map<string, MapLayer>} layerBySource
 * @param {Map<string, FeatureIndex>} featureIndexes
 * @returns {Set<string>}
 */
export function assertFeatureIndexesPresent(entries, layerBySource, featureIndexes) {
  /** @type {Map<string, string[]>} */
  let missing = new Map();
  for (const entry of entries) {
    const geography = resolveElectionGeography(entry);
    const layer = geography?.sourceMapId ? layerBySource.get(geography.sourceMapId) : null;
    if (!layer) continue; // no geography at all is a different, already-handled case
    if (featureIndexForLayer(featureIndexes, layer)) continue;
    if (!missing.has(layer.id)) missing.set(layer.id, []);
    // Set on the line before when it was not there.
    /** @type {string[]} */ (missing.get(layer.id)).push(electionKey(entry));
  }
  if (!missing.size) return new Set();

  // Layers already known to be missing an index are recorded in a committed baseline.
  // They still produce wrong output, but it is the output already deployed, so failing
  // the build on them would block every unrelated deploy over a pre-existing gap. New
  // ones fail. The baseline is version-controlled precisely so it cannot grow quietly:
  // adding to it is a visible diff, and shrinking it is the actual fix.
  const baseline = readBaselinedFeatureIndexGaps();
  const newlyMissing = new Map([...missing].filter(([layerId]) => !baseline.has(layerId)));
  const baselined = new Map([...missing].filter(([layerId]) => baseline.has(layerId)));

  if (baselined.size) {
    const n = [...baselined.values()].reduce((sum, list) => sum + list.length, 0);
    console.warn(`${baselined.size} geography layer(s) have no feature index (baselined), affecting ${n} election(s).`);
    console.warn(`Those elections will be written with matchedCount 0. See ${path.relative(ROOT, FEATURE_INDEX_BASELINE)}.`);
  }
  if (!newlyMissing.size) return new Set();

  missing = newlyMissing;
  const affected = [...missing.values()].reduce((sum, list) => sum + list.length, 0);
  const allowPartial = process.argv.includes('--allow-missing-feature-indexes');
  const log = allowPartial ? console.warn : console.error;

  log(`\n${missing.size} geography layer(s) have no feature index and are NOT baselined, affecting ${affected} election(s):`);
  for (const [layerId, keys] of [...missing].sort()) {
    log(`- ${layerId}  (${keys.length} election(s), e.g. ${keys.slice(0, 3).join(', ')})`);
  }
  log(`\nExpected at ${path.relative(ROOT, FEATURE_INDEX_DIR)}/<layer-id>.json.`);
  log('Build them with `npm run build:test:feature-indexes`, which needs the layer');
  log('sources present in render/source-cache/.');

  if (allowPartial) {
    // Deliberate partial build. The affected elections will be written with zero matched
    // constituencies, so the output is fine to inspect and must not be committed.
    log('\n--allow-missing-feature-indexes given: continuing. The elections listed above');
    log('will be written with matchedCount 0 and loadable false. DO NOT COMMIT THAT OUTPUT.\n');
    return new Set();
  }
  if (process.argv.includes('--withhold-unmappable')) {
    // Hold the election back rather than publish it empty. These are contests whose
    // results we have and whose geography we do not: the six Dail elections recovered
    // from the 1973-1997 gap are waiting on their constituency boundaries. Publishing
    // them with matchedCount 0 would put six elections on the site that draw nothing and
    // answer nothing, and refusing to build at all blocks every unrelated change to the
    // other 281. Withholding is the honest third option, and it is not silent: the keys
    // are listed above and the results stay in data/elections-source, so the day the
    // boundaries land the election appears with no further work.
    //
    // Only ever applies to NEWLY missing layers. A baselined gap keeps its current
    // behaviour, because that output is already deployed and withholding it would
    // silently remove live elections.
    log('\n--withhold-unmappable given: the elections listed above are held back from');
    log('this build. They will appear as soon as their feature index exists.\n');
    return new Set([...missing.values()].flat());
  }
  log('\nRefusing to write elections that would all report zero matched constituencies.');
  log('Pass --withhold-unmappable to hold them back and build the rest, or');
  log('--allow-missing-feature-indexes to build them empty for inspection.\n');
  process.exit(1);
}
