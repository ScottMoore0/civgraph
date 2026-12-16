/**
 * The map's areas and the results they show (seam E10): the backing layers, the geography modes
 * (turnout, area results), and finding a feature's result.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { withMethods } from './manager-this.mjs';
import { formatNumber, formatPercent } from './pane-format.mjs';
import { repairFeatureProperties } from '../renderer/feature-property-repairs.js';
import { resultForFeature } from './area-join.mjs';
import { electionIdProperty, normalizeName, resultKeys } from './result-match.mjs';
import { resultTiedParties, tieLabel } from '../../../core/src/seat-ties.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionEntry} ElectionEntry */
/** @typedef {import('../../app/election-manager.js').ElectionGeographyMode} ElectionGeographyMode */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */
/** @typedef {import('../../app/election-manager.js').ElectionFeature} ElectionFeature */

export class GeographyMethods {
  /**
   * @param {ElectionEntry | null} [entry]
   * @param {ElectionEntry | null} [bundle]
   * @returns {string[]}
   * @this {ElectionManager}
   */
  getActiveElectionBackingLayerIds(entry = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).activeEntry, bundle = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).activeBundle) {
    if (this.niLocal?.active && entry?.niLocalGroup) {
      // filter(Boolean) leaves only ids, here and below.
      return /** @type {string[]} */ ([...new Set([...this.niLocal.backingLayerIds(), entry.sourceMapId].filter(Boolean))]);
    }
    // A grouped entry's: every member's (the open member is one of them).
    if (this.activeGroup && entry === this.activeEntry) return withMethods(this).groupLayerIds();
    return this.backingLayerIdsOf(entry, bundle);
  }

  /**
   * The maps one election draws on: its boundaries, its bundle's layers and its other geographies.
   * @param {ElectionEntry | null | undefined} entry
   * @param {ElectionEntry | null | undefined} bundle
   * @returns {string[]}
   * @this {ElectionManager}
   */
  backingLayerIdsOf(entry, bundle) {
    const geographyLayerIds = Array.isArray(bundle?.geographyModes)
      ? bundle.geographyModes.flatMap((mode) => [mode.sourceMapId, mode.layerId])
      : [];
    return /** @type {string[]} */ ([...new Set([
      entry?.sourceMapId,
      bundle?.sourceMapId,
      bundle?.layerId,
      bundle?.councilSourceMapId,
      bundle?.councilLayerId,
      ...geographyLayerIds
    ].filter(Boolean))]);
  }

  /**
   * @param {string[]} [layerIds]
   * @this {ElectionManager}
   */
  unloadElectionBackingLayers(layerIds = []) {
    for (const layerId of layerIds) {
      if (
        this.mapController.getLayerState?.(layerId)
        || this.mapController.groupStates?.has(layerId)
        || this.mapController.isLayerLoaded?.(layerId)
      ) {
        this.mapController.unloadLayer(layerId);
      }
    }
  }

  /** @this {ElectionManager} */
  async syncLocalGovernmentBackingLayers() {
    if (!this.isLocalGovernmentElection()) return;
    const deaId = this.activeEntry?.sourceMapId || this.activeBundle?.sourceMapId;
    const councilId = this.activeBundle?.councilSourceMapId || this.activeEntry?.councilSourceMapId;
    if (this.activeLocalMode === 'district' && councilId) {
      if (!this.mapController.isLayerLoaded?.(councilId)) {
        // Drawn in the election's colours, so it takes no load-order colour (layer-palette.mjs).
        await this.mapController.loadLayer(councilId, { fit: false, ownColour: true });
      }
      if (deaId && this.mapController.isLayerLoaded?.(deaId)) {
        this.mapController.clearElectionStyle?.(deaId);
        this.mapController.hideLayer?.(deaId);
      }
      this.mapController.showLayer?.(councilId);
      return;
    }
    if (councilId && this.mapController.isLayerLoaded?.(councilId)) {
      this.mapController.clearElectionStyle?.(councilId);
      this.mapController.hideLayer?.(councilId);
    }
    if (deaId && this.mapController.isLayerLoaded?.(deaId)) {
      this.mapController.showLayer?.(deaId);
    }
  }

  /**
   * @param {ElectionFeature} feature
   * @this {ElectionManager}
   */
  enrichFeature(feature) {
    if (this.niLocal?.active) return this.niLocal.enrichFeature(feature);
    if (!this.activeBundle || !feature) return feature;
    // A grouped entry: an area clicked is its own election's, which the pane then shows.
    if (this.activeGroup) {
      const member = withMethods(this).groupMemberForFeature(feature);
      if (member && member.entry !== this.activeEntry) withMethods(this).activateGroupMember(member.entry.key, { render: false });
    }
    const layerResults = this.resultsByLayer.get(feature.mapId)
      || this.resultsByLayer.get(this.activeBundle.layerId)
      || this.resultsByLayer.get(this.activeBundle.sourceMapId);
    const result = this.findResultForFeature(layerResults, feature);
    if (!result) return feature;
    const properties = {
      ...(feature.properties || {}),
      Election: `${this.activeBundle.body} (${this.activeBundle.date})`,
      Constituency: result.constituency,
      // A tie for most seats is written as one, "Tie (UUP, SF)" (owner, 13 Dec 2026), not the
      // one party the stored winnerParty names.
      'Winning party': tiedPartiesText(result) || result.winnerParty || '',
      Winner: result.winnerName || '',
      'Leading party': result.leadingParty || '',
      'Leading candidate': result.leadingName || '',
      'Leading votes': formatNumber(result.leadingVotes),
      'Vote share': formatPercent(result.leadingPct),
      Turnout: formatPercent(result.turnoutPct),
      Majority: formatNumber(result.majority),
      'Majority share': formatPercent(result.majorityPct),
      'Seats won': formatNumber(result.seatsWon),
      Seats: formatNumber(result.seatsTotal),
      Quota: formatNumber(result.quota),
      Electorate: formatNumber(result.electorate),
      'Valid poll': formatNumber(result.validPoll)
    };
    return {
      ...feature,
      featureName: feature.featureName || result.constituency,
      name: feature.name || result.constituency,
      electionResult: result,
      properties
    };
  }

  /**
   * The result of a clicked, hovered or exported feature: the one joined to its tiles' id, else
   * the one whose own label it carries (area-join.mjs). A label two areas of the map share finds
   * neither by name: Victoria in Newtownards is not Victoria in Belfast.
   * @param {BundleResult[] | null | undefined} layerResults
   * @param {ElectionFeature | null | undefined} feature
   * @this {ElectionManager}
   */
  findResultForFeature(layerResults, feature) {
    if (!this.activeBundle || !feature) return null;
    const styleLayer = this.getActiveElectionStyleLayer?.() || this.activeBundle;
    const styleLabelProperty = styleLayer?.labelProperty || this.activeBundle.labelProperty;
    const repairedProperties = repairFeatureProperties({
      id: styleLayer?.id || this.activeBundle.layerId,
      sourceMapId: styleLayer?.sourceMapId || this.activeBundle.sourceMapId,
      labelProperty: styleLabelProperty
    }, feature.properties || {});
    const candidates = [
      feature.featureName,
      feature.name,
      // An absent property name reads nothing (as properties["undefined"]).
      repairedProperties?.[/** @type {string} */ (styleLabelProperty)],
      repairedProperties?.[/** @type {string} */ (this.activeBundle.councilLabelProperty)],
      repairedProperties?.[/** @type {string} */ (this.activeBundle.labelProperty)],
      repairedProperties?.['name'],
      repairedProperties?.['Name'],
      repairedProperties?.['NAME'],
      feature.id
    ];
    if (this.isLocalGovernmentElection() && this.activeLocalMode === 'district') {
      for (const value of candidates) {
        const result = this.findCouncilAggregateResultByName(value);
        if (result) return result;
      }
    }
    if (!layerResults) return null;
    return resultForFeature(layerResults, {
      idProperty: electionIdProperty(styleLayer),
      properties: feature.properties || null,
      featureId: feature.id,
      names: candidates,
      normalize: normalizeName
    });
  }

  /** @this {ElectionManager} */
  geographyModes() {
    const modes = this.activeBundle?.geographyModes;
    return Array.isArray(modes) && modes.length > 1 ? modes : [];
  }

  /** @this {ElectionManager} */
  defaultGeographyModeId() {
    const modes = this.geographyModes();
    return modes.length ? /** @type {import("./election-manager.js").ElectionGeographyMode} */ (modes[0]).id : null;
  }

  /** @this {ElectionManager} */
  activeGeographyMode() {
    const modes = this.geographyModes();
    if (!modes.length) return null;
    return modes.find((mode) => mode.id === this.activeGeographyModeId) || modes[0];
  }

  /** @this {ElectionManager} */
  isTurnoutGeographyMode() {
    return this.activeGeographyMode()?.dataKind === 'turnout';
  }

  /**
   * The active geography is a national contest's results by area (dataKind 'area-results').
   * @this {ElectionManager}
   */
  isAreaResultsGeographyMode() {
    return this.activeGeographyMode()?.dataKind === 'area-results';
  }

  /**
   * @param {string} id
   * @this {ElectionManager}
   */
  async switchGeographyMode(id) {
    const modes = this.geographyModes();
    const mode = modes.find((item) => item.id === id) || modes[0];
    if (!mode) return;
    const previousSourceMapId = this.getActiveElectionStyleSourceMapId();
    this.activeGeographyModeId = mode.id;
    const validModes = mode.stylingModes || [];
    this.activeMode = validModes.includes(this.activeMode)
      ? this.activeMode
      : (mode.defaultMode || validModes[0] || 'winner');
    /** The manager's field, as its constructor types it. @type {string | null} */
    this.activeSelectedResultKey = null;
    if (previousSourceMapId && previousSourceMapId !== mode.sourceMapId) {
      this.mapController.clearElectionStyle?.(previousSourceMapId);
    }
    await this.syncGeographyBackingLayers();
    this.applyActiveStyle();
    this.renderPanel(null, 'party');
    this.renderElectionOverlay().catch((error) => console.warn('[test2 elections] Overlay refresh failed', error));
    this.app.updateURLState();
  }

  /** @this {ElectionManager} */
  async syncGeographyBackingLayers() {
    const modes = this.geographyModes();
    if (!modes.length) return;
    const active = this.activeGeographyMode();
    for (const mode of modes) {
      if (!mode.sourceMapId) continue;
      if (mode.id === active?.id) {
        if (!this.mapController.isLayerLoaded?.(mode.sourceMapId)) {
          await this.mapController.loadLayer(mode.sourceMapId, { fit: false, ownColour: true });
        }
        this.mapController.showLayer?.(mode.sourceMapId);
      } else if (this.mapController.isLayerLoaded?.(mode.sourceMapId)) {
        this.mapController.clearElectionStyle?.(mode.sourceMapId);
        this.mapController.hideLayer?.(mode.sourceMapId);
      }
    }
  }

  /**
   * @param {ElectionFeature | null | undefined} feature
   * @this {ElectionManager}
   */
  isFeatureFromActiveElection(feature) {
    if (!this.activeBundle || !feature) return false;
    const featureMapId = normalizeName(feature.mapId || feature['sourceMapId'] || feature['layerId'] || '');
    if (!featureMapId) return false;
    if (this.activeGroup && withMethods(this).groupLayerIds().some((/** @type {string} */ id) => normalizeName(id) === featureMapId)) return true;
    return [
      this.activeBundle.layerId,
      this.activeBundle.sourceMapId,
      this.activeBundle.councilLayerId,
      this.activeBundle.councilSourceMapId,
      this.activeEntry?.sourceMapId,
      this.activeEntry?.layerId,
      this.activeEntry?.councilSourceMapId,
      this.activeEntry?.councilLayerId
    ].some((value) => normalizeName(value || '') === featureMapId);
  }

  /**
   * @param {unknown} key
   * @returns {BundleResult | null}
   * @this {ElectionManager}
   */
  findResultByKey(key) {
    const normalized = normalizeName(key);
    if (!normalized) return null;
    return this.currentResults().find((result) => resultKeys(result).includes(normalized))
      || (this.isLocalGovernmentElection() ? this.findCouncilAggregateResultByName(normalized) : null)
      || null;
  }

  /**
   * T2-03: say how much of this election's geography could not be matched.
   *
   * Unmatched constituencies were already DRAWN differently -- grey, via
   * MAIN_ELECTION_GEOGRAPHY_STYLE.unmatchedFillColor -- and that was the entire
   * disclosure. A reader had to notice that some polygons were a slightly different
   * grey and infer what it meant, which is not disclosure, it is a puzzle. Browse has
   * shown "Matched / unmatched" counts on the same data for months; the map, where the
   * consequence is actually visible, said nothing.
   *
   * The numbers were already loaded. entry.unmatchedCount and
   * entry.unmatchedConstituencySample come with every entry -- 34 of 281 elections have
   * unmatched geography -- so this is a disclosure that was one line away the whole
   * time.
   *
   * Announced rather than rendered as a banner: it is a caveat about the data, not an
   * error, and a screen-reader user currently gets nothing at all from the grey.
   * @param {ElectionEntry} entry
   * @this {ElectionManager}
   */
  announceUnmatchedGeography(entry) {
    if (entry?.resultsOnly) {
      const message = 'There is no boundary map for this election yet, so its results are shown in the election pane without a map layer.';
      const announcer = document.getElementById('announcer');
      if (announcer) announcer.textContent = message;
      console.info('[civgraph] %s', message);
      return;
    }
    const unmatched = Number(entry?.unmatchedCount) || 0;
    if (!unmatched) return;
    const total = Number(entry?.totalConstituencies) || Number(entry?.matchedCount) + unmatched || 0;
    const sample = Array.isArray(entry?.['unmatchedConstituencySample'])
      ? entry['unmatchedConstituencySample'].filter(Boolean).slice(0, 3)
      : [];
    const sentence = total
      ? `${unmatched} of ${total} constituencies in this election could not be matched to a boundary and are drawn without results.`
      : `${unmatched} constituencies in this election could not be matched to a boundary and are drawn without results.`;
    const message = sample.length ? `${sentence} For example: ${sample.join(', ')}.` : sentence;
    const announcer = document.getElementById('announcer');
    if (announcer) announcer.textContent = message;
    console.info('[civgraph] %s', message);
  }
}

/**
 * A result's tie for most seats in words ("Tie (UUP, SF)"), or '' where none.
 * @param {BundleResult} result
 */
function tiedPartiesText(result) {
  const tied = resultTiedParties(/** @type {Parameters<typeof resultTiedParties>[0]} */ (/** @type {unknown} */ (result)));
  return tied ? tieLabel(tied) : '';
}
