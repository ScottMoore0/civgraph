/**
 * The manager's delegates to the election palette (palette.mjs, seam E2): the colour of a mode, a
 * party and a result, shared by the pane, the legend and the map.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { stampedPartyColour, colourForMode as paletteColourForMode, knownPartyColour as paletteKnownPartyColour, mainPanePartyColour as paletteMainPanePartyColour, partyColourForResult as palettePartyColourForResult, usesMainRoiPartyPalette as paletteUsesMainRoiPartyPalette } from './palette.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionResult} ElectionResult */

export class PaletteMethods {
  // Palette methods delegate to packages/map/src/election/palette.mjs (seam E2); packages/map/app/map-image-export.js
  // still calls colourForMode on the manager.
  /**
   * @param {string} mode
   * @param {ElectionResult} result
   * @this {ElectionManager}
   */
  colourForMode(mode, result) {
    return paletteColourForMode(mode, result, this.usesMainRoiPartyPalette());
  }

  /** @this {ElectionManager} */
  usesMainRoiPartyPalette() {
    return paletteUsesMainRoiPartyPalette(this.activeBundle, this.activeEntry);
  }

  /** @this {ElectionManager} */
  getElectionWidePercentLabel() {
    return `% of ${this.usesMainRoiPartyPalette() ? 'ROI' : 'NI'}`;
  }

  /**
   * A party's colour, which a name alone does not always settle ("Nationalist Party" is one party in
   * 1918 and another in 1973): with no colour given, the one the build gave its candidates here.
   * @param {unknown} party
   * @param {unknown} [explicit]
   * @this {ElectionManager}
   */
  mainPanePartyColour(party, explicit = '') {
    return paletteMainPanePartyColour(party, explicit || stampedPartyColour(this.activeBundle, party), this.usesMainRoiPartyPalette());
  }

  /**
   * @param {unknown} party
   * @this {ElectionManager}
   */
  knownPartyColour(party) {
    return paletteKnownPartyColour(party, this.usesMainRoiPartyPalette());
  }

  /**
   * @param {ElectionResult} [result]
   * @param {unknown} [party]
   * @param {unknown} [explicit]
   * @param {{ preferElected?: boolean }} [options]
   * @this {ElectionManager}
   */
  partyColourForResult(result = {}, party = '', explicit = '', options = {}) {
    return palettePartyColourForResult(result, party, explicit, { ...options, roi: this.usesMainRoiPartyPalette() });
  }
}
