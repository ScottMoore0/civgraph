/**
 * The election's legend and the party strip above the timeline: their models and the legend's
 * markup.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { withMethods } from './manager-this.mjs';
import { buildCouncilSummary } from './results-model.mjs';
import { MODE_LABELS, PARTY_MODES, modeParty, voteLeadOf } from './palette.mjs';
import { offeredModes } from './panel-model.mjs';
import { partyAbbreviation, partyFullName } from '../../../core/src/party-names.mjs';
import { numericColour as sharedNumericColour } from '../views/election-renderer.mjs';
import { siteNumber } from '../../../core/src/format.js';
import { partyStripGroup, stripChipColour } from '../views/party-strip-view.mjs';
import { buildPartySummary, NO_LABEL } from '../../../core/src/election-domain.mjs';
import { normalizeName } from './result-match.mjs';
import { escapeHtml } from './pane-format.mjs';
import { UNOPPOSED_NOTE, tieKeyNotes } from './tie-stripes.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */

/**
 * A person's initials, for a legend swatch ("Michael D Higgins" -> "MDH").
 * @param {unknown} name
 */
function initials(name) {
  return String(name || '').split(/\s+/).filter(Boolean).map((part) => part[0]).join('').toUpperCase().slice(0, 4);
}

export class LegendMethods {
  /**
   * What the election colours on the map mean, for the map's legend (app.updateMapLegend). The
   * colours come from colourForMode over the same rows the fill expression is built from, so
   * the key cannot disagree with the map. Parties are listed by how many areas they colour, with
   * their abbreviation in the swatch and their full name beside it: Fianna Fáil and Sinn Féin are
   * both greens, and the words are what tell them apart (UX review 2026-10-30).
   * @this {ElectionManager}
   */
  legendModel() {
    if (this.niLocal?.active) return this.niLocal.legendModel();
    // A grouped entry: a section a member (election-group-methods.js).
    if (this.activeGroup) return withMethods(this).groupLegendModel();
    return this.singleLegendModel();
  }

  /**
   * The open election's key (legendModel), a grouped entry's member's too. @returns {import('../views/legend-view.mjs').LegendModel | null}
   * @this {ElectionManager}
   */
  singleLegendModel() {
    if (!this.activeEntry || !this.activeBundle) return null;
    const mode = this.activeMode;
    const district = this.isLocalGovernmentElection() && this.activeLocalMode === 'district';
    // A district map's rows are its councils, read as results.
    /** @type {BundleResult[]} */
    const rows = district && mode === 'topVotes' ? this.councilPaintRows(mode) : district
      ? /** @type {BundleResult[]} */ (/** @type {unknown} */ (buildCouncilSummary(this.currentResults()).map((row) => ({ winnerParty: row.leadingParty, leadingParty: row.leadingParty, colour: this.mainPanePartyColour(row.leadingParty, row.colour), leadingColour: this.mainPanePartyColour(row.leadingParty, row.colour) }))))
      : this.currentResults();
    const measure = MODE_LABELS[mode] || mode;
    const title = district ? `${measure} by council` : measure;
    /** @type {import('../views/legend-view.mjs').LegendModel} */
    const model = { title, election: this.activeBundle.displayTitle || this.activeEntry.displayTitle || '', items: [], ramp: null, seats: false };
    if (PARTY_MODES.includes(mode)) {
      /** @type {Map<string, import('../views/legend-view.mjs').LegendItem>} */
      const byKey = new Map();
      const byCandidate = this.isAreaResultsGeographyMode();
      // Ties for most seats are drawn in stripes (map-style-methods.js tieStripes): one generic
      // stripes swatch in the key, not counted under the party a label names.
      const ties = district && mode !== 'topVotes' ? null : this.tieStripes(mode);
      const tied = new Set((ties?.tied || []).map((t) => String(t.result.constituency || '')));
      if (ties) model.keyNotes = tieKeyNotes(ties.tied);
      const unopposed = mode === 'topVotes' ? rows.filter((result) => voteLeadOf(result).kind === 'unopposed').length : 0;
      if (unopposed) model.keyNotes = [...(model.keyNotes || []), { kind: 'note', text: UNOPPOSED_NOTE, count: unopposed }];
      for (const result of rows) {
        if (tied.has(String(result.constituency || ''))) continue;
        const party = modeParty(mode, result);
        if (!party) continue;
        const colour = this.colourForMode(mode, result);
        const key = `${byCandidate ? result.leadingName : party}|${colour}`;
        if (!byKey.has(key)) {
          byKey.set(key, byCandidate && result.leadingName
            ? { party, abbreviation: initials(result.leadingName), name: result.leadingName, colour, count: 0 }
            : { party, abbreviation: partyAbbreviation(party, this.activeBundle?.date), name: partyFullName(party, this.activeBundle?.date), colour, count: 0 });
        }
        /** @type {import('../views/legend-view.mjs').LegendItem} */ (byKey.get(key)).count += 1;
      }
      model.items = [...byKey.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      model.unit = district ? 'council' : (this.isLocalGovernmentElection() ? 'area' : 'constituency');
    } else {
      /** @type {Record<string, [number, number, string]>} */
      const ranges = { turnout: [35, 80, '%'], voteShare: [10, 70, '%'], majority: [0, 45, '%'], seats: [1, 6, ''], quota: [1000, 120000, ''] };
      const [low, high, suffix] = ranges[mode] || [0, 100, ''];
      const stops = [0, 0.25, 0.5, 0.75, 1].map((t) => sharedNumericColour(low + (high - low) * t, low, high));
      /** @param {number} n */
      const fmt = (n) => `${siteNumber(Number(n))}${suffix}`;
      model.ramp = { low: fmt(low), high: fmt(high), gradient: `linear-gradient(90deg, ${stops.join(', ')})` };
    }
    model.seats = this.overlayMode !== 'bars' && this.shouldRenderElectionOverlays() && Boolean(this.seatCircleMarkers?.length);
    model.bars = this.overlayMode === 'bars' && this.shouldRenderElectionOverlays();
    return model;
  }

  /**
   * The party strip above the timeline (party-strip-view.mjs): seats won by party, largest first,
   * as the results pane's party table counts them, in the map's colours. An election whose results
   * count no seats (a presidential election's areas) keeps what its legend counted. A grouped entry
   * has a group a member, a council election in the NI council view its own seats.
   * @param {string | null} [electionMapId] the map an SVG of this view can be downloaded of
   * @returns {import('../views/party-strip-view.mjs').PartyStripModel | null}
   * @this {ElectionManager}
   */
  partyStripModel(electionMapId = null) {
    const legend = this.legendModel();
    if (!legend) return null;
    /** @type {import('../views/party-strip-view.mjs').PartyStripGroup[]} */
    let groups;
    if (this.niLocal?.active) {
      const group = partyStripGroup({ seatRows: this.niLocal.partySummary().rows, legend, describe: (party) => this.partyStripDescribe(party, this.niLocal?.partyColour(party)) });
      groups = group ? [group] : [];
    } else if (this.activeGroup) {
      groups = withMethods(this).groupPartyStripGroups();
    } else {
      const group = this.singlePartyStripGroup(legend);
      groups = group ? [group] : [];
    }
    const ramp = !legend.items.length && legend.ramp ? { ...legend.ramp, title: legend.title } : null;
    const notes = legend.keyNotes || [];
    if (!groups.length && !ramp && !notes.length) return null;
    return { groups, ramp, notes, mode: this.niLocal?.active ? null : this.activeMode, colourings: this.colouringSwitch(), coloured: legend.heading || '', seatDots: Boolean(legend.seats), bars: Boolean(legend.bars), electionMapId: electionMapId || null };
  }

  /**
   * The strip's switch between the two party colourings, where the open election offers both: the
   * mode shown, which may be neither. The pre-1973 NI councils' view has a control of its own.
   * @returns {{ mode: string } | null}
   * @this {ElectionManager}
   */
  colouringSwitch() {
    if (this.niLocal?.active || !this.activeEntry || this.isTurnoutGeographyMode()) return null;
    return offeredModes(this.activeEntry).includes('topVotes') ? { mode: this.activeMode } : null;
  }

  /**
   * The open election's chips (a grouped entry's member's too).
   * @param {import('../views/legend-view.mjs').LegendModel | null} [legend]
   * @param {string | null} [label]
   * @this {ElectionManager}
   */
  singlePartyStripGroup(legend = /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).singleLegendModel(), label = null) {
    if (!this.activeEntry || !this.activeBundle) return null;
    // An election coloured by candidate (a presidential election's areas) has no seats to count.
    const seatRows = this.isAreaResultsGeographyMode() ? [] : buildPartySummary(this.currentResults());
    // A party's chip is drawn as the map draws the party (owner, 18 Dec 2026: the NI 2023 strip
    // showed every party but two in grey): in its areas' colour where the legend counted it,
    // else in its seat dots' colour (an elected candidate's colour, seat-circle-methods.js). The
    // legend and the dots know a party by its label ("DUP"), the seat summary by its name in the
    // records ("Democratic Unionist Party") with its labels: stripChipColour tries each.
    const drawn = new Map((legend?.items || []).map((item) => [normalizeName(item.party || ''), item.colour]));
    /** @type {Map<string, string>} */
    const dots = new Map();
    for (const result of this.currentResults()) {
      for (const candidate of result.candidates || []) {
        if (!candidate.elected || !candidate.party) continue;
        const colour = this.mainPanePartyColour(candidate.party, candidate.colour);
        for (const name of [candidate.party, candidate.partyName]) {
          const key = normalizeName(name || '');
          if (key && !dots.has(key)) dots.set(key, colour);
        }
      }
    }
    return partyStripGroup({
      seatRows,
      legend,
      label,
      describe: (party, row) => this.partyStripDescribe(party, stripChipColour(
        [(name) => drawn.get(normalizeName(name)), (name) => dots.get(normalizeName(name))],
        party,
        row,
        (name, explicit) => this.mainPanePartyColour(name, explicit)
      ))
    });
  }

  /**
   * A party's short label, full name and map colour, for its chip.
   * @param {string} party
   * @param {string} [colour]
   * @this {ElectionManager}
   */
  partyStripDescribe(party, colour) {
    return {
      abbreviation: party === NO_LABEL ? NO_LABEL : (partyAbbreviation(party, this.activeBundle?.date) || party),
      name: party === NO_LABEL ? NO_LABEL : (partyFullName(party, this.activeBundle?.date) || party),
      colour: colour || this.mainPanePartyColour(party)
    };
  }

  /** @this {ElectionManager} */
  renderLegend() {
    this.app.updateMapLegend?.();
    if (this.niLocal?.active) return;
    const target = document.getElementById('test2ElectionLegend');
    if (!target || !this.activeBundle) return;
    const mode = this.activeMode;
    if (['winner', 'leadingParty'].includes(mode) && this.isAreaResultsGeographyMode()) {
      const leaders = new Map();
      for (const result of this.currentResults()) {
        if (result.matched && result.leadingName) leaders.set(result.leadingName, this.colourForMode(mode, result));
      }
      target.innerHTML = [...leaders.entries()].map(([name, colour]) => `
        <span class="test2-election-panel__legend-item"><i style="background:${escapeHtml(colour)}"></i>${escapeHtml(name)}</span>
      `).join('');
      return;
    }
    if (PARTY_MODES.includes(mode)) {
      const parties = new Map();
      for (const result of this.activeBundle.results || []) {
        const party = modeParty(mode, result);
        if (!party) continue;
        parties.set(party, this.mainPanePartyColour(party));
      }
      target.innerHTML = [...parties.entries()].slice(0, 12).map(([party, colour]) => `
        <span class="test2-election-panel__legend-item"><i style="background:${escapeHtml(colour)}"></i>${escapeHtml(party)}</span>
      `).join('');
      return;
    }
    target.innerHTML = `
      <span class="test2-election-panel__legend-ramp" aria-hidden="true"></span>
      <span>${escapeHtml(MODE_LABELS[mode] || mode)}: low to high</span>
    `;
  }
}
