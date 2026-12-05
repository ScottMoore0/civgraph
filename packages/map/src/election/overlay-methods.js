/**
 * The election's overlays on the map (seam E9): drawing and removing them, the vote bars, the
 * recall labels, the collision filter (and its worker), and the features' centres.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { normalizeName, resultKeys } from './result-match.mjs';
import { MAP_COLOURS } from '../views/colours.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */
/** @typedef {import('../../app/election-manager.js').MapLibreMap} MapLibreMap */
/** @typedef {import('../../app/election-manager.js').GeoBounds} GeoBounds */
/** @typedef {import('../../app/election-manager.js').SeatCircleGroup} SeatCircleGroup */
/** @typedef {import('../../app/election-manager.js').ProjectedSeatGroup} ProjectedSeatGroup */
/** @typedef {import('../../app/election-manager.js').PixelBounds} PixelBounds */

const VOTE_BAR_SOURCE_ID = 'test2-election-vote-bar-source';

const VOTE_BAR_LAYER_ID = 'test2-election-vote-bar-layer';

const RECALL_LABEL_SOURCE_ID = 'test2-election-recall-label-source';

const RECALL_LABEL_LAYER_ID = 'test2-election-recall-label-layer';

const SEAT_CIRCLE_COLLISION_MARGIN = 4;

const SEAT_CIRCLE_MIN_TOTAL_EXTENT = 120;

/**
 * @param {MapLibreMap | null | undefined} map
 * @param {GeoBounds | null | undefined} bounds
 * @returns {PixelBounds | null}
 */
function projectAnchorBounds(map, bounds) {
  const west = Number(bounds?.west);
  const south = Number(bounds?.south);
  const east = Number(bounds?.east);
  const north = Number(bounds?.north);
  if (!map || ![west, south, east, north].every(Number.isFinite)) return null;
  const ne = map.project([east, north]);
  const sw = map.project([west, south]);
  return {
    minX: Math.min(ne.x, sw.x),
    maxX: Math.max(ne.x, sw.x),
    minY: Math.min(ne.y, sw.y),
    maxY: Math.max(ne.y, sw.y)
  };
}

/**
 * @param {{ x: number, y: number }} point
 * @returns {PixelBounds}
 */
function pointPixelBounds(point) {
  return {
    minX: point.x,
    maxX: point.x,
    minY: point.y,
    maxY: point.y
  };
}

/**
 * @param {PixelBounds | null | undefined} a
 * @param {PixelBounds | null | undefined} b
 * @returns {PixelBounds | null | undefined}
 */
function mergePixelBounds(a, b) {
  if (!b) return a;
  if (!a) return { ...b };
  return {
    minX: Math.min(a.minX, b.minX),
    maxX: Math.max(a.maxX, b.maxX),
    minY: Math.min(a.minY, b.minY),
    maxY: Math.max(a.maxY, b.maxY)
  };
}

/** @param {BundleResult} [result] */
function recallTriggered(result = {}) {
  const petition = result.recallPetition || {};
  if (typeof petition.triggered === 'boolean') return petition.triggered;
  const signed = Number(petition.signed ?? petition.signatures ?? result.leadingVotes);
  const threshold = Number(petition.threshold ?? petition.required);
  return Number.isFinite(signed) && Number.isFinite(threshold) ? signed >= threshold : false;
}

export class OverlayMethods {
  /** @this {ElectionManager} */
  async renderElectionOverlay() {
    this.bindHoverCards();
    this.removeElectionOverlays();
    if (!this.activeBundle || this.niLocal?.active) return;
    // Seat circles and vote bars are anchored to boundaries; a results-only election has none.
    if (this.activeEntry?.resultsOnly) return;
    if (this.shouldRenderRecallLabels()) {
      await this.renderRecallLabels();
      return;
    }
    if (!this.shouldRenderElectionOverlays()) return;
    this.bindOverlayRefresh();
    if (this.overlayMode === 'bars') {
      await this.renderVoteBars();
    } else {
      await this.renderSeatCircles();
    }
    // The legend's seat-dot line depends on the dots having been drawn.
    this.app.updateMapLegend?.();
  }

  /** @this {ElectionManager} */
  removeElectionOverlays() {
    this.removeSeatCircles();
    this.removeVoteBars();
    this.removeRecallLabels();
  }

  /** @this {ElectionManager} */
  async renderVoteBars() {
    if (!this.activeBundle || !this.shouldRenderElectionOverlays()) return;
    const index = await this.loadFeatureIndex();
    const centres = this.buildFeatureCentreLookup(index?.items || []);
    /** @type {import('geojson').Feature[]} */
    const features = [];
    for (const result of this.activeBundle.results || []) {
      const center = result.anchor?.center || this.findCentreForResult(centres, result);
      if (!center) continue;
      const lng = Number(center[0]);
      const lat = Number(center[1]);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
      const share = Math.max(8, Math.min(80, Number(result.leadingPct || result.majorityPct || 0)));
      const lngScale = Math.max(0.35, Math.cos(lat * Math.PI / 180));
      const halfLength = (0.008 + share * 0.00055) / lngScale;
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [lng - halfLength, lat],
            [lng + halfLength, lat]
          ]
        },
        properties: {
          constituency: result.constituency || result.matchName || '',
          party: result.leadingParty || result.winnerParty || '',
          colour: this.mainPanePartyColour(result.leadingParty || result.winnerParty),
          share,
          resultKey: normalizeName(result.matchName || result.constituency || '')
        }
      });
    }
    if (!features.length) return;
    const map = this.mapController.map;
    /** @type {import('geojson').FeatureCollection} */
    const data = { type: 'FeatureCollection', features };
    if (map.getSource(VOTE_BAR_SOURCE_ID)) {
      /** @type {import('maplibre-gl').GeoJSONSource} */ (map.getSource(VOTE_BAR_SOURCE_ID)).setData(data);
    } else {
      map.addSource(VOTE_BAR_SOURCE_ID, { type: 'geojson', data });
    }
    // The tests read the data back from the source.
    /** @type {{ _data?: unknown }} */ (/** @type {unknown} */ (map.getSource(VOTE_BAR_SOURCE_ID)))._data = data;
    if (!map.getLayer(VOTE_BAR_LAYER_ID)) {
      map.addLayer({
        id: VOTE_BAR_LAYER_ID,
        type: 'line',
        source: VOTE_BAR_SOURCE_ID,
        paint: {
          'line-color': ['coalesce', ['get', 'colour'], MAP_COLOURS.partyGrey],
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 4, 9, 8, 12, 13],
          'line-opacity': 0.92
        },
        layout: {
          'line-cap': 'round'
        }
      });
    }
    if (!this.voteBarClickBound) {
      this.voteBarClickBound = true;
      map.on('click', VOTE_BAR_LAYER_ID, (event) => {
        const key = event.features?.[0]?.properties?.['resultKey'];
        const result = (this.activeBundle?.results || []).find((item) => normalizeName(item.matchName || item.constituency) === key);
        if (result) this.renderPanel(result);
      });
      map.on('mouseenter', VOTE_BAR_LAYER_ID, () => { this.mapController?.setMapCursor?.('pointer'); });
      map.on('mouseleave', VOTE_BAR_LAYER_ID, () => { this.mapController?.setMapCursor?.(''); });
    }
  }

  /** @this {ElectionManager} */
  bindOverlayRefresh() {
    const map = this.mapController?.map;
    if (!map || this.overlayRefreshBound) return;
    this.overlayRefreshBound = true;
    const refresh = () => this.scheduleElectionOverlayRefresh();
    const updatePositions = () => this.scheduleSeatCirclePositionUpdate();
    map.on('move', updatePositions);
    map.on('zoom', updatePositions);
    map.on('zoomend', refresh);
    map.on('moveend', refresh);
  }

  /** @this {ElectionManager} */
  scheduleElectionOverlayRefresh() {
    if (this.overlayRefreshPending || !this.activeBundle || !this.shouldRenderElectionOverlays()) return;
    this.overlayRefreshPending = true;
    requestAnimationFrame(() => {
      this.overlayRefreshPending = false;
      if (!this.activeBundle || !this.shouldRenderElectionOverlays()) return;
      this.renderElectionOverlay().catch((error) => console.warn('[test2 elections] Overlay refresh failed', error));
    });
  }

  /**
   * @param {SeatCircleGroup[]} [groups]
   * @this {ElectionManager}
   */
  async filterOverlayGroupsByCollisionAsync(groups = []) {
    const fallback = () => this.limitSeatCircleGroups(this.filterOverlayGroupsByCollision(groups));
    const map = this.mapController?.map;
    if (!map || groups.length <= 1) return fallback();
    const worker = this.getOverlayWorker();
    if (!worker) return fallback();
    const projected = groups
      .map((group, index) => {
        const point = map.project(group.center);
        const bounds = projectAnchorBounds(map, group.bounds);
        return {
          index,
          x: point?.x,
          y: point?.y,
          bounds,
          width: group.groupWidth,
          height: group.groupHeight,
          pixelArea: bounds ? Math.abs(bounds.maxX - bounds.minX) * Math.abs(bounds.maxY - bounds.minY) : 0,
          seats: group.seats?.length || 0,
          area: group.area || 0,
          synthetic: Boolean(group.result?.syntheticNonGeographic)
        };
      })
      .filter((group) => Number.isFinite(group.x) && Number.isFinite(group.y));
    if (!projected.length) return [];
    const selectedIndexes = await this.runOverlayWorker(projected, {
      limit: this.getSeatCircleGroupLimit(),
      margin: SEAT_CIRCLE_COLLISION_MARGIN,
      minTotalExtent: SEAT_CIRCLE_MIN_TOTAL_EXTENT
    }).catch(() => null);
    if (!Array.isArray(selectedIndexes)) return fallback();
    return /** @type {SeatCircleGroup[]} */ (selectedIndexes.map((index) => groups[index]).filter(Boolean));
  }

  /** @this {ElectionManager} */
  getOverlayWorker() {
    if (this.overlayWorker) return this.overlayWorker;
    if (typeof Worker === 'undefined') return null;
    try {
      const worker = new Worker('/app/src/overlay-worker.js', { type: 'module' });
      worker.addEventListener('message', (event) => {
        const { id, selectedIndexes } = event.data || {};
        const callback = this.overlayWorkerCallbacks.get(id);
        if (!callback) return;
        clearTimeout(callback.timer);
        this.overlayWorkerCallbacks.delete(id);
        callback.resolve(selectedIndexes || []);
      });
      worker.addEventListener('error', (event) => {
        for (const [id, callback] of this.overlayWorkerCallbacks) {
          clearTimeout(callback.timer);
          callback.reject(event.error || new Error('Election overlay worker failed'));
          this.overlayWorkerCallbacks.delete(id);
        }
        this.overlayWorker?.terminate?.();
        this.overlayWorker = null;
      });
      this.overlayWorker = worker;
      return worker;
    } catch {
      this.overlayWorker = null;
      return null;
    }
  }

  /**
   * @param {Array<Record<string, unknown>>} groups
   * @param {{ limit: number, margin: number, minTotalExtent: number }} options
   * @returns {Promise<number[]>}  the indexes of the groups to draw
   * @this {ElectionManager}
   */
  runOverlayWorker(groups, options) {
    const worker = this.getOverlayWorker();
    if (!worker) return Promise.reject(new Error('Election overlay worker unavailable'));
    const id = ++this.overlayWorkerSeq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.overlayWorkerCallbacks.delete(id);
        reject(new Error('Election overlay worker timed out'));
      }, 700);
      this.overlayWorkerCallbacks.set(id, { resolve, reject, timer });
      worker.postMessage({
        id,
        type: 'filterSeatCircleGroups',
        groups,
        options
      });
    });
  }

  /**
   * @param {SeatCircleGroup[]} [groups]
   * @returns {Array<SeatCircleGroup | ProjectedSeatGroup>}
   * @this {ElectionManager}
   */
  filterOverlayGroupsByCollision(groups = []) {
    const map = this.mapController?.map;
    if (!map || groups.length <= 1) return groups;
    const projected = groups
      .map((group) => {
        const point = map.project(group.center);
        const bounds = projectAnchorBounds(map, group.bounds);
        return {
          ...group,
          point,
          bounds,
          width: group.groupWidth,
          height: group.groupHeight,
          pixelArea: bounds ? Math.abs(bounds.maxX - bounds.minX) * Math.abs(bounds.maxY - bounds.minY) : 0
        };
      })
      .filter((group) => Number.isFinite(group.point?.x) && Number.isFinite(group.point?.y));
    if (!projected.length) return [];
    const totalBounds = projected.reduce((acc, group) => mergePixelBounds(acc, group.bounds || pointPixelBounds(group.point)), /** @type {PixelBounds | null | undefined} */ (null));
    if (!totalBounds
      || Math.abs(totalBounds.maxX - totalBounds.minX) < SEAT_CIRCLE_MIN_TOTAL_EXTENT
      || Math.abs(totalBounds.maxY - totalBounds.minY) < SEAT_CIRCLE_MIN_TOTAL_EXTENT) {
      return [];
    }
    /** @type {typeof projected} */
    const placed = [];
    /** @type {typeof projected} */
    const visible = [];
    for (const group of projected.sort((a, b) => {
      const syntheticDelta = Number(Boolean(b.result?.syntheticNonGeographic)) - Number(Boolean(a.result?.syntheticNonGeographic));
      return syntheticDelta || b.pixelArea - a.pixelArea;
    })) {
      const myHalfW = group.width / 2 + SEAT_CIRCLE_COLLISION_MARGIN;
      const myHalfH = group.height / 2 + SEAT_CIRCLE_COLLISION_MARGIN;
      const overlaps = placed.some((existing) => {
        const otherHalfW = existing.width / 2 + SEAT_CIRCLE_COLLISION_MARGIN;
        const otherHalfH = existing.height / 2 + SEAT_CIRCLE_COLLISION_MARGIN;
        return Math.abs(group.point.x - existing.point.x) < (myHalfW + otherHalfW)
          && Math.abs(group.point.y - existing.point.y) < (myHalfH + otherHalfH);
      });
      if (overlaps) continue;
      placed.push(group);
      visible.push(group);
    }
    return visible;
  }

  /** @this {ElectionManager} */
  removeVoteBars() {
    const map = this.mapController?.map;
    if (!map) return;
    if (map.getLayer(VOTE_BAR_LAYER_ID)) map.removeLayer(VOTE_BAR_LAYER_ID);
    if (map.getSource(VOTE_BAR_SOURCE_ID)) map.removeSource(VOTE_BAR_SOURCE_ID);
  }

  /** @this {ElectionManager} */
  async renderRecallLabels() {
    if (!this.activeBundle || !this.shouldRenderRecallLabels()) return;
    const index = await this.loadFeatureIndex();
    const centres = this.buildFeatureCentreLookup(index?.items || []);
    /** @type {import('geojson').Feature[]} */
    const features = [];
    for (const result of this.activeBundle.results || []) {
      const center = result.anchor?.center || this.findCentreForResult(centres, result);
      if (!center) continue;
      const triggered = recallTriggered(result);
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: center },
        properties: {
          label: result.recallPetition?.['outcome'] || (triggered ? 'By-election triggered' : 'Petition not successful'),
          resultKey: normalizeName(result.matchName || result.constituency || '')
        }
      });
    }
    if (!features.length) return;
    const map = this.mapController.map;
    /** @type {import('geojson').FeatureCollection} */
    const data = { type: 'FeatureCollection', features };
    if (map.getSource(RECALL_LABEL_SOURCE_ID)) {
      /** @type {import('maplibre-gl').GeoJSONSource} */ (map.getSource(RECALL_LABEL_SOURCE_ID)).setData(data);
    } else {
      map.addSource(RECALL_LABEL_SOURCE_ID, { type: 'geojson', data });
    }
    // The tests read the data back from the source.
    /** @type {{ _data?: unknown }} */ (/** @type {unknown} */ (map.getSource(RECALL_LABEL_SOURCE_ID)))._data = data;
    if (!map.getLayer(RECALL_LABEL_LAYER_ID)) {
      map.addLayer({
        id: RECALL_LABEL_LAYER_ID,
        type: 'symbol',
        source: RECALL_LABEL_SOURCE_ID,
        layout: {
          'text-field': ['get', 'label'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 5, 11, 9, 13, 12, 15],
          'text-anchor': 'center',
          'text-allow-overlap': false
        },
        paint: {
          'text-color': MAP_COLOURS.labelText,
          'text-halo-color': MAP_COLOURS.labelHalo,
          'text-halo-width': 2
        }
      });
    }
    if (!this.recallLabelClickBound) {
      this.recallLabelClickBound = true;
      map.on('click', RECALL_LABEL_LAYER_ID, (event) => {
        const key = event.features?.[0]?.properties?.['resultKey'];
        const result = (this.activeBundle?.results || []).find((item) => normalizeName(item.matchName || item.constituency) === key);
        if (result) this.renderPanel(result);
      });
      map.on('mouseenter', RECALL_LABEL_LAYER_ID, () => { this.mapController?.setMapCursor?.('pointer'); });
      map.on('mouseleave', RECALL_LABEL_LAYER_ID, () => { this.mapController?.setMapCursor?.(''); });
    }
  }

  /** @this {ElectionManager} */
  removeRecallLabels() {
    const map = this.mapController?.map;
    if (!map) return;
    if (map.getLayer(RECALL_LABEL_LAYER_ID)) map.removeLayer(RECALL_LABEL_LAYER_ID);
    if (map.getSource(RECALL_LABEL_SOURCE_ID)) map.removeSource(RECALL_LABEL_SOURCE_ID);
  }

  /** @this {ElectionManager} */
  shouldRenderElectionOverlays() {
    if (this.isAreaResultsGeographyMode()) return false;
    const body = normalizeName(this.activeBundle?.body || this.activeEntry?.body || '');
    const type = normalizeName(this.activeBundle?.type || this.activeEntry?.type || '');
    return !body.includes('referendum') && !body.includes('recall petition') && !type.includes('referendum') && !type.includes('recall');
  }

  /** @this {ElectionManager} */
  shouldRenderRecallLabels() {
    const body = normalizeName(this.activeBundle?.body || this.activeEntry?.body || '');
    const type = normalizeName(this.activeBundle?.type || this.activeEntry?.type || '');
    return body.includes('recall petition') || type.includes('recall') || Boolean((this.activeBundle?.results || []).some((result) => result.recallPetition));
  }

  /**
   * @param {Array<{ center?: unknown, name?: unknown, label?: unknown, title?: unknown, aliases?: unknown[] }>} items
   * @this {ElectionManager}
   */
  buildFeatureCentreLookup(items) {
    const centres = new Map();
    for (const item of items) {
      const center = Array.isArray(item.center) ? item.center : null;
      if (!center || center.length < 2) continue;
      for (const key of [item.name, item.label, item.title, ...(item.aliases || [])].map(normalizeName).filter(Boolean)) {
        if (!centres.has(key)) centres.set(key, center);
      }
    }
    return centres;
  }

  /**
   * @param {Map<string, [number, number]>} centres
   * @param {BundleResult} result
   * @this {ElectionManager}
   */
  findCentreForResult(centres, result) {
    for (const key of resultKeys(result)) {
      const center = centres.get(key);
      if (center) return center;
    }
    return null;
  }
}
