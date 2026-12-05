import {
  buildRepairedLabelValueExpression,
  repairFeatureProperties
} from '../src/renderer/feature-property-repairs.js';
import maplibregl from 'maplibre-gl';
import {
  createElectionRenderer,
  numericColour as sharedNumericColour
} from '../src/views/election-renderer.mjs';
import { MainElectionPaneContract } from '../src/election-main-pane-contract.mjs';
import {
  buildCandidateSummary,
  buildEntityIndex,
  buildPartySummary,
  compareResults,
  extractElected,
  NO_LABEL,
  normalizeParty,
  partyColour as electionPartyColour,
  seatPositions
} from '../../core/src/election-domain.mjs';
import { candidateReturnWithoutPoll, contestPollStatus, isUnionRollRecord, partyHadNoPoll, UNOPPOSED_SEATS_NOTE } from '../../core/src/unopposed.mjs';
import { chronologicalColumnKind, columnMenuHtml, columnValueLabel, columnValueMatches, compareColumnValues } from '../src/table-column-menu.mjs';
import { bindHeaderMenuTrigger, headerMenuContents, paintHeaderMenuState } from '../src/table-header-menu.mjs';

/** What a votes cell says for a seat returned without a poll (QA H4: never "0"). */
const NO_POLL_LABELS = { unopposed: 'Unopposed', 'auto-returned': 'Returned automatically' };
const NO_VOTES_CELL = '<span class="election-delta--none" title="No poll: returned unopposed">\u2013</span>';
/** What a cell says for a figure no source records (review A10: never 0, 0.00% or 100.00%). */
const NOT_RECORDED_CELL = '<span class="election-delta--none" title="Not recorded">–</span>';

/**
 * The note under a seats-and-votes table, when some seat in it was returned unopposed.
 * @param {Array<{ unopposedSeats?: unknown } | null | undefined>} [rows]
 */
function unopposedSeatsNoteHtml(rows = []) {
  const seats = rows.reduce((sum, row) => sum + (Number(row?.unopposedSeats) || 0), 0);
  if (!seats) return '';
  return `<p class="election-table-note">${siteNumber(seats)} ${seats === 1 ? 'seat was' : 'seats were'} returned unopposed. ${UNOPPOSED_SEATS_NOTE}</p>`;
}
import { partyAbbreviation, partyFullName, partyLabelHtml } from '../../core/src/party-names.mjs';
import { initPrintedLabels, printedLabelsToggleHtml, printedLabelText } from '../src/printed-labels.mjs';
import { buildTrendChartModel, mountTrendChart } from '../src/election-trend-chart.mjs';
import { formatDisplayDate } from '../../core/src/date-format.mjs';
import { COUNT_WORDS_TEXT, countFiguresAsVotes, countWordOfElection, electedOrderText, nonTransferableNote, paperValueOfResult, statusText, transferOutLabel } from '../src/election/count-words.mjs';
import { contestStages, electionOrder } from '../../core/src/stv-stages.mjs';
import {
  colourForMode as paletteColourForMode,
  knownPartyColour as paletteKnownPartyColour,
  mainPanePartyColour as paletteMainPanePartyColour,
  MODE_LABELS,
  partyColourForResult as palettePartyColourForResult,
  safeCssColour,
  usesMainRoiPartyPalette as paletteUsesMainRoiPartyPalette
} from '../src/election/palette.mjs';
import {
  averageNumbers,
  buildCandidateDelta as modelBuildCandidateDelta,
  buildCouncilSummary,
  buildLocalPartySummary,
  buildStvTransferContext,
  candidateDeltaAreaKey as modelCandidateDeltaAreaKey,
  candidateDeltaLookupKey as modelCandidateDeltaLookupKey,
  candidateDeltasEligible as modelCandidateDeltasEligible,
  candidateFirstPrefPct as modelCandidateFirstPrefPct,
  candidateFirstPrefValue as modelCandidateFirstPrefValue,
  finiteNumber,
  isCouncilAggregateResult as modelIsCouncilAggregateResult,
  isForumResult as modelIsForumResult,
  isLocalGovernmentElection as modelIsLocalGovernmentElection,
  isPluralityElection as modelIsPluralityElection,
  isPluralityResult as modelIsPluralityResult,
  isReferendumElection as modelIsReferendumElection,
  isSingleSeatFptpResult as modelIsSingleSeatFptpResult,
  isStvResult,
  normalizedCountSequence,
  numberOrZero,
  previousResultsForCouncil as modelPreviousResultsForCouncil,
  previousSourceCount,
  referendumOutcomeRows as modelReferendumOutcomeRows,
  referendumStats as modelReferendumStats,
  selectedPaneStatusKind,
  shouldDashAfterTerminalTransfer,
  sumNumbers,
  terminalTransferOutCount,
  terminalTransferOutDisplayRow,
  withCandidateDeltas as modelWithCandidateDeltas,
  withCouncilDeltas as modelWithCouncilDeltas,
  withLocalPartyDeltas as modelWithLocalPartyDeltas,
  withPartyDeltas as modelWithPartyDeltas
} from '../src/election/results-model.mjs';
import { sourceListHtml } from '../src/election/source-list.mjs';
import { resultAreaKeys, resultForFeature, resultMatchExpression } from '../src/election/area-join.mjs';
import {
  fetchCitations,
  fetchConstituencyDetail,
  fetchElectionManifest,
  fetchFeatureIndex,
  fetchResultsBundle,
  fetchTrendBundle,
  useElectionsApi
} from '../src/election/transport.mjs';
import {
  cachedLoad,
  createElectionCaches,
  ELECTION_CACHE_LIMITS,
  mapWithConcurrency,
  rememberLimitedCache,
  sharedLoad
} from '../src/election/cache.mjs';
import {
  clearedSelection,
  electionURLState,
  ENTITY_PAGE,
  entityPageFields,
  freshPanelState,
  LOCAL_MODE,
  normalizePanelView as modelNormalizePanelView,
  OVERLAY_MODE,
  HOVER_CARD,
  PANE_SIZE,
  paneSizeAfter,
  restoredPanelView,
  selectedResultKey,
  storedPaneSize,
  stylingModeFor
} from '../src/election/panel-model.mjs';

/** Where the results pane's size is kept for the session (setPaneSize). */
const PANE_SIZE_STORAGE_KEY = 'civgraph:test2:electionPaneSize';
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
import { transfersEngine } from '../src/election/transfers-engine.mjs';
import { addElectionGroups, groupsByMember, inGroupTimelineSeries, withoutGroupMembers } from '../src/election-groups.mjs';
import { ELECTION_LOAD } from '../src/election/load-state.mjs';
import { createFlag, createState, defineFlagFields, setHidden } from '../src/state-helpers.mjs';
import { installMethods } from '../src/app/install-methods.mjs';
import { countNoun, siteNumber } from '../../core/src/format.js';
import { candidateNameDisplay, candidatePartyDisplay, candidatePartyKey, knownChange, partyControlChange, seatLeader, seatShortfall, shareOf, turnoutFigures } from '../src/election/pane-figures.mjs';
import { menuViewport, placeColumnMenu } from '../src/column-menu-placement.mjs';
import { partyStripGroup } from '../src/views/party-strip-view.mjs';
import { planAnimationFit } from '../src/election/animation-fit.mjs';
import { constituencyCardHtml, constituencyCardModel, hoverCardPosition, seatCardHtml, seatCardModel } from '../src/views/election-hover-card.mjs';
import { MAP_COLOURS, VIEWER_COLOURS } from '../src/views/colours.mjs';
import { VIEWER_MACHINES } from '../stv-viewer/state-machines.mjs';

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

/** @type {Promise<void> | null} */
let electionAnimationRuntimePromise = null;

/**
 * The manager with the methods installMethods puts on its prototype, as the type check sees it.
 * @param {Test2ElectionManager} manager
 * @returns {ElectionManager}
 */
const withMethods = (manager) => /** @type {ElectionManager} */ (/** @type {unknown} */ (manager));

const MAIN_ELECTION_GEOGRAPHY_STYLE = Object.freeze({
  unmatchedFillColor: MAP_COLOURS.unmatchedFill,
  unmatchedFillOpacity: 0.42,
  unmatchedStrokeColor: MAP_COLOURS.unmatchedStroke,
  matchedFillOpacity: 0.6,
  matchedStrokeColor: MAP_COLOURS.matchedStroke,
  strokeOpacity: 0.8,
  strokeWidth: 1.5
});

/**
 * A person's initials, for a legend swatch ("Michael D Higgins" -> "MDH").
 * @param {unknown} name
 */
function initials(name) {
  return String(name || '').split(/\s+/).filter(Boolean).map((part) => part[0]).join('').toUpperCase().slice(0, 4);
}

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
    this.sharedRenderer = createElectionRenderer(/** @type {RendererHost} */ (this));
    this.mainPaneContract = new MainElectionPaneContract(/** @type {PaneHost} */ (this));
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

  /**
   * The results a map's features are looked up among (findResultForFeature: by the feature's id,
   * then by its own label, area-join.mjs).
   * @param {BundleResult[] | null | undefined} results
   * @returns {BundleResult[]}
   */
  resultIndex(results) {
    return results || [];
  }

  /**
   * The previous election a delta is reckoned from: a by-election's, only where it covered the same area.
   * @param {ElectionEntry} entry
   * @param {ElectionEntry | null | undefined} previous
   * @param {ElectionEntry | null | undefined} bundle
   */
  previousBundleFor(entry, previous, bundle) {
    return entry.isByElection ? sameAreaPreviousBundle(previous, bundle) : previous;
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

  /** @param {URLSearchParams} params */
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
   * An election's results bundle (packages/map/src/election/transport.mjs), kept for the last few opened.
   * @param {ElectionEntry} entry
   */
  async loadBundle(entry) {
    return cachedLoad(this.bundleCache, entry.key, ELECTION_CACHE_LIMITS.bundles, () => fetchResultsBundle(entry));
  }

  /**
   * @param {ElectionEntry | null | undefined} entry
   * @returns {Promise<TrendSummary | null | undefined>}
   */
  async loadTrendSummary(entry) {
    if (!entry?.key || !entry.resultUrl) return null;
    if (this.trendSummaryCache.has(entry.key)) return this.trendSummaryCache.get(entry.key);
    return sharedLoad(this.trendSummaryPromiseCache, entry.key, async () => {
      let bundle = null;
      if (this.activeEntry?.key === entry.key && this.activeBundle) {
        bundle = this.activeBundle;
      } else if (this.bundleCache.has(entry.key)) {
        bundle = this.bundleCache.get(entry.key);
      } else {
        bundle = await fetchTrendBundle(entry);
      }
      const summary = this.buildTrendSummary(entry, bundle);
      rememberLimitedCache(this.trendSummaryCache, entry.key, summary, ELECTION_CACHE_LIMITS.trendSummaries);
      return summary;
    });
  }

  /**
   * @param {ElectionEntry} entry
   * @param {ElectionEntry | null | undefined} bundle
   * @returns {TrendSummary}
   */
  buildTrendSummary(entry, bundle) {
    const results = Array.isArray(bundle?.results) ? bundle.results : [];
    /** @param {ElectionResult[] | null | undefined} resultSet */
    const rowsForResults = (resultSet) => buildPartySummary(resultSet || [])
      .filter((row) => numberOrZero(row.votes) > 0 || numberOrZero(row.seats) > 0)
      .map((row) => ({
        party: row.party,
        share: Number.isFinite(Number(row.share)) ? Number(row.share) : 0,
        votes: numberOrZero(row.votes),
        seats: numberOrZero(row.seats),
        colour: this.mainPanePartyColour(row.party, row.colour),
        entry
      }));
    /** @type {Map<string, TrendRow[]>} */
    const resultRowsByKey = new Map();
    /** @type {Map<string, Array<BundleResult | TrendRow>>} */
    const localRowsByKey = new Map();
    for (const result of results) {
      const rows = rowsForResults([result]);
      // An area is followed by its own name within its council (area-join.mjs): Victoria in
      // Belfast is not Victoria in Newtownards, nor the first area of County Down.
      for (const key of resultAreaKeys(result, normalizeName)) {
        if (!resultRowsByKey.has(key)) resultRowsByKey.set(key, rows);
      }
      const localBody = normalizeName(result.localBody || result['council'] || '');
      if (localBody) {
        const existing = localRowsByKey.get(localBody) || [];
        existing.push(result);
        localRowsByKey.set(localBody, existing);
      }
    }
    for (const [key, resultSet] of localRowsByKey.entries()) {
      // Still results here: the loop above put only results in.
      localRowsByKey.set(key, rowsForResults(/** @type {BundleResult[]} */ (resultSet)));
    }
    return {
      entry,
      overallRows: rowsForResults(results),
      resultRowsByKey,
      // Every value is a row list now (the loop above replaced each body's results).
      localRowsByKey: /** @type {Map<string, TrendRow[]>} */ (localRowsByKey)
    };
  }

  /** @param {ElectionEntry} entry */
  async loadPreviousBundle(entry) {
    if (!entry?.previousKey) return null;
    const previousEntry = (this.catalogue?.elections || []).find((item) => item.key === entry.previousKey);
    if (!previousEntry?.resultUrl) return null;
    try {
      return await this.loadBundle(previousEntry);
    } catch (error) {
      console.warn('[test2 elections] Previous bundle unavailable', entry.previousKey, error);
      return null;
    }
  }

  /** @param {ElectionEntry} bundle */
  indexBundle(bundle) {
    const layerResults = this.resultIndex(bundle.results);
    if (bundle.layerId) this.resultsByLayer.set(bundle.layerId, layerResults);
    if (bundle.sourceMapId) this.resultsByLayer.set(bundle.sourceMapId, layerResults);
    // A national contest's results by area (the presidential elections by Dail constituency): a
    // geography mode with results of its own, on a map of its own. The bundle leaves out their
    // count rows, which are the animation payload's.
    for (const mode of bundle.geographyModes || []) {
      if (mode?.dataKind !== 'area-results' || !Array.isArray(mode.results)) continue;
      for (const result of mode.results) {
        if (!Array.isArray(result.countGroup)) result.countGroup = result.animationPayload?.Constituency?.countGroup || [];
      }
      const areaResults = this.resultIndex(mode.results);
      if (mode.layerId) this.resultsByLayer.set(mode.layerId, areaResults);
      if (mode.sourceMapId) this.resultsByLayer.set(mode.sourceMapId, areaResults);
    }
  }

  /** @param {ElectionFeature} feature */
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

  /**
   * The open election's styling, and the map it is drawn on (null when it has none).
   * @param {string} [mode]
   * @returns {{ sourceMapId: string, style: import('./maplibre-main-adapter.js').ElectionStyle } | null}
   */
  activeStyleParts(mode = this.activeMode) {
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

  getActiveElectionStyleSourceMapId() {
    if (this.niLocal?.active) return this.niLocal.sourceMapId();
    if (this.isLocalGovernmentElection() && this.activeLocalMode === 'district') {
      return this.activeBundle?.councilSourceMapId || this.activeEntry?.councilSourceMapId || this.activeEntry?.sourceMapId;
    }
    const geographyMode = this.activeGeographyMode();
    if (geographyMode?.sourceMapId) return geographyMode.sourceMapId;
    return this.activeEntry?.sourceMapId || this.activeBundle?.sourceMapId;
  }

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

  /** @param {ElectionStyleLayer | null} [layer] */
  buildElectionMatchInput(layer = this.activeBundle) {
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
   */
  buildElectionMatchExpression(valueForResult, fallback, layer = this.activeBundle, results = this.activeBundle?.results || []) {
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
   */
  buildColourExpression(mode, fallback = MAIN_ELECTION_GEOGRAPHY_STYLE.unmatchedFillColor, layer = this.activeBundle) {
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
   */
  buildCouncilColourExpression(mode, fallback, layer = this.activeBundle) {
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

  // Palette methods delegate to packages/map/src/election/palette.mjs (seam E2); packages/map/app/map-image-export.js
  // still calls colourForMode on the manager.
  /**
   * @param {string} mode
   * @param {ElectionResult} result
   */
  colourForMode(mode, result) {
    return paletteColourForMode(mode, result, this.usesMainRoiPartyPalette());
  }

  usesMainRoiPartyPalette() {
    return paletteUsesMainRoiPartyPalette(this.activeBundle, this.activeEntry);
  }

  getElectionWidePercentLabel() {
    return `% of ${this.usesMainRoiPartyPalette() ? 'ROI' : 'NI'}`;
  }

  /**
   * @param {unknown} party
   * @param {unknown} [explicit]
   */
  mainPanePartyColour(party, explicit = '') {
    return paletteMainPanePartyColour(party, explicit, this.usesMainRoiPartyPalette());
  }

  /** @param {unknown} party */
  knownPartyColour(party) {
    return paletteKnownPartyColour(party, this.usesMainRoiPartyPalette());
  }

  /**
   * @param {ElectionResult} [result]
   * @param {unknown} [party]
   * @param {unknown} [explicit]
   * @param {{ preferElected?: boolean }} [options]
   */
  partyColourForResult(result = {}, party = '', explicit = '', options = {}) {
    return palettePartyColourForResult(result, party, explicit, { ...options, roi: this.usesMainRoiPartyPalette() });
  }

  /**
   * Every source under the figures (review C4/E3): a contest's citations, or the election's
   * distinct sources, from the same answer the Elections app reads. Filled when it arrives; a
   * render that replaced the slot meanwhile keeps its own.
   * @param {Element} content
   * @param {BundleResult | null} selectedResult
   */
  fillSourceList(content, selectedResult) {
    const slot = content.querySelector('[data-election-sources]');
    const bundle = this.activeBundle;
    const key = bundle?.key;
    if (!slot || !key) return;
    let seq = null;
    if (selectedResult) {
      const rows = bundle.results || [];
      const keys = new Set(resultKeys(selectedResult));
      const at = rows.indexOf(selectedResult) >= 0 ? rows.indexOf(selectedResult) : rows.findIndex((row) => resultKeys(row).some((rowKey) => keys.has(rowKey)));
      if (at < 0) return;
      seq = at;
    }
    fetchCitations(key, seq).then((list) => {
      if (!slot.isConnected || this.activeBundle?.key !== key) return;
      slot.innerHTML = sourceListHtml(/** @type {import('../src/election/source-list.mjs').PaneCitation[] | null} */ (list), { scope: selectedResult ? 'contest' : 'election' });
    });
  }

  /**
   * @param {BundleResult | null} [selectedResult]
   * @param {string | null} [view]
   */
  renderPanel(selectedResult = null, view = null) {
    if (this.niLocal?.active) {
      this.niLocal.renderPanel({ push: false });
      return;
    }
    const pane = this.ensurePanel();
    const content = document.getElementById('electionPaneContent');
    const title = document.getElementById('electionPaneTitle');
    const back = document.getElementById('electionPaneBack');
    if (!pane || !content || !title || !this.activeEntry || !this.activeBundle) return;
    const nextView = this.normalizePanelView(view || this.activePanelView || 'party', selectedResult);
    this.activePanelView = nextView;
    const previousSelectedKey = this.activeSelectedResultKey;
    this.activeSelectedResultKey = selectedResultKey(selectedResult);
    // Choosing a constituency (or going back to the whole election) is a step the reader can
    // take back with the browser's Back button: a new history entry, not a rewrite of this one.
    const selectionChanged = previousSelectedKey !== this.activeSelectedResultKey;
    this.setEntityPage(null);
    if (selectedResult) {
      this.hydrateSelectedResult(selectedResult)
        .catch((error) => console.warn('[test2 elections] Could not load constituency count detail', error));
    }
    this.renderPanelTitle(title, selectedResult);
    back?.classList.toggle('hidden', !selectedResult);
    const headerRight = pane.querySelector('.election-pane__header-right');
    if (headerRight) {
      headerRight.innerHTML = this.mainPaneContract.renderHeaderRight(selectedResult, nextView);
    }
    this.disposeTableControls(content);
    content.innerHTML = this.mainPaneContract.renderPanelContent(selectedResult, nextView);
    // A grouped entry: its members' tabs above the results of the one shown.
    if (this.activeGroup) {
      content.insertAdjacentHTML('afterbegin', withMethods(this).groupTabsHtml());
      withMethods(this).bindGroupTabs(content);
    }
    pane.classList.add('election-results-pane--open');
    document.body.classList.add('test2-election-open');
    // The Back button outlives each render: one handler, replaced, not one more per render (review E4).
    if (back) back.onclick = () => this.renderPanel(null, 'party');
    this.fillSourceList(content, selectedResult);
    pane.querySelector('#electionCloseBtn, #test2ElectionClose')?.addEventListener('click', () => this.unloadElection({ label: 'Closed the election' }));
    pane.querySelector('#test2ElectionMode')?.addEventListener('change', (event) => {
      this.activeMode = /** @type {HTMLSelectElement} */ (event.target).value;
      this.applyActiveStyle();
    });
    pane.querySelector('#test2ElectionGeography')?.addEventListener('change', (event) => {
      this.switchGeographyMode(/** @type {HTMLSelectElement} */ (event.target).value);
    });
    pane.querySelector('#test2ElectionOverlay')?.addEventListener('change', async (event) => {
      this.overlayMode = OVERLAY_MODE.check(/** @type {HTMLSelectElement} */ (event.target).value === 'bars' ? 'bars' : 'circles');
      await this.renderElectionOverlay();
      this.app.updateURLState();
    });
    /** @type {NodeListOf<HTMLElement>} */ (pane.querySelectorAll('[data-election-local-mode]')).forEach((button) => {
      button.addEventListener('click', async () => {
        this.activeLocalMode = LOCAL_MODE.check(button.dataset['electionLocalMode'] === 'district' ? 'district' : 'dea');
        await this.syncLocalGovernmentBackingLayers();
        this.applyActiveStyle();
        this.renderPanel(null, this.activeLocalMode === 'district' ? 'party' : this.activePanelView);
        this.renderElectionOverlay().catch((error) => console.warn('[test2 elections] Overlay refresh failed', error));
        this.app.updateURLState();
      });
    });
    pane.querySelector('[data-election-paper-values]')?.addEventListener('change', (event) => {
      this.paperValues.set(/** @type {HTMLInputElement} */ (event.target).checked);
      this.renderPanel(selectedResult, 'counts');
    });
    pane.querySelector('#test2ElectionCountDetail')?.addEventListener('click', () => {
      this.countDetailedView = !this.countDetailedView;
      this.renderPanel(selectedResult, 'counts');
      this.app.updateURLState();
    });
    /** @type {NodeListOf<HTMLElement>} */ (pane.querySelectorAll('[data-election-view]')).forEach((button) => {
      button.addEventListener('click', () => {
        this.renderPanel(selectedResult, button.dataset['electionView'] || 'party');
        this.app.updateURLState();
      });
    });
    /** @type {NodeListOf<HTMLElement>} */ (pane.querySelectorAll('[data-election-result-key]')).forEach((button) => {
      button.addEventListener('click', () => {
        const result = this.findResultByKey(button.dataset['electionResultKey']);
        if (result) {
          this.renderPanel(result, 'party');
          this.app.updateURLState();
        }
      });
    });
    /** @type {NodeListOf<HTMLElement>} */ (pane.querySelectorAll('[data-election-entity]')).forEach((button) => {
      button.addEventListener('click', async () => {
        const entityKind = String(button.dataset['electionEntity'] || '').toLowerCase();
        const entityKey = button.dataset['electionEntityKey'];
        // The button's own text names the page while it loads (a key may be a bare person id).
        // The page says itself when it cannot be found or loaded, so nothing is logged here.
        const handled = await this.app.openElectionEntityDetailInCatalogue?.(
          entityKind,
          entityKey,
          { label: button.textContent.replace(/\s+/g, ' ').trim() || undefined }
        );
        if (handled) return;
        this.renderEntityPanel(entityKind, entityKey);
        this.app.updateURLState();
      });
    });
    pane.querySelector('[data-election-selected-area]')?.addEventListener('click', async (event) => {
      const button = /** @type {HTMLElement} */ (event.currentTarget);
      await this.app.openElectionEntityDetailInCatalogue?.(
        button.dataset['electionSelectedAreaKind'],
        button.dataset['electionSelectedAreaKey']
      );
    });
    /** @type {NodeListOf<HTMLElement>} */ (pane.querySelectorAll('[data-election-animation]')).forEach((button) => {
      button.addEventListener('click', () => {
        const result = this.findResultByKey(button.dataset['electionAnimation']);
        if (result) this.runAnimation(result);
      });
    });
    if (selectedResult && nextView === 'animation' && this.resultHasAnimation(selectedResult)) {
      window.requestAnimationFrame(() => this.runAnimation(selectedResult));
    }
    if (nextView !== 'trends' && this.trendChart) {
      this.trendChart.destroy();
      this.trendChart = null;
    }
    if (nextView === 'trends') {
      const scopeToggle = /** @type {HTMLInputElement | null} */ (pane.querySelector('#test2ElectionTrendsScope'));
      const renderTrends = () => {
        this.hydrateTrendsPanel(selectedResult, Boolean(scopeToggle?.checked))
          .catch((error) => {
            const chart = pane.querySelector('#test2ElectionTrendsChart');
            if (chart) chart.innerHTML = '<p class="election-no-data">Trend data could not be loaded.</p>';
            console.warn('[test2 elections] Trend render failed', error);
          });
      };
      scopeToggle?.addEventListener('change', renderTrends);
      window.requestAnimationFrame(renderTrends);
    }
    this.renderLegend();
    this.setupResultsTableControls(pane);
    this.app.syncElectionPaneResizerAria?.();
    if (selectionChanged) {
      const name = this.activeBundle?.displayTitle || this.activeEntry?.displayTitle || 'Election';
      this.app.pushURLState?.(selectedResult?.constituency ? `${name}: ${selectedResult.constituency}` : name);
    }
  }

  /**
   * The view the pane can show for this selection (packages/map/src/election/panel-model.mjs).
   * @param {string} view
   * @param {BundleResult | null} [selectedResult]
   */
  normalizePanelView(view, selectedResult = null) {
    return modelNormalizePanelView(view, {
      selected: Boolean(selectedResult),
      // Tested for only when there is a selection.
      singleSeatFptp: Boolean(selectedResult) && this.isSingleSeatFptpResult(/** @type {BundleResult} */ (selectedResult)),
      councilAggregate: this.isCouncilAggregateResult(selectedResult),
      districtMode: !selectedResult && this.isLocalGovernmentElection() && this.activeLocalMode === 'district'
    });
  }

  /**
   * @param {HTMLElement | null} title
   * @param {BundleResult | null} [selectedResult]
   */
  renderPanelTitle(title, selectedResult = null) {
    if (!title) return;
    if (!selectedResult?.constituency) {
      title.textContent = this.activeGroup ? String(this.activeGroup.entry.displayTitle || '') : this.mainPaneContract.renderTitle(selectedResult);
      return;
    }
    const kind = this.selectedResultEntityKind();
    title.innerHTML = `
      <button type="button"
        class="election-pane__title-link"
        data-election-selected-area="1"
        data-election-selected-area-kind="${escapeHtml(kind)}"
        data-election-selected-area-key="${escapeHtml(selectedResult.constituency)}">
        ${escapeHtml(selectedResult.constituency)}
      </button>
    `;
  }

  selectedResultEntityKind() {
    if (!this.isLocalGovernmentElection()) return 'constituency';
    return this.activeLocalMode === 'district' ? 'lgd' : 'dea';
  }

  /**
   * Plurality voting (first past the post, block vote): voters mark an X, so a table counts
   * votes, not first preferences. Westminster results were all headed "1st preferences".
   * Decided per result, because an election can mix systems (the university seats were STV
   * until 1945), and an election counts as plurality only when every result is.
   */
  /** What the results model reads from the manager (packages/map/src/election/results-model.mjs). */
  electionContext() {
    return { bundle: this.activeBundle, entry: this.activeEntry, previousBundle: this.previousBundle };
  }

  // Result classification delegates to packages/map/src/election/results-model.mjs (seam E1);
  // packages/map/src/election-main-pane-contract.mjs calls these on the manager.
  /** @param {ElectionResult} [result] */
  isPluralityResult(result = {}) {
    return modelIsPluralityResult(result, this.electionContext());
  }

  /** @param {ElectionResult[]} [results] */
  isPluralityElection(results = this.activeBundle?.results || []) {
    return modelIsPluralityElection(results, this.electionContext());
  }

  /** @param {ElectionResult} [result] */
  isSingleSeatFptpResult(result = {}) {
    return modelIsSingleSeatFptpResult(result, this.electionContext());
  }

  /** @param {ElectionResult | null} [result] */
  isReferendumElection(result = null) {
    return modelIsReferendumElection(result, this.electionContext());
  }

  /** @param {string} [view] */
  renderOverallResults(view = 'party') {
    return this.mainPaneContract.renderOverallResults(view);
  }

  /** @param {string} [view] */
  renderMainCompatibleOverallResults(view = 'party') {
    return this.mainPaneContract.renderOverallResults(view);
  }

  /**
   * @param {BundleResult} result
   * @param {string} [view]
   */
  renderConstituencyResults(result, view = 'party') {
    return this.mainPaneContract.renderConstituencyResults(result, view);
  }

  /**
   * @param {BundleResult} result
   * @param {string} [view]
   */
  renderMainCompatibleConstituencyResults(result, view = 'party') {
    return this.mainPaneContract.renderConstituencyResults(result, view);
  }

  /**
   * @param {DeltaRow[]} [rowsWithDeltas]
   * @param {ElectionResult[]} [results]
   * @param {PartyTableOptions} [options]
   */
  renderMainParityPartyTable(rowsWithDeltas = [], results = [], options = {}) {
    if (!rowsWithDeltas.length) return '<div class="election-no-data">No results data available.</div>';
    if (options.referendum || this.isReferendumElection()) {
      return this.renderReferendumFullResultsTable(rowsWithDeltas);
    }
    const orderedRows = this.orderPartyRowsLikeMain(rowsWithDeltas);
    // Each total below is read from the totals only when they hold it (a finite number).
    const mainLikeTotals = options.ignoreMainLikeTotals ? null : (options.totals || this.activeBundle?.mainLikeTotals || null);
    const totalSeats = Number.isFinite(Number(mainLikeTotals?.totalSeats))
      ? Number(/** @type {MainLikeTotals} */ (mainLikeTotals).totalSeats)
      : rowsWithDeltas.reduce((sum, row) => sum + numberOrZero(row.seats), 0);
    const totalValid = Number.isFinite(Number(mainLikeTotals?.validPoll))
      ? Number(/** @type {MainLikeTotals} */ (mainLikeTotals).validPoll)
      : (sumNumbers(results, 'validPoll') || rowsWithDeltas.reduce((sum, row) => sum + numberOrZero(row.votes), 0));
    const totalPoll = Number.isFinite(Number(mainLikeTotals?.totalPoll))
      ? Number(/** @type {MainLikeTotals} */ (mainLikeTotals).totalPoll)
      : (sumNumbers(results, 'totalPoll') || totalValid + sumNumbers(results, 'spoiled'));
    const totalElectorate = Number.isFinite(Number(mainLikeTotals?.totalElectorate))
      ? Number(/** @type {MainLikeTotals} */ (mainLikeTotals).totalElectorate)
      : sumNumbers(results, 'electorate');
    const totalSpoiled = Number.isFinite(Number(mainLikeTotals?.totalSpoiled))
      ? Number(/** @type {MainLikeTotals} */ (mainLikeTotals).totalSpoiled)
      : sumNumbers(results, 'spoiled');
    const previousResults = Array.isArray(options.previousResults) ? options.previousResults : null;
    const prevRows = Array.isArray(options.previousRows)
      ? options.previousRows
      : previousResults
      ? buildPartySummary(previousResults)
      : this.previousBundle?.mainLikePartySummary?.length
      ? this.previousBundle.mainLikePartySummary
      : this.previousBundle?.partySummary?.length
      ? this.previousBundle.partySummary
      : (this.previousBundle?.results?.length ? buildPartySummary(this.previousBundle.results) : []);
    const prevMainLikeTotals = previousResults ? null : (this.previousBundle?.mainLikeTotals || null);
    const prevRowSeatTotal = prevRows.reduce((sum, row) => sum + numberOrZero(row.seats), 0);
    const prevTotalSeats = Number.isFinite(Number(prevMainLikeTotals?.totalSeats)) && Number(/** @type {MainLikeTotals} */ (prevMainLikeTotals).totalSeats) > 0
      ? Number(/** @type {MainLikeTotals} */ (prevMainLikeTotals).totalSeats)
      : prevRowSeatTotal;
    const prevTotalValid = Number.isFinite(Number(prevMainLikeTotals?.validPoll))
      ? Number(/** @type {MainLikeTotals} */ (prevMainLikeTotals).validPoll)
      : previousResults
      ? (sumNumbers(previousResults, 'validPoll') || prevRows.reduce((sum, row) => sum + numberOrZero(row.votes), 0))
      : this.previousBundle?.results?.length
      ? (sumNumbers(this.previousBundle.results, 'validPoll') || prevRows.reduce((sum, row) => sum + numberOrZero(row.votes), 0))
      : 0;
    const prevTotalPoll = Number.isFinite(Number(prevMainLikeTotals?.totalPoll))
      ? Number(/** @type {MainLikeTotals} */ (prevMainLikeTotals).totalPoll)
      : previousResults
      ? (sumNumbers(previousResults, 'totalPoll') || prevTotalValid + sumNumbers(previousResults, 'spoiled'))
      : (this.previousBundle?.results?.length ? (sumNumbers(this.previousBundle.results, 'totalPoll') || prevTotalValid + sumNumbers(this.previousBundle.results, 'spoiled')) : 0);
    const prevTotalElectorate = Number.isFinite(Number(prevMainLikeTotals?.totalElectorate))
      ? Number(/** @type {MainLikeTotals} */ (prevMainLikeTotals).totalElectorate)
      : previousResults
      ? sumNumbers(previousResults, 'electorate')
      : (this.previousBundle?.results?.length ? sumNumbers(this.previousBundle.results, 'electorate') : 0);
    const prevTotalSpoiled = Number.isFinite(Number(prevMainLikeTotals?.totalSpoiled))
      ? Number(/** @type {MainLikeTotals} */ (prevMainLikeTotals).totalSpoiled)
      : previousResults
      ? sumNumbers(previousResults, 'spoiled')
      : (this.previousBundle?.results?.length ? sumNumbers(this.previousBundle.results, 'spoiled') : 0);
    /**
     * @param {number} value
     * @param {number} denominator
     */
    const pct = (value, denominator) => shareOf(value, denominator);
    // Unknown totals stay unknown (review A10): no 0, 0.00% or 100.00% for a figure no source gives.
    const now = turnoutFigures({ electorate: totalElectorate, totalPoll, validPoll: totalValid, spoiled: totalSpoiled });
    const before = turnoutFigures({ electorate: prevTotalElectorate, totalPoll: prevTotalPoll, validPoll: prevTotalValid, spoiled: prevTotalSpoiled });
    // The Valid row's Candidates cell is the candidates standing, as in the party rows above
    // (review A13: it showed how many constituencies matched the map).
    const candidateCount = orderedRows.reduce((sum, row) => sum + numberOrZero(row.stood), 0);
    // Totals change only against an election that has them: with none (a series' first
    // election) the change is "no previous result", not the whole figure.
    const hasPreviousTotals = prevRows.length > 0 || prevTotalValid > 0 || prevTotalElectorate > 0;
    /**
     * @param {number | null} current
     * @param {number | null} previous
     */
    const change = (current, previous) => (hasPreviousTotals ? knownChange(current, previous) : null);
    return `
      <div class="election-summary election-summary--niwide">
        <div class="election-party-wrapper election-party-wrapper--pane-sticky">
          <table class="election-party-table election-party-table--grouped">
            <thead>
              <tr>
                <th rowspan="2" data-leaf-col-idx="0">#</th>
                <th rowspan="2" data-leaf-col-idx="1">Party</th>
                <th colspan="1"><span class="election-th-full">Candidates</span><span class="election-th-short" title="Candidates">Cands.</span></th>
                <th colspan="2">Seats</th>
                <th colspan="2">${this.isPluralityElection() ? 'Votes' : '1st preferences'}</th>
              </tr>
              <tr>
                ${this.renderMainParityLeafTh('No.', 2, 'Candidates, with change')}
                ${this.renderMainParityLeafTh('No.', 3, 'Seats, with change')}
                ${this.renderMainParityLeafTh('%', 4, 'Seats percentage, with change')}
                ${this.renderMainParityLeafTh('No.', 5, 'First preference votes, with change')}
                ${this.renderMainParityLeafTh('%', 6, 'First preference vote share, with change')}
              </tr>
            </thead>
            <tbody>
              ${orderedRows.map((row, index) => {
                const seatPct = pct(numberOrZero(row.seats), totalSeats);
                const prevSeatPct = row.previous ? pct(numberOrZero(row.previous['seats']), prevTotalSeats) : null;
                const votePct = row.share !== null && row.share !== undefined && Number.isFinite(Number(row.share)) ? Number(row.share) : pct(numberOrZero(row.votes), totalValid);
                const prevVotePct = row.previous ? pct(numberOrZero(row.previous['votes']), prevTotalValid) : null;
                // Every candidate returned unopposed: no votes and no share, not 0 and 0%.
                const noPoll = partyHadNoPoll(row);
                return `
                  <tr>
                    <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                    <td${this.partyCellAttrs(this.mainPanePartyColour(row.party, row['colour']))}>${this.renderElectionEntityButton('party', row.party, this.partyLabel(row.party), 'election-cell-wrap')}</td>
                    <td class="election-num">${valueWithChange(formatNumber(row.stood), row.deltas?.['stood'])}</td>
                    <td class="election-num">${valueWithChange(formatNumber(row.seats), row.deltas?.['seats'])}</td>
                    <td class="election-num">${seatPct === null ? NOT_RECORDED_CELL : valueWithChange(formatFixedPercent(seatPct), knownChange(seatPct, prevSeatPct), 'percent')}</td>
                    <td class="election-num">${noPoll ? NO_VOTES_CELL : valueWithChange(formatNumber(row.votes), row.deltas?.['votes'])}</td>
                    <td class="election-num">${noPoll ? NO_VOTES_CELL : votePct === null ? NOT_RECORDED_CELL : valueWithChange(formatFixedPercent(votePct), prevVotePct === null ? (row.deltas?.['share'] ?? null) : votePct - prevVotePct, 'percent')}</td>
                  </tr>
                `;
              }).join('')}
              ${this.renderMainParitySummaryRow('Valid', candidateCount || null, totalSeats || null, totalSeats > 0 ? formatFixedPercent(100) : null, false, now.validPoll, change(now.validPoll, before.validPoll), now.validPct, change(now.validPct, before.validPct))}
              ${this.renderMainParitySummaryRow('Turnout', null, null, null, false, now.totalPoll, change(now.totalPoll, before.totalPoll), now.turnoutPct, change(now.turnoutPct, before.turnoutPct))}
              ${this.renderMainParitySummaryRow('Spoiled', null, null, null, false, now.spoiled, change(now.spoiled, before.spoiled), now.spoiledPct, change(now.spoiledPct, before.spoiledPct))}
              ${this.renderMainParitySummaryRow('No vote', null, null, null, false, now.didNotVote, change(now.didNotVote, before.didNotVote), now.didNotVotePct, change(now.didNotVotePct, before.didNotVotePct))}
              ${this.renderMainParitySummaryRow('Electorate', null, null, null, false, now.electorate, change(now.electorate, before.electorate), now.electoratePct, false)}
            </tbody>
          </table>
        </div>
        ${unopposedSeatsNoteHtml(orderedRows)}
        ${this.partyKeyHtml(orderedRows.map((row) => row.party))}
      </div>
    `;
  }

  /**
   * The abbreviations a table uses, spelled out beneath it (UX review 2026-10-31, L7). The full
   * name is on hover in an <abbr>, which a touch screen cannot do, so "AO" or "Ind O" meant
   * nothing on a phone.
   * @param {unknown[]} [parties]
   */
  partyKeyHtml(parties = []) {
    const seen = new Map();
    for (const party of parties) {
      const abbreviation = partyAbbreviation(party);
      const fullName = partyFullName(party);
      if (abbreviation && fullName && abbreviation !== fullName && !seen.has(abbreviation)) seen.set(abbreviation, fullName);
    }
    if (!seen.size) return '';
    return `<details class="election-party-key"><summary>Party abbreviations</summary><dl>${[...seen.entries()]
      .map(([abbreviation, fullName]) => `<div><dt>${escapeHtml(abbreviation)}</dt><dd>${escapeHtml(fullName)}</dd></div>`).join('')}</dl></details>`;
  }

  /**
   * @param {ElectionResult} [result]
   * @param {ResultRow[]} [rows]
   */
  referendumStats(result = {}, rows = []) {
    return modelReferendumStats(result, rows);
  }

  /**
   * @param {ResultRow[]} [sourceRows]
   * @param {number | null} [validPoll]
   */
  referendumOutcomeRows(sourceRows = [], validPoll = null) {
    return modelReferendumOutcomeRows(sourceRows, validPoll, this.usesMainRoiPartyPalette());
  }

  /** @param {{ outcome?: unknown } | null} [winner] */
  referendumProposalResultText(winner = null) {
    return normalizeName(winner?.outcome) === 'yes' ? 'Proposal passed' : 'Proposal did not pass';
  }

  /**
   * @param {ReferendumOutcomeRow | null} [winner]
   * @param {number} [colspan]
   */
  renderReferendumProposalRow(winner = null, colspan = 4) {
    if (!winner) return '';
    return `
      <tr class="election-table-note-row election-table-note-row--referendum">
        <td class="election-rank-col">-</td>
        <td class="election-colour-col"${this.colourTabStyle(this.mainPanePartyColour(winner.outcome, winner.colour))}></td>
        <td colspan="${colspan}"><strong>${escapeHtml(this.referendumProposalResultText(winner))}</strong></td>
      </tr>
    `;
  }

  /**
   * @param {string} label
   * @param {unknown} value
   * @param {unknown} [pct]
   * @param {{ strong?: boolean, labelColspan?: number, trailingCell?: boolean }} [options]
   */
  renderReferendumSummaryRow(label, value, pct = null, options = {}) {
    if (value === null || value === undefined || value === '') return '';
    const valueClass = options.strong ? ' election-cell-strong' : '';
    const labelColspan = Math.max(1, Number(options.labelColspan || 2));
    const trailingCell = options.trailingCell ? '<td></td>' : '';
    return `
      <tr class="election-table-summary-row">
        <td class="election-rank-col">-</td>
        <td></td>
        <td colspan="${labelColspan}"><strong>${escapeHtml(label)}</strong></td>
        <td class="election-num${valueClass}">${formatNumber(value)}</td>
        <td class="election-num">${pct === null || pct === undefined ? '-' : formatFixedPercent(pct)}</td>
        ${trailingCell}
      </tr>
    `;
  }

  /**
   * @param {DeltaRow[]} [rowsWithDeltas]
   */
  renderReferendumFullResultsTable(rowsWithDeltas = []) {
    const stats = this.referendumStats({ mainLikeTotals: this.activeBundle?.mainLikeTotals || {} }, rowsWithDeltas);
    const rows = this.referendumOutcomeRows(rowsWithDeltas, stats.validPoll);
    if (!rows.length) return '<div class="election-no-data">No referendum result data available.</div>';
    const winner = rows[0] || null;
    const validPct = stats.electorate && stats.validPoll !== null ? stats.validPoll / stats.electorate * 100 : null;
    const spoiledPct = stats.totalPoll && stats.spoiled !== null ? stats.spoiled / stats.totalPoll * 100 : null;
    return `
      <div class="election-summary election-summary--referendum">
        <div class="election-party-wrapper election-party-wrapper--pane-sticky">
          <table class="election-party-table election-party-table--grouped election-results-table--referendum">
            <thead>
              <tr>
                <th data-leaf-col-idx="0">#</th>
                <th class="election-colour-col" data-leaf-col-idx="1"></th>
                <th data-leaf-col-idx="2">Outcome</th>
                <th class="election-num" data-leaf-col-idx="3">Constituencies</th>
                <th class="election-num" data-leaf-col-idx="4">Votes</th>
                <th class="election-num" data-leaf-col-idx="5">%</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map((row, index) => `
                <tr class="${row.elected || row === winner ? 'election-row--elected test2-election-table__elected' : ''}">
                  <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                  <td class="election-colour-col"${this.colourTabStyle(row.colour)}></td>
                  <td>${this.renderElectionEntityButton('party', row.outcome, escapeHtml(row.outcome), 'election-cell-wrap')}</td>
                  <td class="election-num">${row.constituencies === null ? '-' : formatNumber(row.constituencies)}</td>
                  <td class="election-num election-cell-strong">${formatNumber(row.votes)}</td>
                  <td class="election-num election-cell-strong">${row.share === null ? '-' : formatFixedPercent(row.share)}</td>
                </tr>
              `).join('')}
              ${this.renderReferendumProposalRow(winner, 4)}
              ${this.renderReferendumSummaryRow('Valid', stats.validPoll, validPct, { strong: true })}
              ${this.renderReferendumSummaryRow('Turnout', stats.totalPoll, stats.turnoutPct)}
              ${this.renderReferendumSummaryRow('Spoiled', stats.spoiled, spoiledPct)}
              ${this.renderReferendumSummaryRow('Electorate', stats.electorate, 100)}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  /**
   * @param {ResultRow[]} [candidates]
   * @param {BundleResult} [result]
   */
  renderReferendumResultTable(candidates = [], result = {}) {
    const stats = this.referendumStats(result, candidates);
    const rows = this.referendumOutcomeRows(candidates, stats.validPoll);
    if (!rows.length) return '<p class="election-no-data">No referendum result table is available for this constituency.</p>';
    const winner = rows[0] || null;
    const validPct = stats.electorate && stats.validPoll !== null ? stats.validPoll / stats.electorate * 100 : null;
    const spoiledPct = stats.totalPoll && stats.spoiled !== null ? stats.spoiled / stats.totalPoll * 100 : null;
    return `
      <div class="election-party-wrapper election-party-wrapper--pane-sticky">
        <table class="election-party-table election-party-table--grouped election-results-table--referendum">
          <thead>
            <tr>
              <th data-leaf-col-idx="0">#</th>
              <th class="election-colour-col" data-leaf-col-idx="1"></th>
              <th data-leaf-col-idx="2">Outcome</th>
              <th class="election-num" data-leaf-col-idx="3">Votes</th>
              <th class="election-num" data-leaf-col-idx="4">%</th>
              <th data-leaf-col-idx="5">Result</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((row, index) => `
              <tr class="${row.elected || row === winner ? 'election-row--elected test2-election-table__elected' : ''}">
                <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                <td class="election-colour-col"${this.colourTabStyle(row.colour)}></td>
                <td>${this.renderElectionEntityButton('party', row.outcome, escapeHtml(row.outcome), 'election-cell-wrap')}</td>
                <td class="election-num election-cell-strong">${formatNumber(row.votes)}</td>
                <td class="election-num election-cell-strong">${row.share === null ? '-' : formatFixedPercent(row.share)}</td>
                <td>${row === winner ? `<strong>${escapeHtml(this.referendumProposalResultText(winner))}</strong>` : ''}</td>
              </tr>
            `).join('')}
            ${this.renderReferendumProposalRow(winner, 4)}
            ${this.renderReferendumSummaryRow('Valid', stats.validPoll, validPct, { strong: true, labelColspan: 1, trailingCell: true })}
            ${this.renderReferendumSummaryRow('Turnout', stats.totalPoll, stats.turnoutPct, { labelColspan: 1, trailingCell: true })}
            ${this.renderReferendumSummaryRow('Spoiled', stats.spoiled, spoiledPct, { labelColspan: 1, trailingCell: true })}
            ${this.renderReferendumSummaryRow('Electorate', stats.electorate, 100, { labelColspan: 1, trailingCell: true })}
          </tbody>
        </table>
      </div>
    `;
  }

  /** @param {BundleResult[]} [results] */
  renderReferendumConstituencySummaryTable(results = []) {
    if (!results.length) return '<p class="election-no-data">No constituency referendum results are available.</p>';
    const rows = results
      .map((result) => {
        const stats = this.referendumStats(result, result.candidates || []);
        const outcomes = this.referendumOutcomeRows(result.candidates || [], stats.validPoll);
        const yes = outcomes.find((row) => normalizeName(row.outcome) === 'yes') || null;
        const no = outcomes.find((row) => normalizeName(row.outcome) === 'no') || null;
        const winner = outcomes[0] || null;
        const majority = yes && no ? Math.abs(numberOrZero(yes.votes) - numberOrZero(no.votes)) : null;
        return { result, stats, outcomes, yes, no, winner, majority };
      })
      .sort((a, b) => String(a.result.constituency || a.result.matchName || '').localeCompare(String(b.result.constituency || b.result.matchName || ''), undefined, { numeric: true, sensitivity: 'base' }));
    return `
      <div class="election-party-wrapper election-party-wrapper--pane-sticky">
        <table class="election-party-table election-party-table--grouped election-results-table--referendum-constituencies">
          <thead>
            <tr>
              <th data-leaf-col-idx="0">#</th>
              <th data-leaf-col-idx="1">Constituency</th>
              <th data-leaf-col-idx="2">Result</th>
              <th class="election-num" data-leaf-col-idx="3">Yes</th>
              <th class="election-num" data-leaf-col-idx="4">Yes %</th>
              <th class="election-num" data-leaf-col-idx="5">No</th>
              <th class="election-num" data-leaf-col-idx="6">No %</th>
              <th class="election-num" data-leaf-col-idx="7">Majority</th>
              <th class="election-num" data-leaf-col-idx="8">Spoiled</th>
              <th class="election-num" data-leaf-col-idx="9">Electorate</th>
              <th class="election-num" data-leaf-col-idx="10">Turnout</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((row, index) => {
              const name = row.result.constituency || row.result.matchName || row.result.featureName || '';
              const winner = row.winner;
              return `
                <tr>
                  <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                  <td><button type="button" class="election-entity-link election-cell-wrap" data-election-result-key="${escapeHtml(normalizeName(name))}">${escapeHtml(name)}</button></td>
                  <td${winner ? this.partyCellAttrs(winner.colour) : ''}>${winner ? escapeHtml(this.referendumProposalResultText(winner)) : '-'}</td>
                  <td class="election-num">${row.yes ? formatNumber(row.yes.votes) : '-'}</td>
                  <td class="election-num">${row.yes?.share === null || row.yes?.share === undefined ? '-' : formatFixedPercent(row.yes.share)}</td>
                  <td class="election-num">${row.no ? formatNumber(row.no.votes) : '-'}</td>
                  <td class="election-num">${row.no?.share === null || row.no?.share === undefined ? '-' : formatFixedPercent(row.no.share)}</td>
                  <td class="election-num">${row.majority === null ? '-' : formatNumber(row.majority)}</td>
                  <td class="election-num">${row.stats.spoiled === null ? '-' : formatNumber(row.stats.spoiled)}</td>
                  <td class="election-num">${row.stats.electorate === null ? '-' : formatNumber(row.stats.electorate)}</td>
                  <td class="election-num">${row.stats.turnoutPct === null ? '-' : formatFixedPercent(row.stats.turnoutPct)}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /**
   * @param {ResultCandidate[]} [candidates]
   * @param {BundleResult} [result]
   */
  renderConstituencyCandidateTable(candidates = [], result = {}) {
    if (!candidates.length) return '<p class="election-no-data">No candidate-level result table is available for this entry.</p>';
    const validPoll = numberOrZero(result.validPoll) || candidates.reduce((sum, candidate) => sum + numberOrZero(candidate.firstPrefs ?? candidate.votes), 0);
    return `
      ${this.printedLabelsToggle()}
      <div class="election-party-wrapper election-party-wrapper--pane-sticky">
        <table class="election-party-table election-party-table--grouped election-party-table--candidate-sticky3 election-results-table--fixed election-results-table--nonlocal">
          <thead>
            <tr>
              <th rowspan="2" data-leaf-col-idx="0">#</th>
              <th rowspan="2" data-leaf-col-idx="1">Candidate</th>
              <th rowspan="2" data-leaf-col-idx="2">Party</th>
              ${this.printedLabelHeader(2)}
              <th colspan="2">${this.isPluralityResult(result) ? 'Votes' : '1st preferences'}</th>
              <th colspan="2">Final count</th>
            </tr>
            <tr>
              ${this.renderMainParityLeafTh('No.', 3, 'First preference votes, with change')}
              ${this.renderMainParityLeafTh('%', 4, 'First preference vote share, with change')}
              ${this.renderMainParityLeafTh('No.', 5, 'Final count votes')}
              ${this.renderMainParityLeafTh('Status', 6, 'Final count status')}
            </tr>
          </thead>
          <tbody>
            ${candidates.map((candidate, index) => {
              const firstPrefs = numberOrZero(candidate.firstPrefs ?? candidate.votes);
              const firstPrefPct = Number.isFinite(Number(candidate['firstPrefPct'])) ? Number(candidate['firstPrefPct']) : (validPoll ? firstPrefs / validPoll * 100 : null);
              const finalVotes = candidate.finalVotes ?? candidate['total'] ?? candidate.firstPrefs ?? candidate.votes;
              const candidateDelta = this.candidateDeltaForResultCandidate(candidate, result);
              // Returned unopposed (or the Ceann Comhairle, returned automatically): no votes.
              const noPoll = candidateReturnWithoutPoll(candidate);
              return `
                <tr class="${candidate.elected ? 'election-row--elected test2-election-table__elected' : ''}">
                  <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                  <td>${this.candidateNameCell(candidate, this.candidateEntityKey(candidate))}</td>
                  <td${this.partyCellAttrs(this.mainPanePartyColour(candidate.party, candidate.colour))}>${this.renderElectionEntityButton('party', candidate.party, this.partyLabel(candidate.party), 'election-cell-wrap')}${this.ballotDescriptionHtml(candidate)}</td>
                  ${this.printedLabelCell(candidate)}
                  <td class="election-num">${noPoll ? escapeHtml(NO_POLL_LABELS[noPoll]) : valueWithChange(formatNumber(firstPrefs), candidateDelta.deltas?.firstPrefs ?? null)}</td>
                  <td class="election-num">${noPoll || firstPrefPct === null ? '' : valueWithChange(formatFixedPercent(firstPrefPct), candidateDelta.deltas?.firstPrefPct ?? null, 'percent')}</td>
                  <td class="election-num">${noPoll ? '' : formatNumber(finalVotes)}</td>
                  <td>${candidate.elected ? (noPoll === 'unopposed' ? 'Elected unopposed' : 'Elected') : escapeHtml(candidate.status || '')}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /**
   * @param {ResultCandidate[]} [candidates]
   * @param {BundleResult} [result]
   */
  renderSingleSeatFptpResultsTable(candidates = [], result = {}) {
    if (!candidates.length) return '<p class="election-no-data">No result table is available for this entry.</p>';
    const validPoll = numberOrZero(result.validPoll) || candidates.reduce((sum, candidate) => sum + numberOrZero(candidate.firstPrefs ?? candidate.votes ?? candidate.finalVotes ?? candidate['total']), 0);
    const currentPartyRows = this.buildMainStyleConstituencyPartyRows(result, candidates).rows || [];
    const currentPartyByParty = new Map(currentPartyRows.map((row) => [row.key, row]));
    const previousResult = this.findPreviousSelectedResult(result);
    const previousPartyRows = previousResult ? (this.buildMainStyleConstituencyPartyRows(previousResult, previousResult.candidates || []).rows || []) : [];
    const previousPartyByParty = new Map(previousPartyRows.map((row) => [row.key, row]));
    const hasPreviousElection = Boolean(previousResult);
    const isWestminster = this.isWestminsterElection();
    // No vote was polled: every candidate was returned unopposed. Showing 0 votes, and a
    // fall of thousands against the last contested election, misreads that as a collapse.
    // A contest with no votes that was NOT returned unopposed has its votes missing from the
    // sources: "Not recorded", never "Unopposed" (core's one rule, packages/core/src/unopposed.mjs).
    const poll = contestPollStatus({ ...result, candidates, validPoll });
    const unopposed = poll === 'unopposed';
    const notRecorded = poll === 'not-recorded';
    const rows = candidates.map((candidate, index) => {
      const candidateDelta = this.candidateDeltaForResultCandidate(candidate, result);
      const votes = numberOrZero(candidate.firstPrefs ?? candidate.votes ?? candidate.finalVotes ?? candidate['total']);
      const votePct = Number.isFinite(Number(candidate['firstPrefPct'])) ? Number(candidate['firstPrefPct']) : (validPoll ? votes / validPoll * 100 : null);
      const statusKind = candidate.elected ? 'elected' : selectedPaneStatusKind(candidate.status || candidate['Status']);
      const statusText = candidate.elected
        ? (unopposed && candidateReturnWithoutPoll(candidate) === 'unopposed' ? 'Elected unopposed' : 'Elected')
        : (candidate.status || candidate['Status'] || (statusKind === 'elected' ? 'Elected' : 'Not elected'));
      const candidateVoteDelta = candidateDelta.deltas?.firstPrefs ?? null;
      const candidatePctDelta = candidateDelta.deltas?.firstPrefPct ?? null;
      // The key buildMainStyleConstituencyPartyRows groups the candidate's party under.
      const partyRowKey = normalizeName(candidate.partyId ? candidatePartyKey(candidate) : (normalizeParty(candidate.party) || NO_LABEL));
      const currentParty = currentPartyByParty.get(partyRowKey);
      // A party that did not stand here last time has no previous result, so no change.
      const previousParty = hasPreviousElection ? previousPartyByParty.get(partyRowKey) || null : null;
      const partyVoteDelta = currentParty && previousParty ? numberOrZero(currentParty.firstPrefs) - numberOrZero(previousParty.firstPrefs) : null;
      const partyPctDelta = currentParty && previousParty && currentParty.pct !== null && currentParty.pct !== undefined && previousParty.pct !== null && previousParty.pct !== undefined
        ? numberOrZero(currentParty.pct) - numberOrZero(previousParty.pct)
        : null;
      const colour = safeCssColour(this.mainPanePartyColour(candidate.party, candidate.colour));
      return {
        candidate,
        index,
        votes,
        votePct,
        statusKind,
        statusText,
        candidateVoteDelta,
        candidatePctDelta,
        partyVoteDelta,
        partyPctDelta,
        colour,
        name: candidate.name || candidate['candidate'] || '',
        party: candidate.party || ''
      };
    });
    return `
      <div class="test2-fptp-results-layout">
        ${this.printedLabelsToggle()}
        <div class="test2-fptp-results-layout__table election-party-wrapper election-party-wrapper--pane-inline">
          <table class="election-party-table election-party-table--grouped election-party-table--candidate-sticky3 election-results-table--fixed election-results-table--nonlocal election-results-table--single-seat-fptp">
            <thead>
              <tr>
                <th rowspan="2" data-leaf-col-idx="0">#</th>
                <th rowspan="2" data-leaf-col-idx="1">Candidate</th>
                <th rowspan="2" data-leaf-col-idx="2">Party</th>
                ${this.printedLabelHeader(2)}
                <th colspan="2">Votes</th>
                ${isWestminster ? '<th rowspan="2" class="election-col-elected" data-leaf-col-idx="5">Elected</th>' : '<th rowspan="2" data-leaf-col-idx="5">Result</th>'}
              </tr>
              <tr>
                ${this.renderMainParityLeafTh('No.', 3, 'Votes, with party and candidate change')}
                ${this.renderMainParityLeafTh('%', 4, 'Vote share, with party and candidate change')}
              </tr>
            </thead>
            <tbody>
              ${rows.map((row) => {
                const { candidate, index, votes, votePct, statusKind, statusText, partyVoteDelta, candidateVoteDelta, partyPctDelta, candidatePctDelta } = row;
                return `
                  <tr class="${statusKind === 'elected' ? 'election-row--elected test2-election-table__elected' : ''}">
                    <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                    <td>${this.candidateNameCell(candidate, this.candidateEntityKey({ ...candidate, name: row.name || candidate.name, party: row.party || candidate.party }))}</td>
                    <td${this.partyCellAttrs(row.colour)}>${this.renderElectionEntityButton('party', row.party, this.partyLabel(row.party), 'election-cell-wrap')}${this.ballotDescriptionHtml(candidate)}</td>
                    ${this.printedLabelCell(candidate)}
                    <td class="election-num">${unopposed ? (isUnionRollRecord(result) ? 'No poll (Union)' : 'Unopposed') : notRecorded ? '<span class="election-delta--none" title="No votes are recorded for this contest in the sources">Not recorded</span>' : this.valueWithPartyAndCandidateChange(formatNumber(votes), partyVoteDelta, candidateVoteDelta, 'count')}</td>
                    <td class="election-num">${unopposed || notRecorded || votePct === null ? '' : this.valueWithPartyAndCandidateChange(formatFixedPercent(votePct), partyPctDelta, candidatePctDelta, 'percent')}</td>
                    ${isWestminster ? `<td class="election-col-elected">${this.electedMark(statusKind === 'elected')}</td>` : `<td>${escapeHtml(statusText)}</td>`}
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
        ${unopposed || notRecorded ? '' : this.renderSingleSeatFptpVoteGraphic(rows, validPoll)}
      </div>
    `;
  }

  /**
   * A single-seat FPTP vote cell: the value, then the party's change and the candidate's own
   * change beneath it, each labelled, since both are small signed figures. A missing change is
   * "no previous result" (an en dash), as in valueWithChange.
   * @param {string | number} valueHtml
   * @param {unknown} partyChange
   * @param {unknown} candidateChange
   * @param {string} [kind]
   */
  valueWithPartyAndCandidateChange(valueHtml, partyChange, candidateChange, kind = 'count') {
    /**
     * @param {string} label
     * @param {unknown} change
     */
    const line = (label, change) => {
      const known = change !== null && change !== undefined && Number.isFinite(Number(change));
      return `<span class="election-cell-change election-cell-change--labelled">`
        + `<span class="election-cell-change__label">${label}<span class="visually-hidden"> change</span></span> `
        + (known
          ? formatChange(change, kind)
          : '<span class="visually-hidden">no previous result</span><span class="election-delta election-delta--none" aria-hidden="true">\u2013</span>')
        + '</span>';
    };
    return `<span class="election-cell-stack"><span class="election-cell-value">${valueHtml}</span>`
      + `${line('Party', partyChange)}${line('Cand.', candidateChange)}</span>`;
  }

  /**
   * @param {Array<ResultRow & { votes: number, index: number }>} [rows]  the result table's rows
   * @param {number} [validPoll]
   */
  renderSingleSeatFptpVoteGraphic(rows = [], validPoll = 0) {
    const visibleRows = rows.filter((row) => row['name'] || row['party'] || row.votes > 0);
    if (!visibleRows.length) return '';
    const maxVotes = Math.max(1, ...visibleRows.map((row) => numberOrZero(row.votes)));
    const totalVotes = visibleRows.reduce((sum, row) => sum + numberOrZero(row.votes), 0);
    return `
      <aside class="test2-fptp-vote-graphic transfer-animation-preview preview-westminster" aria-label="Static candidate vote graphic">
        <div class="preview-stage">
          <div class="test2-fptp-vote-graphic__title">Candidate votes</div>
          <div class="test2-fptp-vote-graphic__animation" role="list">
            ${visibleRows.map((row) => {
              const barWidth = Math.max(row.votes > 0 ? 6 : 0, Math.min(100, row.votes / maxVotes * 100));
              const share = Number.isFinite(Number(row['votePct'])) ? Number(row['votePct']) : (validPoll ? row.votes / validPoll * 100 : (totalVotes ? row.votes / totalVotes * 100 : null));
              const label = row['name'] || row['party'] || `Candidate ${row.index + 1}`;
              const ariaParts = [
                label,
                row['party'] ? `${row['party']}` : '',
                `${formatNumber(row.votes)} votes`,
                share === null ? '' : `${formatFixedPercent(share)}`
              ].filter(Boolean);
              return `
                <div class="test2-fptp-vote-graphic__candidate${row['statusKind'] === 'elected' ? ' test2-fptp-vote-graphic__candidate--elected' : ''}" role="listitem" aria-label="${escapeHtml(ariaParts.join(', '))}">
                  <div class="test2-fptp-vote-graphic__candidate-label" title="${escapeHtml(label)}">${escapeHtml(label)}</div>
                  <div class="test2-fptp-vote-graphic__bar" style="--vote-width:${barWidth.toFixed(2)}%;--vote-colour:${escapeHtml(row['colour'])};">
                    <span>${formatNumber(row.votes)}</span>
                  </div>
                  <div class="test2-fptp-vote-graphic__meta">${share === null ? '' : formatFixedPercent(share)}</div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </aside>
    `;
  }

  /**
   * @param {ResultCandidate[]} [candidates]
   * @param {BundleResult} [result]
   */
  renderConstituencyPartyTable(candidates = [], result = {}) {
    if (!candidates.length) return '<p class="election-no-data">No party-level result table is available for this entry.</p>';
    const current = this.buildMainStyleConstituencyPartyRows(result, candidates);
    const previousResult = this.findPreviousSelectedResult(result);
    const previous = this.buildMainStyleConstituencyPartyRows(previousResult, previousResult?.candidates || []);
    const previousByParty = new Map(previous.rows.map((row) => [row.key, row]));
    // No previous contest for this area (a series' first election), or a party that did not
    // stand in it: the changes are null -- shown as an en dash -- not the whole figure again.
    // A party that stood and won nothing keeps its real zero, so its gain still reads +N.
    const rows = current.rows.map((row) => {
      const previousRow = previousResult ? previousByParty.get(row.key) || null : null;
      return {
        ...row,
        stoodDelta: previousRow ? row.stood - numberOrZero(previousRow.stood) : null,
        electedDelta: previousRow ? row.seats - numberOrZero(previousRow.seats) : null,
        firstPrefsDelta: previousRow ? row.firstPrefs - numberOrZero(previousRow.firstPrefs) : null,
        pctDelta: previousRow ? knownChange(row.pct, previousRow.pct) : null
      };
    }).sort((a, b) => {
      if (numberOrZero(b.seats) !== numberOrZero(a.seats)) return numberOrZero(b.seats) - numberOrZero(a.seats);
      if (numberOrZero(b.firstPrefs) !== numberOrZero(a.firstPrefs)) return numberOrZero(b.firstPrefs) - numberOrZero(a.firstPrefs);
      return String(a.party || '').localeCompare(String(b.party || ''));
    });
    const maxSeats = Math.max(0, ...rows.map((row) => numberOrZero(row.seats)));
    const maxFirstPrefs = Math.max(0, ...rows.map((row) => numberOrZero(row.firstPrefs)));
    // A contest returned without a poll, or whose votes no source gives, has no votes and no
    // shares: not 0 and 0.00% (review A10).
    const noPoll = contestPollStatus({ ...result, candidates, validPoll: current.validPoll }) !== 'polled';
    /**
     * @param {number | null} currentValue
     * @param {number | null} previousValue
     */
    const knownDelta = (currentValue, previousValue) => previousResult && currentValue !== null && previousValue !== null ? currentValue - previousValue : null;
    const validDelta = knownDelta(current.validPoll, previous.validPoll);
    const turnoutDelta = knownDelta(current.totalPoll, previous.totalPoll);
    const spoiledDelta = knownDelta(current.spoiled, previous.spoiled);
    const didNotVoteDelta = knownDelta(current.didNotVote, previous.didNotVote);
    const electorateDelta = knownDelta(current.electorate, previous.electorate);
    /**
     * @param {unknown} currentValue
     * @param {unknown} previousValue
     */
    const shouldRenderSummary = (currentValue, previousValue) => currentValue !== null || previousValue !== null;
    return `
      <div class="election-party-wrapper election-party-wrapper--pane-sticky">
        <table class="election-party-table election-results-table--constituency-party">
          <thead>
            <tr>
              <th data-sort-key="rank">#</th>
              <th class="election-colour-col"></th>
              <th data-sort-key="party">Party</th>
              <th class="election-num" data-sort-key="stood" aria-label="Stood, with change">Stood</th>
              <th class="election-num" data-sort-key="elected" aria-label="Elected, with change">Elected</th>
              <th class="election-num" data-sort-key="firstPrefs" aria-label="${this.isPluralityElection() ? 'Votes' : '1st prefs'}, with change">${this.isPluralityElection() ? 'Votes' : '1st prefs'}</th>
              <th class="election-num" data-sort-key="firstPrefsPct" aria-label="${this.isPluralityElection() ? 'Vote share' : '1st prefs %'}, with change">${this.isPluralityElection() ? 'Votes %' : '1st prefs %'}</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((row, index) => {
              const isSeatWinner = row.seats === maxSeats && maxSeats > 0;
              const isFirstPrefWinner = row.firstPrefs === maxFirstPrefs && maxFirstPrefs > 0;
              return `
                <tr class="election-party-row"
                  data-rank="${index + 1}"
                  data-party="${escapeHtml(row.party)}"
                  data-stood="${row.stood}"
                  data-stooddelta="${row.stoodDelta ?? ''}"
                  data-elected="${row.seats}"
                  data-electeddelta="${row.electedDelta ?? ''}"
                  data-firstprefs="${row.firstPrefs}"
                  data-firstprefsdelta="${row.firstPrefsDelta ?? ''}"
                  data-firstprefspct="${row.pct}"
                  data-firstprefspctdelta="${row.pctDelta ?? ''}">
                  <td class="election-rank-col${isSeatWinner ? ' election-party-emphasis' : ''}">${escapeHtml(rankLabel(index))}</td>
                  <td class="election-colour-col"${this.colourTabStyle(this.mainPanePartyColour(row.party, row.colour))}></td>
                  <td class="${isSeatWinner ? ' election-party-emphasis' : ''}">${this.renderElectionEntityButton('party', row.party, this.partyLabel(row.party), 'election-cell-wrap')}${labelsAsPrintedHtml(row.labelsAsPrinted)}</td>
                  <td class="election-num">${valueWithChange(formatNumber(row.stood), row.stoodDelta)}</td>
                  <td class="election-num${isSeatWinner ? ' election-party-emphasis' : ''}">${valueWithChange(formatNumber(row.seats), row.electedDelta)}</td>
                  <td class="election-num${isFirstPrefWinner ? ' election-party-emphasis' : ''}">${noPoll ? NO_VOTES_CELL : valueWithChange(formatNumber(row.firstPrefs), row.firstPrefsDelta)}</td>
                  <td class="election-num${isFirstPrefWinner ? ' election-party-emphasis' : ''}">${noPoll ? NO_VOTES_CELL : row.pct === null ? NOT_RECORDED_CELL : valueWithChange(formatFixedPercent(row.pct), row.pctDelta, 'points')}</td>
                </tr>
              `;
            }).join('')}
            ${partyControlNoteRow(current.rows, previousResult ? previous.rows : null)}
            ${current.seatShortfall.missing > 0 ? `<tr class="election-table-note-row"><td class="election-rank-col">-</td><td></td><td colspan="5">${escapeHtml(seatShortfallText(current.seatShortfall))}</td></tr>` : ''}
            ${this.renderSelectedPartySummaryRow('Valid', current.totalStood, current.totalElected, current.validPoll, validDelta, current.validPct, knownDelta(current.validPct, previous.validPct))}
            ${shouldRenderSummary(current.totalPoll, previous.totalPoll) ? this.renderSelectedPartySummaryRow('Turnout', null, null, current.totalPoll, turnoutDelta, current.turnoutPct, knownDelta(current.turnoutPct, previous.turnoutPct)) : ''}
            ${shouldRenderSummary(current.spoiled, previous.spoiled) ? this.renderSelectedPartySummaryRow('Spoiled', null, null, current.spoiled, spoiledDelta, current.spoiledPct, knownDelta(current.spoiledPct, previous.spoiledPct)) : ''}
            ${shouldRenderSummary(current.didNotVote, previous.didNotVote) ? this.renderSelectedPartySummaryRow('No vote', null, null, current.didNotVote, didNotVoteDelta, current.didNotVotePct, knownDelta(current.didNotVotePct, previous.didNotVotePct)) : ''}
            ${shouldRenderSummary(current.electorate, previous.electorate) ? this.renderSelectedPartySummaryRow('Electorate', null, null, current.electorate, electorateDelta, current.electorate ? 100 : null, false) : ''}
          </tbody>
        </table>
      </div>
    `;
  }

  /**
   * @param {BundleResult | null} [result]
   * @param {ResultCandidate[]} [fallbackCandidates]
   */
  buildMainStyleConstituencyPartyRows(result = {}, fallbackCandidates = []) {
    // The API's lite bundle omits countGroup, because it is byte-identical to the count
    // rows inside animationPayload and shipping both doubled a third of the payload.
    // Static bundles still carry it, so prefer it when present.
    const countGroup = Array.isArray(result?.countGroup)
      ? result.countGroup
      : (result?.animationPayload?.Constituency?.countGroup || []);
    const countInfo = result?.countInfo || {};
    const validPoll = numberOrZero(countInfo['Valid_Poll']) || numberOrZero(result?.validPoll);
    const totalPoll = (numberOrZero(countInfo['Total_Poll']) || numberOrZero(result?.totalPoll)) || null;
    const electorate = (numberOrZero(countInfo['Total_Electorate']) || numberOrZero(result?.electorate)) || null;
    const spoiled = (numberOrZero(countInfo['Spoiled']) || numberOrZero(result?.spoiled)) || null;
    const didNotVote = electorate !== null && totalPoll !== null ? Math.max(0, electorate - totalPoll) : null;
    const partyMap = new Map();
    const seenCandidates = new Set();
    const electedCandidates = new Set();
    const candidateMetaById = new Map();
    // The canonical party each candidate stands for (partyId and partyName, from the records),
    // by candidate id, so count rows group by party, not by each ballot's printed label.
    /** @type {Map<string, ResultCandidate>} */
    const candidateById = new Map();
    (Array.isArray(result?.candidates) && result.candidates.length ? result.candidates : fallbackCandidates)
      .forEach((candidate, index) => candidateById.set(String(candidate.id || candidate['candidateId'] || String(index + 1)), candidate));
    // The fallback carries the candidate's name because isMainStyleCandidateRow rejects a
    // row without one. Before it did, every fallback row was discarded and the party table
    // came up with only its summary lines -- which on the API path, where countGroup is
    // absent until a constituency's detail arrives, was every constituency table.
    const rows = countGroup.length ? countGroup : fallbackCandidates.map((candidate, index) => ({
      Candidate_Id: candidate.id || candidate['candidateId'] || String(index + 1),
      candidateName: candidate.name || candidate['candidate'] || '',
      Count_Number: '1',
      Party_Name: candidate.party || NO_LABEL,
      Party_Colour: this.mainPanePartyColour(candidate.party, candidate.colour),
      Status: candidate.elected ? 'Elected' : candidate.status || '',
      Total_Votes: candidate.firstPrefs ?? candidate.votes ?? 0
    }));
    for (const row of rows) {
      if (!isMainStyleCandidateRow(row)) continue;
      const candidateId = String(row.Candidate_Id || '');
      const candidate = candidateById.get(candidateId);
      const label = normalizeParty(row.Party_Name) || NO_LABEL;
      // Grouped by the canonical party when the records give one (owner, O3), shown by its
      // name with the label as printed beside it where that differs; else by the label.
      const display = candidate?.partyId ? candidatePartyDisplay(candidate) : null;
      const party = display?.name || label;
      const partyKey = normalizeName(candidate?.partyId ? candidatePartyKey(candidate) : label);
      const totalVotes = numberOrZero(row.Total_Votes);
      // parseInt reads its argument as a string.
      const countNumber = parseInt(/** @type {string} */ (row.Count_Number), 10) || 1;
      if (!partyMap.has(partyKey)) {
        partyMap.set(partyKey, {
          key: partyKey,
          party,
          colour: this.mainPanePartyColour(label, row.Party_Colour),
          stood: 0,
          seats: 0,
          firstPrefs: 0,
          pct: 0,
          /** @type {string[]} */
          labelsAsPrinted: []
        });
      }
      const partyRow = partyMap.get(partyKey);
      if (display?.asPrinted && !partyRow.labelsAsPrinted.includes(display.asPrinted)) partyRow.labelsAsPrinted.push(display.asPrinted);
      if (!candidateMetaById.has(candidateId)) candidateMetaById.set(candidateId, { party: partyKey, excluded: false });
      if (countNumber === 1 && !seenCandidates.has(candidateId)) {
        seenCandidates.add(candidateId);
        partyRow.firstPrefs += totalVotes;
        partyRow.stood += 1;
      }
      /** @type {import('../src/election/results-model.mjs').SelectedPaneStatusKind} */
      const status = selectedPaneStatusKind(row.Status);
      if (status === 'excluded') candidateMetaById.get(candidateId).excluded = true;
      if (status === 'elected' && !electedCandidates.has(candidateId)) {
        electedCandidates.add(candidateId);
        partyRow.seats += 1;
      }
    }
    // Seats whose winners the data does not name are stated, never handed to the best-placed
    // candidates not marked elected (review A12: that invented winners).
    const shortfall = seatShortfall(countInfo['Number_Of_Seats'] ?? result?.seatsTotal ?? result?.seatsWon, electedCandidates.size);
    const outputRows = [...partyMap.values()].map((row) => ({
      ...row,
      pct: validPoll > 0 ? (row.firstPrefs / validPoll * 100) : null
    }));
    const totalStood = outputRows.reduce((sum, row) => sum + numberOrZero(row.stood), 0);
    const totalElected = outputRows.reduce((sum, row) => sum + numberOrZero(row.seats), 0);
    return {
      rows: outputRows,
      validPoll,
      totalPoll,
      electorate,
      spoiled,
      didNotVote,
      turnoutPct: electorate !== null && totalPoll !== null && electorate > 0 ? (totalPoll / electorate * 100) : null,
      // No electorate (null) is not above 0.
      validPct: shareOf(validPoll || null, electorate),
      spoiledPct: electorate !== null && spoiled !== null && electorate > 0 ? (spoiled / electorate * 100) : null,
      didNotVotePct: electorate !== null && didNotVote !== null && electorate > 0 ? (didNotVote / electorate * 100) : null,
      totalStood,
      totalElected,
      seatShortfall: shortfall
    };
  }

  /**
   * @param {BundleResult} [result]
   * @returns {BundleResult | null}
   */
  findPreviousSelectedResult(result = {}) {
    const keys = new Set(resultKeys(result));
    if (!keys.size) return null;
    return (this.previousBundle?.results || []).find((candidate) => resultKeys(candidate).some((key) => keys.has(key))) || null;
  }

  // A summary line of renderConstituencyPartyTable. voteDelta and pctDelta follow
  // valueWithChange: a number, null for "no previous result", or false for nothing to compare.
  /**
   * @param {string} label
   * @param {unknown} stoodValue
   * @param {unknown} electedValue
   * @param {unknown} voteValue
   * @param {unknown} voteDelta
   * @param {unknown} pctValue
   * @param {unknown} pctDelta
   */
  renderSelectedPartySummaryRow(label, stoodValue, electedValue, voteValue, voteDelta, pctValue, pctDelta) {
    const present = (/** @type {unknown} */ value) => value !== null && value !== undefined;
    return `<tr class="election-table-summary-row"><td class="election-rank-col">-</td><td></td><td><strong>${escapeHtml(label)}</strong></td>`
      + `<td class="election-num">${present(stoodValue) ? formatNumber(stoodValue) : '-'}</td>`
      + `<td class="election-num">${present(electedValue) ? formatNumber(electedValue) : '-'}</td>`
      + `<td class="election-num election-cell-strong">${voteValue ? valueWithChange(formatNumber(voteValue), voteDelta) : NOT_RECORDED_CELL}</td>`
      + `<td class="election-num election-cell-strong">${pctValue !== null && pctValue !== undefined && pctValue !== '' && Number.isFinite(Number(pctValue)) ? valueWithChange(formatFixedPercent(pctValue), pctDelta, 'points') : NOT_RECORDED_CELL}</td></tr>`;
  }

  // The party tables use a two-row header: group cells (Candidates / Seats / 1st
  // preferences) above leaf cells. Visually that disambiguates, so four columns can all
  // read "+/-" and three can read "No." without confusing a sighted reader.
  //
  // It confuses everyone else. A screen reader announces the leaf cell alone, so a user
  // heard "+/-" four times with no way to tell seats from votes, and the sort menu named
  // the column the same way. `scope="col"` plus an explicit accessible name fixes both
  // without changing a pixel: the VISIBLE text stays "+/-".
  //
  // The name is passed IN FULL, not composed from the group, for two reasons. The group
  // alone is not enough -- "Seats" spans No., +/-, % and +/- again, so two of its four
  // leaves would still have collided. And the same leaf INDEX means different things in
  // different tables here, so it cannot be derived from the index either. Both were
  // tried; both produced wrong names.
  /**
   * @param {string} label
   * @param {number} index
   * @param {string} [accessibleName]
   */
  renderMainParityLeafTh(label, index, accessibleName = '') {
    const qualified = accessibleName || label;
    return `<th class="election-num" scope="col" data-leaf-col-idx="${index}"`
      + ` aria-label="${escapeHtml(qualified)}" title="${escapeHtml(qualified)}">`
      + `${escapeHtml(label)}</th>`;
  }

  /**
   * @param {string} top
   * @param {string} bottom
   */
  renderTwoLineHeader(top, bottom) {
    return `<span class="election-th-two-line"><span>${escapeHtml(top)}</span><span>${escapeHtml(bottom)}</span></span>`;
  }

  /**
   * What a candidate button opens: the person's id where the results carry one, so the page is
   * theirs and not a namesake's (UX review 2026-10-31, H5 -- by name alone the Alliance Ian
   * Paisley of Holywood opened the DUP leader's page). Without an id, the name with the party
   * and the election's date, which the page uses to tell people of one name apart.
   * @param {ResultRow} [candidate]
   */
  candidateEntityKey(candidate = {}) {
    const rawId = candidate['personId'] ?? candidate['sourcePersonId'] ?? (/^\d+$/.test(String(candidate['id'] ?? '')) ? candidate['id'] : null);
    if (rawId !== null && rawId !== undefined && String(rawId).trim() !== '') return String(rawId).trim();
    return [candidate['name'] || candidate['candidate'] || '', candidate['party'] || '', this.activeEntry?.date || ''].join('|');
  }

  /**
   * @param {string} kind
   * @param {unknown} key
   * @param {unknown} labelHtml
   * @param {string} [extraClass]
   */
  renderElectionEntityButton(kind, key, labelHtml, extraClass = '') {
    // A candidate with no label has no party to open: the label is plain text.
    if (kind === 'party' && (!String(key || '').trim() || key === NO_LABEL)) return `<span class="${extraClass}">${labelHtml}</span>`;
    const safeKind = escapeHtml(kind);
    return `<button type="button" class="election-entity-link ${extraClass}" data-election-entity="${safeKind}" data-election-entity-kind="${safeKind}" data-election-entity-key="${escapeHtml(key || '')}">${labelHtml}</button>`;
  }

  /**
   * A candidate's name in a results table, opening the candidate: the cleaned name where the
   * records build made one, with the name as printed beside it where that differs (decision O5),
   * as Browse and the Elections app show it.
   * @param {ResultCandidate} candidate
   * @param {string} key  the candidate's entity key (candidateEntityKey)
   */
  candidateNameCell(candidate, key) {
    const { name, asPrinted } = candidateNameDisplay(candidate);
    const button = this.renderElectionEntityButton('candidate', key, escapeHtml(name), 'election-cell-wrap');
    return asPrinted ? `${button} <span class="election-label-as-printed">(as printed: ${escapeHtml(asPrinted)})</span>` : button;
  }

  /**
   * A party name in a results table: its abbreviation, with the full name on hover.
   * @param {unknown} party
   */
  partyLabel(party) {
    // Nothing printed and nothing inferred: "No label", in grey, never "Independent".
    if (!String(party || '').trim() || party === NO_LABEL) return `<span class="election-no-label">${escapeHtml(NO_LABEL)}</span>`;
    return partyLabelHtml(party, escapeHtml);
  }

  /**
   * Beneath a candidate's party: only the mark for a label inferred by research rather than
   * printed (shown in both views, the evidence on hover). The ballot paper description and the
   * label as printed are in the "As printed" column (printedLabelCell), which the reader turns on
   * with "Show labels as printed" (packages/map/src/printed-labels.mjs); by default a table shows the party or
   * independent label each candidate is read as, and nothing else.
   * @param {ResultRow | null | undefined} candidate
   */
  ballotDescriptionHtml(candidate) {
    return candidate?.['partyInferred']
      ? `<span class="election-ballot-description" title="${escapeHtml(candidate['partyBasis'] ? `Label inferred: ${candidate['partyBasis']}` : 'Label inferred, not printed for this election')}">inferred</span>`
      : '';
  }

  /**
   * The "As printed" cell: the ballot description, else the label as printed, else blank.
   * @param {ResultRow | null | undefined} candidate
   */
  printedLabelCell(candidate) {
    return `<td class="election-col-printed"><span class="election-cell-wrap">${escapeHtml(printedLabelText(candidate))}</span></td>`;
  }

  /**
   * The "As printed" header cell (rowspan for the tables with a two-row header).
   * @param {number} [rowspan]
   */
  printedLabelHeader(rowspan = 1) {
    return `<th${rowspan > 1 ? ` rowspan="${rowspan}"` : ''} class="election-col-printed" title="The ballot paper description, or the label as printed in the cited newspaper or report">As printed</th>`;
  }

  /** "Show labels as printed", above a table that lists candidates. */
  printedLabelsToggle() {
    return printedLabelsToggleHtml(escapeHtml, 'printed-labels-toggle election-printed-toggle');
  }

  /**
   * Attributes for a cell showing a party: the party colour as a narrow tab down its left edge.
   * @param {unknown} colour
   * @param {string} [extraClass]
   */
  partyCellAttrs(colour, extraClass = '') {
    return ` class="election-party-cell${extraClass ? ` ${extraClass}` : ''}" style="--party-colour:${escapeHtml(colour || 'transparent')}"`;
  }

  /**
   * Style for a table's own colour column, which is drawn as the tab.
   * @param {unknown} colour
   */
  colourTabStyle(colour) {
    return ` style="--party-colour:${escapeHtml(colour || 'transparent')}"`;
  }

  isWestminsterElection() {
    return normalizeName(this.activeBundle?.body || this.activeEntry?.body || '') === 'house of commons of the united kingdom';
  }

  /**
   * Westminster results show a tick or a cross rather than "Elected" / "Not elected" and a count of 1/1.
   * @param {unknown} elected
   */
  electedMark(elected) {
    return elected
      ? '<span class="election-elected-mark election-elected-mark--yes" role="img" aria-label="Elected" title="Elected">✓</span>'
      : '<span class="election-elected-mark election-elected-mark--no" role="img" aria-label="Not elected" title="Not elected">✕</span>';
  }

  /**
   * @template {ResultRow} R
   * @param {R[]} [rows]
   * @returns {R[]}
   */
  orderPartyRowsLikeMain(rows = []) {
    return [...rows].sort((a, b) => {
      const seatDelta = numberOrZero(b['seats']) - numberOrZero(a['seats']);
      if (seatDelta) return seatDelta;
      const voteDelta = numberOrZero(b['votes']) - numberOrZero(a['votes']);
      if (voteDelta) return voteDelta;
      return String(a['party'] || '').localeCompare(String(b['party'] || ''), undefined, { numeric: true, sensitivity: 'base' });
    });
  }

  /** @param {ParentNode | null | undefined} container */
  setupResultsTableControls(container) {
    const tables = [...(/** @type {NodeListOf<HTMLTableElement> | undefined} */ (container?.querySelectorAll?.('.election-party-table, .election-count-table')) || [])];
    tables.forEach((table) => this.setupSingleResultsTableControls(table));
    this.syncResultsTableStickyWidths(container);
    requestAnimationFrame(() => this.syncResultsTableStickyWidths(container));
  }

  /**
   * Pin each frozen column where the columns before it actually end.
   *
   * Results tables size every column to its values, so the CSS offsets, which assumed
   * fixed column widths, no longer line up. Frozen columns are among the first four, so
   * only header cells and the first four cells of each row are examined. Sticky
   * positioning is switched off while they are measured, so a pane scrolled sideways
   * does not shift the measurement, and offsets rather than client rects are used, so a
   * scaled pane does not either.
   * @param {ParentNode | null | undefined} container
   */
  syncResultsTableStickyWidths(container) {
    const tables = [...(/** @type {NodeListOf<HTMLTableElement> | undefined} */ (container?.querySelectorAll?.('.election-party-table, .election-count-table')) || [])];
    for (const table of tables) {
      const sticky = [.../** @type {NodeListOf<HTMLElement>} */ (table.querySelectorAll('thead th, tbody td:nth-child(-n+4)'))].filter((cell) => {
        const style = getComputedStyle(cell);
        return style.position === 'sticky' && style.left !== 'auto';
      });
      if (!sticky.length) continue;
      sticky.forEach((cell) => { cell.style.position = 'static'; });
      const offsets = sticky.map((cell) => {
        let left = 0;
        for (let node = /** @type {HTMLElement | null} */ (cell); node && node !== table; node = /** @type {HTMLElement | null} */ (node.offsetParent)) left += node.offsetLeft;
        return Math.max(0, Math.round(left));
      });
      sticky.forEach((cell, index) => {
        cell.style.position = '';
        cell.style.left = `${offsets[index]}px`;
      });
    }
  }

  /**
   * Release the sort-and-filter controls of every table under root, before it is drawn over
   * (setupSingleResultsTableControls listens for this; review E2).
   * @param {Element | null | undefined} root
   */
  disposeTableControls(root) {
    root?.querySelectorAll('table').forEach((table) => table.dispatchEvent(new CustomEvent('test2:dispose-table-controls')));
  }

  /** @param {HTMLTableElement} table */
  setupSingleResultsTableControls(table) {
    if (!table || table.dataset['tableControlsReady'] === '1') return;
    const tbody = table.querySelector('tbody');
    const leafHeaders = [.../** @type {NodeListOf<HTMLElement>} */ (table.querySelectorAll('thead th[data-leaf-col-idx]'))];
    const headers = leafHeaders.length ? leafHeaders : [.../** @type {NodeListOf<HTMLElement>} */ (table.querySelectorAll('thead th'))];
    if (!tbody || headers.length === 0) return;
    table.dataset['tableControlsReady'] = '1';

    /** @type {{ col: number | null, dir: string }} */
    const sortState = { col: null, dir: 'default' };
    /** @type {Map<number, Set<string>>} */
    const filterState = new Map();
    const originalRows = [...tbody.querySelectorAll('tr')].map((row, idx) => ({ row, idx }));
    const sortableRows = originalRows.filter(({ row }) => (
      !row.classList.contains('election-table-summary-row') && !row.classList.contains('election-table-note-row')
    ));
    const fixedRows = originalRows.filter(({ row }) => !sortableRows.some((item) => item.row === row));
    // Every listener this table's controls put on the document and window, released together
    // when the table is drawn over (disposeTableControls) or found gone (review E2: two
    // document listeners leaked per render and an open menu was left orphaned).
    const controls = new AbortController();
    const dispose = () => {
      closeMenu();
      controls.abort();
    };
    /** @type {HTMLElement | null} */
    let activeMenu = null;
    /** @type {HTMLElement | null} */
    let activeMenuBtn = null;
    /** @type {(() => void) | null} */
    let activeMenuPositioner = null;

    /** @param {unknown} text */
    const parseMaybeNumber = (text) => {
      const cleaned = String(text || '')
        .replace(/,/g, '')
        .replace(/%/g, '')
        .replace(/[+\u2212]/g, (match) => (match === '\u2212' ? '-' : '+'))
        .trim();
      if (!cleaned || cleaned === '-' || cleaned === '�' || cleaned.toLowerCase() === 'n/a') return null;
      const value = Number(cleaned);
      return Number.isFinite(value) ? value : null;
    };
    /** @param {unknown} text */
    const parseMaybeOrdinal = (text) => {
      const cleaned = String(text || '').trim().toLowerCase();
      if (!cleaned) return null;
      const rank = cleaned.match(/^(\d+)(st|nd|rd|th)?$/);
      if (rank) return Number(rank[1]);
      const count = cleaned.match(/count\s+(\d+)/);
      if (count) return Number(count[1]);
      return null;
    };
    // A cell may carry its change beneath its value (valueWithChange); sorting and filtering
    // read the value alone.
    /**
     * @param {HTMLTableRowElement} row
     * @param {number} colIdx
     */
    const getCellText = (row, colIdx) => {
      const cell = row.children[colIdx];
      if (!cell) return '';
      return (cell.querySelector('.election-cell-value') || cell).textContent.trim();
    };
    /**
     * @param {HTMLElement | null | undefined} th
     * @param {number} fallbackIdx
     */
    const headerColumnIndex = (th, fallbackIdx) => {
      const mapped = Number(th?.dataset?.['leafColIdx']);
      return Number.isFinite(mapped) ? mapped : fallbackIdx;
    };
    /**
     * @param {number} colIdx
     * @param {HTMLElement | null | undefined} th
     */
    const inferColumnKind = (colIdx, th) => {
      const sample = sortableRows.slice(0, 40).map(({ row }) => getCellText(row, colIdx)).filter(Boolean);
      const numHits = sample.filter((value) => parseMaybeNumber(value) !== null).length;
      const ordHits = sample.filter((value) => parseMaybeOrdinal(value) !== null).length;
      const headerText = (th?.textContent || '').trim().toLowerCase();
      if (headerText.includes('rank')) return 'ordinal';
      const chronological = chronologicalColumnKind(sample, headerText);
      if (chronological) return chronological;
      if (sample.length > 0 && numHits / sample.length >= 0.8) return 'numeric';
      if (sample.length > 0 && ordHits / sample.length >= 0.8) return 'ordinal';
      return 'text';
    };

    /**
     * @param {{ row: HTMLTableRowElement, idx: number }} a
     * @param {{ row: HTMLTableRowElement, idx: number }} b
     * @param {number} colIdx
     * @param {string} direction
     * @param {string} kind
     */
    const compareRows = (a, b, colIdx, direction, kind) => {
      if (direction === 'default') return a.idx - b.idx;
      const av = getCellText(a.row, colIdx);
      const bv = getCellText(b.row, colIdx);
      let comparison = 0;
      if (kind === 'date' || kind === 'year') {
        comparison = compareColumnValues(kind, av, bv);
      } else if (kind === 'numeric') {
        const an = parseMaybeNumber(av);
        const bn = parseMaybeNumber(bv);
        if (an !== null && bn !== null) comparison = an - bn;
        else if (an !== null) comparison = 1;
        else if (bn !== null) comparison = -1;
        else comparison = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
      } else if (kind === 'ordinal') {
        const ao = parseMaybeOrdinal(av);
        const bo = parseMaybeOrdinal(bv);
        if (ao !== null && bo !== null) comparison = ao - bo;
        else comparison = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
      } else {
        comparison = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
      }
      return direction === 'asc' ? comparison : -comparison;
    };

    const closeMenu = () => {
      if (activeMenu) activeMenu.remove();
      if (activeMenuBtn) activeMenuBtn.classList.remove('election-th-btn--open');
      if (activeMenuPositioner) {
        window.removeEventListener('resize', activeMenuPositioner);
        window.removeEventListener('scroll', activeMenuPositioner, true);
        window.visualViewport?.removeEventListener('resize', activeMenuPositioner);
      }
      activeMenu = null;
      activeMenuBtn = null;
      activeMenuPositioner = null;
    };

    /**
     * The menu under (or over) its header cell, inside the visible viewport: measured with its
     * values listed, in viewport coordinates (position: fixed), and clamped (review E2). A
     * header no longer on the page (the table was drawn again) closes the menu instead.
     * @param {HTMLElement | null} menu
     * @param {HTMLElement | null} anchorBtn
     */
    const positionElectionFilterMenu = (menu, anchorBtn) => {
      if (!menu || !anchorBtn) return;
      if (!anchorBtn.isConnected) { closeMenu(); return; }
      const margin = 8;
      const viewport = menuViewport(window, document.documentElement);
      const headerRect = document.querySelector('.app-header')?.getBoundingClientRect?.();
      // A finite bottom means there is a header.
      const topBoundary = Number.isFinite(headerRect?.bottom) ? Math.ceil(/** @type {DOMRect} */ (headerRect).bottom) + margin : margin;
      const viewportMaxWidth = Math.max(160, viewport.width - (margin * 2));
      menu.style.width = `${Math.min(248, viewportMaxWidth)}px`;
      menu.style.maxWidth = `${viewportMaxWidth}px`;
      menu.style.maxHeight = '';
      menu.style.overflow = 'hidden';
      const valuesHost = /** @type {HTMLElement | null} */ (menu.querySelector('[data-role="values"]'));
      if (valuesHost) valuesHost.style.maxHeight = '';
      const measured = menu.getBoundingClientRect();
      const place = placeColumnMenu(anchorBtn.getBoundingClientRect(), { width: measured.width, height: measured.height }, viewport, { margin, topBoundary });
      menu.style.maxHeight = `${place.maxHeight}px`;
      if (valuesHost) {
        const children = [...menu.children];
        const nonValuesHeight = children
          .filter((child) => child !== valuesHost)
          .reduce((sum, child) => sum + child.getBoundingClientRect().height, 0);
        const gapHeight = Math.max(0, children.length - 1) * 6;
        valuesHost.style.maxHeight = `${Math.max(48, place.maxHeight - nonValuesHeight - gapHeight - 2)}px`;
      }
      const final = menu.getBoundingClientRect();
      const placed = placeColumnMenu(anchorBtn.getBoundingClientRect(), { width: final.width, height: final.height }, viewport, { margin, topBoundary });
      menu.style.left = `${placed.left}px`;
      menu.style.top = `${placed.top}px`;
    };

    /** @param {number} colIdx @param {string} kind */
    const getUniqueValues = (colIdx, kind) => {
      const values = new Map();
      sortableRows.forEach(({ row }) => {
        const raw = getCellText(row, colIdx);
        if (!values.has(raw)) values.set(raw, raw);
      });
      return [...values.values()].sort((a, b) => compareColumnValues(kind, a, b));
    };

    const applyState = () => {
      let visibleRows = sortableRows.filter(({ row }) => {
        for (const [colIdx, selected] of filterState.entries()) {
          if (!(selected instanceof Set) || selected.size === 0) continue;
          const value = getCellText(row, colIdx);
          if (!selected.has(value)) return false;
        }
        return true;
      });
      const colIdx = sortState.col ?? headerColumnIndex(headers[0], 0);
      const sortHeader = headers.find((th, idx) => headerColumnIndex(th, idx) === colIdx) || headers[0];
      const kind = inferColumnKind(colIdx, sortHeader);
      visibleRows = [...visibleRows].sort((a, b) => compareRows(a, b, colIdx, sortState.dir, kind));
      tbody.innerHTML = '';
      visibleRows.forEach(({ row }) => tbody.appendChild(row));
      fixedRows.forEach(({ row }) => tbody.appendChild(row));
      requestAnimationFrame(() => this.syncResultsTableStickyWidths(table.closest('#electionResultsPane') || table.parentElement));

      headers.forEach((header, idx) => {
        if (!header.querySelector('[data-table-filter-sort-indicator]')) return;
        const column = headerColumnIndex(header, idx);
        const filtered = filterState.has(column) && (filterState.get(column)?.size ?? 0) > 0;
        const sorted = sortState.col === column && sortState.dir !== 'default';
        // Only a column that has been changed shows anything (table-header-menu.mjs).
        paintHeaderMenuState(header, { sortDir: sorted ? sortState.dir : null, filtered });
      });
    };

    /**
     * @param {number} idx
     * @param {HTMLElement} anchorBtn
     */
    const openMenuForColumn = (idx, anchorBtn) => {
      closeMenu();
      const th = headers[idx];
      const colIdx = headerColumnIndex(th, idx);
      const kind = inferColumnKind(colIdx, th);
      const options = getUniqueValues(colIdx, kind);
      const current = filterState.get(colIdx);
      const selected = new Set(current instanceof Set ? current : options);
      const menu = document.createElement('div');
      menu.className = 'election-filter-menu';
      menu.innerHTML = columnMenuHtml(kind);
      document.body.appendChild(menu);
      activeMenu = menu;
      activeMenuBtn = anchorBtn;
      anchorBtn.classList.add('election-th-btn--open');

      // The menu's markup above holds each of these.
      const valuesHost = /** @type {HTMLElement} */ (menu.querySelector('[data-role="values"]'));
      const renderValues = (needle = '') => {
        const query = needle.trim().toLowerCase();
        valuesHost.innerHTML = '';
        options
          .filter((raw) => columnValueMatches(kind, String(raw), query))
          .forEach((raw) => {
            const item = document.createElement('label');
            item.className = 'election-filter-menu__value';
            item.innerHTML = `<input type="checkbox" value="${escapeHtml(raw)}" ${selected.has(raw) ? 'checked' : ''}><span>${escapeHtml(columnValueLabel(kind, raw) || '(Blank)')}</span>`;
            const checkbox = /** @type {HTMLInputElement} */ (item.querySelector('input'));
            checkbox.addEventListener('change', () => {
              if (checkbox.checked) selected.add(raw);
              else selected.delete(raw);
            });
            valuesHost.appendChild(item);
          });
      };
      renderValues();
      positionElectionFilterMenu(menu, anchorBtn);
      activeMenuPositioner = () => positionElectionFilterMenu(menu, anchorBtn);
      window.addEventListener('resize', activeMenuPositioner, { signal: controls.signal });
      window.addEventListener('scroll', activeMenuPositioner, { capture: true, signal: controls.signal });
      window.visualViewport?.addEventListener('resize', activeMenuPositioner, { signal: controls.signal });

      const search = /** @type {HTMLInputElement | null} */ (menu.querySelector('.election-filter-menu__search'));
      search?.addEventListener('input', () => {
        renderValues(search.value || '');
        positionElectionFilterMenu(menu, anchorBtn);
      });

      menu.addEventListener('click', (event) => {
        const button = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest('button[data-action]'));
        if (!button) return;
        const action = button.dataset['action'];
        if (action === 'sort-asc') {
          sortState.col = colIdx;
          sortState.dir = 'asc';
          applyState();
          closeMenu();
        } else if (action === 'sort-desc') {
          sortState.col = colIdx;
          sortState.dir = 'desc';
          applyState();
          closeMenu();
        } else if (action === 'reset-sort') {
          sortState.col = null;
          sortState.dir = 'default';
          applyState();
          closeMenu();
        } else if (action === 'select-all') {
          options.forEach((value) => selected.add(value));
          renderValues(search?.value || '');
          positionElectionFilterMenu(menu, anchorBtn);
        } else if (action === 'deselect-all') {
          selected.clear();
          renderValues(search?.value || '');
          positionElectionFilterMenu(menu, anchorBtn);
        } else if (action === 'clear-filter') {
          filterState.delete(colIdx);
          applyState();
          closeMenu();
        } else if (action === 'apply') {
          if (selected.size === 0 || selected.size === options.length) filterState.delete(colIdx);
          else filterState.set(colIdx, new Set(selected));
          applyState();
          closeMenu();
        }
      });
    };

    /** @param {MouseEvent} event */
    const handleDocumentClick = (event) => {
      // The table was drawn over (a new render): its controls go, open menu and all.
      if (!table.isConnected) { dispose(); return; }
      if (!activeMenu) return;
      if (activeMenu.contains(/** @type {Node | null} */ (event.target))) return;
      if (activeMenuBtn && activeMenuBtn.contains(/** @type {Node | null} */ (event.target))) return;
      closeMenu();
    };
    /** @param {KeyboardEvent} event */
    const handleDocumentKeydown = (event) => {
      if (!table.isConnected) { dispose(); return; }
      if (event.key === 'Escape') closeMenu();
    };
    document.addEventListener('click', handleDocumentClick, { signal: controls.signal });
    document.addEventListener('keydown', handleDocumentKeydown, { signal: controls.signal });

    headers.forEach((header, idx) => {
      const label = header.innerHTML;
      header.innerHTML = '';
      const compact = ['election-col-compact', 'election-col-int', 'election-col-delta', 'election-col-delta-small', 'election-col-delta-votes',
        'election-col-pct', 'election-col-pct-main', 'election-col-pct-small', 'election-col-pct-delta-main', 'election-col-pct-delta-small',
        'election-col-count', 'election-col-status-count', 'election-col-votes'].some((name) => header.classList.contains(name));
      const wrap = headerMenuContents(label, { compact });
      if (header.classList.contains('election-colour-col')) {
        // The colour column sorts nothing: its label only.
        wrap.querySelector('[data-table-filter-sort-indicator]')?.remove();
      } else {
        // The header cell itself opens the sort and filter menu (table-header-menu.mjs). It used
        // to hold a separate button, which put a fixed-width control in every header and made
        // the narrow numeric columns wider than their numbers.
        bindHeaderMenuTrigger(header, () => {
          if (activeMenu && activeMenuBtn === header) closeMenu();
          else openMenuForColumn(idx, header);
        });
      }
      header.appendChild(wrap);
    });

    table.addEventListener('test2:dispose-table-controls', dispose, { once: true, signal: controls.signal });

    applyState();
  }

  // Summary lines for renderMainParityPartyTable. Each change follows valueWithChange: a number,
  // null for "no previous result", or false for a line with nothing to compare.
  /**
   * @param {string} label
   * @param {unknown} candidateValue
   * @param {unknown} seatValue
   * @param {string | number | null} seatPct
   * @param {unknown} seatPctDelta
   * @param {unknown} voteValue
   * @param {unknown} voteDelta
   * @param {string | number | null} pctValue
   * @param {unknown} pctDelta
   */
  renderMainParitySummaryRow(label, candidateValue, seatValue, seatPct, seatPctDelta, voteValue, voteDelta, pctValue, pctDelta) {
    const present = (/** @type {unknown} */ value) => value !== null && value !== undefined;
    return `<tr class="election-table-summary-row"><td class="election-rank-col">-</td><td><strong>${escapeHtml(label)}</strong></td>`
      + `<td class="election-num">${present(candidateValue) ? formatNumber(candidateValue) : '-'}</td>`
      + `<td class="election-num">${present(seatValue) ? formatNumber(seatValue) : '-'}</td>`
      + `<td class="election-num election-cell-strong">${seatPct ? valueWithChange(seatPct, seatPctDelta, 'percent') : '-'}</td>`
      + `<td class="election-num election-cell-strong">${voteValue ? valueWithChange(formatNumber(voteValue), voteDelta) : NOT_RECORDED_CELL}</td>`
      + `<td class="election-num election-cell-strong">${present(pctValue) && pctValue !== '' && Number.isFinite(Number(pctValue)) ? valueWithChange(formatFixedPercent(pctValue), pctDelta, 'percent') : NOT_RECORDED_CELL}</td></tr>`;
  }

  renderMapDisplayControls() {
    const geographyMode = this.activeGeographyMode();
    const modes = geographyMode?.stylingModes || this.activeEntry?.stylingModes || [];
    const geographyOptions = this.geographyModes();
    const geographyControl = geographyOptions.length > 1 ? `
      <label class="test2-election-panel__mode">
        <span>Geography</span>
        <select id="test2ElectionGeography">
          ${geographyOptions.map((mode) => `<option value="${escapeHtml(mode.id)}" ${mode.id === (geographyMode?.id || this.defaultGeographyModeId()) ? 'selected' : ''}>${escapeHtml(mode.label || mode.id)}</option>`).join('')}
        </select>
      </label>
    ` : '';
    const overlayControl = this.shouldRenderElectionOverlays() ? `
      <label class="test2-election-panel__mode">
        <span>Overlay</span>
        <select id="test2ElectionOverlay">
          <option value="circles" ${this.overlayMode === 'circles' ? 'selected' : ''}>Seat circles</option>
          <option value="bars" ${this.overlayMode === 'bars' ? 'selected' : ''}>Vote bars</option>
        </select>
      </label>
    ` : '';
    if (!modes.length && !overlayControl && !geographyControl) return '';
    return `
      <details class="test2-election-map-display">
        <summary>Map display</summary>
        <div class="test2-election-map-display__controls">
          ${geographyControl}
          ${modes.length ? `<label class="test2-election-panel__mode"><span>Style</span><select id="test2ElectionMode">${modes.map((mode) => `<option value="${escapeHtml(mode)}" ${mode === this.activeMode ? 'selected' : ''}>${escapeHtml(MODE_LABELS[mode] || mode)}</option>`).join('')}</select></label>` : ''}
          ${overlayControl}
        </div>
      </details>
    `;
  }

  renderTurnoutGeographyPanel() {
    const mode = this.activeGeographyMode();
    const results = [...this.currentResults()]
      .sort((a, b) => (Number(b.turnoutPct) || 0) - (Number(a.turnoutPct) || 0));
    const overall = Number(mode?.['overallTurnoutPct']);
    const source = mode?.['sourceUrl']
      ? ` <a href="${escapeHtml(mode['sourceUrl'])}" target="_blank" rel="noopener">Source (ARK)</a>.`
      : '';
    const rows = results.map((result) => `
      <tr>
        <td>${escapeHtml(result.constituency || result.featureName || '')}</td>
        <td class="election-num">${Number.isFinite(Number(result.turnoutPct)) ? formatPercent(Number(result.turnoutPct)) : '-'}</td>
      </tr>`).join('');
    return `
      <section class="test2-election-panel test2-election-turnout" aria-label="Turnout by constituency">
        <p class="test2-election-turnout__note">${escapeHtml(mode?.['note'] || '')}${source}</p>
        <div class="test2-election-panel__summary">
          <dl class="test2-election-panel__stats">
            ${Number.isFinite(overall) ? `<div><dt>Overall turnout</dt><dd>${formatPercent(overall)}</dd></div>` : ''}
            <div><dt>Constituencies</dt><dd>${formatNumber(results.length)}</dd></div>
          </dl>
          <div id="test2ElectionLegend" class="test2-election-panel__legend"></div>
        </div>
        <table class="election-count-table election-results-table--fixed">
          <thead><tr><th>Constituency</th><th class="election-num">Turnout</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        ${this.renderMapDisplayControls()}
      </section>
    `;
  }

  renderAreaResultsGeographyPanel() {
    const mode = this.activeGeographyMode();
    const results = [...this.currentResults()]
      .sort((a, b) => String(a.constituency || '').localeCompare(String(b.constituency || '')));
    const areaLabel = mode?.label || 'Area';
    const sources = (mode?.references || [])
      .filter((ref) => ref?.url)
      .map((ref) => `<a href="${escapeHtml(ref.url)}" target="_blank" rel="noopener">${escapeHtml(ref.label || ref.url)}</a>${ref.note ? ` (${escapeHtml(ref.note)})` : ''}`)
      .join('; ');
    const rows = results.map((result) => {
      const key = normalizeName(result.matchName || result.constituency || '');
      const leader = (result.candidates || []).find((candidate) => candidate.name === result.leadingName);
      const colour = leader?.colour || result.leadingColour || '';
      return `
      <tr>
        <td><button type="button" class="test2-election-link" data-election-result-key="${escapeHtml(key)}">${escapeHtml(result.constituency || '')}</button>${result.matched ? '' : ' <span class="test2-election-turnout__note">(not on the map)</span>'}</td>
        <td${this.partyCellAttrs(colour)}>${escapeHtml(result.leadingName || '')}</td>
        <td class="election-num">${Number.isFinite(Number(result.leadingPct)) ? formatPercent(Number(result.leadingPct)) : '-'}</td>
        <td class="election-num">${Number.isFinite(Number(result.turnoutPct)) ? formatPercent(Number(result.turnoutPct)) : '-'}</td>
      </tr>`;
    }).join('');
    return `
      <section class="test2-election-panel test2-election-turnout" aria-label="Results by ${escapeHtml(areaLabel.toLowerCase())}">
        <p class="test2-election-turnout__note">${escapeHtml(mode?.['note'] || '')}${sources ? ` Source: ${sources}.` : ''}</p>
        <div class="test2-election-panel__summary">
          <dl class="test2-election-panel__stats">
            <div><dt>Areas</dt><dd>${formatNumber(results.length)}</dd></div>
            ${mode?.['numCounts'] ? `<div><dt>Counts</dt><dd>${formatNumber(mode['numCounts'])}</dd></div>` : ''}
          </dl>
          <div id="test2ElectionLegend" class="test2-election-panel__legend"></div>
        </div>
        <table class="election-count-table election-results-table--fixed">
          <thead><tr><th>${escapeHtml(areaLabel)}</th><th>Led on first preferences</th><th class="election-num">Share</th><th class="election-num">Turnout</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        ${this.renderMapDisplayControls()}
      </section>
    `;
  }

  /** @param {BundleResult | null | undefined} result */
  renderTurnoutConstituencyDetail(result) {
    const pct = Number(result?.turnoutPct);
    const mode = this.activeGeographyMode();
    return `
      <section class="test2-election-panel test2-election-turnout" aria-label="Constituency turnout">
        <dl class="test2-election-panel__stats">
          <div><dt>${escapeHtml(result?.constituency || result?.featureName || 'Constituency')}</dt><dd>${Number.isFinite(pct) ? `${formatPercent(pct)} turnout` : 'Turnout not available'}</dd></div>
        </dl>
        <p class="test2-election-turnout__note">${escapeHtml(mode?.['note'] || '')}</p>
      </section>
    `;
  }

  formatPaneElectionTitle() {
    const body = shortElectionBody(this.activeBundle?.body || this.activeEntry?.body || '');
    const date = formatElectionDate(this.activeBundle?.date || this.activeEntry?.date || '');
    return [body, date].filter(Boolean).join(' - ') || (this.activeBundle?.displayTitle || this.activeBundle?.body || '');
  }

  isLocalGovernmentElection() {
    return modelIsLocalGovernmentElection(this.electionContext());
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

  /** @param {string} id */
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

  localBodyCount() {
    return Number(this.activeBundle?.localBodies?.length || this.activeEntry?.localBodies?.length || 0);
  }

  /** @param {ElectionResult | null} [result] */
  isForumResult(result = null) {
    return modelIsForumResult(result);
  }

  /** @param {BundleResult | null} [result] */
  resultHasAnimation(result = null) {
    if (!result) return false;
    if (this.isForumResult(result)) return true;
    // On the lite API path the payload is absent until the constituency is opened,
    // so the two signals it would have been consulted for arrive precomputed.
    const animationRows = result.animationPayload?.Constituency?.countGroup || [];
    const rowCount = result.animationPayload ? animationRows.length : (result['animationRowCount'] || 0);
    const multiCount = result.animationPayload
      ? animationRows.some((row) => Number(row['Count_Number']) > 1)
      : Boolean(result['animationHasMultipleCounts']);
    if (result['syntheticCountGroup'] && rowCount) return true;
    if (multiCount) return true;
    if (Array.isArray(result.countNumbers) && result.countNumbers.some((count) => Number(count) > 1)) return true;
    return Boolean(result['hasCountDetail'] && (result.candidates || []).some((candidate) => (candidate.counts || []).some((count) => Number(count.count) > 1)));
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

  /** @param {BundleResult | null} [selectedResult] */
  renderTrendsPanel(selectedResult = null) {
    const area = selectedResult?.constituency || selectedResult?.localBody || '';
    const title = area ? `Party vote share in ${area}` : 'Party vote share';
    const family = electionTrendFamily(this.activeEntry || this.activeBundle || {});
    const jurisdiction = electionTrendJurisdiction(this.activeEntry || this.activeBundle || {});
    const familyText = family || 'comparable elections';
    const place = jurisdiction === 'Republic of Ireland' ? 'the Republic of Ireland' : jurisdiction;
    const placeText = place && !familyText.toLowerCase().includes(String(jurisdiction).toLowerCase()) ? ` in ${place}` : '';
    const scopeText = `Share of the vote at ${familyText}${placeText}.`;
    return `
      <section class="test2-election-trends" aria-label="${escapeHtml(title)}">
        <div class="test2-election-trends__header">
          <div>
            <h3>${escapeHtml(title)}</h3>
            <p>${escapeHtml(scopeText)}</p>
          </div>
          <label class="test2-election-trends__scope">
            <input id="test2ElectionTrendsScope" type="checkbox">
            <span>Include all election types</span>
          </label>
        </div>
        <div id="test2ElectionTrendsChart" class="test2-election-trends__chart" aria-busy="true">
          <p class="test2-election-trends__loading">Loading trend data...</p>
        </div>
      </section>
    `;
  }

  /**
   * @param {BundleResult | null} [selectedResult]
   * @param {boolean} [includeAllTypes]
   */
  async hydrateTrendsPanel(selectedResult = null, includeAllTypes = false) {
    const chart = document.getElementById('test2ElectionTrendsChart');
    if (!chart || !this.activeEntry) return;
    const selectedKeys = new Set(selectedResult ? resultAreaKeys(selectedResult, normalizeName) : []);
    const selectedLocalBody = normalizeName(selectedResult?.localBody || selectedResult?.['council'] || '');
    const activeFamily = electionTrendFamily(this.activeEntry);
    const activeJurisdiction = electionTrendJurisdiction(this.activeEntry);
    const selectedKeyLabel = selectedKeys.size ? [...selectedKeys].sort().join('|') : selectedLocalBody || 'overall';
    const renderCacheKey = [
      this.activeEntry.key || `${this.activeEntry.body}|${this.activeEntry.date}`,
      includeAllTypes ? 'all' : activeFamily,
      activeJurisdiction || 'anywhere',
      selectedKeyLabel
    ].join('::');
    if (this.trendRenderCache.has(renderCacheKey)) {
      const cached = /** @type {{ points: TrendRow[], comparableCount: number }} */ (this.trendRenderCache.get(renderCacheKey));
      this.renderTrendChart(chart, cached.points, selectedResult, includeAllTypes, cached.comparableCount);
      return;
    }
    chart.dataset['trendRequestKey'] = renderCacheKey;
    chart.setAttribute('aria-busy', 'true');
    chart.innerHTML = '<p class="test2-election-trends__loading">Loading trend data...</p>';
    const entries = (this.catalogue?.elections || [])
      .filter((entry) => (entry?.loadable || entry?.resultsOnly) && entry.resultUrl && normalizeName(entry.contestType || 'election') === 'election')
      .filter((entry) => {
        const entryJurisdiction = electionTrendJurisdiction(entry);
        if (activeJurisdiction && entryJurisdiction && entryJurisdiction !== activeJurisdiction) return false;
        if (includeAllTypes && activeJurisdiction && !entryJurisdiction) return false;
        // A by-election is not a comparable contest.
        //
        // electionTrendFamily reads the BODY, so a Dáil by-election is classified as an
        // "Irish general elections" contest and was plotted alongside them. The chart
        // said "Showing comparable Irish general elections contests" while charting
        // Labour at 30.66% in the 2021 Dáil, which is a single-seat by-election in one
        // constituency, against a national share. One seat and a whole country are not
        // the same measurement and the line joining them means nothing.
        //
        // The toggle already offers everything for this geography; this is what "by
        // default" in the caption was always supposed to mean.
        if (!includeAllTypes && entry.isByElection) return false;
        return includeAllTypes || electionTrendFamily(entry) === activeFamily;
      })
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    /** @type {TrendRow[]} */
    const points = [];
    const summaries = await mapWithConcurrency(entries.slice(-80), 6, async (entry) => {
      try {
        return await this.loadTrendSummary(entry);
      } catch {
        return null;
      }
    });
    for (const summary of summaries) {
      if (!summary) continue;
      let rows = summary.overallRows || [];
      if (selectedKeys.size) {
        rows = [];
        for (const key of selectedKeys) {
          // has() said so, here and below.
          if (summary.resultRowsByKey.has(key)) {
            rows = /** @type {TrendRow[]} */ (summary.resultRowsByKey.get(key));
            break;
          }
        }
        if (!rows.length && selectedLocalBody && summary.localRowsByKey.has(selectedLocalBody)) {
          rows = /** @type {TrendRow[]} */ (summary.localRowsByKey.get(selectedLocalBody));
        }
      } else if (selectedLocalBody && summary.localRowsByKey.has(selectedLocalBody)) {
        rows = /** @type {TrendRow[]} */ (summary.localRowsByKey.get(selectedLocalBody));
      }
      for (const row of rows) points.push(row);
    }
    rememberLimitedCache(this.trendRenderCache, renderCacheKey, { points, comparableCount: entries.length }, ELECTION_CACHE_LIMITS.trendRenders);
    if (chart.dataset['trendRequestKey'] === renderCacheKey) {
      this.renderTrendChart(chart, points, selectedResult, includeAllTypes, entries.length);
    }
  }

  /**
   * Mount the trends chart into its container. The drawing itself lives in
   * packages/map/src/election-trend-chart.mjs; this method only decides the caption text and the notes
   * that explain the data, then hands over the points.
   * @param {HTMLElement} chart
   * @param {TrendPoint[]} [points]
   * @param {BundleResult | null} [selectedResult]
   * @param {boolean} [includeAllTypes]
   * @param {number} [comparableCount]
   */
  renderTrendChart(chart, points = [], selectedResult = null, includeAllTypes = false, comparableCount = 0) {
    this.trendChart?.destroy();
    this.trendChart = null;
    chart.removeAttribute('aria-busy');
    if (!points.length) {
      chart.innerHTML = '<p class="election-no-data">No trend data is available for this selection.</p>';
      return;
    }
    const model = buildTrendChartModel(points, {
      abbreviate: (party) => partyAbbreviation(party),
      bodyLabel: (entry) => shortElectionBody(entry.body || entry['displayProvider'] || entry['displayTitle'] || '')
    });
    // Why a constituency series can be short, said out loud.
    //
    // A point is matched to a constituency by NAME, and constituencies are renamed and
    // redrawn. Donegal returns three points -- 2016, 2020, 2024 -- because before that it
    // was Donegal North-East and Donegal South-West, which share no name with it and
    // nothing links them. The line is correct for the name and looks like a bug.
    //
    // Joining them needs a constituency-successor registry, the way people needed a person
    // registry, and that does not exist yet. Until it does, a chart that explains its own
    // gap is far better than one that appears broken.
    const selectionName = selectedResult ? (selectedResult.constituency || selectedResult.featureName || '') : '';
    const notes = [];
    notes.push(includeAllTypes
      ? 'All election types available for this geography. A line is dotted across elections where the party has no comparable result.'
      : 'Current election family only; by-elections are excluded. A line is dotted across elections where the party has no comparable result.');
    if (model.totalSeries > model.series.length) {
      notes.push(`The ${model.series.length} largest parties at the most recent election are shown; ${model.totalSeries - model.series.length} others are not drawn.`);
    }
    if (selectionName && comparableCount > model.elections.length + 1) {
      notes.push(`Showing ${model.elections.length} of ${comparableCount} comparable elections. `
        + `${selectionName} appears under this name in those elections only; constituencies are `
        + 'renamed and redrawn, and a predecessor under a different name is not yet linked to it.');
    }
    const footnotes = `<div class="test2-election-trends__notes">${notes.map((note) => `<p class="test2-election-trends__note">${escapeHtml(note)}</p>`).join('')}</div>`;
    const geography = selectedResult?.constituency || selectedResult?.localBody || 'overall results';
    // Fit the drawing to the pane. The lower pane is short by default and the reader can drag
    // it taller; the chart follows, between a floor that keeps the grid legible and a ceiling
    // that stops it sprawling.
    const paneContent = chart.closest('.election-pane__content');
    /** @param {number} width */
    const chartHeight = (width) => {
      const chrome = 150; // Title, caption, key and footnotes above and below the drawing.
      const available = paneContent ? paneContent.clientHeight - chrome : 0;
      const ceiling = width < 560 ? 216 : width >= 900 ? 320 : 256;
      return Math.max(200, Math.min(ceiling, available || ceiling));
    };
    this.trendChart = mountTrendChart(chart, model, {
      ariaLabel: `Party vote share over time for ${geography}`,
      formatDate: formatElectionDate,
      footnotes,
      height: chartHeight,
      // Outside the pane (null) the chart fits nothing, as for no element at all.
      fitTo: /** @type {Element | undefined} */ (paneContent)
    });
  }

  /** @param {unknown} value */
  formatNumberForPane(value) {
    return formatNumber(value);
  }

  /** @param {unknown} value */
  formatPercentForPane(value) {
    return formatPercent(value);
  }

  /** @param {unknown} value */
  formatSignedPercentForPane(value) {
    return formatSignedPercent(value);
  }

  // Change-since-last-election helpers delegate to packages/map/src/election/results-model.mjs (seam E1).
  /**
   * @template {PartyRow} R
   * @param {R[]} [rows]
   * @param {{ previousRows?: PartyRow[], previousResults?: ElectionResult[], mainLike?: boolean }} [options]
   */
  withPartyDeltas(rows = [], options = {}) {
    return modelWithPartyDeltas(rows, options, this.electionContext());
  }

  /** @param {ElectionResult} [result] */
  candidateDeltasEligible(result = {}) {
    return modelCandidateDeltasEligible(result, this.electionContext());
  }

  /**
   * @param {ResultRow} [row]
   * @param {ElectionResult} [result]
   */
  candidateDeltaAreaKey(row = {}, result = {}) {
    return modelCandidateDeltaAreaKey(row, result);
  }

  /**
   * @param {ResultRow} [row]
   * @param {ElectionResult} [result]
   */
  candidateDeltaLookupKey(row = {}, result = {}) {
    return modelCandidateDeltaLookupKey(row, result);
  }

  /** @param {ResultRow} [row] */
  candidateFirstPrefValue(row = {}) {
    return modelCandidateFirstPrefValue(row);
  }

  /**
   * @param {ResultRow} [row]
   * @param {ElectionResult} [result]
   */
  candidateFirstPrefPct(row = {}, result = {}) {
    return modelCandidateFirstPrefPct(row, result);
  }

  /**
   * @param {ResultRow} [row]
   * @param {ResultRow | null} [previous]
   * @param {ElectionResult} [result]
   * @param {ElectionResult} [previousResult]
   */
  buildCandidateDelta(row = {}, previous = null, result = {}, previousResult = {}) {
    return modelBuildCandidateDelta(row, previous, result, previousResult);
  }

  /**
   * @param {CandidateRow} [candidate]
   * @param {BundleResult} [result]
   */
  candidateDeltaForResultCandidate(candidate = {}, result = {}) {
    if (!this.candidateDeltasEligible(result)) return { previous: null, deltas: null };
    const previousResult = this.findPreviousSelectedResult(result);
    if (!previousResult) return { previous: null, deltas: null };
    /** @type {ResultRow} */
    const rowWithArea = {
      ...candidate,
      constituency: candidate['constituency'] || candidate['area'] || result?.constituency || result?.matchName || result?.['name'] || ''
    };
    const key = this.candidateDeltaLookupKey(rowWithArea, result);
    if (!key) return { previous: null, deltas: null };
    /** @type {ResultRow | null} */
    const explicitPrevious = candidate.previous && this.candidateDeltaLookupKey(candidate.previous, previousResult) === key
      ? candidate.previous
      : null;
    const previousRows = Array.isArray(previousResult.candidates) ? previousResult.candidates : [];
    const previous = explicitPrevious || previousRows.find((row) => this.candidateDeltaLookupKey(row, previousResult) === key) || null;
    return this.buildCandidateDelta(rowWithArea, previous, result, previousResult);
  }

  /**
   * @template {CandidateRow} R
   * @param {R[]} [rows]
   * @param {{ result?: ElectionResult, previousResults?: ElectionResult[], previousRows?: CandidateRow[], mainLike?: boolean }} [options]
   */
  withCandidateDeltas(rows = [], options = {}) {
    return modelWithCandidateDeltas(rows, options, this.electionContext());
  }

  /** @param {CouncilSummaryRow[]} [rows] */
  withCouncilDeltas(rows = []) {
    return modelWithCouncilDeltas(rows, this.electionContext());
  }

  /**
   * @param {LocalPartyRow[]} [rows]
   * @param {{ previousResults?: ElectionResult[] }} [options]
   */
  withLocalPartyDeltas(rows = [], options = {}) {
    return modelWithLocalPartyDeltas(rows, options, this.electionContext());
  }

  /** @param {string} [view] */
  renderDistrictResults(view = 'party') {
    const results = this.currentResults();
    const partyRows = this.withPartyDeltas(buildPartySummary(results));
    const candidates = this.withCandidateDeltas(buildCandidateSummary(results));
    const councilRows = this.withCouncilDeltas(buildCouncilSummary(results));
    const totalSeats = partyRows.reduce((sum, row) => sum + numberOrZero(row.seats), 0);
    const validPoll = sumNumbers(results, 'validPoll');
    const totalPoll = sumNumbers(results, 'totalPoll');
    const electorate = sumNumbers(results, 'electorate');
    const spoiled = sumNumbers(results, 'spoiled');
    return `
      <section class="test2-election-panel" aria-label="${escapeHtml(/** @type {ElectionEntry} */ (this.activeBundle).body)} district results">
        ${this.renderViewTabs([
          ['party', 'By Party'],
          ['candidate', 'By Candidate'],
          ['local-party', 'By Local Party'],
          ['constituency', 'By DEA']
        ], view)}
        <div class="test2-election-panel__summary">
          <dl class="test2-election-panel__stats">
            <div><dt>District</dt><dd>${escapeHtml(/** @type {ElectionEntry} */ (this.activeBundle).displayTitle || /** @type {ElectionEntry} */ (this.activeBundle).body)}</dd></div>
            ${this.localBodyCount() > 1 ? `<div><dt>Councils</dt><dd>${formatNumber(councilRows.length)}</dd></div>` : ''}
            <div><dt>DEAs</dt><dd>${formatNumber(results.length)}</dd></div>
            ${totalSeats ? `<div><dt>Seats</dt><dd>${formatNumber(totalSeats)}</dd></div>` : ''}
            ${validPoll ? `<div><dt>Valid poll</dt><dd>${formatNumber(validPoll)}</dd></div>` : ''}
            ${totalPoll ? `<div><dt>Total poll</dt><dd>${formatNumber(totalPoll)}</dd></div>` : ''}
            ${spoiled ? `<div><dt>Spoiled</dt><dd>${formatNumber(spoiled)}</dd></div>` : ''}
            ${electorate ? `<div><dt>Electorate</dt><dd>${formatNumber(electorate)}</dd></div>` : ''}
            ${electorate && totalPoll ? `<div><dt>Turnout</dt><dd>${formatPercent(totalPoll / electorate * 100)}</dd></div>` : ''}
          </dl>
          <div id="test2ElectionLegend" class="test2-election-panel__legend"></div>
        </div>
        ${this.renderDataCoverageNotice()}
        ${view === 'candidate' ? this.renderCandidateSummaryTable(candidates)
          : view === 'local-party' ? this.renderLocalPartySummaryTable(results)
          : this.renderMainParityPartyTable(partyRows, results)}
      </section>
    `;
  }

  /** @param {ElectionResult | null} [result] */
  isCouncilAggregateResult(result = null) {
    return modelIsCouncilAggregateResult(result, this.electionContext());
  }

  /**
   * @param {unknown} councilName
   * @param {CouncilRow | null} [summaryRow]
   * @returns {BundleResult | null}
   */
  buildCouncilAggregateResult(councilName, summaryRow = null) {
    const normalized = normalizeName(councilName);
    if (!normalized) return null;
    const memberResults = this.currentResults().filter((result) => normalizeName(result.localBody || '') === normalized);
    if (!memberResults.length) return null;
    const row = summaryRow || this.withCouncilDeltas(buildCouncilSummary(this.currentResults()))
      .find((item) => normalizeName(item.council) === normalized);
    const partyRows = buildPartySummary(memberResults);
    const leadingParty = row?.leadingParty || partyRows[0]?.party || '';
    const colour = this.mainPanePartyColour(leadingParty, row?.colour || partyRows[0]?.colour || '');
    // A council's results drawn as one contest.
    return /** @type {BundleResult} */ (/** @type {unknown} */ ({
      aggregateType: this.localBodyCount() > 1 ? 'council' : 'district',
      constituency: councilName,
      matchName: councilName,
      featureName: councilName,
      featureAliases: councilFeatureAliases(councilName),
      localBody: councilName,
      matched: true,
      memberResults,
      winnerParty: leadingParty,
      leadingParty,
      winnerName: leadingParty,
      leadingName: leadingParty,
      leadingColour: colour,
      colour,
      leadingPct: row?.share ?? partyRows[0]?.share ?? null,
      seatsWon: row?.seats ?? partyRows.reduce((sum, item) => sum + numberOrZero(item.seats), 0),
      seatsTotal: row?.seats ?? memberResults.reduce((sum, result) => sum + numberOrZero(result.seatsTotal ?? result.seatsWon), 0),
      validPoll: row?.validPoll ?? sumNumbers(memberResults, 'validPoll'),
      totalPoll: sumNumbers(memberResults, 'totalPoll'),
      electorate: row?.electorate ?? sumNumbers(memberResults, 'electorate'),
      spoiled: sumNumbers(memberResults, 'spoiled'),
      turnoutPct: row?.turnoutPct ?? averageNumbers(memberResults, 'turnoutPct'),
      deas: row?.deas ?? memberResults.length,
      previous: row?.previous || null,
      deltas: row?.deltas || null
    }));
  }

  /** @returns {BundleResult[]} */
  buildCouncilAggregateResults() {
    // filter(Boolean) leaves only results.
    return /** @type {BundleResult[]} */ (this.withCouncilDeltas(buildCouncilSummary(this.currentResults()))
      .map((row) => this.buildCouncilAggregateResult(row.council, row))
      .filter(Boolean));
  }

  /** @param {unknown} name */
  findCouncilAggregateResultByName(name) {
    const normalized = normalizeName(name);
    if (!normalized) return null;
    return this.buildCouncilAggregateResults().find((result) => resultKeys(result).includes(normalized)) || null;
  }

  /** @param {unknown} councilName */
  previousResultsForCouncil(councilName) {
    return modelPreviousResultsForCouncil(councilName, this.electionContext());
  }

  /**
   * @param {BundleResult} result
   * @param {string} [view]
   */
  renderCouncilAggregateResults(result, view = 'party') {
    const memberResults = Array.isArray(result?.['memberResults']) ? result['memberResults'] : [];
    if (!memberResults.length) return '<p class="election-no-data">No council-level result data is available for this entry.</p>';
    const previousResults = this.previousResultsForCouncil(result.constituency || result.localBody || result.matchName);
    const partyRows = this.withPartyDeltas(buildPartySummary(memberResults), { previousResults });
    const candidateRows = this.withCandidateDeltas(buildCandidateSummary(memberResults), { previousResults });
    /** @type {'party' | 'candidate' | 'local-party'} the table drawn: any other view is the party table */
    const effectiveView = ['party', 'candidate', 'local-party'].includes(view) ? /** @type {'party' | 'candidate' | 'local-party'} */ (view) : 'party';
    return `
      ${effectiveView === 'candidate' ? this.renderCandidateSummaryTable(candidateRows, { results: memberResults, previousResults, widePercentLabel: '% of District' })
        : effectiveView === 'local-party' ? this.renderLocalPartySummaryTable(memberResults, { previousResults, areaLabel: 'DEA', districtPercentLabel: '% of District' })
        : this.renderMainParityPartyTable(partyRows, memberResults, {
          ignoreMainLikeTotals: true,
          previousResults,
          constituencyCount: memberResults.length,
          totalLabel: 'Valid'
        })}
    `;
  }

  /** @param {string} [view] */
  renderCouncilResults(view = 'party') {
    const results = this.currentResults();
    const councilRows = this.withCouncilDeltas(buildCouncilSummary(results));
    const rows = this.withPartyDeltas(buildPartySummary(results));
    const candidates = buildCandidateSummary(results);
    const totalSeats = rows.reduce((sum, row) => sum + numberOrZero(row.seats), 0);
    const validPoll = sumNumbers(results, 'validPoll');
    const electorate = sumNumbers(results, 'electorate');
    return `
      <section class="test2-election-panel" aria-label="${escapeHtml(/** @type {ElectionEntry} */ (this.activeBundle).displayTitle || /** @type {ElectionEntry} */ (this.activeBundle).body)} council results">
        ${this.renderViewTabs([
          ['party', 'By Party'],
          ['council', 'By Council'],
          ['candidate', 'By Candidate'],
          ['local-party', 'By Local Party'],
          ['constituency', 'By DEA']
        ], view)}
        <div class="test2-election-panel__summary">
          <dl class="test2-election-panel__stats">
            <div><dt>Councils</dt><dd>${formatNumber(councilRows.length)}</dd></div>
            <div><dt>DEAs</dt><dd>${formatNumber(results.length)}</dd></div>
            ${totalSeats ? `<div><dt>Seats</dt><dd>${formatNumber(totalSeats)}</dd></div>` : ''}
            ${validPoll ? `<div><dt>Valid poll</dt><dd>${formatNumber(validPoll)}</dd></div>` : ''}
            ${electorate ? `<div><dt>Electorate</dt><dd>${formatNumber(electorate)}</dd></div>` : ''}
          </dl>
          <div id="test2ElectionLegend" class="test2-election-panel__legend"></div>
        </div>
        ${this.renderDataCoverageNotice()}
        ${view === 'council' ? this.renderCouncilSummaryTable(councilRows)
          : view === 'candidate' ? this.renderCandidateSummaryTable(candidates)
          : view === 'local-party' ? this.renderLocalPartySummaryTable(results)
          : view === 'constituency' ? this.renderConstituencySummaryTable(results)
          : this.renderDistrictPartyTable(rows)}
      </section>
    `;
  }

  /** @param {CouncilRow[]} [rows] */
  renderCouncilSummaryTable(rows = []) {
    return `
      <div class="election-party-wrapper election-party-wrapper--pane-sticky">
        <table class="election-party-table election-party-table--grouped election-results-table--fixed" aria-label="Council summary including Seat change and Turnout change">
          <thead>
            <tr>
              <th rowspan="2" data-leaf-col-idx="0">#</th>
              <th rowspan="2" data-leaf-col-idx="1">Council</th>
              <th rowspan="2" data-leaf-col-idx="2">DEAs</th>
              <th rowspan="2" data-leaf-col-idx="3">Leading party</th>
              <th colspan="1">Seats</th>
              <th colspan="1">Valid</th>
              <th colspan="1">Turnout</th>
            </tr>
            <tr>
              ${this.renderMainParityLeafTh('No.', 4, 'Seats, with change')}
              ${this.renderMainParityLeafTh('No.', 5, 'Valid, with change')}
              ${this.renderMainParityLeafTh('%', 6, 'Turnout percentage, with change')}
            </tr>
          </thead>
          <tbody>
            ${rows.map((row, index) => `
              <tr>
                <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                <td><button type="button" class="election-entity-link election-cell-wrap" data-election-result-key="${escapeHtml(normalizeName(row.council))}">${escapeHtml(row.council)}</button></td>
                <td class="election-num">${formatNumber(row.deas)}</td>
                <td${this.partyCellAttrs(this.mainPanePartyColour(row.leadingParty, row.colour))}>${this.renderElectionEntityButton('party', row.leadingParty, this.partyLabel(row.leadingParty || ''), 'election-cell-wrap')}</td>
                <td class="election-num">${valueWithChange(formatNumber(row.seats), row.deltas?.seats ?? null)}</td>
                <td class="election-num">${valueWithChange(formatNumber(row.validPoll), row.deltas?.validPoll ?? null)}</td>
                <td class="election-num">${valueWithChange(formatPercent(row.turnoutPct), row.deltas?.turnoutPct ?? null, 'percent')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /** @param {DeltaRow[]} [rows] */
  renderDistrictPartyTable(rows = []) {
    return `
      <div class="test2-election-table-wrap">
        <table class="test2-election-table catalogue-detail__entity-table">
          <thead><tr><th>Party</th><th>Candidates</th><th>Seats</th><th>Seat change</th><th>First prefs</th><th>Vote share</th><th>Vote change</th></tr></thead>
          <tbody>
            ${rows.map((row) => `
              <tr>
                <td${this.partyCellAttrs(row['colour'])}><button type="button" class="test2-election-link" data-election-entity="party" data-election-entity-key="${escapeHtml(normalizeName(row.party))}">${this.partyLabel(row.party)}</button></td>
                <td>${formatNumber(row.stood)}</td>
                <td>${formatNumber(row.seats)}</td>
                <td>${row.deltas ? formatSigned(row.deltas['seats']) : ''}</td>
                <td>${formatNumber(row.votes)}</td>
                <td>${formatPercent(row.share)}</td>
                <td>${row.deltas ? `${formatSigned(row.deltas['votes'])}${row.deltas['share'] !== null ? ` (${formatSignedPercent(row.deltas['share'])})` : ''}` : ''}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /** @param {ElectionResult[]} [results] */
  renderRecallPetitionOverview(results = []) {
    return this.sharedRenderer.renderRecallPetitionOverview(results);
  }

  /**
   * @param {Array<[string, string]>} tabs
   * @param {string} active
   */
  renderViewTabs(tabs, active) {
    return this.sharedRenderer.renderViewTabs(tabs, active);
  }

  /**
   * @param {DeltaRow[]} candidates
   * @param {{ widePercentLabel?: string, results?: ElectionResult[], previousResults?: ElectionResult[] }} [options]
   */
  renderCandidateSummaryTable(candidates, options = {}) {
    if (!candidates.length) return '<p class="election-no-data">No candidate summary is available for this election.</p>';
    const isLocal = this.isLocalGovernmentElection();
    const isWestminster = !isLocal && this.isWestminsterElection();
    const widePercentLabel = options.widePercentLabel || this.getElectionWidePercentLabel();
    const resultsForTotals = Array.isArray(options.results) ? options.results : this.currentResults();
    const previousResultsForTotals = Array.isArray(options.previousResults) ? options.previousResults : (this.previousBundle?.results || []);
    const totalValid = sumNumbers(resultsForTotals, 'validPoll') || candidates.reduce((sum, candidate) => sum + numberOrZero(candidate['firstPrefs'] ?? candidate.votes), 0);
    const previousCandidateTotalValid = sumNumbers(previousResultsForTotals, 'validPoll')
      || (this.previousBundle?.mainLikeCandidateSummary || []).reduce((sum, candidate) => sum + numberOrZero(candidate.firstPrefs ?? candidate.votes), 0);
    const ordered = [...candidates].sort((a, b) => {
      const pctDelta = numberOrZero(b['firstPrefPct']) - numberOrZero(a['firstPrefPct']);
      if (Math.abs(pctDelta) > 1e-9) return pctDelta;
      return numberOrZero(b['firstPrefs'] ?? b.votes) - numberOrZero(a['firstPrefs'] ?? a.votes)
        || String(a['name'] || '').localeCompare(String(b['name'] || ''), undefined, { numeric: true, sensitivity: 'base' });
    });
    const geographyHeaders = isLocal
      ? '<th colspan="2">Geography</th>'
      : '<th rowspan="2" data-leaf-col-idx="3">Constituency</th>';
    // Westminster: one "Elected" column (tick or cross) replaces Status > Outcome / Count.
    const leafStart = isLocal ? 7 : (isWestminster ? 5 : 6);
    return `
      ${this.printedLabelsToggle()}
      <div class="election-count-wrapper election-count-wrapper--pane-sticky" tabindex="0" role="region" aria-label="Candidates by count">
        <table class="election-count-table election-count-table--grouped election-count-table--candidate-sticky3 election-results-table--fixed${isLocal ? ' election-results-table--local' : ' election-results-table--nonlocal'}">
          <thead>
            <tr>
              <th rowspan="2" data-leaf-col-idx="0">#</th>
              <th rowspan="2" data-leaf-col-idx="1">Name</th>
              <th rowspan="2" data-leaf-col-idx="2">Party</th>
              ${this.printedLabelHeader(2)}
              ${geographyHeaders}
              ${isWestminster ? '<th rowspan="2" class="election-col-elected" data-leaf-col-idx="4">Elected</th>' : '<th colspan="2">Status</th>'}
              <th colspan="2">${this.isPluralityElection(resultsForTotals) ? 'Votes' : '1st preferences'}</th>
              <th colspan="1">${escapeHtml(widePercentLabel)}</th>
            </tr>
            <tr>
              ${isLocal ? `<th data-leaf-col-idx="3">District</th><th data-leaf-col-idx="4">DEA</th>` : ''}
              ${isWestminster ? '' : `<th data-leaf-col-idx="${isLocal ? 5 : 4}">Outcome</th>
              <th class="election-num election-col-status-count" data-leaf-col-idx="${isLocal ? 6 : 5}">${escapeHtml(COUNT_WORDS_TEXT[countWordOfElection(/** @type {{ bodySlug?: unknown, key?: unknown }} */ (this.activeBundle || this.activeEntry || {}))].word)}</th>`}
              ${this.renderMainParityLeafTh('No.', leafStart, 'First preference votes, with change')}
              ${this.renderMainParityLeafTh('%', leafStart + 1, 'First preference vote share, with change')}
              ${this.renderMainParityLeafTh('%', leafStart + 2, `${widePercentLabel}, with change`)}
            </tr>
          </thead>
          <tbody>
            ${ordered.map((candidate, index) => {
              const firstPrefs = numberOrZero(candidate['firstPrefs'] ?? candidate.votes);
              const niPct = totalValid > 0 ? firstPrefs / totalValid * 100 : 0;
              const previousFirstPrefs = candidate.previous ? numberOrZero(candidate.previous['firstPrefs'] ?? candidate.previous['votes']) : null;
              const previousNiPct = candidate.previous && previousCandidateTotalValid > 0 ? /** @type {number} */ (previousFirstPrefs) / previousCandidateTotalValid * 100 : null;
              const niPctDelta = candidate.deltas && previousNiPct !== null ? niPct - previousNiPct : null;
              const status = candidate['elected'] ? 'Elected' : (candidate['excluded'] ? 'Excluded' : (candidate['status'] || 'Not Elected'));
              const countValue = candidate['countDisplay']
                || (candidate['electedAt'] || candidate['excludedAt'] || candidate['finalCount']
                  ? `${candidate['electedAt'] || candidate['excludedAt'] || candidate['finalCount']}/${candidate.countNumbers?.length || candidate.counts?.length || ''}`.replace(/\/$/, '')
                  : '');
              const localBody = candidate['localBody'] || candidate['council'] || candidate['district'] || '';
              const noPoll = candidateReturnWithoutPoll(candidate);
              return `
                <tr class="${candidate['elected'] ? 'election-row--elected' : ''}">
                  <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                  <td>${this.renderElectionEntityButton('candidate', this.candidateEntityKey(candidate), escapeHtml(candidate['name'] || ''), 'election-cell-wrap')}</td>
                  <td${this.partyCellAttrs(this.mainPanePartyColour(candidate.party, candidate['colour']))}>${this.renderElectionEntityButton('party', candidate.party, this.partyLabel(candidate.party), 'election-cell-wrap')}${this.ballotDescriptionHtml(candidate)}</td>
                  ${this.printedLabelCell(candidate)}
                  ${isLocal ? `<td><span class="election-cell-wrap">${escapeHtml(localBody)}</span></td>` : ''}
                  <td><button type="button" class="election-entity-link election-cell-wrap" data-election-result-key="${escapeHtml(normalizeName(candidate['constituency'] || ''))}">${escapeHtml(candidate['constituency'] || '')}</button></td>
                  ${isWestminster ? `<td class="election-col-elected">${this.electedMark(candidate['elected'])}</td>` : `<td><span class="election-cell-wrap">${status === 'Elected' ? '<strong>Elected</strong>' : escapeHtml(status)}</span></td>
                  <td class="election-num election-col-status-count"><span class="election-cell-wrap">${escapeHtml(countValue)}</span></td>`}
                  <td class="election-num election-cell-strong election-col-votes">${noPoll ? escapeHtml(NO_POLL_LABELS[noPoll]) : valueWithChange(formatNumber(firstPrefs), candidate.deltas?.['firstPrefs'] ?? null)}</td>
                  <td class="election-num election-col-pct-main">${noPoll ? NO_VOTES_CELL : valueWithChange(formatFixedPercent(candidate['firstPrefPct']), candidate.deltas?.['firstPrefPct'] ?? null, 'percent')}</td>
                  <td class="election-num election-col-pct-small">${noPoll ? NO_VOTES_CELL : valueWithChange(formatFixedPercent(niPct), niPctDelta, 'percent')}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /** @param {ElectionResult[]} results */
  renderConstituencySummaryTable(results) {
    return this.sharedRenderer.renderConstituencySummaryTable(results);
  }

  /**
   * @param {ElectionResult[]} results
   * @param {{ previousResults?: ElectionResult[], areaLabel?: string, districtPercentLabel?: string }} [options]
   */
  renderLocalPartySummaryTable(results, options = {}) {
    const rows = this.withLocalPartyDeltas(buildLocalPartySummary(results), options);
    if (!rows.length) return '<p class="election-no-data">No local-party summary is available for this election.</p>';
    const areaLabel = options.areaLabel || (this.isLocalGovernmentElection() ? 'DEA' : 'Constituency');
    // Single-seat Westminster constituencies: a party's seat share is always 100% or 0%, and its
    // change +100%, -100% or 0%, so those two columns are left out.
    const singleSeat = this.isWestminsterElection() && results.length > 0
      && results.every((result) => numberOrZero(result.seatsTotal ?? result.seatsWon ?? 1) <= 1);
    const prefStart = singleSeat ? 6 : 7;
    return `
      <div class="election-party-wrapper election-party-wrapper--pane-sticky">
        <table class="election-party-table election-party-table--grouped election-party-table--district-sticky3 election-party-table--district-local-party-sticky4 election-results-table--fixed election-results-table--district">
          <thead>
            <tr>
              <th rowspan="2" data-leaf-col-idx="0">#</th>
              <th rowspan="2" colspan="2" data-leaf-col-idx="2">Party</th>
              <th rowspan="2" data-leaf-col-idx="3">${escapeHtml(areaLabel)}</th>
              <th colspan="1">Candidates</th>
              <th colspan="${singleSeat ? 1 : 2}">Seats</th>
              <th colspan="2">${this.isPluralityElection(results) ? 'Votes' : '1st preferences'}</th>
            </tr>
            <tr>
              ${this.renderMainParityLeafTh('No.', 4, 'Candidates, with change')}
              ${this.renderMainParityLeafTh('No.', 5, 'Seats, with change')}
              ${singleSeat ? '' : this.renderMainParityLeafTh('%', 6, 'Seats percentage, with change')}
              ${this.renderMainParityLeafTh('No.', prefStart, 'First preference votes, with change')}
              ${this.renderMainParityLeafTh('%', prefStart + 1, 'First preference vote share, with change')}
            </tr>
          </thead>
          <tbody>
            ${rows.map((row, index) => `
              <tr>
                <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                <td class="election-colour-col"${this.colourTabStyle(this.mainPanePartyColour(row.party, row.colour))}></td>
                <td>${this.renderElectionEntityButton('party', row.party, this.partyLabel(row.party), 'election-cell-wrap')}</td>
                <td><button type="button" class="election-entity-link election-cell-wrap" data-election-result-key="${escapeHtml(row.resultKey)}">${escapeHtml(row.constituency)}</button></td>
                <td class="election-num">${valueWithChange(formatNumber(row.stood), row.deltas?.stood ?? null)}</td>
                <td class="election-num">${valueWithChange(formatNumber(row.seats), row.deltas?.seats ?? null)}</td>
                ${singleSeat ? '' : `<td class="election-num">${valueWithChange(formatPercent(row.seatShare), row.deltas?.seatShare ?? null, 'percent')}</td>`}
                <td class="election-num">${partyHadNoPoll(row) ? NO_VOTES_CELL : valueWithChange(formatNumber(row.firstPrefs), row.deltas?.firstPrefs ?? null)}</td>
                <td class="election-num">${partyHadNoPoll(row) ? NO_VOTES_CELL : valueWithChange(formatPercent(row.share), row.deltas?.share ?? null, 'percent')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  renderDataCoverageNotice() {
    return this.sharedRenderer.renderDataCoverageNotice();
  }

  /**
   * A contest's counts as the count table numbers them: the source's count numbers, the counts
   * that moved votes (a count that moved none is not a stage of its own), and the stage a source
   * count is shown as ("Elected, Stage 3/7"). The count table and the seat-dot hover card
   * (seatHoverCard) both read it, so "elected at count N" follows the table.
   * @param {BundleResult} result
   * @param {StvCandidate[]} [candidates]
   */
  countStages(result, candidates = /** @type {StvCandidate[]} */ (result.candidates || [])) {
    const sourceCountNumbers = result.countNumbers?.length
      ? result.countNumbers
      // The count numbers the candidates' rows carry.
      : /** @type {number[]} */ ([...new Set(candidates.flatMap((candidate) => (candidate.counts || []).map((count) => count['count'])))]).sort((a, b) => a - b);
    const rawCountNumbers = sourceCountNumbers;
    const stvResult = isStvResult(result);
    const countEvents = !rawCountNumbers.length ? [] : stvResult
      ? inferCountTransferOutEvents(result, candidates, rawCountNumbers)
      : inferCountEvents(candidates, rawCountNumbers);
    const transferContext = stvResult && rawCountNumbers.length
      ? buildStvTransferContext(result, candidates, rawCountNumbers)
      : {
        nonTransferable: new Map((result.nonTransferable || []).map((row) => [Number(row['count']), row])),
        transferDenominators: new Map()
      };
    const nonTransferable = transferContext.nonTransferable;
    const visibleCounts = rawCountNumbers.filter((count) => {
      const n = Number(count);
      if (n <= 1) return false;
      if (countEvents.some((event) => Number(event.count) === n)) return true;
      const hasCandidateTransfer = candidates.some((candidate) => {
        const row = (candidate.counts || []).find((entry) => Number(entry['count']) === n);
        return Math.abs(Number(row?.['transfers']) || 0) > 0.0001;
      });
      if (hasCandidateTransfer) return true;
      return Math.abs(Number(nonTransferable.get(n)?.transfers) || 0) > 0.0001;
    });
    /** @param {unknown} rawCount */
    const displayCountForRaw = (rawCount) => {
      const raw = Number(rawCount) || 1;
      if (raw <= 1) return 1;
      return 1 + visibleCounts.filter((count) => Number(count) <= raw).length;
    };
    return { rawCountNumbers, stvResult, countEvents, transferContext, visibleCounts, totalCountCount: visibleCounts.length + 1, displayCountForRaw };
  }

  /**
   * @param {BundleResult} result
   * @param {StvCandidate[]} candidates
   */
  renderCountTable(result, candidates) {
    // The Seanad panels value each paper at 1,000: shown as votes unless the reader asks for the values.
    const election = /** @type {{ bodySlug?: unknown, key?: unknown }} */ (this.activeBundle || this.activeEntry || {});
    const paperValue = paperValueOfResult(election, /** @type {{ votingSystem?: unknown }} */ (result));
    const valuesSwitch = paperValue > 1
      ? `<label class="election-values-switch"><input type="checkbox" data-election-paper-values${this.paperValues.on ? ' checked' : ''}> ${escapeHtml(COUNT_WORDS_TEXT.showValues.replace('{n}', formatNumber(paperValue)))}</label>`
      : '';
    if (paperValue > 1 && !this.paperValues.on) ({ result, candidates } = countFiguresAsVotes(result, candidates, paperValue));
    const ntNote = nonTransferableNote(election, /** @type {{ votingSystem?: unknown }} */ (result));
    const { rawCountNumbers, stvResult, countEvents, transferContext, visibleCounts, totalCountCount, displayCountForRaw } = this.countStages(result, candidates);
    if (!rawCountNumbers.length) return '<p class="election-no-data">No count-by-count data is available for this entry.</p>';
    // The body's word for one round of the count ("Stage" in Northern Ireland, "Count" in Ireland),
    // and each candidate's stages by the shared rules (owner, 28 Nov 2026; src/election/count-words.mjs).
    const countWord = countWordOfElection(/** @type {{ bodySlug?: unknown, key?: unknown }} */ (this.activeBundle || this.activeEntry || {}), /** @type {{ constituency?: unknown }} */ (result).constituency);
    const words = COUNT_WORDS_TEXT[countWord];
    /** @param {unknown} count */
    const stageColumn = (count) => words.column.replace('{count}', formatNumber(count));
    const stagesOf = new Map(stvResult
      ? contestStages(candidates, { quota: result.quota ?? result.countInfo?.['Quota'] ?? null, lastStage: Number(rawCountNumbers[rawCountNumbers.length - 1]) || null }).map((stage, i) => [candidates[i], stage])
      : []);
    // The order of election (owner, 28 Nov 2026): the records' where they carry one, else derived
    // from the count where unambiguous (core electionOrder), and then said to be derived.
    const derivedOrders = stvResult && !candidates.some((c) => c['electedOrder'])
      ? electionOrder(candidates.map((c) => ({ elected: c['elected'], electedAt: stagesOf.get(c)?.electedAt ?? null, counts: (c.counts || []).map((k) => ({ count: Number(k['count']), total: finiteNumber(k['total']), transfers: finiteNumber(k['transfers']) })) })), { quota: result.quota ?? null })
      : [];
    /** @type {Map<unknown, { order: number | null, derived: boolean }>} */
    const orderOf = new Map(candidates.map((c, i) => [c, c['electedOrder']
      ? { order: Number(c['electedOrder']), derived: c['electedOrderBasis'] === 'derived' }
      : { order: derivedOrders[i]?.order ?? null, derived: true }]));
    const nonTransferable = transferContext.nonTransferable;
    const transferDenominators = transferContext.transferDenominators;
    const orderedCandidates = [...candidates].sort((a, b) => {
      if (!result['syntheticCountGroup']) {
        const elected = Number(Boolean(b['elected'])) - Number(Boolean(a['elected']));
        if (elected) return elected;
        const aCount = Number(a.electedAt || a['finalCount'] || 999);
        const bCount = Number(b.electedAt || b['finalCount'] || 999);
        if (a['elected'] && b['elected'] && aCount !== bCount) return aCount - bCount;
      }
      return numberOrZero(b['finalVotes'] ?? b['firstPrefs'] ?? b['votes']) - numberOrZero(a['finalVotes'] ?? a['firstPrefs'] ?? a['votes'])
        || String(a['name'] || '').localeCompare(String(b['name'] || ''), undefined, { numeric: true, sensitivity: 'base' });
    });
    const validPoll = numberOrZero(result.validPoll);
    // Each total is null when no source gives it (review A10): a dash, never 0 or 100%.
    const now = turnoutFigures({ electorate: result.electorate, totalPoll: result.totalPoll, validPoll: result.validPoll, spoiled: result.spoiled });
    // The previous contest for this area, as the party table finds it (it carries the poll,
    // spoiled and electorate figures); else the bundle's own, slimmer link to it.
    const previousContest = this.findPreviousSelectedResult(result) || result['previous'] || null;
    const prev = /** @type {ResultRow} */ (previousContest || {});
    // A previous figure exists only where the area was contested before: with no previous
    // contest (a series' first election) every change is "no previous result", not the value.
    /** @param {unknown} value */
    const previousFigure = (value) => (previousContest && value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
      ? Number(value)
      : null);
    const prevValidPoll = previousFigure(prev['validPoll']);
    const prevSpoiled = previousFigure(prev['spoiled']);
    const prevTotalPoll = previousFigure(prev['totalPoll']);
    const prevElectorate = previousFigure(prev['electorate']);
    const before = turnoutFigures({ electorate: prevElectorate, totalPoll: prevTotalPoll, validPoll: prevValidPoll, spoiled: prevSpoiled });
    /**
     * @param {string} label
     * @param {number | null} value
     * @param {number | null} previousValue
     * @param {number | null} pctValue
     * @param {number | null} previousPctValue
     */
    const appendSummaryRow = (label, value, previousValue, pctValue, previousPctValue) => `
      <tr class="election-table-summary-row">
        <td class="election-rank-col">-</td>
        <td></td>
        <td><strong>${escapeHtml(label)}</strong></td>
        <td>-</td>
        <td class="election-col-printed"></td>
        <td>-</td>
        <td class="election-num">${pctValue === null ? NOT_RECORDED_CELL : valueWithChange(formatFixedPercent(pctValue), this.countDetailedView ? knownChange(pctValue, previousPctValue) : false, 'percent')}</td>
        <td class="election-num election-cell-strong">${value === null ? NOT_RECORDED_CELL : valueWithChange(formatNumber(value), knownChange(value, previousValue))}</td>
        ${visibleCounts.map(() => this.countDetailedView ? '<td class="election-num">-</td><td class="election-num">-</td><td class="election-num">-</td><td class="election-num">-</td>' : '<td class="election-num">-</td>').join('')}
      </tr>
    `;
    return `
      ${this.printedLabelsToggle()}
      ${valuesSwitch}
      <div class="election-count-wrapper election-count-wrapper--pane-sticky" tabindex="0" role="region" aria-label="Count by count">
        <table class="election-count-table election-results-table--fixed${this.isLocalGovernmentElection() ? ' election-results-table--local' : ' election-results-table--nonlocal'}">
          <thead>
            <tr>
              <th data-leaf-col-idx="0">#</th>
              <th class="election-colour-col" data-leaf-col-idx="1"></th>
              <th class="election-col-name" data-leaf-col-idx="2">Name</th>
              <th class="election-col-party" data-leaf-col-idx="3">Party</th>
              ${this.printedLabelHeader()}
              <th class="election-col-status" data-leaf-col-idx="4">Status</th>
              <th class="election-num" data-leaf-col-idx="5" aria-label="${this.countDetailedView ? 'First preference share, with change' : 'First preference share'}">${this.renderTwoLineHeader('1st', 'pref %')}</th>
              <th class="election-num" data-leaf-col-idx="6" aria-label="First preferences, with change">${this.renderTwoLineHeader('1st', 'pref')}</th>
              ${visibleCounts.map((count, index) => {
                const event = countEvents.find((item) => Number(item.count) === Number(count));
                const base = this.countDetailedView ? 7 + (index * 4) : 7 + index;
                return `
                  <th class="election-num election-count-col" data-leaf-col-idx="${base}">${this.renderTwoLineHeader(this.countDetailedView ? stageColumn(count) : words.word, this.countDetailedView && event ? event.label : formatNumber(displayCountForRaw(count)))}</th>
                  ${this.countDetailedView ? `<th class="election-num election-count-col" data-leaf-col-idx="${base + 1}">${this.renderTwoLineHeader(stageColumn(count), '%')}</th><th class="election-num election-count-col" data-leaf-col-idx="${base + 2}">${this.renderTwoLineHeader(stageColumn(count), '+/- %')}</th><th class="election-num election-count-col" data-leaf-col-idx="${base + 3}">${this.renderTwoLineHeader(stageColumn(count), '+/-')}</th>` : ''}
                `;
              }).join('')}
            </tr>
          </thead>
          <tbody>
            ${orderedCandidates.map((candidate, index) => {
              const counts = new Map((candidate.counts || []).map((count) => [Number(count['count']), count]));
              const transferTerminalCount = stvResult ? terminalTransferOutCount(candidate, counts, result, rawCountNumbers) : null;
              const syntheticFirstCount = result['syntheticCountGroup'] ? counts.get(1) : null;
              const candidateDelta = this.candidateDeltaForResultCandidate(candidate, result);
              const firstPrefs = result['syntheticCountGroup']
                ? numberOrZero(syntheticFirstCount?.['firstPrefs'] ?? syntheticFirstCount?.['total'])
                : numberOrZero(candidate['firstPrefs'] ?? candidate['votes']);
              const firstPrefPct = validPoll > 0 ? firstPrefs / validPoll * 100 : null;
              const terminalCount = candidate.electedAt || candidate.excludedAt || candidate['finalCount'] || rawCountNumbers[rawCountNumbers.length - 1];
              const stage = stagesOf.get(candidate);
              const place = orderOf.get(candidate);
              const placeHtml = place?.order ? `<br><span class="election-elected-order"${place.derived ? ` title="${escapeHtml(COUNT_WORDS_TEXT.orderDerived)}"` : ''}>${escapeHtml(electedOrderText(place.order))}</span>` : '';
              const statusCount = stage
                ? `${escapeHtml(statusText(stage, Boolean(candidate['elected']), { word: countWord, total: totalCountCount, display: displayCountForRaw }))}${placeHtml}`
                : candidate['elected']
                ? `Elected<br>${escapeHtml(words.word)} ${displayCountForRaw(candidate.electedAt || candidate['finalCount'] || rawCountNumbers[rawCountNumbers.length - 1])}/${totalCountCount}`
                : candidate['excluded']
                ? `Excluded<br>${escapeHtml(words.word)} ${displayCountForRaw(candidate.excludedAt || candidate['finalCount'] || rawCountNumbers[rawCountNumbers.length - 1])}/${totalCountCount}`
                : `Not Elected<br>${escapeHtml(words.word)} ${displayCountForRaw(terminalCount)}/${totalCountCount}`;
              return `
                <tr class="election-count-row${candidate['elected'] ? ' election-count-row--elected' : ''}">
                  <td class="election-rank-col">${escapeHtml(rankLabel(index))}</td>
                  <td class="election-colour-col"${this.colourTabStyle(this.mainPanePartyColour(candidate['party'], candidate['colour']))}></td>
                  <td class="election-col-name">${this.renderElectionEntityButton('candidate', this.candidateEntityKey(candidate), escapeHtml(candidate['name'] || ''), 'election-cell-wrap election-cell-wrap--count-name')}</td>
                  <td class="election-col-party">${this.renderElectionEntityButton('party', candidate['party'], this.partyLabel(candidate['party'] || ''), 'election-cell-wrap election-cell-wrap--count-party')}${this.ballotDescriptionHtml(candidate)}</td>
                  ${this.printedLabelCell(candidate)}
                  <td class="election-col-status"><span class="election-cell-wrap election-cell-wrap--count-status">${statusCount}</span></td>
                  <td class="election-num">${firstPrefPct === null ? NOT_RECORDED_CELL : valueWithChange(formatFixedPercent(firstPrefPct), this.countDetailedView ? (result['syntheticCountGroup'] ? null : candidateDelta.deltas?.firstPrefPct ?? null) : false, 'percent')}</td>
                  <td class="election-num">${valueWithChange(formatNumber(firstPrefs), result['syntheticCountGroup'] ? null : candidateDelta.deltas?.firstPrefs ?? null)}</td>
                  ${visibleCounts.map((count) => {
                    const row = counts.get(Number(count));
                    const displayRow = stvResult
                      ? terminalTransferOutDisplayRow(candidate, count, counts, result, rawCountNumbers, row)
                      : row;
                    if (shouldDashAfterTerminalTransfer(count, transferTerminalCount)) {
                      return this.countDetailedView
                        ? '<td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td>'
                        : '<td class="election-num election-count-col">-</td>';
                    }
                    if (!displayRow) {
                      return this.countDetailedView
                        ? '<td class="election-num election-count-col">&nbsp;</td><td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td>'
                        : '<td class="election-num election-count-col">&nbsp;</td>';
                    }
                    const value = displayRow['total'] ?? displayRow['firstPrefs'];
                    const transfer = Number(displayRow['transfers']);
                    const votePct = validPoll > 0 ? Number(value) / validPoll * 100 : null;
                    const transferDenominator = transferDenominators.get(Number(count));
                    if (!this.countDetailedView) return `<td class="election-num election-count-col">${formatNumber(value)}</td>`;
                    return `<td class="election-num election-count-col">${formatNumber(value)}</td><td class="election-num election-count-col">${votePct === null ? NOT_RECORDED_CELL : formatFixedPercent(votePct)}</td><td class="election-num election-count-col">${formatTransferShare(transfer, transferDenominator)}</td><td class="election-num election-count-col">${transfer ? formatMainDelta(transfer) : '-'}</td>`;
                  }).join('')}
                </tr>
              `;
            }).join('')}
            ${(stvResult || nonTransferable.size) ? `
              <tr class="election-table-summary-row">
                <td class="election-rank-col">-</td>
                <td></td>
                <td><strong>${ntNote ? `<span class="election-nt-tip" tabindex="0" data-tip="${escapeHtml(ntNote)}" aria-label="${escapeHtml(`Non-transferable: ${ntNote}`)}">Non-<br>transferable</span>` : 'Non-<br>transferable'}</strong></td>
                <td>-</td>
                <td class="election-col-printed"></td>
                <td>-</td>
                <td class="election-num">-</td>
                <td class="election-num">-</td>
                ${visibleCounts.map((count) => {
                  const row = nonTransferable.get(Number(count)) || (stvResult ? { total: 0, transfers: 0 } : null);
                  if (!row) return this.countDetailedView ? '<td class="election-num election-count-col">&nbsp;</td><td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td><td class="election-num election-count-col">-</td>' : '<td class="election-num election-count-col">&nbsp;</td>';
                  const transferDenominator = transferDenominators.get(Number(count));
                  return this.countDetailedView
                    ? `<td class="election-num election-count-col">${formatNumber(row.total)}</td><td class="election-num election-count-col">${validPoll > 0 ? formatFixedPercent(Number(row.total) / validPoll * 100) : '-'}</td><td class="election-num election-count-col">${formatTransferShare(row.transfers, transferDenominator)}</td><td class="election-num election-count-col">${row.transfers ? formatMainDelta(row.transfers) : '-'}</td>`
                    : `<td class="election-num election-count-col">${formatNumber(row.total)}</td>`;
                }).join('')}
              </tr>
            ` : ''}
            ${appendSummaryRow('Valid', now.validPoll, before.validPoll, shareOf(now.validPoll, now.totalPoll), shareOf(before.validPoll, before.totalPoll))}
            ${appendSummaryRow('Spoiled', now.spoiled, before.spoiled, shareOf(now.spoiled, now.totalPoll), shareOf(before.spoiled, before.totalPoll))}
            ${appendSummaryRow('Turnout', now.totalPoll, before.totalPoll, now.turnoutPct, before.turnoutPct)}
            ${appendSummaryRow('No vote', now.didNotVote, before.didNotVote, now.didNotVotePct, before.didNotVotePct)}
            ${appendSummaryRow('Electorate', now.electorate, before.electorate, now.electoratePct, before.electoratePct)}
          </tbody>
        </table>
      </div>
    `;
  }

  /** @param {ElectionResult} result */
  renderRecallPetitionResult(result) {
    return this.sharedRenderer.renderRecallPetitionResult(result);
  }

  /** @param {BundleResult} result */
  renderAnimationNotice(result) {
    if (this.resultHasAnimation(result) && (result.animationPayload || result['animationRowCount'])) {
      return `
        <div class="test2-election-animation-ready">
          <div id="test2ElectionAnimationStatus" class="election-no-data" aria-live="polite">Loading transfer animation...</div>
          <div id="electionAnimationContainer" class="election-animation-container" style="display:none;">
            <div class="ev-animation-top-row">
              <div class="ev-animation-controls">
                <i id="pause-replay" class="fa fa-pause" title="Pause / Replay"></i>
              </div>
              <div id="stageNumbers"></div>
            </div>
            <div id="quota"></div>
            <div id="animation" class="ev-animation-stage"></div>
            <div id="count_matrix"></div>
            <div id="transfers"></div>
          </div>
        </div>
      `;
    }
    return this.sharedRenderer.renderAnimationNotice(result);
  }

  /**
   * Fetch one constituency's animation payload, for the lite API path.
   *
   * animationPayload is a third of the bundle and is only needed once a constituency
   * is opened, so lite omits it. This mutates the result in place, so opening the
   * same constituency twice costs one request. On the static path the payload is
   * already present and this returns immediately.
   * @param {BundleResult | null | undefined} result
   * @param {ElectionEntry | null} [bundle]
   */
  async ensureAnimationPayload(result, bundle = this.activeBundle) {
    if (!result || result.animationPayload) return result?.animationPayload || null;
    if (!useElectionsApi()) return null;
    const key = bundle?.key;
    const rows = bundle?.results || [];
    let seq = rows.indexOf(result);
    if (seq < 0) {
      // currentResults() hands out copies merged with the previous election, so a selection
      // restored from a link is not the bundle's own object and indexOf missed it: the
      // request went unmade and Transfers sat on "Loading" for ever. Match it by key.
      const keys = new Set(resultKeys(result));
      seq = rows.findIndex((row) => resultKeys(row).some((rowKey) => keys.has(rowKey)));
    }
    if (!key || seq < 0) return null;
    if (/** @type {import("../src/election/election-manager.js").BundleResult} */ (rows[seq]).animationPayload && rows[seq] !== result) {
      result.animationPayload = /** @type {import("../src/election/election-manager.js").BundleResult} */ (rows[seq]).animationPayload;
      if (!Array.isArray(result.countGroup)) result.countGroup = /** @type {import("../src/election/election-manager.js").BundleResult} */ (rows[seq]).countGroup || result.animationPayload?.Constituency?.countGroup || [];
      return result.animationPayload;
    }
    // A failed request is reported and answers null (packages/map/src/election/transport.mjs).
    const detail = await fetchConstituencyDetail(key, seq);
    if (detail?.animationPayload) {
      // On the bundle's own row too, so the copy and the original never fetch it twice.
      for (const target of /** @type {Set<import("../src/election/election-manager.js").BundleResult>} */ (new Set([result, rows[seq]]))) {
        target.animationPayload = detail.animationPayload;
        if (!Array.isArray(target.countGroup)) {
          target.countGroup = detail.animationPayload?.Constituency?.countGroup || [];
        }
      }
    }
    return result.animationPayload || null;
  }

  /**
   * Fetch count detail for an opened constituency and redraw once it arrives.
   *
   * The lite API bundle leaves countGroup out of every result, and until today the detail
   * was only fetched to play the animation. The tables were drawn from what the bundle
   * had, so on the default path the party table showed nothing but its summary lines, and
   * the count and transfer views had nothing to show at all. The previous election's
   * matching result is fetched too, because every +/- column is computed against it.
   *
   * Each result is requested at most once, so a failed fetch cannot become a redraw loop.
   * @param {BundleResult | null | undefined} selectedResult
   */
  async hydrateSelectedResult(selectedResult) {
    if (!selectedResult || !useElectionsApi()) return;
    this.countDetailRequested ||= new WeakSet();
    /** @type {Promise<unknown>[]} */
    const pending = [];
    /**
     * @param {BundleResult | null | undefined} result
     * @param {ElectionEntry | null | undefined} bundle
     */
    const request = (result, bundle) => {
      // The set was made above.
      if (!result || Array.isArray(result.countGroup) || /** @type {WeakSet<BundleResult>} */ (this.countDetailRequested).has(result)) return;
      /** @type {WeakSet<BundleResult>} */ (this.countDetailRequested).add(result);
      pending.push(this.ensureAnimationPayload(result, bundle));
    };
    request(selectedResult, this.activeBundle);
    request(this.findPreviousSelectedResult(selectedResult), this.previousBundle);
    if (!pending.length) return;
    await Promise.all(pending);
    const stillSelected = this.activeSelectedResultKey
      === normalizeName(selectedResult.matchName || selectedResult.constituency || '');
    if (stillSelected && !this.activeEntityKind) this.renderPanel(selectedResult, this.activePanelView);
  }

  /**
   * Fit the transfers animation to its pane, in width AND height (map UI review 28 Nov 2026, item 4;
   * the decision is animation-fit.mjs planAnimationFit, tested).
   *
   * stages2.js draws fixed-size rows. It was scaled, as one block, to the pane's width only, never
   * below 0.45 and never to its height, so a phone cut the right-hand columns off, a laptop's pane
   * showed five candidates of thirteen, and the names came out 11px and the figures 9px. Now a fit
   * of 0.6 or more is still a transform of the whole container (from the top-left, its unscaled space
   * taken back with negative margins), which costs nothing and does not restart the count. Below
   * that the engine lays the animation out again at the size it has, its rows, columns and fonts
   * scaled (--ev-k), compact on a phone, never below the readable minimum, and what is still taller
   * than the pane scrolls with it. The container no longer clips.
   *
   * Refitted when the pane changes size (debounced): a transform again, or a new layout that picks
   * the count up at the stage it had reached.
   */
  fitAnimationToPane() {
    const container = document.getElementById('electionAnimationContainer');
    const stage = document.getElementById('animation');
    const content = document.getElementById('electionPaneContent');
    if (!container || !stage || !content) return;
    // A layout is drawn, measured and drawn again at most a few times: each step is closer.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const plan = planAnimationFit({ available: this.animationRoom(), natural: this.animationNaturalSize(), current: this.animationLayout });
      if (plan.mode === 'css') {
        this.scaleAnimation(plan.scale);
        break;
      }
      if (plan.mode !== 'layout' || !this.layoutAnimation(plan.layout)) break;
    }
    this.animationResizeObserver?.disconnect();
    if (typeof ResizeObserver === 'function') {
      let timer = 0;
      let last = `${content.clientWidth}x${content.clientHeight}`;
      this.animationResizeObserver = new ResizeObserver(() => {
        const size = `${content.clientWidth}x${content.clientHeight}`;
        if (size === last) return;
        last = size;
        // A drag of the splitter or a turn of the phone: once it settles.
        clearTimeout(timer);
        timer = window.setTimeout(() => {
          if (!document.getElementById('animation')) return;
          this.fitAnimationToPane();
        }, 180);
      });
      this.animationResizeObserver.observe(content);
    }
  }

  /** The room the animation has: the pane's content width, and its height below the animation's top. */
  animationRoom() {
    const container = document.getElementById('electionAnimationContainer');
    const content = document.getElementById('electionPaneContent');
    if (!container || !content || !content.clientWidth) return { width: 0, height: 0 };
    const contentRect = content.getBoundingClientRect();
    const style = getComputedStyle(content);
    const box = container.getBoundingClientRect();
    const cs = getComputedStyle(container);
    const chrome = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
    const width = Math.floor(contentRect.right - (parseFloat(style.paddingRight) || 0) - box.left - chrome - 4);
    const top = box.top - contentRect.top + content.scrollTop;
    const height = Math.floor(content.clientHeight - top - (parseFloat(style.paddingBottom) || 0) - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0) - 4);
    return { width: Math.max(0, width), height: Math.max(0, height) };
  }

  /** The animation's size as drawn, before any transform: the stage row and the bars, not the tables under them. */
  animationNaturalSize() {
    const container = document.getElementById('electionAnimationContainer');
    const stage = document.getElementById('animation');
    if (!container || !stage) return { width: 0, height: 0 };
    this.scaleAnimation(1);
    const topRow = /** @type {HTMLElement | null} */ (container.querySelector('.ev-animation-top-row'));
    const box = /** @type {{ width?: unknown } | null | undefined} */ (window.$?.(stage)?.data?.('boundingBox'));
    // The stage row counts only when it runs past its own box (a row of stage numbers too long to wrap).
    const topRowWidth = topRow && topRow.scrollWidth > topRow.clientWidth + 1 ? topRow.scrollWidth : 0;
    let right = Math.max(Number(box?.width) || 0, stage.offsetWidth || 0, topRowWidth);
    // Text runs past its bar (overflow visible): the drawn right-hand edge of every row, the names,
    // the bars with their figures and the quota's label (placed by a transform, so by its box).
    // Transfer slices in flight are left out: they last a moment.
    const left = stage.getBoundingClientRect().left;
    for (const child of /** @type {NodeListOf<HTMLElement>} */ (stage.querySelectorAll(':scope > .candidateLabel, :scope > .pctLabel, :scope > [id^="candidate"], :scope > .static-text-label, :scope > .static-info-bar, :scope > #quota-header-label'))) {
      const textRight = child.getBoundingClientRect().left - left + Math.max(child.scrollWidth, child.offsetWidth);
      right = Math.max(right, textRight);
    }
    const top = topRow ? topRow.offsetTop : stage.offsetTop;
    const height = stage.offsetTop + stage.offsetHeight - top;
    return { width: Math.ceil(right), height: Math.ceil(height) };
  }

  /**
   * A transform of the drawn animation (1: none).
   * @param {number} scale
   */
  scaleAnimation(scale) {
    const container = document.getElementById('electionAnimationContainer');
    if (!container) return;
    container.style.transform = '';
    container.style.transformOrigin = '';
    container.style.width = '';
    container.style.maxWidth = '';
    container.style.marginRight = '';
    container.style.marginBottom = '';
    if (!(scale < 0.999)) return;
    const naturalWidth = this.animationNaturalWidthWithChrome(container);
    container.style.width = `${naturalWidth}px`;
    container.style.maxWidth = 'none';
    const naturalHeight = container.offsetHeight;
    container.style.transformOrigin = '0 0';
    container.style.transform = `scale(${scale})`;
    container.style.marginRight = `${-naturalWidth * (1 - scale)}px`;
    container.style.marginBottom = `${-naturalHeight * (1 - scale)}px`;
  }

  /** @param {HTMLElement} container the natural width with the container's own padding and border */
  animationNaturalWidthWithChrome(container) {
    const cs = getComputedStyle(container);
    const chrome = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
    const stage = document.getElementById('animation');
    const topRow = /** @type {HTMLElement | null} */ (container.querySelector('.ev-animation-top-row'));
    const natural = this.animationNaturalSize();
    return Math.ceil(Math.max(natural.width, stage?.offsetWidth || 0, topRow?.scrollWidth || 0) + chrome);
  }

  /**
   * Draw the animation again at a layout (animation-fit.mjs), at the stage the count had reached.
   * @param {import('../src/election/animation-fit.mjs').AnimationLayout} layout
   * @returns {boolean} whether it was drawn
   */
  layoutAnimation(layout) {
    const result = this.animationResult;
    const container = document.getElementById('electionAnimationContainer');
    if (!result?.animationPayload || !container || typeof window.animateStages !== 'function' || typeof window.$?.preloadElectionData !== 'function') return false;
    const marked = [...document.querySelectorAll('#stageNumbers .stageNumber.active, #stageNumbers .stageNumber.completed')];
    const stageReached = Math.max(1, ...marked.map((el) => Number(el.id.replace('stageNumber-', '')) || 1));
    this.scaleAnimation(1);
    this.resetAnimationStage();
    const width = this.animationRoom().width;
    this.animationLayout = { ...layout, width };
    container.style.setProperty('--ev-k', String(layout.scale));
    container.classList.toggle('ev-fit', layout.fitted);
    container.classList.toggle('ev-compact', layout.compact);
    try {
      window.$.preloadElectionData(result.animationPayload);
      window.animateStages({
        date: this.activeBundle?.date,
        electedBody: this.activeBundle?.body,
        constituency: result.constituency,
        maxWidth: width,
        scale: layout.scale,
        fit: layout.fitted,
        compact: layout.compact
      });
    } catch (error) {
      console.error('[test2 elections] Animation layout failed', error);
      return false;
    } finally {
      window.$?.clearPreloadedData?.();
    }
    if (stageReached > 1) /** @type {HTMLElement | null} */ (document.getElementById(`stageNumber-${stageReached}`))?.click();
    return true;
  }

  /**
   * Clear the size the engine wrote on its stage last time: it measures its own scroll width to
   * size the stage, so an old width would be measured as the new one.
   */
  resetAnimationStage() {
    const stage = document.getElementById('animation');
    if (!stage) return;
    stage.style.width = '';
    stage.style.height = '';
    stage.style.paddingRight = '';
  }

  /** @param {BundleResult} result */
  async runAnimation(result) {
    // The SVG transfers view, behind its switch (?transfers=svg; renderer/config.js).
    if (transfersEngine() === 'svg') return withMethods(this).runSvgTransfers(result);
    const container = document.getElementById('electionAnimationContainer');
    const status = document.getElementById('test2ElectionAnimationStatus');
    if (!container) return;
    // On the lite path the payload has not been fetched yet; do it now.
    await this.ensureAnimationPayload(result);
    if (!result?.animationPayload) {
      // Say so rather than leave "Loading transfer animation..." up for ever.
      if (status) status.textContent = 'The transfer animation could not be loaded. Reopen the constituency to try again.';
      return;
    }
    try {
      await ensureElectionAnimationRuntime();
    } catch (error) {
      if (status) status.textContent = `The election animation engine could not load: ${/** @type {Error} */ (error).message}`;
      return;
    }
    if (typeof window.$?.preloadElectionData !== 'function' || typeof window.animateStages !== 'function') {
      if (status) status.textContent = 'The election animation engine is not available on this route.';
      return;
    }
    container.style.display = 'block';
    if (status) status.textContent = '';
    this.animationResult = result;
    // The engine's own layout first, at the pane's width (no floor: a phone is narrower than 320px
    // of room); fitAnimationToPane then transforms it or lays it out again.
    this.animationLayout = { scale: 1, compact: false, fitted: false };
    this.resetAnimationStage();
    container.style.removeProperty('--ev-k');
    container.classList.remove('ev-fit', 'ev-compact');
    try {
      window.$.preloadElectionData(result.animationPayload);
      window.animateStages({
        date: this.activeBundle?.date,
        electedBody: this.activeBundle?.body,
        constituency: result.constituency,
        maxWidth: Math.max(160, this.animationRoom().width)
      });
    } catch (error) {
      console.error('[test2 elections] Animation failed', error);
      if (status) status.textContent = `Animation failed: ${/** @type {Error} */ (error).message}`;
      return;
    } finally {
      window.$?.clearPreloadedData?.();
    }
    this.fitAnimationToPane();
  }

  /**
   * @param {string} kind
   * @param {string | null | undefined} key
   * @param {{ updateURL?: boolean }} [options]
   */
  renderEntityPanel(kind, key, options = {}) {
    /** @type {{ candidates?: Array<{ id?: unknown, key?: unknown, personId?: unknown, name?: unknown }>, parties?: Array<{ id?: unknown, name?: unknown }> }} */
    const index = this.activeBundle?.entityIndex || buildEntityIndex(this.currentResults());
    const entity = kind === 'candidate'
      // Matched on any of the entry's keys: `id` (the source person id, or name|party),
      // `key` (the name|party form every candidate button links with), or personId, which
      // bundles built before the index switched to `id` still carry.
      ? (index.candidates || []).find((item) => [item.id, item.key, item.personId]
        .some((value) => value !== undefined && value !== null && String(value) === String(key)))
      : (index.parties || []).find((item) => normalizeName(item.name) === normalizeName(key));
    if (!entity) return;
    const pane = this.ensurePanel();
    const content = document.getElementById('electionPaneContent');
    const title = document.getElementById('electionPaneTitle');
    const back = document.getElementById('electionPaneBack');
    if (!pane || !content || !title) return;
    // An entity was found for the key.
    this.setEntityPage({ kind, key: /** @type {string} */ (key) }, this.activePanelView || 'party');
    this.activeSelectedResultKey = null;
    // Names and ids are strings.
    title.textContent = /** @type {string} */ (entity.name || entity.id || 'Election entity');
    back?.classList.remove('hidden');
    this.disposeTableControls(content);
    content.innerHTML = this.mainPaneContract.renderEntityPanel(kind, entity);
    // Replaces renderPanel's handler rather than adding a second (review E4).
    if (back) back.onclick = () => {
      const returnView = this.activeEntityReturnView || 'party';
      this.setEntityPage(null);
      this.renderPanel(null, returnView);
      this.app.updateURLState();
    };
    /** @type {NodeListOf<HTMLElement>} */ (content.querySelectorAll('[data-election-result-key]')).forEach((button) => {
      button.addEventListener('click', () => {
        const result = this.findResultByKey(button.dataset['electionResultKey']);
        if (result) {
          this.renderPanel(result, 'party');
          this.app.updateURLState();
        }
      });
    });
    if (options.updateURL !== false) this.app.updateURLState();
  }

  /** @param {EntityPageEntity} entity */
  renderPartyEntity(entity) {
    const widePercentLabel = this.getElectionWidePercentLabel();
    return `
      <section class="election-entity-page">
        <div class="election-entity-page__hero">
          <span class="election-party-dot election-party-dot--hero" style="background:${escapeHtml(entity.colour || electionPartyColour(entity.name))}"></span>
          <div>
            <div class="election-entity-page__eyebrow">Party Information</div>
            <h3 class="election-entity-page__title">${escapeHtml(entity.name || '')}</h3>
            <p class="election-entity-page__subtitle">${escapeHtml(shortElectionBody(/** @type {ElectionEntry} */ (this.activeBundle).body || /** @type {ElectionEntry} */ (this.activeBundle).displayTitle || ''))} - ${escapeHtml(formatElectionDate(/** @type {ElectionEntry} */ (this.activeBundle).date || ''))}</p>
          </div>
        </div>
        <div class="election-entity-metrics">
          <div class="election-entity-metric"><span class="election-entity-metric__label">Candidates stood</span><strong>${formatNumber(entity['stood'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Candidates elected</span><strong>${formatNumber(entity['elected'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">1st prefs</span><strong>${formatNumber(entity['firstPrefs'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">${escapeHtml(widePercentLabel)}</span><strong>${formatPercent(entity['shareOfTotal'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Final-round votes</span><strong>${formatNumber(entity['finalVotes'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Constituencies</span><strong>${formatNumber(entity.constituencies?.length || 0)}</strong></div>
        </div>
        <div class="election-party-wrapper">
          <table class="election-party-table election-entity-table">
            <thead><tr><th>Candidate</th><th>Constituency</th><th class="election-num">1st prefs</th><th class="election-num">1st prefs %</th><th class="election-num">Final votes</th><th>Status</th></tr></thead>
            <tbody>${(entity.candidates || []).map((candidate) => `<tr><td><span class="election-cell-wrap">${escapeHtml(candidate.name || '')}</span></td><td><span class="election-cell-wrap">${escapeHtml(candidate.constituency || '')}</span></td><td class="election-num">${formatNumber(candidate['firstPref'])}</td><td class="election-num">${formatPercent(candidate['firstPrefPct'])}</td><td class="election-num">${formatNumber(candidate['finalVotes'])}</td><td><span class="election-cell-wrap">${escapeHtml(candidate.status || '')}</span></td></tr>`).join('')}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  /** @param {EntityPageEntity} entity */
  renderCandidateEntity(entity) {
    const widePercentLabel = this.getElectionWidePercentLabel();
    return `
      <section class="election-entity-page">
        <div class="election-entity-page__hero">
          <span class="election-party-dot election-party-dot--hero" style="background:${escapeHtml(entity.colour || electionPartyColour(entity.party))}"></span>
          <div>
            <div class="election-entity-page__eyebrow">Candidate Information</div>
            <h3 class="election-entity-page__title">${escapeHtml(entity.name || '')}</h3>
            <p class="election-entity-page__subtitle">${escapeHtml(entity.party || '')}</p>
          </div>
        </div>
        <div class="election-entity-metrics">
          <div class="election-entity-metric"><span class="election-entity-metric__label">1st prefs</span><strong>${formatNumber(entity['firstPrefs'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">${escapeHtml(widePercentLabel)}</span><strong>${formatPercent(entity['shareOfTotal'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Final-round votes</span><strong>${formatNumber(entity['finalVotes'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Constituency count</span><strong>${formatNumber(entity.constituencies?.length || 0)}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Election wins</span><strong>${formatNumber(entity['electedCount'])}</strong></div>
          <div class="election-entity-metric"><span class="election-entity-metric__label">Total valid poll</span><strong>${formatNumber(this.activeBundle?.mainLikeTotals?.validPoll || sumNumbers(this.currentResults(), 'validPoll'))}</strong></div>
        </div>
        <div class="election-party-wrapper election-party-wrapper--pane-sticky">
          <table class="election-party-table election-party-table--grouped election-results-table--fixed">
            <thead>
              <tr>
                <th rowspan="2" data-leaf-col-idx="0">Constituency / DEA</th>
                <th colspan="2">1st preferences</th>
                <th colspan="2">Final count</th>
              </tr>
              <tr>
                ${this.renderMainParityLeafTh('No.', 1, 'First preference votes')}
                ${this.renderMainParityLeafTh('%', 2, 'First preference vote share')}
                ${this.renderMainParityLeafTh('No.', 3, 'Final count votes')}
                ${this.renderMainParityLeafTh('Status', 4, 'Final count status')}
              </tr>
            </thead>
            <tbody>
              ${(entity.appearances || []).map((row) => `
                <tr><td><button type="button" class="election-entity-link election-cell-wrap" data-election-result-key="${escapeHtml(normalizeName(row.constituency || ''))}">${escapeHtml(row.constituency)}</button></td><td class="election-num">${formatNumber(row['firstPref'])}</td><td class="election-num">${formatPercent(row['firstPrefPct'])}</td><td class="election-num">${formatNumber(row['finalVotes'])}</td><td>${escapeHtml(row.status || '')}</td></tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  /** @param {ElectionFeature | null | undefined} feature */
  showFeatureResults(feature) {
    if (this.niLocal?.active) return this.niLocal.showFeature(feature);
    if (!this.activeBundle || !feature) return false;
    if (feature.electionResult) {
      this.renderPanel(feature.electionResult);
      return true;
    }
    if (this.isFeatureFromActiveElection(feature)) {
      this.renderPanel(null, this.activePanelView || 'party');
      return true;
    }
    return false;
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
   */
  findResultByKey(key) {
    const normalized = normalizeName(key);
    if (!normalized) return null;
    return this.currentResults().find((result) => resultKeys(result).includes(normalized))
      || (this.isLocalGovernmentElection() ? this.findCouncilAggregateResultByName(normalized) : null)
      || null;
  }

  /**
   * What the election colours on the map mean, for the map's legend (app.updateMapLegend). The
   * colours come from colourForMode over the same rows the fill expression is built from, so
   * the key cannot disagree with the map. Parties are listed by how many areas they colour, with
   * their abbreviation in the swatch and their full name beside it: Fianna Fáil and Sinn Féin are
   * both greens, and the words are what tell them apart (UX review 2026-10-30).
   */
  legendModel() {
    if (this.niLocal?.active) return this.niLocal.legendModel();
    // A grouped entry: a section a member (election-group-methods.js).
    if (this.activeGroup) return withMethods(this).groupLegendModel();
    return this.singleLegendModel();
  }

  /** The open election's key (legendModel), a grouped entry's member's too. @returns {import('../src/views/legend-view.mjs').LegendModel | null} */
  singleLegendModel() {
    if (!this.activeEntry || !this.activeBundle) return null;
    const mode = this.activeMode;
    const district = this.isLocalGovernmentElection() && this.activeLocalMode === 'district';
    // A district map's rows are its councils, read as results.
    /** @type {BundleResult[]} */
    const rows = district
      ? /** @type {BundleResult[]} */ (/** @type {unknown} */ (buildCouncilSummary(this.currentResults()).map((row) => ({ winnerParty: row.leadingParty, leadingParty: row.leadingParty, colour: this.mainPanePartyColour(row.leadingParty, row.colour), leadingColour: this.mainPanePartyColour(row.leadingParty, row.colour) }))))
      : this.currentResults();
    const title = `${MODE_LABELS[mode] || mode}${district ? ' by council' : ''}`;
    /** @type {import('../src/views/legend-view.mjs').LegendModel} */
    const model = { title, election: this.activeBundle.displayTitle || this.activeEntry.displayTitle || '', items: [], ramp: null, seats: false };
    if (['winner', 'leadingParty'].includes(mode)) {
      /** @type {Map<string, import('../src/views/legend-view.mjs').LegendItem>} */
      const byKey = new Map();
      const byCandidate = this.isAreaResultsGeographyMode();
      for (const result of rows) {
        const party = mode === 'winner' ? (result.winnerParty || result.leadingParty) : result.leadingParty;
        if (!party) continue;
        const colour = this.colourForMode(mode, result);
        const key = `${byCandidate ? result.leadingName : party}|${colour}`;
        if (!byKey.has(key)) {
          byKey.set(key, byCandidate && result.leadingName
            ? { party, abbreviation: initials(result.leadingName), name: result.leadingName, colour, count: 0 }
            : { party, abbreviation: partyAbbreviation(party), name: partyFullName(party), colour, count: 0 });
        }
        /** @type {import('../src/views/legend-view.mjs').LegendItem} */ (byKey.get(key)).count += 1;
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
   * @returns {import('../src/views/party-strip-view.mjs').PartyStripModel | null}
   */
  partyStripModel(electionMapId = null) {
    const legend = this.legendModel();
    if (!legend) return null;
    /** @type {import('../src/views/party-strip-view.mjs').PartyStripGroup[]} */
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
    if (!groups.length) return null;
    return { groups, seatDots: Boolean(legend.seats), bars: Boolean(legend.bars), electionMapId: electionMapId || null };
  }

  /**
   * The open election's chips (a grouped entry's member's too).
   * @param {import('../src/views/legend-view.mjs').LegendModel | null} [legend]
   * @param {string | null} [label]
   */
  singlePartyStripGroup(legend = this.singleLegendModel(), label = null) {
    if (!this.activeEntry || !this.activeBundle) return null;
    // An election coloured by candidate (a presidential election's areas) has no seats to count.
    const seatRows = this.isAreaResultsGeographyMode() ? [] : buildPartySummary(this.currentResults());
    // A party's chip takes the colour its areas are drawn in, where the legend counted it.
    const drawn = new Map((legend?.items || []).map((item) => [normalizeName(item.party || ''), item.colour]));
    return partyStripGroup({ seatRows, legend, label, describe: (party) => this.partyStripDescribe(party, drawn.get(normalizeName(party))) });
  }

  /**
   * A party's short label, full name and map colour, for its chip.
   * @param {string} party
   * @param {string} [colour]
   */
  partyStripDescribe(party, colour) {
    return {
      abbreviation: party === NO_LABEL ? NO_LABEL : (partyAbbreviation(party) || party),
      name: party === NO_LABEL ? NO_LABEL : (partyFullName(party) || party),
      colour: colour || this.mainPanePartyColour(party)
    };
  }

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
    if (['winner', 'leadingParty'].includes(mode)) {
      const parties = new Map();
      for (const result of this.activeBundle.results || []) {
        const party = mode === 'winner' ? result.winnerParty : result.leadingParty;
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

  ensurePanel() {
    const pane = document.getElementById('electionResultsPane');
    if (!pane) return null;
    if (!pane.querySelector('#electionPaneTitle') || !pane.querySelector('#electionPaneContent') || !pane.querySelector('#electionPaneHeaderRight') || !pane.querySelector('#electionPaneCollapse') || !pane.querySelector('#electionPaneMaximise') || !pane.querySelector('#electionPanePeek')) {
      pane.innerHTML = `
        <div class="test2-election-pane-resizer" data-election-pane-resize role="separator" aria-label="Resize election results pane" aria-orientation="horizontal" tabindex="0" title="Drag to resize election results"></div>
        <div class="election-pane__header">
          <button type="button" id="electionPaneBack" class="election-pane__back hidden" aria-label="Back to overall election results">&lt;</button>
          <h3 id="electionPaneTitle" class="election-pane__title">Election results</h3>
          <div class="election-pane__header-right" id="electionPaneHeaderRight"></div>
          <div id="electionPanePeek" class="election-pane__peek" title="Show the election results"></div>
          <button type="button" id="electionPaneMaximise" class="election-pane__collapse election-pane__maximise" aria-controls="electionPaneContent" aria-pressed="false"><svg class="election-pane__icon-grow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/></svg><svg class="election-pane__icon-shrink" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 10 7-7"/><path d="M20 10h-6V4"/><path d="m3 21 7-7"/><path d="M4 14h6v6"/></svg></button>
          <button type="button" id="electionPaneCollapse" class="election-pane__collapse" aria-controls="electionPaneContent"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
        </div>
        <div id="electionPaneContent" class="election-pane__content"></div>
      `;
      // The markup above holds them.
      /** @type {Element} */ (pane.querySelector('#electionPaneCollapse')).addEventListener('click', () => this.setPaneSize(paneSizeAfter(this.paneSize(), 'minimise')));
      /** @type {Element} */ (pane.querySelector('#electionPaneMaximise')).addEventListener('click', () => this.setPaneSize(paneSizeAfter(this.paneSize(), 'maximise')));
      // Not a button, so a drag that starts on it still moves the pane (setupElectionPaneResize).
      /** @type {Element} */ (pane.querySelector('#electionPanePeek')).addEventListener('click', () => {
        if (this.paneSize() === 'minimised') this.setPaneSize('normal');
      });
      this.setPaneSize(this.readPaneSize(), { refit: false, persist: false });
    }
    return pane;
  }

  /**
   * The results pane's size (panel-model.mjs PANE_SIZE): its own height, folded to its header bar,
   * or the whole map column. @returns {import('../src/election/panel-model.mjs').PaneSize}
   */
  paneSize() {
    return this.paneSizeState || 'normal';
  }

  /**
   * Fold the results down to their header so the election map takes the column, give them the
   * whole column (the map hidden, the timeline kept), or put them back at their own height.
   * Remembered for the rest of the browser tab's session (sessionStorage).
   * @param {import('../src/election/panel-model.mjs').PaneSize} size
   * @param {{ refit?: boolean, persist?: boolean }} [options]
   */
  setPaneSize(size, { refit = true, persist = true } = {}) {
    const next = PANE_SIZE.check(size);
    const previous = this.paneSize();
    this.paneSizeState = next;
    document.body.classList.toggle('test2-election-collapsed', next === 'minimised');
    document.body.classList.toggle('test2-election-maximised', next === 'maximised');
    if (next === 'minimised') this.renderPanePeek();
    const collapse = document.getElementById('electionPaneCollapse');
    if (collapse) {
      const label = next === 'minimised' ? 'Show the election results' : 'Hide the election results to see more of the map';
      collapse.setAttribute('aria-expanded', String(next !== 'minimised'));
      collapse.setAttribute('aria-label', label);
      collapse.title = label;
    }
    const maximise = document.getElementById('electionPaneMaximise');
    if (maximise) {
      const label = next === 'maximised' ? 'Restore the map and the results to their sizes' : 'Maximise the election results';
      maximise.setAttribute('aria-pressed', String(next === 'maximised'));
      maximise.setAttribute('aria-label', label);
      maximise.title = label;
    }
    if (persist) {
      try { sessionStorage.setItem(PANE_SIZE_STORAGE_KEY, next); } catch { /* private mode */ }
    }
    this.app.syncElectionPaneResizerAria?.();
    // The map comes back from hiding at its own size, so it is measured again before any fit.
    if (refit && next !== 'maximised' && previous !== next && this.activeEntry?.sourceMapId) this.app.refitAfterElectionPane?.(this.electionFitLayerIds());
    else requestAnimationFrame(() => this.app.mapController?.invalidateSize?.());
  }

  /** Fold the results to their header, or open them again (setPaneSize). @param {boolean} collapsed @param {{ refit?: boolean }} [options] */
  setPaneCollapsed(collapsed, { refit = true } = {}) {
    this.setPaneSize(collapsed ? 'minimised' : 'normal', { refit });
  }

  /** The folded bar's one line: seats by party, largest first. An election with no seats
   * in its summary (a referendum) shows vote shares instead. */
  renderPanePeek() {
    if (this.niLocal?.active) {
      this.niLocal.renderPeek();
      return;
    }
    const peek = document.getElementById('electionPanePeek');
    if (!peek) return;
    const rows = (this.activeBundle?.mainLikePartySummary?.length
      ? this.activeBundle.mainLikePartySummary
      : this.activeBundle?.partySummary) || [];
    const withSeats = rows
      .filter((row) => numberOrZero(row.seats) > 0)
      .sort((a, b) => numberOrZero(b.seats) - numberOrZero(a.seats) || numberOrZero(b.votes) - numberOrZero(a.votes));
    const shown = withSeats.length
      ? withSeats
      : [...rows].sort((a, b) => numberOrZero(b.votes) - numberOrZero(a.votes));
    const items = shown.slice(0, 8).map((row) => {
      const value = withSeats.length ? formatNumber(row.seats) : formatFixedPercent(Number(row.share) || 0);
      const colour = escapeHtml(this.mainPanePartyColour(row.party, row.colour));
      return `<span class="election-pane__peek-item" style="--peek-colour:${colour}"><i></i>${this.partyLabel(row.party)} <b>${value}</b></span>`;
    });
    peek.innerHTML = items.join('') || `<span>${escapeHtml(this.activeEntry?.displayTitle || 'Election results')}</span>`;
  }

  /** The size this session left the pane at (setPaneSize). @returns {import('../src/election/panel-model.mjs').PaneSize} */
  readPaneSize() {
    try { return storedPaneSize(sessionStorage.getItem(PANE_SIZE_STORAGE_KEY)); } catch { return 'normal'; }
  }

  /** @param {ElectionEntry} entry */
  renderLoadingPanel(entry) {
    const pane = this.ensurePanel();
    const title = document.getElementById('electionPaneTitle');
    const content = document.getElementById('electionPaneContent');
    const back = document.getElementById('electionPaneBack');
    if (!pane || !title || !content) return;
    title.textContent = entry?.displayTitle || entry?.body || 'Election results';
    back?.classList.add('hidden');
    const headerRight = pane.querySelector('.election-pane__header-right');
    if (headerRight) {
      headerRight.innerHTML = '<span class="test2-election-loading-badge" aria-live="polite">Loading election</span>';
    }
    content.innerHTML = `
      <div class="election-loading test2-election-loading" role="status" aria-live="polite">
        <strong>Loading election results</strong>
        <span>Preparing the map layer, result bundle, labels, and seat circles.</span>
      </div>
    `;
    pane.classList.add('election-results-pane--open');
    document.body.classList.add('test2-election-open');
  }

  removePanel() {
    const pane = document.getElementById('electionResultsPane');
    pane?.classList.remove('election-results-pane--open');
    if (pane) pane.innerHTML = '';
    document.body.classList.remove('test2-election-open', 'test2-election-collapsed', 'test2-election-maximised');
    // The party strip keys the election, so it goes with it (legend.js updatePartyStrip).
    this.app.updatePartyStrip?.(null);
    this.hideHoverCard();
  }

  // ------------------------------------------------------------------ hover cards
  // A pointer over a constituency, or over one seat dot, gets a summary card (views/election-hover-card.mjs;
  // map UI review 28 Nov 2026, item 6). Touch screens have no hover: a tap opens the results, as before.

  /** Whether this device hovers: a mouse or a trackpad, not a finger. */
  canHoverCards() {
    return typeof window.matchMedia !== 'function' || window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  }

  /**
   * Listen once for the feature under the pointer (the adapter's onFeatureHover) and for the pointer
   * itself, which the area card follows. The map lives as long as the page, as does this manager.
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

  /** A party as a card shows it. @param {string} party */
  hoverCardParty(party) {
    return {
      label: party ? (partyAbbreviation(party) || party) : '',
      name: party ? (partyFullName(party) || party) : 'No party label',
      colour: this.mainPanePartyColour(party)
    };
  }

  /**
   * Show a contest's card at the pointer, or beside an element (a focused seat group).
   * @param {BundleResult} result
   * @param {{ point?: { x: number, y: number } | null, anchor?: HTMLElement | null }} [where]
   */
  showAreaHoverCard(result, { point = null, anchor = null } = {}) {
    if (!anchor && !this.canHoverCards()) return;
    const key = `area:${normalizeName(result.matchName || result.constituency || '')}`;
    const card = this.ensureHoverCard();
    if (!card) return;
    if (this.hoverCardKey !== key) {
      const model = constituencyCardModel(result, { describe: (party) => this.hoverCardParty(party), stv: isStvResult(result), winners: this.seatCandidatesForResult(result) });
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
   * @param {import('../src/election/panel-model.mjs').HoverCard} [kind]
   */
  hideHoverCard(kind) {
    if (kind && this.hoverCardKind !== kind) return;
    const card = document.getElementById('electionHoverCard');
    if (card) setHidden(card, true);
    this.hoverCardKind = HOVER_CARD.check('none');
    this.hoverCardKey = '';
  }

  /** The card's element, in the map's container (it is drawn over the map, never takes the pointer). */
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
   */
  anchorPoint(element) {
    const box = element.getBoundingClientRect();
    const host = /** @type {HTMLElement} */ (this.mapController.map.getContainer()).getBoundingClientRect();
    return { x: box.right - host.left - 6, y: box.top + box.height / 2 - host.top - 6 };
  }

  /**
   * Keep the card beside the point and inside the map.
   * @param {{ x: number, y: number } | null} point
   */
  positionHoverCard(point) {
    const card = document.getElementById('electionHoverCard');
    const container = this.mapController?.map?.getContainer?.();
    if (!card || card.hidden || !container || !point) return;
    const { left, top } = hoverCardPosition(point, { width: card.offsetWidth, height: card.offsetHeight }, { width: container.clientWidth, height: container.clientHeight });
    card.style.transform = `translate(${left}px, ${top}px)`;
  }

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

  async loadFeatureIndex() {
    const styleLayer = this.getActiveElectionStyleLayer?.();
    if (styleLayer) return this.loadFeatureIndexForLayer(styleLayer);
    return this.loadFeatureIndexForBundle(this.activeBundle);
  }

  /** @param {ElectionEntry | null | undefined} bundle */
  async loadFeatureIndexForBundle(bundle) {
    if (!bundle) return null;
    const layer = this.app.metadataService.getLayer(bundle.layerId)
      || this.app.metadataService.getLayer(bundle.sourceMapId);
    return this.loadFeatureIndexForLayer(layer);
  }

  /** @param {(ElectionStyleLayer & { featureIndexUrl?: string }) | null | undefined} layer */
  async loadFeatureIndexForLayer(layer) {
    const resolvedLayer = layer?.featureIndexUrl
      ? layer
      : (this.app.metadataService.getLayer(layer?.id)
        || this.app.metadataService.getLayer(layer?.sourceMapId)
        || layer);
    const url = resolvedLayer?.featureIndexUrl;
    if (!url) return null;
    // A missing index answers null and is asked for again next time.
    return cachedLoad(this.featureIndexCache, url, ELECTION_CACHE_LIMITS.featureIndexes, () => fetchFeatureIndex(url));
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
installMethods(Test2ElectionManager, [GroupedYearMethods, ElectionGroupMethods, TransfersSvgMethods]);

/**
 * A by-election is compared with the last result in its own area, not with the whole general
 * election before it: the previous bundle keeps only the contests the by-election was held in,
 * and its election-wide summaries are dropped so every table is rebuilt from those contests.
 * Null when the area had no contest last time (renamed or new), so no change is shown at all
 * rather than a change against the whole country.
 * @param {ElectionEntry | null | undefined} previous
 * @param {ElectionEntry | null | undefined} current
 * @returns {ElectionEntry | null | undefined}
 */
function sameAreaPreviousBundle(previous, current) {
  if (!previous || !current) return previous;
  const keys = new Set((current.results || []).flatMap(resultKeys));
  const results = (previous.results || []).filter((result) => resultKeys(result).some((key) => keys.has(key)));
  if (!results.length) return null;
  if (results.length === (previous.results || []).length) return previous;
  // The summaries are dropped as null, which every reader tests (?.length) before use.
  return /** @type {ElectionEntry} */ (/** @type {unknown} */ ({
    ...previous,
    results,
    partySummary: null,
    mainLikePartySummary: null,
    mainLikeCandidateSummary: null,
    mainLikeTotals: null
  }));
}

/**
 * @param {BundleResult} result
 * @returns {string[]}
 */
function resultKeys(result) {
  return [
    result.matchName,
    result.featureName,
    result.constituency,
    ...(result.featureAliases || []),
    ...(result.featureNames || []),
    ...((result.featureMatches || []).flatMap((match) => [
      match?.name,
      ...(match?.aliases || [])
    ]))
  ].map(normalizeName).filter(Boolean);
}

/** @param {unknown} [name] */
function councilFeatureAliases(name = '') {
  const aliases = new Set([name]);
  const normalized = normalizeName(name);
  if (normalized === 'armagh banbridge and craigavon' || normalized === 'armagh city banbridge and craigavon') {
    aliases.add('Armagh, Banbridge and Craigavon');
    aliases.add('Armagh Banbridge Craigavon');
    aliases.add('Armagh City, Banbridge and Craigavon');
    aliases.add('Armagh City Banbridge Craigavon');
  }
  return [...aliases].map((value) => String(value || '').trim()).filter(Boolean);
}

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
 * The property a map's tiles carry their feature id in (its promoteId).
 * @param {ElectionStyleLayer | null | undefined} layer
 * @returns {string | null}
 */
function electionIdProperty(layer) {
  return layer?.promoteId || layer?.idProperty || null;
}

/** @param {ResultRow} [row] */
function isMainStyleCandidateRow(row = {}) {
  const candidateId = String(row['Candidate_Id'] || '').trim();
  if (!candidateId || candidateId.toLowerCase() === 'nontransferable') return false;
  const candidateName = mainStyleCandidateDisplayName(row);
  if (!candidateName) return false;
  if (candidateName.toLowerCase() === 'party') return false;
  const party = String(row['Party_Name'] || '').trim().toLowerCase();
  if (party === 'party') return false;
  return true;
}

/** @param {ResultRow} [row] */
function mainStyleCandidateDisplayName(row = {}) {
  return String(
    row['candidateName']
    || `${row['Firstname'] || ''} ${row['Surname'] || ''}`.trim()
    || ''
  )
    .replace(/[�]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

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

function ensureElectionAnimationRuntime() {
  // The classic viewer scripts write their numbers with the site's shared formatter
  // (packages/core/src/format.js), which they cannot import.
  globalThis.civgraphFormat ??= Object.freeze({ siteNumber });
  // Their colours too: the colours registry's `viewer` palette and the parties registry's `viewer`
  // table (data/registries/), which they cannot import either.
  globalThis.civgraphViewerColours ??= VIEWER_COLOURS;
  // And their state machines (packages/map/stv-viewer/state-machines.mjs).
  globalThis.civgraphViewerMachines ??= VIEWER_MACHINES;
  if (typeof window.$?.preloadElectionData === 'function' && typeof window.animateStages === 'function') {
    return Promise.resolve();
  }
  if (!electionAnimationRuntimePromise) {
    // Each URL carries a hash of the file's bytes, injected at build time as
    // __VIEWER_ASSET_VERSIONS__ (build-test2-app.mjs). These paths are served immutable for a
    // year, so a fixed token pinned the edge to old copies: stages2.js?v=2 was still served
    // hours after a deploy changed it, and the unversioned files for weeks.
    /** @param {string} assetPath */
    const versioned = (assetPath) => `${assetPath}?v=${__VIEWER_ASSET_VERSIONS__[assetPath]}`;
    const scripts = [
      versioned('/app/js/jquery-shim.js'),
      versioned('/app/election-viewer-package/js/stages2.js'),
      versioned('/app/election-viewer-package/js/animation_preview.js'),
      versioned('/app/election-viewer-package/js/animation_preview_manager.js'),
      versioned('/app/election-viewer-package/js/election_viewer.js')
    ];
    electionAnimationRuntimePromise = scripts.reduce(
      (promise, src) => promise.then(() => loadScriptOnce(src)),
      Promise.resolve()
    );
  }
  return electionAnimationRuntimePromise;
}

/**
 * @param {string} src
 * @returns {Promise<void>}
 */
function loadScriptOnce(src) {
  const existing = [.../** @type {NodeListOf<HTMLScriptElement>} */ (document.querySelectorAll('script[data-test2-runtime-src]'))]
    .find((script) => script.dataset['test2RuntimeSrc'] === src);
  if (existing) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.dataset['test2RuntimeSrc'] = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(src));
    document.head.appendChild(script);
  });
}

/** @returns {Promise<void>} */
function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/** @param {unknown} value */
function normalizeName(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/['\u2018\u2019`]/g, '')
    .replace(/[-_/.,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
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

/**
 * @param {unknown} transfer
 * @param {{ negativeAbs?: unknown, positive?: unknown } | number | string | null | undefined} denominator
 */
function formatTransferShare(transfer, denominator) {
  const transferValue = finiteNumber(transfer);
  if (transferValue === null || Math.abs(transferValue) <= 0.0001) return '-';
  const denominatorValue = denominator && typeof denominator === 'object'
    ? (transferValue < 0 ? finiteNumber(denominator.negativeAbs) : finiteNumber(denominator.positive))
    : finiteNumber(denominator);
  if (denominatorValue === null || denominatorValue <= 0) return '-';
  return formatMainPercentDelta((transferValue / denominatorValue) * 100);
}

/** @param {unknown} value */
function formatNumber(value) {
  if (value === null || value === undefined || value === '') return '';
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString() : String(value);
}

/** @param {unknown} value */
function formatPercent(value) {
  if (value === null || value === undefined || value === '') return '';
  const number = Number(value);
  return Number.isFinite(number) ? `${number.toFixed(2).replace(/\.00$/, '')}%` : String(value);
}

/** @param {unknown} value */
function formatSigned(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  return `${number > 0 ? '+' : ''}${number.toLocaleString()}`;
}

/** @param {unknown} value */
function formatSignedPercent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  return `${number > 0 ? '+' : ''}${number.toFixed(2).replace(/\.00$/, '')}%`;
}

/**
 * The party-control line under a constituency's party table: a hold or a gain when the party
 * with most seats is known now and last time; nothing otherwise (review A11: it always said
 * "No change in party control").
 * @param {Array<{ key?: string, party?: string, seats?: number }>} currentRows
 * @param {Array<{ key?: string, party?: string, seats?: number }> | null} previousRows
 */
function partyControlNoteRow(currentRows, previousRows) {
  if (!previousRows) return '';
  const change = partyControlChange(seatLeader(currentRows), seatLeader(previousRows));
  if (!change) return '';
  const text = change.kind === 'hold' ? `${change.party} hold` : `${change.party} gain from ${change.from}`;
  return `<tr class="election-table-note-row"><td class="election-rank-col">-</td><td></td><td colspan="5"><strong>${escapeHtml(text)}</strong></td></tr>`;
}

/** @param {{ seats: number, named: number, missing: number }} shortfall */
function seatShortfallText(shortfall) {
  return `Winners not recorded for ${shortfall.missing} of ${shortfall.seats} seats`;
}

/**
 * The ballot labels a party row's candidates stood under, where they differ from the party's
 * name (owner, O3: "as printed" beside the merged party).
 * @param {string[] | undefined} labels
 */
function labelsAsPrintedHtml(labels) {
  if (!labels?.length) return '';
  return ` <span class="election-label-as-printed" title="As printed">(${escapeHtml(labels.join('; '))})</span>`;
}

/** @param {unknown} value */
function formatFixedPercent(value) {
  const number = Number(value);
  return Number.isFinite(number) ? `${number.toFixed(2)}%` : '';
}

/** @param {unknown} value */
function formatMainDelta(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  const className = number > 0 ? 'election-delta election-delta--pos' : number < 0 ? 'election-delta election-delta--neg' : 'election-delta';
  return `<span class="${className}">${number > 0 ? '+' : ''}${siteNumber(number)}</span>`;
}

// Share changes carry `election-delta--share` so the pane can colour them alone: a table where
// every count change is also green or red says nothing about which change matters.
/** @param {unknown} value */
function formatMainPercentDelta(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  const className = number > 0 ? 'election-delta election-delta--share election-delta--pos' : number < 0 ? 'election-delta election-delta--share election-delta--neg' : 'election-delta election-delta--share';
  return `<span class="${className}">${number > 0 ? '+' : ''}${number.toFixed(2)}%</span>`;
}

// A change since the previous comparable election, for the second line of a value's cell.
// `kind` keeps each table's existing form: 'count' (+1,234), 'percent' (+2.10%) or 'points'
// (+2.10). The sign is a real minus, and the classes are the ones the separate +/- columns
// carried, so share changes keep their green and red and count changes stay muted.
/**
 * @param {unknown} value
 * @param {string} [kind]
 */
function formatChange(value, kind = 'count') {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  const share = kind !== 'count';
  const direction = number > 0 ? ' election-delta--pos' : number < 0 ? ' election-delta--neg' : '';
  const magnitude = Math.abs(number);
  const digits = kind === 'count' ? siteNumber(magnitude) : magnitude.toFixed(2);
  const text = `${number > 0 ? '+' : number < 0 ? '−' : ''}${digits}${kind === 'percent' ? '%' : ''}`;
  return `<span class="election-delta${share ? ' election-delta--share' : ''}${direction}">${text}</span>`;
}

/**
 * A value with its change beneath it, in one cell: the change used to be a column of its own
 * beside every value, which doubled the width of the party tables.
 *
 * `change` is a number, `null` or `false`. A number is shown as a signed change (`kind` as in
 * formatChange). `null` (or undefined) means there is NO previous comparable result -- a
 * series' first election, or a party or area that did not contest the previous one -- and
 * shows an en dash, never a change equal to the value. `false` means the row has no change to
 * show at all (a total, or a summary line with nothing to compare), so the cell holds only
 * the value.
 *
 * The change is announced as "change +2" (or "no previous result"), so a screen reader does
 * not run the two figures together; sorting reads the value alone (.election-cell-value).
 * @param {string | number} valueHtml
 * @param {unknown} change
 * @param {string} [kind]
 */
function valueWithChange(valueHtml, change, kind = 'count') {
  if (change === false) return valueHtml;
  const hasChange = change !== null && change !== undefined && Number.isFinite(Number(change));
  const changeHtml = hasChange
    ? `<span class="visually-hidden">change </span>${formatChange(change, kind)}`
    : '<span class="visually-hidden">no previous result</span><span class="election-delta election-delta--none" aria-hidden="true">–</span>';
  return `<span class="election-cell-stack"><span class="election-cell-value">${valueHtml}</span>`
    + `<span class="election-cell-change">${changeHtml}</span></span>`;
}

// Plain numbers in the # column. The ordinal suffix (1st, 2nd, 3rd) cost width in the
// narrowest column of every table and told the reader nothing the column heading does not.
/** @param {unknown} index */
function rankLabel(index) {
  return String(Number(index) + 1);
}

/** @param {unknown} name */
function shortElectionBody(name) {
  const value = String(name || '');
  const map = new Map([
    ['Dáil Éireann', 'Dáil'],
    ['DÃ¡il Ã‰ireann', 'Dáil'],
    ['House of Commons of the United Kingdom', 'Westminster'],
    ['Northern Ireland Assembly', 'Assembly'],
    ['Northern Ireland Constitutional Convention', 'Convention'],
    ['Northern Ireland Forum for Political Dialogue', 'Forum'],
    ['European Parliament (Ireland)', 'European (Republic of Ireland)'],
    ['European Parliament', 'European'],
    ['President of Ireland', 'President'],
    ['Referendum (Ireland)', 'Referendum']
  ]);
  return map.get(value) || value;
}

/** @param {unknown} value */
function formatElectionDate(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(value || '');
  return formatDisplayDate(match[0]);
}

/** @param {Partial<ElectionEntry>} [entry] */
function electionTrendFamily(entry = {}) {
  const body = normalizeName(entry.body || entry.displayTitle || '');
  const group = normalizeName(entry.bodyGroup || '');
  const provider = normalizeName(entry.displayProvider || '');
  if (group === 'local-government' || /local government|local election/.test(body) || /local government/.test(provider)) return 'local elections';
  if (/house of commons|westminster|uk parliament/.test(body)) return 'UK general elections in Northern Ireland';
  if (/dail|dail eireann|dáil|irish general/.test(body)) return 'Irish general elections';
  if (/assembly|forum|constitutional convention|parliament of northern ireland/.test(body)) return 'devolved elections';
  if (/european/.test(body) && (/ireland|republic/.test(body) || /republic/.test(provider))) return 'European elections in the Republic of Ireland';
  if (/european/.test(body)) return 'European elections in Northern Ireland';
  if (/president/.test(body)) return 'Irish presidential elections';
  return group || body || 'elections';
}

/** @param {Partial<ElectionEntry>} [entry] */
function electionTrendJurisdiction(entry = {}) {
  const body = normalizeName(entry.body || entry.displayTitle || '');
  const group = normalizeName(entry.bodyGroup || '');
  const provider = normalizeName(`${entry.displayProvider || ''} ${entry['provider'] || ''} ${entry.region || ''} ${entry.jurisdiction || ''}`);
  const haystack = `${body} ${group} ${provider}`;
  const constituencyNames = (Array.isArray(entry.constituencies) ? entry.constituencies : [])
    .map((value) => normalizeName(value))
    .filter(Boolean);

  if (/northern ireland/.test(haystack)) return 'Northern Ireland';
  if (/house of commons|westminster|uk parliament|assembly|forum|constitutional convention|parliament of northern ireland/.test(haystack)) {
    return 'Northern Ireland';
  }
  if (constituencyNames.length && constituencyNames.every((value) => value === 'northern ireland')) return 'Northern Ireland';

  if (/republic of ireland|irish general|dail|dail eireann|dÃ¡il|president of ireland|irish presidential/.test(haystack)) {
    return 'Republic of Ireland';
  }
  if (/european/.test(body)) {
    if (/northern ireland/.test(haystack)) return 'Northern Ireland';
    if (/\bireland\b/.test(body) || /republic/.test(haystack) || /ireland national/.test(haystack)) return 'Republic of Ireland';
    return 'Northern Ireland';
  }
  if (group === 'local-government' || /local election|local government/.test(haystack)) {
    if (/local government districts|districts|northern/.test(haystack)) return 'Northern Ireland';
    if (/local authorities|republic/.test(haystack)) return 'Republic of Ireland';
  }
  if (/referendum/.test(body) && /ireland/.test(haystack)) return 'Republic of Ireland';
  return null;
}

/**
 * @param {StvCandidate[]} [candidates]
 * @param {unknown[]} [countNumbers]
 */
function inferCountEvents(candidates = [], countNumbers = []) {
  const events = [];
  for (const count of countNumbers) {
    const elected = [];
    const excluded = [];
    for (const candidate of candidates) {
      const row = (candidate.counts || []).find((item) => Number(item['count']) === Number(count));
      const status = normalizeName(row?.['status'] || '');
      if (/not elected/.test(status)) continue;
      if (/elected|quota/.test(status) && Number(candidate.electedAt) === Number(count)) elected.push(candidate['name']);
      if (/excluded|eliminated/.test(status) && Number(candidate.excludedAt) === Number(count)) excluded.push(candidate['name']);
    }
    const labels = [];
    if (elected.length) labels.push(`${elected.length === 1 ? elected[0] : `${elected.length} candidates`} elected`);
    if (excluded.length) labels.push(`${excluded.length === 1 ? excluded[0] : `${excluded.length} candidates`} excluded`);
    if (labels.length) events.push({ count: Number(count), label: labels.join('; ') });
  }
  return events;
}

/**
 * @param {ElectionResult} [result]
 * @param {StvCandidate[]} [candidates]
 * @param {unknown[]} [countNumbers]
 */
function inferCountTransferOutEvents(result = {}, candidates = [], countNumbers = []) {
  const events = [];
  const normalizedCounts = normalizedCountSequence(countNumbers);
  for (const count of normalizedCounts) {
    if (Number(count) <= 1) continue;
    const elected = [];
    const excluded = [];
    for (const candidate of candidates || []) {
      const counts = new Map((candidate.counts || []).map((row) => [Number(row['count']), row]));
      const row = terminalTransferOutDisplayRow(candidate, count, counts, result, normalizedCounts, counts.get(Number(count)));
      const transfer = finiteNumber(row?.['transfers']);
      if (transfer === null || transfer >= -0.01) continue;
      const surname = candidateEventSurname(candidate['name']);
      if (!surname) continue;
      if (classifyTransferOutEvent(candidate, row, result, count, normalizedCounts) === 'elected') elected.push(surname);
      else excluded.push(surname);
    }
    // Whose votes the stage passes on (owner, 28 Nov 2026): "Exclusion of Smyth, Jones" (everyone
    // excluded together in one header) or "Transfer of Long's surplus" -- a surplus is passed on by
    // a candidate already elected, at the stage they reached the quota or earlier.
    const label = transferOutLabel({ surpluses: uniqueNames(elected), exclusions: uniqueNames(excluded) });
    if (label) events.push({ count: Number(count), label });
  }
  return events;
}

/**
 * @param {StvCandidate} [candidate]
 * @param {ResultRow | null} [row]
 * @param {ElectionResult} [result]
 * @param {unknown} [count]
 * @param {unknown[]} [countNumbers]
 */
function classifyTransferOutEvent(candidate = {}, row = {}, result = {}, count, countNumbers = []) {
  const status = normalizeName(row?.['status'] || candidate['status'] || '');
  if (status.includes('excluded') || status.includes('eliminated')) return 'excluded';
  if (status.includes('elected') || status.includes('surplus') || status.includes('quota')) return 'elected';
  const total = finiteNumber(row?.['total'] ?? row?.['firstPrefs']);
  if (total !== null && total <= 0.01) return 'excluded';
  const quota = finiteNumber(result.quota ?? result['Quota'] ?? result.countInfo?.['Quota'] ?? candidate.quota);
  if (quota !== null && quota > 0 && total !== null && Math.abs(total - quota) <= 0.01) return 'elected';
  const previousCount = previousSourceCount(countNumbers, Number(count));
  if (Number(candidate.excludedAt || 0) === previousCount || Number(candidate.excludedAt || 0) === Number(count)) return 'excluded';
  if (Number(candidate.electedAt || 0) === previousCount || Number(candidate.electedAt || 0) === Number(count)) return 'elected';
  return 'excluded';
}

/** @param {unknown} [name] */
function candidateEventSurname(name = '') {
  const tokens = String(name || '')
    .replace(/\([^)]*\)/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!tokens.length) return '';
  const last = tokens[tokens.length - 1];
  const previous = tokens[tokens.length - 2] || '';
  if (/^(o|ó|ua|mac|mc|nic|ní)$/i.test(previous)) return `${previous} ${last}`;
  return last;
}

/** The names once each, in order. @param {string[]} [names] @returns {string[]} */
function uniqueNames(names = []) {
  const seen = new Set();
  return names.filter((name) => {
    const key = normalizeName(name);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** @param {BundleResult} [result] */
function recallTriggered(result = {}) {
  const petition = result.recallPetition || {};
  if (typeof petition.triggered === 'boolean') return petition.triggered;
  const signed = Number(petition.signed ?? petition.signatures ?? result.leadingVotes);
  const threshold = Number(petition.threshold ?? petition.required);
  return Number.isFinite(signed) && Number.isFinite(threshold) ? signed >= threshold : false;
}

/** @param {unknown} value */
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => /** @type {string} */ (/** @type {Record<string, string>} */ ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]));
}
