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
import { mapFillColour } from '../../../core/src/election-domain.mjs';
import { tiedResults, voteStripes } from './tie-stripes.mjs';
import { MODE_HINTS } from './palette.mjs';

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

/**
 * A map's ties for most seats (or votes), for the stripes layer (tieStripes; the adapter's setElectionTieStripes).
 * @typedef {{ tied: Array<import('./tie-stripes.mjs').TiedResult<ElectionResult>>, filter: unknown, pattern: unknown, images: Map<string, string[]>, opacity: number }} TieStripes
 */

export class MapStyleMethods {
  /**
   * The open election's styling, and the map it is drawn on (null when it has none).
   * @param {string} [mode]
   * @returns {{ sourceMapId: string, style: import('../../app/maplibre-main-adapter.js').ElectionStyle, tieStripes: TieStripes | null } | null}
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
    // A tie for most seats is drawn in stripes on a layer of its own (tieStripes): its fill is clear.
    // By contest name: the fill reads the bundle's results, the stripes the compared copies.
    const tieStripes = this.tieStripes(mode, styleLayer);
    const tied = new Set((tieStripes?.tied || []).map((t) => String(t.result.constituency || '')));
    // In the Most votes mode a council can be striped too; the others keep the councils' own opacity.
    const stripedCouncils = Boolean(tieStripes) && this.isLocalGovernmentElection() && this.activeLocalMode === 'district';
    const opacity = stripedCouncils ? MAIN_ELECTION_GEOGRAPHY_STYLE.unmatchedFillOpacity : MAIN_ELECTION_GEOGRAPHY_STYLE.matchedFillOpacity;
    return { sourceMapId: styleSourceMapId, tieStripes, style: {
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
          (result) => (tied.has(String(result.constituency || '')) ? 0 : opacity),
          MAIN_ELECTION_GEOGRAPHY_STYLE.unmatchedFillOpacity,
          styleLayer,
          stripedCouncils ? this.councilPaintRows('topVotes') : matchRows
        ),
      lineOpacity: isPointGeometry ? undefined : MAIN_ELECTION_GEOGRAPHY_STYLE.strokeOpacity,
      lineWidth: isPointGeometry ? undefined : MAIN_ELECTION_GEOGRAPHY_STYLE.strokeWidth,
      hideLabels: true
    } };
  }

  /**
   * Draw the open election's map in another colouring: the party strip's switch and the Style
   * picker, which are kept in step, and the address.
   * @param {string} mode
   * @this {ElectionManager}
   */
  setStylingMode(mode) {
    /** The manager's field, as its constructor types it. @type {string} */
    this.activeMode = mode;
    const select = /** @type {HTMLSelectElement | null} */ (document.getElementById('test2ElectionMode'));
    if (select) {
      select.value = mode;
      // What the chosen mode is based on: its hover and its screen-reader description.
      select.title = MODE_HINTS[mode] || '';
    }
    const hint = document.getElementById('test2ElectionModeHint');
    if (hint) hint.textContent = MODE_HINTS[mode] || '';
    this.hideHoverCard();
    this.applyActiveStyle();
    this.app.updateURLState();
  }

  /**
   * The ties for most seats on the open election's map, in the winner mode (owner, 13 Dec 2026):
   * the tied results, and for the stripes layer the features it covers (`filter`), the pattern each
   * is drawn in (`pattern`), the images by pattern id and the fill opacity. Null in the other modes,
   * on a council or results-by-area map (each colours a party's total or a candidate), and where no
   * contest is tied. Each tied party is in its area-fill colour (mapFillColour), as the key has it.
   * In the Most votes mode, voteStripes: ties for votes, and votes missing, on a council map too.
   * @param {string} [mode]
   * @param {ElectionStyleLayer | null} [layer]
   * @returns {TieStripes | null}
   * @this {ElectionManager}
   */
  tieStripes(mode = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).activeMode, layer = null) {
    const votes = mode === 'topVotes';
    const councils = this.isLocalGovernmentElection() && this.activeLocalMode === 'district';
    if (!votes && (mode !== 'winner' || councils)) return null;
    if (this.isAreaResultsGeographyMode()) return null;
    const results = /** @type {ElectionResult[]} */ (councils ? this.councilPaintRows(mode) : this.currentResults());
    const matched = results.filter((result) => Boolean(/** @type {BundleResult} */ (/** @type {unknown} */ (result)).matched));
    const colourOf = (/** @type {ElectionResult} */ result, /** @type {string} */ party) => mapFillColour(party, this.partyColourForResult(result, party, '', { preferElected: true }));
    const tied = votes ? voteStripes(matched, colourOf, { seatTies: !councils }) : tiedResults(matched, colourOf);
    if (!tied.length) return null;
    // The image of a tie is named by its parties and their colours: the same tie in another
    // palette (the Republic's) is another image.
    const imageOf = (/** @type {{ id: string, colours: string[] }} */ t) => `civgraph-${t.id}|${t.colours.join('|')}`;
    const names = new Map(tied.map((t) => [t.result, imageOf(t)]));
    const first = imageOf(/** @type {(typeof tied)[number]} */ (tied[0]));
    const styleLayer = layer || this.getActiveElectionStyleLayer();
    const rows = tied.map((t) => t.result);
    return {
      tied,
      filter: this.buildElectionMatchExpression((result) => names.has(result), false, styleLayer, rows),
      pattern: this.buildElectionMatchExpression((result) => names.get(result) || first, first, styleLayer, rows),
      images: new Map(tied.map((t) => [imageOf(t), t.colours])),
      opacity: councils ? MAIN_ELECTION_GEOGRAPHY_STYLE.unmatchedFillOpacity : MAIN_ELECTION_GEOGRAPHY_STYLE.matchedFillOpacity
    };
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
   * The councils of a local election, each read as one result, as the council map paints them. In
   * the Most votes mode a row carries its contests and their candidates (their party colours).
   * @param {string} mode
   * @returns {BundleResult[]}
   * @this {ElectionManager}
   */
  councilPaintRows(mode) {
    const contests = this.currentResults();
    const votes = (/** @type {unknown} */ council) => {
      const own = contests.filter((result) => (result.localBody || 'Unknown council') === council);
      return { memberResults: own, candidates: own.flatMap((result) => result.candidates || []) };
    };
    // Council rows read as results: their names are the results' local bodies.
    return /** @type {BundleResult[]} */ (buildCouncilSummary(contests).map((row) => ({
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
      turnoutPct: row.turnoutPct,
      ...(mode === 'topVotes' ? votes(row.council) : {})
    })));
  }

  /**
   * @param {string} mode
   * @param {string} fallback
   * @param {ElectionStyleLayer | null} [layer]
   * @this {ElectionManager}
   */
  buildCouncilColourExpression(mode, fallback, layer = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).activeBundle) {
    return this.buildElectionMatchExpression(
      (result) => this.colourForMode(mode, result),
      fallback,
      layer,
      this.councilPaintRows(mode)
    );
  }
}
