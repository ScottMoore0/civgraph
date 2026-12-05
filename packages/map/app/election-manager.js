import {
  repairFeatureProperties
} from '../src/renderer/feature-property-repairs.js';
import maplibregl from 'maplibre-gl';
import {
  createElectionRenderer
} from '../src/views/election-renderer.mjs';
import { MainElectionPaneContract } from '../src/election-main-pane-contract.mjs';
import {
  buildPartySummary,
  compareResults,
  extractElected,
  seatPositions
} from '../../core/src/election-domain.mjs';

import { partyFullName } from '../../core/src/party-names.mjs';
import { initPrintedLabels } from '../src/printed-labels.mjs';
import { formatDisplayDate } from '../../core/src/date-format.mjs';
import {
  buildCouncilSummary,
  referendumOutcomeRows as modelReferendumOutcomeRows,
  withCouncilDeltas as modelWithCouncilDeltas
} from '../src/election/results-model.mjs';
import { resultForFeature } from '../src/election/area-join.mjs';
import {
  fetchElectionManifest
} from '../src/election/transport.mjs';
import {
  createElectionCaches
} from '../src/election/cache.mjs';
import {
  clearedSelection,
  electionURLState,
  ENTITY_PAGE,
  entityPageFields,
  freshPanelState,
  LOCAL_MODE,
  OVERLAY_MODE,
  HOVER_CARD,
  PANE_SIZE,
  restoredPanelView,
  stylingModeFor
} from '../src/election/panel-model.mjs';

import {
  addGroupedYears,
  findGroupedYear,
  groupedYearForLayerId,
  groupedYearOptionsFromParams,
  inTimelineSeries,
  keptGroupedYearView,
  listedElections
} from '../src/election/grouped-years.mjs';
import { GroupedYearMethods } from '../src/election/grouped-year-methods.js';
import { electionLayerId, isElectionLayerId } from '../src/election/layer-id.mjs';
import { ElectionGroupMethods } from '../src/election/election-group-methods.js';
import { TransfersSvgMethods } from '../src/election/transfers-svg-methods.js';
import { addElectionGroups, groupsByMember, inGroupTimelineSeries, withoutGroupMembers } from '../src/election-groups.mjs';
import { ELECTION_LOAD } from '../src/election/load-state.mjs';
import { createFlag, createState, defineFlagFields } from '../src/state-helpers.mjs';
import { installMethods } from '../src/app/install-methods.mjs';
import { TrendsMethods } from '../src/election/trends-methods.js';
import { PaneMethods } from '../src/election/pane-methods.js';
import { AnimationMethods } from '../src/election/animation-methods.js';
import { EntityPanelMethods } from '../src/election/entity-panel-methods.js';
import { HoverCardMethods } from '../src/election/hover-card-methods.js';
import { PartyTablesMethods } from '../src/election/party-tables-methods.js';
import { ReferendumTablesMethods } from '../src/election/referendum-tables-methods.js';
import { TableCellsMethods } from '../src/election/table-cells-methods.js';
import { TableControlsMethods } from '../src/election/table-controls-methods.js';
import { CouncilTablesMethods } from '../src/election/council-tables-methods.js';
import { CountTableMethods } from '../src/election/count-table-methods.js';
import { BundleMethods } from '../src/election/bundle-methods.js';
import { MapStyleMethods } from '../src/election/map-style-methods.js';
import { PaletteMethods } from '../src/election/palette-methods.js';
import { ResultsModelMethods } from '../src/election/results-model-methods.js';
import { LegendMethods } from '../src/election/legend-methods.js';
import { formatNumber, formatPercent, shortElectionBody } from '../src/election/pane-format.mjs';
import { withMethods } from '../src/election/manager-this.mjs';
import { electionIdProperty, normalizeName, resultKeys } from '../src/election/result-match.mjs';
import { countNoun } from '../../core/src/format.js';
import { MAP_COLOURS } from '../src/views/colours.mjs';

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

const SEAT_SOURCE_ID = 'test2-election-seat-source';
const SEAT_HALO_LAYER_ID = 'test2-election-seat-halo-layer';
const SEAT_LAYER_ID = 'test2-election-seat-layer';
const SEAT_OVERLAY_ID = 'test2-election-seat-overlay';
const VOTE_BAR_SOURCE_ID = 'test2-election-vote-bar-source';
const VOTE_BAR_LAYER_ID = 'test2-election-vote-bar-layer';
const RECALL_LABEL_SOURCE_ID = 'test2-election-recall-label-source';
const RECALL_LABEL_LAYER_ID = 'test2-election-recall-label-layer';
const SEAT_CIRCLE_SIZE = 12;
const SEAT_CIRCLE_SPACING = SEAT_CIRCLE_SIZE + 1;
const SEAT_CIRCLE_COLLISION_MARGIN = 4;
const SEAT_CIRCLE_MIN_TOTAL_EXTENT = 120;
const SYNTHETIC_ELECTION_LABEL_HEIGHT = 18;
const SEAT_CIRCLE_GROUP_LIMIT_DESKTOP = 260;
const SEAT_CIRCLE_GROUP_LIMIT_TABLET = 160;
const SEAT_CIRCLE_GROUP_LIMIT_MOBILE = 90;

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
   * @param {ElectionEntry | null} [entry]
   * @param {ElectionEntry | null} [bundle]
   * @returns {string[]}
   */
  getActiveElectionBackingLayerIds(entry = this.activeEntry, bundle = this.activeBundle) {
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

  /** @param {string[]} [layerIds] */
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

  getURLState() {
    if (!this.activeEntry) return null;
    if (this.niLocal?.active && this.activeEntry.niLocalGroup) {
      return {
        layerId: this.getCanonicalLayerId(this.activeEntry),
        body: this.activeEntry.body,
        date: this.activeEntry.date,
        niLocal: this.niLocal.urlState()
      };
    }
    if (this.activeGroup) {
      // A grouped entry's address names the entry, and the member shown with its own view of it.
      const group = this.activeGroup.entry;
      return {
        ...electionURLState(/** @type {Parameters<typeof electionURLState>[0]} */ (this), this.getCanonicalLayerId(group)),
        body: group.body,
        date: group.date,
        member: this.activeEntry.key
      };
    }
    // activeEntry is set (tested above).
    return electionURLState(/** @type {Parameters<typeof electionURLState>[0]} */ (this), this.getCanonicalLayerId(this.activeEntry));
  }

  /**
   * @param {URLSearchParams} params
   * @this {ElectionManager}
   */
  async restoreURLState(params) {
    let body = params.get('electionBody');
    let date = params.get('electionDate');
    const mainElectionParam = params.get('election');
    let mainElectionSelected = null;
    if (mainElectionParam && !body && !date) {
      const parts = mainElectionParam.split(':');
      if (parts.length >= 2) {
        const bodySlug = parts[0];
        date = /** @type {string} */ (parts[1]);
        mainElectionSelected = parts.length > 2 ? parts[2] : null;
        /** @param {unknown} value */
        const slugify = (value) => String(value || '').toLowerCase().trim().replace(/[^\w\s-]/g, '').replace(/[\s]+/g, '-').replace(/-+/g, '-');
        const mainEntry = (this.catalogue?.elections || []).find((entry) => slugify(entry.body) === bodySlug && entry.date === date);
        if (mainEntry) body = mainEntry.body;
      }
    }
    if (!body || !date) {
      const layerIds = (params.get('layers') || '').split(',').map((id) => id.trim()).filter(Boolean);
      const canonicalEntry = layerIds.map((id) => this.findEntryByCanonicalLayerId(id)).find(Boolean);
      if (canonicalEntry) {
        body = canonicalEntry.body;
        date = canonicalEntry.date;
      }
    }
    if (!body || !date) return;
    const group = this.findEntry(body, date);
    if (group?.niLocalGroup) {
      // loadNiLocalGroup is GroupedYearMethods' (installMethods put it on the prototype).
      await /** @type {ElectionManager} */ (/** @type {unknown} */ (this)).loadNiLocalGroup(group, groupedYearOptionsFromParams(params));
      return;
    }
    await this.loadElection(body, date);
    // A grouped entry: the member the address shows (else its first).
    const member = params.get('electionMember');
    if (this.activeGroup && member) withMethods(this).activateGroupMember(member, { render: false });
    const geographyMode = params.get('electionGeographyMode');
    if (geographyMode && this.geographyModes().some((item) => item.id === geographyMode)) {
      await this.switchGeographyMode(geographyMode);
    }
    const mode = params.get('electionMode');
    if (mode && this.activeEntry?.stylingModes?.includes(mode)) {
      this.activeMode = mode;
      this.applyActiveStyle();
    }
    this.overlayMode = OVERLAY_MODE.check(params.get('electionOverlay') === 'bars' ? 'bars' : this.overlayMode);
    this.activeLocalMode = LOCAL_MODE.check(params.get('electionLocalMode') === 'district' ? 'district' : this.activeLocalMode);
    await this.syncLocalGovernmentBackingLayers();
    this.applyActiveStyle();
    const explicitSelected = params.has('electionSelected') || Boolean(mainElectionSelected);
    const selected = params.get('electionSelected') || mainElectionSelected || '';
    const selectedResult = explicitSelected ? this.findResultByKey(selected) : null;
    const validSelected = Boolean(selectedResult);
    const explicitView = params.has('electionView');
    const requestedView = explicitView ? params.get('electionView') : null;
    const view = restoredPanelView(validSelected, requestedView);
    this.countDetailedView = validSelected && params.get('electionCountDetail') === '1';
    if (!validSelected) {
      this.activeSelectedResultKey = null;
      this.setEntityPage(null, null);
    }
    await this.renderElectionOverlay();
    this.renderPanel(validSelected ? selectedResult : null, view);
    const entityKind = params.get('electionEntityKind');
    const entityKey = params.get('electionEntityKey');
    // An entity page clears the selection (renderEntityPanel), so its address names none: it is
    // restored without one (review E9: it was restored only with a selected constituency).
    if (entityKind && entityKey) {
      this.activeEntityReturnView = params.get('electionEntityReturnView') || view || 'party';
      this.renderEntityPanel(entityKind, entityKey, { updateURL: false });
    }
    this.app.focusActiveElectionCatalogueEntry?.(this.activeEntry, { scroll: false });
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
      'Winning party': result.winnerParty || '',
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
    this.renderLegend();
  }

  geographyModes() {
    const modes = this.activeBundle?.geographyModes;
    return Array.isArray(modes) && modes.length > 1 ? modes : [];
  }

  defaultGeographyModeId() {
    const modes = this.geographyModes();
    return modes.length ? /** @type {import("../src/election/election-manager.js").ElectionGeographyMode} */ (modes[0]).id : null;
  }

  activeGeographyMode() {
    const modes = this.geographyModes();
    if (!modes.length) return null;
    return modes.find((mode) => mode.id === this.activeGeographyModeId) || modes[0];
  }

  isTurnoutGeographyMode() {
    return this.activeGeographyMode()?.dataKind === 'turnout';
  }

  /** The active geography is a national contest's results by area (dataKind 'area-results'). */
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

  currentResults() {
    const geographyMode = this.activeGeographyMode();
    if (geographyMode && (geographyMode.dataKind === 'turnout' || geographyMode.dataKind === 'area-results')) {
      return geographyMode.results || [];
    }
    const current = this.activeBundle?.results || [];
    const previous = this.previousBundle?.results || [];
    return previous.length ? compareResults(current, previous) : current;
  }

  /** @param {ElectionFeature | null | undefined} feature */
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

  removeElectionOverlays() {
    this.removeSeatCircles();
    this.removeVoteBars();
    this.removeRecallLabels();
  }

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
      const seatWords = seats.filter((seat) => seat.name || seat.party).map((seat) => [seat.name, seat.party ? `(${partyFullName(seat.party) || seat.party})` : ''].filter(Boolean).join(' ')).join(', ');
      seatGroup.setAttribute('aria-label', `Show election result for ${result.constituency || result.matchName || 'selected constituency'}${seatWords ? `: ${seatWords}` : ''}`);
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

  removeLegacySeatCircleLayers() {
    const map = this.mapController?.map;
    if (!map) return;
    if (map.getLayer(SEAT_LAYER_ID)) map.removeLayer(SEAT_LAYER_ID);
    if (map.getLayer(SEAT_HALO_LAYER_ID)) map.removeLayer(SEAT_HALO_LAYER_ID);
    if (map.getSource(SEAT_SOURCE_ID)) map.removeSource(SEAT_SOURCE_ID);
  }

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

  removeSeatCircles() {
    this.removeLegacySeatCircleLayers();
    this.removeSeatCircleMarkers();
    if (this.seatCircleOverlay) {
      this.seatCircleOverlay.remove();
      this.seatCircleOverlay = null;
    }
    this.seatCircleOverlayState = { groups: [], dotCount: 0 };
  }

  removeSeatCircleMarkers() {
    for (const marker of this.seatCircleMarkers || []) marker.remove();
    this.seatCircleMarkers = [];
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

  /**
   * @template {{ result?: BundleResult | null, seats?: unknown[], area?: number }} G
   * @param {G[]} [groups]
   * @returns {G[]}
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

  getSeatCircleGroupLimit() {
    const width = Number(window.innerWidth || 1024);
    const memory = Number(navigator.deviceMemory || 4);
    return width < 700 || memory <= 2
      ? SEAT_CIRCLE_GROUP_LIMIT_MOBILE
      : (width < 1100 || memory <= 4 ? SEAT_CIRCLE_GROUP_LIMIT_TABLET : SEAT_CIRCLE_GROUP_LIMIT_DESKTOP);
  }

  scheduleSeatCirclePositionUpdate() {
    if (this.seatCirclePositionUpdatePending || !this.seatCircleMarkers?.length) return;
    this.seatCirclePositionUpdatePending = true;
    requestAnimationFrame(() => {
      this.seatCirclePositionUpdatePending = false;
      this.updateSeatCircleOverlayPositions();
    });
  }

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
  scheduleElectionOverlayRefresh() {
    if (this.overlayRefreshPending || !this.activeBundle || !this.shouldRenderElectionOverlays()) return;
    this.overlayRefreshPending = true;
    requestAnimationFrame(() => {
      this.overlayRefreshPending = false;
      if (!this.activeBundle || !this.shouldRenderElectionOverlays()) return;
      this.renderElectionOverlay().catch((error) => console.warn('[test2 elections] Overlay refresh failed', error));
    });
  }

  /** @param {SeatCircleGroup[]} [groups] */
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

  removeRecallLabels() {
    const map = this.mapController?.map;
    if (!map) return;
    if (map.getLayer(RECALL_LABEL_LAYER_ID)) map.removeLayer(RECALL_LABEL_LAYER_ID);
    if (map.getSource(RECALL_LABEL_SOURCE_ID)) map.removeSource(RECALL_LABEL_SOURCE_ID);
  }

  shouldRenderElectionOverlays() {
    if (this.isAreaResultsGeographyMode()) return false;
    const body = normalizeName(this.activeBundle?.body || this.activeEntry?.body || '');
    const type = normalizeName(this.activeBundle?.type || this.activeEntry?.type || '');
    return !body.includes('referendum') && !body.includes('recall petition') && !type.includes('referendum') && !type.includes('recall');
  }

  shouldRenderRecallLabels() {
    const body = normalizeName(this.activeBundle?.body || this.activeEntry?.body || '');
    const type = normalizeName(this.activeBundle?.type || this.activeEntry?.type || '');
    return body.includes('recall petition') || type.includes('recall') || Boolean((this.activeBundle?.results || []).some((result) => result.recallPetition));
  }

  shouldRenderSeatCircles() {
    return this.shouldRenderElectionOverlays();
  }

  /**
   * @param {Array<{ center?: unknown, name?: unknown, label?: unknown, title?: unknown, aliases?: unknown[] }>} items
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
   */
  findCentreForResult(centres, result) {
    for (const key of resultKeys(result)) {
      const center = centres.get(key);
      if (center) return center;
    }
    return null;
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
    const scope = total ? ` of ${total}` : '';
    const examples = sample.length ? ` For example: ${sample.join(', ')}.` : '';
    const message = `${unmatched}${scope} constituencies in this election could not be matched to a boundary `
      + `and are drawn without results.${examples}`;
    const announcer = document.getElementById('announcer');
    if (announcer) announcer.textContent = message;
    console.info('[civgraph] %s', message);
  }

  /** @this {ElectionManager} */
  updateElectionTimeline() {
    // What is open: a grouped entry steps through the entries and elections of its members' bodies.
    const active = this.openElectionEntry();
    if (!active || !this.catalogue?.elections) return;
    const members = groupsByMember();
    /** @param {ElectionEntry} entry */
    const inSeries = (entry) => (entry.niLocalGroup || active.niLocalGroup
      ? inTimelineSeries(entry, active)
      // The grouped entries stand for their members, except the election open alone.
      : inGroupTimelineSeries(entry, active, members));
    /** @param {ElectionEntry} entry */
    const sortKey = (entry) => String(entry.sortDate || entry.date);
    const all = this.catalogue.elections
      // The council years run as one series, the island's (before 1921) into Northern Ireland's.
      .filter((entry) => (entry.loadable || entry.resultsOnly) && inSeries(entry))
      .sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    // By-elections far outnumber general elections (879 to 206 across the catalogue), so a
    // body's slider is mostly by-election stops. The filter steps through the rest; the open
    // election always stays on it, even when it is itself a by-election.
    const available = all.some((entry) => entry['kind'] === 'by-election') && all.some((entry) => entry['kind'] !== 'by-election');
    // Where by-elections dominate (Westminster: 709 of 768 stops, most before 1922), the full
    // axis gave the century since 1922 a sliver at its right end, its years packed or hidden.
    // Such a slider starts on general elections only, until the reader chooses otherwise.
    const byElections = all.filter((entry) => entry['kind'] === 'by-election').length;
    const crowded = byElections > 2 * (all.length - byElections);
    const generalsOnly = available && Boolean(this.app.getTimelineGeneralsOnly?.(crowded));
    const entries = generalsOnly
      ? all.filter((entry) => entry['kind'] !== 'by-election' || entry.date === active.date)
      : all;
    const activeIndex = entries.findIndex((entry) => entry.body === active.body && entry.date === active.date);
    this.app.setTimelineItems(entries.map((entry) => ({
      label: sortKey(entry),
      // A year of council elections is a year, not 1 January of it; a grouped entry is its first day.
      ...(entry.niLocalGroup ? { displayLabel: String(entry['year'] || entry.date) } : {}),
      ...(entry.electionGroup && entry.sortDate ? { displayLabel: formatDisplayDate(entry.sortDate) } : {}),
      body: entry.body,
      date: entry.date,
      minor: entry['kind'] === 'by-election',
      sublabel: timelineStopName(entry)
    })), activeIndex >= 0 ? activeIndex : entries.length - 1, async (item) => {
      await this.loadElection(item.body, item.date, { keepView: true });
    }, { generalsFilter: { available, active: generalsOnly } });
  }

  /**
   * @param {string} body
   * @param {unknown} date
   */
  findEntry(body, date) {
    const elections = this.catalogue?.elections || [];
    const found = elections.find((entry) => entry.body === body && entry.date === date);
    if (found) return found;
    // A council year's earlier name: before 1921 the year is "Irish local elections", which an
    // address may still call "Northern Ireland local elections".
    return findGroupedYear(elections, body, date);
  }

  /** @param {{ body?: unknown, date?: unknown } | null} [entry] */
  getCanonicalLayerId(entry = this.activeEntry) {
    return electionLayerId(entry);
  }

  /** @param {unknown} layerId */
  findEntryByCanonicalLayerId(layerId) {
    if (!layerId) return null;
    // The map's own form (election-dil-ireann-...) or the accent-folded one Browse, the records
    // and the Elections app link with (election-dail-eireann-...): election/layer-id.mjs.
    const found = (this.catalogue?.elections || []).find((entry) => isElectionLayerId(entry, layerId));
    if (found) return found;
    // election-northern-ireland-local-elections-1911: a pre-1921 year by its earlier name.
    const year = groupedYearForLayerId(layerId);
    return year ? this.findEntry(/** @type {string} */ (year.body), year.date) : null;
  }

  /** @param {unknown} layerId */
  isCanonicalElectionLayerId(layerId) {
    return Boolean(this.findEntryByCanonicalLayerId(layerId));
  }
}

// Opening a grouped year (packages/map/src/election/grouped-year-methods.js).
installMethods(Test2ElectionManager, [GroupedYearMethods, ElectionGroupMethods, TransfersSvgMethods, BundleMethods, MapStyleMethods, PaletteMethods, ResultsModelMethods, LegendMethods, PartyTablesMethods, ReferendumTablesMethods, TableCellsMethods, TableControlsMethods, CouncilTablesMethods, CountTableMethods, TrendsMethods, PaneMethods, AnimationMethods, EntityPanelMethods, HoverCardMethods]);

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

/** @returns {Promise<void>} */
function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/** The timeline's second line: "General election", or the contest's title without its
 * leading year ("1968 South Antrim by-election" reads "South Antrim by-election").
 * @param {Partial<ElectionEntry>} [entry]
 */
function timelineStopName(entry = {}) {
  if (entry.niLocalGroup) return `${entry['councilCount'] || ''} councils`.trim();
  if (entry.electionGroup) return String(entry.displaySubtitle || '');
  if (entry['kind'] === 'general') return 'General election';
  return String(entry.displayTitle || '').replace(/^\d{4}\s+/, '').trim();
}

/** @param {BundleResult} [result] */
function recallTriggered(result = {}) {
  const petition = result.recallPetition || {};
  if (typeof petition.triggered === 'boolean') return petition.triggered;
  const signed = Number(petition.signed ?? petition.signatures ?? result.leadingVotes);
  const threshold = Number(petition.threshold ?? petition.required);
  return Number.isFinite(signed) && Number.isFinite(threshold) ? signed >= threshold : false;
}

