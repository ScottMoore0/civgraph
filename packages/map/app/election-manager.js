import {
  createElectionRenderer
} from '../src/views/election-renderer.mjs';
import { MainElectionPaneContract } from '../src/election-main-pane-contract.mjs';
import {
  compareResults
} from '../../core/src/election-domain.mjs';

import { initPrintedLabels } from '../src/printed-labels.mjs';
import {
  buildCouncilSummary,
  referendumOutcomeRows as modelReferendumOutcomeRows,
  withCouncilDeltas as modelWithCouncilDeltas
} from '../src/election/results-model.mjs';
import {
  fetchElectionManifest
} from '../src/election/transport.mjs';
import {
  createElectionCaches
} from '../src/election/cache.mjs';
import {
  clearedSelection,
  ENTITY_PAGE,
  entityPageFields,
  freshPanelState,
  LOCAL_MODE,
  OVERLAY_MODE,
  HOVER_CARD,
  PANE_SIZE,
  stylingModeFor
} from '../src/election/panel-model.mjs';

import {
  addGroupedYears,
  keptGroupedYearView,
  listedElections
} from '../src/election/grouped-years.mjs';
import { GroupedYearMethods } from '../src/election/grouped-year-methods.js';
import { ElectionGroupMethods } from '../src/election/election-group-methods.js';
import { TransfersSvgMethods } from '../src/election/transfers-svg-methods.js';
import { BundleMethods } from '../src/election/bundle-methods.js';
import { MapStyleMethods } from '../src/election/map-style-methods.js';
import { PaletteMethods } from '../src/election/palette-methods.js';
import { ResultsModelMethods } from '../src/election/results-model-methods.js';
import { LegendMethods } from '../src/election/legend-methods.js';
import { PartyTablesMethods } from '../src/election/party-tables-methods.js';
import { ReferendumTablesMethods } from '../src/election/referendum-tables-methods.js';
import { TableCellsMethods } from '../src/election/table-cells-methods.js';
import { TableControlsMethods } from '../src/election/table-controls-methods.js';
import { CouncilTablesMethods } from '../src/election/council-tables-methods.js';
import { CountTableMethods } from '../src/election/count-table-methods.js';
import { TrendsMethods } from '../src/election/trends-methods.js';
import { PaneMethods } from '../src/election/pane-methods.js';
import { AnimationMethods } from '../src/election/animation-methods.js';
import { EntityPanelMethods } from '../src/election/entity-panel-methods.js';
import { HoverCardMethods } from '../src/election/hover-card-methods.js';
import { GeographyMethods } from '../src/election/geography-methods.js';
import { UrlStateMethods } from '../src/election/url-state-methods.js';
import { OverlayMethods } from '../src/election/overlay-methods.js';
import { SeatCircleMethods } from '../src/election/seat-circle-methods.js';
import { addElectionGroups, withoutGroupMembers } from '../src/election-groups.mjs';
import { ELECTION_LOAD } from '../src/election/load-state.mjs';
import { createFlag, createState, defineFlagFields } from '../src/state-helpers.mjs';
import { installMethods } from '../src/app/install-methods.mjs';
import { shortElectionBody } from '../src/election/pane-format.mjs';
import { withMethods } from '../src/election/manager-this.mjs';
import { countNoun } from '../../core/src/format.js';

/** @typedef {import('../src/election/election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../src/election/election-manager').ElectionHost} ElectionHost */
/** @typedef {import('../src/election/election-manager').ElectionMapController} ElectionMapController */
/** @typedef {import('../src/election/election-manager').ElectionEntry} ElectionEntry */
/** @typedef {import('../src/election/election-manager').ElectionCatalogue} ElectionCatalogue */
/** @typedef {import('../src/election/election-manager').ElectionGeographyMode} ElectionGeographyMode */
/** @typedef {import('../../core/src/election-view-model.mjs').ElectionResult} ElectionResult */
/** @typedef {import('./ni-local-view.js').NiLocalGroupedView} NiLocalGroupedView */
/** @typedef {import('../src/election/election-manager').ElectionGroupState} ElectionGroupState */
/** @typedef {import('../src/election/election-manager').ElectionStyleLayer} ElectionStyleLayer */
/** @typedef {import('../src/election/election-manager').BundleResult} BundleResult */
/** @typedef {import('../src/election/election-manager').EntityPageEntity} EntityPageEntity */
/** @typedef {import('../src/election/results-model.mjs').ResultRow} ResultRow */
/** @typedef {import('../src/election/results-model.mjs').StvCandidate} StvCandidate */
/** @typedef {import('maplibre-gl').Map} MapLibreMap */
/** @typedef {import('../src/election/election-manager').MainLikeTotals} MainLikeTotals */
/**
 * What a party table is drawn from besides its rows: the totals, and the previous election's
 * results or rows its changes are taken against.
 * @typedef {{
 *   referendum?: boolean,
 *   ignoreMainLikeTotals?: boolean,
 *   totals?: MainLikeTotals | null,
 *   previousResults?: ElectionResult[] | null,
 *   previousRows?: ResultRow[] | null,
 *   constituencyCount?: unknown,
 *   totalLabel?: string
 * }} PartyTableOptions
 */
/** @typedef {import('../src/election/election-manager').GeoBounds} GeoBounds */
/** @typedef {import('../../core/src/election-domain.mjs').ResultCandidate} ResultCandidate */
/** @typedef {import('../src/election/results-model.mjs').LocalPartyRow} LocalPartyRow */
/** @typedef {import('../src/election/results-model.mjs').CandidateRow} CandidateRow */
/** @typedef {import('../src/election/results-model.mjs').PartyRow} PartyRow */
/** @typedef {ReturnType<typeof buildCouncilSummary>[number]} CouncilSummaryRow */
/** A council's row with the previous election's and the changes (withCouncilDeltas). @typedef {ReturnType<typeof modelWithCouncilDeltas>[number]} CouncilRow */
/** @typedef {ReturnType<typeof modelReferendumOutcomeRows>[number]} ReferendumOutcomeRow */
/**
 * A row with the previous election's row it was matched to and the changes since
 * (withPartyDeltas, withCandidateDeltas).
 * @typedef {ResultRow & {
 *   party?: unknown, stood?: unknown, seats?: unknown, votes?: unknown, share?: unknown, unopposedSeats?: unknown,
 *   countNumbers?: unknown[], counts?: unknown[] | undefined,
 *   previous?: ResultRow | null,
 *   deltas?: { [field: string]: number | null | undefined } | null
 * }} DeltaRow
 */
/** @typedef {import('../src/election-trend-chart.mjs').TrendPoint} TrendPoint */
/**
 * A contest's seats as the overlay draws them: the result, where (centre, bounds, area), the
 * seats' candidates and their dots' offsets, and the group's size in pixels.
 * @typedef {{
 *   result: BundleResult,
 *   center: [number, number],
 *   bounds: GeoBounds | null | undefined,
 *   seats: ResultCandidate[],
 *   positions: Array<{ x: number, y: number }>,
 *   groupWidth: number,
 *   groupHeight: number,
 *   area: number
 * }} SeatCircleGroup
 */
/**
 * The seat circles drawn, for the app's tests and dashboard (getSeatCircleOverlayState): each group
 * where it stands, in degrees and on screen.
 * @typedef {{
 *   groups: Array<{ key: string, aggregateType: string, constituency: string, seats: number, lng: number, lat: number, width: number, height: number, x: number, y: number }>,
 *   dotCount: number
 * }} SeatCircleOverlayState
 */
/**
 * A council's or district's seats gathered from its contests (buildLocalAggregateSeatCircleGroups).
 * @typedef {{
 *   result: BundleResult, results: BundleResult[], seats: ResultCandidate[], bounds: GeoBounds | null | undefined,
 *   centerAccumulator: { lng: number, lat: number, weight: number }, area: number
 * }} LocalSeatGroup
 */
/**
 * A seat group placed on the screen (filterOverlayGroupsByCollision): its centre's point, and its
 * area's bounds in pixels.
 * @typedef {Omit<SeatCircleGroup, 'bounds'> & {
 *   point: import('maplibre-gl').Point, bounds: PixelBounds | null, width: number, height: number, pixelArea: number
 * }} ProjectedSeatGroup
 */
/** Bounds in screen pixels. @typedef {{ minX: number, maxX: number, minY: number, maxY: number }} PixelBounds */
/** @typedef {import('../src/election/election-manager').ElectionFeature} ElectionFeature */
/** @typedef {import('../src/views/election-renderer.mjs').RendererHost} RendererHost */
/** @typedef {import('../src/election-main-pane-contract.mjs').PaneHost} PaneHost */
/** A party's row of a trend summary (buildTrendSummary). @typedef {{ party: string, share: number, votes: number, seats: number, colour: string, entry: ElectionEntry }} TrendRow */
/**
 * An election's party rows for the trend chart: overall, by result key and by local body.
 * @typedef {{ entry: ElectionEntry, overallRows: TrendRow[], resultRowsByKey: Map<string, TrendRow[]>, localRowsByKey: Map<string, TrendRow[]> }} TrendSummary
 */

export class Test2ElectionManager {
  /** The count table's detailed view, on or off (a flag: a non-boolean write throws). */
  get countDetailedView() { return this.countDetail.on; }
  /** @param {boolean} value */
  set countDetailedView(value) { this.countDetail.set(value); }

  /**
   * Open the party or candidate page (`{ kind, key }`) or close it (null), through the
   * ENTITY_PAGE machine; `returnView` is the view Back returns to (unchanged when omitted).
   * @param {{ kind: string, key: string } | null} entity
   * @param {string | null} [returnView]
   */
  setEntityPage(entity, returnView) {
    Object.assign(this, entityPageFields(this.entityPage, entity, returnView));
  }

  /**
   * @param {{ app?: ElectionHost, mapController?: ElectionMapController, onError?: (error: unknown) => void }} [options]
   *   app and mapController are always given (packages/map/src/app/election-pane.js ensureElections).
   */
  constructor({ app, mapController, onError } = {}) {
    // "Show labels as printed": the remembered choice, and the listener for the table toggles.
    initPrintedLabels();
    this.app = /** @type {ElectionHost} */ (app);
    this.mapController = /** @type {ElectionMapController} */ (mapController);
    this.onError = onError;
    /** @type {ElectionCatalogue | null} */
    this.catalogue = null;
    /** @type {ElectionEntry | null} */
    this.activeEntry = null;
    /** @type {ElectionEntry | null} */
    this.activeBundle = null;
    /** @type {ElectionEntry | null} */
    this.previousBundle = null;
    /** @type {string} */
    this.activeMode = 'winner';
    this.overlayMode = OVERLAY_MODE.check('circles');
    /** The results pane's size (setPaneSize). @type {import('../src/election/panel-model.mjs').PaneSize} */
    this.paneSizeState = PANE_SIZE.check('normal');
    /** The contest the transfers animation shows, and the layout it is drawn at (fitAnimationToPane). @type {BundleResult | null} */
    this.animationResult = null;
    /** @type {import('../src/election/animation-fit.mjs').AnimationLayout} */
    this.animationLayout = { scale: 1, compact: false, fitted: false };
    /** The hover card's listeners are on (bindHoverCards). */
    this.hoverCardsBound = false;
    /** The card shown (panel-model.mjs HOVER_CARD), and what it shows, so a pointer moving over one area does not redraw it. @type {import('../src/election/panel-model.mjs').HoverCard} */
    this.hoverCardKind = HOVER_CARD.check('none');
    this.hoverCardKey = '';
    /** The pointer over the map, in the container's coordinates. @type {{ x: number, y: number } | null} */
    this.hoverPoint = null;
    /** @type {string} */
    this.activePanelView = 'party';
    /** @type {string | null} */
    this.activeSelectedResultKey = null;
    // Set by setEntityPage, freshPanelState and clearedSelection (panel-model.mjs).
    /** @type {string | null} */
    this.activeEntityKind;
    /** @type {string | null} */
    this.activeEntityKey;
    /** @type {string | null | undefined} */
    this.activeEntityReturnView;
    // The party or candidate page, closed or open (MA-04, panel-model.mjs ENTITY_PAGE).
    this.entityPage = createState(ENTITY_PAGE);
    this.setEntityPage(null, 'party');
    this.activeLocalMode = LOCAL_MODE.check('dea');
    /** @type {string | null} */
    this.activeGeographyModeId = null;
    // The count table's detailed view (a flag: countDetailedView reads and sets it).
    this.countDetail = createFlag('election count detail');
    // The Seanad panels' count figures as printed (1,000 a paper) rather than as votes (owner, 28 Nov 2026).
    this.paperValues = createFlag('election count paper values');
    // The year of pre-1973 Northern Ireland council elections open, if any (grouped-year-methods.js makes it).
    /** @type {NiLocalGroupedView | undefined} */
    this.niLocal;
    // The grouped entry open, if any (election-group-methods.js): its members, and which is shown.
    /** @type {ElectionGroupState | null} */
    this.activeGroup = null;
    // The results whose count detail has been asked for (hydrateSelectedResult makes the set).
    /** @type {WeakSet<BundleResult> | undefined} */
    this.countDetailRequested;
    // bundleCache, trendSummaryCache, trendSummaryPromiseCache, trendRenderCache and featureIndexCache
    // (packages/map/src/election/cache.mjs).
    /** @type {Map<string, ElectionEntry>} */
    this.bundleCache;
    /** @type {Map<string, TrendSummary | null>} */
    this.trendSummaryCache;
    /** @type {Map<string, Promise<TrendSummary | null>>} */
    this.trendSummaryPromiseCache;
    /** @type {Map<string, { points: TrendRow[], comparableCount: number }>} */
    this.trendRenderCache;
    /** @type {Map<string, unknown>} */
    this.featureIndexCache;
    Object.assign(this, createElectionCaches());
    /** The Trends tab's chart while it is drawn (trends-methods.js renderTrendChart). @type {import('../src/election-trend-chart.mjs').TrendChartController | null} */
    this.trendChart = null;
    // Keyed by layer id; a bundle without a layer id finds nothing.
    /** @type {Map<string | undefined, BundleResult[]>} */
    this.resultsByLayer = new Map();
    /** The seat circles' layer over the map (seat-circle-methods.js ensureSeatCircleOverlay). @type {HTMLDivElement | null} */
    this.seatCircleOverlay = null;
    /** @type {SeatCircleOverlayState} */
    this.seatCircleOverlayState = { groups: [], dotCount: 0 };
    /** @type {import('maplibre-gl').Marker[]} */
    this.seatCircleMarkers = [];
    this.lastSeatCircleRenderMs = 0;
    // The overlay's two frame-coalescing requests are flags; the click handlers' install-once
    // guards are latches (MA-L).
    /** @type {boolean} */
    this.overlayRefreshPending;
    /** @type {boolean} */
    this.seatCirclePositionUpdatePending;
    /** @type {boolean} */
    this.seatCircleClickBound;
    /** @type {boolean} */
    this.voteBarClickBound;
    /** @type {boolean} */
    this.recallLabelClickBound;
    defineFlagFields(this, ['overlayRefreshPending', 'seatCirclePositionUpdatePending']);
    defineFlagFields(this, ['seatCircleClickBound', 'voteBarClickBound', 'recallLabelClickBound'], { latch: true });
    /** The collision filter's worker, once made (overlay-methods.js getOverlayWorker). @type {Worker | null} */
    this.overlayWorker = null;
    this.overlayWorkerSeq = 0;
    /** @type {Map<number, { resolve: (indexes: number[]) => void, reject: (error: unknown) => void, timer: ReturnType<typeof setTimeout> }>} */
    this.overlayWorkerCallbacks = new Map();
    this.overlayRefreshBound = false;
    this.loadSerial = 0;
    // closed, loading or open (packages/map/src/election/load-state.mjs); pendingLoad is the load on its way.
    this.loadRun = createState(ELECTION_LOAD);
    this.pendingLoad = null;
    // The renderer and the pane read the active bundle only while an election is open.
    this.sharedRenderer = createElectionRenderer(/** @type {RendererHost} */ (/** @type {ElectionManager} */ (/** @type {unknown} */ (this))));
    this.mainPaneContract = new MainElectionPaneContract(/** @type {PaneHost} */ (/** @type {ElectionManager} */ (/** @type {unknown} */ (this))));
  }

  /** The election catalogue (ELECTION_MANIFEST_URL, packages/map/src/election/transport.mjs), with its grouped years. */
  async load() {
    this.catalogue = await fetchElectionManifest();
    this.addNiLocalGroups();
    // The grouped entries (packages/map/src/election-groups.mjs), beside their members.
    addElectionGroups(this.catalogue);
    return this.catalogue;
  }

  /**
   * The pre-1973 Northern Ireland council rounds, one entry a year ("1946 Northern Ireland local
   * elections", packages/map/src/ni-local-groups.mjs). The rounds stay in the catalogue, so their own addresses
   * and the links to them still open them; the lists show the year instead.
   */
  addNiLocalGroups() {
    addGroupedYears(this.catalogue);
  }

  /** @this {ElectionManager} */
  buildCatalogueCards() {
    return withoutGroupMembers(listedElections(this.catalogue?.elections || [])).map((entry) => ({
      ...entry,
      canonicalLayerId: this.getCanonicalLayerId(entry),
      // A results-only election (no boundary layer for its year) is listed and opens like
      // any other; only an election with neither a map nor results is a placeholder.
      placeholder: !entry.loadable && !entry.resultsOnly,
      displaySubtitle: this.getMainCatalogueSubtitle(entry),
      displayProvider: this.getMainCatalogueProvider(entry),
      displayTitle: entry.displayTitle || entry.body
    }));
  }

  /** @param {ElectionEntry | null | undefined} entry */
  getMainCatalogueProvider(entry) {
    if (!entry) return '';
    if (entry.displayProvider && entry.displayProvider !== entry.body) return entry.displayProvider;
    if (entry.bodyGroup === 'local-government') return 'Local Government Districts';
    return shortElectionBody(entry.body);
  }

  /** @param {ElectionEntry | null | undefined} entry */
  getMainCatalogueSubtitle(entry) {
    if (!entry) return '';
    if (entry.displaySubtitle) return entry.displaySubtitle;
    /** @type {string[]} */
    const constituencies = Array.isArray(entry.constituencies) ? entry.constituencies : [];
    if (entry.isByElection && constituencies.length) return constituencies.join(', ');
    if (entry.body === 'European Parliament' && constituencies.filter((value) => value !== 'Northern Ireland').length === 0) {
      return 'Northern Ireland';
    }
    if (entry.bodyGroup === 'local-government') {
      const total = Number(entry.totalConstituencies ?? constituencies.length);
      return countNoun(Number.isFinite(total) ? total : 0, 'DEA');
    }
    const total = Number(entry.totalConstituencies ?? constituencies.filter((value) => value !== 'Northern Ireland').length);
    return countNoun(Number.isFinite(total) ? total : 0, 'constituency', 'constituencies');
  }

  /** keepView: leave the camera where the reader has it (stepping along the timeline);
   * otherwise the map is fitted to the election, as when it is first opened.
   * @param {string} body
   * @param {string} date
   * @param {{ keepView?: boolean }} [options]
   * @this {ElectionManager}
   */
  async loadElection(body, date, { keepView = false } = {}) {
    const groupEntry = this.findEntry(body, date);
    if (groupEntry?.niLocalGroup) {
      // The grouped year supersedes an ordinary load still on its way.
      this.cancelPendingLoad({ unloadBackingLayer: false });
      // Stepping from one year to the next keeps the level, votes or seats, and members.
      // loadNiLocalGroup is GroupedYearMethods' (installMethods put it on the prototype).
      return /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).loadNiLocalGroup(groupEntry, { keepView, ...keptGroupedYearView(this.niLocal) });
    }
    if (groupEntry?.electionGroup) {
      // A grouped entry: several elections drawn together (election-group-methods.js).
      this.cancelPendingLoad({ unloadBackingLayer: false });
      return /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).loadElectionGroup(groupEntry, { keepView });
    }
    const requestId = ++this.loadSerial;
    const entry = groupEntry;
    if (!entry) throw new Error(`Election not found: ${body} ${date}`);
    if (!entry.loadable && !entry.resultsOnly) {
      throw new Error(`${body} ${date} is in the election catalogue, but its geography is not converted for MapLibre yet.`);
    }

    // Opening an election is a step Back can undo; stepping along the timeline (keepView) is
    // scrubbing, and rewrites the entry it is on.
    if (!keepView) this.app.beginNavigation?.(`Opened ${entry.displayTitle || `${body} ${date}`}`);
    if (this.activeGroup || (this.activeEntry && (this.activeEntry.body !== body || this.activeEntry.date !== date))) {
      // Quietly: the address is written once this one is open, so the entry the reader steps
      // back to still has the election being replaced.
      this.unloadElection({ updateURL: false, keepLoad: true });
    }

    this.renderLoadingPanel(entry);
    const hadMap = Boolean(entry.sourceMapId && this.mapController.isLayerLoaded?.(entry.sourceMapId));
    this.loadRun.to('loading');
    this.pendingLoad = { requestId, body, date, sourceMapId: entry.resultsOnly ? null : entry.sourceMapId, hadMap };
    // Results-only: there is no boundary layer for this year, so nothing is added to the map.
    // An election with a map (not results-only) names it.
    const mapPromise = entry.resultsOnly ? Promise.resolve(null) : this.app.loadMap(/** @type {string} */ (entry.sourceMapId), { fit: !keepView });
    const bundlePromise = this.loadBundle(entry);
    let bundleFailed = false;
    bundlePromise.catch(() => { bundleFailed = true; });
    const previousBundlePromise = this.loadPreviousBundle(entry);
    const featureIndexPromise = bundlePromise
      .then((loadedBundle) => this.loadFeatureIndexForBundle(loadedBundle))
      .catch(() => null);
    let bundle;
    let previousBundle;
    try {
      [bundle, previousBundle] = await Promise.all([
        bundlePromise,
        previousBundlePromise,
        mapPromise,
        featureIndexPromise
      ]).then(([loadedBundle, loadedPreviousBundle]) => [loadedBundle, loadedPreviousBundle]);
    } catch (error) {
      // The results or the boundaries did not arrive. The loading panel used to stay up, turning,
      // over a half-drawn map (UX review 2026-10-30, #15): take both away, and let the caller say
      // what failed, with a Retry.
      if (requestId === this.loadSerial) {
        this.removePanel();
        if (!hadMap && entry.sourceMapId && this.mapController.isLayerLoaded?.(entry.sourceMapId)) this.mapController.unloadLayer(entry.sourceMapId);
        this.app.syncCatalogueMapState();
        this.app.updateActiveLayers();
        this.loadRun.to('closed');
        this.pendingLoad = null;
      } else {
        // Superseded or cancelled: the newer state is not this load's to report on.
        return;
      }
      this.app.navigationPush?.clear();
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const title = entry.displayTitle || `${body} ${date}`;
      const wrapped = new Error(`${title} could not be loaded: ${offline ? 'you appear to be offline' : (bundleFailed ? 'its results did not arrive' : 'its map did not arrive')}.`);
      wrapped.cause = error;
      throw wrapped;
    }
    if (requestId !== this.loadSerial) return;
    this.loadRun.to('open');
    this.pendingLoad = null;
    this.activeEntry = entry;
    this.activeBundle = bundle;
    this.previousBundle = this.previousBundleFor(entry, previousBundle, bundle) ?? null;
    this.activeMode = stylingModeFor(entry, this.activeMode);
    if (!this.shouldRenderElectionOverlays()) this.overlayMode = OVERLAY_MODE.check('circles');
    Object.assign(this, freshPanelState(entry));
    this.entityPage.to('closed');
    this.activeGeographyModeId = this.defaultGeographyModeId();
    this.countDetailedView = false;
    this.indexBundle(bundle);
    await this.syncLocalGovernmentBackingLayers();
    this.applyActiveStyle();
    this.renderPanel();
    this.renderPanePeek();
    await nextFrame();
    await this.renderElectionOverlay();
    this.updateElectionTimeline();
    this.announceUnmatchedGeography(entry);
    this.app.syncCatalogueMapState();
    this.app.updateActiveLayers();
    // UX plan T3-08 (#96). loadMap fitted the map BEFORE this panel opened, and opening
    // it halves the map: measured at 1280x800, the container goes 736px -> 374px while
    // the camera keeps its zoom, so the view loses 2.3 degrees of latitude and the
    // southern third of an all-island election falls outside it. Re-fit now that the
    // pane has taken its space.
    if (entry.sourceMapId && !keepView) this.app.refitAfterElectionPane?.(entry.sourceMapId);
    this.app.focusActiveElectionCatalogueEntry?.(entry, { scroll: false });
    if (!keepView && this.app.endNavigation) this.app.endNavigation();
    else this.app.updateURLState();
  }

  /** options.updateURL false: leave the address alone (another election is about to replace
   * this one and write it). options.label: closing it is a step of its own, for Back. */
  /** Cancel a load still on its way (MA-03): its result is dropped when it arrives, and the
   * boundary layer it added is taken off unless it was on the map before or should stay.
   * @param {{ unloadBackingLayer?: boolean }} [options]
   */
  cancelPendingLoad({ unloadBackingLayer = true } = {}) {
    if (this.loadRun.state() !== 'loading') return;
    this.loadSerial += 1;
    this.loadRun.to('closed');
    const pending = this.pendingLoad;
    this.pendingLoad = null;
    if (unloadBackingLayer && pending?.sourceMapId && !pending.hadMap) this.mapController.unloadLayer(pending.sourceMapId);
  }

  /**
   * @param {{ unloadBackingLayer?: boolean, updateURL?: boolean, keepLoad?: boolean, label?: string | null }} [options]
   * @this {ElectionManager}
   */
  unloadElection(options = {}) {
    const { unloadBackingLayer = true, updateURL = true } = options || {};
    // Closing (or Back) while an election loads cancels that load; loadElection's own unload of
    // the election it replaces does not.
    if (!options?.keepLoad) this.cancelPendingLoad({ unloadBackingLayer });
    if (!updateURL) {
      // Taking the layers off writes the address on the way (each layer's onChange); hold it.
      const wasSuspended = this.app.urlSuspend.hold();
      try {
        this.unloadElection({ ...options, updateURL: true, label: null });
      } finally {
        this.app.urlSuspend.release(wasSuspended);
      }
      return;
    }
    if (options.label) this.app.beginNavigation?.(options.label);
    const sourceMapId = this.activeEntry?.sourceMapId;
    const backingLayerIds = unloadBackingLayer ? this.getActiveElectionBackingLayerIds() : [];
    if (this.niLocal?.active) {
      this.niLocal.teardown();
      if (!unloadBackingLayer) {
        // The reader keeps the boundaries (they opened them on their own): leave them plain.
        for (const id of this.niLocal.backingLayerIds()) this.mapController.clearElectionStyle?.(id);
      }
      this.niLocal.forgetLoadedLayers();
    }
    if (sourceMapId) this.mapController.clearElectionStyle?.(sourceMapId);
    if (this.activeBundle?.councilSourceMapId) this.mapController.clearElectionStyle?.(this.activeBundle.councilSourceMapId);
    if (this.activeGroup) {
      // Every member's map loses its colours, the boundaries left plain where they stay.
      for (const id of withMethods(this).groupLayerIds()) this.mapController.clearElectionStyle?.(id);
      this.activeGroup = null;
    }
    this.removeElectionOverlays();
    this.resultsByLayer.clear();
    this.activeEntry = null;
    this.activeBundle = null;
    this.previousBundle = null;
    if (this.loadRun.state() === 'open') this.loadRun.to('closed');
    Object.assign(this, clearedSelection());
    this.entityPage.to('closed');
    this.removePanel();
    this.unloadElectionBackingLayers(backingLayerIds);
    this.app.updateTimeline();
    this.app.syncCatalogueMapState();
    this.app.updateActiveLayers();
    this.app.updateMapList?.();
    if (options.label && this.app.endNavigation) this.app.endNavigation();
    else this.app.updateURLState();
  }

  /**
   * @param {unknown} body
   * @param {unknown} date
   */
  isElectionLoaded(body, date) {
    const open = this.openElectionEntry();
    return open?.body === body && open?.date === date;
  }

  /** What is open: the grouped entry while one is, else the election (null when none is). */
  openElectionEntry() {
    return this.activeGroup?.entry || this.activeEntry;
  }

  /** The maps the open election (or each member of the open entry) is fitted to. @returns {string[]} */
  electionFitLayerIds() {
    const entries = this.activeGroup ? this.activeGroup.members.map((member) => member.entry) : [this.activeEntry];
    return /** @type {string[]} */ ([...new Set(entries.filter((entry) => entry && !entry.resultsOnly).map((entry) => entry?.sourceMapId).filter(Boolean))]);
  }

  /** @this {ElectionManager} */
  applyActiveStyle() {
    if (this.niLocal?.active) {
      this.niLocal.applyStyle();
      return;
    }
    if (!this.activeEntry || !this.activeBundle) return;
    // A grouped entry: every member's areas in its own colours (election-group-methods.js).
    if (this.activeGroup) {
      withMethods(this).applyGroupStyle();
      return;
    }
    const parts = this.activeStyleParts();
    if (!parts) return;
    this.mapController.applyElectionStyle?.(parts.sourceMapId, parts.style);
    // Ties for most seats in stripes (winner mode; map-style-methods.js tieStripes), else none.
    this.mapController.setElectionTieStripes?.(parts.sourceMapId, parts.tieStripes);
    this.renderLegend();
  }

  /** @this {ElectionManager} */
  currentResults() {
    const geographyMode = this.activeGeographyMode();
    if (geographyMode && (geographyMode.dataKind === 'turnout' || geographyMode.dataKind === 'area-results')) {
      return geographyMode.results || [];
    }
    const current = this.activeBundle?.results || [];
    const previous = this.previousBundle?.results || [];
    return previous.length ? compareResults(current, previous) : current;
  }
}

// The manager is one class written as several modules (R8b; the frontend plan's seams E1-E12). The class
// keeps the controller (E12): construction, the catalogue, load and unload, the style and the results.
// installMethods puts each method module's methods on its prototype, one concern each, all under
// packages/map/src/election/: grouped years, grouped entries and the SVG transfers view; the bundles
// (E3), the map's style and palette (E2), the result model's delegates (E1), the legend; the results
// tables (E4) and their controls (E5); Trends (E7), the pane (E6), the transfers animation (E8), the
// party and candidate pages, the hover cards; geography (E10), URL state (E11) and the overlays (E9).
installMethods(Test2ElectionManager, [GroupedYearMethods, ElectionGroupMethods, TransfersSvgMethods,
  BundleMethods, MapStyleMethods, PaletteMethods, ResultsModelMethods, LegendMethods,
  PartyTablesMethods, ReferendumTablesMethods, TableCellsMethods, TableControlsMethods, CouncilTablesMethods, CountTableMethods,
  TrendsMethods, PaneMethods, AnimationMethods, EntityPanelMethods, HoverCardMethods,
  GeographyMethods, UrlStateMethods, OverlayMethods, SeatCircleMethods]);

/** @returns {Promise<void>} */
function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

