/**
 * The hover cards over the map: an area's result and a seat's candidate, shown where the
 * pointer is.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { withMethods } from './manager-this.mjs';
import { partyAbbreviation, partyFullName } from '../../../core/src/party-names.mjs';
import { normalizeName } from './result-match.mjs';
import { constituencyCardHtml, constituencyCardModel, hoverCardPosition, seatCardHtml, seatCardModel } from '../views/election-hover-card.mjs';
import { isStvResult } from './results-model.mjs';
import { HOVER_CARD } from './panel-model.mjs';
import { voteLeadOf } from './palette.mjs';
import { setHidden } from '../state-helpers.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */
/** @typedef {import('../../app/election-manager.js').ResultCandidate} ResultCandidate */
/** @typedef {import('../../app/election-manager.js').ElectionFeature} ElectionFeature */

export class HoverCardMethods {
  // ------------------------------------------------------------------ hover cards
  // A pointer over a constituency, or over one seat dot, gets a summary card (views/election-hover-card.mjs;
  // map UI review 28 Nov 2026, item 6). Touch screens have no hover: a tap opens the results, as before.

  /**
   * Whether this device hovers: a mouse or a trackpad, not a finger.
   * @this {ElectionManager}
   */
  canHoverCards() {
    return typeof window.matchMedia !== 'function' || window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  }

  /**
   * Listen once for the feature under the pointer (the adapter's onFeatureHover) and for the pointer
   * itself, which the area card follows. The map lives as long as the page, as does this manager.
   * @this {ElectionManager}
   */
  bindHoverCards() {
    if (this.hoverCardsBound) return;
    const adapter = /** @type {{ onFeatureHover?: ((hover: { mapId: string, feature: ElectionFeature | null } | null) => void) | null }} */ (/** @type {unknown} */ (this.mapController));
    const map = this.mapController?.map;
    if (!adapter || !map) return;
    this.hoverCardsBound = true;
    adapter.onFeatureHover = (hover) => this.onAreaHover(hover);
    map.on('mousemove', (/** @type {{ point: { x: number, y: number } }} */ event) => {
      this.hoverPoint = { x: event.point.x, y: event.point.y };
      if (this.hoverCardKind === 'area') this.positionHoverCard(this.hoverPoint);
    });
    map.on('movestart', () => this.hideHoverCard());
    map.getContainer().addEventListener('mouseleave', () => this.hideHoverCard());
  }

  /**
   * The feature under the pointer changed: the card of its contest, or none.
   * @param {{ mapId: string, feature: ElectionFeature | null } | null} hover
   * @this {ElectionManager}
   */
  onAreaHover(hover) {
    // A seat dot's card wins while the pointer is on the dot (the area under it is hovered too).
    if (this.hoverCardKind === 'seat') return;
    if (!hover?.feature || !this.activeBundle || this.niLocal?.active || !this.canHoverCards()) {
      if (this.hoverCardKind === 'area') this.hideHoverCard();
      return;
    }
    const feature = /** @type {ElectionFeature} */ ({ ...hover.feature, mapId: hover.mapId });
    const find = () => this.findResultForFeature(this.resultsByLayer.get(hover.mapId)
      || this.resultsByLayer.get(this.activeBundle?.layerId || '')
      || this.resultsByLayer.get(this.activeBundle?.sourceMapId || ''), feature);
    // A grouped entry: the area is its own member's, read without switching the pane to it.
    const member = this.activeGroup ? withMethods(this).groupMemberForFeature(feature) : null;
    const result = member ? withMethods(this).withGroupMember(member, find) : find();
    if (!result) {
      if (this.hoverCardKind === 'area') this.hideHoverCard();
      return;
    }
    this.showAreaHoverCard(result, { point: this.hoverPoint || null });
  }

  /**
   * A party as a card shows it. @param {string} party
   * @this {ElectionManager}
   */
  hoverCardParty(party) {
    return {
      label: party ? (partyAbbreviation(party, this.activeBundle?.date) || party) : '',
      name: party ? (partyFullName(party, this.activeBundle?.date) || party) : 'No party label',
      colour: this.mainPanePartyColour(party)
    };
  }

  /**
   * Show a contest's card at the pointer, or beside an element (a focused seat group).
   * @param {BundleResult} result
   * @param {{ point?: { x: number, y: number } | null, anchor?: HTMLElement | null }} [where]
   * @this {ElectionManager}
   */
  showAreaHoverCard(result, { point = null, anchor = null } = {}) {
    if (!anchor && !this.canHoverCards()) return;
    const key = `area:${normalizeName(result.matchName || result.constituency || '')}`;
    const card = this.ensureHoverCard();
    if (!card) return;
    if (this.hoverCardKey !== key) {
      const model = constituencyCardModel(result, { describe: (party) => this.hoverCardParty(party), stv: isStvResult(result), winners: this.seatCandidatesForResult(result), lead: this.activeMode === 'topVotes' ? voteLeadOf(result) : null });
      card.innerHTML = constituencyCardHtml(model);
      this.hoverCardKey = key;
    }
    this.hoverCardKind = HOVER_CARD.check('area');
    card.dataset['card'] = this.hoverCardKind;
    setHidden(card, false);
    this.positionHoverCard(anchor ? this.anchorPoint(anchor) : point);
  }

  /**
   * Show one seat's card beside its dot.
   * @param {ResultCandidate} seat
   * @param {BundleResult} result
   * @param {HTMLElement} dot
   * @this {ElectionManager}
   */
  showSeatHoverCard(seat, result, dot) {
    if (!this.canHoverCards()) return;
    const card = this.ensureHoverCard();
    if (!card) return;
    const stv = isStvResult(result);
    const stages = stv ? this.countStages(result) : null;
    const model = seatCardModel(seat, result, {
      describe: (party) => this.hoverCardParty(party),
      stv,
      stageOf: stages?.displayCountForRaw,
      totalCounts: stages && stages.rawCountNumbers.length ? stages.totalCountCount : null
    });
    card.innerHTML = seatCardHtml(model);
    this.hoverCardKey = `seat:${seat.name || ''}:${result.constituency || ''}`;
    this.hoverCardKind = HOVER_CARD.check('seat');
    card.dataset['card'] = this.hoverCardKind;
    setHidden(card, false);
    this.positionHoverCard(this.anchorPoint(dot));
  }

  /**
   * Hide the card (only the given one, when one is named).
   * @param {import('./panel-model.mjs').HoverCard} [kind]
   * @this {ElectionManager}
   */
  hideHoverCard(kind) {
    if (kind && this.hoverCardKind !== kind) return;
    const card = document.getElementById('electionHoverCard');
    if (card) setHidden(card, true);
    this.hoverCardKind = HOVER_CARD.check('none');
    this.hoverCardKey = '';
  }

  /**
   * The card's element, in the map's container (it is drawn over the map, never takes the pointer).
   * @this {ElectionManager}
   */
  ensureHoverCard() {
    const container = this.mapController?.map?.getContainer?.();
    if (!container) return null;
    let card = /** @type {HTMLElement | null} */ (container.querySelector('#electionHoverCard'));
    if (!card) {
      card = document.createElement('div');
      card.id = 'electionHoverCard';
      card.className = 'test2-hover-card';
      card.setAttribute('role', 'tooltip');
      setHidden(card, true);
      container.appendChild(card);
    }
    return card;
  }

  /**
   * An element's right-hand middle in the map container's coordinates, where its card goes.
   * @param {HTMLElement} element
   * @this {ElectionManager}
   */
  anchorPoint(element) {
    const box = element.getBoundingClientRect();
    const host = /** @type {HTMLElement} */ (this.mapController.map.getContainer()).getBoundingClientRect();
    return { x: box.right - host.left - 6, y: box.top + box.height / 2 - host.top - 6 };
  }

  /**
   * Keep the card beside the point and inside the map.
   * @param {{ x: number, y: number } | null} point
   * @this {ElectionManager}
   */
  positionHoverCard(point) {
    const card = document.getElementById('electionHoverCard');
    const container = this.mapController?.map?.getContainer?.();
    if (!card || card.hidden || !container || !point) return;
    const { left, top } = hoverCardPosition(point, { width: card.offsetWidth, height: card.offsetHeight }, { width: container.clientWidth, height: container.clientHeight });
    card.style.transform = `translate(${left}px, ${top}px)`;
  }
}
