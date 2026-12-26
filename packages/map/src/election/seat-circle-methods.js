/**
 * The seat circles on the map (seam E9): each contest's or council's seats as coloured dots,
 * grouped, limited and kept in place as the map moves.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { normalizeName } from './result-match.mjs';
import { partyFullName } from '../../../core/src/party-names.mjs';
import maplibregl from 'maplibre-gl';
import { LOCAL_MODE } from './panel-model.mjs';
import { buildPartySummary, extractElected, seatPositions } from '../../../core/src/election-domain.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionEntry} ElectionEntry */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */
/** @typedef {import('../../app/election-manager.js').GeoBounds} GeoBounds */
/** @typedef {import('../../app/election-manager.js').ResultCandidate} ResultCandidate */
/** @typedef {import('../../app/election-manager.js').SeatCircleGroup} SeatCircleGroup */
/** @typedef {import('../../app/election-manager.js').LocalSeatGroup} LocalSeatGroup */

const SEAT_SOURCE_ID = 'test2-election-seat-source';

const SEAT_HALO_LAYER_ID = 'test2-election-seat-halo-layer';

const SEAT_LAYER_ID = 'test2-election-seat-layer';

const SEAT_OVERLAY_ID = 'test2-election-seat-overlay';

const SEAT_CIRCLE_SIZE = 12;

const SEAT_CIRCLE_SPACING = SEAT_CIRCLE_SIZE + 1;

const SYNTHETIC_ELECTION_LABEL_HEIGHT = 18;

const SEAT_CIRCLE_GROUP_LIMIT_DESKTOP = 260;

const SEAT_CIRCLE_GROUP_LIMIT_TABLET = 160;

const SEAT_CIRCLE_GROUP_LIMIT_MOBILE = 90;

/**
 * @param {GeoBounds | null | undefined} a
 * @param {GeoBounds | null | undefined} b
 * @returns {GeoBounds | null | undefined}
 */
function mergeGeoBounds(a, b) {
  if (!b) return a;
  if (!a) return { ...b };
  const west = Math.min(Number(a.west), Number(b.west));
  const south = Math.min(Number(a.south), Number(b.south));
  const east = Math.max(Number(a.east), Number(b.east));
  const north = Math.max(Number(a.north), Number(b.north));
  if (![west, south, east, north].every(Number.isFinite)) return a || b || null;
  return { west, south, east, north };
}

/**
 * @param {GeoBounds | null | undefined} bounds
 * @returns {[number, number] | null}
 */
function geoBoundsCenter(bounds) {
  const west = Number(bounds?.west);
  const south = Number(bounds?.south);
  const east = Number(bounds?.east);
  const north = Number(bounds?.north);
  if (![west, south, east, north].every(Number.isFinite)) return null;
  return [(west + east) / 2, (south + north) / 2];
}

export class SeatCircleMethods {
  /** @this {ElectionManager} */
  async renderSeatCircles() {
    const started = performance.now();
    this.lastSeatCircleRenderMs = 0;
    if (!this.activeBundle || !this.shouldRenderElectionOverlays()) return;
    const index = await this.loadFeatureIndex();
    const centres = this.buildFeatureCentreLookup(index?.items || []);
    const map = this.mapController.map;
    const groups = this.buildSeatCircleGroups(centres);
    const visibleGroups = await this.filterOverlayGroupsByCollisionAsync(groups);
    const overlay = this.ensureSeatCircleOverlay();
    if (!overlay) return;
    overlay.innerHTML = '';
    this.removeLegacySeatCircleLayers();
    this.removeSeatCircleMarkers();
    this.seatCircleOverlayState = { groups: [], dotCount: 0 };

    for (const group of visibleGroups) {
      const { result, center, seats, positions, groupWidth, groupHeight } = group;
      const projected = map.project(center);
      if (!Number.isFinite(projected?.x) || !Number.isFinite(projected?.y)) continue;
      const minX = Math.min(...positions.map((point) => point.x));
      const minY = Math.min(...positions.map((point) => point.y));
      const maxX = Math.max(...positions.map((point) => point.x));
      const dotWidth = maxX - minX + SEAT_CIRCLE_SIZE;
      const dotOffsetX = Math.max(0, (groupWidth - dotWidth) / 2);
      const dotOffsetY = result.syntheticNonGeographic ? SYNTHETIC_ELECTION_LABEL_HEIGHT + 4 : 0;
      const resultKey = normalizeName(result.matchName || result.constituency || '');
      const aggregateType = result.aggregateType || '';
      const seatGroup = document.createElement('div');
      seatGroup.className = `election-seat-circle test2-election-seat-circle${result.syntheticNonGeographic ? ' test2-election-seat-circle--synthetic' : ''}`;
      seatGroup.tabIndex = 0;
      seatGroup.role = 'button';
      seatGroup.dataset['resultKey'] = resultKey;
      seatGroup.dataset['aggregateType'] = aggregateType;
      seatGroup.dataset['constituency'] = result.constituency || result.matchName || '';
      seatGroup.dataset['lng'] = String(center[0]);
      seatGroup.dataset['lat'] = String(center[1]);
      seatGroup.dataset['nonGeographic'] = result.syntheticNonGeographic ? 'true' : 'false';
      // The seats in words too, for a screen reader: what the dots show by colour.
      const seatWords = seats.filter((seat) => seat.name || seat.party).map((seat) => [seat.name, seat.party ? `(${partyFullName(seat.party, this.activeBundle?.date) || seat.party})` : ''].filter(Boolean).join(' ')).join(', ');
      const area = result.constituency || result.matchName;
      let label = area ? `Show election result for ${area}` : 'Show election result for selected constituency';
      if (seatWords) label = area ? `Show election result for ${area}: ${seatWords}` : `Show election result for selected constituency: ${seatWords}`;
      seatGroup.setAttribute('aria-label', label);
      seatGroup.style.width = `${groupWidth}px`;
      seatGroup.style.height = `${groupHeight}px`;

      const inner = document.createElement('div');
      inner.className = 'seat-group';
      inner.style.position = 'relative';
      inner.style.width = `${groupWidth}px`;
      inner.style.height = `${groupHeight}px`;

      if (result.syntheticNonGeographic) {
        const label = document.createElement('div');
        label.className = 'test2-election-synthetic-label';
        label.textContent = result.featureName || result.matchName || result.constituency || 'Non-geographical constituency';
        label.title = 'Non-geographical constituency';
        label.style.position = 'absolute';
        label.style.left = '0';
        label.style.top = '0';
        label.style.width = `${groupWidth}px`;
        inner.appendChild(label);
      }

      seats.forEach((seat, indexWithinResult) => {
        const position = positions[indexWithinResult];
        if (!position) return;
        const dot = document.createElement('div');
        dot.className = 'seat-dot test2-election-seat-dot';
        dot.style.position = 'absolute';
        dot.style.left = `${dotOffsetX + position.x - minX}px`;
        dot.style.top = `${dotOffsetY + position.y - minY}px`;
        dot.style.width = `${SEAT_CIRCLE_SIZE}px`;
        dot.style.height = `${SEAT_CIRCLE_SIZE}px`;
        dot.style.background = seat.colour || this.mainPanePartyColour(seat.party || result.winnerParty || result.leadingParty);
        // A styled card on hover (seatHoverCard), not the browser's slow title.
        dot.addEventListener('mouseenter', () => this.showSeatHoverCard(seat, result, dot));
        dot.addEventListener('mouseleave', () => this.hideHoverCard('seat'));
        inner.appendChild(dot);
      });

      seatGroup.appendChild(inner);
      // Keyboard focus shows the constituency's card, as hovering its area does.
      seatGroup.addEventListener('focus', () => this.showAreaHoverCard(result, { anchor: seatGroup }));
      seatGroup.addEventListener('blur', () => this.hideHoverCard());
      const activate = () => this.handleSeatCircleActivation(resultKey, aggregateType);
      seatGroup.addEventListener('click', activate);
      seatGroup.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          activate();
        }
      });

      const marker = new maplibregl.Marker({ element: seatGroup, anchor: 'center' })
        .setLngLat(center)
        .addTo(map);
      this.seatCircleMarkers.push(marker);
      this.seatCircleOverlayState.groups.push({
        key: resultKey,
        aggregateType,
        constituency: result.constituency || result.matchName || '',
        seats: seats.length,
        lng: Number(center[0]),
        lat: Number(center[1]),
        width: groupWidth,
        height: groupHeight,
        x: projected.x,
        y: projected.y
      });
      this.seatCircleOverlayState.dotCount += seats.length;
    }
    this.lastSeatCircleRenderMs = Math.round(performance.now() - started);
  }

  /** @this {ElectionManager} */
  ensureSeatCircleOverlay() {
    if (this.seatCircleOverlay?.isConnected) return this.seatCircleOverlay;
    const container = this.mapController?.map?.getContainer?.() || document.getElementById('map');
    if (!container) return null;
    const overlay = document.createElement('div');
    overlay.id = SEAT_OVERLAY_ID;
    overlay.className = 'test2-election-seat-overlay';
    // A label on a plain div is not read out; as a group it names what it holds.
    overlay.setAttribute('role', 'group');
    overlay.setAttribute('aria-label', 'Election seat circles');
    container.appendChild(overlay);
    this.seatCircleOverlay = overlay;
    return overlay;
  }

  /**
   * @param {string} key
   * @param {string} [aggregateType]
   * @this {ElectionManager}
   */
  handleSeatCircleActivation(key, aggregateType = '') {
    if (aggregateType === 'council' || aggregateType === 'district') {
      this.activeLocalMode = LOCAL_MODE.check('district');
      const result = this.findCouncilAggregateResultByName(key);
      this.renderPanel(result || null, 'party');
      this.app.updateURLState();
      return;
    }
    const result = (this.activeBundle?.results || []).find((item) => normalizeName(item.matchName || item.constituency) === key);
    if (result) this.renderPanel(result);
  }

  /** @this {ElectionManager} */
  removeLegacySeatCircleLayers() {
    const map = this.mapController?.map;
    if (!map) return;
    if (map.getLayer(SEAT_LAYER_ID)) map.removeLayer(SEAT_LAYER_ID);
    if (map.getLayer(SEAT_HALO_LAYER_ID)) map.removeLayer(SEAT_HALO_LAYER_ID);
    if (map.getSource(SEAT_SOURCE_ID)) map.removeSource(SEAT_SOURCE_ID);
  }

  /** @this {ElectionManager} */
  getSeatCircleOverlayState() {
    return {
      groups: [...(this.seatCircleOverlayState?.groups || [])],
      dotCount: Number(this.seatCircleOverlayState?.dotCount || 0)
    };
  }

  /** @this {ElectionManager} */
  async waitForSeatCircleOverlay() {
    if (this.seatCircleMarkers?.length || this.seatCircleOverlayState?.dotCount) return this.getSeatCircleOverlayState();
    await this.renderSeatCircles();
    return this.getSeatCircleOverlayState();
  }

  /** @this {ElectionManager} */
  removeSeatCircles() {
    this.removeLegacySeatCircleLayers();
    this.removeSeatCircleMarkers();
    if (this.seatCircleOverlay) {
      this.seatCircleOverlay.remove();
      this.seatCircleOverlay = null;
    }
    this.seatCircleOverlayState = { groups: [], dotCount: 0 };
  }

  /** @this {ElectionManager} */
  removeSeatCircleMarkers() {
    for (const marker of this.seatCircleMarkers || []) marker.remove();
    /** The manager's field, as its constructor types it. @type {import('maplibre-gl').Marker[]} */
    this.seatCircleMarkers = [];
  }

  /**
   * @param {Map<string, [number, number]>} centres
   * @returns {SeatCircleGroup[]}
   * @this {ElectionManager}
   */
  buildSeatCircleGroups(centres) {
    if (this.activeBundle?.bodyGroup === 'local-government' && this.activeLocalMode === 'district') {
      return this.buildLocalAggregateSeatCircleGroups(centres);
    }
    // filter(Boolean) leaves only groups, here and in the councils' below.
    return /** @type {SeatCircleGroup[]} */ ((this.activeBundle?.results || [])
      .map((result) => this.createSeatCircleGroup(result, this.seatCandidatesForResult(result), result.anchor?.center || this.findCentreForResult(centres, result), result.anchor?.bounds || null, Number(result.anchor?.area || 0)))
      .filter(Boolean));
  }

  /**
   * @param {Map<string, [number, number]>} centres
   * @returns {SeatCircleGroup[]}
   * @this {ElectionManager}
   */
  buildLocalAggregateSeatCircleGroups(centres) {
    /** @type {Map<string, LocalSeatGroup>} */
    const byBody = new Map();
    for (const result of this.activeBundle?.results || []) {
      const key = this.localBodyCount() > 1 ? (result.localBody || 'Unknown council') : (/** @type {ElectionEntry} */ (this.activeBundle).displayTitle || /** @type {ElectionEntry} */ (this.activeBundle).body || 'District');
      if (!byBody.has(key)) {
        byBody.set(key, {
          result: {
            constituency: key,
            matchName: key,
            localBody: key,
            aggregateType: this.localBodyCount() > 1 ? 'council' : 'district',
            winnerParty: '',
            leadingParty: ''
          },
          results: [],
          seats: [],
          bounds: null,
          centerAccumulator: { lng: 0, lat: 0, weight: 0 },
          area: 0
        });
      }
      const group = /** @type {LocalSeatGroup} */ (byBody.get(key));
      group.results.push(result);
      group.seats.push(...this.seatCandidatesForResult(result));
      group.bounds = mergeGeoBounds(group.bounds, result.anchor?.bounds || null);
      const center = result.anchor?.center || this.findCentreForResult(centres, result);
      const weight = Math.max(1, Number(result.anchor?.area || 1));
      if (Array.isArray(center) && center.length >= 2 && Number.isFinite(Number(center[0])) && Number.isFinite(Number(center[1]))) {
        group.centerAccumulator.lng += Number(center[0]) * weight;
        group.centerAccumulator.lat += Number(center[1]) * weight;
        group.centerAccumulator.weight += weight;
      }
      group.area += Number(result.anchor?.area || 0);
    }
    return /** @type {SeatCircleGroup[]} */ ([...byBody.values()].map((group) => {
      const summary = buildPartySummary(group.results)[0] || null;
      const aggregateResult = this.buildCouncilAggregateResult(group.result.constituency || group.result.matchName);
      if (aggregateResult) {
        group.result = {
          ...aggregateResult,
          aggregateType: group.result.aggregateType
        };
      } else {
        group.result.winnerParty = summary?.party || '';
        group.result.leadingParty = summary?.party || '';
      }
      const aggregateCenter = aggregateResult ? this.findCentreForResult(centres, aggregateResult) : null;
      const center = aggregateCenter || geoBoundsCenter(group.bounds) || (group.centerAccumulator.weight
        ? [group.centerAccumulator.lng / group.centerAccumulator.weight, group.centerAccumulator.lat / group.centerAccumulator.weight]
        : null);
      // A centre is [lng, lat].
      return this.createSeatCircleGroup(group.result, group.seats, /** @type {[number, number] | null} */ (center), group.bounds, group.area);
    }).filter(Boolean));
  }

  /**
   * @param {BundleResult} result
   * @param {ResultCandidate[]} seats
   * @param {[number, number] | null | undefined} center
   * @param {GeoBounds | null | undefined} bounds
   * @param {unknown} area
   * @returns {SeatCircleGroup | null}
   * @this {ElectionManager}
   */
  createSeatCircleGroup(result, seats, center, bounds, area) {
    if (!center || !seats?.length) return null;
    const positions = seatPositions(seats.length, SEAT_CIRCLE_SPACING);
    const dotWidth = Math.max(...positions.map((point) => point.x)) - Math.min(...positions.map((point) => point.x)) + SEAT_CIRCLE_SIZE;
    const dotHeight = Math.max(...positions.map((point) => point.y)) - Math.min(...positions.map((point) => point.y)) + SEAT_CIRCLE_SIZE;
    const syntheticLabel = result.syntheticNonGeographic ? (result.featureName || result.matchName || result.constituency || '') : '';
    const syntheticLabelWidth = syntheticLabel ? Math.min(180, Math.max(72, syntheticLabel.length * 6.8 + 16)) : 0;
    const groupWidth = Math.max(dotWidth, syntheticLabelWidth);
    const groupHeight = dotHeight + (syntheticLabel ? SYNTHETIC_ELECTION_LABEL_HEIGHT + 4 : 0);
    return {
      result,
      center,
      bounds,
      seats,
      positions,
      groupWidth,
      groupHeight,
      area: Number(area || 0)
    };
  }

  /**
   * @template {{ result?: BundleResult | null, seats?: unknown[], area?: number }} G
   * @param {G[]} [groups]
   * @returns {G[]}
   * @this {ElectionManager}
   */
  limitSeatCircleGroups(groups = []) {
    const limit = this.getSeatCircleGroupLimit();
    if (groups.length <= limit) return groups;
    return [...groups]
      .sort((a, b) => {
        const syntheticDelta = Number(Boolean(b.result?.syntheticNonGeographic)) - Number(Boolean(a.result?.syntheticNonGeographic));
        const seatsDelta = (b.seats?.length || 0) - (a.seats?.length || 0);
        return syntheticDelta || seatsDelta || (b.area || 0) - (a.area || 0);
      })
      .slice(0, limit);
  }

  /** @this {ElectionManager} */
  getSeatCircleGroupLimit() {
    const width = Number(window.innerWidth || 1024);
    const memory = Number(navigator.deviceMemory || 4);
    return width < 700 || memory <= 2
      ? SEAT_CIRCLE_GROUP_LIMIT_MOBILE
      : (width < 1100 || memory <= 4 ? SEAT_CIRCLE_GROUP_LIMIT_TABLET : SEAT_CIRCLE_GROUP_LIMIT_DESKTOP);
  }

  /** @this {ElectionManager} */
  scheduleSeatCirclePositionUpdate() {
    if (this.seatCirclePositionUpdatePending || !this.seatCircleMarkers?.length) return;
    this.seatCirclePositionUpdatePending = true;
    requestAnimationFrame(() => {
      this.seatCirclePositionUpdatePending = false;
      this.updateSeatCircleOverlayPositions();
    });
  }

  /** @this {ElectionManager} */
  updateSeatCircleOverlayPositions() {
    const map = this.mapController?.map;
    if (!map || !this.seatCircleMarkers?.length) return this.getSeatCircleOverlayState();
    const stateByKey = new Map((this.seatCircleOverlayState?.groups || []).map((group) => [
      `${group.key || ''}|${group.aggregateType || ''}|${group.constituency || ''}`,
      group
    ]));
    for (const marker of this.seatCircleMarkers) {
      const seatGroup = marker.getElement();
      const lng = Number(seatGroup.dataset['lng']);
      const lat = Number(seatGroup.dataset['lat']);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
      const projected = map.project([lng, lat]);
      if (!Number.isFinite(projected?.x) || !Number.isFinite(projected?.y)) continue;
      marker.setLngLat([lng, lat]);
      const key = `${seatGroup.dataset['resultKey'] || ''}|${seatGroup.dataset['aggregateType'] || ''}|${seatGroup.dataset['constituency'] || ''}`;
      const state = stateByKey.get(key);
      if (state) {
        state.x = projected.x;
        state.y = projected.y;
      }
    }
    return this.getSeatCircleOverlayState();
  }

  /** @this {ElectionManager} */
  shouldRenderSeatCircles() {
    return this.shouldRenderElectionOverlays();
  }

  /**
   * @param {BundleResult} result
   * @returns {ResultCandidate[]}
   * @this {ElectionManager}
   */
  seatCandidatesForResult(result) {
    if (!this.shouldRenderElectionOverlays()) return [];
    const elected = extractElected(result);
    if (elected.length) return elected;
    if (Number(result.seatsTotal) === 1 || Number(result.seatsWon) === 1) {
      const winner = (result.candidates || []).find((candidate) => normalizeName(candidate.name) === normalizeName(result.winnerName))
        || (result.candidates || [])[0];
      return [{
        name: result.winnerName || winner?.name || result.leadingName || '',
        party: result.winnerParty || winner?.party || result.leadingParty || '',
        colour: this.mainPanePartyColour(result.winnerParty || winner?.party || result.leadingParty)
      }];
    }
    const seatCount = Math.max(0, Number(result.seatsWon || result.seatsTotal || 0));
    return Array.from({ length: seatCount }, (_, index) => ({
      name: index === 0 ? (result.winnerName || result.leadingName || '') : '',
      party: result.winnerParty || result.leadingParty || '',
      colour: this.mainPanePartyColour(result.winnerParty || result.leadingParty)
    }));
  }
}
