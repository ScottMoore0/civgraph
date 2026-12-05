/**
 * The open election's style on the map: the layer it colours, and the match and colour
 * expressions applyActiveStyle hands the map (seam E12's styling).
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { buildRepairedLabelValueExpression } from '../renderer/feature-property-repairs.js';
import { resultMatchExpression } from './area-join.mjs';
import { councilFeatureAliases, electionIdProperty } from './result-match.mjs';
import { buildCouncilSummary } from './results-model.mjs';
import { MAP_COLOURS } from '../views/colours.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionResult} ElectionResult */
/** @typedef {import('../../app/election-manager.js').ElectionStyleLayer} ElectionStyleLayer */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */

const MAIN_ELECTION_GEOGRAPHY_STYLE = Object.freeze({
  unmatchedFillColor: MAP_COLOURS.unmatchedFill,
  unmatchedFillOpacity: 0.42,
  unmatchedStrokeColor: MAP_COLOURS.unmatchedStroke,
  matchedFillOpacity: 0.6,
  matchedStrokeColor: MAP_COLOURS.matchedStroke,
  strokeOpacity: 0.8,
  strokeWidth: 1.5
});

// Some source geometries carry stray trailing whitespace in the label attribute
// — e.g. the dail-2013 constituency tiles store "Cavan-Monaghan (4)\n", with a
// newline baked into MAX_CON_NA. MapLibre `match` is exact-equality and the
// vector tiles serve the value verbatim, but our result labels are trimmed, so
// the polluted feature never matches and falls through to the pale unmatched
// fill. MapLibre has no trim() to normalise the input, so instead we emit the
// clean label plus a few trailing-whitespace variants as extra match keys. This
// stays on the safe (key) side — an unmatched variant just leaves the status
// quo, it can never break the whole expression the way a malformed input
// transform could. The real data lives in the FGB/PMTiles and should be trimmed
// at intake; this keeps the map correct until that regeneration happens.
/** @param {unknown} label */
function matchLabelWhitespaceVariants(label) {
  const base = String(label ?? '');
  if (!base) return [base];
  return [base, `${base}\n`, `${base}\r\n`, `${base}\r`, `${base} `];
}

export class MapStyleMethods {
  /**
   * The open election's styling, and the map it is drawn on (null when it has none).
   * @param {string} [mode]
   * @returns {{ sourceMapId: string, style: import('../../app/maplibre-main-adapter.js').ElectionStyle } | null}
   * @this {ElectionManager}
   */
  activeStyleParts(mode = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).activeMode) {
    const styleLayer = this.getActiveElectionStyleLayer();
    const styleSourceMapId = styleLayer?.sourceMapId || this.getActiveElectionStyleSourceMapId();
    if (!styleSourceMapId) return null;
    const fillColorExpression = this.buildColourExpression(
      mode,
      MAIN_ELECTION_GEOGRAPHY_STYLE.unmatchedFillColor,
      styleLayer
    );
    const isPointGeometry = styleLayer?.geometryType === 'point';
    // The areas of a results-by-area geography are matched against its own results, not the
    // national one (which names no area of that map).
    const matchRows = this.isAreaResultsGeographyMode() ? this.currentResults() : undefined;
    return { sourceMapId: styleSourceMapId, style: {
      mode,
      fillColorExpression,
      lineColorExpression: isPointGeometry
        ? fillColorExpression
        : this.buildElectionMatchExpression(
          () => MAIN_ELECTION_GEOGRAPHY_STYLE.matchedStrokeColor,
          MAIN_ELECTION_GEOGRAPHY_STYLE.unmatchedStrokeColor,
          styleLayer,
          matchRows
        ),
      fillOpacityExpression: isPointGeometry
        ? undefined
        : this.buildElectionMatchExpression(
          () => MAIN_ELECTION_GEOGRAPHY_STYLE.matchedFillOpacity,
          MAIN_ELECTION_GEOGRAPHY_STYLE.unmatchedFillOpacity,
          styleLayer,
          matchRows
        ),
      lineOpacity: isPointGeometry ? undefined : MAIN_ELECTION_GEOGRAPHY_STYLE.strokeOpacity,
      lineWidth: isPointGeometry ? undefined : MAIN_ELECTION_GEOGRAPHY_STYLE.strokeWidth,
      hideLabels: true
    } };
  }

  /** @this {ElectionManager} */
  getActiveElectionStyleSourceMapId() {
    if (this.niLocal?.active) return this.niLocal.sourceMapId();
    if (this.isLocalGovernmentElection() && this.activeLocalMode === 'district') {
      return this.activeBundle?.councilSourceMapId || this.activeEntry?.councilSourceMapId || this.activeEntry?.sourceMapId;
    }
    const geographyMode = this.activeGeographyMode();
    if (geographyMode?.sourceMapId) return geographyMode.sourceMapId;
    return this.activeEntry?.sourceMapId || this.activeBundle?.sourceMapId;
  }

  /** @this {ElectionManager} */
  getActiveElectionStyleLayer() {
    const sourceMapId = this.getActiveElectionStyleSourceMapId();
    if (!sourceMapId) return this.activeBundle;
    const layer = this.mapController?.resolveLayer?.(sourceMapId)
      || this.app?.metadataService?.getLayer?.(sourceMapId)
      || null;
    const geographyMode = this.activeGeographyMode();
    if (geographyMode?.sourceMapId === sourceMapId) {
      return layer || {
        id: geographyMode.layerId,
        sourceMapId,
        labelProperty: geographyMode.labelProperty,
        geometryType: geographyMode.geometryType
      };
    }
    return layer || {
      id: this.isLocalGovernmentElection() && this.activeLocalMode === 'district'
        ? this.activeBundle?.councilLayerId
        : this.activeBundle?.layerId,
      sourceMapId,
      labelProperty: this.isLocalGovernmentElection() && this.activeLocalMode === 'district'
        ? this.activeBundle?.councilLabelProperty
        : this.activeBundle?.labelProperty,
      geometryType: this.isLocalGovernmentElection() && this.activeLocalMode === 'district'
        ? this.activeBundle?.councilGeometryType
        : this.activeBundle?.geometryType
    };
  }

  /**
   * @param {ElectionStyleLayer | null} [layer]
   * @this {ElectionManager}
   */
  buildElectionMatchInput(layer = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).activeBundle) {
    const labelProperty = layer?.labelProperty || 'name';
    return buildRepairedLabelValueExpression({
      id: layer?.id || this.activeBundle?.layerId,
      sourceMapId: layer?.sourceMapId || this.activeBundle?.sourceMapId,
      labelProperty
    }, ['to-string', ['get', labelProperty]]);
  }

  /**
   * @template F
   * @param {(result: ElectionResult) => unknown} valueForResult
   * @param {F} fallback
   * @param {ElectionStyleLayer | null} [layer]
   * @param {ElectionResult[]} [results]
   * @returns {F | unknown[]}
   * @this {ElectionManager}
   */
  buildElectionMatchExpression(valueForResult, fallback, layer = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).activeBundle, results = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).activeBundle?.results || []) {
    const councils = this.isLocalGovernmentElection() && this.activeLocalMode === 'district';
    // Each result paints its own features: by their labels (never an alias, which is another
    // property's value), or by their ids where another area of the map has the same label
    // (area-join.mjs).
    return resultMatchExpression(/** @type {BundleResult[]} */ (results || []), (result) => valueForResult(/** @type {ElectionResult} */ (result)), fallback, {
      labelInput: this.buildElectionMatchInput(layer),
      idProperty: electionIdProperty(layer),
      labelVariants: matchLabelWhitespaceVariants,
      include: (result) => councils || Boolean(/** @type {BundleResult} */ (result).matched)
    });
  }

  /**
   * @param {string} mode
   * @param {string} [fallback]
   * @param {ElectionStyleLayer | null} [layer]
   * @this {ElectionManager}
   */
  buildColourExpression(mode, fallback = MAIN_ELECTION_GEOGRAPHY_STYLE.unmatchedFillColor, layer = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).activeBundle) {
    if (this.isLocalGovernmentElection() && this.activeLocalMode === 'district') {
      return this.buildCouncilColourExpression(mode, fallback, layer);
    }
    return this.buildElectionMatchExpression(
      (result) => this.colourForMode(mode, result),
      fallback,
      layer,
      this.currentResults()
    );
  }

  /**
   * @param {string} mode
   * @param {string} fallback
   * @param {ElectionStyleLayer | null} [layer]
   * @this {ElectionManager}
   */
  buildCouncilColourExpression(mode, fallback, layer = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).activeBundle) {
    const rows = buildCouncilSummary(this.currentResults());
    const resultRows = rows.map((row) => ({
      constituency: row.council,
      matchName: row.council,
      featureAliases: councilFeatureAliases(row.council),
      // The council's other spellings are its own feature's possible labels.
      paintNames: councilFeatureAliases(row.council),
      matched: true,
      winnerParty: row.leadingParty,
      leadingParty: row.leadingParty,
      leadingColour: this.mainPanePartyColour(row.leadingParty, row.colour),
      colour: this.mainPanePartyColour(row.leadingParty, row.colour),
      leadingPct: row.share,
      seatsWon: row.seats,
      seatsTotal: row.seats,
      turnoutPct: row.turnoutPct
    }));
    return this.buildElectionMatchExpression(
      (result) => this.colourForMode(mode, result),
      fallback,
      layer,
      // Council rows read as results: their names are the results' local bodies.
      /** @type {BundleResult[]} */ (resultRows)
    );
  }
}
