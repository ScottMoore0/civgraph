/**
 * An election's data (seam E3): its results bundle, the previous election's, the index of its
 * results by layer, and the feature indexes the overlays place seats and labels with.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { cachedLoad, ELECTION_CACHE_LIMITS } from './cache.mjs';
import { fetchFeatureIndex, fetchResultsBundle } from './transport.mjs';
import { contestMatcher } from './result-match.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionEntry} ElectionEntry */
/** @typedef {import('../../app/election-manager.js').ElectionStyleLayer} ElectionStyleLayer */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */

/**
 * A by-election is compared with the last result in its own area, not with the whole general
 * election before it: the previous bundle keeps only the contests the by-election was held in,
 * and its election-wide summaries are dropped so every table is rebuilt from those contests.
 * Null when the area had no contest last time (renamed or new), so no change is shown at all
 * rather than a change against the whole country.
 * @param {ElectionEntry | null | undefined} previous
 * @param {ElectionEntry | null | undefined} current
 * @returns {ElectionEntry | null | undefined}
 */
function sameAreaPreviousBundle(previous, current) {
  if (!previous || !current) return previous;
  const before = previous.results || [];
  const kept = new Set((current.results || []).map(contestMatcher(before, current.results || [])));
  const results = before.filter((_, index) => kept.has(index));
  if (!results.length) return null;
  if (results.length === (previous.results || []).length) return previous;
  // The summaries are dropped as null, which every reader tests (?.length) before use.
  return /** @type {ElectionEntry} */ (/** @type {unknown} */ ({
    ...previous,
    results,
    // A contest's detail is asked for by its place among them all (ensureAnimationPayload): by its
    // place among the ones kept, every by-election's changes were counted from the count of the
    // general election's first constituency (found 26 Dec 2026).
    allResults: before,
    partySummary: null,
    mainLikePartySummary: null,
    mainLikeCandidateSummary: null,
    mainLikeTotals: null
  }));
}

export class BundleMethods {
  /**
   * The results a map's features are looked up among (findResultForFeature: by the feature's id,
   * then by its own label, area-join.mjs).
   * @param {BundleResult[] | null | undefined} results
   * @returns {BundleResult[]}
   * @this {ElectionManager}
   */
  resultIndex(results) {
    return results || [];
  }

  /**
   * The previous election a delta is reckoned from: a by-election's, only where it covered the same area.
   * @param {ElectionEntry} entry
   * @param {ElectionEntry | null | undefined} previous
   * @param {ElectionEntry | null | undefined} bundle
   * @this {ElectionManager}
   */
  previousBundleFor(entry, previous, bundle) {
    return entry.isByElection ? sameAreaPreviousBundle(previous, bundle) : previous;
  }

  /**
   * An election's results bundle (packages/map/src/election/transport.mjs), kept for the last few opened.
   * @param {ElectionEntry} entry
   * @this {ElectionManager}
   */
  async loadBundle(entry) {
    return cachedLoad(this.bundleCache, entry.key, ELECTION_CACHE_LIMITS.bundles, () => fetchResultsBundle(entry));
  }

  /**
   * @param {ElectionEntry} entry
   * @this {ElectionManager}
   */
  async loadPreviousBundle(entry) {
    if (!entry?.previousKey) return null;
    const previousEntry = (this.catalogue?.elections || []).find((item) => item.key === entry.previousKey);
    if (!previousEntry?.resultUrl) return null;
    try {
      return await this.loadBundle(previousEntry);
    } catch (error) {
      console.warn('[test2 elections] Previous bundle unavailable', entry.previousKey, error);
      return null;
    }
  }

  /**
   * @param {ElectionEntry} bundle
   * @this {ElectionManager}
   */
  indexBundle(bundle) {
    const layerResults = this.resultIndex(bundle.results);
    if (bundle.layerId) this.resultsByLayer.set(bundle.layerId, layerResults);
    if (bundle.sourceMapId) this.resultsByLayer.set(bundle.sourceMapId, layerResults);
    // A national contest's results by area (the presidential elections by Dail constituency): a
    // geography mode with results of its own, on a map of its own. The bundle leaves out their
    // count rows, which are the animation payload's.
    for (const mode of bundle.geographyModes || []) {
      if (mode?.dataKind !== 'area-results' || !Array.isArray(mode.results)) continue;
      for (const result of mode.results) {
        if (!Array.isArray(result.countGroup)) result.countGroup = result.animationPayload?.Constituency?.countGroup || [];
      }
      const areaResults = this.resultIndex(mode.results);
      if (mode.layerId) this.resultsByLayer.set(mode.layerId, areaResults);
      if (mode.sourceMapId) this.resultsByLayer.set(mode.sourceMapId, areaResults);
    }
  }

  /** @this {ElectionManager} */
  async loadFeatureIndex() {
    const styleLayer = this.getActiveElectionStyleLayer?.();
    if (styleLayer) return this.loadFeatureIndexForLayer(styleLayer);
    return this.loadFeatureIndexForBundle(this.activeBundle);
  }

  /**
   * @param {ElectionEntry | null | undefined} bundle
   * @this {ElectionManager}
   */
  async loadFeatureIndexForBundle(bundle) {
    if (!bundle) return null;
    const layer = this.app.metadataService.getLayer(bundle.layerId)
      || this.app.metadataService.getLayer(bundle.sourceMapId);
    return this.loadFeatureIndexForLayer(layer);
  }

  /**
   * @param {(ElectionStyleLayer & { featureIndexUrl?: string }) | null | undefined} layer
   * @this {ElectionManager}
   */
  async loadFeatureIndexForLayer(layer) {
    const resolvedLayer = layer?.featureIndexUrl
      ? layer
      : (this.app.metadataService.getLayer(layer?.id)
        || this.app.metadataService.getLayer(layer?.sourceMapId)
        || layer);
    const url = resolvedLayer?.featureIndexUrl;
    if (!url) return null;
    // A missing index answers null and is asked for again next time.
    return cachedLoad(this.featureIndexCache, url, ELECTION_CACHE_LIMITS.featureIndexes, () => fetchFeatureIndex(url));
  }
}
