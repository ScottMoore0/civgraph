import { compositeChildIds } from './map-relations.mjs';
import { catalogueV2Requested } from './data-service.js';
import { readStored, writeStored } from './storage-keys.mjs';
import { formatDisplayDate } from '../../core/src/date-format.mjs';
import { genderLabel } from '../../core/src/format.js';
import { creditLine, derivedFromLines } from '../../core/src/credits.mjs';
/**
 * NI Boundaries - UI Controller
 * Handles split-pane layout, search, filtering, map catalogue, and UI interactions
 */

import dataService, { resolveMapDownloadUrl } from './data-service.js';
import featureLoader from './feature-loader.js';
import { formatElectionDate, shortBodyName, renderElectionConstituencyFeatureLink } from './election-utils.js';
import { chronologicalColumnKind, columnSortActions, columnValueLabel, columnValueMatches, compareColumnValues } from './table-column-menu.mjs';
import { cdnUrl } from './cdn-url.js';
import { catalogueNextRequested, initialCatalogueRoute } from './catalogue/flag.js';
import { installSplit } from './catalogue/split.js';
import { ownDescription } from './catalogue/row-model.mjs';
import { labelFieldsForDetails } from './renderer/labels.js';
import { CATALOGUE_HISTORY_ENTRY, CATALOGUE_VIEW, ENTITY_PLACEHOLDER, MOBILE_CATALOGUE, SPLIT_ALLOWED, SPLIT_LAYOUT } from './ui-state-machines.mjs';
import { createFlag, createState, setHidden } from './state-helpers.mjs';
import { partyFullName, partyLabelHtml } from '../../core/src/party-names.mjs';
import { BODY_GROUP_ORDER, hasNumber, shortElectionLabels, yearRange } from './entity-detail-data.mjs';
import { countNoun, siteNumber } from '../../core/src/format.js';
import { pageType, recordPagePath } from '../../ui/src/page-types.mjs';
import { createTableFlow, takeProxyAnchor } from '../../ui/src/columns.mjs';
import { icon as catalogueIcon } from './catalogue/icons.js';
import { BODY_COLOURS, MAP_COLOURS } from './views/colours.mjs';
/** @typedef {import('./ui-controller-types.d.ts').UiCallbacks} UiCallbacks */
/** @typedef {import('./ui-controller-types.d.ts').MapFeature} MapFeature */
/** @typedef {import('./ui-controller-types.d.ts').CatalogueHistoryEntry} CatalogueHistoryEntry */
/** @typedef {import('./data-service.js').CatalogueMap} CatalogueMap */
/** @typedef {import('./data-service.js').Book} Book */
/** @typedef {import('./data-service.js').BooksDocument} BooksDocument */
/** @typedef {import('./catalogue/catalogue-types.d.ts').CatalogueSearchRecord} CatalogueSearchRecord */
/** @typedef {import('./catalogue/catalogue-types.d.ts').SourceDownload} SourceDownload */
/** @typedef {import('geojson').Geometry} Geometry */
/** @typedef {import('./ui-controller-types.d.ts').MapRecord} MapRecord */
/** @typedef {import('./ui-controller-types.d.ts').DetailFeature} DetailFeature */
/** @typedef {import('./ui-controller-types.d.ts').FeatureDetailEntry} FeatureDetailEntry */
/** @typedef {import('./ui-controller-types.d.ts').HtmlRoot} HtmlRoot */
/** @typedef {import('./ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('./ui-controller-types.d.ts').ViewButton} ViewButton */
/** @typedef {import('./ui-controller-types.d.ts').ViewTarget} ViewTarget */
/** @typedef {import('./ui-controller-types.d.ts').FeatureSearchResult} FeatureSearchResult */
/** @typedef {import('./ui-controller-types.d.ts').HtmlElementRoot} HtmlElementRoot */
/** @typedef {import('./ui-controller-types.d.ts').MapListOptions} MapListOptions */
/** @typedef {import('./ui-controller-types.d.ts').DetailViewState} DetailViewState */
/** @typedef {import('./ui-controller-types.d.ts').FeatureThumbnailManifest} FeatureThumbnailManifest */
/** @typedef {import('./ui-controller-types.d.ts').BrowseItem} BrowseItem */
/** @typedef {import('./ui-controller-types.d.ts').LegacyClass} LegacyClass */
/** @typedef {import('./ui-controller-types.d.ts').C1Record} C1Record */
/** @typedef {import('./ui-controller-types.d.ts').C1StackedSection} C1StackedSection */
/** @typedef {import('./ui-controller-types.d.ts').C1ExplicitGridSection} C1ExplicitGridSection */
/** @typedef {import('./ui-controller-types.d.ts').ClassMapEntry} ClassMapEntry */
/** @typedef {import('./ui-controller-types.d.ts').CardOptions} CardOptions */
/** @typedef {import('./ui-controller-types.d.ts').ChronologicalGridItem} ChronologicalGridItem */
/** @typedef {import('./ui-controller-types.d.ts').ElectionCatalogueCard} ElectionCatalogueCard */
/** @typedef {import('./ui-controller-types.d.ts').FlatCard} FlatCard */
/** @typedef {import('./ui-controller-types.d.ts').FlatTocMerge} FlatTocMerge */
/** @typedef {import('./ui-controller-types.d.ts').FlatTocGroup} FlatTocGroup */
/** @typedef {import('./ui-controller-types.d.ts').MapsV2Document} MapsV2Document */
/** @typedef {import('./ui-controller-types.d.ts').MapsV2Entry} MapsV2Entry */
/** @typedef {import('./ui-controller-types.d.ts').DownloadDropdown} DownloadDropdown */
/** @typedef {import('./ui-controller-types.d.ts').MapVariantView} MapVariantView */
/** @typedef {import('./ui-controller-types.d.ts').InfoFeature} InfoFeature */
/** @typedef {import('./ui-controller-types.d.ts').FeatureStatisticView} FeatureStatisticView */
/** @typedef {import('./ui-controller-types.d.ts').EntityRow} EntityRow */
/** @typedef {import('./ui-controller-types.d.ts').EntityColumn} EntityColumn */
/** @typedef {import('./ui-controller-types.d.ts').EntityColumns} EntityColumns */
/** @typedef {import('./ui-controller-types.d.ts').EntityHeaderCell} EntityHeaderCell */
/** @typedef {import('./ui-controller-types.d.ts').EntityTableSpec} EntityTableSpec */
/** @typedef {import('./ui-controller-types.d.ts').EntityTablePersist} EntityTablePersist */
/** @typedef {import('./ui-controller-types.d.ts').EntityDetail} EntityDetail */
/** @typedef {import('./ui-controller-types.d.ts').EntityPersonRef} EntityPersonRef */
/** @typedef {import('./ui-controller-types.d.ts').EntityPlaceholderInfo} EntityPlaceholderInfo */
/** @typedef {import('./ui-controller-types.d.ts').TableRow} TableRow */
/** @typedef {import('./ui-controller-types.d.ts').TablesState} TablesState */
/** @typedef {import('./ui-controller-types.d.ts').BuildManifest} BuildManifest */
/** @typedef {import('./ui-controller-types.d.ts').NominatimPlace} NominatimPlace */
/** @typedef {import('./ui-controller-types.d.ts').SearchIndexItem} SearchIndexItem */
/** @typedef {import('./ui-controller-types.d.ts').IntersectionItem} IntersectionItem */
/** @typedef {import('./ui-controller-types.d.ts').ExploreHistoryEntry} ExploreHistoryEntry */
/** @typedef {import('./globals.d.ts').FuseResult<SearchIndexItem>} SearchIndexResult */

// Derived kinds, not state (architecture rule R7): each is worked out from data where it is read.
/** @typedef {import('./table-column-menu.mjs').TableColumnKind} ColumnKind how a table column sorts: inferColumnKind's answer, an entity table column's `kind` (defined once, in table-column-menu.mjs) */
/** @typedef {'candidate' | 'party' | 'constituency' | 'dea' | 'lgd'} EntityKind the kind of record an entity page shows (an entry's `kind`) */
/** @typedef {'election-decade' | 'map-card' | 'books'} CatalogueTargetKind what a deferred catalogue anchor stands for (data-catalogue-target-kind) */

/**
 * Lucide icons used by the catalogue: the section bar, the headings inside the contents box,
 * and the Books categories, which previously relied on emoji from data/database/books.json.
 * Inline paths keep this a zero-dependency module; each string is the icon's Lucide markup.
 */
/** @type {Record<string, string>} */
const LUCIDE_ICON_PATHS = {
    vote: '<path d="m9 12 2 2 4-4"/><path d="M5 7c0-1.1.9-2 2-2h10a2 2 0 0 1 2 2v12H5V7Z"/><path d="M22 19H2"/>',
    map: '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/><path d="M15 5.764v15"/><path d="M9 3.236v15"/>',
    'book-open': '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
    table: '<path d="M12 3v18"/><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>',
    'clipboard-list': '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
    landmark: '<path d="M10 18v-7"/><path d="M11.12 2.198a2 2 0 0 1 1.76.006l7.866 3.847c.476.233.31.949-.22.949H3.474c-.53 0-.695-.716-.22-.949z"/><path d="M14 18v-7"/><path d="M18 18v-7"/><path d="M3 22h18"/><path d="M6 18v-7"/>',
    'chart-column': '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    scale: '<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
    library: '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>'
};

/** Book category id -> Lucide icon name. Anything unlisted gets an open book. */
/** @type {Record<string, string>} */
const BOOK_CATEGORY_ICONS = {
    'boundary-reports': 'clipboard-list',
    'parliamentary-debates': 'landmark',
    'election-results': 'vote',
    'census-reports': 'chart-column',
    legislation: 'scale',
    other: 'library'
};

/** @param {string} name @param {string} [className] */
function lucideIcon(name, className = 'catalogue-flat__section-icon') {
    const paths = LUCIDE_ICON_PATHS[name] || LUCIDE_ICON_PATHS['book-open'];
    return `<svg aria-hidden="true" class="${className}" data-icon="lucide" data-icon-name="${name}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24">${paths}</svg>`;
}

/** @param {{ id?: string } | null | undefined} category */
function bookCategoryIcon(category) {
    // No category (or none with an id) finds no icon: the open book.
    return lucideIcon(BOOK_CATEGORY_ICONS[/** @type {string} */ (category?.id)] || 'book-open');
}

class UIController {
    // The pane's state fields keep their names; each write goes through its machine or choice
    // (packages/map/src/ui-state-machines.mjs): MA-07 the split layout, MA-08 the catalogue view, MA-09 the
    // phone's catalogue flags. A value outside the set throws.
    /** @returns {string} */
    // The constructor sets both through these setters before anything reads them.
    get currentStateId() { return /** @type {string} */ (this._splitLayout); }
    /** @param {string} value */
    set currentStateId(value) { this._splitLayout = SPLIT_LAYOUT.check(value); }
    /** @returns {string} */
    get catalogueView() { return /** @type {string} */ (this._catalogueViewValue); }
    /** @param {string} value */
    set catalogueView(value) { this._catalogueViewValue = CATALOGUE_VIEW.check(value); }
    get _mobileCatalogueExpanded() { return this.mobileCatalogueExpandedFlag.on; }
    set _mobileCatalogueExpanded(value) { this.mobileCatalogueExpandedFlag.set(value); }
    get _flatRenderScheduled() { return this.flatRenderScheduledFlag.on; }
    set _flatRenderScheduled(value) { this.flatRenderScheduledFlag.set(value); }

    constructor() {
        // The page's lifetime (R8): the listeners the controller puts on document and on its
        // view containers pass this signal, and dispose() takes them away.
        this.lifecycle = new AbortController();
        this.splitStates = [
            { id: 'info-full', label: 'Info only', mobileLabel: 'Info' },
            { id: 'info-75', label: 'Info focus' },
            { id: 'balanced', label: 'Split 50/50' },
            { id: 'map-75', label: 'Map focus' },
            { id: 'map-full', label: 'Map only', mobileLabel: 'Map' }
        ];
        this.currentStateId = 'balanced';
        // Read through storage-keys.mjs rather than naming the raw key, so the
        // ni-boundaries -> civgraph migration happens on first read (T3-02 #110).
        this.storageKey = 'split-preference.v2';
        this.isMobile = false;
        this.focusedCardIndex = -1;
        this._savedSliderValues = new Map();

        // When true, all maps show directly without 'Show X more maps' button
        this.showAllMaps = false;
        // Townland feature indexes by map, made on the first townland search (_loadTownlandFeatureIndex).
        /** @type {Map<string, Array<{ name: string, bbox: number[], chunk: unknown }> | null> | undefined} */
        this._townlandIndexCache = undefined;
        // The Explore tab's history: made when the tab is first opened (initializeExplore).
        /** @type {ExploreHistoryEntry[]} */
        this.exploreHistory = /** @type {ExploreHistoryEntry[]} */ (/** @type {unknown} */ (undefined));
        /** @type {number} */
        this.exploreHistoryIndex = /** @type {number} */ (/** @type {unknown} */ (undefined));
        // The Tables tab's state: made when the tab is set up (setupTablesTab).
        /** @type {TablesState} */
        this.tablesState = /** @type {TablesState} */ (/** @type {unknown} */ (undefined));
        // The authors filter's choices: made when its list is drawn (populateAuthorsFilter).
        /** @type {Set<string>} */
        this.selectedAuthors = /** @type {Set<string>} */ (/** @type {unknown} */ (undefined));
        // The legacy grouped list (renderMapList) reads these as the map app's; nothing sets them
        // on the controller, so they stay empty and the list shows every book.
        /** @type {string | undefined} */
        this.searchQuery = undefined;
        /** @type {string | undefined} */
        this.currentCategory = undefined;

        // Callbacks (set by App.js): packages/map/src/app/ui-wiring.js sets each before init(), so each is
        // declared as set (null until then); the two nothing sets stay nullable.
        /** @type {UiCallbacks['onSplitChange']} */ this.onSplitChange = /** @type {never} */ (null);
        /** @type {UiCallbacks['onMapLoad']} */ this.onMapLoad = /** @type {never} */ (null);
        /** @type {UiCallbacks['onMapUnload']} */ this.onMapUnload = /** @type {never} */ (null);
        /** @type {UiCallbacks['onMapToggle']} */ this.onMapToggle = /** @type {never} */ (null);
        /** @type {UiCallbacks['onCheckMapLoaded']} */ this.onCheckMapLoaded = /** @type {never} */ (null);
        /** @type {UiCallbacks['onCheckMapVisible']} */ this.onCheckMapVisible = /** @type {never} */ (null);
        /** @type {UiCallbacks['onLoadSingleFeature']} */ this.onLoadSingleFeature = /** @type {never} */ (null);
        /** @type {UiCallbacks['onHideMap']} */ this.onHideMap = /** @type {never} */ (null);
        /** @type {((...args: never[]) => unknown) | null} nothing sets it today */
        this.onVisibilityToggle = null;
        /** @type {UiCallbacks['onCategoryChange']} */ this.onCategoryChange = /** @type {never} */ (null);
        /** @type {UiCallbacks['onProviderCategoryChange']} */ this.onProviderCategoryChange = /** @type {never} */ (null);
        /** @type {UiCallbacks['onExpandToFullMap']} */ this.onExpandToFullMap = /** @type {never} */ (null);
        /** @type {UiCallbacks['onPartialFeatureToggle']} */ this.onPartialFeatureToggle = /** @type {never} */ (null);
        /** @type {UiCallbacks['onPartialFeatureUnload']} */ this.onPartialFeatureUnload = /** @type {never} */ (null);
        /** @type {UiCallbacks['onCheckFeatureLoaded']} */ this.onCheckFeatureLoaded = /** @type {never} */ (null);
        /** @type {UiCallbacks['onCheckFeatureVisible']} */ this.onCheckFeatureVisible = /** @type {never} */ (null);
        /** @type {UiCallbacks['onFeatureLoad']} */ this.onFeatureLoad = /** @type {never} */ (null);
        /** @type {UiCallbacks['onSearch']} */ this.onSearch = /** @type {never} */ (null);
        /** @type {((...args: never[]) => unknown) | null} nothing sets it today */
        this.onMapDetailClick = null;
        /** @type {UiCallbacks['onOpenElectionEntityDetail']} */ this.onOpenElectionEntityDetail = /** @type {never} */ (null);
        /** @type {UiCallbacks['onElectionEntityElectionOpen']} */ this.onElectionEntityElectionOpen = /** @type {never} */ (null);
        /** @type {UiCallbacks['onOpenElectionConstituencyFeature']} */ this.onOpenElectionConstituencyFeature = /** @type {never} */ (null);
        /** @type {UiCallbacks['onBuildElectionCatalogueCards']} */ this.onBuildElectionCatalogueCards = /** @type {never} */ (null);
        /** @type {UiCallbacks['onLoadElection']} */ this.onLoadElection = /** @type {never} */ (null);
        /** @type {UiCallbacks['onUnloadElection']} */ this.onUnloadElection = /** @type {never} */ (null);
        /** @type {UiCallbacks['onCheckElectionLoaded']} */ this.onCheckElectionLoaded = /** @type {never} */ (null);
        /** @type {UiCallbacks['onSetupElectionTableControls']} */ this.onSetupElectionTableControls = /** @type {never} */ (null);
        /** @type {UiCallbacks['onCheckMapSettled']} */ this.onCheckMapSettled = /** @type {never} */ (null);
        /** @type {UiCallbacks['onAuthorFilter']} */ this.onAuthorFilter = /** @type {never} */ (null);
        /** @type {UiCallbacks['onShowOnMap']} */ this.onShowOnMap = /** @type {never} */ (null);
        /** @type {UiCallbacks['onReorderLayers']} */ this.onReorderLayers = /** @type {never} */ (null);
        /** @type {UiCallbacks['onDownloadFgb']} */ this.onDownloadFgb = /** @type {never} */ (null);
        /** @type {UiCallbacks['onExportMapImage']} */ this.onExportMapImage = /** @type {never} */ (null);
        /** @type {UiCallbacks['onAddressSelect']} */ this.onAddressSelect = /** @type {never} */ (null);
        /** @type {UiCallbacks['onRemoveAddressMarker']} */ this.onRemoveAddressMarker = /** @type {never} */ (null);
        /** @type {UiCallbacks['onCheckIntersection']} */ this.onCheckIntersection = /** @type {never} */ (null);
        /** @type {UiCallbacks['onGetLoadedFeatures']} */ this.onGetLoadedFeatures = /** @type {never} */ (null);
        /** @type {UiCallbacks['onZoomToBbox']} */ this.onZoomToBbox = /** @type {never} */ (null);
        /** @type {UiCallbacks['onHighlightFeature']} */ this.onHighlightFeature = /** @type {never} */ (null);
        // Set by the app too (ui-wiring.js, layers.js): the books list, whether a phone's catalogue lists
        // elections, and the steps the map app's history offers (null until then).
        /** @type {BooksDocument | null} */
        this.booksData = null;
        /** @type {boolean | undefined} */
        this.includeMobileElectionCatalogue = undefined;
        /** @type {(() => { entries: Array<{ label: string }>, index: number } | null) | null} */
        this.getNavigationHistory = null;
        /** @type {((index: number) => void) | null} */
        this.goToNavigationEntry = null;
        this._searchAddressAbortController = null;
        /** The detail page shown now: aborted when another replaces it (_revealCatalogueDetailView). @type {AbortController | null} */
        this._detailViewAbort = null;

        // Catalogue navigation state
        /** @type {CatalogueHistoryEntry[]} */
        this.catalogueHistory = [];
        this.catalogueHistoryIndex = -1;
        this.catalogueView = 'list'; // 'list' or 'detail'
        /** The map whose row the catalogue returns to when a Details page closes. @type {string | null} */
        this._returnMapId = null;
        /** @type {MapListOptions} */
        this._lastMapListOptions = {};
        /** @type {Set<string>} */
        this._showPlaceholdersCards = new Set(); // card keys with "Show to be added" toggle active
        /** @type {Set<string>} */
        this._showByElectionCards = new Set(); // election decade cards with by-elections expanded
        /** @type {HTMLElement | null} */
        this._cataloguePane = null;
        /** @type {Map<string, EntityDetail>} */
        this._electionEntityDetailCache = new Map();
        // Per page: scroll and table state, so Back returns to the same place (M10).
        /** @type {Map<string, DetailViewState>} */
        this._detailViewStates = new Map();
        /** @type {string | null} */
        this._currentDetailViewKey = null;
        /** @type {{ bookId: string, format: string } | null} */
        this._catalogueBookView = null;
        /** @type {Map<string, string>} */
        this._bookMarkdownCache = new Map();
        /** @type {symbol | null} */
        this._flatRenderToken = null;
        this.flatRenderScheduledFlag = createFlag('flat catalogue render scheduled');
        /** @type {MapListOptions | null} */
        this._pendingFlatRenderOptions = null;
        /** @type {Array<(value: unknown) => void>} */
        this._flatRenderResolvers = [];
        /** @type {Set<string>} */
        this._flatTocTargetIds = new Set();
        this.singleSectionFlatCatalogue = false;
        /** @type {string | null} */
        this._flatActiveSectionKey = null;
        /** @type {Map<string, string>} */
        this._flatTargetToSection = new Map();
        this._flatSectionTargets = new Map();
        /** @type {Set<string> | null} */
        this._thumbnailIds = null;
        /** @type {Promise<unknown> | null} */
        this._thumbnailManifestPromise = null;
        /** @type {{ counts: Record<string, number>, [key: string]: unknown } | null} */
        this._featureCountManifest = null;
        /** @type {Promise<unknown> | null} */
        this._featureCountManifestPromise = null;
        /** @type {FeatureThumbnailManifest | null} */
        this._featureThumbnailManifest = null;
        /** @type {Promise<FeatureThumbnailManifest> | null} */
        this._featureThumbnailManifestPromise = null;
        /** @type {Map<string, Set<string>>} */
        this._featureThumbnailRenderedIdsByMap = new Map();
        /** @type {CatalogueSearchRecord[] | null} */
        this._catalogueSearchIndex = null;
        /** @type {Promise<CatalogueSearchRecord[]> | null} */
        this._catalogueSearchIndexPromise = null;
        /** @type {Map<string, Promise<BrowseItem[]>>} */
        this._catalogueSearchBrowseCache = new Map();
        this._catalogueSearchQuery = '';
        this._catalogueSearchToken = 0;
        /** @type {IntersectionObserver | null} */
        this._thumbnailObserver = null;
        this.mobileCatalogueExpandedFlag = createFlag('mobile catalogue expanded');
        // eager, deferred or released (MA-09).
        this.mobileCatalogue = createState(MOBILE_CATALOGUE);
        this._mobileInitialMapCardLimit = 24;
        this._mobileInitialElectionCardLimit = 2;
    }

    init() {
        this.mediaQuery = window.matchMedia('(max-width: 768px)');
        this.isMobile = this.mediaQuery.matches;
        this.mediaQuery.addEventListener('change', (e) => {
            this.isMobile = e.matches;
            if (!e.matches) {
                // Crossed from mobile ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ desktop: restore saved desktop preference
                // If no explicit desktop preference exists, default to balanced
                // so that both panes are visible
                try {
                    const pref = JSON.parse(readStored(this.storageKey) || '{}');
                    if (pref.desktop && this.getAllowedStates().some(s => s.id === pref.desktop)) {
                        this.currentStateId = pref.desktop;
                    } else {
                        this.currentStateId = 'balanced';
                    }
                } catch (err) {
                    this.currentStateId = 'balanced';
                }
            } else {
                // Crossed from desktop ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ mobile: default to map-full
                // unless a mobile preference was explicitly saved
                try {
                    const pref = JSON.parse(readStored(this.storageKey) || '{}');
                    if (pref.mobile && this.getAllowedStates().some(s => s.id === pref.mobile)) {
                        this.currentStateId = pref.mobile;
                    } else {
                        this.currentStateId = 'map-full';
                    }
                } catch (err) {
                    this.currentStateId = 'map-full';
                }
            }
            this.updateSplitState();
            // Ensure Leaflet map resizes
            setTimeout(() => {
                if (window.mapController?.map) {
                    window.mapController.map.invalidateSize();
                }
            }, 350);
        });
        this.loadPreference();
        this.setupSplitToggle();
        this.setupTabSwitching();
        this.setupCatalogueReturnTop();
        this.setupCatalogueNav();
        this.setupCatalogueViewToggle();
        this.setupMobileMenu();
        this.ensureThumbnailManifest().catch(() => {});
        this.ensureFeatureCountManifest().catch(() => {});
        return this;
    }

    // ============================================
    // Mobile Navbar Dropdown
    // ============================================

    setupMobileMenu() {
        const btn = document.getElementById('mobileMenuBtn');
        const menu = document.getElementById('mobileMenu');
        if (!btn || !menu) return;

        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = !menu.classList.contains('hidden');
            if (isOpen) {
                menu.classList.add('hidden');
                btn.setAttribute('aria-expanded', 'false');
            } else {
                menu.classList.remove('hidden');
                btn.setAttribute('aria-expanded', 'true');
            }
        });

        // Close when clicking outside
        document.addEventListener('click', (e) => {
            if (!menu.classList.contains('hidden') && !menu.contains(/** @type {Node | null} */ (e.target)) && !btn.contains(/** @type {Node | null} */ (e.target))) {
                menu.classList.add('hidden');
                btn.setAttribute('aria-expanded', 'false');
            }
        });

        // Wire mobile Support Us button to the existing support button
        const mobileSupportBtn = document.getElementById('mobileSupportBtn');
        const supportBtn = document.getElementById('supportBtn');
        if (mobileSupportBtn && supportBtn) {
            mobileSupportBtn.addEventListener('click', (e) => {
                e.preventDefault();
                supportBtn.click();
            });
        }
    }

    // ============================================
    // Catalogue Navigation & Detail View
    // ============================================

    setupCatalogueNav() {
        const backBtn = document.getElementById('catalogueBack');
        const forwardBtn = document.getElementById('catalogueForward');
        const historyBtn = document.getElementById('catalogueHistory');
        const homeBtn = document.getElementById('catalogueHome');

        if (backBtn) backBtn.addEventListener('click', () => this.catalogueGoBack());
        if (forwardBtn) forwardBtn.addEventListener('click', () => this.catalogueGoForward());
        if (historyBtn) historyBtn.addEventListener('click', () => this.showCatalogueHistory());
        if (homeBtn) {
            homeBtn.addEventListener('click', () => {
                if (this.isOnMainCataloguePage()) {
                    this.scrollCatalogueToTop();
                } else {
                    this.showCatalogueListView(true);
                }
            });
        }

        if (this.catalogueHistory.length === 0) {
            this._pushCatalogueHistoryEntry({ type: 'list' });
        }
        this.updateCatalogueNavButtons();

        // Event delegation for map name links in the catalogue
        const listView = document.getElementById('catalogueListView');
        if (listView) {
            listView.addEventListener('click', (e) => {
                // Handle class member name links
                // A click in the list lands on an element of it.
                const classMemberLink = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('.class-member__name-link'));
                if (classMemberLink) {
                    e.preventDefault();
                    const mapId = classMemberLink.dataset['detailMapId'];
                    if (mapId) this.showCatalogueDetailView(mapId);
                    return;
                }
                // Handle standalone map card name links
                const mapCardLink = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('.map-card__name-link'));
                if (mapCardLink) {
                    e.preventDefault();
                    const mapId = mapCardLink.dataset['detailMapId'];
                    if (mapId) this.showCatalogueDetailView(mapId);
                    return;
                }
            });
        }
    }

    /**
     * A map's name as the catalogue at /maps gives it (catalogue/index.js mapLabel: "Townlands,
     * All-island"), else its own record's ("Ireland", the old layer list's name under Townlands).
     * The classic pane has no rebuilt catalogue, so it keeps the record's name.
     * @param {{ id?: string, name?: string } | null | undefined} map
     * @returns {string}
     */
    catalogueMapName(map) {
        return (map?.id && this._catalogueNext?.mapLabel?.(map.id)) || map?.name || '';
    }

    /** @param {string} mapId @param {boolean} [addToHistory] */
    showCatalogueDetailView(mapId, addToHistory = true) {
        // A part of a map has no page of its own: its map's page opens (data-service.js detailPageId).
        mapId = dataService.detailPageId(mapId);
        const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(mapId));
        if (!map) {
            console.warn('[UIController] Map not found:', mapId);
            return;
        }

        // Add to history
        if (addToHistory) {
            this._pushCatalogueHistoryEntry({ type: 'detail', mapId });
        }
        // Back to the catalogue returns to this map's row (showCatalogueListView).
        this._returnMapId = map.id;

        this._rememberDetailViewState();
        this._currentDetailViewKey = null;
        this.catalogueView = 'detail';

        // Get DOM elements
        const nav = document.getElementById('catalogueNav');
        const listView = document.getElementById('catalogueListView');
        const detailView = document.getElementById('catalogueDetailView');

        if (!nav || !listView || !detailView) return;

        // Show nav, hide list, show detail
        listView.classList.add('hidden');
        detailView.classList.remove('hidden');

        // Update nav button states
        this.updateCatalogueNavButtons();

        // Render detail content
        const isLoaded = this.getMapIdsFromURL().includes(map.id);
        const nextCatalogue = catalogueNextRequested();
        // The names the catalogue at /maps gives the map (catalogue/index.js detailNames): its name,
        // the headings its row sits under, its colour and its parts' names, not the old layer list's
        // ("Ireland" under "Townlands": Phelim Birch's review, owner-approved 20 Nov 2026). The
        // classic pane, a map in no row, and a page drawn before the catalogue has loaded (it is
        // drawn again then) keep the map's own record.
        const names = nextCatalogue ? this._catalogueNext?.detailNames?.(map.id) || null : null;
        const title = names?.title || map.name;
        const color = names?.colour || map.style?.color || MAP_COLOURS.swatch;
        const formattedDate = this.formatMapDate(map.date, map) || '';

        // The classic pane's category; the catalogue at /maps has no categories (names.trail).
        const categories = nextCatalogue ? [] : dataService.getMapCategories() || [];
        const category = categories.find(c => c.id === map.category);
        const categoryName = category?.name || map.category || 'Unknown';

        // Build badges HTML
        let badgesHtml = '';
        const badges = [];
        if (map.featured && !nextCatalogue) badges.push('<span class="catalogue-detail__badge catalogue-detail__badge--featured">Featured</span>');
        // "Group" is the old layer list's word: the catalogue lists the map's parts.
        if (map.isGroup && !nextCatalogue) badges.push('<span class="catalogue-detail__badge catalogue-detail__badge--group">Group</span>');
        if (map.hidden) badges.push('<span class="catalogue-detail__badge catalogue-detail__badge--hidden">Hidden</span>');
        if (badges.length > 0) {
            badgesHtml = `<div class="catalogue-detail__badges">${badges.join('')}</div>`;
        }

        // Build description HTML
        // The rebuilt catalogue shows the description of the map's row (Phelim Birch's descriptions
        // document); the old per-map descriptions stay hidden until rewritten.
        // A map's own description where the catalogue shows one (a census statistic's says what it
        // measures and over which areas: catalogue/row-model.mjs ownDescription), the same text its
        // row shows when opened.
        const ownText = ownDescription(map);
        const descriptionHtml = ownText
            ? `<div class="catalogue-detail__description">${this.escapeHtml(ownText)}</div>`
            : nextCatalogue
            ? (this._catalogueNext?.rowAboutHtml?.(map.id) ? `<div class="catalogue-detail__description">${this._catalogueNext.rowAboutHtml(map.id)}</div>` : '')
            : (map.description ? `<div class="catalogue-detail__description">${this.escapeHtml(map.description)}</div>` : '');

        // Build references HTML (Wikipedia-style numbered list)
        const referencesHtml = (map.references || []).map((ref, i) => {
            const num = i + 1;
            const label = ref.label ? this.escapeHtml(ref.label) : ref.url;
            const link = ref.url ? `<a href="${this.escapeHtml(ref.url)}" target="_blank" rel="noopener">${label}</a>` : label;
            const note = ref.note ? ` <span class="catalogue-detail__ref-note">${this.escapeHtml(ref.note)}</span>` : '';
            const accessed = ref.accessed ? ` <span class="catalogue-detail__ref-accessed">Accessed ${this.escapeHtml(ref.accessed)}</span>` : '';
            return `<div class="catalogue-detail__ref"><span class="catalogue-detail__ref-num">[${num}]</span> ${link}${note}${accessed}</div>`;
        }).join('');

        // The data file the attribute table reads. Not shown: the Details page no longer lists the
        // file's address, its style or its keywords (Phelim Birch's notes, 19 Nov 2026); Download
        // gives the files.
        const filePath = map.files?.fgb || map.files?.geojson || null;
        // The English label field and the Irish one where the labels carry an Irish line.
        const labelFields = labelFieldsForDetails(/** @type {import('./renderer/labels.js').RendererLayer} */ (/** @type {unknown} */ (map)));

        // Build variants HTML
        // In /maps a map's variants are its "Parts", each by the catalogue's name for it, else (a
        // map the catalogue does not list, such as eds-roi-1921-06-28) by the label its map gives
        // it ("Connacht"), as the catalogue names other maps' parts; never the part record's own name.
        let variantsHtml = '';
        if (map.isGroup && map.variants && map.variants.length > 0) {
            variantsHtml = `
                <div class="catalogue-detail__section">
                    <div class="catalogue-detail__section-title">${nextCatalogue ? 'Parts' : 'Variants'} (${map.variants.length})</div>
                    <div class="catalogue-detail__variants cg-columns-list">
                        ${map.variants.map(v => {
                const variant = /** @type {MapRecord | undefined} */ (dataService.getMapById(v.id));
                return variant ? `
                                <div class="catalogue-detail__variant" data-map-id="${variant.id}">
                                    ${this.escapeHtml(names?.partLabel(variant.id) || (nextCatalogue && v.label) || variant.name)}
                                    ${variant.provider ? `<span style="color: var(--color-text-muted); font-size: var(--text-xs);"> &middot; ${variant.provider.join(', ')}</span>` : ''}
                                </div>
                            ` : '';
            }).join('')}
                    </div>
                </div>`;
        }

        // Build members HTML (for groups without explicit variants)
        let membersHtml = '';
        // Legacy `members` groups. Since 2026-08-26 the catalogue stores composites as
        // `variants` only, so this renders nothing for current data -- kept because a
        // cached or older catalogue can still carry the field, and rendering no members
        // for a group map is worse than rendering them from the legacy shape.
        const legacyMembers = (!map.variants || map.variants.length === 0) ? compositeChildIds(map) : [];
        if (map.isGroup && legacyMembers.length > 0) {
            membersHtml = `
                <div class="catalogue-detail__section">
                    <div class="catalogue-detail__section-title">Members (${legacyMembers.length})</div>
                    <div class="catalogue-detail__variants cg-columns-list">
                        ${legacyMembers.map(memberId => {
                const member = /** @type {MapRecord | undefined} */ (dataService.getMapById(memberId));
                return member ? `
                                <div class="catalogue-detail__variant" data-map-id="${member.id}">
                                    ${this.escapeHtml(member.name)}
                                    ${member.provider ? `<span style="color: var(--color-text-muted); font-size: var(--text-xs);"> &middot; ${member.provider.join(', ')}</span>` : ''}
                                </div>
                            ` : `<div class="catalogue-detail__variant">${this.escapeHtml(memberId)}</div>`;
            }).join('')}
                    </div>
                </div>`;
        }

        detailView.innerHTML = `
            <button class="catalogue-detail__back" id="catalogueBackLink">Back to Catalogue</button>

            <div class="catalogue-detail__card">
                <div class="catalogue-detail__color" style="background-color: ${color}"></div>
                <h2 class="catalogue-detail__name" id="catalogueDetailHeading" tabindex="-1">${this.escapeHtml(title)}</h2>
                ${formattedDate ? `<div class="catalogue-detail__date">${formattedDate}</div>` : ''}
            </div>

            ${badgesHtml}

            ${descriptionHtml}

            ${nextCatalogue && this._catalogueNext?.detailActionsHtml ? this._catalogueNext.detailActionsHtml(map.id) : this.renderMapActionStrip(map, {
            isLoaded,
            isVisible: this.onCheckMapVisible ? this.onCheckMapVisible(map.id) : isLoaded,
            buttonSize: 'sm',
            wrapperClass: 'map-card__actions catalogue-detail__actions'
        })}

            <div class="catalogue-detail__meta">
                <div class="catalogue-detail__meta-row">
                    <span class="catalogue-detail__meta-label">Provider</span>
                    <span class="catalogue-detail__meta-value">${map.provider ? this.escapeHtml(creditLine(map.provider, derivedFromLines(map.sourceCredits))) : 'Unknown'}</span>
                </div>
                ${names?.trail.length ? `
                <div class="catalogue-detail__meta-row">
                    <span class="catalogue-detail__meta-label">Section</span>
                    <span class="catalogue-detail__meta-value catalogue-detail__trail">${names.trail.map((t) => this.escapeHtml(t)).join(' › ')}</span>
                </div>` : !nextCatalogue ? `
                <div class="catalogue-detail__meta-row">
                    <span class="catalogue-detail__meta-label">Category</span>
                    <span class="catalogue-detail__meta-value">${this.escapeHtml(categoryName)}</span>
                </div>` : ''}
                ${map.slug && !nextCatalogue ? `
                <div class="catalogue-detail__meta-row">
                    <span class="catalogue-detail__meta-label">Slug</span>
                    <span class="catalogue-detail__meta-value catalogue-detail__meta-value--mono">${this.escapeHtml(map.slug)}</span>
                </div>` : ''}
                ${labelFields.english || labelFields.irish ? `
                <div class="catalogue-detail__meta-row">
                    <span class="catalogue-detail__meta-label">Label Property</span>
                    <span class="catalogue-detail__meta-value catalogue-detail__meta-value--mono">${[labelFields.english && `${this.escapeHtml(labelFields.english)}${labelFields.irish ? ' (English)' : ''}`, labelFields.irish && `${this.escapeHtml(labelFields.irish)} (Irish)`].filter(Boolean).join(', ')}</span>
                </div>` : ''}
                ${map.priorityProperty ? `
                <div class="catalogue-detail__meta-row">
                    <span class="catalogue-detail__meta-label">Priority Property</span>
                    <span class="catalogue-detail__meta-value catalogue-detail__meta-value--mono">${this.escapeHtml(map.priorityProperty)}</span>
                </div>` : ''}
            </div>

            ${referencesHtml ? `
            <div class="catalogue-detail__section">
                <div class="catalogue-detail__section-title">References</div>
                <div class="catalogue-detail__references">${referencesHtml}</div>
            </div>` : ''}

            ${variantsHtml}
            ${membersHtml}

            <div class="catalogue-detail__attr-table" id="catalogueAttrTable">
                <div class="catalogue-detail__attr-table-header" id="catalogueAttrTableHeader">
                    <span class="catalogue-detail__attr-table-title">Feature Attributes</span>
                    <span class="catalogue-detail__attr-table-toggle">&#9660;</span>
                </div>
                <div class="catalogue-detail__attr-table-body" id="catalogueAttrTableBody">
                    <div class="catalogue-detail__attr-loading">Loading attributes...</div>
                </div>
            </div>
        `;

        // Add event listeners
        const backLink = document.getElementById('catalogueBackLink');
        if (backLink) {
            backLink.addEventListener('click', () => this.showCatalogueListView());
        }

        if (nextCatalogue && this._catalogueNext?.bindDetailActions) this._catalogueNext.bindDetailActions(/** @type {HTMLElement | null} */ (detailView.querySelector('[data-cn-detail-actions]')));
        else this.bindMapActionStrip(detailView, map, { activeClassTarget: detailView, variantsHost: detailView });

        // The variants and members listed are the map's parts, which have no pages of their own
        // (data-service.js detailPageId): they are listed, not linked.

        // Attribute table toggle
        const attrTableHeader = document.getElementById('catalogueAttrTableHeader');
        const attrTableBody = document.getElementById('catalogueAttrTableBody');
        if (attrTableHeader && attrTableBody) {
            attrTableHeader.addEventListener('click', () => {
                attrTableBody.classList.toggle('catalogue-detail__attr-table-body--collapsed');
                const toggle = attrTableHeader.querySelector('.catalogue-detail__attr-table-toggle');
                if (toggle) {
                    toggle.innerHTML = attrTableBody.classList.contains('catalogue-detail__attr-table-body--collapsed') ? '&#9654;' : '&#9660;';
                }
            });
        }

        // Load attribute schema asynchronously
        this.loadAttributeSchema(map, filePath);
    }

    /** @param {CatalogueHistoryEntry} entry */
    _pushCatalogueHistoryEntry(entry) {
        CATALOGUE_HISTORY_ENTRY.check(entry.type);
        this.catalogueHistory = this.catalogueHistory.slice(0, this.catalogueHistoryIndex + 1);
        this.catalogueHistory.push(entry);
        this.catalogueHistoryIndex = this.catalogueHistory.length - 1;
    }

    _getActivePaneTabId() {
        const activeTab = /** @type {HtmlRoot} */ (document).querySelector('.pane-tab.pane-tab--active');
        return /** @type {ViewElement | null} */ (activeTab)?.dataset?.['tab'] || 'catalogue';
    }

    /** @param {string} tabId */
    _pushCatalogueTabHistoryIfNeeded(tabId) {
        if (!tabId || tabId === 'catalogue') return;
        const current = this.catalogueHistory[this.catalogueHistoryIndex];
        if (current?.type === 'tab' && current.tabId === tabId) return;
        this._pushCatalogueHistoryEntry({ type: 'tab', tabId });
    }

    /**
     * Resolve the primary feature name for table/detail interactions.
     */
    /**
     * @param {{ properties?: Record<string, unknown> | null } | null | undefined} feature
     * @param {MapRecord | null | undefined} mapConfig
     * @returns {{ key: string | null, value: string }}
     */
    resolveFeaturePrimaryName(feature, mapConfig) {
        const props = feature?.properties || {};
        const preferredKeys = [];
        if (mapConfig?.labelProperty) preferredKeys.push(mapConfig.labelProperty);
        if (Array.isArray(mapConfig?.labelPropertyFallbacks)) {
            preferredKeys.push(...mapConfig.labelPropertyFallbacks);
        }
        preferredKeys.push(
            'Name', 'name', 'NAME',
            'FinalR_DEA', 'DEA', 'DEANAME', 'WARDNAME', 'LGDNAME',
            'CONSTITUENCY', 'COUNTY', 'PARISH', 'BARONY'
        );
        const seen = new Set();
        for (const key of preferredKeys) {
            if (!key || seen.has(key)) continue;
            seen.add(key);
            const val = props[key];
            if (typeof val === 'string' && val.trim()) {
                return { key, value: val.trim() };
            }
        }
        const fallback = Object.entries(props).find(([k, v]) =>
            typeof v === 'string' &&
            v.trim() &&
            /(name|title|label|dea|ward|district|constituency|county)/i.test(k)
        );
        // find() kept a string value.
        if (fallback) return { key: fallback[0], value: /** @type {string} */ (fallback[1]).trim() };
        return { key: null, value: 'Unnamed Feature' };
    }

    /** @param {string | undefined} mapId @param {string | number | undefined} featureId @param {string} primaryName */
    createFeatureDetailId(mapId, featureId, primaryName) {
        return `${mapId || 'feature'}:${featureId ?? primaryName}`;
    }

    /** @param {string} kind @param {string} key */
    createElectionEntityDetailId(kind, key) {
        return `election:${kind}:${key}`;
    }

    /** @param {Partial<EntityDetail> | null | undefined} entity */
    cacheElectionEntityDetailEntry(entity) {
        if (!entity?.kind || !entity?.key) return null;
        const detailId = this.createElectionEntityDetailId(entity.kind, entity.key);
        // The test above held both kind and key.
        this._electionEntityDetailCache.set(detailId, /** @type {EntityDetail} */ (entity));
        return detailId;
    }

    /**
     * @param {MapRecord | null | undefined} mapConfig
     * @param {DetailFeature | null | undefined} feature
     * @param {string | null} [primaryNameOverride]
     * @param {string | number | null} [featureIdOverride]
     * @param {{ electoralHistory?: FeatureDetailEntry['electoralHistory'] } | null} [extra]
     */
    cacheFeatureDetailEntry(mapConfig, feature, primaryNameOverride = null, featureIdOverride = null, extra = null) {
        const primary = primaryNameOverride
            ? { value: primaryNameOverride }
            : this.resolveFeaturePrimaryName(feature, mapConfig);
        const featureId = featureIdOverride ?? feature?.id;
        const detailId = this.createFeatureDetailId(mapConfig?.id, featureId, primary.value);
        if (!this._featureDetailCache) this._featureDetailCache = new Map();
        this._featureDetailCache.set(detailId, {
            feature: {
                mapId: mapConfig?.id,
                id: featureId ?? primary.value,
                properties: feature?.properties || {},
                geometry: feature?.geometry || null,
                // Kept for the page's area and perimeter, which use the same rules as the popup.
                wholeAreaM2: feature?.wholeAreaM2,
                wholePerimeterM: feature?.wholePerimeterM,
                geometryIsClipped: feature?.geometryIsClipped
            },
            mapConfig,
            primaryName: primary.value,
            electoralHistory: extra?.electoralHistory || null
        });
        return detailId;
    }

    /** @param {unknown} value */
    slugifyForFilename(value) {
        return String(value || 'feature')
            .normalize('NFKD')
            .replace(/[^\w\s-]/g, '')
            .trim()
            .replace(/[\s_-]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .toLowerCase() || 'feature';
    }

    /** @param {string} detailId */
    buildFeatureFileBase(detailId) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!entry) return 'feature';
        const mapSlug = this.slugifyForFilename(entry.mapConfig?.slug || entry.mapConfig?.id || entry.mapConfig?.name || 'map');
        const featureSlug = this.slugifyForFilename(entry.primaryName || entry.feature?.id || 'feature');
        return `${mapSlug}--${featureSlug}`;
    }

    /** @param {string} detailId */
    buildFeatureGeoJSON(detailId) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!entry) return null;
        return {
            type: 'FeatureCollection',
            features: [{
                type: 'Feature',
                id: entry.feature?.id ?? undefined,
                properties: entry.feature?.properties || {},
                geometry: entry.feature?.geometry || null
            }]
        };
    }

    /** @param {string} detailId */
    buildFeatureShareUrl(detailId) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!entry?.mapConfig?.id) return null;

        const url = new URL(window.location.href);
        const params = new URLSearchParams(url.hash.replace(/^#/, ''));
        const layers = new Set((params.get('layers') || '').split(',').filter(Boolean));
        layers.add(entry.mapConfig.id);
        params.set('layers', Array.from(layers).join(','));
        params.set('featureMap', entry.mapConfig.id);
        params.set('featureId', String(entry.feature?.id ?? ''));
        params.set('featureName', entry.primaryName || 'Feature');
        // No viewport: the link frames the feature on whatever screen opens it, rather than
        // showing the view the sender had panned to (QA 2026-11-11, H2).
        for (const key of ['lng', 'lat', 'zoom', 'z']) params.delete(key);
        url.hash = params.toString();
        return url.toString();
    }

    /** @param {string} detailId @param {HTMLElement | null | undefined} buttonEl */
    copyFeatureUrl(detailId, buttonEl) {
        const shareUrl = this.buildFeatureShareUrl(detailId);
        if (!shareUrl) return;

        navigator.clipboard.writeText(shareUrl).then(() => {
            const originalTitle = buttonEl?.getAttribute('title');
            if (buttonEl) {
                buttonEl.setAttribute('title', 'Copied!');
                setTimeout(() => {
                    buttonEl.setAttribute('title', originalTitle || 'Copy shareable URL');
                }, 1500);
            }
            this.announce('Feature URL copied to clipboard');
        }).catch(err => {
            console.error('[UIController] Failed to copy feature URL:', err);
        });
    }

    /** @param {Blob} blob @param {string} filename */
    triggerBlobDownload(blob, filename) {
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }

    /** @param {string} detailId */
    featureToCsv(detailId) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!entry) return null;
        const props = entry.feature?.properties || {};
        const headers = [...Object.keys(props), 'geometry_type'];
        const values = headers.map((header) => {
            if (header === 'geometry_type') return entry.feature?.geometry?.type || '';
            const value = props[header];
            if (value === null || value === undefined) return '';
            if (typeof value === 'object') return JSON.stringify(value);
            return String(value);
        });
        /** @param {unknown} value */
        const escapeCsv = (value) => {
            const text = String(value ?? '');
            if (/[",\n]/.test(text)) {
                return `"${text.replace(/"/g, '""')}"`;
            }
            return text;
        };
        return `${headers.map(escapeCsv).join(',')}\n${values.map(escapeCsv).join(',')}\n`;
    }

    /** @param {string} detailId @param {string} format */
    downloadFeature(detailId, format) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!entry) return;

        const base = this.buildFeatureFileBase(detailId);
        const featureGeoJSON = this.buildFeatureGeoJSON(detailId);
        if (!featureGeoJSON) return;

        if (format === 'geojson') {
            this.triggerBlobDownload(
                new Blob([JSON.stringify(featureGeoJSON, null, 2)], { type: 'application/geo+json' }),
                `${base}.geojson`
            );
            return;
        }

        if (format === 'json') {
            const payload = {
                mapId: entry.mapConfig?.id || null,
                mapName: entry.mapConfig?.name || null,
                feature: featureGeoJSON.features[0]
            };
            this.triggerBlobDownload(
                new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
                `${base}.json`
            );
            return;
        }

        if (format === 'csv') {
            const csv = this.featureToCsv(detailId);
            if (!csv) return;
            this.triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${base}.csv`);
            return;
        }

        if (format === 'fgb') {
            try {
                const bytes = flatgeobuf.serialize(featureGeoJSON);
                // flatgeobuf's bytes are an ArrayBuffer's (it allocates them), so a Blob takes them.
        this.triggerBlobDownload(new Blob([/** @type {Uint8Array<ArrayBuffer>} */ (bytes)], { type: 'application/octet-stream' }), `${base}.fgb`);
                return;
            } catch (err) {
                console.error('[UIController] Failed to serialize feature FGB:', err);
                this.announce('Failed to export feature as FGB');
            }
        }
    }

    /** @param {ParentNode | null | undefined} container @param {string} detailId */
    syncFeatureDetailActionButtons(container, detailId) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!container || !entry?.mapConfig?.id) return;
        const mapId = entry.mapConfig.id;
        const featureIndex = entry.feature?.id;
        const isLoaded = this.onCheckFeatureLoaded ? !!this.onCheckFeatureLoaded(mapId, featureIndex) : false;
        const isVisible = this.onCheckFeatureVisible ? !!this.onCheckFeatureVisible(mapId, featureIndex) : false;

        // The page's buttons say what they do in words (UX review 2026-10-31, M8): an X in a
        // page header reads as "close this page", and it removed the feature from the map.
        /** @param {Element | null} button */
        /** @param {Element | null} button */
        const labelled = (button) => button?.classList.contains('catalogue-detail__action');
        const loadBtn = /** @type {HTMLButtonElement | null} */ (container.querySelector('.feature-load-btn'));
        if (loadBtn) {
            const text = isLoaded ? 'Remove from map' : 'Add to map';
            loadBtn.innerHTML = this.getLoadButtonIcon(isLoaded) + (labelled(loadBtn) ? `<span class="catalogue-detail__action-label">${text}</span>` : '');
            loadBtn.title = isLoaded ? 'Remove this feature from the map' : 'Add this feature to the map';
            if (labelled(loadBtn)) loadBtn.removeAttribute('aria-label');
            else loadBtn.setAttribute('aria-label', isLoaded ? 'Unload feature' : 'Load feature');
        }

        const visibilityBtn = /** @type {HTMLButtonElement | null} */ (container.querySelector('.feature-visibility-btn'));
        if (visibilityBtn) {
            const text = isVisible ? 'Hide' : 'Show';
            visibilityBtn.innerHTML = this.getVisibilityButtonIcon(isVisible) + (labelled(visibilityBtn) ? `<span class="catalogue-detail__action-label">${text}</span>` : '');
            visibilityBtn.title = isVisible ? 'Hide feature' : 'Show feature';
            if (labelled(visibilityBtn)) visibilityBtn.removeAttribute('aria-label');
            else visibilityBtn.setAttribute('aria-label', isVisible ? 'Hide feature' : 'Show feature');
            visibilityBtn.disabled = !isLoaded;
        }
    }

    /** @param {Geometry | null | undefined} geometry @returns {number[] | null} */
    getFeatureBBox(geometry) {
        const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        /** @param {unknown} coords */
        const visit = (coords) => {
            if (!Array.isArray(coords)) return;
            if (coords.length >= 2 && typeof coords[0] === 'number' && typeof coords[1] === 'number') {
                const [x, y] = coords;
                if (Number.isFinite(x) && Number.isFinite(y)) {
                    bounds.minX = Math.min(bounds.minX, x);
                    bounds.minY = Math.min(bounds.minY, y);
                    bounds.maxX = Math.max(bounds.maxX, x);
                    bounds.maxY = Math.max(bounds.maxY, y);
                }
                return;
            }
            coords.forEach(visit);
        };
        // A geometry collection has no coordinates of its own: nothing to visit.
        visit(/** @type {{ coordinates?: unknown } | null | undefined} */ (geometry)?.coordinates);
        if (![bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].every(Number.isFinite)) return null;
        return [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY];
    }

    /**
     * @param {MapRecord | null | undefined} mapConfig
     * @param {{ id?: string | number | undefined } | null | undefined} feature
     * @param {string | number} featureIndex
     * @param {string | null | undefined} featureName
     * @param {number[] | null | undefined} bbox
     */
    focusFeatureFromTable(mapConfig, feature, featureIndex, featureName, bbox) {
        if (!mapConfig) return;
        if (mapConfig.id && this.onLoadSingleFeature) {
            this.onLoadSingleFeature(mapConfig.id, featureIndex, featureName || null, bbox || null);
        } else if (mapConfig.id && this.onMapLoad) {
            const loadedIds = this.getMapIdsFromURL();
            if (!loadedIds.includes(mapConfig.id)) this.onMapLoad(mapConfig.id);
        }

        if (bbox && bbox.length === 4 && this.onZoomToBbox) {
            this.onZoomToBbox([
                [bbox[1], bbox[0]],
                [bbox[3], bbox[2]]
            ], { smooth: true });
        }

        if (mapConfig.id && this.onHighlightFeature) {
            setTimeout(() => {
                this.onHighlightFeature(mapConfig.id, feature?.id ?? featureIndex, {
                    bbox,
                    featureName: featureName || null,
                    labelProperty: mapConfig.labelProperty || null,
                    labelPropertyFallbacks: mapConfig.labelPropertyFallbacks || []
                });
            }, 500);
        }
    }

    /**
     * Load attribute schema from features with lazy loading
     */
    /** @param {MapRecord} map @param {string | null | undefined} filePath */
    async loadAttributeSchema(map, filePath) {
        const attrTableBody = document.getElementById('catalogueAttrTableBody');
        if (!attrTableBody) return;

        // If no file path, try to get from first variant or member
        let effectiveFilePath = filePath;
        if (!effectiveFilePath && map.isGroup) {
            if (map.variants && map.variants.length > 0) {
                const firstVariant = /** @type {MapRecord | undefined} */ (dataService.getMapById(/** @type {import("./ui-controller-types.js").MapVariantView} */ (map.variants[0]).id));
                effectiveFilePath = firstVariant?.files?.fgb || firstVariant?.files?.geojson;
            } else if (compositeChildIds(map).length > 0) {
                const firstMember = /** @type {MapRecord | undefined} */ (dataService.getMapById(compositeChildIds(map)[0]));
                effectiveFilePath = firstMember?.files?.fgb || firstMember?.files?.geojson;
            }
        }

        if (!effectiveFilePath) {
            attrTableBody.innerHTML = '<div class="catalogue-detail__attr-error">No data file available</div>';
            return;
        }

        try {
            const ext = effectiveFilePath.split('.').pop()?.toLowerCase();
            /** @type {MapFeature[]} */
            let allFeatures = [];
            /** @type {string[] | null} */
            let attrKeys = null;

            if (ext === 'fgb') {
                let featureIterator;
                try {
                    const response = await fetch(effectiveFilePath);
                    featureIterator = flatgeobuf.deserialize(response.body)[Symbol.asyncIterator]();
                } catch (err) {
                    featureIterator = flatgeobuf.deserialize(effectiveFilePath)[Symbol.asyncIterator]();
                }
                while (true) {
                    const result = await featureIterator.next();
                    if (result.done) break;
                    allFeatures.push(result.value);
                }
            } else {
                const response = await fetch(effectiveFilePath);
                const data = await response.json();
                allFeatures = data.features || [data];
            }

            if (allFeatures.length > 0 && /** @type {(typeof allFeatures)[number]} */ (allFeatures[0]).properties) {
                attrKeys = Object.keys(/** @type {(typeof allFeatures)[number]} */ (allFeatures[0]).properties);
            }

            if (allFeatures.length === 0 || !attrKeys) {
                attrTableBody.innerHTML = '<div class="catalogue-detail__attr-error">No attributes found</div>';
                return;
            }

            const headerCells = attrKeys.map(key =>
                `<th class="catalogue-detail__attr-th">${this.escapeHtml(key)}</th>`
            ).join('');

            attrTableBody.innerHTML = `
                <div class="catalogue-detail__attr-table-scroll" id="attrTableScroll">
                    <table class="catalogue-detail__attr-table-inner">
                        <thead>
                            <tr class="catalogue-detail__attr-tr catalogue-detail__attr-tr--header">${headerCells}</tr>
                        </thead>
                        <tbody id="attrTableTbody"></tbody>
                    </table>
                </div>
                <div class="catalogue-detail__attr-footer" id="attrTableFooter">Loading ${allFeatures.length} features...</div>
            `;

            const renderBatchSize = 100;
            const scrollContainer = document.getElementById('attrTableScroll');
            const tbody = document.getElementById('attrTableTbody');
            const footer = document.getElementById('attrTableFooter');
            const attrTable = attrTableBody.querySelector('.catalogue-detail__attr-table-inner');
            const headers = attrTable ? [...attrTable.querySelectorAll('thead th')] : [];
            if (!scrollContainer || !tbody || !footer || !attrTable || headers.length === 0) return;

            /** @param {unknown} value */
            const formatRawValue = (value) => {
                if (value === null || value === undefined) return '';
                if (typeof value === 'object') {
                    try {
                        return JSON.stringify(value);
                    } catch (err) {
                        return String(value);
                    }
                }
                return String(value);
            };
            /** @param {unknown} value */
            const renderCellValue = (value) => {
                if (value === null) {
                    return { html: '<em>null</em>', title: 'null' };
                }
                const display = typeof value === 'object'
                    ? formatRawValue(value)
                    : this.formatDisplayValue(value);
                const truncated = display.substring(0, 50) + (display.length > 50 ? '...' : '');
                return {
                    html: this.escapeHtml(truncated),
                    title: this.escapeHtml(display)
                };
            };
            /** @param {{ feature: MapFeature, index: number }} row */
            const renderRow = ({ feature, index }) => {
                const primary = this.resolveFeaturePrimaryName(feature, map);
                const detailId = this.cacheFeatureDetailEntry(map, feature, primary.value, feature?.id ?? index);
                const cells = attrKeys.map(key => {
                    const value = feature.properties?.[key];
                    const rendered = renderCellValue(value);
                    if (primary.key && key === primary.key) {
                        return `<td class="catalogue-detail__attr-td" title="${rendered.title}"><button type="button" class="catalogue-detail__attr-link" data-feature-detail-id="${this.escapeHtml(detailId)}">${rendered.html}</button></td>`;
                    }
                    return `<td class="catalogue-detail__attr-td" title="${rendered.title}">${rendered.html}</td>`;
                }).join('');
                const bbox = this.getFeatureBBox(feature?.geometry);
                return `<tr class="catalogue-detail__attr-tr catalogue-detail__attr-tr--interactive"
                    data-feature-index="${index}"
                    data-feature-id="${this.escapeHtml(String(feature?.id ?? index))}"
                    data-feature-name="${this.escapeHtml(primary.value)}"
                    data-feature-bbox="${bbox ? this.escapeHtml(bbox.join(',')) : ''}"
                    data-feature-detail-id="${this.escapeHtml(detailId)}">${cells}</tr>`;
            };
            /** @param {string} text @returns {number | null} */
            const parseMaybeNumber = (text) => {
                const cleaned = String(text || '')
                    .replace(/,/g, '')
                    .replace(/%/g, '')
                    .replace(/[+\u2212]/g, (m) => (m === '\u2212' ? '-' : '+'))
                    .trim();
                if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned.toLowerCase() === 'n/a') return null;
                const n = Number(cleaned);
                return Number.isFinite(n) ? n : null;
            };
            /** @param {string} text @returns {number | null} */
            const parseMaybeOrdinal = (text) => {
                const cleaned = String(text || '').trim().toLowerCase();
                if (!cleaned) return null;
                const rank = cleaned.match(/^(\d+)(st|nd|rd|th)?$/);
                if (rank) return Number(rank[1]);
                const count = cleaned.match(/count\s+(\d+)/);
                if (count) return Number(count[1]);
                return null;
            };
            /** @param {MapFeature} feature @param {string} key */
            /** @param {MapFeature} feature @param {string} key */
            const getFeatureValue = (feature, key) => formatRawValue(feature?.properties?.[key]);
            /** @returns {ColumnKind} */
            /** @param {string} key @returns {ColumnKind} */
            const inferColumnKind = (key) => {
                const sample = allFeatures.slice(0, 100).map((feature) => getFeatureValue(feature, key)).filter(Boolean);
                const numHits = sample.filter((v) => parseMaybeNumber(v) !== null).length;
                const ordHits = sample.filter((v) => parseMaybeOrdinal(v) !== null).length;
                const headerText = String(key || '').trim().toLowerCase();
                if (headerText.includes('rank')) return 'ordinal';
                const chronological = chronologicalColumnKind(sample, headerText);
                if (chronological) return chronological;
                if (sample.length > 0 && numHits / sample.length >= 0.8) return 'numeric';
                if (sample.length > 0 && ordHits / sample.length >= 0.8) return 'ordinal';
                return 'text';
            };
            /** @param {ColumnKind} kind */
            /** @param {MapFeature} a @param {MapFeature} b @param {string} key @param {string} dir @param {ColumnKind} kind */
            const compareFeatures = (a, b, key, dir, kind) => {
                if (dir === 'default') return 0;
                const av = getFeatureValue(a, key);
                const bv = getFeatureValue(b, key);
                let cmp = 0;
                if (kind === 'date' || kind === 'year') {
                    cmp = compareColumnValues(kind, av, bv);
                } else if (kind === 'numeric') {
                    const an = parseMaybeNumber(av);
                    const bn = parseMaybeNumber(bv);
                    if (an !== null && bn !== null) cmp = an - bn;
                    else if (an !== null) cmp = 1;
                    else if (bn !== null) cmp = -1;
                    else cmp = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
                } else if (kind === 'ordinal') {
                    const ao = parseMaybeOrdinal(av);
                    const bo = parseMaybeOrdinal(bv);
                    if (ao !== null && bo !== null) cmp = ao - bo;
                    else cmp = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
                } else {
                    cmp = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
                }
                return dir === 'asc' ? cmp : -cmp;
            };

            /**
             * The table's rows, filters and sort, and the column menu open now.
             * @type {{ allFeatures: Array<{ feature: MapFeature, index: number }>, filteredFeatures: Array<{ feature: MapFeature, index: number }>, renderedCount: number, sort: { key: string | null, dir: string }, filters: Map<string, Set<string>>, activeMenu: HTMLElement | null, activeMenuBtn: HTMLElement | null, documentClickHandler: ((event: MouseEvent) => void) | null }}
             */
            const state = {
                allFeatures: allFeatures.map((feature, index) => ({ feature, index })),
                filteredFeatures: [],
                renderedCount: 0,
                sort: { key: null, dir: 'default' },
                filters: new Map(),
                activeMenu: null,
                activeMenuBtn: null,
                documentClickHandler: null
            };

            const closeMenu = () => {
                if (state.activeMenu) state.activeMenu.remove();
                if (state.activeMenuBtn) state.activeMenuBtn.classList.remove('election-th-btn--open');
                if (state.documentClickHandler) {
                    document.removeEventListener('click', state.documentClickHandler);
                    state.documentClickHandler = null;
                }
                state.activeMenu = null;
                state.activeMenuBtn = null;
            };
            const updateFooter = () => {
                const visibleCount = state.filteredFeatures.length;
                const rendered = Math.min(state.renderedCount, visibleCount);
                if (visibleCount === 0) {
                    footer.textContent = `Showing 0 of ${state.allFeatures.length} features`;
                } else if (visibleCount === state.allFeatures.length) {
                    footer.textContent = rendered < visibleCount
                        ? `Showing ${rendered} of ${visibleCount} features (scroll for more)`
                        : `Showing all ${visibleCount} features`;
                } else {
                    footer.textContent = rendered < visibleCount
                        ? `Showing ${rendered} of ${visibleCount} filtered features from ${state.allFeatures.length} total (scroll for more)`
                        : `Showing all ${visibleCount} filtered features from ${state.allFeatures.length} total`;
                }
            };
            const renderVisibleRows = () => {
                const visible = state.filteredFeatures.slice(0, state.renderedCount);
                if (visible.length === 0) {
                    tbody.innerHTML = `<tr class="catalogue-detail__attr-tr"><td class="catalogue-detail__attr-td" colspan="${attrKeys.length}">No matching features</td></tr>`;
                } else {
                    tbody.innerHTML = visible.map((entry) => renderRow(entry)).join('');
                }
                updateFooter();
            };
            /** @param {string} key @param {ColumnKind} kind @returns {string[]} */
            const getUniqueValues = (key, kind) => {
                const values = new Map();
                state.allFeatures.forEach(({ feature }) => {
                    const raw = getFeatureValue(feature, key);
                    if (!values.has(raw)) values.set(raw, raw);
                });
                return [...values.values()].sort((a, b) => compareColumnValues(kind, a, b));
            };
            const applyState = () => {
                let visible = state.allFeatures.filter(({ feature }) => {
                    for (const [key, selected] of state.filters.entries()) {
                        if (!(selected instanceof Set) || selected.size === 0) continue;
                        if (!selected.has(getFeatureValue(feature, key))) return false;
                    }
                    return true;
                });

                if (state.sort.key && state.sort.dir !== 'default') {
                    const kind = inferColumnKind(state.sort.key);
                    visible = [...visible].sort((a, b) => {
                        const cmp = compareFeatures(a.feature, b.feature, /** @type {string} */ (state.sort.key), state.sort.dir, kind);
                        return cmp !== 0 ? cmp : (a.index - b.index);
                    });
                } else {
                    visible = [...visible].sort((a, b) => a.index - b.index);
                }

                state.filteredFeatures = visible;
                state.renderedCount = Math.min(renderBatchSize, state.filteredFeatures.length);
                renderVisibleRows();

                headers.forEach((th, idx) => {
                    const btn = /** @type {ViewElement | null} */ (th.querySelector('[data-table-filter-sort-btn]'));
                    if (!btn) return;
                    const key = /** @type {string} */ (attrKeys[idx]);
                    const filtered = state.filters.has(key) && (state.filters.get(key)?.size ?? 0) > 0;
                    const sorted = state.sort.key === key && state.sort.dir !== 'default';
                    btn.classList.toggle('election-th-btn--active', filtered || sorted);
                    if (sorted && state.sort.dir === 'asc') btn.innerHTML = '&#8593;';
                    else if (sorted && state.sort.dir === 'desc') btn.innerHTML = '&#8595;';
                    else btn.innerHTML = '&#8645;';
                });
            };
            /** @param {number} idx @param {HTMLElement} anchorBtn */
            const openMenuForColumn = (idx, anchorBtn) => {
                closeMenu();
                const key = /** @type {string} */ (attrKeys[idx]);
                const kind = inferColumnKind(key);
                const options = getUniqueValues(key, kind);
                const current = state.filters.get(key);
                const selected = new Set(current instanceof Set ? current : options);
                const sortItems = columnSortActions(kind)
                    .map((item) => `<button type="button" class="election-filter-menu__action" data-action="${item.action}">${item.label}</button>`).join('');

                const menu = document.createElement('div');
                menu.className = 'election-filter-menu';
                menu.innerHTML = `
                    ${sortItems}
                    <button type="button" class="election-filter-menu__action" data-action="reset-sort">Reset Sort</button>
                    <div class="election-filter-menu__divider"></div>
                    <input type="search" class="election-filter-menu__search" placeholder="Search values..." aria-label="Search values">
                    <div class="election-filter-menu__row">
                        <button type="button" class="election-filter-menu__mini" data-action="select-all">Select All</button>
                        <button type="button" class="election-filter-menu__mini" data-action="deselect-all">Deselect All</button>
                    </div>
                    <div class="election-filter-menu__values" data-role="values"></div>
                    <div class="election-filter-menu__row election-filter-menu__row--footer">
                        <button type="button" class="election-filter-menu__mini" data-action="clear-filter">Clear Filter</button>
                        <button type="button" class="election-filter-menu__mini election-filter-menu__mini--primary" data-action="apply">Apply</button>
                    </div>
                `;
                document.body.appendChild(menu);
                state.activeMenu = menu;
                state.activeMenuBtn = anchorBtn;
                anchorBtn.classList.add('election-th-btn--open');

                const rect = anchorBtn.getBoundingClientRect();
                const menuWidth = 248;
                const margin = 8;
                const scrollX = window.scrollX || window.pageXOffset || 0;
                const scrollY = window.scrollY || window.pageYOffset || 0;
                const preferredLeft = scrollX + rect.right - menuWidth;
                const maxLeft = scrollX + window.innerWidth - menuWidth - margin;
                menu.style.left = `${Math.max(scrollX + margin, Math.min(preferredLeft, maxLeft))}px`;

                const menuHeight = menu.offsetHeight || 320;
                const belowTop = scrollY + rect.bottom + 4;
                const aboveTop = scrollY + rect.top - menuHeight - 4;
                const viewportBottom = scrollY + window.innerHeight - margin;
                const viewportTop = scrollY + margin;
                const fitsBelow = belowTop + menuHeight <= viewportBottom;
                const fitsAbove = aboveTop >= viewportTop;
                menu.style.top = `${(fitsBelow || !fitsAbove) ? belowTop : aboveTop}px`;

                // Each is in the menu's markup.
                const valuesHost = /** @type {HTMLElement} */ (menu.querySelector('[data-role="values"]'));
                const renderValues = (needle = '') => {
                    const q = needle.trim().toLowerCase();
                    valuesHost.innerHTML = '';
                    options
                        .filter((v) => columnValueMatches(kind, v, q))
                        .forEach((raw) => {
                            const item = document.createElement('label');
                            item.className = 'election-filter-menu__value';
                            item.innerHTML = `<input type="checkbox" ${selected.has(raw) ? 'checked' : ''}><span>${this.escapeHtml(raw || '(Blank)')}</span>`;
                            const cb = /** @type {HTMLInputElement} */ (item.querySelector('input'));
                            cb.addEventListener('change', () => {
                                if (cb.checked) selected.add(raw);
                                else selected.delete(raw);
                            });
                            valuesHost.appendChild(item);
                        });
                };
                renderValues();

                const search = /** @type {HTMLInputElement | null} */ (menu.querySelector('.election-filter-menu__search'));
                search?.addEventListener('input', () => renderValues(search.value || ''));
                menu.addEventListener('click', (event) => {
                    const btn = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('button[data-action]'));
                    if (!btn) return;
                    const action = btn.dataset['action'];
                    if (action === 'sort-asc') {
                        state.sort.key = key;
                        state.sort.dir = 'asc';
                        applyState();
                        closeMenu();
                    } else if (action === 'sort-desc') {
                        state.sort.key = key;
                        state.sort.dir = 'desc';
                        applyState();
                        closeMenu();
                    } else if (action === 'reset-sort') {
                        state.sort.key = null;
                        state.sort.dir = 'default';
                        applyState();
                        closeMenu();
                    } else if (action === 'select-all') {
                        options.forEach((v) => selected.add(v));
                        renderValues(search?.value || '');
                    } else if (action === 'deselect-all') {
                        selected.clear();
                        renderValues(search?.value || '');
                    } else if (action === 'clear-filter') {
                        state.filters.delete(key);
                        applyState();
                        closeMenu();
                    } else if (action === 'apply') {
                        if (selected.size === 0 || selected.size === options.length) state.filters.delete(key);
                        else state.filters.set(key, new Set(selected));
                        applyState();
                        closeMenu();
                    }
                });

                state.documentClickHandler = (event) => {
                    if (!state.activeMenu) return;
                    if (state.activeMenu.contains(/** @type {Node | null} */ (event.target))) return;
                    if (state.activeMenuBtn && state.activeMenuBtn.contains(/** @type {Node | null} */ (event.target))) return;
                    closeMenu();
                };
                document.addEventListener('click', state.documentClickHandler);
            };

            headers.forEach((th, idx) => {
                const label = th.innerHTML;
                th.innerHTML = '';
                const wrap = document.createElement('div');
                wrap.className = 'election-th-controls';
                const labelSpan = document.createElement('span');
                labelSpan.className = 'election-th-label';
                labelSpan.innerHTML = label;
                wrap.appendChild(labelSpan);

                const actions = document.createElement('span');
                actions.className = 'election-th-actions';
                const menuBtn = document.createElement('button');
                menuBtn.type = 'button';
                menuBtn.className = 'election-th-btn';
                menuBtn.setAttribute('data-table-filter-sort-btn', '1');
                menuBtn.setAttribute('aria-label', `Sort or filter by ${labelSpan.textContent.trim() || 'this column'}`);
                menuBtn.setAttribute('title', `Sort or filter by ${labelSpan.textContent.trim() || 'this column'}`);
                menuBtn.innerHTML = '&#8645;';
                menuBtn.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (state.activeMenu && state.activeMenuBtn === menuBtn) closeMenu();
                    else openMenuForColumn(idx, menuBtn);
                });
                actions.appendChild(menuBtn);
                wrap.appendChild(actions);
                th.appendChild(wrap);
            });

            scrollContainer.addEventListener('scroll', () => {
                const scrollBottom = scrollContainer.scrollTop + scrollContainer.clientHeight;
                const threshold = scrollContainer.scrollHeight - 50;
                if (scrollBottom < threshold) return;
                if (state.renderedCount >= state.filteredFeatures.length) return;
                state.renderedCount = Math.min(state.renderedCount + renderBatchSize, state.filteredFeatures.length);
                renderVisibleRows();
            }, { passive: true });

            tbody.addEventListener('click', (event) => {
                const link = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('.catalogue-detail__attr-link'));
                if (link) {
                    event.preventDefault();
                    event.stopPropagation();
                    const detailId = link.dataset['featureDetailId'];
                    if (detailId) this.showFeatureDetailInCatalogue(detailId);
                    return;
                }

                const row = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('.catalogue-detail__attr-tr--interactive'));
                if (!row) return;
                const featureIndex = Number(row.dataset['featureIndex']);
                const featureName = row.dataset['featureName'] || '';
                const bbox = (row.dataset['featureBbox'] || '').split(',').map(Number).filter(Number.isFinite);
                const featureId = row.dataset['featureId'] || '';
                const feature = state.allFeatures.find((entry) => entry.index === featureIndex)?.feature;
                this.focusFeatureFromTable(
                    map,
                    feature,
                    Number.isFinite(featureIndex) ? featureIndex : featureId,
                    featureName,
                    bbox.length === 4 ? bbox : null
                );
            });

            applyState();

        } catch (err) {
            console.warn('[UIController] Failed to load attribute schema:', err);
            attrTableBody.innerHTML = `<div class="catalogue-detail__attr-error">Failed to load attributes</div>`;
        }
    }

    /** @param {boolean} [addToHistory] */
    showCatalogueListView(addToHistory = false) {
        this._rememberDetailViewState();
        this._currentDetailViewKey = null;
        // Leaving a Details page: the list opens at its map's row, not at the top (Phelim Birch, 27 Nov 2026).
        const returnMapId = this.catalogueView === 'detail' ? this._returnMapId : null;
        this._returnMapId = null;
        this.catalogueView = 'list';
        this._catalogueBookView = null;

        const nav = document.getElementById('catalogueNav');
        const listView = document.getElementById('catalogueListView');
        const detailView = document.getElementById('catalogueDetailView');

        if (!nav || !listView || !detailView) return;

        if (addToHistory) {
            const current = this.catalogueHistory[this.catalogueHistoryIndex];
            if (!current || current.type !== 'list') {
                this._pushCatalogueHistoryEntry({ type: 'list' });
            }
        }

        // Show list, hide detail
        listView.classList.remove('hidden');
        detailView.classList.add('hidden');
        const rendered = this.requestFlatViewRender(this._lastMapListOptions || {}, { defer: this.isMobile });
        if (returnMapId) {
            rendered.then(() => {
                if (this.catalogueView === 'list' && catalogueNextRequested()) this._catalogueNext?.returnToMap?.(returnMapId);
            });
        }
        this.updateCatalogueNavButtons();
    }

    catalogueGoBack() {
        // Special case: when viewing the Tables tab, "back" returns to the
        // Catalogue tab regardless of the catalogue history stack.
        const tablesContent = /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="tables"]');
        if (tablesContent && !tablesContent.classList.contains('pane-tab-content--hidden')) {
            this.showTab('catalogue');
            this.updateCatalogueNavButtons();
            return;
        }
        if (this.catalogueHistoryIndex > 0) {
            this.catalogueHistoryIndex--;
            const entry = /** @type {import("./ui-controller-types.js").CatalogueHistoryEntry} */ (this.catalogueHistory[this.catalogueHistoryIndex]);
            this._applyCatalogueHistoryEntry(entry);
        }
        this.updateCatalogueNavButtons();
    }

    catalogueGoForward() {
        if (this.catalogueHistoryIndex < this.catalogueHistory.length - 1) {
            this.catalogueHistoryIndex++;
            const entry = /** @type {import("./ui-controller-types.js").CatalogueHistoryEntry} */ (this.catalogueHistory[this.catalogueHistoryIndex]);
            this._applyCatalogueHistoryEntry(entry);
        }
        this.updateCatalogueNavButtons();
    }

    /**
     * Apply one history entry. Extracted from catalogueGoBack/GoForward, which held two
     * byte-identical copies of this dispatch -- so a new entry type had to be added in
     * both, and the History list below would have made it a third.
     */
    /** @param {CatalogueHistoryEntry} entry */
    _applyCatalogueHistoryEntry(entry) {
        if (!entry) return;
        if (entry.type === 'tab') {
            this.showTab(entry.tabId || 'catalogue');
        } else if (entry.type === 'list') {
            this.showCatalogueListView(false);
        } else if (entry.type === 'book-viewer') {
            // An entry of each type carries its own id.
            this.openCatalogueBookViewer(/** @type {string} */ (entry.bookId), entry.format || 'pdf', false);
        } else if (entry.type === 'detail') {
            this.showCatalogueDetailView(/** @type {string} */ (entry.mapId), false);
        } else if (entry.type === 'feature-detail') {
            this.showFeatureDetailInCatalogue(/** @type {string} */ (entry.detailId), false);
        } else if (entry.type === 'election-entity-detail') {
            this.showElectionEntityDetailInCatalogue(/** @type {string} */ (entry.detailId), false);
        }
    }

    /** A human label for a history entry. Falls back to the id rather than to nothing. */
    /** @param {CatalogueHistoryEntry} entry */
    _catalogueHistoryLabel(entry) {
        if (!entry) return '';
        switch (entry.type) {
            case 'list': return 'Catalogue';
            case 'tab': return entry.tabId ? entry.tabId.charAt(0).toUpperCase() + entry.tabId.slice(1) : 'Catalogue';
            case 'book-viewer': return `Book: ${entry.bookId || ''}`;
            case 'detail': {
                const map = dataService.getMapById?.(entry.mapId);
                return map?.name || entry.mapId || 'Map';
            }
            case 'feature-detail': return `Feature: ${entry.detailId || ''}`;
            case 'election-entity-detail': return `Election: ${entry.detailId || ''}`;
            default: return entry.type || 'Entry';
        }
    }

    /**
     * The History list.
     *
     * #catalogueHistory is a VISIBLE button in index.html titled "History", and until
     * 2026-08-23 its entire body was a console.log -- so it had never done anything a
     * user could see. The entries already existed and back/forward already worked; only
     * the list was missing.
     *
     * A dismissible popup anchored to the button, not a modal: this is a navigation
     * shortcut rather than a task, so it must not trap focus or demand dismissal before
     * anything else can happen. Escape and outside-click close it, and focus returns to
     * the button rather than falling to <body>.
     */
    showCatalogueHistory() {
        const button = document.getElementById('catalogueHistory');
        if (!button) return;

        const existing = document.getElementById('catalogueHistoryPopup');
        if (existing) { existing.remove(); button.setAttribute('aria-expanded', 'false'); return; }

        // The map app keeps the reader's real steps (layers added, elections opened, places in
        // the catalogue) as browser history entries; when it offers them, list those. The
        // catalogue's own list held one "Catalogue" entry in the rebuilt catalogue, so the
        // popup said nothing useful (UX review 2026-10-30, #17).
        const nav = this.getNavigationHistory?.();
        // The app's steps (each with its label) or the catalogue's own entries.
        /** @type {Array<Partial<CatalogueHistoryEntry> & { label?: string }>} */
        const entries = nav ? nav.entries : (this.catalogueHistory || []);
        const currentIndex = nav ? nav.index : this.catalogueHistoryIndex;
        /** @param {Partial<CatalogueHistoryEntry> & { label?: string }} entry */
        const labelOf = (entry) => (nav ? entry.label : this._catalogueHistoryLabel(/** @type {CatalogueHistoryEntry} */ (entry)));
        const popup = document.createElement('div');
        popup.id = 'catalogueHistoryPopup';
        popup.className = 'catalogue-history-popup';
        popup.setAttribute('role', 'dialog');
        popup.setAttribute('aria-label', 'Catalogue history');

        if (!entries.length) {
            popup.innerHTML = '<p class="catalogue-history-popup__empty">Nothing visited yet.</p>';
        } else {
            // Most recent first: the reason to open a history list is almost always to
            // step back one or two places, not to return to the beginning.
            const items = entries.map((entry, index) => {
                const current = index === currentIndex;
                return `<li><button type="button" class="catalogue-history-popup__item${current ? ' catalogue-history-popup__item--current' : ''}"`
                    + ` data-history-index="${index}"${current ? ' aria-current="true"' : ''}>`
                    + `${this.escapeHtml(labelOf(entry))}</button></li>`;
            }).reverse().join('');
            popup.innerHTML = `<ul class="catalogue-history-popup__list">${items}</ul>`;
        }

        button.setAttribute('aria-expanded', 'true');
        (button.parentElement || document.body).appendChild(popup);

        const close = () => {
            popup.remove();
            button.setAttribute('aria-expanded', 'false');
            document.removeEventListener('keydown', onKey, true);
            document.removeEventListener('pointerdown', onOutside, true);
            button.focus();
        };
        /** @param {KeyboardEvent} event */
        const onKey = (event) => { if (event.key === 'Escape') { event.preventDefault(); close(); } };
        /** @param {Event} event */
        const onOutside = (event) => {
            if (!popup.contains(/** @type {Node | null} */ (event.target)) && event.target !== button) close();
        };
        document.addEventListener('keydown', onKey, true);
        document.addEventListener('pointerdown', onOutside, true);

        popup.addEventListener('click', (event) => {
            const item = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest?.('[data-history-index]'));
            if (!item) return;
            const index = Number(item.dataset['historyIndex']);
            if (!Number.isInteger(index) || index < 0 || index >= entries.length) return;
            if (nav) {
                close();
                if (index !== currentIndex) this.goToNavigationEntry?.(index);
                return;
            }
            this.catalogueHistoryIndex = index;
            // Without the app's steps, the entries are the catalogue's own.
            this._applyCatalogueHistoryEntry(/** @type {CatalogueHistoryEntry} */ (entries[index]));
            this.updateCatalogueNavButtons();
            close();
        });

        /** @type {ViewElement | null} */ (popup.querySelector('.catalogue-history-popup__item'))?.focus();
    }

    updateCatalogueNavButtons() {
        const backBtn = document.getElementById('catalogueBack');
        const forwardBtn = document.getElementById('catalogueForward');

        // When the Tables tab is active, the back button always returns to the
        // Catalogue tab — force-enable it regardless of catalogue history depth.
        const tablesContent = /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="tables"]');
        const onTables = tablesContent && !tablesContent.classList.contains('pane-tab-content--hidden');

        if (backBtn) {
            /** @type {HTMLButtonElement} */ (backBtn).disabled = onTables ? false : this.catalogueHistoryIndex <= 0;
        }
        if (forwardBtn) {
            /** @type {HTMLButtonElement} */ (forwardBtn).disabled = this.catalogueHistoryIndex >= this.catalogueHistory.length - 1;
        }
        this.updateCatalogueHomeButton();
    }

    setupTabSwitching() {
        const tabs = /** @type {HtmlRoot} */ (document).querySelectorAll('.pane-tab');


        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const tabId = /** @type {HTMLElement} */ (tab).dataset['tab'];
                this.showTab(/** @type {string} */ (tabId));
            });
        });

        // Delegated handler for in-content tab links (e.g. the Tables top-link
        // in the catalogue TOC, which is re-rendered dynamically).
        document.addEventListener('click', (e) => {
            const trigger = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('[data-tab-target]'));
            if (!trigger) return;
            e.preventDefault();
            this.showTab(/** @type {string} */ (trigger.dataset['tabTarget']));
        });
    }

    /** @param {string} tabId */
    showTab(tabId) {
        const tabs = /** @type {HtmlRoot} */ (document).querySelectorAll('.pane-tab');
        const tabContents = /** @type {HtmlRoot} */ (document).querySelectorAll('.pane-tab-content');

        // Update active tab
        tabs.forEach(t => {
            const isActive = /** @type {HTMLElement} */ (t).dataset['tab'] === tabId;
            t.classList.toggle('pane-tab--active', isActive);
            t.setAttribute('aria-selected', isActive ? 'true' : 'false');
        });

        // Show/hide content areas using the correct CSS class
        tabContents.forEach(content => {
            const contentTab = /** @type {HTMLElement} */ (content).dataset['tabContent'];
            const isActive = contentTab === tabId;
            content.classList.toggle('pane-tab-content--hidden', !isActive);
        });

        // Move the catalogue sticky shell (search + nav buttons) into the active
        // tab when switching to Tables, so it stays visible there. Move it back
        // to the catalogue tab for any other tab.
        this.moveCatalogueShellForTab(tabId);

        // Refresh nav button enabled state — back button is force-enabled on Tables.
        this.updateCatalogueNavButtons();
        this.updateCatalogueHomeButton();

        // Initialize Explore tab on first view
        if (tabId === 'explore') {
            this.initializeExplore();
        }

        // Initialize Tables tab on first view
        if (tabId === 'tables') {
            this.initializeTables();
        }

        if (tabId === 'catalogue') {
            this.ensureMobileCatalogueReady();
        }
    }

    /** @param {string} tabId */
    moveCatalogueShellForTab(tabId) {
        const shell = /** @type {HtmlRoot} */ (document).querySelector('.catalogue-sticky-shell');
        if (!shell) return;
        if (tabId === 'tables') {
            const tablesContent = /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="tables"]');
            if (tablesContent && shell.parentElement !== tablesContent) {
                tablesContent.insertBefore(shell, tablesContent.firstChild);
            }
        } else {
            const catalogueContent = /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="catalogue"]');
            if (catalogueContent && shell.parentElement !== catalogueContent) {
                // Restore to its original position at the top of the catalogue tab.
                catalogueContent.insertBefore(shell, catalogueContent.firstChild);
            }
        }
    }

    setupCatalogueReturnTop() {
        const pane = /** @type {ViewElement | null} */ (/** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="catalogue"]'));
        if (!pane) return;
        this._cataloguePane = pane;
        pane.addEventListener('scroll', () => this.updateCatalogueHomeButton(), { passive: true });
        window.addEventListener('resize', () => this.updateCatalogueHomeButton());
        this.updateCatalogueHomeButton();
    }

    isOnMainCataloguePage() {
        const listView = document.getElementById('catalogueListView');
        const detailView = document.getElementById('catalogueDetailView');
        return !!listView
            && !!detailView
            && !listView.classList.contains('hidden')
            && detailView.classList.contains('hidden')
            && !this._catalogueBookView;
    }

    /** @param {boolean} isActive */
    _applyCatalogueBookViewerChrome(isActive) {
        const statsEl = document.getElementById('filterStats');
        const categoryPillsContainer = /** @type {HtmlRoot} */ (document).querySelector('.category-pills-container');
        const providerPillsContainer = /** @type {HtmlRoot} */ (document).querySelector('.provider-pills-container');
        if (statsEl) statsEl.classList.toggle('hidden', !!isActive);
        if (categoryPillsContainer) categoryPillsContainer.classList.toggle('hidden', true);
        if (providerPillsContainer) providerPillsContainer.classList.toggle('hidden', true);
    }

    /** @param {Book} book */
    _buildBookCardHtml(book) {
        const category = (this.booksData?.categories || []).find(cat => cat.id === book.category) || null;
        const fallbackLabel = this._getBookThumbnailFallbackLabel(book);
        const pdfViewButton = book.file
            ? `<button type="button" class="btn btn--sm btn--primary book-card__btn" data-book-view="${this.escapeHtml(book.id)}" data-book-format="pdf">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
                    </svg>
                    View
                </button>`
            : '';
        const markdownViewButton = book.markdownFile
            ? `<button type="button" class="btn btn--sm btn--outline book-card__btn" data-book-view="${this.escapeHtml(book.id)}" data-book-format="markdown"${book.transcriptionNotice ? ` title="${this.escapeHtml(book.transcriptionNotice)}"` : ''}>Markdown</button>`
            : '';
        return `
            ${this.renderBookThumbnail(book, category, fallbackLabel)}
            <div class="book-card__content">
                <h4 class="book-card__title">${this.escapeHtml(book.title)}</h4>
                <p class="book-card__meta"><span class="book-card__author">${this.escapeHtml((book.authors || []).join(', '))}</span><span class="book-card__date">${this.escapeHtml(book.dateDisplay || book.date || '')}</span></p>
                <div class="book-card__actions">
                    ${pdfViewButton}
                    ${markdownViewButton}
                    ${book.archiveUrl ? `<a href="${book.archiveUrl}" target="_blank" rel="noopener" class="btn btn--sm btn--outline book-card__btn">Archive.org</a>` : ''}
                </div>
            </div>
        `;
    }

    /** @param {Book} book @param {{ name?: string, description?: string } | null | undefined} category @param {string | undefined} query */
    _bookMatchesSearch(book, category, query) {
        const q = String(query || '').trim().toLowerCase();
        if (!q) return true;
        const haystacks = [
            book?.title || '',
            (book?.authors || []).join(' '),
            (book?.keywords || []).join(' '),
            category?.name || '',
            category?.description || '',
            'books',
            'book',
            'documents',
            'document'
        ];
        return haystacks.some(value => String(value || '').toLowerCase().includes(q));
    }

    /** @param {Book} book */
    _getBookThumbnailFallbackLabel(book) {
        const id = String(book?.id || '');
        if (id.startsWith('ni-acts-')) return 'Acts';
        if (id.startsWith('ni-sro-')) return 'SRO';
        return 'Book';
    }

    /** @param {Book} book */
    async _getBookMarkdownText(book) {
        if (!book?.markdownFile) return '';
        if (this._bookMarkdownCache.has(book.markdownFile)) {
            return /** @type {string} */ (this._bookMarkdownCache.get(book.markdownFile));
        }
        const response = await fetch(/** @type {string} */ (book.markdownFile));
        if (!response.ok) throw new Error(`Failed to load Markdown (${response.status})`);
        const text = await response.text();
        this._bookMarkdownCache.set(book.markdownFile, text);
        return text;
    }

    /** @param {Book} book @param {string} format @param {string} [markdownText] */
    _renderCatalogueBookViewer(book, format, markdownText = '') {
        const title = this.escapeHtml(book.title || '');
        const authorLine = this.escapeHtml((book.authors || []).join(', '));
        const dateLine = this.escapeHtml(book.dateDisplay || book.date || '');
        const safeNotice = this.escapeHtml(book.transcriptionNotice || 'Markdown version may contain inaccuracies and errors.');
        const isMarkdown = format === 'markdown';
        const pdfDisabled = !book.file ? ' disabled' : '';
        const mdDisabled = !book.markdownFile ? ' disabled' : '';
        const viewportHtml = isMarkdown
            ? `<div class="catalogue-book-viewer__markdown-viewport"><pre class="catalogue-book-viewer__markdown-text">${this.escapeHtml(markdownText || '')}</pre></div>`
            : `<iframe class="catalogue-book-viewer__frame" src="${this.escapeHtml(book.file || '')}" title="${title} PDF viewer"></iframe>`;

        return `
            <div class="catalogue-book-viewer">
                <div class="catalogue-book-viewer__header">
                    <div class="catalogue-book-viewer__meta">
                        <button type="button" class="btn btn--sm btn--outline catalogue-book-viewer__back" data-book-view-close="1">Back</button>
                        <div class="catalogue-book-viewer__titleblock">
                            <h3 class="catalogue-book-viewer__title">${title}</h3>
                            ${authorLine ? `<div class="catalogue-book-viewer__subtitle">${authorLine}</div>` : ''}
                            ${dateLine ? `<div class="catalogue-book-viewer__subtitle">${dateLine}</div>` : ''}
                        </div>
                    </div>
                    <div class="catalogue-book-viewer__toolbar">
                        <div class="catalogue-book-viewer__format-toggle" role="tablist" aria-label="Book format">
                            <button type="button" class="btn btn--sm ${!isMarkdown ? 'btn--primary' : 'btn--outline'}" data-book-view-format="pdf"${pdfDisabled}>PDF</button>
                            <button type="button" class="btn btn--sm ${isMarkdown ? 'btn--primary' : 'btn--outline'}" data-book-view-format="markdown"${mdDisabled}>Markdown</button>
                        </div>
                        <div class="catalogue-book-viewer__actions">
                            ${book.file ? `<a href="${book.file}" target="_blank" rel="noopener" class="btn btn--sm btn--outline">Open PDF</a>` : ''}
                            ${book.file ? `<a href="${book.file}" download class="btn btn--sm btn--outline">Download PDF</a>` : ''}
                            ${book.markdownFile ? `<a href="${book.markdownFile}" target="_blank" rel="noopener" class="btn btn--sm btn--outline">Open Markdown</a>` : ''}
                            ${book.markdownFile ? `<a href="${book.markdownFile}" download class="btn btn--sm btn--outline">Download Markdown</a>` : ''}
                            ${book.archiveUrl ? `<a href="${book.archiveUrl}" target="_blank" rel="noopener" class="btn btn--sm btn--outline">Archive.org</a>` : ''}
                        </div>
                    </div>
                    ${book.markdownFile ? `<p class="catalogue-book-viewer__notice">${safeNotice}</p>` : ''}
                </div>
                <div class="catalogue-book-viewer__viewport">
                    ${viewportHtml}
                </div>
            </div>
        `;
    }

    /** @param {string} bookId @param {string} [format] @param {boolean} [addToHistory] */
    async openCatalogueBookViewer(bookId, format = 'pdf', addToHistory = true) {
        const book = dataService.getBookById(bookId);
        if (!book) return;
        const targetFormat = (format === 'markdown' && book.markdownFile) ? 'markdown' : 'pdf';
        this._catalogueBookView = { bookId, format: targetFormat };
        this.catalogueView = 'list';

        const listView = document.getElementById('catalogueListView');
        const detailView = document.getElementById('catalogueDetailView');
        if (listView) listView.classList.remove('hidden');
        if (detailView) detailView.classList.add('hidden');

        if (addToHistory) {
            const current = this.catalogueHistory[this.catalogueHistoryIndex];
            if (!current || current.type !== 'book-viewer' || current.bookId !== bookId || current.format !== targetFormat) {
                this._pushCatalogueHistoryEntry({ type: 'book-viewer', bookId, format: targetFormat });
            }
        }

        await this.renderFlatView(this._lastMapListOptions || {});
        this.updateCatalogueNavButtons();
    }

    scrollCatalogueToTop() {
        const pane = this._cataloguePane || /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="catalogue"]');
        if (!pane) return;
        pane.scrollTo({ top: 0, behavior: 'smooth' });
    }

    updateCatalogueHomeButton() {
        const homeBtn = document.getElementById('catalogueHome');
        if (!homeBtn) return;
        const onMain = this.isOnMainCataloguePage();
        homeBtn.classList.toggle('catalogue-home--top', onMain);
        homeBtn.title = onMain ? 'Return to top' : 'Back to main catalogue';
        homeBtn.setAttribute('aria-label', onMain ? 'Return to top' : 'Back to main catalogue');
        homeBtn.innerHTML = onMain
            ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="7 17 12 12 17 17"></polyline><polyline points="7 11 12 6 17 11"></polyline></svg>`
            : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></svg>`;
    }

    setupSplitToggle() {
        const buttons = /** @type {HtmlRoot} */ (document).querySelectorAll('.split-toggle__btn');
        buttons.forEach(btn => {
            btn.addEventListener('click', () => {
                const action = /** @type {HTMLElement} */ (btn).dataset['action'];
                if (action) this.setSplitState(action);
            });
        });
        this.updateSplitState();

        // Setup split-pane dragging
        this.setupSplitDrag();

        // Setup mobile toggle button
        this.setupMobileToggle();
    }

    setupMobileToggle() {
        const toggleBtn = document.getElementById('mobileToggle');
        if (!toggleBtn) return;

        toggleBtn.addEventListener('click', () => {
            // Toggle between map-full and info-full
            if (this.currentStateId === 'info-full') {
                this.setSplitState('map-full');
            } else {
                this.setSplitState('info-full');
            }
            // Invalidate Leaflet map size after transition
            setTimeout(() => {
                if (window.mapController?.map) {
                    window.mapController.map.invalidateSize();
                }
            }, 350);
        });
    }

    /** Removes the listeners the controller put on document and its containers, and the catalogue's (R8). */
    dispose() {
        this.lifecycle.abort();
        this._catalogueSplit?.dispose();
        this._catalogueNext?.dispose();
    }

    setupSplitDrag() {
        const splitDrag = document.getElementById('splitDrag');
        const appMain = /** @type {HtmlRoot} */ (document).querySelector('.app-main');

        if (!splitDrag || !appMain) return;

        let isDragging = false;


        /** @param {MouseEvent | TouchEvent} e */
        const getPosition = (e) => {
            const clientX = /** @type {TouchEvent} */ (e).touches ? /** @type {Touch} */ (/** @type {TouchEvent} */ (e).touches[0]).clientX : /** @type {MouseEvent} */ (e).clientX;
            const rect = appMain.getBoundingClientRect();
            let percent = ((clientX - rect.left) / rect.width) * 100;

            // 5px protection buffer on edges
            const minPercent = (5 / rect.width) * 100;
            const maxPercent = 100 - minPercent;

            return Math.max(minPercent, Math.min(maxPercent, percent));
        };

        // The split position is set on the SHELL rather than on .app-main.
        //
        // .app-main is the two-column grid, so setting it there looks right and is where
        // this used to write. But the election results pane sits BESIDE .app-main, not
        // inside it, and a custom property does not reach a sibling -- so the pane could
        // never align to the map column and spanned the full width instead. Writing to the
        // shell lets both resolve it; .app-main inherits the value unchanged.
        /** @type {HTMLElement} */
        const splitHost = document.body.classList.contains('app-shell')
            ? document.body
            : (/** @type {ViewElement | null} */ (appMain.closest('.app-shell')) || document.body);

        /** @param {MouseEvent | TouchEvent} e */
        const startDrag = (e) => {
            isDragging = true;

            document.body.classList.add('split-dragging');
            e.preventDefault();
        };

        /** @param {MouseEvent | TouchEvent} e */
        const doDrag = (e) => {
            if (!isDragging) return;

            const position = getPosition(e);
            splitHost.style.setProperty('--split-position', `${position}%`);

            // Update state based on position
            if (position < 10) {
                this.currentStateId = 'map-full';
            } else if (position < 30) {
                this.currentStateId = 'map-75';
            } else if (position < 60) {
                this.currentStateId = 'balanced';
            } else if (position < 85) {
                this.currentStateId = 'info-75';
            } else {
                this.currentStateId = 'info-full';
            }
        };

        const endDrag = () => {
            if (!isDragging) return;

            isDragging = false;
            document.body.classList.remove('split-dragging');

            // Save preference
            this.savePreference();

            // Invalidate map size
            if (this.onSplitChange) {
                this.onSplitChange(this.currentStateId);
            }

            // Notify Leaflet to resize
            setTimeout(() => {
                if (window.mapController?.map) {
                    window.mapController.map.invalidateSize();
                }
            }, 50);
        };

        // Mouse events
        splitDrag.addEventListener('mousedown', startDrag);
        document.addEventListener('mousemove', doDrag, { signal: this.lifecycle.signal });
        document.addEventListener('mouseup', endDrag, { signal: this.lifecycle.signal });

        // Touch events for mobile
        splitDrag.addEventListener('touchstart', startDrag, { passive: false });
        document.addEventListener('touchmove', doDrag, { passive: true, signal: this.lifecycle.signal });
        document.addEventListener('touchend', endDrag, { signal: this.lifecycle.signal });

        // Double-click to reset to balanced
        splitDrag.addEventListener('dblclick', () => {
            this.setSplitState('balanced');
            splitHost.style.setProperty('--split-position', '50%');
        });

        // With the rebuilt catalogue (test site only), the pane takes the width its content
        // needs rather than half the screen: see packages/map/src/catalogue/split.js.
        if (catalogueNextRequested()) this._catalogueSplit = installSplit(this, { host: splitHost, splitDrag });
    }

    /** @param {string} stateId */
    setSplitState(stateId) {
        const allowedStates = this.getAllowedStates();
        if (!allowedStates.find(s => s.id === stateId)) {
            stateId = allowedStates[0]?.id || 'balanced';
        }
        this.currentStateId = stateId;
        this.updateSplitState();
        // Said here, on a change of view, and not in updateSplitState: that also runs on every
        // resize and redraw, so the live region sat on "View changed to Split 50/50" and was
        // re-announced over the news a reader was waiting for ("… loaded", an error).
        const state = this.splitStates.find(s => s.id === stateId);
        if (state) this.announce(`View changed to ${state.label}`);
        this.savePreference();
        if (this.onSplitChange) this.onSplitChange(stateId);
        if (stateId === 'info-full') {
            this.ensureMobileCatalogueReady();
        }

        // Ensure Leaflet map resizes when it becomes visible
        if (stateId !== 'info-full') {
            setTimeout(() => {
                if (window.mapController?.map) {
                    window.mapController.map.invalidateSize();
                }
            }, 350);
        }
    }

    /** @param {number} [direction] */
    cycleSplitState(direction = 1) {
        const allowedStates = this.getAllowedStates();
        const currentIndex = allowedStates.findIndex(s => s.id === this.currentStateId);
        const nextIndex = (currentIndex + direction + allowedStates.length) % allowedStates.length;
        this.setSplitState(/** @type {(typeof allowedStates)[number]} */ (allowedStates[nextIndex]).id);
    }

    /** @returns {Array<{ id: string, label: string, mobileLabel?: string }>} */
    getAllowedStates() {
        // map-full first on a phone, so it is the default there (packages/map/src/ui-state-machines.mjs).
        // Each allowed id is one of the split states.
        if (this.isMobile) return /** @type {Array<{ id: string, label: string, mobileLabel?: string }>} */ (SPLIT_ALLOWED.mobile.map(id => this.splitStates.find(s => s.id === id)));
        return this.splitStates;
    }

    updateSplitState() {
        const shell = /** @type {HtmlRoot} */ (document).querySelector('.app-shell');
        if (!shell) return;
        const allowedStates = this.getAllowedStates();
        if (!allowedStates.find(s => s.id === this.currentStateId)) {
            this.currentStateId = allowedStates[0]?.id || 'balanced';
        }
        /** @type {HTMLElement} */ (shell).dataset['splitState'] = this.currentStateId;
        const buttons = /** @type {NodeListOf<ViewElement>} */ (/** @type {HtmlRoot} */ (document).querySelectorAll('.split-toggle__btn'));
        buttons.forEach(btn => {
            const isActive = btn.dataset['action'] === this.currentStateId;
            btn.classList.toggle('split-toggle__btn--active', isActive);
            const stateId = btn.dataset['action'];
            const isAllowed = allowedStates.some(s => s.id === stateId);
            btn.style.display = isAllowed ? '' : 'none';
        });
    }

    savePreference() {
        try {
            const pref = {
                desktop: this.isMobile ? null : this.currentStateId,
                mobile: this.isMobile ? this.currentStateId : null,
                last: this.currentStateId
            };
            const existing = JSON.parse(readStored(this.storageKey) || '{}');
            Object.assign(existing, pref);
            localStorage.setItem(this.storageKey, JSON.stringify(existing));
        } catch (err) { /* ignore */ }
    }

    loadPreference() {
        try {
            const pref = JSON.parse(localStorage.getItem(this.storageKey) || '{}');
            const key = this.isMobile ? 'mobile' : 'desktop';
            // On desktop, only use the explicit desktop preference (don't fall back to pref.last
            // which might be a mobile-only state like info-full or map-full)
            const saved = this.isMobile ? (pref[key] || pref.last) : pref[key];
            if (saved && this.getAllowedStates().some(s => s.id === saved)) {
                this.currentStateId = saved;
            }
        } catch (err) { /* use default */ }
    }

    /** @param {string} message */
    announce(message) {
        const announcer = document.getElementById('announcer');
        if (announcer) {
            announcer.textContent = '';
            requestAnimationFrame(() => { announcer.textContent = message; });
        }
    }

    async ensureThumbnailManifest() {
        if (this._thumbnailIds) return this._thumbnailIds;
        if (!this._thumbnailManifestPromise) {
            // The manifest stays on the origin deliberately: build-shared-shell-assets
            // regenerates it from the local directory on every build, so serving it from
            // R2 would let the list and the deploy drift apart. Only the images are on CDN.
            // Not 'force-cache': that serves a cached copy however old, so a deploy that
            // added thumbnails left returning visitors with blank rows.
            this._thumbnailManifestPromise = fetch('assets/thumbnails/manifest.json')
                .then((response) => response.ok ? response.json() : [])
                .then((ids) => {
                    this._thumbnailIds = new Set(Array.isArray(ids) ? ids.map(String) : []);
                    return this._thumbnailIds;
                })
                .catch((error) => {
                    console.warn('[UIController] Thumbnail manifest unavailable:', error);
                    this._thumbnailIds = new Set();
                    return this._thumbnailIds;
                });
        }
        return this._thumbnailManifestPromise;
    }

    async ensureFeatureCountManifest() {
        if (this._featureCountManifest) return this._featureCountManifest;
        if (!this._featureCountManifestPromise) {
            this._featureCountManifestPromise = fetch('data/database/map-feature-counts.json', { cache: 'force-cache' })
                .then((response) => response.ok ? response.json() : { counts: {} })
                .then((manifest) => {
                    /** @type {{ counts: Record<string, number>, [key: string]: unknown }} */
                    const loaded = manifest && typeof manifest === 'object' ? manifest : { counts: {} };
                    this._featureCountManifest = loaded;
                    if (!loaded.counts || typeof loaded.counts !== 'object') {
                        loaded.counts = {};
                    }
                    return loaded;
                })
                .catch((error) => {
                    console.warn('[UIController] Feature-count manifest unavailable:', error);
                    this._featureCountManifest = { counts: {} };
                    return this._featureCountManifest;
                });
        }
        return this._featureCountManifestPromise;
    }

    async ensureFeatureThumbnailManifest() {
        if (this._featureThumbnailManifest) return this._featureThumbnailManifest;
        if (!this._featureThumbnailManifestPromise) {
            this._featureThumbnailManifestPromise = fetch('data/database/feature-thumbnails/_manifest.json', { cache: 'force-cache' })
                .then((response) => response.ok ? response.json() : { maps: {} })
                .then((manifest) => {
                    /** @type {FeatureThumbnailManifest} */
                    const loaded = manifest && typeof manifest === 'object' ? manifest : { maps: {} };
                    this._featureThumbnailManifest = loaded;
                    if (!loaded.maps || typeof loaded.maps !== 'object') {
                        loaded.maps = {};
                    }
                    /** @type {Map<string, Set<string>>} */
                    const renderedIdsByMap = new Map();
                    this._featureThumbnailRenderedIdsByMap = renderedIdsByMap;
                    Object.entries(loaded.maps).forEach(([mapId, config]) => {
                        const ids = Array.isArray(config?.renderedAssetIds) ? config.renderedAssetIds.map(String) : [];
                        if (ids.length) renderedIdsByMap.set(String(mapId), new Set(ids));
                    });
                    return loaded;
                })
                .catch((error) => {
                    console.warn('[UIController] Feature-thumbnail manifest unavailable:', error);
                    /** @type {FeatureThumbnailManifest} */
                    const empty = { maps: {} };
                    this._featureThumbnailManifest = empty;
                    this._featureThumbnailRenderedIdsByMap = new Map();
                    return empty;
                });
        }
        return this._featureThumbnailManifestPromise;
    }

    /** @param {number[] | null | undefined} bbox */
    featureThumbnailBboxKey(bbox) {
        if (!Array.isArray(bbox) || bbox.length !== 4) return '';
        return bbox.map((value) => Number.isFinite(Number(value)) ? Number(value).toFixed(8) : '').join(',');
    }

    /** @param {unknown} value */
    featureThumbnailHash(value) {
        let hash = 0x811c9dc5;
        const input = String(value || '');
        for (let index = 0; index < input.length; index += 1) {
            hash ^= input.charCodeAt(index);
            hash = Math.imul(hash, 0x01000193);
        }
        return (hash >>> 0).toString(16).padStart(8, '0');
    }

    /** @param {string} mapId @param {string | number} featureName @param {number[] | null | undefined} bbox */
    featureThumbnailIdFor(mapId, featureName, bbox) {
        const safeMapId = String(mapId || 'feature')
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9._-]+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '') || 'feature';
        const hash = this.featureThumbnailHash(String(mapId || '') + '|' + String(featureName || '') + '|' + this.featureThumbnailBboxKey(bbox));
        return 'feature-' + safeMapId + '-' + hash;
    }

    /** @param {{ mapId?: string, bbox?: number[] | null, name?: string | undefined, id?: string | number | null | undefined }} result @param {MapRecord | null | undefined} map @param {string} featureName */
    getFeatureThumbnailForResult(result, map, featureName) {
        const mapId = String(result?.mapId || map?.id || '');
        const bbox = Array.isArray(result?.bbox) && result.bbox.length === 4 ? result.bbox : null;
        const manifestMap = this._featureThumbnailManifest?.maps?.[mapId] || null;
        const colour = manifestMap?.colour || map?.style?.fillColor || map?.style?.color || map?.['color'] || MAP_COLOURS.layer;
        const thumbnailId = this.featureThumbnailIdFor(mapId, featureName || result?.name || result?.id || '', bbox);
        const renderedIds = this._featureThumbnailRenderedIdsByMap?.get(mapId);
        if (renderedIds?.has(thumbnailId) && manifestMap?.renderedAssetBasePath) {
            const extensionMap = manifestMap.renderedAssetExtensionsById && typeof manifestMap.renderedAssetExtensionsById === 'object'
                ? manifestMap.renderedAssetExtensionsById
                : null;
            const extension = String(extensionMap?.[thumbnailId] || manifestMap.renderedAssetExtension || 'webp')
                .replace(/^\./, '')
                .replace(/[^a-z0-9]/gi, '') || 'webp';
            return {
                kind: 'rendered',
                thumbnailId,
                bbox,
                colour,
                url: manifestMap.renderedAssetBasePath + encodeURIComponent(thumbnailId) + '.' + extension
            };
        }
        return {
            kind: 'bbox-locator',
            thumbnailId,
            bbox,
            colour
        };
    }

    /** @param {string} id */
    hasThumbnailAsset(id) {
        if (!id || !this._thumbnailIds) return false;
        return this._thumbnailIds.has(String(id));
    }

    /** @param {string | MapRecord | null | undefined} mapOrId */
    getThumbnailId(mapOrId) {
        if (!mapOrId) return '';
        if (typeof mapOrId === 'string') return mapOrId;
        const own = mapOrId.cloneOf || mapOrId.id || '';
        if (!own || !this._thumbnailIds || this.hasThumbnailAsset(own)) return own;
        return this.getStandInThumbnailId(mapOrId) || own;
    }

    // A map with nothing to draw -- a placeholder for a series not yet digitised, like the
    // County Electoral Divisions of each year 1921-69 -- showed an empty box. It shows the
    // nearest-dated map of its own series instead (county-ed-1969-04-01 -> the 1957 one),
    // else a map of its category; the row's "To Be Added" badge still says what it is.
    /** @param {MapRecord | null | undefined} map */
    getStandInThumbnailId(map) {
        // Asked for only for a map in the catalogue.
        const id = String(/** @type {MapRecord} */ (map).id || '');
        /** @param {unknown} value */
        const stemOf = (value) => String(value).replace(/[-_]?\d{4}(?:-\d{2}(?:-\d{2})?)?$/, '');
        /** @param {unknown} value */
        const yearOf = (value) => Number((String(value).match(/(\d{4})(?:-\d{2}(?:-\d{2})?)?$/) || [])[1]) || null;
        if (!this._thumbnailStandIns) {
            /** @type {Map<string, string[]>} map ids by series stem */
            const byStem = new Map();
            /** @type {Map<string, string>} a map id by category */
            const byCategory = new Map();
            (dataService.maps?.maps || []).forEach((candidate) => {
                const cid = candidate.cloneOf || candidate.id;
                if (!cid || candidate.hidden || !this.hasThumbnailAsset(cid)) return;
                const stem = stemOf(candidate.id);
                if (!byStem.has(stem)) byStem.set(stem, []);
                /** @type {string[]} */ (byStem.get(stem)).push(cid);
                const category = candidate.category || '';
                if (category && !byCategory.has(category)) byCategory.set(category, cid);
            });
            /** @type {{ byStem: Map<string, string[]>, byCategory: Map<string, string> } | undefined} */
            this._thumbnailStandIns = { byStem, byCategory };
        }
        const { byStem, byCategory } = this._thumbnailStandIns;
        const series = byStem.get(stemOf(id)) || [];
        if (series.length) {
            const year = yearOf(id);
            if (!year) return series[0];
            return series.reduce((best, cid) => (Math.abs((yearOf(cid) || 0) - year) < Math.abs((yearOf(best) || 0) - year) ? cid : best));
        }
        return byCategory.get(/** @type {MapRecord} */ (map).category || '') || '';
    }

    /** @param {string | null | undefined} id @param {string} [sizeSuffix] */
    thumbnailPath(id, sizeSuffix = '') {
        const thumbId = String(id || '');
        if (!thumbId) return '';
        const candidate = `${thumbId}${sizeSuffix}`;
        if (this.hasThumbnailAsset(candidate)) {
            return cdnUrl(`assets/thumbnails/${this.escapeHtml(candidate)}.webp`);
        }
        return '';
    }

    /** @param {string | null | undefined} id @param {string} className @param {string} sizes @param {{ defer?: string, alt?: string, loading?: string }} [options] */
    renderThumbnailImage(id, className, sizes, options = {}) {
        const thumbId = String(id || '');
        const fullPath = this.thumbnailPath(thumbId);
        if (!fullPath) return '';

        const smallPath = this.thumbnailPath(thumbId, '-60');
        const srcset = smallPath
            ? ` data-thumbnail-srcset="${smallPath} 60w, ${fullPath} 120w"`
            : '';
        const deferAttr = options.defer === 'hover' ? ' data-thumbnail-defer="hover"' : '';
        return `<img class="${this.escapeHtml(className)}" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-thumbnail-src="${fullPath}"${srcset} sizes="${this.escapeHtml(sizes)}" alt="" loading="lazy"${deferAttr}>`;
    }

    /** @param {string | null | undefined} id @param {string} className @param {string} sizes */
    renderThumbnailZone(id, className, sizes) {
        const imageHtml = this.renderThumbnailImage(id, className, sizes);
        const missingClass = imageHtml ? '' : ' thumb-zone--missing';
        return `<div class="thumb-zone${missingClass}">${imageHtml}</div>`;
    }

    /** @param {MapRecord | null | undefined} map @returns {number | null} */
    getMapFeatureCount(map) {
        if (!map || !this._featureCountManifest?.counts) return null;
        const counts = this._featureCountManifest.counts;
        const candidates = [map.id, map.cloneOf, map['aliasOf'], map['sourceMapId']].filter(Boolean).map(String);
        for (const id of candidates) {
            const value = /** @type {number} */ (counts[id]);
            if (Number.isFinite(value)) return value;
        }
        return null;
    }

    /** @param {MapRecord | null | undefined} map @param {number | null} [count] */
    getMapFeatureUnitLabel(map, count = null) {
        const unit = String(map?.['featureUnit'] || map?.['featureType'] || map?.['unitName'] || '').trim();
        if (unit) return count === 1 ? unit.replace(/s$/i, '') : unit;
        const haystack = (String(map?.id || '') + ' ' + String(map?.name || '') + ' ' + String(map?.category || '')).toLowerCase();
        /** @type {Array<[RegExp, [string, string]]>} */
        const rules = [
            [/\bwards?\b/, ['Ward', 'Wards']],
            [/\bdea|district electoral area/, ['DEA', 'DEAs']],
            [/small area|\bsa\b/, ['Small Area', 'Small Areas']],
            [/super output area|\bsoa\b/, ['Super Output Area', 'Super Output Areas']],
            [/townland/, ['Townland', 'Townlands']],
            [/constituenc/, ['Constituency', 'Constituencies']],
            [/local government district|\blgd\b/, ['Local Government District', 'Local Government Districts']],
            [/electoral division|\bed\b|\bded\b/, ['Electoral Division', 'Electoral Divisions']],
            [/settlement/, ['Settlement', 'Settlements']],
            [/baron/, ['Barony', 'Baronies']],
            [/parish/, ['Parish', 'Parishes']]
        ];
        for (const [pattern, labels] of rules) {
            if (pattern.test(haystack)) return count === 1 ? labels[0] : labels[1];
        }
        return count === 1 ? 'feature' : 'features';
    }

    /** @param {MapRecord} map */
    renderMapProviderSummary(map) {
        // A layer built from other people's maps says what it was derived from (packages/core/src/credits.mjs).
        const providers = creditLine(Array.isArray(map?.provider) ? map.provider : [String(map?.provider || '')], derivedFromLines(map?.sourceCredits));
        const count = this.getMapFeatureCount(map);
        if (!Number.isFinite(count)) return providers;
        // Number.isFinite has passed the count.
        const countText = /** @type {number} */ (count).toLocaleString() + ' ' + this.getMapFeatureUnitLabel(map, count);
        return providers ? providers + ' - ' + countText : countText;
    }

    /** @param {Book} book @param {{ id?: string } | null | undefined} category @param {string} fallbackLabel */
    renderBookThumbnail(book, category, fallbackLabel) {
        const thumbId = `book-${book.id}`;
        const imageHtml = this.renderThumbnailImage(thumbId, 'book-card__thumbnail', '60px');
        const categoryClass = book.category ? ` book-card__thumbnail-fallback--${this.escapeHtml(book.category)}` : '';
        return `
            <div class="thumb-zone${imageHtml ? '' : ' thumb-zone--missing'}">
                <span class="book-card__thumb">
                    ${imageHtml}
                    <span class="book-card__thumbnail-fallback${categoryClass}"${imageHtml ? ' hidden' : ''}>
                        <span class="book-card__thumbnail-icon">${bookCategoryIcon(category)}</span>
                        <span class="book-card__thumbnail-label">${this.escapeHtml(fallbackLabel)}</span>
                    </span>
                </span>
            </div>`;
    }

    /** @param {string} id */
    renderTocThumbnail(id) {
        const thumbId = String(id || '');
        const smallPath = this.thumbnailPath(thumbId, '-60') || this.thumbnailPath(thumbId);
        const fullPath = this.thumbnailPath(thumbId);
        if (!smallPath) {
            return '<span class="catalogue-flat__toc-thumb catalogue-flat__toc-thumb--fallback"></span>';
        }
        const zoomHtml = fullPath
            ? `<span class="catalogue-flat__toc-thumbzoom" aria-hidden="true"><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-thumbnail-src="${fullPath}" data-thumbnail-defer="hover" alt="" loading="lazy"></span>`
            : '';
        return `<span class="catalogue-flat__toc-thumbwrap"><img class="catalogue-flat__toc-thumb" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-thumbnail-src="${smallPath}" alt="" loading="lazy">${zoomHtml}</span>`;
    }

    /** @param {ParentNode} [root] */
    hydrateLazyThumbnails(root = document) {
        const images = Array.from(/** @type {NodeListOf<HTMLImageElement>} */ (root.querySelectorAll('img[data-thumbnail-src]:not([data-thumbnail-hydrated])')))
            .filter((img) => img.dataset['thumbnailDefer'] !== 'hover');
        if (images.length === 0) return;

        /** @param {HTMLImageElement} img */
        const loadImage = (img) => this.loadLazyThumbnailImage(img);
        if (!('IntersectionObserver' in window)) {
            images.forEach(loadImage);
            return;
        }

        if (!this._thumbnailObserver) {
            /** @type {IntersectionObserver | null} */
            this._thumbnailObserver = new IntersectionObserver((entries) => {
                entries.forEach((entry) => {
                    if (!entry.isIntersecting) return;
                    /** @type {IntersectionObserver} */ (this._thumbnailObserver).unobserve(entry.target);
                    this.loadLazyThumbnailImage(/** @type {HTMLImageElement} */ (entry.target));
                });
            }, { rootMargin: '320px 0px' });
        }
        images.forEach((img) => /** @type {IntersectionObserver} */ (this._thumbnailObserver).observe(img));
    }

    /** @param {HTMLImageElement | null | undefined} img */
    loadLazyThumbnailImage(img) {
        if (!img || img.dataset['thumbnailHydrated'] === '1') return;
        const src = img.dataset['thumbnailSrc'];
        if (!src) return;
        const srcset = img.dataset['thumbnailSrcset'];
        if (srcset) img.srcset = srcset;
        img.src = src;
        img.dataset['thumbnailHydrated'] = '1';
    }

    /** @param {() => void} callback @param {number} [timeout] @returns {number} */
    scheduleIdleWork(callback, timeout = 120) {
        if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
            return window.requestIdleCallback(callback, { timeout });
        }
        // A browser without requestIdleCallback (Safari before 2024): the lib types every window as having it.
        return /** @type {Window} */ (window).setTimeout(callback, 0);
    }

    /** @param {number} index @param {number} [batchSize] */
    async yieldForCatalogueRender(index, batchSize = 8) {
        if (!this.isMobile && index % (batchSize * 2) !== batchSize * 2 - 1) return;
        if (index % batchSize !== batchSize - 1) return;
        await new Promise((/** @type {(value?: unknown) => void} */ resolve) => this.scheduleIdleWork(resolve, 80));
    }

    /** @param {MapListOptions} [options] @param {{ defer?: boolean }} [when] */
    requestFlatViewRender(options = {}, { defer = false } = {}) {
        if (this.shouldDeferMobileCatalogueRender()) {
            this.renderDeferredMobileCatalogueShell();
            return Promise.resolve(false);
        }
        this._pendingFlatRenderOptions = options || {};
        const renderPromise = new Promise((resolve) => {
            this._flatRenderResolvers.push(resolve);
        });
        /** @param {unknown} value */
        const resolveRender = (value) => {
            const resolvers = this._flatRenderResolvers.splice(0);
            resolvers.forEach(resolve => resolve(value));
        };
        const run = () => {
            this._flatRenderScheduled = false;
            const latestOptions = this._pendingFlatRenderOptions || {};
            this.renderFlatView(latestOptions).then(() => {
                this.restoreExpandedVariants();
                resolveRender(true);
            }).catch(error => {
                resolveRender(false);
                console.error('[UIController] Failed to render flat catalogue view', error);
            });
        };
        if (!defer) {
            run();
            return renderPromise;
        }
        if (this._flatRenderScheduled) return renderPromise;
        this._flatRenderScheduled = true;
        this.scheduleIdleWork(run, 350);
        return renderPromise;
    }

    shouldDeferMobileCatalogueRender() {
        if (!this.isMobile) return false;
        if (this.currentStateId === 'info-full') return false;
        if (this.catalogueView !== 'list') return false;
        if (this._catalogueBookView) return false;
        return true;
    }

    renderDeferredMobileCatalogueShell() {
        const flatView = document.getElementById('catalogueFlatView');
        if (!flatView) return;
        this.mobileCatalogue.to('deferred');
        this._flatRenderToken = Symbol('mobile-catalogue-deferred');
        flatView.innerHTML = '';
        flatView.dataset['rendered'] = 'deferred';
        flatView.dataset['mobileDeferred'] = 'true';
    }

    ensureMobileCatalogueReady() {
        if (!this.isMobile) return;
        if (this.currentStateId !== 'info-full') return;
        const flatView = document.getElementById('catalogueFlatView');
        if (!flatView) return;
        if (flatView.dataset['rendered'] === 'true') return;
        this.mobileCatalogue.to('released');
        delete flatView.dataset['mobileDeferred'];
        this.requestFlatViewRender(this._lastMapListOptions || {}, { defer: true });
    }

    /** @param {MapListOptions} [options] */
    shouldUseBoundedMobileCatalogue(options = {}) {
        if (!this.isMobile) return false;
        if (this._mobileCatalogueExpanded) return false;
        if (options.fullCatalogue) return false;
        if (this._catalogueBookView) return false;
        return true;
    }

    renderMobileCatalogueExpandControl() {
        if (!this.isMobile || this._mobileCatalogueExpanded) return '';
        return `<div class="catalogue-flat__mobile-more"><button type="button" class="btn btn--sm btn--outline" data-mobile-catalogue-full="1">Show more</button></div>`;
    }

    /** @param {HtmlElementRoot} container */
    bindFlatViewDelegates(container) {
        if (!container || container.dataset['flatDelegatesBound'] === 'true') return;
        container.dataset['flatDelegatesBound'] = 'true';
        container.addEventListener('click', (event) => this.handleFlatViewDelegatedClick(event), { signal: this.lifecycle.signal });
        container.addEventListener('mouseenter', (event) => this.handleFlatThumbnailMouseEnter(event), { capture: true, signal: this.lifecycle.signal });
        container.addEventListener('mouseleave', (event) => this.handleFlatThumbnailMouseLeave(event), { capture: true, signal: this.lifecycle.signal });
    }

    /** @param {unknown} value */
    normalizeCatalogueSearchText(value) {
        return String(value || '')
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, ' ')
            .trim();
    }

    /** @param {string} kind @returns {Promise<BrowseItem[]>} */
    async fetchCatalogueBrowseItems(kind) {
        if (this._catalogueSearchBrowseCache.has(kind)) return /** @type {Promise<BrowseItem[]>} */ (this._catalogueSearchBrowseCache.get(kind));
        const promise = fetch('data/browse/' + kind + '.json', { cache: 'force-cache' })
            .then(response => response.ok ? response.json() : { items: [] })
            .then(payload => Array.isArray(payload?.items) ? payload.items : [])
            .catch(() => []);
        this._catalogueSearchBrowseCache.set(kind, promise);
        return promise;
    }

    /** @param {string} kind @param {BrowseItem | null | undefined} item */
    buildCatalogueSearchBrowseUrl(kind, item) {
        if (item?.browseUrl) return item.browseUrl;
        const slug = String(item?.slug || item?.id || item?.key || '').replace(/^(party|person|source):/, '');
        if (!slug) return '';
        // A record type with a page of its own (the page-types registry) links to that page (the
        // address that previews as the record when shared); the others stay in Browse's hash.
        return pageType(kind) ? recordPagePath(kind, slug) : '/browse/#/' + kind + '/' + encodeURIComponent(slug);
    }

    /** @param {Record<string, unknown> & { title?: unknown, name?: unknown, id?: string | undefined, subtitle?: unknown, category?: unknown, provider?: unknown, keywords?: unknown, constituencies?: unknown, parties?: unknown, shortName?: unknown, knownAliases?: unknown, type: string }} input @returns {CatalogueSearchRecord} */
    makeCatalogueSearchRecord(input) {
        const title = String(input.title || input.name || input.id || '').trim();
        const subtitle = String(input.subtitle || input.category || '').trim();
        const provider = Array.isArray(input.provider) ? input.provider.join(', ') : String(input.provider || '').trim();
        const attributes = [];
        ['date', 'year', 'category', 'group', 'extent', 'status', 'description'].forEach(key => {
            const value = input[key];
            if (Array.isArray(value)) attributes.push(value.join(' '));
            else if (value !== undefined && value !== null) attributes.push(String(value));
        });
        if (Array.isArray(input.keywords)) attributes.push(input.keywords.join(' '));
        if (Array.isArray(input.constituencies)) attributes.push(input.constituencies.join(' '));
        if (Array.isArray(input.parties)) attributes.push(input.parties.map((/** @type {{ name?: string } | string} */ p) => /** @type {{ name?: string }} */ (p)?.name || p).join(' '));
        // A party is found by any of its names: "Official Unionist" finds the UUP (H8).
        if (input.shortName) attributes.push(String(input.shortName));
        if (Array.isArray(input.knownAliases)) attributes.push(input.knownAliases.join(' '));
        const text = [title, subtitle, provider, attributes.join(' ')].join(' ');
        return {
            ...input,
            title,
            subtitle,
            provider,
            searchText: this.normalizeCatalogueSearchText(text)
        };
    }

    async ensureCatalogueSearchIndex() {
        if (this._catalogueSearchIndex) return this._catalogueSearchIndex;
        if (!this._catalogueSearchIndexPromise) {
            this._catalogueSearchIndexPromise = (async () => {
                /** @type {CatalogueSearchRecord[]} */
                const records = [];
                const allMaps = /** @type {MapRecord[]} */ (dataService.getAllMaps()).filter(map => !map.hidden);
                allMaps.forEach(map => {
                    records.push(this.makeCatalogueSearchRecord({
                        type: 'map',
                        id: map.id,
                        mapId: map.id,
                        title: map.name || map.id,
                        subtitle: this.renderMapProviderSummary(map),
                        provider: map.provider,
                        category: map.category,
                        group: map.group,
                        date: map.date || map['dateRange'],
                        keywords: map.keywords,
                        description: map.description,
                        status: map.status,
                        thumbId: map.cloneOf || map.id,
                        url: '/browse/maps/' + encodeURIComponent(map.id),
                        actionLabel: map.status === 'not yet converted' ? 'Open details' : 'Load map'
                    }));
                });

                const browseKinds = [
                    ['elections', 'election', 'Election'],
                    ['parties', 'party', 'Party / label'],
                    ['persons', 'person', 'Person'],
                    ['sources', 'source', 'Source']
                ];
                const browsePayloads = await Promise.all(/** @type {Array<[string, string, string]>} */ (browseKinds).map(async ([kind, type, typeLabel]) => /** @type {[string, string, string, BrowseItem[]]} */ ([kind, type, typeLabel, await this.fetchCatalogueBrowseItems(kind)])));
                browsePayloads.forEach(([kind, type, typeLabel, items]) => {
                    items.forEach(item => {
                        // A party label linked to no election is a ballot-paper description or an
                        // OCR variant ("Ulster Unionist Farmer"), and it crowded the party out of
                        // its own search (UX review 2026-10-31, H8).
                        if (type === 'party' && item.relatedElectionCount !== undefined && !(Number(item.relatedElectionCount) > 0)) return;
                        records.push(this.makeCatalogueSearchRecord({
                            ...item,
                            type,
                            typeLabel,
                            id: item.id || item.key || item.slug,
                            title: item.title || item.name || item.id,
                            subtitle: item.subtitle || item.category || '',
                            provider: item.provider,
                            category: item.category,
                            date: item.date,
                            year: item.year,
                            keywords: item.keywords,
                            description: item.description,
                            body: item.body,
                            electionBody: item.body,
                            electionDate: item.date,
                            thumbId: type === 'election' ? item.thumbnailMapId : null,
                            url: this.buildCatalogueSearchBrowseUrl(kind, item)
                        }));
                    });
                });
                this._catalogueSearchIndex = records;
                return records;
            })();
        }
        return this._catalogueSearchIndexPromise;
    }

    /** @param {FeatureSearchResult} result @returns {CatalogueSearchRecord} */
    featureSearchResultToCatalogueRecord(result) {
        const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(result.mapId));
        const name = String(result.name || result.id || 'Unnamed feature');
        const rawFeatureId = result.id !== undefined && result.id !== null && String(result.id).trim() !== '' ? result.id : name;
        const featureId = String(rawFeatureId);
        const mapName = map?.name || result.mapId || 'Map feature';
        return this.makeCatalogueSearchRecord({
            type: 'feature',
            typeLabel: 'Feature',
            id: featureId,
            featureId,
            mapId: String(result.mapId || ''),
            title: name,
            subtitle: mapName,
            provider: map?.provider,
            category: map?.category,
            group: map?.group,
            bbox: Array.isArray(result.bbox) ? result.bbox : null,
            featureThumbnail: this.getFeatureThumbnailForResult(result, map, name)
        });
    }

    /**
     * @param {string} action
     * @param {string} label
     * @param {string} icon
     * @param {Record<string, unknown>} [dataset]
     * @param {{ disabled?: boolean, className?: string }} [options]
     */
    renderCatalogueSearchIconButton(action, label, icon, dataset = {}, options = {}) {
        /** @param {unknown} value */
        const esc = value => this.escapeHtml(value == null ? '' : String(value));
        const attrs = Object.entries(dataset)
            .filter(([, value]) => value !== undefined && value !== null)
            .map(([key, value]) => ` data-${key}="${esc(value)}"`)
            .join('');
        const disabled = options.disabled ? ' disabled' : '';
        const extraClass = options.className ? ' ' + esc(options.className) : '';
        return `<button type="button" class="btn btn--icon btn--xs catalogue-search__icon-btn${extraClass}" data-catalogue-search-action="${esc(action)}"${attrs} title="${esc(label)}" aria-label="${esc(label)}"${disabled}>${icon}</button>`;
    }

    /** @param {CatalogueSearchRecord} record */
    renderCatalogueSearchActionStrip(record) {
        /** @param {unknown} value */
        const esc = value => this.escapeHtml(value == null ? '' : String(value));
        const copyIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
        const downloadIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';

        if (record.type === 'map' && record.mapId && record['actionLabel'] !== 'Open details') {
            const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(record.mapId));
            const isLoaded = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(record.mapId) : false;
            const isVisible = this.onCheckMapVisible ? !!this.onCheckMapVisible(record.mapId) : isLoaded;
            const hasDownload = !!(map?.downloads?.fgb || map?.files?.fgb || map?.files?.geojson || this.getSourceDownloads(map || {}).length);
            return '<div class="catalogue-search__action-strip" data-search-kind="map" data-map-id="' + esc(record.mapId) + '">' +
                this.renderCatalogueSearchIconButton('toggle-map-visibility', isVisible ? 'Hide map' : 'Show map', this.getVisibilityButtonIcon(isVisible), { 'map-id': record.mapId }) +
                this.renderCatalogueSearchIconButton('toggle-map-load', isLoaded ? 'Unload map' : 'Load map', this.getLoadButtonIcon(isLoaded), { 'map-id': record.mapId }) +
                this.renderCatalogueSearchIconButton('copy-map-url', 'Copy map URL', copyIcon, { 'map-id': record.mapId }) +
                (hasDownload ? this.renderCatalogueSearchIconButton('download-map', 'Download map', downloadIcon, { 'map-id': record.mapId }) : '') +
            '</div>';
        }

        if (record.type === 'feature' && record.mapId) {
            const featureId = record.featureId || record.id;
            const bbox = Array.isArray(record.bbox) ? record.bbox.join(',') : '';
            // A feature record has its id, or the id of its search result.
            const isLoaded = this.onCheckFeatureLoaded ? !!this.onCheckFeatureLoaded(record.mapId, /** @type {string} */ (featureId)) : false;
            const isVisible = this.onCheckFeatureVisible ? !!this.onCheckFeatureVisible(record.mapId, /** @type {string} */ (featureId)) : isLoaded;
            const dataset = {
                'map-id': record.mapId,
                'feature-id': featureId,
                'feature-name': record.title,
                'feature-bbox': bbox
            };
            return '<div class="catalogue-search__action-strip" data-search-kind="feature" data-map-id="' + esc(record.mapId) + '" data-feature-id="' + esc(featureId) + '" data-feature-name="' + esc(record.title) + '" data-feature-bbox="' + esc(bbox) + '">' +
                this.renderCatalogueSearchIconButton('toggle-feature-visibility', isVisible ? 'Hide feature' : 'Show feature', this.getVisibilityButtonIcon(isVisible), dataset, { disabled: !isLoaded }) +
                this.renderCatalogueSearchIconButton('toggle-feature-load', isLoaded ? 'Unload feature' : 'Load feature', this.getLoadButtonIcon(isLoaded), dataset) +
                this.renderCatalogueSearchIconButton('copy-feature-url', 'Copy feature URL', copyIcon, dataset) +
                this.renderCatalogueSearchIconButton('download-feature', 'Download feature', downloadIcon, dataset) +
            '</div>';
        }

        if (record.type === 'election' && record['electionBody'] && record['electionDate']) {
            return '<button type="button" class="btn btn--sm btn--primary" data-catalogue-search-action="load-election" data-election-body="' + esc(record['electionBody']) + '" data-election-date="' + esc(record['electionDate']) + '">Open election layer</button>';
        }

        return '';
    }

    /** @param {ViewElement} button */
    getCatalogueSearchFeaturePayload(button) {
        const bboxNums = (button.dataset['featureBbox'] || '').split(',').map(Number).filter(n => Number.isFinite(n));
        return {
            mapId: /** @type {string} */ (button.dataset['mapId']),
            featureId: /** @type {string} */ (button.dataset['featureId']),
            featureName: button.dataset['featureName'] || button.dataset['featureId'] || '',
            bbox: bboxNums.length === 4 ? bboxNums : null
        };
    }

    /** @param {string} mapId @param {string | number} featureId @param {string | null} featureName */
    buildFeatureSearchShareUrl(mapId, featureId, featureName) {
        if (!mapId || !featureId) return null;
        const url = new URL(window.location.href);
        const params = new URLSearchParams(url.hash.replace(/^#/, ''));
        params.set('layers', mapId);
        params.set('featureMap', mapId);
        params.set('featureId', String(featureId));
        if (featureName) params.set('featureName', String(featureName));
        for (const key of ['lng', 'lat', 'zoom', 'z']) params.delete(key);
        url.hash = params.toString();
        return url.toString();
    }

    /** @param {ViewElement} button @param {{ showInfo?: boolean }} [options] */
    async loadFeatureFromSearchButton(button, options = {}) {
        const { mapId, featureId, featureName, bbox } = this.getCatalogueSearchFeaturePayload(button);
        if (!mapId || !featureId) return null;
        const result = this.onLoadSingleFeature
            ? await this.onLoadSingleFeature(mapId, featureId, featureName, bbox, { isolate: true, showInfo: options.showInfo !== false })
            : null;
        if (!result && bbox) this.zoomToFeature(bbox, mapId, featureId, featureName);
        return result;
    }

    /**
     * Remove download controls for maps that have no deployed data file.
     *
     * Roughly 95% of catalogue records have no absolute data-file URL, so
     * without this sweep the catalogue renders hundreds of controls that
     * silently do nothing when clicked. Runs after each render; idempotent.
     */
    /** @param {HtmlRoot} [container] */
    syncDownloadButtons(container = document) {
        container.querySelectorAll?.('.download-fgb-btn[data-map-id]').forEach(btn => {
            const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(btn.dataset['mapId']));
            const url = resolveMapDownloadUrl(map);
            if (url) {
                setHidden(btn, false);
                btn.dataset['downloadUrl'] = url;
                const label = 'Download data file (FlatGeobuf)';
                btn.title = label;
                btn.setAttribute('aria-label', label);
            } else {
                setHidden(btn, true);
                btn.setAttribute('aria-hidden', 'true');
                btn.tabIndex = -1;
            }
        });
    }

    /** @param {HtmlRoot} [container] */
    syncCatalogueSearchActionButtons(container = document) {
        container.querySelectorAll?.('.catalogue-search__action-strip[data-search-kind="map"]').forEach(strip => {
            const mapId = /** @type {string} */ (strip.dataset['mapId']);
            const isLoaded = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(mapId) : false;
            const isVisible = this.onCheckMapVisible ? !!this.onCheckMapVisible(mapId) : isLoaded;
            const loadBtn = /** @type {ViewElement | null} */ (strip.querySelector('[data-catalogue-search-action="toggle-map-load"]'));
            if (loadBtn) {
                loadBtn.innerHTML = this.getLoadButtonIcon(isLoaded);
                loadBtn.title = isLoaded ? 'Unload map' : 'Load map';
                loadBtn.setAttribute('aria-label', loadBtn.title);
            }
            const visibilityBtn = /** @type {ViewElement | null} */ (strip.querySelector('[data-catalogue-search-action="toggle-map-visibility"]'));
            if (visibilityBtn) {
                visibilityBtn.innerHTML = this.getVisibilityButtonIcon(isVisible);
                visibilityBtn.title = isVisible ? 'Hide map' : 'Show map';
                visibilityBtn.setAttribute('aria-label', visibilityBtn.title);
            }
        });
        container.querySelectorAll?.('.catalogue-search__action-strip[data-search-kind="feature"]').forEach(strip => {
            const mapId = /** @type {string} */ (strip.dataset['mapId']);
            const featureId = /** @type {string} */ (strip.dataset['featureId']);
            const isLoaded = this.onCheckFeatureLoaded ? !!this.onCheckFeatureLoaded(mapId, featureId) : false;
            const isVisible = this.onCheckFeatureVisible ? !!this.onCheckFeatureVisible(mapId, featureId) : isLoaded;
            const loadBtn = /** @type {ViewElement | null} */ (strip.querySelector('[data-catalogue-search-action="toggle-feature-load"]'));
            if (loadBtn) {
                loadBtn.innerHTML = this.getLoadButtonIcon(isLoaded);
                loadBtn.title = isLoaded ? 'Unload feature' : 'Load feature';
                loadBtn.setAttribute('aria-label', loadBtn.title);
            }
            const visibilityBtn = /** @type {HTMLButtonElement | null} */ (strip.querySelector('[data-catalogue-search-action="toggle-feature-visibility"]'));
            if (visibilityBtn) {
                visibilityBtn.innerHTML = this.getVisibilityButtonIcon(isVisible);
                visibilityBtn.title = isVisible ? 'Hide feature' : 'Show feature';
                visibilityBtn.setAttribute('aria-label', visibilityBtn.title);
                visibilityBtn.disabled = !isLoaded;
            }
        });
    }
    /** @param {CatalogueSearchRecord} record @param {string[]} terms @param {string} normalizedQuery @param {Map<string, number>} [mapOrder] */
    scoreCatalogueSearchRecord(record, terms, normalizedQuery, mapOrder) {
        if (!record?.searchText) return 0;
        const title = this.normalizeCatalogueSearchText(record.title);
        let score = 0;
        let matched = false;
        if (title === normalizedQuery) { score += 1000; matched = true; }
        if (title.startsWith(normalizedQuery)) { score += 650; matched = true; }
        if (record.searchText.includes(normalizedQuery)) { score += 240; matched = true; }
        terms.forEach(term => {
            if (!term) return;
            if (title.split(' ').includes(term)) { score += 170; matched = true; }
            else if (title.includes(term)) { score += 100; matched = true; }
            if (record.searchText.includes(term)) { score += 40; matched = true; }
        });
        // Relevance boosts below must never promote a record that matched nothing.
        // Without this gate every record scores at least typeBoost, so the whole
        // index is returned for any query and the empty state can never render.
        if (!matched) return 0;
        const mapKey = record.mapId || record.id;
        // A map's order key is a string: without one, has() was false.
        if (record.type === 'map' && mapKey !== undefined && mapOrder?.has(mapKey)) {
            score += Math.max(0, 450 - /** @type {number} */ (mapOrder.get(mapKey)));
        }
        /** @type {Record<string, number>} */
        const typeBoost = { map: 90, election: 85, feature: 80, party: 70, person: 60, source: 40 };
        score += typeBoost[record.type] || 0;
        return score;
    }

    /** @param {CatalogueSearchRecord} record */
    renderCatalogueSearchResult(record) {
        /** @param {unknown} value */
        const esc = value => this.escapeHtml(value == null ? '' : String(value));
        const typeLabel = record.typeLabel || (/** @type {Record<string, string>} */ ({ map: 'Map', election: 'Election', feature: 'Feature', party: 'Party / label', person: 'Person', source: 'Source' })[record.type] || record.type || 'Result');
        let thumb = '';
        if (record.featureThumbnail?.url) thumb = '<img class="catalogue-search__thumbnail-img" src="' + esc(record.featureThumbnail.url) + '" loading="lazy" decoding="async" alt="">';
        else if (record.featureThumbnail) thumb = '<span class="catalogue-search__feature-thumb" aria-hidden="true">' + this._buildFeatureLocatorSvg(record.featureThumbnail.bbox, record.featureThumbnail.colour) + '</span>';
        else if (record['thumbSvg']) thumb = '<span class="catalogue-search__feature-thumb" aria-hidden="true">' + record['thumbSvg'] + '</span>';
        else if (record['thumbId']) thumb = this.renderThumbnailZone(/** @type {string} */ (record['thumbId']), 'catalogue-search__thumbnail-img', '48px');
        else if (record['colour']) thumb = '<span class="catalogue-search__colour-tab" style="background:' + esc(record['colour']) + '"></span>';
        else thumb = '<span class="catalogue-search__fallback-thumb" aria-hidden="true"></span>';

        const action = this.renderCatalogueSearchActionStrip(record);
        const detail = record.url ? '<a class="btn btn--sm btn--outline" href="' + esc(record.url) + '">Open details</a>' : '';
        const titleHtml = record.type === 'feature' && record.mapId
            ? '<button type="button" class="catalogue-search__title catalogue-search__title-link" data-catalogue-search-action="open-feature-detail" data-map-id="' + esc(record.mapId) + '" data-feature-id="' + esc(record.featureId || record.id) + '" data-feature-name="' + esc(record.title) + '" data-feature-bbox="' + esc(Array.isArray(record.bbox) ? record.bbox.join(',') : '') + '">' + esc(record.title) + '</button>'
            : '<h3 class="catalogue-search__title">' + esc(record.title) + '</h3>';
        const metaParts = [typeLabel, record.subtitle, record.provider].filter(Boolean);
        return '<article class="catalogue-search__result catalogue-search__result--' + esc(record.type || 'item') + '">' +
            '<div class="catalogue-search__thumb">' + thumb + '</div>' +
            '<div class="catalogue-search__body">' +
                '<div class="catalogue-search__type">' + esc(typeLabel) + '</div>' +
                titleHtml +
                '<div class="catalogue-search__meta">' + esc(metaParts.join(' - ')) + '</div>' +
            '</div>' +
            '<div class="catalogue-search__actions">' + action + detail + '</div>' +
        '</article>';
    }

    /** @param {string} query @param {{ mapResultIds?: unknown[], mapResultsProvider?: unknown }} [options] the app's search results (mapResultsProvider, the search itself, is not read here) */
    async renderCatalogueSearchResults(query, options = {}) {
        if (catalogueNextRequested()) {
            this._catalogueSearchQuery = String(query || '').trim();
            const container = document.getElementById('catalogueFlatView');
            if (container && !this._catalogueBookView) await this._renderCatalogueNext(container, { query: this._catalogueSearchQuery });
            return [];
        }
        const normalizedQuery = this.normalizeCatalogueSearchText(query);
        this._catalogueSearchQuery = String(query || '').trim();
        const token = ++this._catalogueSearchToken;
        const container = document.getElementById('catalogueFlatView');
        if (!container) return [];
        if (!normalizedQuery) {
            this.clearCatalogueSearchResults({ render: true });
            return [];
        }
        this._applyCatalogueBookViewerChrome(false);
        container.classList.remove('catalogue-flat-view--book-viewer');
        container.classList.add('catalogue-flat-view--search');
        container.dataset['rendered'] = 'search';
        container.innerHTML = '<div class="catalogue-search"><div class="catalogue-search__summary">Searching...</div></div>';

        const mapResultIds = Array.isArray(options.mapResultIds) ? options.mapResultIds : [];
        const mapOrder = new Map(mapResultIds.map((id, index) => [String(id), index]));
        const [index, featureResults] = await Promise.all([
            this.ensureCatalogueSearchIndex(),
            normalizedQuery.length >= 2 ? this.searchFeatures(query).catch(() => []) : Promise.resolve([]),
            normalizedQuery.length >= 2 ? this.ensureFeatureThumbnailManifest().catch(() => null) : Promise.resolve(null)
        ]);
        if (token !== this._catalogueSearchToken || this.normalizeCatalogueSearchText(this._catalogueSearchQuery) !== normalizedQuery) return [];
        const terms = normalizedQuery.split(/\s+/).filter(Boolean);
        /** @type {Array<{ record: CatalogueSearchRecord, score: number }>} */
        const scored = [];
        index.forEach(record => {
            const score = this.scoreCatalogueSearchRecord(record, terms, normalizedQuery, mapOrder);
            if (score > 0) scored.push({ record, score });
        });
        featureResults.slice(0, 60).forEach(result => {
            const record = this.featureSearchResultToCatalogueRecord(result);
            // searchFeatures() has already matched these upstream, so a zero title
            // score is not evidence of a non-match; floor at 1 rather than dropping.
            const base = this.scoreCatalogueSearchRecord(record, terms, normalizedQuery, mapOrder);
            scored.push({ record, score: Math.max(base, 1) + 120 });
        });
        const deduped = new Map();
        scored.sort((a, b) => b.score - a.score).forEach(item => {
            const key = item.record.type === 'feature'
                ? `feature:${item.record.mapId || ''}:${item.record.featureId || item.record.id || item.record.title}`
                : item.record.type + ':' + (item.record.mapId || item.record.id || item.record.url || item.record.title);
            if (!deduped.has(key)) deduped.set(key, item.record);
        });
        const results = Array.from(deduped.values()).slice(0, 80);
        const resultHtml = results.length
            ? results.map(record => this.renderCatalogueSearchResult(record)).join('')
            : '<div class="catalogue-search__empty">No matching maps, elections, features, people, parties, or sources found.</div>';
        // T1-03: aria-live sat on this whole section, so every keystroke re-announced the
        // entire 80-result list concatenated without separators. It belongs on the summary
        // alone -- one short sentence -- with aria-atomic so it is read as a unit.
        container.innerHTML = '<section class="catalogue-search">' +
            '<div class="catalogue-search__summary" aria-live="polite" aria-atomic="true"><strong>' + results.length.toLocaleString() + '</strong> result' + (results.length === 1 ? '' : 's') + ' for <span>' + this.escapeHtml(query) + '</span></div>' +
            '<div class="catalogue-search__results">' + resultHtml + '</div>' +
        '</section>';
        this.bindFlatViewDelegates(container);
        this.hydrateLazyThumbnails(container);
        this.syncCatalogueSearchActionButtons(container);
        this.syncDownloadButtons(container);
        return results;
    }

    clearCatalogueSearchResults({ render = false } = {}) {
        this._catalogueSearchQuery = '';
        this._catalogueSearchToken += 1;
        const container = document.getElementById('catalogueFlatView');
        if (container) container.classList.remove('catalogue-flat-view--search');
        if (render) this.requestFlatViewRender({ ...(this._lastMapListOptions || {}) }, { defer: this.isMobile });
    }

    /** @param {ViewButton} button */
    async handleCatalogueSearchAction(button) {
        const action = button.dataset['catalogueSearchAction'];
        const searchRoot = button.closest('.catalogue-search') || document;
        if ((action === 'load-map' || action === 'toggle-map-load') && button.dataset['mapId']) {
            button.disabled = true;
            try {
                const isLoaded = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(button.dataset['mapId']) : false;
                if (isLoaded) await this.onMapUnload?.(button.dataset['mapId']);
                else await this.onMapLoad?.(button.dataset['mapId']);
            } finally {
                button.disabled = false;
                this.syncCatalogueSearchActionButtons(searchRoot);
            }
            return;
        }
        if (action === 'toggle-map-visibility' && button.dataset['mapId']) {
            const isLoaded = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(button.dataset['mapId']) : false;
            if (isLoaded) this.onHideMap?.(button.dataset['mapId']);
            else await this.onMapLoad?.(button.dataset['mapId']);
            this.syncCatalogueSearchActionButtons(searchRoot);
            return;
        }
        if (action === 'copy-map-url' && button.dataset['mapId']) {
            this.copyMapUrl(button.dataset['mapId'], button);
            return;
        }
        if (action === 'download-map' && button.dataset['mapId']) {
            this.onDownloadFgb?.(button.dataset['mapId']);
            return;
        }
        if (action === 'load-election' && button.dataset['electionBody'] && button.dataset['electionDate']) {
            button.disabled = true;
            try {
                await this.onLoadElection?.(button.dataset['electionBody'], button.dataset['electionDate']);
            } finally {
                button.disabled = false;
            }
            return;
        }
        if ((action === 'zoom-feature' || action === 'toggle-feature-load') && button.dataset['mapId']) {
            const { mapId, featureId } = this.getCatalogueSearchFeaturePayload(button);
            const isLoaded = this.onCheckFeatureLoaded ? !!this.onCheckFeatureLoaded(mapId, featureId) : false;
            button.disabled = true;
            try {
                if (isLoaded) this.onPartialFeatureUnload?.(mapId, featureId);
                else await this.loadFeatureFromSearchButton(button);
            } finally {
                button.disabled = false;
                this.syncCatalogueSearchActionButtons(searchRoot);
            }
            return;
        }
        if (action === 'toggle-feature-visibility' && button.dataset['mapId']) {
            const { mapId, featureId } = this.getCatalogueSearchFeaturePayload(button);
            const isLoaded = this.onCheckFeatureLoaded ? !!this.onCheckFeatureLoaded(mapId, featureId) : false;
            if (!isLoaded) await this.loadFeatureFromSearchButton(button);
            else this.onPartialFeatureToggle?.(mapId, featureId);
            this.syncCatalogueSearchActionButtons(searchRoot);
            return;
        }
        if (action === 'copy-feature-url' && button.dataset['mapId']) {
            const { mapId, featureId, featureName } = this.getCatalogueSearchFeaturePayload(button);
            const shareUrl = this.buildFeatureSearchShareUrl(mapId, featureId, featureName);
            if (shareUrl) {
                navigator.clipboard.writeText(shareUrl).then(() => {
                    const originalTitle = button.getAttribute('title');
                    button.setAttribute('title', 'Copied!');
                    setTimeout(() => button.setAttribute('title', originalTitle || 'Copy feature URL'), 1500);
                    this.announce('Feature URL copied to clipboard');
                }).catch(err => console.error('[UIController] Failed to copy feature URL:', err));
            }
            return;
        }
        if (action === 'download-feature' && button.dataset['mapId']) {
            const result = await this.loadFeatureFromSearchButton(button, { showInfo: false });
            if (result?.feature) {
                const detailId = this.cacheFeatureDetailEntry(/** @type {MapRecord | undefined} */ (dataService.getMapById(button.dataset['mapId'])), result.feature, result.feature.featureName || button.dataset['featureName'], button.dataset['featureId']);
                this.downloadFeature(detailId, 'fgb');
            }
            this.syncCatalogueSearchActionButtons(searchRoot);
            return;
        }
        if (action === 'open-feature-detail' && button.dataset['mapId']) {
            const result = await this.loadFeatureFromSearchButton(button, { showInfo: false });
            if (result?.feature) {
                const detailId = this.cacheFeatureDetailEntry(/** @type {MapRecord | undefined} */ (dataService.getMapById(button.dataset['mapId'])), result.feature, result.feature.featureName || button.dataset['featureName'], button.dataset['featureId']);
                this.showFeatureDetailInCatalogue(detailId, true);
            }
            this.syncCatalogueSearchActionButtons(searchRoot);
        }
    }

    /** @param {MouseEvent} event */
    async handleFlatViewDelegatedClick(event) {
        // A click in the pane lands on an element of its markup.
        const target = /** @type {ViewElement} */ (event.target);
        const searchAction = target.closest?.('[data-catalogue-search-action]');
        if (searchAction) {
            event.preventDefault();
            // Every [data-catalogue-search-action] of the pane is a button.
            await this.handleCatalogueSearchAction(/** @type {ViewButton} */ (searchAction));
            return;
        }

        const mobileExpand = target.closest?.('[data-mobile-catalogue-full]');
        if (mobileExpand) {
            event.preventDefault();
            this._mobileCatalogueExpanded = true;
            this.requestFlatViewRender({ ...(this._lastMapListOptions || {}), fullCatalogue: true }, { defer: true });
            return;
        }

        const bookView = target.closest?.('[data-book-view]');
        if (bookView) {
            event.preventDefault();
            this.openCatalogueBookViewer(/** @type {string} */ (bookView.dataset['bookView']), bookView.dataset['bookFormat'] || 'pdf');
            return;
        }

        const tabLink = target.closest?.('.catalogue-flat__toc-toplink--tab[data-tab-target]');
        if (tabLink) {
            event.preventDefault();
            this.showTab(/** @type {string} */ (tabLink.dataset['tabTarget']));
            // T3-09 (#116): Tables switches PANE rather than scrolling to a flat-section
            // anchor, so it never touched the hash -- leaving whatever the previous
            // toplink set. Measured: click Books then Tables and the URL still reads
            // #flat-section-books while the Tables pane is showing, so copying the link
            // sends someone to the wrong place. Drop the stale anchor.
            if (location.hash.startsWith('#flat-section-')) {
                history.replaceState(null, '', location.pathname + location.search);
            }
            this._markActiveToplink(tabLink);
            this.updateCatalogueNavButtons();
            return;
        }

        const tocLink = target.closest?.('.catalogue-flat__toc-link, .catalogue-flat__toc-toplink, .catalogue-flat__toc-subheading-link, .catalogue-flat__toc-decade-btn, .catalogue-flat__toc-map-btn');
        if (tocLink) {
            await this.handleFlatTocClick(event, tocLink);
            return;
        }

        const byElectionToggle = target.closest?.('.flat-election-by-toggle');
        if (byElectionToggle) {
            event.preventDefault();
            const cardId = byElectionToggle.dataset['electionCardId'] || byElectionToggle.closest('.c1-card, .class-card, .map-card')?.dataset?.['c1Id'];
            if (!cardId) return;
            if (this._showByElectionCards.has(cardId)) this._showByElectionCards.delete(cardId);
            else this._showByElectionCards.add(cardId);
            await this.requestFlatViewRender({ ...(this._lastMapListOptions || {}) }, { defer: this.isMobile });
            const anchor = document.getElementById(`flat-card-${cardId}`);
            if (anchor) this.scrollCatalogueTargetIntoView(anchor, { focus: false });
            return;
        }

        const placeholderToggle = target.closest?.('.class-card__placeholder-toggle');
        if (placeholderToggle) {
            event.preventDefault();
            const card = placeholderToggle.closest('.c1-card, .class-card, .map-card');
            if (!card) return;
            const showing = placeholderToggle.dataset['showing'] === 'true';
            const key = this._getCardPlaceholderKey(card);
            if (!showing && key) this._showPlaceholdersCards.add(key);
            else if (key) this._showPlaceholdersCards.delete(key);
            this._applyPlaceholderToggle(card, !showing);
            return;
        }

        const electionTarget = target.closest?.('.flat-election-link, .election-load-btn, .flat-election-entry');
        if (electionTarget) {
            await this.handleFlatElectionClick(event, electionTarget);
        }
    }

    getCataloguePaneScroller() {
        return /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="catalogue"]')
            || document.getElementById('catalogueListView')
            || /** @type {HtmlRoot} */ (document).querySelector('.pane--info');
    }

    /** @param {number} [count] */
    async waitForCatalogueFrame(count = 1) {
        for (let i = 0; i < count; i += 1) {
            await new Promise(resolve => requestAnimationFrame(resolve));
        }
    }

    /** @param {string} targetId @param {string | null} [sectionKey] */
    async ensureCatalogueTargetRendered(targetId, sectionKey = null) {
        const findTarget = () => document.getElementById(targetId);
        let targetEl = findTarget();
        const targetMissing = !targetEl;
        const targetDeferred = targetEl?.dataset?.['catalogueDeferredTarget'] === '1';
        if (!targetMissing && !targetDeferred) return targetEl;

        if (this.singleSectionFlatCatalogue) {
            const requestedSectionKey = sectionKey || this._flatTargetToSection?.get?.(targetId) || null;
            if (!requestedSectionKey) return targetEl || null;
            this._flatActiveSectionKey = requestedSectionKey;
            await this.requestFlatViewRender({
                ...(this._lastMapListOptions || {}),
                flatSectionKey: requestedSectionKey
            }, { defer: this.isMobile });
            for (let attempt = 0; attempt < 12; attempt += 1) {
                await this.waitForCatalogueFrame(1);
                targetEl = findTarget();
                if (targetEl && targetEl.dataset?.['catalogueDeferredTarget'] !== '1') return targetEl;
            }
            return findTarget();
        }

        const shouldHydrate = this.isMobile || targetDeferred || targetMissing;
        if (!shouldHydrate) return targetEl || null;

        this._mobileCatalogueExpanded = true;
        await this.requestFlatViewRender({ ...(this._lastMapListOptions || {}), fullCatalogue: true }, { defer: this.isMobile });
        await this.waitForCatalogueFrame(2);
        return findTarget();
    }

    /** @param {HTMLElement | null} targetEl @param {{ focus?: boolean }} [options] */
    scrollCatalogueTargetIntoView(targetEl, { focus = true } = {}) {
        const pane = this.getCataloguePaneScroller();
        if (!targetEl || !pane) return false;
        const paneRect = pane.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();
        const stickyHeight = this._catalogueStickyHeight(pane);
        const offset = Math.max(12, stickyHeight + 10);
        const nextTop = pane.scrollTop + targetRect.top - paneRect.top - offset;
        const reduceMotion = typeof window !== 'undefined'
            && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        pane.scrollTo({
            top: Math.max(0, nextTop),
            behavior: (this.isMobile || reduceMotion) ? 'auto' : 'smooth'
        });
        if (focus) {
            targetEl.setAttribute('tabindex', '-1');
            targetEl.focus?.({ preventScroll: true });
        }
        return true;
    }

    /** @param {HTMLElement | null} targetEl */
    isCatalogueTargetVisible(targetEl) {
        const pane = this.getCataloguePaneScroller();
        if (!targetEl || !pane) return false;
        const paneRect = pane.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();
        const stickyHeight = this._catalogueStickyHeight(pane);
        return targetRect.top >= paneRect.top + stickyHeight
            && targetRect.top <= paneRect.bottom - 12;
    }

    /**
     * Mark which of the four catalogue toplinks is current.
     *
     * T3-09 (#49): none of Elections / Maps / Books / Tables carried ANY state, so
     * nothing told a user -- or a screen reader -- which section they were looking at.
     * The only aria-selected in the pane belonged to the hidden legacy tab bar, which is
     * why the finding read as "leaves aria-selected on Tables".
     *
     * `aria-current` rather than `aria-selected`: three of the four are links to
     * anchors, not tabs in a tablist, and aria-selected on a link is invalid.
     */
    /**
     * The section bar is position: sticky under the title-and-search shell, which is sticky
     * too and whose height depends on how the title wraps. The shell's measured height is
     * published as a custom property on the scroller so the bar's `top` can follow it.
     */
    /** Height of everything pinned to the top of the catalogue scroller: the shell plus the section bar. */
    /** @param {HtmlElementRoot} pane */
    _catalogueStickyHeight(pane) {
        const shell = pane?.querySelector?.('.catalogue-sticky-shell');
        const sections = pane?.querySelector?.('.catalogue-flat__sections');
        const shellHeight = shell?.getBoundingClientRect?.().height || 0;
        const sectionsHeight = sections && getComputedStyle(sections).position === 'sticky'
            ? (sections.getBoundingClientRect().height || 0) + 8
            : 0;
        return shellHeight + sectionsHeight;
    }

    _syncCatalogueShellHeight() {
        const pane = this.getCataloguePaneScroller?.();
        const shell = pane?.querySelector?.('.catalogue-sticky-shell');
        if (!pane || !shell) return;
        const apply = () => {
            const height = Math.round(shell.getBoundingClientRect().height);
            if (height > 0) pane.style.setProperty('--catalogue-sticky-shell-height', `${height}px`);
        };
        apply();
        if (!this._catalogueShellResizeObserver && typeof ResizeObserver === 'function') {
            this._catalogueShellResizeObserver = new ResizeObserver(apply);
            this._catalogueShellResizeObserver.observe(shell);
        }
    }

    /** @param {HTMLElement} activeEl */
    _markActiveToplink(activeEl) {
        this._activeSectionTab = activeEl?.dataset?.['catalogueTarget'] || activeEl?.dataset?.['tabTarget'] || this._activeSectionTab;
        const links = /** @type {HtmlRoot} */ (document).querySelectorAll('.catalogue-flat__toc-toplink');
        links.forEach((el) => {
            if (el === activeEl) el.setAttribute('aria-current', 'true');
            else el.removeAttribute('aria-current');
        });
    }

    /** @param {MouseEvent} event @param {ViewElement} link */
    async handleFlatTocClick(event, link) {
        event.preventDefault();
        if (link.classList.contains('catalogue-flat__toc-toplink')) this._markActiveToplink(link);
        const targetId = link.dataset['catalogueTarget'] || (link.getAttribute('href') || '').replace(/^#/, '');
        if (!targetId) return;
        const sectionKey = link.dataset['catalogueSection'] || this._flatTargetToSection?.get?.(targetId) || null;
        let targetEl = await this.ensureCatalogueTargetRendered(targetId, sectionKey);
        if (!targetEl) return;
        const href = link.getAttribute('href') || '';
        if (href.startsWith('#') && window.location.hash !== href) {
            history.pushState(null, '', href);
        }
        for (let attempt = 0; attempt < 4; attempt += 1) {
            this.scrollCatalogueTargetIntoView(targetEl, { focus: attempt === 0 });
            await this.waitForCatalogueFrame(attempt === 0 ? 2 : 1);
            targetEl = document.getElementById(targetId);
            if (this.isCatalogueTargetVisible(targetEl)) break;
        }
        this._keepCatalogueTargetInView(targetId);
    }

    /**
     * On a phone the section is drawn in steps (requestFlatViewRender with defer), and a later
     * step redraws the list with the cards ABOVE the target in it: the scroll the click made was
     * left thousands of pixels short, with the decade asked for nowhere on screen (measured
     * 11 Nov 2026: the 1990s card 4,224px below the pane after the 1990s button, every time a
     * phone-sized pane was busy; app.spec "mobile catalogue renders TOC first"). The browser's
     * scroll anchoring cannot hold it, because the redraw replaces the nodes it anchors to. So
     * for a short while after the click, a redraw that moves the target out of view scrolls
     * back to it, until the reader scrolls, taps or types themselves.
     */
    /** @param {string} targetId @param {{ forMs?: number }} [options] */
    _keepCatalogueTargetInView(targetId, { forMs = 3000 } = {}) {
        this._catalogueTargetKeeper?.();
        const pane = this.getCataloguePaneScroller();
        const view = document.getElementById('catalogueFlatView');
        if (!pane || !view || typeof ResizeObserver !== 'function') return;
        const observer = new ResizeObserver(() => {
            const targetEl = document.getElementById(targetId);
            if (targetEl && !this.isCatalogueTargetVisible(targetEl)) this.scrollCatalogueTargetIntoView(targetEl, { focus: false });
        });
        const READER = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
        const stop = () => {
            observer.disconnect();
            clearTimeout(timer);
            READER.forEach((type) => pane.removeEventListener(type, stop, true));
            if (this._catalogueTargetKeeper === stop) this._catalogueTargetKeeper = null;
        };
        const timer = setTimeout(stop, forMs);
        READER.forEach((type) => pane.addEventListener(type, stop, { capture: true, passive: true }));
        observer.observe(view);
        this._catalogueTargetKeeper = stop;
    }

    /** @param {MouseEvent} event @param {ViewElement} source */
    async handleFlatElectionClick(event, source) {
        const host = source.closest('.flat-election-entry') || source;
        if (host?.dataset?.['electionPlaceholder'] === '1') {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (source.classList.contains('flat-election-entry') &&
            /** @type {Element} */ (event.target).closest('.flat-election-link, .election-load-btn')) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const container = /** @type {HtmlRoot} */ (document.getElementById('catalogueFlatView') || document);
        const body = source.dataset['electionBody'] || source.closest('.flat-election-entry')?.dataset['electionBody'];
        const date = source.dataset['electionDate'] || source.closest('.flat-election-entry')?.dataset['electionDate'];
        if (!body || !date) return;
        const matchingRows = [...container.querySelectorAll('.flat-election-entry')]
            .filter(row => row.dataset['electionBody'] === body && row.dataset['electionDate'] === date);
        // Each .election-load-btn is a button.
        const matchingButtons = [.../** @type {NodeListOf<ViewButton>} */ (container.querySelectorAll('.election-load-btn'))]
            .filter(button => button.dataset['electionBody'] === body && button.dataset['electionDate'] === date);
        if (matchingRows.some(row => row.classList.contains('flat-election-entry--loading'))) return;
        const isLoadBtn = source.classList.contains('election-load-btn');
        if (isLoadBtn && this.onCheckElectionLoaded?.(body, date)) {
            this.onUnloadElection?.();
            return;
        }
        const scroller = this.getCataloguePaneScroller();
        const previousScrollTop = scroller?.scrollTop ?? null;
        matchingRows.forEach(row => {
            row.classList.add('flat-election-entry--loading');
            row.setAttribute('aria-busy', 'true');
        });
        matchingButtons.forEach(button => {
            button.disabled = true;
            button.setAttribute('aria-busy', 'true');
            button.dataset['previousTitle'] = button.getAttribute('title') || '';
            button.setAttribute('title', 'Loading');
        });
        try {
            await this.onLoadElection?.(body, date);
        } finally {
            if (scroller && previousScrollTop !== null) {
                requestAnimationFrame(() => {
                    scroller.scrollTop = previousScrollTop;
                });
            }
            matchingRows.forEach(row => {
                row.classList.remove('flat-election-entry--loading');
                row.removeAttribute('aria-busy');
            });
            matchingButtons.forEach(button => {
                button.disabled = false;
                button.removeAttribute('aria-busy');
                if (button.dataset['previousTitle'] !== undefined) {
                    button.setAttribute('title', button.dataset['previousTitle']);
                    delete button.dataset['previousTitle'];
                }
            });
        }
    }

    /** @param {MouseEvent} event */
    handleFlatThumbnailMouseEnter(event) {
        if (this.isMobile) return;
        const wrap = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('.catalogue-flat__toc-thumbwrap'));
        if (!wrap || wrap.classList.contains('catalogue-flat__toc-thumbwrap--missing')) return;
        const zoom = /** @type {ViewElement | null} */ (wrap.querySelector('.catalogue-flat__toc-thumbzoom'));
        if (!zoom) return;
        this.loadLazyThumbnailImage(/** @type {HTMLImageElement | null} */ (zoom.querySelector('img[data-thumbnail-src]')));
        const rect = wrap.getBoundingClientRect();
        let left = rect.right + 8;
        let top = rect.top + rect.height / 2 - 60;
        if (left + 128 > window.innerWidth) left = rect.left - 128;
        if (top < 4) top = 4;
        if (top + 128 > window.innerHeight) top = window.innerHeight - 128;
        zoom.style.left = left + 'px';
        zoom.style.top = top + 'px';
        zoom.classList.add('catalogue-flat__toc-thumbzoom--visible');
    }

    /** @param {MouseEvent} event */
    handleFlatThumbnailMouseLeave(event) {
        const wrap = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('.catalogue-flat__toc-thumbwrap'));
        if (!wrap) return;
        const zoom = wrap.querySelector('.catalogue-flat__toc-thumbzoom');
        if (zoom) zoom.classList.remove('catalogue-flat__toc-thumbzoom--visible');
    }

    /**
     * The rebuilt catalogue (packages/map/src/catalogue/), mounted in place of the flat view when
     * catalogueNextRequested() -- on the test site only, until it is approved. Loaded on demand,
     * so the live pane carries none of its code.
     */
    /** @param {HtmlElementRoot} container @param {{ query?: string }} [options] */
    async _renderCatalogueNext(container, options = {}) {
        if (!this._catalogueNext) {
            // One instance however many renders ask at once: each listens to the page's history.
            this._catalogueNextLoading = this._catalogueNextLoading || import('./catalogue/index.js')
                .then(({ CatalogueNext }) => { this._catalogueNext = new CatalogueNext(this); });
            await this._catalogueNextLoading;
        }
        container.classList.remove('catalogue-flat-view--search', 'catalogue-flat-view--book-viewer');
        // Made by the import above.
        await /** @type {import('./catalogue/index.js').CatalogueNext} */ (this._catalogueNext).render(container, options);
        container.dataset['rendered'] = 'next';
        return true;
    }

    /** The rebuilt catalogue's current view, for the page address (app.updateURLState). */
    catalogueNextRoute() {
        if (this._catalogueNext) return this._catalogueNext.routeString();
        return catalogueNextRequested() ? initialCatalogueRoute() : '';
    }

    /** @param {MapListOptions} [options] */
    syncMapCatalogueState(options = {}) {
        this._lastMapListOptions = { ...(this._lastMapListOptions || {}), ...(options || {}) };
        if (this._catalogueNext) {
            this._catalogueNext.syncState();
            return;
        }
        /** @type {HtmlRoot} */
        const root = document.getElementById('catalogueFlatView') || document;
        const visibleIds = new Set(options.visibleIds || this._lastMapListOptions.visibleIds || []);

        /** @param {string} mapId @param {boolean} loaded */
        const isVisible = (mapId, loaded) => {
            if (typeof this.onCheckMapVisible === 'function') {
                try { return !!this.onCheckMapVisible(mapId); } catch (err) {}
            }
            return loaded && visibleIds.has(mapId);
        };

        /** @type {NodeListOf<ViewElement>} */ (root.querySelectorAll('[data-map-id]')).forEach((el) => {
            const mapId = el.dataset['mapId'];
            if (!mapId) return;
            const loaded = this.isMapLoadedState(mapId, this._lastMapListOptions);

            el.classList.toggle('class-member--loaded', loaded && el.classList.contains('class-member'));
            el.classList.toggle('c1-grid-entry--loaded', loaded && el.classList.contains('c1-grid-entry'));
            el.classList.toggle('variant-item--loaded', loaded && el.classList.contains('variant-item'));
            el.classList.toggle('map-card--active', loaded && el.classList.contains('map-card'));
            if (el.classList.contains('catalogue-detail')) {
                el.classList.toggle('catalogue-detail--loaded', loaded);
            }
        });

        // The load and visibility toggles are buttons.
        /** @type {NodeListOf<ViewButton>} */ (root.querySelectorAll('.load-btn[data-map-id], .c1-load-btn[data-map-id]')).forEach((btn) => {
            const mapId = /** @type {string} */ (btn.dataset['mapId']);
            const loaded = this.isMapLoadedState(mapId, this._lastMapListOptions);
            // This runs part way through a load -- onMapLoad calls syncCatalogueMapState()
            // before it returns -- so without the pending check it would repaint the
            // spinner back to '+' or 'X' while the work was still going on.
            const busy = this.isLoadTogglePending(mapId);
            btn.innerHTML = this.getLoadButtonIcon(loaded, busy);
            btn.classList.toggle('load-btn--busy', busy);
            btn.disabled = busy;
            if (busy) btn.setAttribute('aria-busy', 'true');
            else btn.removeAttribute('aria-busy');
            btn.title = busy ? (loaded ? 'Unloading...' : 'Loading...') : (loaded ? 'Unload' : 'Load');
        });

        /** @type {NodeListOf<ViewButton>} */ (root.querySelectorAll('.visibility-btn[data-map-id]')).forEach((btn) => {
            const mapId = /** @type {string} */ (btn.dataset['mapId']);
            const loaded = this.isMapLoadedState(mapId, this._lastMapListOptions);
            const visible = isVisible(mapId, loaded);
            btn.innerHTML = this.getVisibilityButtonIcon(visible);
            btn.title = visible ? 'Hide' : 'Show';
            btn.disabled = !loaded;
        });
    }

    // ============================================
    // PHASE 2: Enhanced renderMapList
    // ============================================

    /** @param {MapRecord[]} maps @param {MapListOptions} [options] */
    renderMapList(maps, options = {}) {
        this._lastMapListOptions = options || {};
        const container = document.getElementById('mapList');
        // Flat-only runtime: always re-render flat catalogue and update stats.
        this.invalidateFlatView({ render: false });
        if (this._catalogueViewMode === 'flat') {
            this.requestFlatViewRender(this._lastMapListOptions, { defer: this.isMobile });
        }
        // shownMaps, when supplied, counts the same PUBLIC set as totalMaps. Counting
        // `maps.length` against a public total produced "1,012 of 893 maps".
        this.updateFilterStats(options.shownMaps ?? maps.length, options.totalMaps || maps.length);

        // Grouped view has been removed from runtime. Keep legacy code inert.
        if (!container) return;

        // Preserve slider positions before clearing
        const savedSliderValues = new Map();
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.map-card--class')).forEach(card => {
            const classId = card.dataset['classId'];
            const slider = /** @type {HTMLInputElement | null} */ (card.querySelector('.timeline-slider'));
            if (classId && slider) savedSliderValues.set(classId, slider.value);
        });
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.c1-card')).forEach(card => {
            const c1Id = card.dataset['c1Id'];
            const slider = /** @type {HTMLInputElement | null} */ (card.querySelector('.timeline-slider'));
            if (c1Id && slider) savedSliderValues.set(`c1:${c1Id}`, slider.value);
        });
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.conjoined-class-group')).forEach(card => {
            const groupId = card.dataset['groupId'];
            const slider = /** @type {HTMLInputElement | null} */ (card.querySelector('.timeline-slider'));
            if (groupId && slider) savedSliderValues.set(`group:${groupId}`, slider.value);
        });

        // Preserve expanded category toggle states
        const savedExpandedCategories = new Set();
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.category-more-maps--expanded')).forEach(el => {
            if (el.dataset['categoryId']) savedExpandedCategories.add(el.dataset['categoryId']);
        });

        container.innerHTML = '';
        this.focusedCardIndex = -1;
        this._savedSliderValues = savedSliderValues;
        this.invalidateFlatView({ render: false });

        if (maps.length === 0) {
            container.innerHTML = '<p class="text-muted text-sm">No maps found</p>';
            this.updateFilterStats(0, options.totalMaps || 0);
            return;
        }

        // Use all classes (including hidden) for internal lookups
        const allClasses = dataService.getAllClasses() || [];
        // Use visible classes only for rendering standalone class cards
        const visibleClasses = dataService.getClasses() || [];
        // maps.json's c1s (packages/types holds them as unknown) are C1 cards.
        const c1s = /** @type {C1Record[]} */ (dataService.getC1s() || []);
        /** @type {Map<string, LegacyClass>} */
        const mapIdToClass = new Map();
        /** @type {Map<string, LegacyClass[]>} */
        const classesByCategory = new Map();

        // Build mapIdToClass from ALL classes (needed for C1 rendering)
        allClasses.forEach(cls => {
            (cls.maps || []).forEach(mapId => mapIdToClass.set(mapId, cls));
        });

        // Build classesByCategory from VISIBLE classes only (for standalone class cards)
        visibleClasses.forEach(cls => {
            const cat = cls.category || 'other';
            if (!classesByCategory.has(cat)) classesByCategory.set(cat, []);
            /** @type {LegacyClass[]} */ (classesByCategory.get(cat)).push(cls);
        });

        // Group maps by category
        const categories = dataService.getMapCategories() || [];
        /** @type {Map<string, MapRecord[]>} */
        const mapsByCategory = new Map();
        maps.forEach(map => {
            const cat = map.category || 'other';
            if (!mapsByCategory.has(cat)) mapsByCategory.set(cat, []);
            /** @type {MapRecord[]} */ (mapsByCategory.get(cat)).push(map);
        });

        /** @type {Set<string>} */
        const renderedClasses = new Set();

        // Group categories by their `group` property
        const groupOrder = ['Communities', 'History', 'Elections and Government', 'Public Services', 'Physical Geography', 'Built Environment'];
        /** @type {Map<string, Array<{ id: string, group?: string }>>} */
        const categoriesByGroup = new Map();
        groupOrder.forEach(g => categoriesByGroup.set(g, []));

        categories.forEach(category => {
            const groupName = category.group || 'Built Environment';
            if (!categoriesByGroup.has(groupName)) categoriesByGroup.set(groupName, []);
            /** @type {Array<{ id: string, group?: string }>} */ (categoriesByGroup.get(groupName)).push(category);
        });

        // Render each group
        groupOrder.forEach(groupName => {
            const groupCategories = categoriesByGroup.get(groupName) || [];
            if (groupCategories.length === 0) return;

            // Check if this group has any content from the FILTERED maps
            // Only check mapsByCategory, not c1s, because c1s are not filtered
            const hasContent = groupCategories.some(category => {
                const categoryMaps = mapsByCategory.get(category.id);
                return categoryMaps && categoryMaps.length > 0;
            });
            if (!hasContent) return;

            // Group heading
            const groupHeading = document.createElement('div');
            groupHeading.className = 'map-list__group-heading';
            groupHeading.innerHTML = `<span>${this.escapeHtml(groupName)}</span>`;
            container.appendChild(groupHeading);

            // Render each category within this group
            groupCategories.forEach(category => {
                const categoryMaps = mapsByCategory.get(category.id);

                // Skip category if no filtered maps in this category
                if (!categoryMaps || categoryMaps.length === 0) return;

                // Category section wrapper for grid layout (no subheading)
                const categorySection = document.createElement('div');
                categorySection.className = 'category-section';
                categorySection.dataset['categoryId'] = category.id;
                container.appendChild(categorySection);

                // Get C1s for this category (rendered if category has filtered maps)
                const categoryC1s = c1s.filter(c1 => c1.category === category.id);
                const categoryClasses = classesByCategory.get(category.id) || [];

                // Build set of C2 IDs in C1s
                /** @type {Set<string>} */
                const c2sInC1s = new Set();
                categoryC1s.forEach(c1 => {
                    this.getC1ClassIds(c1).forEach(id => c2sInC1s.add(id));
                });

                // Render C1s first
                categoryC1s.forEach(c1 => {
                    const c1Card = this.createC1Card(c1, options);
                    categorySection.appendChild(c1Card);
                    // Restore slider
                    const savedKey = `c1:${c1.id}`;
                    if (this._savedSliderValues.has(savedKey)) {
                        const slider = /** @type {HTMLInputElement | null} */ (c1Card.querySelector('.timeline-slider'));
                        const labels = c1Card.querySelectorAll('.timeline-labels span');
                        if (slider) {
                            slider.value = this._savedSliderValues.get(savedKey);
                            labels.forEach((l, i) => l.classList.toggle('active', i === parseInt(slider.value)));
                        }
                    }
                    this.getC1ClassIds(c1).forEach(id => renderedClasses.add(id));
                });

                // Build conjoined targets map
                /** @type {Map<string, LegacyClass[]>} */
                const conjoinedTargets = new Map();
                categoryClasses.forEach(cls => {
                    if (c2sInC1s.has(cls.id)) return;
                    if (cls.conjoinedTo) {
                        if (!conjoinedTargets.has(cls.conjoinedTo)) conjoinedTargets.set(cls.conjoinedTo, []);
                        /** @type {LegacyClass[]} */ (conjoinedTargets.get(cls.conjoinedTo)).push(cls);
                    }
                });

                // Render class cards
                categoryClasses.forEach(cls => {
                    if (renderedClasses.has(cls.id)) return;
                    if (c2sInC1s.has(cls.id)) return;
                    if (cls.conjoinedTo) return;

                    const conjoinedSources = conjoinedTargets.get(cls.id) || [];
                    if (conjoinedSources.length > 0) {
                        const groupCard = this.createConjoinedClassGroup(conjoinedSources, cls, options);
                        categorySection.appendChild(groupCard);
                        const groupId = groupCard.dataset['groupId'];
                        const savedKey = `group:${groupId}`;
                        if (this._savedSliderValues.has(savedKey)) {
                            const slider = /** @type {HTMLInputElement | null} */ (groupCard.querySelector('.timeline-slider'));
                            const labels = groupCard.querySelectorAll('.timeline-labels span');
                            if (slider) {
                                slider.value = this._savedSliderValues.get(savedKey);
                                labels.forEach((l, i) => l.classList.toggle('active', i === parseInt(slider.value)));
                            }
                        }
                        renderedClasses.add(cls.id);
                        conjoinedSources.forEach(src => renderedClasses.add(src.id));
                    } else {
                        const classCard = this.createClassCard(cls, options);
                        categorySection.appendChild(classCard);
                        if (this._savedSliderValues.has(cls.id)) {
                            const slider = /** @type {HTMLInputElement | null} */ (classCard.querySelector('.timeline-slider'));
                            const labels = classCard.querySelectorAll('.timeline-labels span');
                            if (slider) {
                                slider.value = this._savedSliderValues.get(cls.id);
                                labels.forEach((l, i) => l.classList.toggle('active', i === parseInt(slider.value)));
                            }
                        }
                        renderedClasses.add(cls.id);
                    }
                });

                // Render featured maps not in classes
                if (categoryMaps) {
                    categoryMaps.filter(m => m.featured && !m.hidden && !mapIdToClass.has(m.id)).forEach(map => {
                        const card = this.createMapCard(map, options);
                        categorySection.appendChild(card);
                    });
                }

                // For Regional Divides, show all maps directly (no hide/show toggle)
                if (category.id === 'regional-divides') {
                    if (categoryMaps) {
                        categoryMaps.filter(m => !m.featured && !m.hidden && !mapIdToClass.has(m.id)).forEach(map => {
                            const card = this.createMapCard(map, options);
                            categorySection.appendChild(card);
                        });
                    }
                    return; // Skip the "Show More" toggle for Regional Divides
                }

                // Render non-featured maps with "Show More" toggle (unless showAllMaps is true)
                if (categoryMaps) {
                    const nonFeaturedMaps = categoryMaps.filter(m => !m.featured && !m.hidden && !mapIdToClass.has(m.id));
                    if (nonFeaturedMaps.length > 0) {
                        // If showAllMaps toggle is true, render all maps directly without hiding
                        if (this.showAllMaps) {
                            nonFeaturedMaps.forEach(map => {
                                const card = this.createMapCard(map, options);
                                categorySection.appendChild(card);
                            });
                        } else {
                            // Original behavior: hide behind "Show X more maps" button
                            const moreContainer = document.createElement('div');
                            moreContainer.className = 'category-more-maps category-more-maps--collapsed';
                            moreContainer.dataset['categoryId'] = category.id;

                            nonFeaturedMaps.forEach(map => {
                                const card = this.createMapCard(map, options);
                                moreContainer.appendChild(card);
                            });

                            // Restore expanded state if previously expanded
                            const wasExpanded = savedExpandedCategories.has(category.id);
                            if (wasExpanded) {
                                moreContainer.classList.remove('category-more-maps--collapsed');
                                moreContainer.classList.add('category-more-maps--expanded');
                            }

                            categorySection.appendChild(moreContainer);

                            // Add toggle button
                            const toggleBtn = document.createElement('button');
                            toggleBtn.className = 'category-more-toggle' + (wasExpanded ? ' category-more-toggle--expanded' : '');
                            toggleBtn.innerHTML = `
                                <span class="category-more-toggle__text">${wasExpanded ? 'Show fewer maps' : `Show ${nonFeaturedMaps.length} more maps`}</span>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M6 9l6 6 6-6"/>
                                </svg>
                            `;
                            toggleBtn.addEventListener('click', () => {
                                const isExpanded = moreContainer.classList.toggle('category-more-maps--expanded');
                                moreContainer.classList.toggle('category-more-maps--collapsed', !isExpanded);
                                toggleBtn.classList.toggle('category-more-toggle--expanded', isExpanded);
                                // The button's own markup, just written.
                            /** @type {Element} */ (toggleBtn.querySelector('.category-more-toggle__text')).textContent =
                                    isExpanded ? 'Show fewer maps' : `Show ${nonFeaturedMaps.length} more maps`;
                            });
                            categorySection.appendChild(toggleBtn);
                        }
                    }
                }
            });
        });

        // ============================================
        // Render Books Section (from books.json)
        // ============================================
        if (this.booksData && this.booksData.books && this.booksData.books.length > 0) {
            const bookCategories = this.booksData.categories || [];
            const bookCategoryById = new Map(bookCategories.map(cat => [cat.id, cat]));
            const shouldShowBooks = !this.searchQuery || this.booksData.books.some(book =>
                this._bookMatchesSearch(book, bookCategoryById.get(book.category || 'other'), this.searchQuery)
            );

            if (shouldShowBooks && (this.currentCategory === undefined || this.currentCategory === 'all' || !this.currentCategory)) {
                // Create books group header
                const booksGroupHeader = document.createElement('div');
                booksGroupHeader.className = 'category-group-header';
                booksGroupHeader.innerHTML = `<h3 class="category-group-title">${lucideIcon('book-open')}<span>Books &amp; Documents</span></h3>`;
                container.appendChild(booksGroupHeader);

                // Group books by category
                /** @type {Map<string, Book[]>} */
                const booksByCategory = new Map();
                this.booksData.books.forEach(book => {
                    const cat = book.category || 'other';
                    if (!booksByCategory.has(cat)) booksByCategory.set(cat, []);
                    /** @type {Book[]} */ (booksByCategory.get(cat)).push(book);
                });

                bookCategories.forEach(cat => {
                    const catBooks = booksByCategory.get(cat.id);
                    if (!catBooks || catBooks.length === 0) return;

                    // Filter by search if active
                    let filteredBooks = catBooks;
                    if (this.searchQuery) {
                        filteredBooks = catBooks.filter(book => this._bookMatchesSearch(book, cat, this.searchQuery));
                        if (filteredBooks.length === 0) return;
                    }

                    // Create category section
                    const catSection = document.createElement('div');
                    catSection.className = 'category-section';
                    catSection.innerHTML = `
                        <div class="category-section__header">
                            <span class="category-section__icon">${bookCategoryIcon(cat)}</span>
                            <h3 class="category-section__title">${this.escapeHtml(cat.name)}</h3>
                        </div>
                    `;

                    // Render book cards
                    filteredBooks.forEach(book => {
                        const card = document.createElement('div');
                        card.className = 'map-card book-card';
                        card.innerHTML = this._buildBookCardHtml(book);
                        catSection.appendChild(card);
                    });

                    container.appendChild(catSection);
                });
            }
        }

        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('[data-book-view]')).forEach((btn) => {
            btn.addEventListener('click', () => {
                this.openCatalogueBookViewer(/** @type {string} */ (btn.dataset['bookView']), btn.dataset['bookFormat'] || 'pdf');
            });
        });

        // shownMaps, when supplied, counts the same PUBLIC set as totalMaps. Counting
        // `maps.length` against a public total produced "1,012 of 893 maps".
        this.updateFilterStats(options.shownMaps ?? maps.length, options.totalMaps || maps.length);
    }

    /** @param {number} shown @param {number} total */
    updateFilterStats(shown, total) {
        const text = shown === total
            ? `${siteNumber(total)} maps`
            : `${siteNumber(shown)} of ${siteNumber(total)} maps`;
        // Cache so renderFlatView (which runs async after this call) can re-apply
        // the value once it has finished building the TOC and the
        // #catalogueTocStats element exists in the DOM.
        this._lastFilterStatsText = text;
        const statsEl = document.getElementById('filterStats');
        if (statsEl) statsEl.textContent = text;
        // Also reflect into the TOC top-row stats slot (always visible at the top
        // of the catalogue alongside the section toplinks).
        const tocStatsEl = document.getElementById('catalogueTocStats');
        if (tocStatsEl) tocStatsEl.textContent = text;
    }

    // ============================================
    // Flat Catalogue View
    // ============================================

    setupCatalogueViewToggle() {
        const toggleContainer = document.getElementById('catalogueViewToggle');
        if (!toggleContainer) return;

        /** @type {NodeListOf<ViewElement>} */ (toggleContainer.querySelectorAll('.catalogue-view-toggle__btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const view = btn.dataset['view'];
                this.setCatalogueViewMode(view);
            });
        });

        // Grouped view remains in code but is hidden/inaccessible in UI.
        toggleContainer.classList.add('hidden');
        this.setCatalogueViewMode('flat');
    }

    /** @param {string | undefined} _mode the mode asked for: the catalogue is always flat */
    setCatalogueViewMode(_mode) {
        const flatView = document.getElementById('catalogueFlatView');
        const toggleContainer = document.getElementById('catalogueViewToggle');
        const categoryPillsContainer = /** @type {HtmlRoot} */ (document).querySelector('.category-pills-container');
        const providerPillsContainer = /** @type {HtmlRoot} */ (document).querySelector('.provider-pills-container');
        if (!flatView || !toggleContainer) return;

        const forcedMode = 'flat';
        const isFlat = true;

        // Update toggle buttons
        /** @type {NodeListOf<ViewElement>} */ (toggleContainer.querySelectorAll('.catalogue-view-toggle__btn')).forEach(btn => {
            btn.classList.toggle('catalogue-view-toggle__btn--active', btn.dataset['view'] === forcedMode);
        });

        // Flat-only catalogue view.
        if (isFlat) {
            flatView.classList.remove('hidden');
            if (!flatView.dataset['rendered']) {
                if (this.shouldDeferMobileCatalogueRender()) {
                    this.renderDeferredMobileCatalogueShell();
                } else {
                    this.requestFlatViewRender(this._lastMapListOptions || {}, { defer: this.isMobile });
                }
            }
        }

        // Flat mode: hide top category/provider filters as requested.
        if (categoryPillsContainer) {
            categoryPillsContainer.classList.toggle('hidden', isFlat);
        }
        if (providerPillsContainer) {
            providerPillsContainer.classList.toggle('hidden', isFlat);
        }

        writeStored('catalogue-view', forcedMode);
        this._catalogueViewMode = forcedMode;
        this.updateCatalogueHomeButton();
    }

    /** @param {MapListOptions} [options] @returns {Promise<true | void>} */
    async renderFlatView(options = {}) {
        if (typeof window !== 'undefined' && window.__civgraphTest2) {
            const t = window.__civgraphTest2.flatRenders || (window.__civgraphTest2.flatRenders = []);
            if (t.length < 50) t.push(String(new Error().stack || '').split(String.fromCharCode(10)).slice(1, 7).join(' | '));
        }
        const container = document.getElementById('catalogueFlatView');
        if (!container) {
            // A render that does nothing and says nothing is how a wrong diagnosis
            // survives. On 2026-08-22 this returning silently was read as evidence that
            // the catalogue rendered nothing at all -- it was written up as a production
            // bug and reported as the highest-priority item on the backlog, and it was
            // not one. The container was simply being asked for before it existed.
            //
            // Warn rather than throw: a missing container is a real condition on pages
            // that legitimately have no catalogue, so failing hard would break them. But
            // it must leave a trace.
            console.warn('[catalogue] renderFlatView: #catalogueFlatView is not in the DOM; nothing rendered.');
            return;
        }
        if (catalogueNextRequested() && !this._catalogueBookView) {
            await this._renderCatalogueNext(container, /** @type {{ query?: string }} */ (options));
            return true;
        }
        if (this.shouldDeferMobileCatalogueRender()) {
            this.renderDeferredMobileCatalogueShell();
            return;
        }
        const renderToken = Symbol('flat-render');
        this._flatRenderToken = renderToken;
        await Promise.all([this.ensureThumbnailManifest(), this.ensureFeatureCountManifest()]);
        if (this._flatRenderToken !== renderToken) return;
        const activeSearchQuery = String(this._catalogueSearchQuery || /** @type {HTMLInputElement | null} */ (document.getElementById('searchInput'))?.value || '').trim();
        if (activeSearchQuery) {
            await this.renderCatalogueSearchResults(activeSearchQuery);
            return;
        }
        const singleSectionCatalogue = Boolean(this.singleSectionFlatCatalogue);
        const activeSectionKey = singleSectionCatalogue
            ? (options.flatSectionKey ?? this._flatActiveSectionKey ?? null)
            : null;
        if (singleSectionCatalogue) {
            this._flatActiveSectionKey = activeSectionKey;
        }
        const boundedMobileCatalogue = !singleSectionCatalogue && this.shouldUseBoundedMobileCatalogue(options);

        if (this._catalogueBookView) {
            const book = dataService.getBookById(this._catalogueBookView.bookId);
            if (!book) {
                this._catalogueBookView = null;
                this._applyCatalogueBookViewerChrome(false);
            } else {
                let markdownText = '';
                if (this._catalogueBookView.format === 'markdown') {
                    try {
                        markdownText = await this._getBookMarkdownText(book);
                    } catch (err) {
                        console.error('[UIController] Failed to load book markdown:', err);
                        markdownText = 'Failed to load Markdown file.';
                    }
                }

                this._applyCatalogueBookViewerChrome(true);
                container.classList.add('catalogue-flat-view--book-viewer');
                container.innerHTML = this._renderCatalogueBookViewer(book, /** @type {{ bookId: string, format: string }} */ (this._catalogueBookView).format, markdownText);
                container.dataset['rendered'] = 'true';
                this.hydrateLazyThumbnails(container);

                container.querySelector('[data-book-view-close]')?.addEventListener('click', () => {
                    this.showCatalogueListView(true);
                });
                // The viewer's format switches are buttons.
                /** @type {NodeListOf<ViewButton>} */ (container.querySelectorAll('[data-book-view-format]')).forEach((btn) => {
                    btn.addEventListener('click', () => {
                        if (btn.disabled) return;
                        this.openCatalogueBookViewer(book.id, btn.dataset['bookViewFormat'] || 'pdf');
                    });
                });

                this.updateCatalogueHomeButton();
                return;
            }
        }

        this._applyCatalogueBookViewerChrome(false);
        container.classList.remove('catalogue-flat-view--book-viewer');

        const allClasses = dataService.getAllClasses() || [];
        const classById = new Map(allClasses.map(cls => [cls.id, cls]));
        const mapById = new Map((/** @type {MapRecord[]} */ ((dataService.maps?.maps) || [])).map(map => [map.id, map]));

        // Flat mode map C1 cards, in the exact order requested.
        /** @type {FlatCard[]} */
        const c1Cards = [
            // ── Historic Geographies ──
            { id: 'flat-townlands', name: 'Townlands', years: '', extent: 'Ireland', mapIds: ['all-ireland-townlands'] },
            { id: 'flat-civil-parishes', name: 'Civil Parishes', years: '', extent: 'Ireland', classIds: ['ireland-civil-parishes'], thumbMapId: 'civil-parishes-by-province' },
            { id: 'flat-baronies', name: 'Baronies', years: '', extent: 'Ireland', mapIds: ['baronies-all-ireland'] },
            { id: 'flat-counties', name: 'Counties (Ireland)', years: '1899-1977', extent: 'Ireland', classIds: ['ni-counties'] },
            { id: 'flat-provinces', name: 'Provinces', years: '1899-1955', extent: 'Ireland', classIds: ['ireland-provinces'], mapIds: ['tailte-province-boundaries-generalised-20m'] },
            { id: 'flat-polities', name: 'Polities', years: '', extent: '', mapIds: ['ni-1921', 'roi-1938'] },
            // ── Topography ──
            { id: 'flat-place-names', name: 'Place Names (Northern Ireland)', years: '', extent: 'Northern Ireland', mapIds: ['place-names-gazetteer'] },
            { id: 'flat-street-names', name: 'Street Names (Northern Ireland)', years: '', extent: 'Northern Ireland', mapIds: ['streetnames-gazetteer'] },
            { id: 'flat-tailte-physical', name: 'Physical Features (Republic of Ireland, Tailte Éireann)', years: '', extent: 'Republic of Ireland', thumbMapId: 'tailte-lakes-reservoirs', mapIds: ['tailte-boundaries-seawater-area', 'tailte-boundaries-seawater-line', 'tailte-coast', 'tailte-high-water-mark', 'tailte-hydro-nodes', 'tailte-lakes-reservoirs', 'tailte-mountains', 'tailte-reservoirs', 'tailte-shore', 'tailte-vegetation-areas', 'tailte-water', 'tailte-watercourse-start-end-points', 'tailte-waterfalls', 'tailte-low-water-mark'] },
            { id: 'flat-tailte-transport', name: 'Transport Network (Republic of Ireland, Tailte Éireann)', years: '', extent: 'Republic of Ireland', thumbMapId: 'tailte-roads', mapIds: ['tailte-airfield-area', 'tailte-airports', 'tailte-border-exits-entrances', 'tailte-ferry-crossing', 'tailte-main-harbours', 'tailte-motorway-access-exit-points', 'tailte-other-harbours', 'tailte-rail-network', 'tailte-railway-stations', 'tailte-road-rail-intersections', 'tailte-road-interchanges', 'tailte-road-intersections', 'tailte-roads', 'tailte-runways', 'tailte-ferry-station'] },
            // Was a Tailte grab-bag: Gaeltacht, NUTS 2, NUTS 3 and provinces all sat here purely
            // because Tailte published them together, while the catalogue already had a card for
            // each of those subjects. They now sit with their own kind; rural areas has nowhere
            // to go yet and keeps this card alive on its own.
            { id: 'flat-tailte-regions', name: 'Regions & Boundaries (Republic of Ireland, Tailte Éireann)', years: '', extent: 'Republic of Ireland', mapIds: ['tailte-rural-areas'] },
            { id: 'flat-tailte-settlements', name: 'Settlements & Names (Republic of Ireland, Tailte Éireann)', years: '', extent: 'Republic of Ireland', mapIds: ['tailte-centres-of-population', 'tailte-geographical-names', 'tailte-settlements-generalised-20m'] },
            { id: 'flat-tailte-built', name: 'Heritage & Infrastructure (Republic of Ireland, Tailte Éireann)', years: '', extent: 'Republic of Ireland', mapIds: ['tailte-heritage', 'tailte-power-plant'] },
            { id: 'flat-tailte-hvd', name: 'High Value Datasets (Republic of Ireland, Tailte Éireann)', years: '', extent: 'Republic of Ireland', mapIds: ['tailte-hvd-rail-points', 'tailte-hvd-water-single-stream', 'tailte-hvd-locales', 'tailte-hvd-building-groups', 'tailte-hvd-rail-network-segment', 'tailte-hvd-way-points', 'tailte-hvd-way-gdf2', 'tailte-hvd-sites', 'tailte-hvd-cadastral-parcels-leasehold', 'tailte-hvd-water-points'] },
            { id: 'flat-seas', name: 'Seas (2023) (These islands)', years: '2023', extent: 'These islands', mapIds: ['britain-ireland-seas'] },
            { id: 'flat-islands', name: 'Islands', years: '', extent: '', mapIds: ['ireland-island'] },
            { id: 'flat-rivers', name: 'Rivers (2016) (Northern Ireland)', years: '2016', extent: 'Northern Ireland', mapIds: ['rivers-2016'] },
            // ── Local Government ──
            { id: 'flat-lgds', name: 'Local Government Districts (Northern Ireland) (1973-)', years: '1972-2022', extent: 'Northern Ireland', classIds: ['ni-lgds'],
              // OSNI's own 1993 LGD layers; without a card they formed a second "Local
              // Government Districts" row (the category's name) with the trusts below.
              mapIds: ['osni-open-data-50k-boundaries-local-government-districts-1993', 'osni-open-data-largescale-boundaries-local-government-districts-1993'] },
            // Three local-authority cards, split by jurisdiction and partition. The
            // pre-partition set is all-Ireland: before 1921 there was one system, created
            // by the Local Government (Ireland) Act 1898 and effective from 1899, which is
            // why that card's range opens earlier than its earliest map.
            { id: 'flat-ireland-local-authorities-pre-partition', name: 'Local Authorities (Ireland, pre-partition)', years: '1899-1920', extent: 'Ireland', classIds: ['ireland-local-authorities-pre-partition'] },
            { id: 'flat-roi-local-authorities', name: 'Local Authorities (Republic of Ireland)', years: '1921-2019', extent: 'Republic of Ireland', classIds: ['roi-local-authorities'] },
            // Its own card: without one it fell into the catch-all for the category and was
            // titled "Local Government Districts", a second row of that name holding a
            // Republic of Ireland layer.
            { id: 'flat-roi-municipal-districts', name: 'Municipal Districts (Republic of Ireland)', years: '2019', extent: 'Republic of Ireland', classIds: ['roi-municipal-districts'] },
            { id: 'flat-admin-counties', name: 'Local Authorities (Northern Ireland) (1921)', years: '1921', extent: 'Northern Ireland', classIds: ['ni-admin-counties'] },
            { id: 'flat-admin-areas', name: 'Administrative Areas (Northern Ireland) (1920-1973)', years: '1921-1969', extent: 'Northern Ireland', classIds: ['ni-admin-areas'] },
            { id: 'flat-elb', name: 'Education and Library Boards (Northern Ireland)', years: '1984-1993', extent: 'Northern Ireland', classIds: ['ni-elb'] },
            { id: 'flat-hsct', name: 'Health and Social Care Trusts (Northern Ireland) (2007)', years: '2007', extent: 'Northern Ireland', mapIds: ['hsct-2007', 'ni-health-trust-boundaries'] },
            { id: 'flat-roi-garda-areas', name: 'An Garda Síochána Areas (Republic of Ireland)', years: '2011', extent: 'Republic of Ireland', classIds: ['roi-garda-areas'] },
            { id: 'flat-roi-gaeltacht', name: 'Gaeltacht Areas (Republic of Ireland)', years: '1926-1982', extent: 'Republic of Ireland', classIds: ['roi-gaeltacht'],
              mapIds: ['tailte-gaeltacht-boundaries-generalised-20m', 'tailte-gaeltacht-language-planning-area-boundaries-generalised-20m'] },
            // ── District-level Electoral Units ──
            { id: 'flat-roi-lea', name: 'Local Electoral Areas (Republic of Ireland)', years: '2008', extent: 'Republic of Ireland', classIds: ['roi-lea'] },
            { id: 'flat-deas', name: 'District Electoral Areas (1973-)', years: '1972-2012', extent: 'Northern Ireland', classIds: ['ni-deas'] },
            { id: 'flat-county-eds', name: 'County Electoral Divisions (Northern Ireland)', years: '1921-1969', extent: 'Northern Ireland', classIds: ['ni-county-eds'] },
            { id: 'flat-dublin-electoral-counties', name: 'Dublin Electoral Counties (1985)', years: '1985', extent: 'Ireland', classIds: ['roi-dublin-electoral-counties'] },
            // ── Wards & Electoral Divisions ──
            { id: 'flat-wards', name: 'Wards (Northern Ireland) (1973-)', years: '1972-2022', extent: 'Northern Ireland', classIds: ['ni-wards'] },
            { id: 'flat-deds', name: 'District Electoral Divisions (Northern Ireland) (1920-1973)', years: '1912-1969', extent: 'Northern Ireland', classIds: ['ni-deds'] },
            { id: 'flat-eds-pre-partition', name: 'District Electoral Divisions/Wards (Ireland, pre-partition)', years: '1911-1919', extent: 'Ireland',
              mapIds: ['eds-1911', 'eds-1912', 'eds-1914', 'eds-1915', 'eds-1919-04-01'] },
            { id: 'flat-roi-deds', name: 'Electoral Divisions', years: '1921-2019', extent: 'Republic of Ireland',
              mapIds: [
                  'eds-roi-1921-05-03', 'eds-roi-1931', 'eds-roi-1936',
                  'eds-roi-1941', 'eds-roi-1942', 'eds-roi-1943', 'eds-roi-1944', 'eds-roi-1946',
                  'eds-roi-1950', 'eds-roi-1953', 'eds-roi-1954', 'eds-roi-1955', 'eds-roi-1957', 'eds-roi-1965',
                  'eds-roi-1966', 'eds-roi-1970',
                  'eds-1971', 'eds-1977', 'eds-1980', 'eds-1983', 'eds-roi-1985',
                  'eds-1986', 'eds-1994', 'eds-1997', 'eds-2019'
              ] },
            { id: 'flat-nra', name: 'Neighbourhood Renewal Areas (Northern Ireland)', years: '', extent: 'Northern Ireland', mapIds: ['nra'] },
            { id: 'flat-eoni-polling', name: 'EONI Polling Stations', years: '', extent: 'Northern Ireland',
              mapIds: ['eoni-polling-stations'] },
            // ── Settlements & Built-Up Areas ──
            { id: 'flat-settlements', name: 'Settlements', years: '2005-2015', extent: 'Northern Ireland', classIds: ['ni-settlements'] },
            { id: 'flat-settlements-roi', name: 'Settlements', years: '2011-2015', extent: 'Republic of Ireland', classIds: ['roi-settlements'] },
            { id: 'flat-roi-legal-towns', name: 'Legal Towns and Cities (Republic of Ireland)', years: '2011', extent: 'Republic of Ireland', classIds: ['roi-legal-towns'] },
            { id: 'flat-tailte-builtup', name: 'TÉ Built-Up Areas', years: '', extent: 'Ireland',
              mapIds: ['tailte-built-up-1m', 'tailte-built-up-points-250k'] },
            { id: 'flat-cso-urban', name: 'CSO Urban Areas (2022)', years: '2022', extent: 'Republic of Ireland',
              mapIds: ['cso-urban-areas-2022'] },
            // ── Census Geographies ──
            { id: 'flat-cso-eds', name: 'CSO Electoral Divisions (Republic of Ireland) (2006-)', years: '2006-2022', extent: 'Republic of Ireland', mapIds: ['eds-2006', 'eds-2022'] },
            { id: 'flat-small-census', name: 'Small Census Units (Northern Ireland) (2001-present)', years: '2001-2021', extent: 'Northern Ireland', classIds: ['ni-small-census'] },
            { id: 'flat-roi-small-census', name: 'Small Census Units (Republic of Ireland)', years: '2011-2022', extent: 'Republic of Ireland', classIds: ['roi-small-census'] },
            { id: 'flat-super-census', name: 'Super Census Units (Northern Ireland) (2001-present)', years: '2001-2021', extent: 'Northern Ireland', classIds: ['ni-super-census'] },
            { id: 'flat-ttwa', name: 'Travel To Work Areas (Northern Ireland) (2007-present)', years: '2007-2011', extent: 'Northern Ireland', classIds: ['ni-ttwa'] },
            { id: 'flat-census-grid', name: 'Census Grid (2021) (Northern Ireland)', years: '2021', extent: 'Northern Ireland', mapIds: ['census-grid-2021'] },
            { id: 'flat-nuts2', name: 'NUTS 2 Regions (Ireland)', years: '2011', extent: 'Ireland', mapIds: ['nuts-2-all-ireland', 'nuts-2-roi', 'tailte-nuts2-boundaries-ungeneralised'] },
            { id: 'flat-nuts3', name: 'NUTS 3 Regions (2003) (Northern Ireland)', years: '2003', extent: 'Northern Ireland', mapIds: ['nuts-3', 'tailte-nuts3-boundaries-generalised-20m'] },
            // ── Constituencies ──
            { id: 'flat-eu-parliament', name: 'European Parliament Constituencies (1979-)', years: '1979-2024', extent: 'Ireland', classIds: ['eu-parliament'] },
            { id: 'flat-uk-parliament', name: 'UK Parliamentary Constituencies (1885-)', years: '1885-2023', extent: 'Ireland / Northern Ireland', classIds: ['pre-1921-pcs', 'ni-pcs'] },
            { id: 'flat-dail', name: 'Dáil Éireann Constituencies (1923-)', years: '1923-2023', extent: 'Republic of Ireland', classIds: ['roi-dail'] },
            { id: 'flat-ni-parliament', name: 'Parliament of Northern Ireland Constituencies (1920-1973)', years: '1920-1969', extent: 'Northern Ireland', classIds: ['ni-parliament'] },
            { id: 'flat-assembly-areas', name: 'Assembly Areas (1998-)', years: '1995-2023', extent: 'Northern Ireland', classIds: ['ni-assembly'] },
            { id: 'flat-assembly-1982', name: 'Assembly Constituencies (1982)', years: '1982', extent: 'Northern Ireland', classIds: ['ni-assembly-1982'] },
            { id: 'flat-con-conv', name: 'Constitutional Convention Constituencies (1975)', years: '1975', extent: 'Northern Ireland', classIds: ['ni-constitutional-convention'] },
            { id: 'flat-assembly-1973', name: 'Assembly Constituencies (1973)', years: '1970', extent: 'Northern Ireland', classIds: ['ni-assembly-1973'] },
            { id: 'flat-forum', name: 'Forum Constituencies (1996)', years: '1995', extent: 'Northern Ireland', classIds: ['ni-forum'] },
            { id: 'flat-referendum', name: 'Referendum Counting Areas (1975-)', years: '1973-2016', extent: 'Northern Ireland', classIds: ['ni-referendum-areas'] },
            // ── Census 2021 Data (Northern Ireland) ──
            {
                id: 'flat-data-2021-population', name: 'Data - Census 2021: Usual resident population', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-population-lgd',
                    'data-2021-population-dea',
                    'data-2021-population-ward',
                    'data-2021-population-settlement',
                    'data-2021-population-sdz',
                    'data-2021-population-dz'
                ]
            },
            {
                id: 'flat-data-2021-population-density', name: 'Data - Census 2021: Population density', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-population-density-lgd',
                    'data-2021-population-density-dea',
                    'data-2021-population-density-sdz',
                    'data-2021-population-density-dz'
                ]
            },
            {
                id: 'flat-data-2021-households', name: 'Data - Census 2021: Total households', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-households-lgd',
                    'data-2021-households-dea',
                    'data-2021-households-ward',
                    'data-2021-households-settlement',
                    'data-2021-households-sdz',
                    'data-2021-households-dz'
                ]
            },
            {
                id: 'flat-data-2021-household-size', name: 'Data - Census 2021: Average household size', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-household-size-lgd',
                    'data-2021-household-size-dea',
                    'data-2021-household-size-ward',
                    'data-2021-household-size-settlement',
                    'data-2021-household-size-sdz',
                    'data-2021-household-size-dz'
                ]
            },
            {
                id: 'flat-data-2021-female-share', name: 'Data - Census 2021: Female population share', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-female-share-lgd',
                    'data-2021-female-share-ward',
                    'data-2021-female-share-settlement'
                ]
            },
            {
                id: 'flat-data-2021-born-in-ni', name: 'Data - Census 2021: Born in Northern Ireland', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-born-in-ni-lgd',
                    'data-2021-born-in-ni-ward',
                    'data-2021-born-in-ni-settlement'
                ]
            },
            {
                id: 'flat-data-2021-irish-knowledge', name: 'Data - Census 2021: Some ability in Irish', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-irish-knowledge-lgd',
                    'data-2021-irish-knowledge-ward',
                    'data-2021-irish-knowledge-settlement'
                ]
            },
            {
                id: 'flat-data-2021-ulster-scots-knowledge', name: 'Data - Census 2021: Some ability in Ulster-Scots', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-ulster-scots-knowledge-lgd',
                    'data-2021-ulster-scots-knowledge-ward',
                    'data-2021-ulster-scots-knowledge-settlement'
                ]
            },
            {
                id: 'flat-data-2021-religion-catholic', name: 'Data - Census 2021: Religion (% Catholic)', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-religion-catholic-lgd',
                    'data-2021-religion-catholic-ward',
                    'data-2021-religion-catholic-settlement'
                ]
            },
            {
                id: 'flat-data-2021-catholic-background', name: 'Data - Census 2021: Catholic community background', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-catholic-background-lgd',
                    'data-2021-catholic-background-ward',
                    'data-2021-catholic-background-settlement'
                ]
            },
            {
                id: 'flat-data-2021-limiting-condition', name: 'Data - Census 2021: Day-to-day activities limited', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-limiting-condition-lgd',
                    'data-2021-limiting-condition-ward',
                    'data-2021-limiting-condition-settlement'
                ]
            },
            {
                id: 'flat-data-2021-unpaid-care', name: 'Data - Census 2021: Provides unpaid care', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-unpaid-care-lgd',
                    'data-2021-unpaid-care-ward',
                    'data-2021-unpaid-care-settlement'
                ]
            },
            {
                id: 'flat-data-2021-no-car', name: 'Data - Census 2021: Households with no car or van', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-no-car-lgd',
                    'data-2021-no-car-ward',
                    'data-2021-no-car-settlement'
                ]
            },
            {
                id: 'flat-data-2021-owner-occupied', name: 'Data - Census 2021: Owner-occupied households', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-owner-occupied-lgd',
                    'data-2021-owner-occupied-ward',
                    'data-2021-owner-occupied-settlement'
                ]
            },
            {
                id: 'flat-data-2021-social-rented', name: 'Data - Census 2021: Social-rented households', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-social-rented-lgd',
                    'data-2021-social-rented-ward',
                    'data-2021-social-rented-settlement'
                ]
            },
            {
                id: 'flat-data-2021-private-rented', name: 'Data - Census 2021: Private-rented households', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-private-rented-lgd',
                    'data-2021-private-rented-ward',
                    'data-2021-private-rented-settlement'
                ]
            },
            {
                id: 'flat-data-2021-no-quals', name: 'Data - Census 2021: No qualifications', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-no-quals-lgd',
                    'data-2021-no-quals-ward',
                    'data-2021-no-quals-settlement'
                ]
            },
            {
                id: 'flat-data-2021-level-4-plus', name: 'Data - Census 2021: Level 4+ qualifications', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-level-4-plus-lgd',
                    'data-2021-level-4-plus-ward',
                    'data-2021-level-4-plus-settlement'
                ]
            },
            {
                id: 'flat-data-2021-unemployed', name: 'Data - Census 2021: Unemployed', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-unemployed-lgd',
                    'data-2021-unemployed-ward',
                    'data-2021-unemployed-settlement'
                ]
            },
            {
                id: 'flat-data-2021-work-from-home', name: 'Data - Census 2021: Work mainly at or from home', years: '2021', extent: 'Northern Ireland',
                mapIds: [
                    'data-2021-work-from-home-lgd',
                    'data-2021-work-from-home-ward',
                    'data-2021-work-from-home-settlement'
                ]
            },
            // ── Heritage & Built Environment ──
            {
                id: 'flat-historic-sites',
                name: 'Historic Sites',
                years: '',
                extent: 'Ireland',
                mapIds: [
                    'historic-bullaun-stones',
                    'historic-crannog',
                    'historic-ringfort-cashel',
                    'historic-ringfort-rath',
                    'historic-ringfort-unclassified',
                    'historic-rock-scribing',
                    'historic-standing-stones',
                    'historic-wedge-tomb'
                ]
            },
            {
                id: 'flat-catholic-parishes',
                name: 'Catholic Parishes',
                years: '2011',
                extent: 'Dublin',
                mapIds: ['catholic-dublin-parishes']
            },
            {
                id: 'flat-catholic-dioceses',
                name: 'Catholic Dioceses',
                years: '',
                extent: 'Ireland',
                mapIds: ['catholic-dioceses']
            },
            { id: 'flat-hed-heritage', name: 'Heritage Sites', years: '', extent: 'Northern Ireland',
              mapIds: [
                  'hed-listed-buildings', 'hed-scheduled-monument-areas', 'hed-sites-and-monuments',
                  'hed-defence-heritage', 'hed-industrial-heritage',
                  'ni-listed-buildings', 'ni-scheduled-monument-areas', 'ni-defence-heritage', 'ni-industrial-heritage'
              ] },
            { id: 'flat-glpr', name: 'NI Government Land & Property Register (snapshots)', years: '2020-2023', extent: 'Northern Ireland',
              mapIds: [
                  'glpr-2020-03', 'glpr-2021-03', 'glpr-2021-08',
                  'glpr-2021-09', 'glpr-2022-04', 'glpr-2023-04'
              ] },
            { id: 'flat-peacelines', name: 'Peacelines (Northern Ireland)', years: '', extent: 'Northern Ireland', mapIds: ['peacelines'] },
            { id: 'flat-roi-planning', name: 'ROI National Planning Applications', years: '', extent: 'Republic of Ireland',
              mapIds: ['roi-national-planning-applications'] },
            // ── Environment, Water & Geology ──
            {
                id: 'flat-designated-sites', name: 'Designated & Protected Sites (NIEA)', years: '', extent: 'Northern Ireland',
                mapIds: [
                    'designated-aonb',
                    'designated-assi',
                    'designated-nnr',
                    'designated-ramsar',
                    'designated-sac',
                    'designated-spa',
                    'designated-whs',
                    'designated-lca'
                ]
            },
            {
                id: 'flat-hills-mountains-britain-ireland',
                name: 'Britain and Ireland Hills and Mountains',
                years: '2026',
                extent: 'Britain and Ireland',
                classIds: ['dobih-britain-ireland-hills-and-mountains'],
                thumbMapId: 'dobih-v18-4'
            },
            {
                id: 'flat-hills-mountains-ireland',
                name: 'Ireland Hills and Mountains',
                years: '2026',
                extent: 'Ireland',
                classIds: ['dobih-ireland-hills-and-mountains'],
                thumbMapId: 'dobih-v18-4-arderins'
            },
            {
                id: 'flat-hills-mountains-england-wales',
                name: 'England and Wales Hills and Mountains',
                years: '2026',
                extent: 'England and Wales',
                classIds: ['dobih-england-wales-hills-and-mountains'],
                thumbMapId: 'dobih-v18-4-nuttalls'
            },
            {
                id: 'flat-hills-mountains-scotland',
                name: 'Scotland Hills and Mountains',
                years: '2026',
                extent: 'Scotland',
                classIds: ['dobih-scotland-hills-and-mountains'],
                thumbMapId: 'dobih-v18-4-munros'
            },
            {
                id: 'flat-habitat-networks', name: 'Habitat Networks (Ulster Wildlife)', years: '2020-2021', extent: 'Northern Ireland',
                mapIds: [
                    'habitat-coastal-grouped',
                    'habitat-woodland-grouped',
                    'habitat-grassland-grouped',
                    'habitat-wetland-grouped',
                    'habitat-bog',
                    'habitat-deciduous-woodland',
                    'habitat-ancient-semi-natural-woodland',
                    'habitat-fen',
                    'habitat-heath',
                    'habitat-lake',
                    'habitat-pond',
                    'habitat-river',
                    'habitat-reedbed',
                    'habitat-acid-grassland',
                    'habitat-calcareous-grassland',
                    'habitat-lowland-meadow',
                    'habitat-purple-moor-grass',
                    'habitat-traditional-orchard',
                    'habitat-wood-pasture-parkland',
                    'habitat-coastal-sand-dune',
                    'habitat-coastal-saltmarsh',
                    'habitat-coastal-vegetated-shingle',
                    'habitat-maritime-cliff-slope',
                    'habitat-limestone-pavement'
                ]
            },
            { id: 'flat-niea-extra', name: 'NIEA Catchments, Waste & Water Bodies', years: '2013-2021', extent: 'Northern Ireland',
              mapIds: [
                  'niea-catchment-stakeholder-groups', 'niea-local-management-areas',
                  'niea-river-segments', 'niea-transitional-water-bodies',
                  'niea-landfill-sites-2013', 'niea-landfill-sites-2014', 'niea-landfill-sites-2015',
                  'niea-landfill-sites-2016', 'niea-landfill-sites-2017', 'niea-waste-sites-2021'
              ] },
            { id: 'flat-ni-mineral', name: 'NI Mineral & Mining Licences', years: '', extent: 'Northern Ireland',
              mapIds: ['ni-mineral-prospecting-licences', 'ni-mining-leases'] },
            { id: 'flat-ni-livestock', name: 'NI Livestock Density (DAERA)', years: '', extent: 'Northern Ireland',
              mapIds: [
                  'ni-livestock-bovine', 'ni-livestock-caprine', 'ni-livestock-ovine',
                  'ni-livestock-porcine', 'ni-livestock-poultry'
              ] },
            {
                id: 'flat-water-quality', name: 'Water Quality and Hydrology', years: '', extent: 'Northern Ireland',
                mapIds: [
                    'wq-surface-water-bodies-2015',
                    'wq-wfd-river-water-bodies',
                    'wq-wfd-monitoring-sites',
                    'wq-lake-water-bodies',
                    'wq-groundwater-bodies',
                    'wq-groundwater-dwpa',
                    'wq-surface-dwpa',
                    'wq-agricultural-critical-risk',
                    'wq-network-contribution',
                    'wq-river-quality-1990-2018',
                    'wq-aquatroll-realtime',
                    'wq-ni-water-drinking'
                ]
            },
            {
                id: 'flat-rwq-parameters', name: 'River Water Quality 1990–2018 - by parameter', years: '1990-2018', extent: 'Northern Ireland',
                mapIds: [
                    'wq-rwq-ph',
                    'wq-rwq-dissolved-oxygen',
                    'wq-rwq-biochemical-oxygen-demand',
                    'wq-rwq-ammonia',
                    'wq-rwq-nitrate',
                    'wq-rwq-nitrite',
                    'wq-rwq-dissolved-iron',
                    'wq-rwq-dissolved-copper',
                    'wq-rwq-dissolved-zinc',
                    'wq-rwq-suspended-solids',
                    'wq-rwq-conductivity',
                    'wq-rwq-alkalinity',
                    'wq-rwq-soluble-phosphorus'
                ]
            },
            { id: 'flat-rbd', name: 'River Basin Districts (2016) (Northern Ireland)', years: '2016', extent: 'Northern Ireland', mapIds: ['river-basin-districts'] },
            { id: 'flat-river-basins', name: 'River Basins (2016) (Northern Ireland)', years: '2016', extent: 'Northern Ireland', mapIds: ['river-basins'] },
            { id: 'flat-opw-flood', name: 'OPW Flood Extents', years: '2018-2021', extent: 'Ireland',
              mapIds: [
                  'opw-coastal-flood-extents-2021-current',
                  'opw-nifm-river-flood-extents-current',
                  'opw-fsu-catchments-gauged',
                  'rivers-coastal-flood-2018'
              ] },
            { id: 'flat-gsi', name: 'Geological Survey Ireland - Bedrock & Karst', years: '', extent: 'Republic of Ireland',
              mapIds: [
                  'gsi-bedrock-boreholes-50k', 'gsi-karst-data',
                  'gsi-groundwater-flooding-low', 'gsi-groundwater-flooding-medium'
              ] },
            {
                id: 'flat-gsni-bedrock', name: 'GSNI Bedrock and Surface Geology', years: '', extent: 'Northern Ireland',
                mapIds: [
                    'gsni-bedrock-geology-polygons-250k',
                    'gsni-bedrock-geology-lines-250k',
                    'gsni-superficial-geology-polygons-250k',
                    'gsni-mineral-resources',
                    'gsni-core-cuttings-register'
                ]
            },
            {
                id: 'flat-tellus-geochem', name: 'Tellus Stream Sediments and Soils', years: '2005-2008', extent: 'Northern Ireland',
                mapIds: [
                    'gsni-tellus-stream-sediments-xrf',
                    'gsni-tellus-stream-sediments-xrf-set2',
                    'gsni-tellus-stream-sediments-au-pge',
                    'gsni-tellus-stream-sediments-boron',
                    'gsni-tellus-stream-waters-icp',
                    'gsni-tellus-rural-soil-a-xrf',
                    'gsni-tellus-rural-soil-a-aqua-regia',
                    'gsni-tellus-rural-soil-s-aqua-regia',
                    'gsni-tellus-rural-soil-s-near-total',
                    'gsni-tellus-rural-soil-s-fire-assay'
                ]
            },
            {
                id: 'flat-tellus-airborne', name: 'Tellus Airborne Geophysics', years: '2005-2008', extent: 'Northern Ireland',
                mapIds: [
                    'tellus-mag-tmi',
                    'tellus-mag-rtp',
                    'tellus-mag-rtp-tilt',
                    'tellus-em-3khz',
                    'tellus-em-14khz',
                    'tellus-rad-k',
                    'tellus-rad-u',
                    'tellus-rad-th',
                    'tellus-rad-total',
                    'tellus-rad-ternary'
                ]
            },
            {
                id: 'flat-tellus-raw', name: 'Tellus Airborne - raw flight-line data', years: '2005-2008', extent: 'Northern Ireland',
                mapIds: ['tellus-mag-raw', 'tellus-em-raw', 'tellus-rad-raw']
            },
            { id: 'flat-tellus-flightlines', name: 'Tellus Airborne Survey - Flight Lines', years: '2005-2008', extent: 'Northern Ireland',
              mapIds: ['tellus-flight-tracks'] },
            {
                id: 'flat-noise', name: 'Environmental Noise (END 2017)', years: '2017', extent: 'Northern Ireland',
                mapIds: [
                    'env-noise-agglomeration-lden',
                    'env-noise-major-roads-lden',
                    'env-noise-major-rail-lden'
                ]
            },
            {
                id: 'flat-copernicus-dem',
                name: 'Copernicus 30m DEM (Ireland)',
                years: '',
                extent: 'Ireland',
                mapIds: ['copernicus-dem-30m-ireland']
            },
            {
                id: 'flat-secondary',
                name: 'Secondary maps',
                years: '',
                extent: '',
                mapIds: [
                    'highlands-above-199m',
                    'highlands-without-settlements',
                    'west-bann-sperrins',
                    'east-west-bann',
                    'uninhabited-highlands',
                    'major-river-basins'
                ]
            },
            // ── Roads, Transport & Public Safety ──
            { id: 'flat-railways', name: 'Railways', years: '', extent: 'Northern Ireland', mapIds: ['railways-network'] },
            { id: 'flat-transport-lines', name: 'Transport Lines (Roads and Railways)', years: '', extent: 'Northern Ireland', mapIds: ['transport-lines-road-rail'] },
            { id: 'flat-dfi-pothole', name: 'NI DfI Pothole Enquiries (2014-2021)', years: '2014-2021', extent: 'Northern Ireland',
              mapIds: [
                  'dfi-pothole-enquiries-2014', 'dfi-pothole-enquiries-2015',
                  'dfi-pothole-enquiries-2016', 'dfi-pothole-enquiries-2017',
                  'dfi-pothole-enquiries-2018', 'dfi-pothole-enquiries-2019',
                  'dfi-pothole-enquiries-2020', 'dfi-pothole-enquiries-2021',
                  'roads-pothole-enquiries'
              ] },
            { id: 'flat-dfi-surface', name: 'NI DfI Road Surface Defects (2008-2021)', years: '2008-2021', extent: 'Northern Ireland',
              mapIds: [
                  'dfi-surface-defects-2008', 'dfi-surface-defects-2010', 'dfi-surface-defects-2011',
                  'dfi-surface-defects-2012', 'dfi-surface-defects-2013', 'dfi-surface-defects-2014',
                  'dfi-surface-defects-2015', 'dfi-surface-defects-2016', 'dfi-surface-defects-2017',
                  'dfi-surface-defects-2018', 'dfi-surface-defects-2019', 'dfi-surface-defects-2020',
                  'dfi-surface-defects-2021'
              ] },
            {
                id: 'flat-transport-defects', name: 'Carriageway and Footway Surface Defects', years: '2021', extent: 'Northern Ireland',
                mapIds: ['transport-carriageway-defects-2021']
            },
            { id: 'flat-dfi-borders-crossings', name: 'NI Border Crossings & Pedestrian Crossings (DfI)', years: '2018', extent: 'Northern Ireland',
              mapIds: [
                  'dfi-border-crossings-2018-lines', 'dfi-border-crossings-2018-points',
                  'dfi-pedestrian-crossings', 'roads-border-crossings-2018', 'roads-pedestrian-crossings'
              ] },
            { id: 'flat-belfast-cycle', name: 'Belfast Cycle Network', years: '', extent: 'Northern Ireland',
              mapIds: ['belfast-cycle-network'] },
            { id: 'flat-translink', name: 'Translink (NI Public Transport)', years: '2024', extent: 'Northern Ireland',
              mapIds: [
                  'translink-bus-stops-2024', 'translink-metro-glider-routes',
                  'translink-rail-stations', 'translink-rail-halts', 'translink-rail-platforms',
                  'translink-rail-bridges', 'translink-rail-culverts', 'translink-rail-signal-posts',
                  'translink-ulsterbus-goldliner-routes'
              ] },
            { id: 'flat-tii', name: 'TII Transport Infrastructure (ROI National Roads)', years: '2011-2016', extent: 'Republic of Ireland',
              mapIds: [
                  'tii-national-road-network', 'tii-collision-rates-2011-2013',
                  'tii-collision-rates-2014-2016', 'tii-luas-stops',
                  'tii-marker-plates', 'tii-traffic-counter-locations',
                  'tii-wim-sensor-locations'
              ] },
            { id: 'flat-psni-collisions', name: 'PSNI Collisions (2013-2018)', years: '2013-2018', extent: 'Northern Ireland',
              mapIds: [
                  'psni-collisions-2013', 'psni-collisions-2014', 'psni-collisions-2015',
                  'psni-collisions-2016', 'psni-collisions-2017', 'psni-collisions-2018'
              ] },
            // ── Surveys & Reference Maps ──
            {
                id: 'flat-osni-coverage', name: 'OSNI Map Sheet Coverage Grids and Benchmarks', years: '', extent: 'Northern Ireland',
                mapIds: [
                    'osni-coverage-grid-10k',
                    'osni-coverage-grid-50k',
                    'osni-benchmarks'
                ]
            },
            {
                id: 'flat-osni-rasters', name: 'OSNI Printed Raster Maps', years: '', extent: 'Northern Ireland',
                mapIds: [
                    'osni-mid-scale-raster',
                    'osni-streetmaps',
                    'osni-eire-thuaidh',
                    'osni-1m-county-boundaries',
                    'osni-1m-infrastructure',
                    'osni-1m-locations',
                    'osni-1m-natural-environment',
                    'osni-1m-parliamentary'
                ]
            },
            {
                id: 'flat-osni-sixinch', name: 'OSNI Historical Six-Inch Maps', years: '1829-1862', extent: 'Northern Ireland',
                mapIds: [
                    'osni-sixinch-edition-1',
                    'osni-sixinch-edition-2'
                ]
            },
            // ── Local Authority Open Data ──
            { id: 'flat-dcc', name: 'Dublin City Council - Open Data', years: '', extent: 'Republic of Ireland',
              mapIds: [
                  'dcc-accessible-parking-spaces', 'dcc-adult-learning-centres',
                  'dcc-allotments-and-community-gardens', 'dcc-beaches',
                  'dcc-bike-parking-stands', 'dcc-bleeperbike',
                  'dcc-coach-parking', 'dcc-community-centres',
                  'dcc-dcc-public-bin-locations', 'dcc-dcc-public-cycle-parking-stands',
                  'dcc-development-plan-dcc-2022-2028', 'dcc-dublin-canvas-public-art',
                  'dcc-dublin-city-council-traffic-poles-with-cctv',
                  'dcc-dublin-city-council-variable-message-signs',
                  'dcc-dublin-city-libraries', 'dcc-dublin-fire-brigade-stations-dublin-region',
                  'dcc-dublin-metropolitan-area-existing-protected-cycle-infrastructure-2025',
                  'dcc-dublin-public-cycle-parking-facilities', 'dcc-dublinbikes-api',
                  'dcc-electoral-divisions', 'dcc-eligible-entities-for-wifi',
                  'dcc-enterprise-centres', 'dcc-fire-stations',
                  'dcc-galleries-exhibition-spaces-open-studios', 'dcc-garda-station',
                  'dcc-heritage-sites-historic-monuments-and-government-buildings',
                  'dcc-journey-times-across-dublin-city-from-dublin-city-council-traffic-departments-trips-system',
                  'dcc-local-authority-offices', 'dcc-moby-bikes',
                  'dcc-museums-and-archives',
                  'dcc-noise-maps-from-traffic-sources-in-dublin-city-council',
                  'dcc-parking-meters-location-tariffs-and-zones-in-dublin-city',
                  'dcc-parks-and-open-spaces', 'dcc-parks-gardens-and-public-spaces',
                  'dcc-pedestrian-and-cycle-counter-api-for-dublin-region',
                  'dcc-places-of-worship', 'dcc-public-artworks-in-dublin-city',
                  'dcc-public-toilets', 'dcc-record-protected-structures',
                  'dcc-skateboard-parks', 'dcc-sport-pitches-and-facilities',
                  'dcc-street-lighting-dublin-city', 'dcc-swimming-pools',
                  'dcc-theatres-arts-centres-performance-spaces',
                  'dcc-traffic-signal-sites-juctions',
                  'dcc-traffic-signals-and-scats-sites-locations',
                  'dcc-universities-and-colleges', 'dcc-wifi4eu-access-points'
              ] },
            { id: 'flat-dlr', name: 'Dún Laoghaire-Rathdown - Open Data', years: '', extent: 'Republic of Ireland',
              mapIds: [
                  'dlr-access-points-to-main-parks', 'dlr-accessible-parking-bays',
                  'dlr-administrative-area', 'dlr-bicycle-counter-locations',
                  'dlr-bicycle-maintenance-stands', 'dlr-bicycle-parking-stands',
                  'dlr-boundary-plan-areas', 'dlr-bridges',
                  'dlr-burial-grounds', 'dlr-cherrywood-adapted-planning-scheme',
                  'dlr-coco-markets', 'dlr-core-bus-corridors',
                  'dlr-council-allotments', 'dlr-council-offices',
                  'dlr-derelict-sites-register', 'dlr-development-plans',
                  'dlr-dlr-arts-venues', 'dlr-dlr-decarbonising-zone',
                  'dlr-dlr-development-plan-2016-2022-zoning-objectives',
                  'dlr-dlr-public-lighting', 'dlr-dlr-residential-land-availability',
                  'dlr-dlr-river-and-bathing-water-sample-points', 'dlr-dlr-roads-schedule',
                  'dlr-dlr-unfinished-housing', 'dlr-ed-boundaries',
                  'dlr-existing-conservation-areas', 'dlr-golf-courses',
                  'dlr-industrial-heritage-survey-sites', 'dlr-institutional-lands',
                  'dlr-land-use-zoning', 'dlr-leisure-centres',
                  'dlr-libraries',
                  'dlr-main-parks', 'dlr-mews-development',
                  'dlr-muga', 'dlr-parking-meters',
                  'dlr-playgrounds', 'dlr-proposed-education-sites',
                  'dlr-protected-structures', 'dlr-public-art',
                  'dlr-public-ev-charging-points', 'dlr-public-toilets',
                  'dlr-record-of-monuments-and-place', 'dlr-right-of-way',
                  'dlr-sculpture-trail', 'dlr-skateboard-parks',
                  'dlr-spacefinder-app-locations', 'dlr-specific-local-objectives-point',
                  'dlr-specific-local-objectives-polygon', 'dlr-speed-signs',
                  'dlr-strategic-land-reserve', 'dlr-tennis-clubs',
                  'dlr-the-metals',
                  'dlr-transport', 'dlr-traveller-accommodation',
                  'dlr-tree-preservation-orders', 'dlr-trees-and-woodlands',
                  'dlr-trim-trails', 'dlr-views-prospects',
                  'dlr-wifi4eu-access-points'
              ] },
            { id: 'flat-sdcc', name: 'South Dublin County Council - Open Data', years: '', extent: 'Republic of Ireland',
              mapIds: ['sdcc-bicycle-parking-stands', 'sdcc-monthly-river-quality-data-sdcc1'] },
            { id: 'flat-fingal', name: 'Fingal - Open Data', years: '', extent: 'Republic of Ireland',
              mapIds: ['fingal-polling-station-data', 'fingal-trees'] },
            // ── LiDAR & 3D ──
            { id: 'flat-lidar-pointclouds', name: 'LiDAR Point Clouds (3D)', years: '2019-2022', extent: 'Northern Ireland',
              mapIds: ['ni-lidar-a26-pointcloud', 'ni-lidar-newry-pointcloud', 'ni-lidar-york-street-pointcloud', 'ni-lidar-sept2022-northcoast-pointcloud', 'ni-lidar-march2022-northcoast-pointcloud'] },
            { id: 'flat-ni-lidar-dem', name: 'NI LiDAR Elevation Models (3D)', years: '2008-2021', extent: 'Ireland',
              mapIds: ['ireland-terrain-3d', 'ni-lidar-1m-3d', 'ni-lidar-armagh-dungannon-coalisland-3d', 'ni-lidar-ballycastle-3d', 'ni-lidar-ballyclare-3d', 'ni-lidar-ballygalley-3d', 'ni-lidar-ballygowan-3d', 'ni-lidar-ballymena-3d', 'ni-lidar-ballynahinch-3d', 'ni-lidar-ballynavally-3d', 'ni-lidar-banbridge-3d', 'ni-lidar-bangor-3d', 'ni-lidar-blackwater-3d', 'ni-lidar-bushmills-3d', 'ni-lidar-camowen-3d', 'ni-lidar-carrickfergus-3d', 'ni-lidar-carryduff-3d', 'ni-lidar-castlederg-3d', 'ni-lidar-castlereagh-3d', 'ni-lidar-clady-3d', 'ni-lidar-cloghmills-3d', 'ni-lidar-coleraine-portstewart-portrush-3d', 'ni-lidar-cookstown-3d', 'ni-lidar-cullybackey-3d', 'ni-lidar-cushendall-3d', 'ni-lidar-downpatrick-3d', 'ni-lidar-dunmurry-3d', 'ni-lidar-east-belfast-3d', 'ni-lidar-foyle-3d', 'ni-lidar-killyleagh-3d', 'ni-lidar-larne-3d', 'ni-lidar-limavady-3d', 'ni-lidar-lisburn-3d', 'ni-lidar-lowerbann-3d', 'ni-lidar-maghera-3d', 'ni-lidar-magherafelt-3d', 'ni-lidar-newcastle-3d', 'ni-lidar-newry-3d', 'ni-lidar-newtownabbey-3d', 'ni-lidar-newtownards-3d', 'ni-lidar-newtownstewart-3d', 'ni-lidar-omagh-3d', 'ni-lidar-portadown-3d', 'ni-lidar-randalstown-3d', 'ni-lidar-stonyford-3d', 'ni-lidar-strabane-3d', 'ni-lidar-tandragee-3d', 'ireland-terrain-3d-grey', 'ni-lidar-1m-3d-grey', 'ni-lidar-armagh-dungannon-coalisland-3d-grey', 'ni-lidar-ballycastle-3d-grey', 'ni-lidar-ballyclare-3d-grey', 'ni-lidar-ballygalley-3d-grey', 'ni-lidar-ballygowan-3d-grey', 'ni-lidar-ballymena-3d-grey', 'ni-lidar-ballynahinch-3d-grey', 'ni-lidar-ballynavally-3d-grey', 'ni-lidar-banbridge-3d-grey', 'ni-lidar-bangor-3d-grey', 'ni-lidar-blackwater-3d-grey', 'ni-lidar-bushmills-3d-grey', 'ni-lidar-camowen-3d-grey', 'ni-lidar-carrickfergus-3d-grey', 'ni-lidar-carryduff-3d-grey', 'ni-lidar-castlederg-3d-grey', 'ni-lidar-castlereagh-3d-grey', 'ni-lidar-clady-3d-grey', 'ni-lidar-cloghmills-3d-grey', 'ni-lidar-coleraine-portstewart-portrush-3d-grey', 'ni-lidar-cookstown-3d-grey', 'ni-lidar-cullybackey-3d-grey', 'ni-lidar-cushendall-3d-grey', 'ni-lidar-downpatrick-3d-grey', 'ni-lidar-dunmurry-3d-grey', 'ni-lidar-east-belfast-3d-grey', 'ni-lidar-foyle-3d-grey', 'ni-lidar-killyleagh-3d-grey', 'ni-lidar-larne-3d-grey', 'ni-lidar-limavady-3d-grey', 'ni-lidar-lisburn-3d-grey', 'ni-lidar-lowerbann-3d-grey', 'ni-lidar-maghera-3d-grey', 'ni-lidar-magherafelt-3d-grey', 'ni-lidar-newcastle-3d-grey', 'ni-lidar-newry-3d-grey', 'ni-lidar-newtownabbey-3d-grey', 'ni-lidar-newtownards-3d-grey', 'ni-lidar-newtownstewart-3d-grey', 'ni-lidar-omagh-3d-grey', 'ni-lidar-portadown-3d-grey', 'ni-lidar-randalstown-3d-grey', 'ni-lidar-stonyford-3d-grey', 'ni-lidar-strabane-3d-grey', 'ni-lidar-tandragee-3d-grey'] }
        ];

        const censusDataCards = c1Cards.filter(card => String(card.id || '').startsWith('flat-data-2021-'));
        if (censusDataCards.length > 0) {
            /** @type {string[]} */
            const mergedMapIds = [];
            const seenCensusMapIds = new Set();
            censusDataCards.forEach(card => {
                (card.mapIds || []).forEach(mapId => {
                    if (!seenCensusMapIds.has(mapId)) {
                        seenCensusMapIds.add(mapId);
                        mergedMapIds.push(mapId);
                    }
                });
            });
            const firstCensusIndex = c1Cards.findIndex(card => String(card.id || '').startsWith('flat-data-2021-'));
            for (let i = c1Cards.length - 1; i >= 0; i -= 1) {
                if (String(c1Cards[i]?.id || '').startsWith('flat-data-2021-')) c1Cards.splice(i, 1);
            }
            c1Cards.splice(Math.max(0, firstCensusIndex), 0, {
                id: 'flat-data-2021-census-data-ni',
                name: 'Census Data',
                years: '2021',
                extent: 'Northern Ireland',
                mapIds: mergedMapIds,
                thumbMapId: mergedMapIds[0] || 'data-2021-population-lgd'
            });
        }

        // NOTHING RENDERABLE SHOULD BE UNREACHABLE. Every card above names its rows
        // explicitly, so a layer added to the catalogue appears nowhere until someone
        // remembers to edit this file too. That is exactly how the Ward/DED composites for
        // 1941-1943 and 1985 stayed invisible while fully converted, tiled and served from
        // the CDN -- and they were not alone: 180 other renderable layers had no row at all,
        // including the OSNI reference sheets, six townland layers, the 1884 and 1918
        // parliamentary constituencies, and 97 bulk-imported Open Data Ireland sets.
        //
        // Listing those 180 by hand would fix today and drift again by next month. Instead
        // anything with data that no card above claims is grouped by its own category and
        // appended. The explicit cards keep full control of ordering and presentation; this
        // only guarantees that a layer cannot be reachable by the renderer and invisible in
        // the catalogue at the same time.
        //
        // Stubs are deliberately excluded. 131 catalogue entries are placeholders for
        // material not yet digitised, with no files, variants or members; they cannot draw
        // anything, so giving them a row would advertise maps that do not exist.
        const claimedMapIds = new Set();
        c1Cards.forEach(card => {
            (card.mapIds || []).forEach(id => claimedMapIds.add(id));
            (card.classIds || []).forEach(classId => {
                ((classById.get(classId) || {}).maps || []).forEach(id => claimedMapIds.add(id));
            });
        });
        const allCatalogueMaps = /** @type {MapRecord[]} */ ((dataService.maps?.maps) || []);
        // A variant is reached through its parent's row and never gets one of its own.
        const variantMapIds = new Set();
        allCatalogueMaps.forEach(map => (map.variants || []).forEach(v => v.id && variantMapIds.add(v.id)));
        const categoryNameById = new Map(((dataService.maps?.categories) || []).map(c => [c.id, c.name]));
        /** @type {Map<string, string[]>} */
        const unclaimedByCategory = new Map();
        allCatalogueMaps.forEach(map => {
            if (map.hidden || claimedMapIds.has(map.id) || variantMapIds.has(map.id)) return;
            const hasData = Object.keys(map.files || {}).length
                || (map.variants || []).length
                || (map.members || []).length
                || map.chunked;
            if (!hasData) return;
            const key = map.category || 'other';
            if (!unclaimedByCategory.has(key)) unclaimedByCategory.set(key, []);
            /** @type {string[]} */ (unclaimedByCategory.get(key)).push(map.id);
        });
        // The card KEEPS its category's name, because the table of contents groups cards by
        // name -- stripBracketParts(card.name) matched against the section member lists --
        // so renaming it to 'More Electoral Divisions' silently moved it out of the Wards &
        // Electoral Divisions section it belongs in. Where that collides with an existing
        // card of the same name, the subtitle distinguishes them instead.
        // A category whose name is exactly an existing card's joins that card instead: the
        // catalogue showed two 'Townlands' rows and two 'Townlands' cards, the second a
        // 'Further layers' card holding the 1844 townlands and the council and OSNI 50k
        // townland layers, which are the same subject and belong on the one card.
        const cardByName = new Map(c1Cards.map(card => [String(card.name || ''), card]));
        [...unclaimedByCategory.entries()].forEach(([categoryId, mapIds]) => {
            const home = cardByName.get(String(categoryNameById.get(categoryId) || categoryId));
            if (!home) return;
            home.mapIds = [...(home.mapIds || []), ...mapIds.filter(id => !(home.mapIds || []).includes(id))];
            unclaimedByCategory.delete(categoryId);
        });
        const existingCardNames = new Set(c1Cards.map(card => String(card.name || '')));
        [...unclaimedByCategory.entries()]
            .sort((a, b) => b[1].length - a[1].length || String(a[0]).localeCompare(String(b[0])))
            .forEach(([categoryId, mapIds]) => {
                const years = mapIds
                    .map(id => this.getYear(mapById.get(id)?.date))
                    .filter(Boolean)
                    .map(Number)
                    .filter(Number.isFinite)
                    .sort((a, b) => a - b);
                const span = years.length
                    ? (years[0] === years[years.length - 1] ? `${years[0]}` : `${years[0]}-${years[years.length - 1]}`)
                    : '';
                const baseName = categoryNameById.get(categoryId) || String(categoryId);
                c1Cards.push({
                    id: `flat-uncarded-${String(categoryId).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
                    name: baseName,
                    years: span,
                    extent: existingCardNames.has(baseName) ? 'Further layers' : '',
                    mapIds
                });
            });

        /** @type {ElectionCatalogueCard[]} */
        let electionCatalogueCards = [];
        try {
            electionCatalogueCards = this.onBuildElectionCatalogueCards ? await this.onBuildElectionCatalogueCards() : [];
        } catch (err) {
            console.error('[UI] Failed to build flat-view election cards:', err);
            electionCatalogueCards = [];
        }

        // One card per decade, from the newest down to the oldest election there is. The
        // list was written out by hand and stopped at the 1880s, so the 1801-1879 Irish
        // Westminster results, once added, had no card to open.
        const electionYears = electionCatalogueCards
            .map(c => parseInt(String(c.date).slice(0, 4), 10))
            .filter(Number.isFinite);
        const newestDecade = Math.floor(Math.max(new Date().getFullYear(), ...electionYears) / 10) * 10;
        const oldestDecade = electionYears.length ? Math.floor(Math.min(...electionYears) / 10) * 10 : 1880;
        /** @type {Array<{ id: string, name: string, from: number, to: number }>} */
        const decadeDefs = [];
        for (let from = newestDecade; from >= oldestDecade; from -= 10) {
            decadeDefs.push({ id: `flat-elections-${from}s`, name: `${from}s`, from, to: from + 9 });
        }

        /** @param {string} body @param {string} date @param {string | null} [bodyGroup] */
        const getElectionAppearance = (body, date, bodyGroup = null) => {
            const year = parseInt(String(date).slice(0, 4), 10) || 0;
            let thumb = 'pc-2008';
            if (bodyGroup === 'local-government') {
                thumb = 'deas-2012';
            } else if (body === 'House of Commons of the United Kingdom') {
                thumb = year >= 2024 ? 'pc-2023' : year >= 2005 ? 'pc-2008' : year >= 1995 ? 'pc-1995' : year >= 1983 ? 'pc-1982' : year >= 1922 ? 'pc-1970' : year >= 1918 ? 'pc-1918' : 'pc-1885-ireland';
            } else if (body === 'Northern Ireland Assembly') {
                thumb = year >= 2007 ? 'pc-2008' : year >= 1998 ? 'pc-1995' : 'pc-1970';
            } else if (body === 'Northern Ireland Constitutional Convention') {
                thumb = 'pc-1970';
            } else if (body === 'Northern Ireland Forum for Political Dialogue') {
                thumb = 'pc-1995';
            } else if (body === 'Parliament of Northern Ireland') {
                thumb = 'pc-1970';
            } else if (body === 'European Parliament') {
                // NI single-constituency from 1979–2019; from 2024 NI is folded
                // into the European Parliament constituencies above the Boundary
                // Commission level — Wakefield rules — so we keep pc-2008 for
                // the NI region rendering.
                thumb = 'pc-2008';
            } else if (body === 'European Parliament (Ireland)') {
                if (year >= 2024) thumb = 'mep-2024';
                else if (year >= 2019) thumb = 'mep-2019';
                else if (year >= 2014) thumb = 'mep-2014';
                else if (year >= 2009) thumb = 'mep-2009';
                else if (year >= 2004) thumb = 'mep-2004';
                else thumb = 'mep-1979';
            } else if (body === 'Dáil Éireann' || body === 'Referendum (Ireland)') {
                if (year >= 2024) thumb = 'dail-2023';
                else if (year >= 2016) thumb = 'dail-2017';
                else if (year >= 2011) thumb = 'dail-2013';
                else if (year >= 2007) thumb = 'dail-2009';
                else if (year >= 2002) thumb = 'dail-2005';
                else if (year >= 1997) thumb = 'dail-1998';
                else if (year >= 1992) thumb = 'dail-1995';
                else if (year >= 1987) thumb = 'dail-1990';
                else if (year >= 1981) thumb = 'dail-1983';
                else if (year >= 1977) thumb = 'dail-1980';
                else if (year >= 1973) thumb = 'dail-1974';
                else if (year >= 1965) thumb = 'dail-1969';
                else if (year >= 1957) thumb = 'dail-1961';
                else if (year >= 1937) thumb = 'dail-1947';
                // No map of the 1923 or 1935 constituencies exists (dail-1923 and dail-1935
                // are placeholders), so those rows had no picture; the counties they were
                // drawn from stand in.
                else if (year >= 1923) thumb = 'counties-ireland-1927';
                else thumb = 'pc-1918-ireland';
            } else if (body === 'President of Ireland') {
                // Presidential elections use whole-state polity — pick a
                // contemporary Dáil constituencies map that covers the ROI.
                if (year >= 2024) thumb = 'dail-2023';
                else if (year >= 2016) thumb = 'dail-2017';
                else if (year >= 2011) thumb = 'dail-2013';
                else if (year >= 2007) thumb = 'dail-2009';
                else if (year >= 2002) thumb = 'dail-2005';
                else if (year >= 1997) thumb = 'dail-1998';
                else if (year >= 1992) thumb = 'dail-1995';
                else if (year >= 1987) thumb = 'dail-1990';
                else if (year >= 1981) thumb = 'dail-1983';
                else thumb = 'dail-1980';
            }

            /** @type {Readonly<Record<string, string>>} */
            const colorMap = BODY_COLOURS;

            return {
                thumb,
                color: colorMap[bodyGroup || body] || MAP_COLOURS.body
            };
        };

        /** @type {FlatCard[]} */
        const decadeElectionCards = decadeDefs.map(def => {
            const entries = electionCatalogueCards
                .filter(c => {
                    const year = parseInt(String(c.date).slice(0, 4), 10);
                    return Number.isFinite(year) && year >= def.from && year <= def.to;
                })
                .sort((a, b) => String(b.date).localeCompare(String(a.date)));

            // Decade buckets aggregate every election that fell in the
            // window — Westminster/Assembly + RoI bodies (Dáil, President,
            // Referendum) + EU. Mark the extent as "Ireland" so users know
            // RoI entries are included.
            const hasRoi = entries.some(e =>
                e.body === 'Dáil Éireann' ||
                e.body === 'President of Ireland' ||
                e.body === 'Referendum (Ireland)');
            return {
                id: def.id,
                name: def.name,
                years: `${def.from}-${def.to}`,
                // Before partition every election here was all-Ireland.
                extent: hasRoi || def.from < 1920 ? 'Ireland' : 'Northern Ireland',
                electionEntries: entries
            };
        });
        /** @param {string | undefined} name */
        const stripBracketParts = (name) => String(name || '').replace(/\s*\([^)]*\)/g, '').trim();
        /** @param {FlatCard} def */
        const collectCardMaps = (def) => {
            /** @type {Array<{ map: MapRecord, classId: string }>} */
            const mapEntries = [];
            const seenMapIds = new Set();
            const excludeIds = new Set(def.id === 'flat-settlements' ? ['settlements-2015-craigavon'] : []);

            (def.classIds || []).forEach(classId => {
                const cls = classById.get(classId);
                if (!cls) return;
                (cls.maps || []).forEach(mapId => {
                    if (seenMapIds.has(mapId)) return;
                    if (excludeIds.has(mapId)) return;
                    const map = mapById.get(mapId) || /** @type {MapRecord | undefined} */ (dataService.getMapById(mapId));
                    if (!map || map.hidden) return;
                    seenMapIds.add(mapId);
                    mapEntries.push({ map, classId: def.id });
                });
            });

            (def.mapIds || []).forEach(mapId => {
                if (seenMapIds.has(mapId)) return;
                if (excludeIds.has(mapId)) return;
                const map = mapById.get(mapId) || /** @type {MapRecord | undefined} */ (dataService.getMapById(mapId));
                if (!map || map.hidden) return;
                seenMapIds.add(mapId);
                mapEntries.push({ map, classId: def.id });
            });

            mapEntries.sort((a, b) => (this.parseDateToTimestamp(b.map.date) || 0) - (this.parseDateToTimestamp(a.map.date) || 0));
            return mapEntries;
        };

        // Build TOC HTML (no title, no column labels), with columns for name/years/extent.
        /** @type {Set<string>} */
        const flatTocTargetIds = new Set();
        /** @type {Map<string, string>} */
        const flatTargetToSection = new Map();
        /** @type {Map<string, string>} */
        const flatSectionTargets = new Map();
        /** @type {Map<string, string>} */
        const flatMapCardSectionKeyById = new Map();
        /** @param {string | undefined} value */
        const sectionSlug = (value) => String(value || 'section')
            .toLowerCase()
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^\w\s-]/g, '')
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '') || 'section';
        /** @param {string} heading */
        const mapSectionKeyForHeading = (heading) => `maps:${sectionSlug(heading)}`;
        /** @param {string} targetId @param {string | null} [sectionKey] */
        const addFlatTocTarget = (targetId, sectionKey = null) => {
            if (targetId) {
                flatTocTargetIds.add(targetId);
                if (sectionKey) {
                    flatTargetToSection.set(targetId, sectionKey);
                    if (!flatSectionTargets.has(sectionKey)) flatSectionTargets.set(sectionKey, targetId);
                }
            }
            return targetId;
        };
        addFlatTocTarget('flat-section-elections', 'elections');
        addFlatTocTarget('flat-section-maps', 'maps-index');
        addFlatTocTarget('flat-section-books', 'books');

        // Section switcher: a segmented bar above the contents box rather than a row of text
        // links inside it. The links keep their classes and data attributes, so click handling
        // and aria-current marking are unchanged; only the wrapper and the icons are new.
        const SECTION_ICONS = {
            elections: lucideIcon('vote'),
            maps: lucideIcon('map'),
            books: lucideIcon('book-open'),
            tables: lucideIcon('table')
        };
        // The flat view is re-rendered whenever a section is expanded, so the active tab is
        // remembered on the controller rather than read back from the old markup.
        const activeSectionTab = this._activeSectionTab || 'flat-section-elections';
        /** @param {string} key */
        const current = (key) => (activeSectionTab === key ? ' aria-current="true"' : '');
        // Is the reorganised catalogue being previewed? The document has to carry entries as
        // well, so a stale or missing maps-v2.json falls back to the hand-authored arrays.
        //
        // Declared HERE, above `tocHtml`, and not beside `tocMerges` where it used to sit:
        // the opening table tag interpolates it, so a declaration further down put the whole
        // of renderFlatView in its temporal dead zone. Live for a day as
        // "Cannot access 'm' before initialization" -- the catalogue pane rendered blank
        // while the map itself was fine.
        const catalogueV2 = catalogueV2Requested() && Array.isArray(dataService.maps?.entries)
            && dataService.maps.entries.length > 0;
        let tocHtml = `
            <nav class="catalogue-flat__sections" aria-label="Catalogue sections">
                <a href="#flat-section-elections" class="catalogue-flat__toc-toplink catalogue-flat__section-tab" data-catalogue-target="flat-section-elections" data-catalogue-section="elections"${current('flat-section-elections')}>${SECTION_ICONS.elections}<span>Elections</span></a>
                <a href="#flat-section-maps" class="catalogue-flat__toc-toplink catalogue-flat__section-tab" data-catalogue-target="flat-section-maps" data-catalogue-section="maps-index"${current('flat-section-maps')}>${SECTION_ICONS.maps}<span>Maps</span></a>
                <a href="#flat-section-books" class="catalogue-flat__toc-toplink catalogue-flat__section-tab" data-catalogue-target="flat-section-books" data-catalogue-section="books"${current('flat-section-books')}>${SECTION_ICONS.books}<span>Books</span></a>
                <button type="button" class="catalogue-flat__toc-toplink catalogue-flat__toc-toplink--tab catalogue-flat__section-tab" data-tab-target="tables"${current('tables')}>${SECTION_ICONS.tables}<span>Tables</span></button>
            </nav>
            <div class="catalogue-flat__toc">
                <table class="catalogue-flat__toc-table${catalogueV2 ? ' catalogue-flat__toc-table--v2' : ''}">
                    <tbody>`;

        // Elections heading + horizontal row of decade buttons in place of the
        // previous one-row-per-decade list. Covers both NI and ROI elections.
        const decadeButtonsHtml = decadeElectionCards.map(def => {
            const targetId = addFlatTocTarget(`flat-card-${def.id}`, 'elections');
            return `<a href="#${targetId}" class="catalogue-flat__toc-decade-btn" data-catalogue-target="${targetId}" data-catalogue-section="elections">${this.escapeHtml(def.name)}</a>`;
        }).join('');
        tocHtml += `
                <tr class="catalogue-flat__toc-heading-row">
                    <td colspan="3">
                        <div class="catalogue-flat__toc-heading-line">
                            <span class="catalogue-flat__toc-heading">${SECTION_ICONS.elections}<span>Elections</span></span>
                            <span class="catalogue-flat__toc-stats" id="catalogueTocStats" aria-hidden="true"></span>
                        </div>
                    </td>
                </tr>
                <tr class="catalogue-flat__toc-decade-row">
                    <td colspan="3">
                        <div class="catalogue-flat__toc-decade-buttons">${decadeButtonsHtml}</div>
                    </td>
                </tr>`;
        tocHtml += `
                <tr class="catalogue-flat__toc-heading-row">
                    <td colspan="3"><span class="catalogue-flat__toc-heading">${SECTION_ICONS.maps}<span>Maps</span></span></td>
                </tr>`;
        // Merge multiple cards into one TOC row.
        //   inHeading (optional): when set, the merged row appears at that
        //     position in the parent heading's member list rather than at
        //     top-level. The `canonicalName` is matched against the
        //     heading's `members` array.
        const tocMerges = [
            {
                canonicalName: 'Settlements',
                mergedIds: ['flat-settlements', 'flat-settlements-roi', 'flat-roi-legal-towns'],
                years: '2005-2015',
                extent: 'Ireland',
                inHeading: 'Settlements & Built-Up Areas'
            },
            {
                canonicalName: 'Small Census Units',
                mergedIds: ['flat-small-census', 'flat-roi-small-census'],
                years: '2001-2022',
                extent: 'Ireland',
                inHeading: 'Census Geographies'
            },
            {
                canonicalName: 'NI Devolved Constituencies',
                mergedIds: [
                    'flat-ni-parliament',
                    'flat-assembly-areas',
                    'flat-assembly-1982',
                    'flat-con-conv',
                    'flat-assembly-1973',
                    'flat-forum'
                ],
                years: '1920-2023',
                extent: 'Northern Ireland',
                inHeading: 'Constituencies'
            },
            {
                canonicalName: 'Hills and Mountains',
                mergedIds: [
                    'flat-hills-mountains-britain-ireland',
                    'flat-hills-mountains-ireland',
                    'flat-hills-mountains-england-wales',
                    'flat-hills-mountains-scotland'
                ],
                years: '2026',
                extent: 'Britain and Ireland',
                inHeading: 'Environment, Water & Geology',
                thumbMapId: 'dobih-v18-4'
            }
        ];
        // Entry derivation has already merged what these rules merge by hand, so applying
        // them again would collapse entries that are deliberately distinct.
        if (catalogueV2) tocMerges.length = 0;
        const mergedIdSet = new Set(tocMerges.flatMap(m => m.mergedIds));
        // Top-level merges (no inHeading) get rendered during the main
        // c1Cards iteration; heading-scoped merges defer to the heading loop.
        /** @type {Map<string, FlatTocMerge>} */
        const topLevelMergeByFirstId = new Map();
        /** @type {Map<string, FlatTocMerge>} */
        const headingMergeByName = new Map();
        tocMerges.forEach(m => {
            if (m.inHeading) headingMergeByName.set(`${m.inHeading}::${m.canonicalName}`, m);
            else topLevelMergeByFirstId.set(/** @type {string} */ (m.mergedIds[0]), m);
        });
        /** @type {FlatTocGroup[]} */
        const tocGroups = [
            {
                heading: 'Historic Geographies',
                members: [
                    'Townlands', 'Civil Parishes', 'Baronies',
                    'Counties',
                    'Provinces', 'Polities'
                ]
            },
            {
                heading: 'Topography',
                members: ['Place Names', 'Seas', 'Islands', 'Rivers']
            },
            {
                heading: 'Local Government',
                members: [
                    'Local Government Districts', 'Local Authorities', 'Municipal Districts',
                    'Administrative Counties',
                    'Administrative Areas',
                ]
            },
            {
                heading: 'Administrative Regions',
                members: [
                    'Education and Library Boards',
                    'Health and Social Care Trusts',
                    'An Garda Síochána Areas', 'Gaeltacht Areas'
                ]
            },
            {
                heading: 'District-level Electoral Units',
                members: [
                    'Local Electoral Areas', 'District Electoral Areas',
                    'County Electoral Divisions', 'Dublin Electoral Counties'
                ]
            },
            {
                heading: 'Wards & Electoral Divisions',
                members: [
                    'Wards', 'District Electoral Divisions',
                    'District Electoral Divisions/Wards',
                    'Electoral Divisions', 'Neighbourhood Renewal Areas',
                    'EONI Polling Stations'
                ]
            },
            {
                heading: 'Settlements & Built-Up Areas',
                members: [
                    'Settlements', 'TÉ Built-Up Areas', 'CSO Urban Areas'
                ]
            },
            {
                heading: 'Census Geographies',
                members: [
                    'CSO Electoral Divisions', 'Small Census Units',
                    'Super Census Units', 'Travel To Work Areas',
                    'Census Grid', 'NUTS 2 Regions', 'NUTS 3 Regions'
                ]
            },
            {
                heading: 'Constituencies',
                members: [
                    'European Parliament Constituencies',
                    'UK Parliamentary Constituencies',
                    'Dáil Éireann Constituencies',
                    'NI Devolved Constituencies',
                    'Referendum Counting Areas'
                ]
            },
            {
                heading: 'Census Data',
                members: ['Census Data']
            },
            {
                heading: 'Heritage & Built Environment',
                members: [
                    'Historic Sites', 'Catholic Parishes', 'Catholic Dioceses',
                    'Heritage Sites',
                    'NI Government Land & Property Register',
                    'Peacelines',
                    'ROI National Planning Applications'
                ]
            },
            {
                heading: 'Environment, Water & Geology',
                members: [
                    'Designated & Protected Sites', 'Hills and Mountains', 'Habitat Networks',
                    'NIEA Catchments, Waste & Water Bodies',
                    'NI Mineral & Mining Licences', 'NI Livestock Density',
                    'Water Quality and Hydrology',
                    'River Water Quality 1990–2018 - by parameter',
                    'River Basin Districts', 'River Basins',
                    'OPW Flood Extents',
                    'Geological Survey Ireland - Bedrock & Karst',
                    'GSNI Bedrock and Surface Geology',
                    'Tellus Stream Sediments and Soils',
                    'Tellus Airborne Geophysics',
                    'Tellus Airborne - raw flight-line data',
                    'Tellus Airborne Survey - Flight Lines',
                    'Environmental Noise',
                    'Copernicus 30m DEM',
                    'Secondary maps'
                ]
            },
            {
                heading: 'Roads, Transport & Public Safety',
                members: [
                    'Railways', 'Transport Lines',
                    'NI DfI Pothole Enquiries', 'NI DfI Road Surface Defects',
                    'Carriageway and Footway Surface Defects',
                    'NI Border Crossings & Pedestrian Crossings',
                    'Belfast Cycle Network', 'Translink',
                    'TII Transport Infrastructure', 'PSNI Collisions'
                ]
            },
            {
                heading: 'Surveys & Reference Maps',
                members: [
                    'OSNI Map Sheet Coverage Grids and Benchmarks',
                    'OSNI Printed Raster Maps',
                    'OSNI Historical Six-Inch Maps'
                ]
            },
            {
                heading: 'LiDAR & 3D',
                members: [
                    'LiDAR Point Clouds',
                    'NI LiDAR Elevation Models'
                ]
            },
            {
                heading: 'Local Authority Open Data',
                members: [
                    'Dublin City Council - Open Data',
                    'Dún Laoghaire-Rathdown - Open Data',
                    'South Dublin County Council - Open Data',
                    'Fingal - Open Data'
                ]
            }
        ];
        // ---- reorganised catalogue (?catalogue=v2) ----------------------------------
        // The document carries shelves, subjects and entries; the pane stops authoring them.
        // c1Cards becomes a projection of `entries` and the shelf list is derived from
        // `shelves`, both keyed on id rather than on a display string.
        let tocGroupsActive = tocGroups;
        if (catalogueV2) {
            // catalogueV2 held that the document is maps-v2.json's, with its entries.
            const doc = /** @type {MapsV2Document} */ (dataService.maps);
            const subjectById = new Map((doc.subjects || []).map(s => [s.id, s]));
            /** @type {Map<string, MapsV2Entry[]>} */
            const entriesBySubject = new Map();
            for (const entry of doc.entries) {
                if (!entriesBySubject.has(entry.subject)) entriesBySubject.set(entry.subject, []);
                /** @type {MapsV2Entry[]} */ (entriesBySubject.get(entry.subject)).push(entry);
            }
            // One card per entry. The years and extent shown on a card are derived from its
            // maps rather than restated, so they cannot drift from what the entry holds.
            /** @param {MapsV2Entry} entry @returns {FlatCard} */
            const cardForEntry = (entry) => {
                const maps = entry.mapIds.map(id => mapById.get(id)).filter(Boolean);
                const years = maps.map(m => this.getYear(m?.date)).filter(Boolean).sort();
                return {
                    id: entry.id,
                    name: entry.name,
                    years: years.length ? (years[0] === years[years.length - 1] ? String(years[0]) : years[0] + '-' + years[years.length - 1]) : '',
                    // The contents already has a scope column; v2 fills it with the derived
                    // jurisdiction code rather than leaving it blank.
                    extent: entry.scope || '',
                    mapIds: entry.mapIds,
                    thumbMapId: entry.mapIds[0] || null,
                    subjectId: entry.subject,
                    scope: entry.scope || null,
                    sortYear: entry.year || null
                };
            };
            /** @type {FlatCard[]} */
            const projected = [];
            for (const shelf of doc.shelves || []) {
                for (const subjectId of shelf.subjects || []) {
                    /** @type {Record<string, number>} */
                    const SCOPE_RANK = { IRE: 0, ROI: 1, NI: 2 };
                    /** @param {MapsV2Entry} e */
                    const rank = e => (e.scope && SCOPE_RANK[e.scope] !== undefined ? /** @type {number} */ (SCOPE_RANK[e.scope]) : 3);
                    const ordered = [...(entriesBySubject.get(subjectId) || [])].sort((a, b) =>
                        rank(a) - rank(b)
                        || (b.year || 0) - (a.year || 0)
                        || String(a.name).localeCompare(String(b.name)));
                    for (const entry of ordered) projected.push(cardForEntry(entry));
                }
            }
            // A shelf is a heading whose members are subjects; a subject's entries sit under
            // it. The pane renders one level of heading, so the subject name is the heading
            // and the shelf is announced above its first subject.
            tocGroupsActive = [];
            for (const shelf of doc.shelves || []) {
                for (const subjectId of shelf.subjects || []) {
                    const subject = subjectById.get(subjectId);
                    if (!subject) continue;
                    /** @type {Record<string, number>} */
                    const SCOPE_RANK = { IRE: 0, ROI: 1, NI: 2 };
                    /** @param {MapsV2Entry} e */
                    const rank = e => (e.scope && SCOPE_RANK[e.scope] !== undefined ? /** @type {number} */ (SCOPE_RANK[e.scope]) : 3);
                    const ordered = [...(entriesBySubject.get(subjectId) || [])].sort((a, b) =>
                        rank(a) - rank(b)
                        || (b.year || 0) - (a.year || 0)
                        || String(a.name).localeCompare(String(b.name)));
                    const memberIds = ordered.map(e => e.id);
                    if (!memberIds.length) continue;
                    tocGroupsActive.push({
                        heading: subject.name,
                        shelf: shelf.name,
                        kind: subject.kind,
                        memberIds
                    });
                }
            }
            // 4. Assert rather than hope. Both bugs this structure has already produced --
            // a card belonging to no section, and a section naming a card that does not
            // exist -- are silent in the renderer and loud here.
            const cardIds = new Set(projected.map(c => c.id));
            // Every v2 group (pushed just above) carries its member ids.
            const placed = new Set(tocGroupsActive.flatMap(g => /** @type {string[]} */ (g.memberIds)));
            const homeless = projected.filter(c => !placed.has(c.id));
            const dangling = [...placed].filter(id => !cardIds.has(id));
            if (homeless.length || dangling.length) {
                console.error('[catalogue v2] ' + homeless.length + ' entr(ies) on no shelf, '
                    + dangling.length + ' shelf member(s) naming no entry',
                    { homeless: homeless.slice(0, 5).map(c => c.id), dangling: dangling.slice(0, 5) });
            }
            c1Cards.length = 0;
            c1Cards.push(...projected);
        }

        const mapSectionButtonsHtml = tocGroupsActive.map(group => {
            const sectionKey = mapSectionKeyForHeading(group.heading);
            const targetId = addFlatTocTarget('flat-section-map-' + sectionSlug(group.heading), sectionKey);
            return '<a href="#' + this.escapeHtml(targetId) + '" class="catalogue-flat__toc-map-btn" data-catalogue-target="' + this.escapeHtml(targetId) + '" data-catalogue-section="' + this.escapeHtml(sectionKey) + '">' + this.escapeHtml(group.heading) + '</a>';
        }).join('');
        if (mapSectionButtonsHtml) {
            tocHtml += '\n                <tr class="catalogue-flat__toc-map-buttons-row">\n                    <td colspan="3">\n                        <div class="catalogue-flat__toc-map-buttons">' + mapSectionButtonsHtml + '</div>\n                    </td>\n                </tr>';
        }

        /** @type {Map<string, string>} */
        const groupByMemberName = new Map();
        /** @type {Map<string, string>} */
        const groupByMemberId = new Map();
        /** @type {Map<string, FlatTocGroup>} */
        const groupByHeading = new Map();
        tocGroupsActive.forEach(group => {
            groupByHeading.set(group.heading, group);
            // v2 addresses members by entry id; the hand-authored arrays address them by the
            // card's display name. Both land in the same lookup so one resolution path serves.
            (group.memberIds || []).forEach(id => groupByMemberId.set(id, group.heading));
            (group.members || []).forEach(memberName => groupByMemberName.set(memberName, group.heading));
        });

        const cardsById = new Map(c1Cards.map(card => [card.id, card]));
        /** @type {Map<string, FlatCard[]>} */
        const cardsByStrippedName = new Map();
        c1Cards.forEach(card => {
            const strippedName = stripBracketParts(card.name);
            if (!cardsByStrippedName.has(strippedName)) cardsByStrippedName.set(strippedName, []);
            /** @type {FlatCard[]} */ (cardsByStrippedName.get(strippedName)).push(card);
        });

        /** @type {Set<string>} */
        const renderedHeadings = new Set();
        /** @type {Set<string>} */
        const renderedCards = new Set();

        // A row's picture: the card's chosen map, else its first map that has a thumbnail --
        // not simply the newest, which in a series still being digitised is a placeholder
        // (County Electoral Divisions 1969, Stormont 1969) and showed an empty box.
        /** @param {MapRecord | null | undefined} override @param {Array<{ map: MapRecord }>} maps */
        const pickPreview = (override, maps) => {
            /** @param {MapRecord | null | undefined} m */
            const has = (m) => m && this.hasThumbnailAsset(m.cloneOf || m.id);
            if (has(override)) return override;
            return maps.map(entry => entry.map).find(has) || override || maps[0]?.map || null;
        };

        /** @param {FlatCard} card @param {boolean} [indented] @param {string | null} [sectionKey] */
        const appendTocRow = (card, indented = false, sectionKey = null) => {
            const resolvedSectionKey = sectionKey || `map:${card.id}`;
            flatMapCardSectionKeyById.set(card.id, resolvedSectionKey);
            const targetId = addFlatTocTarget(`flat-card-${card.id}`, resolvedSectionKey);
            const maps = collectCardMaps(card);
            const override = card.thumbMapId ? (mapById.get(card.thumbMapId) || /** @type {MapRecord | undefined} */ (dataService.getMapById(card.thumbMapId))) : null;
            const preview = pickPreview(override, maps);
            const previewThumb = preview ? this.getThumbnailId(preview) : '';
            const previewColor = preview?.style?.color || MAP_COLOURS.swatch;
            const strippedName = stripBracketParts(card.name);
            const tocName = card.id === 'flat-historic-sites' ? 'Historic Sites' : strippedName;
            tocHtml += `
                <tr class="${indented ? 'catalogue-flat__toc-row--indented' : ''}">
                    <td>
                        <a href="#${targetId}" class="catalogue-flat__toc-link" data-catalogue-target="${targetId}" data-catalogue-section="${this.escapeHtml(resolvedSectionKey)}">
                            <span class="catalogue-flat__toc-namecell">
                                <span class="catalogue-flat__toc-color" style="background:${this.escapeHtml(previewColor)}"></span>
                                ${previewThumb ? this.renderTocThumbnail(previewThumb) : '<span class="catalogue-flat__toc-thumb catalogue-flat__toc-thumb--fallback"></span>'}
                                <span class="catalogue-flat__toc-name">${this.escapeHtml(tocName)}</span>
                            </span>
                        </a>
                    </td>
                    <td class="catalogue-flat__toc-when">${this.escapeHtml(card.years || '')}${card.scope ? `<span class="catalogue-flat__toc-scope">${this.escapeHtml(card.scope)}</span>` : ''}</td>
                    <td>${this.escapeHtml(card.scope ? '' : (card.extent || ''))}</td>
                </tr>`;
            renderedCards.add(card.id);
        };

        /** @param {FlatTocMerge} merge @param {boolean} indented @param {string | null} [sectionKey] */
        const renderMergeRow = (merge, indented, sectionKey = null) => {
            const resolvedSectionKey = sectionKey || `map:${merge.mergedIds[0]}`;
            merge.mergedIds.forEach(id => flatMapCardSectionKeyById.set(id, resolvedSectionKey));
            const targetId = addFlatTocTarget(`flat-card-${merge.mergedIds[0]}`, resolvedSectionKey);
            const firstCard = c1Cards.find(c => c.id === merge.mergedIds[0]);
            const maps = firstCard ? collectCardMaps(firstCard) : [];
            const overrideId = firstCard?.thumbMapId || merge.thumbMapId;
            const override = overrideId ? (mapById.get(overrideId) || /** @type {MapRecord | undefined} */ (dataService.getMapById(overrideId))) : null;
            const preview = pickPreview(override, maps);
            const previewThumb = preview ? this.getThumbnailId(preview) : '';
            const previewColor = preview?.style?.color || MAP_COLOURS.swatch;
            tocHtml += `
                <tr class="${indented ? 'catalogue-flat__toc-row--indented' : ''}">
                    <td>
                        <a href="#${targetId}" class="catalogue-flat__toc-link" data-catalogue-target="${targetId}" data-catalogue-section="${this.escapeHtml(resolvedSectionKey)}">
                            <span class="catalogue-flat__toc-namecell">
                                <span class="catalogue-flat__toc-color" style="background:${this.escapeHtml(previewColor)}"></span>
                                ${previewThumb ? this.renderTocThumbnail(previewThumb) : '<span class="catalogue-flat__toc-thumb catalogue-flat__toc-thumb--fallback"></span>'}
                                <span class="catalogue-flat__toc-name">${this.escapeHtml(merge.canonicalName)}</span>
                            </span>
                        </a>
                    </td>
                    <td>${this.escapeHtml(merge.years || '')}</td>
                    <td>${this.escapeHtml(merge.extent || '')}</td>
                </tr>`;
            merge.mergedIds.forEach(id => renderedCards.add(id));
        };

        // Heading-scoped merges need their canonical name to belong to the
        // matching heading's `members` list so the heading-loop discovers
        // them in order. We add them virtually so the iteration order is
        // honoured.
        // (The members list above already includes 'Northern Ireland
        // Constituencies' and 'Small Census Units', which match canonical
        // names of heading-scoped merges.)

        c1Cards.forEach(card => {
            if (renderedCards.has(card.id)) return;
            // Skip non-first members of a merge group
            if (mergedIdSet.has(card.id) && !topLevelMergeByFirstId.has(card.id)) {
                // For heading-scoped merges we don't render here; the
                // heading-loop will pick them up. But we still need the
                // heading to appear, so let renderedCards stay clear and
                // fall through to heading detection.
                const m = tocMerges.find(mm => mm.mergedIds.includes(card.id));
                if (m && !m.inHeading) { renderedCards.add(card.id); return; }
                // Heading-scoped: defer.
            }

            // Top-level merge first member: render outside any heading.
            const tlm = topLevelMergeByFirstId.get(card.id);
            if (tlm) { renderMergeRow(tlm, false, `map:${tlm.mergedIds[0]}`); return; }

            // Heading-scoped merge member: drop through so heading is found
            // via either this card's stripped name OR the merge's intended
            // heading.
            let heading;
            const headingScopedMerge = tocMerges.find(m => m.inHeading && m.mergedIds.includes(card.id));
            if (headingScopedMerge) {
                heading = headingScopedMerge.inHeading;
            } else {
                // By id when the arrangement provides one. Name keying is what let a renamed
                // heading silently drop a card, and what stops two cards sharing a name from
                // being shelved apart.
                heading = groupByMemberId.get(card.id);
                if (!heading) heading = groupByMemberName.get(stripBracketParts(card.name));
            }
            if (!heading) {
                appendTocRow(card, false, `map:${card.id}`);
                return;
            }

            if (renderedHeadings.has(heading)) {
                // Heading already emitted; just mark this card as accounted
                // for if it's part of a heading-scoped merge that already
                // rendered. Otherwise it's a stray and was already handled.
                if (headingScopedMerge) renderedCards.add(card.id);
                return;
            }

            const headingSectionKey = mapSectionKeyForHeading(heading);
            const headingTargetId = addFlatTocTarget(`flat-section-map-${sectionSlug(heading)}`, headingSectionKey);
            tocHtml += `
                <tr class="catalogue-flat__toc-subheading-row">
                    <td colspan="3">
                        <a href="#${headingTargetId}" class="catalogue-flat__toc-subheading catalogue-flat__toc-subheading-link" data-catalogue-target="${headingTargetId}" data-catalogue-section="${this.escapeHtml(headingSectionKey)}">${this.escapeHtml(heading)}</a>
                    </td>
                </tr>`;
            renderedHeadings.add(heading);

            const group = groupByHeading.get(heading);
            // A v2 section addresses its rows by entry id. Emitting only `members` left every
            // heading on screen with nothing under it, because v2 groups carry no names.
            if (group?.memberIds) {
                group.memberIds.forEach(memberId => {
                    const memberCard = cardsById.get(memberId);
                    if (memberCard && !renderedCards.has(memberCard.id)) {
                        appendTocRow(memberCard, true, headingSectionKey);
                    }
                });
                return;
            }
            (group?.members || []).forEach(memberName => {
                // Prefer a heading-scoped merge over individual cards.
                const merge = headingMergeByName.get(`${heading}::${memberName}`);
                if (merge && merge.mergedIds.every(id => !renderedCards.has(id))) {
                    renderMergeRow(merge, true, headingSectionKey);
                    return;
                }
                const memberCards = cardsByStrippedName.get(memberName) || [];
                memberCards.forEach(memberCard => {
                    if (!renderedCards.has(memberCard.id)) appendTocRow(memberCard, true, headingSectionKey);
                });
            });
        });
        tocHtml += '</tbody></table></div>';

        this._flatTocTargetIds = flatTocTargetIds;
        this._flatTargetToSection = flatTargetToSection;
        this._flatSectionTargets = flatSectionTargets;
        container.innerHTML = tocHtml + '<div class="catalogue-flat__cards" id="catalogueFlatCards"></div>';
        this._syncCatalogueShellHeight();
        // Just written above.
        const cardsContainer = /** @type {ViewElement} */ (container.querySelector('#catalogueFlatCards'));
        const renderOptions = options || {};
        let renderedMobileMapCards = 0;
        /** @param {string} sectionKey */
        const shouldRenderFlatSection = (sectionKey) => !singleSectionCatalogue || activeSectionKey === sectionKey;
        const headingBySectionKey = new Map(tocGroupsActive.map(group => [mapSectionKeyForHeading(group.heading), group.heading]));
        /** @param {FlatCard} def */
        const shouldRenderMapCard = (def) => {
            if (!singleSectionCatalogue) return true;
            const sectionKey = flatMapCardSectionKeyById.get(def.id) || `map:${def.id}`;
            return activeSectionKey === sectionKey;
        };

        /** @param {string | null | undefined} value */
        const esc = (value) => this.escapeHtml(value || '');
        if (shouldRenderFlatSection('elections')) {
            const electionsAnchor = document.createElement('div');
            electionsAnchor.id = 'flat-section-elections';
            electionsAnchor.className = 'catalogue-flat__anchor';
            cardsContainer.appendChild(electionsAnchor);
            let electionCardsToRender = decadeElectionCards;
            const shouldLimitElectionCards = boundedMobileCatalogue && !singleSectionCatalogue;
            if (shouldLimitElectionCards) {
                electionCardsToRender = this.includeMobileElectionCatalogue
                    ? decadeElectionCards.slice(0, this._mobileInitialElectionCardLimit)
                    : [];
            }
            for (let defIndex = 0; defIndex < electionCardsToRender.length; defIndex++) {
                if (this._flatRenderToken !== renderToken) return;
                const def = /** @type {import("./ui-controller-types.js").FlatCard} */ (electionCardsToRender[defIndex]);
                const anchor = document.createElement('div');
                anchor.id = `flat-card-${def.id}`;
                anchor.className = 'catalogue-flat__anchor';
                cardsContainer.appendChild(anchor);

                const byElectionEntries = (def.electionEntries || []).filter(entry => entry.isByElection);
                const showByElections = this._showByElectionCards.has(def.id);
                const visibleElectionEntries = (def.electionEntries || []).filter(entry => !entry.isByElection || showByElections);
                const entriesHtml = visibleElectionEntries.map(entry => {
                    const appearance = getElectionAppearance(entry.body, entry.date, entry.bodyGroup || null);
                    const bodyShort = shortBodyName(entry.body);
                    const subtitle = entry.displaySubtitle || (entry.isByElection
                        ? (entry.constituencies || []).join(', ')
                        : ((entry.body === 'European Parliament' && (entry.constituencies || []).filter(c => c !== 'Northern Ireland').length === 0)
                            ? 'Northern Ireland'
                            : countNoun((entry.constituencies || []).filter(c => c !== 'Northern Ireland').length, 'constituency', 'constituencies')));
                    const providerLabel = entry.displayProvider || bodyShort;
                    const placeholderClass = entry.placeholder ? ' class-member--placeholder' : '';
                    const isElectionLoaded = !entry.placeholder && !!this.onCheckElectionLoaded?.(entry.body, entry.date);
                    const loadedClass = isElectionLoaded ? ' class-member--loaded' : '';
                    const titleContent = esc(entry.displayTitle || providerLabel || bodyShort);
                    const formattedDate = entry.date ? esc(formatElectionDate(entry.date)) : '';
                    const nameContent = formattedDate
                        ? `<span class="flat-election-date">${formattedDate}</span><span class="flat-election-separator"> - </span><span class="flat-election-body">${titleContent}</span>`
                        : `<span class="flat-election-body">${titleContent}</span>`;
                    const dateLabel = entry.placeholder
                        ? `<span class="class-member__name">${nameContent}</span>`
                        : `<a href="#" class="class-member__name class-member__name-link flat-election-link" data-election-body="${esc(entry.body)}" data-election-date="${esc(entry.date)}">${nameContent}</a>`;
                    const actionsHtml = entry.placeholder
                        ? ''
                        : `<button class="btn btn--icon btn--xs load-btn election-load-btn" data-election-body="${esc(entry.body)}" data-election-date="${esc(entry.date)}" title="${isElectionLoaded ? 'Unload' : 'Load'}">${this.getLoadButtonIcon(isElectionLoaded)}</button>`;
                    const badgeHtml = entry.placeholder
                        ? '<span class="class-member__placeholder-badge">To Be Added</span>'
                        : '';
                    return `
                        <div class="class-member flat-election-entry ${entry.isByElection ? 'flat-election-entry--by' : ''}${placeholderClass}${loadedClass}"
                             data-election-body="${esc(entry.body)}"
                             data-election-date="${esc(entry.date)}"
                             data-election-placeholder="${entry.placeholder ? '1' : '0'}"
                             style="--map-color:${esc(appearance.color)};">
                            ${this.renderThumbnailZone(appearance.thumb, 'class-member__thumbnail', '28px')}
                            <div class="class-member__info">
                                ${dateLabel}
                                <span class="class-member__desc">${esc(subtitle)}</span>
                                ${badgeHtml}
                            </div>
                            <div class="class-member__actions">
                                ${actionsHtml}
                            </div>
                        </div>`;
                }).join('');

                const elPlaceholderCount = (def.electionEntries || []).filter(e => e.placeholder).length;
                const elPlaceholderToggle = elPlaceholderCount > 0
                    ? `<button type="button" class="class-card__placeholder-toggle" data-showing="false" title="Show maps to be added">
                           <span class="class-card__placeholder-toggle-label">Show ${elPlaceholderCount} to be added</span>
                       </button>`
                    : '';
                const elByElectionToggle = byElectionEntries.length > 0
                    ? `<button type="button" class="class-card__placeholder-toggle flat-election-by-toggle" data-election-card-id="${esc(def.id)}" data-showing="${showByElections ? 'true' : 'false'}" title="${showByElections ? 'Hide by-elections' : 'Show by-elections'}">
                           <span class="class-card__placeholder-toggle-label">${showByElections ? `Hide ${byElectionEntries.length} by-elections` : `Show ${byElectionEntries.length} more`}</span>
                       </button>`
                    : '';

                const card = document.createElement('div');
                card.className = 'c1-card map-card';
                card.dataset['c1Id'] = def.id;
                card.innerHTML = `
                    <div class="c1-card__header">
                        <div class="c1-card__titleblock">
                            <h3 class="c1-card__title">${esc(def.name)}</h3>
                            <div class="c1-card__subtitle">${esc(def.years)} | ${esc(def.extent)}</div>
                        </div>
                        ${elByElectionToggle}
                        ${elPlaceholderToggle}
                    </div>
                    <div class="c1-card__content">
                        <div class="c1-card__section c1-card__section--full">
                            <div class="c1-card__section-members">
                                ${entriesHtml || '<div class="class-member class-member--placeholder"><div class="class-member__info"><span class="class-member__name">No elections in this decade.</span></div></div>'}
                            </div>
                        </div>
                    </div>`;
                cardsContainer.appendChild(card);
                await this.yieldForCatalogueRender(defIndex);
            }
            if (shouldLimitElectionCards && electionCardsToRender.length < decadeElectionCards.length) {
                for (const def of decadeElectionCards.slice(electionCardsToRender.length)) {
                    const anchor = document.createElement('div');
                    anchor.id = `flat-card-${def.id}`;
                    anchor.className = 'catalogue-flat__anchor catalogue-flat__anchor--deferred';
                    anchor.dataset['catalogueDeferredTarget'] = '1';
                    anchor.dataset['catalogueTargetKind'] = 'election-decade';
                    anchor.dataset['catalogueTocTarget'] = flatTocTargetIds.has(anchor.id) ? '1' : '0';
                    cardsContainer.appendChild(anchor);
                }
            }
        }

        if (!singleSectionCatalogue || activeSectionKey === 'maps-index' || String(activeSectionKey || '').startsWith('maps:') || String(activeSectionKey || '').startsWith('map:')) {
            const mapsAnchor = document.createElement('div');
            mapsAnchor.id = 'flat-section-maps';
            mapsAnchor.className = 'catalogue-flat__anchor';
            cardsContainer.appendChild(mapsAnchor);
        }

        let renderedActiveMapSectionHeader = false;
        for (let defIndex = 0; defIndex < c1Cards.length; defIndex++) {
            if (this._flatRenderToken !== renderToken) return;
            const def = /** @type {import("./ui-controller-types.js").FlatCard} */ (c1Cards[defIndex]);
            if (!shouldRenderMapCard(def)) continue;
            const cardSectionKey = flatMapCardSectionKeyById.get(def.id) || `map:${def.id}`;
            if (singleSectionCatalogue && cardSectionKey.startsWith('maps:') && !renderedActiveMapSectionHeader) {
                const sectionTargetId = flatSectionTargets.get(cardSectionKey) || `flat-section-map-${sectionSlug(headingBySectionKey.get(cardSectionKey) || 'maps')}`;
                const sectionAnchor = document.createElement('div');
                sectionAnchor.id = sectionTargetId;
                sectionAnchor.className = 'catalogue-flat__anchor';
                cardsContainer.appendChild(sectionAnchor);
                const sectionHeading = headingBySectionKey.get(cardSectionKey);
                if (sectionHeading) {
                    const sectionHeader = document.createElement('div');
                    sectionHeader.className = 'category-group-header';
                    sectionHeader.innerHTML = `<h3 class="category-group-title">${this.escapeHtml(sectionHeading)}</h3>`;
                    cardsContainer.appendChild(sectionHeader);
                }
                renderedActiveMapSectionHeader = true;
            }
            if (boundedMobileCatalogue && renderedMobileMapCards >= this._mobileInitialMapCardLimit) {
                const anchor = document.createElement('div');
                anchor.id = `flat-card-${def.id}`;
                anchor.className = 'catalogue-flat__anchor catalogue-flat__anchor--deferred';
                anchor.dataset['catalogueDeferredTarget'] = '1';
                anchor.dataset['catalogueTargetKind'] = 'map-card';
                anchor.dataset['catalogueTocTarget'] = flatTocTargetIds.has(anchor.id) ? '1' : '0';
                cardsContainer.appendChild(anchor);
                continue;
            }
            const anchor = document.createElement('div');
            anchor.id = `flat-card-${def.id}`;
            anchor.className = 'catalogue-flat__anchor';
            cardsContainer.appendChild(anchor);

            const mapEntries = collectCardMaps(def);

            const pseudoClass = { id: `flat-${def.id}`, name: def.name };
            const allMaps = mapEntries.map(entry => ({ map: entry.map, classId: pseudoClass.id, className: def.name }));
            const sectionHtml = this.renderC2Section(pseudoClass, allMaps, { ...renderOptions, ignoreMemberHeight: true, fullWidth: true })
                .replace(/<div class="c1-card__section-header">[\s\S]*?<\/div>/, '');

            const flatPlaceholderCount = allMaps.filter(m => m.map.placeholder || m.map.incomplete).length;
            const flatPlaceholderToggle = flatPlaceholderCount > 0
                ? `<button type="button" class="class-card__placeholder-toggle" data-showing="false" title="Show maps marked to-be-added or incomplete">
                       <span class="class-card__placeholder-toggle-label">Show ${flatPlaceholderCount} to be added</span>
                   </button>`
                : '';

            const card = document.createElement('div');
            card.className = 'c1-card map-card';
            card.dataset['c1Id'] = def.id;
            const headerMeta = [def.years, def.extent].filter(Boolean).join(' | ');
            card.innerHTML = `
                <div class="c1-card__header">
                    <div class="c1-card__titleblock">
                        <h3 class="c1-card__title">${this.escapeHtml(stripBracketParts(def.name))}</h3>
                        ${headerMeta ? `<div class="c1-card__subtitle">${this.escapeHtml(headerMeta)}</div>` : ''}
                    </div>
                    ${flatPlaceholderToggle}
                </div>
                <div class="c1-card__content">${sectionHtml}</div>`;
            this.addC1CardEventListeners(card, allMaps.filter(m => !m.map.placeholder));
            cardsContainer.appendChild(card);
            renderedMobileMapCards += 1;
            await this.yieldForCatalogueRender(defIndex);
        }

        const booksAnchor = document.createElement('div');
        booksAnchor.id = 'flat-section-books';
        booksAnchor.className = 'catalogue-flat__anchor';
        const shouldRenderBooksSection = shouldRenderFlatSection('books');
        if (boundedMobileCatalogue) {
            booksAnchor.classList.add('catalogue-flat__anchor--deferred');
            booksAnchor.dataset['catalogueDeferredTarget'] = '1';
            booksAnchor.dataset['catalogueTargetKind'] = 'books';
            booksAnchor.dataset['catalogueTocTarget'] = '1';
            cardsContainer.appendChild(booksAnchor);
            cardsContainer.insertAdjacentHTML('beforeend', this.renderMobileCatalogueExpandControl());
        }

        this.bindFlatViewDelegates(container);
        this.syncDownloadButtons(container);

        // Keep books section below unchanged.
        if (!boundedMobileCatalogue && shouldRenderBooksSection && this.booksData && this.booksData.books && this.booksData.books.length > 0) {
            cardsContainer.appendChild(booksAnchor);
            const booksGroupHeader = document.createElement('div');
            booksGroupHeader.className = 'category-group-header';
            booksGroupHeader.innerHTML = `<h3 class="category-group-title">${lucideIcon('book-open')}<span>Books &amp; Documents</span></h3>`;
            cardsContainer.appendChild(booksGroupHeader);

            const bookCategories = this.booksData.categories || [];
            /** @type {Map<string, Book[]>} */
            const booksByCategory = new Map();
            this.booksData.books.forEach(book => {
                const cat = book.category || 'other';
                if (!booksByCategory.has(cat)) booksByCategory.set(cat, []);
                /** @type {Book[]} */ (booksByCategory.get(cat)).push(book);
            });

            bookCategories.forEach(cat => {
                const catBooks = booksByCategory.get(cat.id);
                if (!catBooks || catBooks.length === 0) return;
                const filteredBooks = !this.searchQuery
                    ? catBooks
                    : catBooks.filter(book => this._bookMatchesSearch(book, cat, this.searchQuery));
                if (filteredBooks.length === 0) return;

                const catSection = document.createElement('div');
                catSection.className = 'category-section';
                catSection.innerHTML = `
                    <div class="category-section__header">
                        <span class="category-section__icon">${bookCategoryIcon(cat)}</span>
                        <h3 class="category-section__title">${this.escapeHtml(cat.name)}</h3>
                    </div>
                `;

                filteredBooks.forEach(book => {
                    const card = document.createElement('div');
                    card.className = 'map-card book-card';
                    card.innerHTML = this._buildBookCardHtml(book);
                    catSection.appendChild(card);
                });

                cardsContainer.appendChild(catSection);
            });
        }

        this.ensureMobileThumbnailDismissal();

        if (this._flatRenderToken !== renderToken) return;
        this.hydrateLazyThumbnails(container);
        this.syncMapCatalogueState(options);
        container.dataset['rendered'] = 'true';
        // Re-apply the cached stats text into the TOC top-row slot now that
        // #catalogueTocStats exists. updateFilterStats may have been called
        // before this render finished and written to a then-missing element.
        if (this._lastFilterStatsText) {
            const tocStatsEl = document.getElementById('catalogueTocStats');
            if (tocStatsEl) tocStatsEl.textContent = this._lastFilterStatsText;
        }
        this._restorePlaceholderToggles(container);
        this.updateCatalogueHomeButton();
    }

    /** Derive a stable key for a card's "Show to be added" toggle state. */
    /** @param {HtmlElementRoot} cardEl */
    _getCardPlaceholderKey(cardEl) {
        if (!cardEl) return null;
        const ds = cardEl.dataset || {};
        if (ds['c1Id']) return `c1:${ds['c1Id']}`;
        if (ds['classId']) return `class:${ds['classId']}`;
        if (ds['groupId']) return `group:${ds['groupId']}`;
        return null;
    }

    /** Apply the toggle's visual state to a card and its button. */
    /** @param {HtmlElementRoot} cardEl @param {boolean} showing */
    _applyPlaceholderToggle(cardEl, showing) {
        if (!cardEl) return;
        cardEl.classList.toggle('class-card--show-placeholders', !!showing);
        const toggle = cardEl.querySelector('.class-card__placeholder-toggle');
        if (!toggle) return;
        toggle.dataset['showing'] = showing ? 'true' : 'false';
        const label = toggle.querySelector('.class-card__placeholder-toggle-label');
        if (label) {
            const count = /** @type {string} */ (label.textContent).match(/\d+/)?.[0] || '';
            label.textContent = showing ? `Hide ${count} to be added` : `Show ${count} to be added`;
        }
    }

    /** Reapply persisted "Show to be added" state to every card in root. */
    /** @param {HtmlElementRoot} rootEl */
    _restorePlaceholderToggles(rootEl) {
        if (!rootEl || !this._showPlaceholdersCards?.size) return;
        /** @type {NodeListOf<ViewElement>} */ (rootEl.querySelectorAll('.c1-card, .map-card--class, .conjoined-class-group')).forEach((card) => {
            const key = this._getCardPlaceholderKey(card);
            if (key && this._showPlaceholdersCards.has(key)) {
                this._applyPlaceholderToggle(card, true);
            }
        });
    }

    /** Mark flat view as stale so it re-renders on next toggle */
    invalidateFlatView({ render = true } = {}) {
        const flatView = document.getElementById('catalogueFlatView');
        if (flatView) {
            delete flatView.dataset['rendered'];
            // If currently showing flat view, re-render immediately
            if (render && this._catalogueViewMode === 'flat') {
                this.requestFlatViewRender(this._lastMapListOptions || {}, { defer: this.isMobile });
            }
        }
    }

    /** Mobile browsers can leave synthetic hover previews stuck after a tap. */
    ensureMobileThumbnailDismissal() {
        if (this._mobileThumbnailDismissalBound || typeof document === 'undefined') return;
        this._mobileThumbnailDismissalBound = true;
        /** @param {Event | null} [event] */
        const hide = (event = null) => {
            // An element of the page (closest is tested before it is called).
            const target = /** @type {Element | null | undefined} */ (event?.target);
            if (target?.closest?.('.catalogue-flat__toc-thumbwrap, .thumb-zone, .thumbnail-preview')) return;
            /** @type {HtmlRoot} */ (document).querySelectorAll('.catalogue-flat__toc-thumbzoom--visible').forEach((zoom) => {
                zoom.classList.remove('catalogue-flat__toc-thumbzoom--visible');
            });
            const preview = /** @type {ViewElement | null} */ (/** @type {HtmlRoot} */ (document).querySelector('.thumbnail-preview'));
            if (preview) preview.style.display = 'none';
        };
        document.addEventListener('pointerdown', hide, { capture: true, signal: this.lifecycle.signal });
        document.addEventListener('touchstart', hide, { capture: true, signal: this.lifecycle.signal });
        document.addEventListener('scroll', hide, { capture: true, signal: this.lifecycle.signal });
    }

    // ============================================
    // PHASE 3: createClassCard
    // ============================================

    /** @param {LegacyClass} cls @param {CardOptions} [options] */
    createClassCard(cls, options = {}) {
        const card = document.createElement('div');
        card.className = 'map-card map-card--class';
        card.dataset['classId'] = cls.id;

        // filter(Boolean) keeps the maps found.
        const memberMaps = /** @type {MapRecord[]} */ ((cls.maps || []).map(id => /** @type {MapRecord | undefined} */ (dataService.getMapById(id))).filter(Boolean));
        memberMaps.sort((a, b) => (this.parseDateToTimestamp(b.date) || 0) - (this.parseDateToTimestamp(a.date) || 0));

        const nonPlaceholderMaps = memberMaps.filter(m => !m.placeholder);
        const yearBasedClasses = ['ni-wards', 'ni-deas', 'ni-lgds', 'ni-pcs', 'ni-assembly', 'ni-settlements', 'roi-settlements', 'ni-deds', 'ni-county-eds', 'eu-parliament'];
        const useYearDisplay = yearBasedClasses.includes(cls.id);

        // Timeline slider removed - now using the main timeline slider in map pane
        let timelineHtml = '';

        // Build members HTML
        const membersHtml = memberMaps.map(map => {
            const isLoaded = this.isMapLoadedState(map.id, options);
            const isPlaceholder = map.placeholder;
            const isIncomplete = map.incomplete;
            const displayName = useYearDisplay ? (this.getYear(map.date) || map.name) : map.name;
            const color = map.style?.color || MAP_COLOURS.layer;

            return `
                <div class="class-member ${isLoaded ? 'class-member--loaded' : ''} ${isPlaceholder ? 'class-member--placeholder' : ''} ${isIncomplete ? 'class-member--incomplete' : ''}" data-map-id="${map.id}" style="--map-color: ${color}">
                    ${this.renderThumbnailZone(this.getThumbnailId(map), 'class-member__thumbnail', '28px')}
                    <div class="class-member__info">
                        ${!isPlaceholder ? `<a href="#" class="class-member__name class-member__name-link" data-detail-map-id="${map.id}">${this.escapeHtml(displayName)}</a>` : `<span class="class-member__name">${this.escapeHtml(displayName)}</span>`}
                        ${map.changeNote ? `<span class="class-member__change-note">${this.escapeHtml(map.changeNote)}</span>` : ''}
                        ${!isPlaceholder ? `<span class="class-member__provider">${this.escapeHtml(this.renderMapProviderSummary(map))}</span>` : ''}
                        ${isPlaceholder ? '<span class="class-member__placeholder-badge">To Be Added</span>' : isIncomplete ? '<span class="class-member__incomplete-badge">Incomplete</span>' : ''}
                    </div>
                    ${!isPlaceholder ? `<div class="class-member__actions">\n                        <button class="btn btn--icon btn--xs visibility-btn" data-map-id="${map.id}" title="${isLoaded ? 'Hide' : 'Show'}">\n                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>\n                        </button>\n                        <button class="btn btn--icon btn--xs load-btn" data-map-id="${map.id}" title="${isLoaded ? 'Unload' : 'Load'}">${this.getLoadButtonIcon(isLoaded)}</button>\n                        <button class="btn btn--icon btn--xs copy-url-btn" data-map-id="${map.id}" title="Copy shareable URL">\n                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>\n                        </button>\n                        <button class="btn btn--icon btn--xs download-fgb-btn" data-map-id="${map.id}" title="Download FGB">\n                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>\n                        </button>\n                        <div class="overflow-menu">\n                            <button class="overflow-menu__trigger" title="More actions"></button>
                            <div class="overflow-menu__dropdown">
                                <button class="overflow-menu__item visibility-btn" data-map-id="${map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                    Toggle visibility
                                </button>
                                <button class="overflow-menu__item copy-url-btn" data-map-id="${map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                                    Copy URL
                                </button>
                                <button class="overflow-menu__item download-fgb-btn" data-map-id="${map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                    Download FGB
                                </button>
                                ${map.files?.geojson ? `<a href="${map.files.geojson}" class="overflow-menu__item" download>
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                    Download Original
                                </a>` : ''}
                                ${this.renderOsniOverflowItems(map)}
                            </div>
                        </div>
                    </div>` : ''}
                </div>`;
        }).join('');

        const hasPlaceholders = memberMaps.some(m => m.placeholder || m.incomplete);
        const placeholderCount = memberMaps.filter(m => m.placeholder || m.incomplete).length;
        const placeholderToggleHtml = hasPlaceholders
            ? `<button type="button" class="class-card__placeholder-toggle" data-showing="false" title="Show maps marked to-be-added or incomplete">
                   <span class="class-card__placeholder-toggle-label">Show ${placeholderCount} to be added</span>
               </button>`
            : '';

        card.innerHTML = `
            <div class="class-card__header">
                <div class="class-card__title">${this.escapeHtml(cls.name)}</div>
                ${cls.scope ? `<div class="class-card__scope">${this.escapeHtml(cls.scope)}</div>` : ''}
                ${placeholderToggleHtml}
            </div>
            ${timelineHtml}
            <div class="class-card__members">${membersHtml}</div>`;

        this.addClassCardEventListeners(card, nonPlaceholderMaps);
        return card;
    }

    /** @param {HtmlElementRoot} card @param {MapRecord[]} nonPlaceholderMaps */
    addClassCardEventListeners(card, nonPlaceholderMaps) {
        // Button clicks
        card.addEventListener('click', (e) => {
            const btn = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('button'));
            if (!btn) return;

            // Handle overflow menu trigger
            if (btn.classList.contains('overflow-menu__trigger')) {
                e.stopPropagation();
                // A menu's trigger is inside the menu, with its dropdown.
                const menu = /** @type {ViewElement} */ (btn.closest('.overflow-menu'));
                const dropdown = /** @type {ViewElement | null} */ (menu.querySelector('.overflow-menu__dropdown'));
                // Close all other open menus first
                /** @type {HtmlRoot} */ (document).querySelectorAll('.overflow-menu--open').forEach(m => {
                    if (m !== menu) m.classList.remove('overflow-menu--open');
                });
                // Toggle this menu
                const wasOpen = menu.classList.contains('overflow-menu--open');
                menu.classList.toggle('overflow-menu--open');

                // If opening, position the dropdown using fixed coordinates
                if (!wasOpen && dropdown) {
                    const rect = btn.getBoundingClientRect();
                    dropdown.style.top = `${rect.bottom + 2}px`;
                    dropdown.style.right = `${window.innerWidth - rect.right}px`;
                    // Force repaint to ensure dropdown appears immediately
                    dropdown.offsetHeight;
                }
                return;
            }

            const mapId = btn.dataset['mapId'];
            if (!mapId) return;
            if (btn.classList.contains('load-btn')) {
                e.stopPropagation();
                const memberEl = btn.closest('.class-member');
                const isLoaded = memberEl?.classList.contains('class-member--loaded');
                this.handleLoadToggle(mapId, Boolean(isLoaded));
            } else if (btn.classList.contains('visibility-btn')) {
                e.stopPropagation();
                // Close the menu after action
                btn.closest('.overflow-menu')?.classList.remove('overflow-menu--open');
                if (this.onMapToggle) this.onMapToggle(mapId);
            } else if (btn.classList.contains('copy-url-btn')) {
                e.stopPropagation();
                // Close the menu after action
                btn.closest('.overflow-menu')?.classList.remove('overflow-menu--open');
                this.copyMapUrl(mapId, btn);
            } else if (btn.classList.contains('download-fgb-btn')) {
                e.stopPropagation();
                btn.closest('.overflow-menu')?.classList.remove('overflow-menu--open');
                if (this.onDownloadFgb) this.onDownloadFgb(mapId);
            }
        });

        // Row clicks
        card.querySelectorAll('.class-member').forEach(memberEl => {
            memberEl.addEventListener('click', (e) => {
                if (/** @type {Element} */ (e.target).closest('button')) return;
                const mapId = memberEl.dataset['mapId'];
                if (!mapId || memberEl.classList.contains('class-member--placeholder')) return;
                const isLoaded = memberEl.classList.contains('class-member--loaded');
                if (isLoaded && this.onMapToggle) this.onMapToggle(mapId);
                else this.handleLoadToggle(mapId, false);
            });
        });

        // Timeline slider
        const slider = /** @type {HTMLInputElement | null} */ (card.querySelector('.timeline-slider'));
        const timelineContainer = /** @type {ViewElement | null} */ (card.querySelector('.class-card__timeline'));
        if (slider && timelineContainer) {
            const labels = card.querySelectorAll('.timeline-labels span');
            const sortedMaps = [...nonPlaceholderMaps].sort((a, b) =>
                (this.parseDateToTimestamp(a.date) || 0) - (this.parseDateToTimestamp(b.date) || 0));
            /** @type {string | number | null | undefined} */
            let lastLoadedDate = null;

            // Get percentage positions from data attribute
            /** @type {number[]} */
            const percentages = JSON.parse(timelineContainer.dataset['percentages'] || '[]');

            // Find nearest percentage position
            /** @param {number} value */
            const findNearestIndex = (value) => {
                let nearestIdx = 0;
                let minDiff = Infinity;
                percentages.forEach((pct, i) => {
                    const diff = Math.abs(pct - value);
                    if (diff < minDiff) {
                        minDiff = diff;
                        nearestIdx = i;
                    }
                });
                return nearestIdx;
            };

            // During drag: highlight nearest label
            slider.addEventListener('input', () => {
                const nearestIdx = findNearestIndex(parseFloat(slider.value));
                labels.forEach((l, i) => l.classList.toggle('active', i === nearestIdx));
            });

            // On release: snap to exact percentage position and load maps
            slider.addEventListener('change', () => {
                const nearestIdx = findNearestIndex(parseFloat(slider.value));
                // Snap slider to exact label position
                slider.value = String(percentages[nearestIdx]);
                labels.forEach((l, i) => l.classList.toggle('active', i === nearestIdx));

                const selectedMap = sortedMaps[nearestIdx];
                if (!selectedMap) return;

                const selectedDate = selectedMap.date;
                if (selectedDate === lastLoadedDate) return;

                const mapsToLoad = sortedMaps.filter(m => m.date === selectedDate);
                const mapsToHide = sortedMaps.filter(m => m.date !== selectedDate);
                mapsToHide.forEach(m => { if (this.onHideMap) this.onHideMap(m.id); });
                mapsToLoad.forEach(m => { if (this.onMapLoad) this.onMapLoad(m.id); });
                lastLoadedDate = selectedDate;
            });

            // Timeline label clicks — delegated to the labels container, one listener
            // for any number of labels (replaces one-per-label attachment).
            if (labels.length && /** @type {import("./ui-controller-types.js").ViewElement} */ (labels[0]).parentNode) {
                const labelsContainer = /** @type {import("./ui-controller-types.js").ViewElement} */ (labels[0]).parentNode;
                labelsContainer.addEventListener('click', (e) => {
                    const label = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('span[data-pct]'));
                    if (!label || !labelsContainer.contains(label)) return;
                    const pct = parseFloat(/** @type {string} */ (label.dataset['pct']));
                    if (!Number.isFinite(pct)) return;
                    slider.value = String(pct);
                    slider.dispatchEvent(new Event('change'));
                });
            }
        }
    }

    // ============================================
    // PHASE 4: createConjoinedClassGroup
    // ============================================

    /** @param {LegacyClass[]} sourceClasses @param {LegacyClass} targetClass @param {CardOptions} [options] */
    createConjoinedClassGroup(sourceClasses, targetClass, options = {}) {
        const group = document.createElement('div');
        group.className = 'conjoined-class-group map-card map-card--class';
        group.dataset['groupId'] = `${sourceClasses.map(s => s.id).join('-')}-${targetClass.id}`;

        /** @type {ClassMapEntry[]} */
        const allMaps = [];
        sourceClasses.forEach(cls => {
            (cls.maps || []).forEach(mapId => {
                const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(mapId));
                if (map) allMaps.push({ map, classId: cls.id, className: cls.name });
            });
        });
        (targetClass.maps || []).forEach(mapId => {
            const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(mapId));
            if (map) allMaps.push({ map, classId: targetClass.id, className: targetClass.name });
        });

        allMaps.sort((a, b) => (this.parseDateToTimestamp(a.map.date) || 0) - (this.parseDateToTimestamp(b.map.date) || 0));
        const nonPlaceholderMaps = allMaps.filter(m => !m.map.placeholder);

        // Timeline slider removed - now using the main timeline slider in map pane
        let timelineHtml = '';


        let membersHtml = '';
        [targetClass, ...sourceClasses].forEach((cls, idx) => {
            const classMaps = allMaps.filter(m => m.classId === cls.id);
            membersHtml += `<div class="conjoined-section"><div class="conjoined-section__header">${this.escapeHtml(cls.name)}</div>`;
            classMaps.forEach(({ map }) => {
                const isLoaded = this.isMapLoadedState(map.id, options);
                const isPlaceholder = map.placeholder;
                const isIncomplete = map.incomplete;
                const displayName = this.getYear(map.date) || map.name;
                membersHtml += `
                    <div class="class-member ${isLoaded ? 'class-member--loaded' : ''} ${isPlaceholder ? 'class-member--placeholder' : ''} ${isIncomplete ? 'class-member--incomplete' : ''}" data-map-id="${map.id}" style="--map-color: ${map.style?.color || MAP_COLOURS.swatch}">
                        ${this.renderThumbnailZone(this.getThumbnailId(map), 'class-member__thumbnail', '28px')}
                        <div class="class-member__info"><span class="class-member__name">${this.escapeHtml(displayName)}</span>
                            ${map.changeNote ? `<span class="class-member__change-note">${this.escapeHtml(map.changeNote)}</span>` : ''}
                            ${!isPlaceholder ? `<span class="class-member__provider">${this.escapeHtml(this.renderMapProviderSummary(map))}</span>` : ''}
                            ${isPlaceholder ? '<span class="class-member__placeholder-badge">To Be Added</span>' : isIncomplete ? '<span class="class-member__incomplete-badge">Incomplete</span>' : ''}
                        </div>
                        ${!isPlaceholder ? `<div class="class-member__actions">
                            <button class="btn btn--icon btn--xs load-btn" data-map-id="${map.id}">${this.getLoadButtonIcon(isLoaded)}</button>
                            <div class="overflow-menu">
                                <button class="overflow-menu__trigger" title="More actions"></button>
                                <div class="overflow-menu__dropdown">
                                    <button class="overflow-menu__item visibility-btn" data-map-id="${map.id}">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                        Toggle visibility
                                    </button>
                                    <button class="overflow-menu__item copy-url-btn" data-map-id="${map.id}">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                                        Copy URL
                                    </button>
                                    <button class="overflow-menu__item download-fgb-btn" data-map-id="${map.id}">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                        Download FGB
                                    </button>
                                    ${this.renderOsniOverflowItems(map)}
                                </div>
                            </div>
                        </div>` : ''}
                    </div>`;
            });
            membersHtml += `</div>`;
            if (idx === 0 && sourceClasses.length > 0) {
                membersHtml += `<div class="conjoined-note"><em>Previously:</em></div>`;
            }
        });

        const conjPlaceholderCount = allMaps.filter(m => m.map.placeholder || m.map.incomplete).length;
        const conjPlaceholderToggle = conjPlaceholderCount > 0
            ? `<button type="button" class="class-card__placeholder-toggle" data-showing="false" title="Show maps marked to-be-added or incomplete">
                   <span class="class-card__placeholder-toggle-label">Show ${conjPlaceholderCount} to be added</span>
               </button>`
            : '';

        group.innerHTML = `
            <div class="class-card__header">
                <div class="class-card__title">${this.escapeHtml(targetClass.name)}</div>
                ${targetClass.scope ? `<div class="class-card__scope">${this.escapeHtml(targetClass.scope)}</div>` : ''}
                ${conjPlaceholderToggle}
            </div>
            ${timelineHtml}
            <div class="class-card__members">${membersHtml}</div>`;

        this.addConjoinedEventListeners(group, nonPlaceholderMaps);
        return group;
    }

    /** @param {HtmlElementRoot} group @param {ClassMapEntry[]} nonPlaceholderMaps */
    addConjoinedEventListeners(group, nonPlaceholderMaps) {
        group.addEventListener('click', (e) => {
            const btn = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('button'));
            if (!btn) return;
            const mapId = btn.dataset['mapId'];
            if (!mapId) return;
            if (btn.classList.contains('load-btn')) {
                e.stopPropagation();
                const memberEl = btn.closest('.class-member');
                const isLoaded = memberEl?.classList.contains('class-member--loaded');
                this.handleLoadToggle(mapId, Boolean(isLoaded));
            }
        });

        const slider = /** @type {HTMLInputElement | null} */ (group.querySelector('.timeline-slider'));
        const timelineContainer = /** @type {ViewElement | null} */ (group.querySelector('.class-card__timeline'));
        if (slider && timelineContainer) {
            const labels = group.querySelectorAll('.timeline-labels span');
            /** @type {string | number | null | undefined} */
            let lastLoadedDate = null;

            // Get percentage positions from data attribute
            /** @type {number[]} */
            const percentages = JSON.parse(timelineContainer.dataset['percentages'] || '[]');

            // Find nearest percentage position
            /** @param {number} value */
            const findNearestIndex = (value) => {
                let nearestIdx = 0;
                let minDiff = Infinity;
                percentages.forEach((pct, i) => {
                    const diff = Math.abs(pct - value);
                    if (diff < minDiff) {
                        minDiff = diff;
                        nearestIdx = i;
                    }
                });
                return nearestIdx;
            };

            // During drag: highlight nearest label
            slider.addEventListener('input', () => {
                const nearestIdx = findNearestIndex(parseFloat(slider.value));
                labels.forEach((l, i) => l.classList.toggle('active', i === nearestIdx));
            });

            // On release: snap to exact percentage position and load maps
            slider.addEventListener('change', () => {
                const nearestIdx = findNearestIndex(parseFloat(slider.value));
                // Snap slider to exact label position  
                slider.value = String(percentages[nearestIdx]);
                labels.forEach((l, i) => l.classList.toggle('active', i === nearestIdx));

                const selectedMap = nonPlaceholderMaps[nearestIdx];
                if (!selectedMap) return;

                const selectedDate = selectedMap.map.date;
                if (selectedDate === lastLoadedDate) return;

                const mapsToLoad = nonPlaceholderMaps.filter(m => m.map.date === selectedDate);
                const mapsToHide = nonPlaceholderMaps.filter(m => m.map.date !== selectedDate);
                mapsToHide.forEach(m => { if (this.onHideMap) this.onHideMap(m.map.id); });
                mapsToLoad.forEach(m => { if (this.onMapLoad) this.onMapLoad(m.map.id); });
                lastLoadedDate = selectedDate;
            });

            // Timeline label clicks — delegated to the labels container, one listener
            // for any number of labels (replaces one-per-label attachment).
            if (labels.length && /** @type {import("./ui-controller-types.js").ViewElement} */ (labels[0]).parentNode) {
                const labelsContainer = /** @type {import("./ui-controller-types.js").ViewElement} */ (labels[0]).parentNode;
                labelsContainer.addEventListener('click', (e) => {
                    const label = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('span[data-pct]'));
                    if (!label || !labelsContainer.contains(label)) return;
                    const pct = parseFloat(/** @type {string} */ (label.dataset['pct']));
                    if (!Number.isFinite(pct)) return;
                    slider.value = String(pct);
                    slider.dispatchEvent(new Event('change'));
                });
            }
        }
    }

    // ============================================
    // PHASE 5: createC1Card
    // ============================================

    /** @param {C1Record} c1 @param {CardOptions} [options] */
    createC1Card(c1, options = {}) {
        const card = document.createElement('div');
        card.className = 'c1-card map-card';
        card.dataset['c1Id'] = c1.id;

        const c2Ids = this.getC1ClassIds(c1);
        const classes = dataService.getAllClasses() || [];
        // filter(Boolean) keeps the classes found.
        const c2Classes = /** @type {LegacyClass[]} */ (c2Ids.map(id => classes.find(c => c.id === id)).filter(Boolean));

        /** @type {ClassMapEntry[]} */
        const allMaps = [];
        c2Classes.forEach(cls => {
            (cls.maps || []).forEach(mapId => {
                const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(mapId));
                if (map) allMaps.push({ map, classId: cls.id, className: cls.name });
            });
        });

        allMaps.sort((a, b) => (this.parseDateToTimestamp(a.map.date) || 0) - (this.parseDateToTimestamp(b.map.date) || 0));
        const nonPlaceholderMaps = allMaps.filter(m => !m.map.placeholder);

        // Timeline slider removed - now using the main timeline slider in map pane
        let timelineHtml = '';


        let contentHtml = '';
        if (c1.layout === 'single-column') {
            contentHtml = c2Classes.map(cls => this.renderC2Section(cls, allMaps, { ...options, fullWidth: true })).join('');
        } else if (c1.layout === 'two-column' && c1.rows) {
            contentHtml = '<div class="c1-card__grid">';
            c1.rows.forEach(row => {
                const leftCls = classes.find(c => c.id === row.left);
                const rightCls = classes.find(c => c.id === row.right);
                contentHtml += `<div class="c1-card__row">`;
                if (leftCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(leftCls, allMaps, options)}</div>`;
                if (rightCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(rightCls, allMaps, options)}</div>`;
                contentHtml += `</div>`;
            });
            contentHtml += '</div>';
        } else if (c1.layout === 'mixed' && c1.sections) {
            c1.sections.forEach(section => {
                if (section.width === 'full' && section.classId) {
                    const cls = classes.find(c => c.id === section.classId);
                    if (cls) contentHtml += this.renderC2Section(cls, allMaps, { ...options, fullWidth: true });
                } else if (section.type === 'three-column') {
                    const leftCls = classes.find(c => c.id === section.left);
                    const centerCls = classes.find(c => c.id === section.center);
                    const rightCls = classes.find(c => c.id === section.right);
                    contentHtml += `<div class="c1-card__row c1-card__row--three-column">`;
                    if (leftCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(leftCls, allMaps, options)}</div>`;
                    if (centerCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(centerCls, allMaps, options)}</div>`;
                    if (rightCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(rightCls, allMaps, options)}</div>`;
                    contentHtml += `</div>`;
                } else if (section.type === 'two-column') {
                    const leftCls = classes.find(c => c.id === section.left);
                    const rightCls = section.right ? classes.find(c => c.id === section.right) : null;
                    contentHtml += `<div class="c1-card__row">`;
                    if (leftCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(leftCls, allMaps, options)}</div>`;
                    if (rightCls) contentHtml += `<div class="c1-card__column">${this.renderC2Section(rightCls, allMaps, options)}</div>`;
                    contentHtml += `</div>`;
                } else if (section.type === 'stacked-columns') {
                    // Use CSS Grid renderer for chronological alignment
                    contentHtml += this.renderChronologicalGrid(section, classes, allMaps, options);
                } else if (section.type === 'explicit-grid') {
                    // Use explicit grid layout with defined row positions
                    contentHtml += this.renderExplicitGrid(section, options);
                }
            });
        }
        const c1PlaceholderCount = allMaps.filter(m => m.map.placeholder || m.map.incomplete).length;
        const c1PlaceholderToggle = c1PlaceholderCount > 0
            ? `<button type="button" class="class-card__placeholder-toggle" data-showing="false" title="Show maps marked to-be-added or incomplete">
                   <span class="class-card__placeholder-toggle-label">Show ${c1PlaceholderCount} to be added</span>
               </button>`
            : '';

        card.innerHTML = `
            <div class="c1-card__header"><h3 class="c1-card__title">${this.escapeHtml(c1.name)}</h3>${c1PlaceholderToggle}</div>
            ${timelineHtml}
            <div class="c1-card__content">${contentHtml}</div>`;

        this.addC1CardEventListeners(card, nonPlaceholderMaps);

        // Apply chronological alignment to stacked columns after a microtask
        // to ensure DOM is ready
        setTimeout(() => this.alignChronologicalColumns(card), 0);

        return card;
    }

    /** @param {Pick<LegacyClass, 'id' | 'name'>} cls @param {ClassMapEntry[]} allMaps @param {CardOptions} options */
    renderC2Section(cls, allMaps, options) {
        const classMaps = allMaps.filter(m => m.classId === cls.id);
        const sorted = [...classMaps].sort((a, b) => (this.parseDateToTimestamp(b.map.date) || 0) - (this.parseDateToTimestamp(a.map.date) || 0));

        // Classes that use full date as derived name (DEDs and County EDs)
        const fullDateClasses = ['ni-deds', 'ni-county-eds', 'ni-admin-areas', 'ni-admin-counties'];
        const fullDateClassNames = new Set(['District Electoral Divisions', 'County Electoral Divisions', 'Administrative Areas']);
        // Classes that use year as name but show date as subtitle (Wards and DEAs)
        const yearWithSubtitleClasses = ['ni-wards', 'ni-deas'];
        // Classes that use the actual map name (NI constituencies with suffixes like Assembly, Forum, etc).
        // The LiDAR/3D cards group distinct maps (locations), not year-variants, so list them by name.
        const fullNameClasses = ['ni-assembly', 'flat-flat-lidar-pointclouds', 'flat-flat-ni-lidar-dem'];
        const normalizedClassName = String(cls?.name || '').replace(/\s*\([^)]*\)/g, '').trim();

        // When all maps in this section share the same year, showing the year
        // for each entry is useless — fall back to using map names instead.
        const allYears = sorted.map(({ map }) => this.getYear(map.date)).filter(Boolean);
        const allSameYear = allYears.length > 1 && allYears.every(y => y === allYears[0]);

        const membersHtml = sorted.map(({ map }) => {
            const isLoaded = this.isMapLoadedState(map.id, options);
            const isPlaceholder = map.placeholder;
            const isIncomplete = map.incomplete;
            const hasVariants = map.variants && map.variants.length > 0;

            let displayName;
            let dateSubtitle = '';

            if (map.id === 'cso-urban-areas-2022') {
                displayName = '2022';
            } else if (fullDateClasses.includes(cls.id) || fullDateClassNames.has(normalizedClassName)) {
                // Show full date as the derived name
                displayName = this.formatMapDate(map.date, map) || map.name;
            } else if (yearWithSubtitleClasses.includes(cls.id)) {
                // Show year as name with date subtitle
                displayName = this.getYear(map.date) || map.name;
                const fullDate = this.formatMapDate(map.date, map);
                if (fullDate && fullDate !== displayName) {
                    dateSubtitle = `<span class="class-member__date">${fullDate}</span>`;
                }
            } else if (fullNameClasses.includes(cls.id) || allSameYear) {
                // Use the actual map name (e.g., "2023 Assembly", "1995 Forum",
                // or when all maps share the same year like Garda Regions/Divisions/etc.)
                displayName = map.name;
            } else {
                // Default: show year
                displayName = this.getYear(map.date) || map.name;
            }

            // Expand button for maps with variants (isGroup)
            const variantsExpandedByDefault = hasVariants && this.shouldExpandVariantsByDefault(map);
            const expandBtn = hasVariants ? `<button class="btn btn--icon btn--xs variants-toggle ${variantsExpandedByDefault ? 'active' : ''}" data-map-id="${map.id}" title="${variantsExpandedByDefault ? 'Hide variants' : 'Show variants'}">&#9660;</button>` : '';

            // Variants dropdown HTML (for isGroup maps)
            const variantsHtml = hasVariants ? this.renderVariantsDropdown(map, isLoaded) : '';

            const heightStyle = (!options.ignoreMemberHeight && map.style?.['height']) ? `height: ${map.style['height']};` : '';
            return `
                <div class="class-member ${isLoaded ? 'class-member--loaded' : ''} ${isPlaceholder ? 'class-member--placeholder' : ''} ${isIncomplete ? 'class-member--incomplete' : ''} ${hasVariants ? 'class-member--has-variants' : ''}" data-map-id="${map.id}" data-date="${map.date || ''}" style="--map-color: ${map.style?.color || MAP_COLOURS.swatch};${heightStyle}">
                ${this.renderThumbnailZone(this.getThumbnailId(map), 'class-member__thumbnail', '28px')}
                <div class="class-member__info">${!isPlaceholder ? `<a href="#" class="class-member__name class-member__name-link" data-detail-map-id="${map.id}">${displayName}</a>` : `<span class="class-member__name">${displayName}</span>`}${dateSubtitle}
                ${map.changeNote ? `<span class="class-member__change-note">${this.escapeHtml(map.changeNote)}</span>` : ''}
                ${!isPlaceholder ? `<span class="class-member__provider">${this.escapeHtml(this.renderMapProviderSummary(map))}</span>` : ''}
                ${isPlaceholder ? '<span class="class-member__placeholder-badge">To Be Added</span>' : isIncomplete ? '<span class="class-member__incomplete-badge">Incomplete</span>' : ''}
            </div>
                ${!isPlaceholder ? `<div class="class-member__actions">${expandBtn}\n                        <button class="btn btn--icon btn--xs visibility-btn" data-map-id="${map.id}" title="${isLoaded ? 'Hide' : 'Show'}">\n                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>\n                        </button>\n                        <button class="btn btn--icon btn--xs load-btn" data-map-id="${map.id}" title="${isLoaded ? 'Unload' : 'Load'}">${this.getLoadButtonIcon(isLoaded)}</button>\n                        <button class="btn btn--icon btn--xs copy-url-btn" data-map-id="${map.id}" title="Copy shareable URL">\n                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>\n                        </button>\n                        <button class="btn btn--icon btn--xs download-fgb-btn" data-map-id="${map.id}" title="Download FGB">\n                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>\n                        </button>\n                        <div class="overflow-menu">\n                            <button class="overflow-menu__trigger" title="More actions"></button>
                            <div class="overflow-menu__dropdown">
                                <button class="overflow-menu__item visibility-btn" data-map-id="${map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                    Toggle visibility
                                </button>
                                <button class="overflow-menu__item copy-url-btn" data-map-id="${map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                                    Copy URL
                                </button>
                                <button class="overflow-menu__item download-fgb-btn" data-map-id="${map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                    Download FGB
                                </button>
                                ${this.renderOsniOverflowItems(map)}
                            </div>
                        </div>
                    </div>` : ''}
            </div>${variantsHtml} `;
        }).join('');

        const fullWidthClass = options.fullWidth ? ' c1-card__section--full' : '';
        return `<div class="c1-card__section${fullWidthClass}" data-class-id="${cls.id}">
            <div class="c1-card__section-header">${this.escapeHtml(cls.name)}</div>
            <div class="c1-card__section-members">${membersHtml}</div>
        </div>`;
    }

    /**
     * Render stacked columns as a CSS Grid for proper chronological alignment.
     * 
     * Position-Based Implementation:
     * - Rows are determined by item POSITION (index), not year values
     * - First item in each column ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ row 2 (row 1 is column headers)
     * - Second item in each column ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ row 3, etc.
     * - This aligns items across columns by their position in the list
     */
    /** @param {C1StackedSection} section @param {LegacyClass[]} classes @param {ClassMapEntry[]} allMaps @param {CardOptions} options */
    renderChronologicalGrid(section, classes, allMaps, options) {
        // =================================================================
        // STEP 1: Build column data with separate headers and entries
        // =================================================================
        /** @type {Array<{ items: ChronologicalGridItem[], header: string, isStacked: boolean, colIndex: number }>} */
        const columnsData = [];

        section.columns.forEach((col, colIndex) => {
            const classIds = col.stack || (col.classId ? [col.classId] : []);
            const isStacked = classIds.length > 1;
            /** @type {ChronologicalGridItem[]} */
            const items = [];

            classIds.forEach(classId => {
                const cls = classes.find(c => c.id === classId);
                if (!cls) return;

                const classMaps = allMaps.filter(m => m.classId === cls.id);
                const sorted = [...classMaps].sort((a, b) =>
                    (this.parseDateToTimestamp(b.map.date) || 0) - (this.parseDateToTimestamp(a.map.date) || 0)
                );

                sorted.forEach(({ map }, idx) => {
                    const year = parseInt(String(this.getYear(map.date)));
                    if (!year) return;

                    // For stacked columns: add header before first entry of each class
                    if (idx === 0 && isStacked) {
                        items.push({
                            type: 'header',
                            year: year,
                            name: cls.name,
                            classId: cls.id
                        });
                    }

                    items.push({
                        type: 'entry',
                        year: year,
                        map: map,
                        className: cls.name,
                        classId: cls.id,
                        isLoaded: this.isMapLoadedState(map.id, options),
                        isPlaceholder: map.placeholder,
                        isIncomplete: map.incomplete
                    });
                });
            });

            // Column header text
            const firstClassId = classIds[0];
            const firstClass = classes.find(c => c.id === firstClassId);
            const headerText = isStacked ? '' : (firstClass?.name || '');

            columnsData.push({
                items,
                header: headerText,
                isStacked,
                colIndex
            });
        });

        if (columnsData.every(c => c.items.length === 0)) return '';

        // =================================================================
        // STEP 2: Determine total rows needed (max items across all columns)
        // =================================================================
        const maxItems = Math.max(...columnsData.map(c => c.items.length));
        const numRows = maxItems;
        const numCols = columnsData.length;

        // =================================================================
        // STEP 3: Assign grid positions using POSITION-BASED indexing
        // Each item's row = its index in the column + 2 (row 1 is headers)
        // =================================================================
        columnsData.forEach(col => {
            col.items.forEach((item, i) => {
                // Row based on position, not year
                item.gridRowStart = i + 2; // +2 because row 1 is column headers

                if (item.type === 'header') {
                    // Header takes just one row
                    item.gridRowEnd = item.gridRowStart + 1;
                } else {
                    // Entry spans to the next item's row
                    const nextItem = col.items[i + 1];
                    if (nextItem) {
                        item.gridRowEnd = (i + 1) + 2; // Next item's position + 2
                    } else {
                        item.gridRowEnd = numRows + 2;
                    }
                }
            });
        });

        // =================================================================
        // STEP 4: Build the CSS Grid HTML
        // =================================================================
        let html = `<div class="c1-chronological-grid" style="--num-columns: ${numCols}; --num-rows: ${numRows};">`;

        // Column headers (row 1)
        columnsData.forEach((col, colIdx) => {
            html += `<div class="c1-grid-header" style="grid-column: ${colIdx + 1}; grid-row: 1;">${this.escapeHtml(col.header)}</div>`;
        });

        // Render all items (headers and entries)
        columnsData.forEach((col, colIdx) => {
            const gridCol = colIdx + 1;

            col.items.forEach(item => {
                if (item.type === 'header') {
                    // Section header
                    html += `<div class="c1-grid-section-header" style="grid-column: ${gridCol}; grid-row: ${item.gridRowStart};">`;
                    html += this.escapeHtml(item.name);
                    html += '</div>';
                } else {
                    // Entry
                    const loadedClass = item.isLoaded ? ' c1-grid-entry--loaded' : '';
                    const placeholderClass = item.isPlaceholder ? ' c1-grid-entry--placeholder' : '';
                    const incompleteClass = item.isIncomplete ? ' c1-grid-entry--incomplete' : '';
                    const displayYear = this.getYear(item.map.date) || item.map.name;
                    const color = item.map.style?.color || MAP_COLOURS.swatch;

                    html += `<div class="c1-grid-cell${placeholderClass}${incompleteClass}" style="grid-column: ${gridCol}; grid-row: ${item.gridRowStart} / ${item.gridRowEnd}; --map-color: ${color};">`;
                    html += `<div class="c1-grid-entry${loadedClass}${placeholderClass}${incompleteClass}" data-map-id="${item.map.id}" data-date="${item.map.date || ''}">`;
                    html += this.renderThumbnailZone(this.getThumbnailId(item.map), 'c1-entry__thumbnail', '22px');
                    html += '<div class="c1-entry-content">';
                    html += `<span class="c1-entry-year">${displayYear}</span>`;
                    if (!item.isPlaceholder && item.map.provider) {
                        html += `<span class="c1-entry-provider">${this.escapeHtml(item.map.provider.join(', '))}</span>`;
                    }
                    html += '</div>';

                    if (item.isPlaceholder) {
                        html += '<span class="c1-placeholder-badge">To Be Added</span>';
                    } else if (item.isIncomplete) {
                        html += '<span class="c1-incomplete-badge">Incomplete</span>';
                    }

                    if (!item.isPlaceholder) {
                        html += `<button class="btn btn--icon btn--xs visibility-btn" data-map-id="${item.map.id}" title="${item.isLoaded ? 'Hide' : 'Show'}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                        </button>`;
                        html += `<button class="c1-load-btn load-btn" data-map-id="${item.map.id}" title="${item.isLoaded ? 'Unload' : 'Load'}">${this.getLoadButtonIcon(item.isLoaded)}</button>`;
                        html += `<button class="btn btn--icon btn--xs copy-url-btn" data-map-id="${item.map.id}" title="Copy shareable URL">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                        </button>`;
                        html += `<button class="btn btn--icon btn--xs download-fgb-btn" data-map-id="${item.map.id}" title="Download FGB">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                        </button>`;
                        html += `<div class="overflow-menu">
                            <button class="overflow-menu__trigger" title="More actions"></button>
                            <div class="overflow-menu__dropdown">
                                <button class="overflow-menu__item visibility-btn" data-map-id="${item.map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                    Toggle visibility
                                </button>
                                <button class="overflow-menu__item copy-url-btn" data-map-id="${item.map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                                    Copy URL
                                </button>
                                <button class="overflow-menu__item download-fgb-btn" data-map-id="${item.map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                    Download FGB
                                </button>
                                ${this.renderOsniOverflowItems(item.map)}
                            </div>
                        </div>`;
                    }

                    html += '</div></div>';
                }
            });
        });

        // Fill empty cells for columns with fewer items
        for (let rowIdx = 0; rowIdx < numRows; rowIdx++) {
            const gridRow = rowIdx + 2;

            columnsData.forEach((col, colIdx) => {
                const gridCol = colIdx + 1;

                // Check if any item covers this row
                // STEP 3 gave every item its rows.
                const covered = col.items.some(item =>
                    /** @type {number} */ (item.gridRowStart) <= gridRow && gridRow < /** @type {number} */ (item.gridRowEnd)
                );

                if (!covered) {
                    html += `<div class="c1-grid-cell c1-grid-cell--empty" style="grid-column: ${gridCol}; grid-row: ${gridRow};"></div>`;
                }
            });
        }

        html += '</div>'; // .c1-chronological-grid

        return html;
    }

    /**
     * Render an explicit grid layout with defined row positions.
     * This is used for the Constituencies section where cell spans are
     * explicitly defined in the data rather than calculated.
     */
    /** @param {C1ExplicitGridSection} section @param {CardOptions} options */
    renderExplicitGrid(section, options) {
        const totalRows = section.totalRows || 33;
        const numCols = section.columns.length;

        let html = `<div class="c1-explicit-grid" style="--num-columns: ${numCols}; --num-rows: ${totalRows};">`;

        // Render column headers (row 1)
        section.columns.forEach((col, colIdx) => {
            html += `<div class="c1-grid-header" style="grid-column: ${colIdx + 1}; grid-row: 1;">${this.escapeHtml(col.header || '')}</div>`;
        });

        // Render all items
        section.columns.forEach((col, colIdx) => {
            const gridCol = colIdx + 1;

            col.items.forEach(item => {
                const rows = item.rows || [];
                if (rows.length === 0) return;

                const gridRowStart = Math.min(...rows);
                const gridRowEnd = Math.max(...rows) + 1;

                if (item.type === 'header') {
                    // Section header (e.g., "Assembly", "Forum")
                    html += `<div class="c1-grid-section-header" style="grid-column: ${gridCol}; grid-row: ${gridRowStart} / ${gridRowEnd};">`;
                    html += this.escapeHtml(item.label);
                    html += '</div>';
                } else if (item.type === 'annotation') {
                    // Annotation text (e.g., "1986 - Assembly dissolved")
                    html += `<div class="c1-grid-annotation" style="grid-column: ${gridCol}; grid-row: ${gridRowStart} / ${gridRowEnd};">`;
                    html += `<em>${this.escapeHtml(item.label)}</em>`;
                    html += '</div>';
                } else if (item.mapId) {
                    // Map entry
                    const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(item.mapId));
                    if (!map) {
                        // Map not found - render placeholder
                        html += `<div class="c1-grid-cell c1-grid-cell--empty" style="grid-column: ${gridCol}; grid-row: ${gridRowStart} / ${gridRowEnd};"></div>`;
                        return;
                    }

                    const isLoaded = this.isMapLoadedState(map.id, options);
                    const isPlaceholder = map.placeholder;
                    const isIncomplete = map.incomplete;
                    const loadedClass = isLoaded ? ' c1-grid-entry--loaded' : '';
                    const placeholderClass = isPlaceholder ? ' c1-grid-entry--placeholder' : '';
                    const incompleteClass = isIncomplete ? ' c1-grid-entry--incomplete' : '';
                    const displayYear = this.getYear(map.date) || map.name;
                    const color = map.style?.color || MAP_COLOURS.swatch;

                    html += `<div class="c1-grid-cell${placeholderClass}${incompleteClass}" style="grid-column: ${gridCol}; grid-row: ${gridRowStart} / ${gridRowEnd}; --map-color: ${color};">`;
                    html += `<div class="c1-grid-entry${loadedClass}${placeholderClass}${incompleteClass}" data-map-id="${map.id}" data-date="${map.date || ''}">`;
                    html += this.renderThumbnailZone(this.getThumbnailId(map), 'c1-entry__thumbnail', '22px');
                    html += '<div class="c1-entry-content">';
                    html += `<span class="c1-entry-year">${displayYear}</span>`;
                    if (!isPlaceholder && map.provider) {
                        html += `<span class="c1-entry-provider">${this.escapeHtml(map.provider.join(', '))}</span>`;
                    }
                    html += '</div>';

                    if (isPlaceholder) {
                        html += '<span class="c1-placeholder-badge">To Be Added</span>';
                    } else if (isIncomplete) {
                        html += '<span class="c1-incomplete-badge">Incomplete</span>';
                    }

                    if (!isPlaceholder) {
                        html += `<button class="btn btn--icon btn--xs visibility-btn" data-map-id="${map.id}" title="${isLoaded ? 'Hide' : 'Show'}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                        </button>`;
                        html += `<button class="c1-load-btn load-btn" data-map-id="${map.id}" title="${isLoaded ? 'Unload' : 'Load'}">${this.getLoadButtonIcon(isLoaded)}</button>`;
                        html += `<button class="btn btn--icon btn--xs copy-url-btn" data-map-id="${map.id}" title="Copy shareable URL">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                        </button>`;
                        html += `<button class="btn btn--icon btn--xs download-fgb-btn" data-map-id="${map.id}" title="Download FGB">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                        </button>`;
                        html += `<div class="overflow-menu">
                            <button class="overflow-menu__trigger" title="More actions"></button>
                            <div class="overflow-menu__dropdown">
                                <button class="overflow-menu__item visibility-btn" data-map-id="${map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                    Toggle visibility
                                </button>
                                <button class="overflow-menu__item copy-url-btn" data-map-id="${map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                                    Copy URL
                                </button>
                                <button class="overflow-menu__item download-fgb-btn" data-map-id="${map.id}">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                    Download FGB
                                </button>
                                ${this.renderOsniOverflowItems(map)}
                            </div>
                        </div>`;
                    }

                    html += '</div></div>';
                }
            });
        });

        // Fill empty cells
        for (let rowIdx = 2; rowIdx <= totalRows + 1; rowIdx++) {
            section.columns.forEach((col, colIdx) => {
                const gridCol = colIdx + 1;

                // Check if any item covers this row
                const covered = col.items.some(item => {
                    const rows = item.rows || [];
                    const start = Math.min(...rows);
                    const end = Math.max(...rows) + 1;
                    return start <= rowIdx && rowIdx < end;
                });

                if (!covered) {
                    html += `<div class="c1-grid-cell c1-grid-cell--empty" style="grid-column: ${gridCol}; grid-row: ${rowIdx};"></div>`;
                }
            });
        }

        html += '</div>'; // .c1-explicit-grid

        return html;
    }

    /**
     * Align map entries chronologically across stacked columns.
     * This is now a no-op since grid-based rendering handles alignment.
     * Kept for backward compatibility.
     */
    /** @param {HtmlElementRoot} _card */
    alignChronologicalColumns(_card) {
        // No longer needed - grid-based rendering handles alignment
    }

    /** @param {HtmlElementRoot} card @param {ClassMapEntry[]} nonPlaceholderMaps */
    addC1CardEventListeners(card, nonPlaceholderMaps) {
        card.addEventListener('click', (e) => {
            const btn = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('button'));
            if (!btn) return;

            // Handle overflow menu trigger
            if (btn.classList.contains('overflow-menu__trigger')) {
                e.stopPropagation();
                // A menu's trigger is inside the menu, with its dropdown.
                const menu = /** @type {ViewElement} */ (btn.closest('.overflow-menu'));
                const dropdown = /** @type {ViewElement | null} */ (menu.querySelector('.overflow-menu__dropdown'));
                // Close all other open menus first
                /** @type {HtmlRoot} */ (document).querySelectorAll('.overflow-menu--open').forEach(m => {
                    if (m !== menu) m.classList.remove('overflow-menu--open');
                });
                // Toggle this menu
                const wasOpen = menu.classList.contains('overflow-menu--open');
                menu.classList.toggle('overflow-menu--open');

                // If opening, position the dropdown using fixed coordinates
                if (!wasOpen && dropdown) {
                    const rect = btn.getBoundingClientRect();
                    dropdown.style.top = `${rect.bottom + 2}px`;
                    dropdown.style.right = `${window.innerWidth - rect.right}px`;
                    // Force repaint to ensure dropdown appears immediately
                    dropdown.offsetHeight;
                }
                return;
            }

            const mapId = btn.dataset['mapId'];
            if (!mapId) return;

            // Handle variants toggle button
            if (btn.classList.contains('variants-toggle')) {
                e.stopPropagation();
                this.toggleVariants(mapId, card);
                return;
            }

            if (btn.classList.contains('load-btn')) {
                e.stopPropagation();
                // Support old .class-member, new .c1-grid-entry, and variant items
                const memberEl = btn.closest('.class-member, .c1-grid-entry, .variant-item');
                const isLoaded = memberEl?.classList.contains('class-member--loaded') ||
                    memberEl?.classList.contains('c1-grid-entry--loaded') ||
                    memberEl?.classList.contains('variant-item--loaded');
                this.handleLoadToggle(mapId, Boolean(isLoaded));
            } else if (btn.classList.contains('visibility-btn')) {
                e.stopPropagation();
                btn.closest('.overflow-menu')?.classList.remove('overflow-menu--open');
                if (this.onMapToggle) this.onMapToggle(mapId);
            } else if (btn.classList.contains('copy-url-btn')) {
                e.stopPropagation();
                btn.closest('.overflow-menu')?.classList.remove('overflow-menu--open');
                this.copyMapUrl(mapId, btn);
            } else if (btn.classList.contains('download-fgb-btn')) {
                e.stopPropagation();
                btn.closest('.overflow-menu')?.classList.remove('overflow-menu--open');
                if (this.onDownloadFgb) this.onDownloadFgb(mapId);
            }
        });

        // Grid entry clicks — single delegated listener on the card replaces
        // one listener per .c1-grid-entry. Card-level delegation also catches
        // entries added later (e.g. when a chunked grid expands).
        card.addEventListener('click', (e) => {
            const entryEl = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('.c1-grid-entry'));
            if (!entryEl || !card.contains(entryEl)) return;
            if (/** @type {Element} */ (e.target).closest('button')) return;
            const mapId = entryEl.dataset['mapId'];
            if (!mapId || entryEl.classList.contains('c1-grid-entry--placeholder')) return;
            const isLoaded = entryEl.classList.contains('c1-grid-entry--loaded');
            if (isLoaded && this.onMapToggle) this.onMapToggle(mapId);
            else this.handleLoadToggle(mapId, false);
        });

        const slider = /** @type {HTMLInputElement | null} */ (card.querySelector('.timeline-slider'));
        const timelineContainer = /** @type {ViewElement | null} */ (card.querySelector('.class-card__timeline'));
        if (slider && timelineContainer) {
            const labels = card.querySelectorAll('.timeline-labels span');
            /** @type {string | number | null | undefined} */
            let lastLoadedDate = null;

            // Get percentage positions from data attribute
            /** @type {number[]} */
            const percentages = JSON.parse(timelineContainer.dataset['percentages'] || '[]');

            // Find nearest percentage position
            /** @param {number} value */
            const findNearestIndex = (value) => {
                let nearestIdx = 0;
                let minDiff = Infinity;
                percentages.forEach((pct, i) => {
                    const diff = Math.abs(pct - value);
                    if (diff < minDiff) {
                        minDiff = diff;
                        nearestIdx = i;
                    }
                });
                return nearestIdx;
            };

            // During drag: highlight nearest label
            slider.addEventListener('input', () => {
                const nearestIdx = findNearestIndex(parseFloat(slider.value));
                labels.forEach((l, i) => l.classList.toggle('active', i === nearestIdx));
            });

            // On release: snap to exact percentage position and load maps
            slider.addEventListener('change', () => {
                const nearestIdx = findNearestIndex(parseFloat(slider.value));
                // Snap slider to exact label position
                slider.value = String(percentages[nearestIdx]);
                labels.forEach((l, i) => l.classList.toggle('active', i === nearestIdx));

                const selectedMap = nonPlaceholderMaps[nearestIdx];
                if (!selectedMap) return;

                const selectedDate = selectedMap.map.date;
                if (selectedDate === lastLoadedDate) return;

                const mapsToLoad = nonPlaceholderMaps.filter(m => m.map.date === selectedDate);
                const mapsToHide = nonPlaceholderMaps.filter(m => m.map.date !== selectedDate);
                mapsToHide.forEach(m => { if (this.onHideMap) this.onHideMap(m.map.id); });

                // Sort maps: wards before deas (for LGEA C1 card)
                mapsToLoad.sort((a, b) => {
                    const aIsWard = a.classId === 'ni-wards' ? 0 : 1;
                    const bIsWard = b.classId === 'ni-wards' ? 0 : 1;
                    return aIsWard - bIsWard;
                });
                mapsToLoad.forEach(m => { if (this.onMapLoad) this.onMapLoad(m.map.id); });
                lastLoadedDate = selectedDate;
            });

            // Timeline label clicks — delegated to the labels container, one listener
            // for any number of labels (replaces one-per-label attachment).
            if (labels.length && /** @type {import("./ui-controller-types.js").ViewElement} */ (labels[0]).parentNode) {
                const labelsContainer = /** @type {import("./ui-controller-types.js").ViewElement} */ (labels[0]).parentNode;
                labelsContainer.addEventListener('click', (e) => {
                    const label = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('span[data-pct]'));
                    if (!label || !labelsContainer.contains(label)) return;
                    const pct = parseFloat(/** @type {string} */ (label.dataset['pct']));
                    if (!Number.isFinite(pct)) return;
                    slider.value = String(pct);
                    slider.dispatchEvent(new Event('change'));
                });
            }
        }

        // Track section header sticky behavior for explicit grids
        this.initSectionHeaderScrollTracking(card);
    }

    /**
     * Initialize scroll tracking for section headers in explicit grids.
     * Section headers stick below column headers but should scroll away
     * when their section's content has scrolled past.
     */
    /** @param {HtmlElementRoot} card */
    initSectionHeaderScrollTracking(card) {
        const grids = card.querySelectorAll('.c1-explicit-grid');
        if (grids.length === 0) return;

        grids.forEach(grid => {
            // Find the scrollable container - must be the pane content, not the card
            // Priority: .pane-tab-content > .pane__content > .sidebar__content
            const scrollContainer = grid.closest('.pane-tab-content') ||
                grid.closest('.pane__content') ||
                /** @type {HtmlRoot} */ (document).querySelector('.pane-tab-content') ||
                /** @type {HtmlRoot} */ (document).querySelector('.pane__content') ||
                grid.closest('.sidebar__content');
            if (!scrollContainer) return;

            const sectionHeaders = grid.querySelectorAll('.c1-grid-section-header');
            if (sectionHeaders.length === 0) return;

            // Build section info: for each header, find the last row of its section
            // Group headers by column first to correctly calculate section boundaries
            /** @type {Map<number, Element[]>} */
            const headersByColumn = new Map();
            sectionHeaders.forEach(header => {
                const style = header.getAttribute('style') || '';
                const colMatch = style.match(/grid-column:\s*(\d+)/);
                const col = colMatch ? parseInt(/** @type {string} */ (colMatch[1])) : 1;
                if (!headersByColumn.has(col)) {
                    headersByColumn.set(col, []);
                }
                /** @type {Element[]} */ (headersByColumn.get(col)).push(header);
            });

            // Sort headers within each column by row number
            headersByColumn.forEach((headers) => {
                headers.sort((a, b) => {
                    const aStyle = a.getAttribute('style') || '';
                    const bStyle = b.getAttribute('style') || '';
                    const aRow = parseInt(aStyle.match(/grid-row:\s*(\d+)/)?.[1] || '0');
                    const bRow = parseInt(bStyle.match(/grid-row:\s*(\d+)/)?.[1] || '0');
                    return aRow - bRow;
                });
            });

            /** @type {Array<{ header: Element, startRow: number, endRow: number, col: number, lastItem?: Element | null }>} */
            const sectionInfo = [];
            sectionHeaders.forEach(header => {
                const style = header.getAttribute('style') || '';
                const rowMatch = style.match(/grid-row:\s*(\d+)/);
                const startRow = rowMatch ? parseInt(/** @type {string} */ (rowMatch[1])) : 1;
                const colMatch = style.match(/grid-column:\s*(\d+)/);
                const col = colMatch ? parseInt(/** @type {string} */ (colMatch[1])) : 1;

                // Find the next section header in THE SAME COLUMN
                const headersInCol = headersByColumn.get(col) || [];
                const headerIdx = headersInCol.indexOf(header);

                let endRow;
                if (headerIdx >= 0 && headerIdx < headersInCol.length - 1) {
                    // Next header in same column determines end
                    const nextHeader = /** @type {Element} */ (headersInCol[headerIdx + 1]);
                    const nextStyle = nextHeader.getAttribute('style') || '';
                    const nextMatch = nextStyle.match(/grid-row:\s*(\d+)/);
                    endRow = nextMatch ? parseInt(/** @type {string} */ (nextMatch[1])) : startRow;
                } else {
                    // Last section in column - find max row from all items in this column
                    const cells = grid.querySelectorAll('.c1-grid-cell, .c1-grid-annotation');
                    let maxRow = startRow;
                    cells.forEach(cell => {
                        const cellStyle = cell.getAttribute('style') || '';
                        const cellColMatch = cellStyle.match(/grid-column:\s*(\d+)/);
                        const cellCol = cellColMatch ? parseInt(/** @type {string} */ (cellColMatch[1])) : 1;
                        if (cellCol === col) {
                            const cellRowMatch = cellStyle.match(/grid-row:\s*(\d+)(?:\s*\/\s*(\d+))?/);
                            if (cellRowMatch) {
                                const rowEnd = cellRowMatch[2] ? parseInt(cellRowMatch[2]) : parseInt(/** @type {string} */ (cellRowMatch[1])) + 1;
                                maxRow = Math.max(maxRow, rowEnd);
                            }
                        }
                    });
                    endRow = maxRow;
                }

                sectionInfo.push({ header, startRow, endRow, col });
            });

            // Dynamic sticky threshold: headers stick at CSS 'top: 96px' relative to their
            // scrolling container's content area. The container's top + paddingTop only
            // changes on resize, so cache and refresh on resize instead of every scroll frame.
            let stickyThresholdCache = 0;
            const refreshStickyThreshold = () => {
                const containerRect = scrollContainer.getBoundingClientRect();
                const containerStyle = getComputedStyle(scrollContainer);
                const paddingTop = parseFloat(containerStyle.paddingTop) || 0;
                stickyThresholdCache = containerRect.top + paddingTop + 96;
            };
            refreshStickyThreshold();
            window.addEventListener('resize', refreshStickyThreshold, { passive: true });
            const getStickyThreshold = () => stickyThresholdCache;

            // Precompute each section's bottommost item once. The grid is static after
            // render, so lastItem can be cached — turns the scroll handler from
            // O(sections × items) into O(sections).
            const allItemsOnce = Array.from(grid.querySelectorAll('.c1-grid-cell, .c1-grid-annotation'))
                .map(item => {
                    const s = item.getAttribute('style') || '';
                    const colM = s.match(/grid-column:\s*(\d+)/);
                    const rowM = s.match(/grid-row:\s*(\d+)(?:\s*\/\s*(\d+))?/);
                    const col = colM ? parseInt(/** @type {string} */ (colM[1])) : 0;
                    const rowStart = rowM ? parseInt(/** @type {string} */ (rowM[1])) : 0;
                    const rowEnd = rowM && rowM[2] ? parseInt(rowM[2]) : rowStart + 1;
                    return { item, col, rowStart, rowEnd };
                });
            sectionInfo.forEach(sec => {
                let lastItem = null;
                let lastItemRowEnd = 0;
                for (const it of allItemsOnce) {
                    if (it.col !== sec.col) continue;
                    if (it.rowStart >= sec.startRow && it.rowStart < sec.endRow && it.rowEnd > lastItemRowEnd) {
                        lastItemRowEnd = it.rowEnd;
                        lastItem = it.item;
                    }
                }
                sec.lastItem = lastItem;
            });

            const updateStickyState = () => {
                // For each section header, find the bottom of the LAST item in that section
                // The header should stick until that last item scrolls above the sticky threshold

                sectionInfo.forEach(({ header, lastItem }) => {
                    // Calculate if the section has scrolled past
                    let shouldScrollAway = false;

                    if (lastItem) {
                        // Get the last item's bottom position relative to the viewport
                        const itemRect = lastItem.getBoundingClientRect();
                        // Get the header's height to account for it
                        const headerRect = header.getBoundingClientRect();
                        const headerHeight = headerRect.height;

                        // V8.61 Refined Guard: Distinguish between "not yet rendered" and "scrolled away"
                        // Zero dimensions can occur in two cases:
                        // 1. Initial load before layout is complete (should NOT mark as scrolled-past)
                        // 2. Deep scroll where element is far above viewport (SHOULD mark as scrolled-past)
                        if (itemRect.bottom === 0 && itemRect.top === 0) {
                            // If we're at the very top of the container, it's likely initial load
                            if (scrollContainer.scrollTop === 0) {
                                return; // Don't modify class if layout not yet stable
                            }
                            // Otherwise, we've scrolled significantly - zeros mean item is far above
                            // and should be treated as scrolled past
                            shouldScrollAway = true;
                        } else {
                            // Normal case: compare positions
                            // The header should scroll away when the last item's bottom 
                            // is above the point where the header would stick (sticky threshold + header height)
                            // This ensures the header stays until its section content is truly gone
                            const scrollAwayPoint = getStickyThreshold() + headerHeight;
                            shouldScrollAway = itemRect.bottom < scrollAwayPoint;
                        }
                    }

                    header.classList.toggle('c1-grid-section-header--scrolled-past', shouldScrollAway);
                });

                // V8.65: Second pass - hide earlier headers when overlapping at sticky position
                // If multiple headers in the same column are at nearly the same top position,
                // they are overlapping at the sticky spot. Hide all but the last (lowest row) one.
                // IMPORTANT: Only check for collisions when headers are actually stuck at the 
                // sticky threshold (96px), not when they're in their natural grid positions.
                headersByColumn.forEach((headersInCol) => {
                    // First, clear collision-hidden from all headers in this column
                    headersInCol.forEach(h => h.classList.remove('c1-grid-section-header--collision-hidden'));

                    // Get positions of all visible (not scrolled-past) headers in this column
                    const visibleHeaders = headersInCol.filter(h =>
                        !h.classList.contains('c1-grid-section-header--scrolled-past')
                    );

                    if (visibleHeaders.length < 2) return; // No overlap possible

                    // Get positions with row info for sorting
                    const headerPositions = visibleHeaders.map(h => {
                        const info = sectionInfo.find(s => s.header === h);
                        return {
                            header: h,
                            top: h.getBoundingClientRect().top,
                            startRow: info?.startRow || 0,
                            text: /** @type {string} */ (h.textContent).trim().substring(0, 25)
                        };
                    });

                    // Only check for collisions if at least one header is stuck at the sticky position
                    // A header is "stuck" if its top is within 15px of the sticky threshold (96px)
                    const stickyThreshold = getStickyThreshold();
                    const hasStuckHeader = headerPositions.some(h =>
                        Math.abs(h.top - stickyThreshold) < 15
                    );
                    if (!hasStuckHeader) return; // No header is stuck, no collision possible

                    // Sort by row order (earlier rows first)
                    headerPositions.sort((a, b) => a.startRow - b.startRow);

                    // Find headers that are at nearly the same position as a later header
                    for (let i = 0; i < headerPositions.length - 1; i++) {
                        for (let j = i + 1; j < headerPositions.length; j++) {
                            const diff = Math.abs(/** @type {(typeof headerPositions)[number]} */ (headerPositions[i]).top - /** @type {(typeof headerPositions)[number]} */ (headerPositions[j]).top);
                            // If within 10px of each other, they're overlapping
                            if (diff < 10) {
                                // Hide the earlier one (lower row number) using collision-hidden class
                                /** @type {(typeof headerPositions)[number]} */ (headerPositions[i]).header.classList.add('c1-grid-section-header--collision-hidden');
                                break; // This header is now hidden, check next
                            }
                        }
                    }
                });
            };


            // Debounced scroll handler
            let ticking = false;
            scrollContainer.addEventListener('scroll', () => {
                if (!ticking) {
                    requestAnimationFrame(() => {
                        updateStickyState();
                        ticking = false;
                    });
                    ticking = true;
                }
            });

            // Initial state
            updateStickyState();
        });
    }

    /** @param {C1Record} c1 */
    getC1ClassIds(c1) {
        /** @type {string[]} */
        const ids = [];
        if (c1.c2s) ids.push(...c1.c2s);
        if (c1.rows) c1.rows.forEach(r => { if (r.left) ids.push(r.left); if (r.right) ids.push(r.right); });
        if (c1.sections) c1.sections.forEach(s => {
            if (s.classId) ids.push(s.classId);
            if (s.left) ids.push(s.left);
            if (s.center) ids.push(s.center);
            if (s.right) ids.push(s.right);
            // Handle stacked-columns with columns array
            if (s.columns) s.columns.forEach(col => {
                if (col.classId) ids.push(col.classId);
                if (col.stack) ids.push(...col.stack);
            });
        });
        return [...new Set(ids)];
    }

    // ============================================
    // PHASE 6: Helper Methods
    // ============================================

    /**
     * Returns the list of source-format downloads for a map, drawing from
     * either the legacy `osniDownloads` field or the newer `sourceDownloads`
     * field. Both have the same shape: [{ label, file }].
     */
    /** @param {Partial<MapRecord>} map @returns {SourceDownload[]} */
    getSourceDownloads(map) {
        if (Array.isArray(map.sourceDownloads) && map.sourceDownloads.length) return map.sourceDownloads;
        if (Array.isArray(map['osniDownloads']) && map['osniDownloads'].length) return map['osniDownloads'];
        return [];
    }

    /**
     * Open a download dropdown and pin it inside the viewport.
     *
     * The dropdown is normally `position: absolute` inside the button group,
     * anchored `top:100% right:0`. Near the right/bottom edge — or when the
     * button sits low in the scrollable catalogue pane — that put the menu
     * partly off-screen or clipped by an ancestor's overflow. We portal it to
     * <body> and switch it to `position: fixed` with clamped coordinates
     * computed from the button's rect. Portalling is what escapes both the
     * pane's overflow clipping AND the `.map-card:hover { transform }` rule,
     * which would otherwise make the card the containing block for a fixed
     * child and throw off the viewport maths.
     */
    /** @param {DownloadDropdown} dropdown @param {HTMLElement} anchorEl */
    openDownloadDropdown(dropdown, anchorEl) {
        if (!dropdown) return;
        this.closeDownloadDropdown(dropdown, { keepOpen: true }); // clear any stale handlers/portal state first

        // Remember where it lived so we can put it back — the toggle handler
        // re-queries the dropdown from its original container on the next click.
        if (!dropdown._ddHome) {
            dropdown._ddHome = { parent: dropdown.parentNode, next: dropdown.nextSibling };
        }
        document.body.appendChild(dropdown);
        dropdown.style.zIndex = '10000';
        dropdown.classList.remove('hidden');
        this.positionDropdownInViewport(dropdown, anchorEl);

        // Close on outside click, scroll, or resize so a fixed-position menu
        // can't drift away from its button. Cleaned up in closeDownloadDropdown.
        /** @param {Event} [e] */
        const close = (e) => {
            if (e && e.type === 'click' && (dropdown.contains(/** @type {Node | null} */ (e.target)) || anchorEl?.contains?.(/** @type {Node | null} */ (e.target)))) return;
            this.closeDownloadDropdown(dropdown);
        };
        dropdown._ddCloseHandler = close;
        // Defer so the opening click doesn't immediately trigger the outside-click close.
        setTimeout(() => {
            document.addEventListener('click', close, true);
            window.addEventListener('scroll', close, true);
            window.addEventListener('resize', close, true);
        }, 0);
    }

    /** @param {DownloadDropdown} dropdown @param {{ keepOpen?: boolean }} [options] */
    closeDownloadDropdown(dropdown, { keepOpen = false } = {}) {
        if (!dropdown) return;
        if (dropdown._ddCloseHandler) {
            document.removeEventListener('click', dropdown._ddCloseHandler, true);
            window.removeEventListener('scroll', dropdown._ddCloseHandler, true);
            window.removeEventListener('resize', dropdown._ddCloseHandler, true);
            dropdown._ddCloseHandler = null;
        }
        if (keepOpen) return;
        dropdown.classList.add('hidden');
        // Restore the CSS-driven absolute positioning.
        dropdown.style.position = '';
        dropdown.style.top = '';
        dropdown.style.left = '';
        dropdown.style.right = '';
        dropdown.style.bottom = '';
        dropdown.style.margin = '';
        dropdown.style.maxHeight = '';
        dropdown.style.overflowY = '';
        dropdown.style.zIndex = '';
        // Return it to its original spot in the card so the next toggle finds it.
        const home = dropdown._ddHome;
        dropdown._ddHome = null;
        if (home?.parent?.isConnected) {
            home.parent.insertBefore(dropdown, home.next && home.next.parentNode === home.parent ? home.next : null);
        } else if (dropdown.parentNode === document.body) {
            dropdown.remove();
        }
    }

    /**
     * Toggle a download dropdown, positioning it within the viewport when it
     * opens. Returns the resulting open state.
     */
    /** @param {DownloadDropdown} dropdown @param {HTMLElement} anchorEl */
    toggleDownloadDropdown(dropdown, anchorEl) {
        if (!dropdown) return false;
        if (dropdown.classList.contains('hidden')) {
            this.openDownloadDropdown(dropdown, anchorEl);
            return true;
        }
        this.closeDownloadDropdown(dropdown);
        return false;
    }

    /** @param {HtmlElementRoot} dropdown @param {HTMLElement} anchorEl */
    positionDropdownInViewport(dropdown, anchorEl) {
        const anchor = anchorEl?.getBoundingClientRect?.();
        if (!anchor) return;
        const margin = 8;   // keep this far from every viewport edge
        const gap = 4;      // space between button and menu
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        // Switch to fixed positioning so ancestor overflow can't clip it, then
        // measure at natural size.
        dropdown.style.position = 'fixed';
        dropdown.style.margin = '0';
        dropdown.style.top = '0px';
        dropdown.style.left = '0px';
        dropdown.style.right = 'auto';
        dropdown.style.bottom = 'auto';
        dropdown.style.maxHeight = '';
        dropdown.style.overflowY = '';

        let { width, height } = dropdown.getBoundingClientRect();

        // If taller than the available height, cap it and let it scroll.
        const maxH = vh - margin * 2;
        if (height > maxH) {
            dropdown.style.maxHeight = `${maxH}px`;
            dropdown.style.overflowY = 'auto';
            height = maxH;
        }

        // Vertical: below the button, flipping above if it would overflow the bottom.
        let top = anchor.bottom + gap;
        if (top + height + margin > vh && anchor.top - gap - height >= margin) {
            top = anchor.top - gap - height;
        }
        top = Math.min(Math.max(top, margin), Math.max(margin, vh - height - margin));

        // Horizontal: right-align to the button, then clamp within the viewport.
        let left = anchor.right - width;
        if (left + width + margin > vw) left = vw - width - margin;
        if (left < margin) left = margin;

        dropdown.style.top = `${Math.round(top)}px`;
        dropdown.style.left = `${Math.round(left)}px`;
    }

    /**
     * Returns a heading label for the source-format downloads dropdown
     * section. Uses the map's primary provider where possible.
     */
    /** @param {MapRecord} map */
    getSourceDownloadsHeading(map) {
        const provider = Array.isArray(map.provider) ? map.provider[0] : map.provider;
        /** @type {Record<string, string>} */
        const pretty = {
            'OSNI': 'OSNI Open Data',
            'OSI': 'Tailte Éireann (OSI)',
            'OSi': 'Tailte Éireann (OSI)',
            'Tailte Éireann': 'Tailte Éireann',
            'Tailte Eireann': 'Tailte Éireann',
            'NISRA': 'NISRA',
            'CSO': 'CSO',
            'DAERA': 'DAERA',
            'NIEA': 'NIEA',
            'Translink': 'Translink',
            'Department for Communities': 'Department for Communities',
            'Eurostat': 'Eurostat',
            'Northern Ireland Office': 'Northern Ireland Office',
            'Electoral Commission': 'Electoral Commission',
            'Parlconst.org': 'parlconst.org',
        };
        if (provider && typeof provider === 'string') {
            return `${pretty[provider] || provider} downloads`;
        }
        return 'Source data downloads';
    }

    /**
     * Generate overflow menu items for source-format downloads.
     * Reads from sourceDownloads (preferred) or legacy osniDownloads.
     * @param {object} map - Map entry from maps.json
     * @returns {string} HTML for download menu items (empty if none)
     */
    renderOsniOverflowItems(map) {
        const downloads = this.getSourceDownloads(map);
        if (downloads.length === 0) return '';
        const downloadSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
        return downloads.map(dl =>
            `<a href="${dl.file}" class="overflow-menu__item overflow-menu__item--osni" download>${downloadSvg} ${this.escapeHtml(dl.label)}</a>`
        ).join('');
    }

    /** @param {boolean} isVisible */
    getVisibilityButtonIcon(isVisible) {
        return `
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                ${isVisible
                ? '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'
                : '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><line x1="1" y1="1" x2="23" y2="23"/>'
            }
            </svg>
        `;
    }

    /** @param {MapRecord} map @param {{ isLoaded?: boolean, isVisible?: boolean | undefined, buttonSize?: string, wrapperClass?: string }} [options] */
    renderMapActionStrip(map, options = {}) {
        const isLoaded = !!options.isLoaded;
        const isVisible = options.isVisible !== undefined ? !!options.isVisible : isLoaded;
        const size = options.buttonSize || 'sm';
        const wrapperClass = options.wrapperClass || 'map-card__actions';
        const sourceDownloads = this.getSourceDownloads(map);
        const hasDownload = !!(map.downloads?.fgb || map.files?.fgb || map.files?.geojson || sourceDownloads.length);
        const hasVariants = !!(map.variants && map.variants.length > 0);

        return `
            <div class="${wrapperClass}">
                <button class="btn btn--icon btn--${size} visibility-btn" data-map-id="${map.id}" title="${isVisible ? 'Hide' : 'Show'}">
                    ${this.getVisibilityButtonIcon(isVisible)}
                </button>
                <button class="btn btn--icon btn--${size} load-btn" data-map-id="${map.id}" title="${isLoaded ? 'Unload' : 'Load'}">
                    ${this.getLoadButtonIcon(isLoaded)}
                </button>
                <button class="btn btn--icon btn--${size} copy-url-btn" data-map-id="${map.id}" title="Copy shareable URL">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
                        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
                    </svg>
                </button>
                ${hasDownload ? `
                    <div class="download-btn-group">
                        <button class="btn btn--icon btn--${size} download-btn" data-map-id="${map.id}" title="Download">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                <polyline points="7 10 12 15 17 10"/>
                                <line x1="12" y1="15" x2="12" y2="3"/>
                            </svg>
                        </button>
                        <div class="download-dropdown hidden">
                            ${(map.downloads?.fgb || map.files?.fgb) ? `<a href="${map.downloads?.fgb || map.files?.fgb}" class="download-dropdown__item" download>FlatGeobuf (.fgb)</a>` : ''}
                            ${map.files?.geojson ? `<a href="${map.files.geojson}" class="download-dropdown__item" download>GeoJSON</a>` : ''}
                            ${sourceDownloads.length > 0 ? `
                                <div class="download-dropdown__divider"></div>
                                <div class="download-dropdown__heading">${this.escapeHtml(this.getSourceDownloadsHeading(map))}</div>
                                ${sourceDownloads.map(dl => `<a href="${dl.file}" class="download-dropdown__item download-dropdown__item--osni" download>${this.escapeHtml(dl.label)}</a>`).join('')}
                            ` : ''}
                        </div>
                    </div>
                ` : '<div class="download-btn-group--placeholder"></div>'}
                ${hasVariants ? `
                    <button class="btn btn--icon btn--${size} variants-btn" data-map-id="${map.id}" title="${/** @type {MapVariantView[]} */ (map.variants).length} variants">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M6 9l6 6 6-6"/>
                        </svg>
                    </button>
                ` : '<div class="btn--placeholder"></div>'}
            </div>
        `;
    }

    /** @param {HtmlElementRoot} container @param {MapRecord} map @param {{ activeClassTarget?: HTMLElement | null, variantsHost?: HtmlElementRoot }} [options] */
    bindMapActionStrip(container, map, options = {}) {
        if (!container || !map) return;
        const activeClassTarget = options.activeClassTarget || null;

        const syncState = () => {
            const loadedNow = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(map.id) : false;
            const visibleNow = this.onCheckMapVisible ? !!this.onCheckMapVisible(map.id) : loadedNow;
            if (activeClassTarget) {
                activeClassTarget.classList.toggle('map-card--active', loadedNow);
            }
            const loadBtn = /** @type {ViewElement | null} */ (container.querySelector('.load-btn'));
            if (loadBtn) {
                loadBtn.innerHTML = this.getLoadButtonIcon(loadedNow);
                loadBtn.title = loadedNow ? 'Unload' : 'Load';
            }
            const visibilityBtn = /** @type {ViewElement | null} */ (container.querySelector('.visibility-btn'));
            if (visibilityBtn) {
                visibilityBtn.innerHTML = this.getVisibilityButtonIcon(visibleNow);
                visibilityBtn.title = visibleNow ? 'Hide' : 'Show';
            }
        };

        container.querySelector('.visibility-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const currentlyLoaded = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(map.id) : false;
            if (currentlyLoaded && this.onHideMap) {
                this.onHideMap(map.id);
            } else if (this.onMapToggle) {
                this.onMapToggle(map.id);
            }
            syncState();
        });

        container.querySelector('.load-btn')?.addEventListener('click', async (e) => {
            e.stopPropagation();
            // The listener is the strip's load button's.
            const btn = /** @type {ViewButton | null} */ (e.currentTarget);
            if (btn?.dataset?.['busy'] === '1') return;
            if (btn) {
                btn.dataset['busy'] = '1';
                btn.disabled = true;
            }
            const currentlyLoaded = this.onCheckMapLoaded ? !!this.onCheckMapLoaded(map.id) : false;
            try {
                if (currentlyLoaded && this.onMapUnload) {
                    await this.onMapUnload(map.id);
                } else if (!currentlyLoaded && this.onMapLoad) {
                    await this.onMapLoad(map.id);
                }
            } finally {
                syncState();
                if (btn) {
                    btn.disabled = false;
                    btn.dataset['busy'] = '0';
                }
            }
        });

        container.querySelector('.copy-url-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.copyMapUrl(map.id, /** @type {HTMLElement | null} */ (e.currentTarget));
        });

        // Capture the dropdown reference once: while open it is portalled to
        // <body>, so re-querying it from `container` on the next click would
        // miss it. The node itself persists across the move.
        const downloadDropdown = container.querySelector('.download-dropdown');
        container.querySelector('.download-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (downloadDropdown) {
                this.toggleDownloadDropdown(downloadDropdown, /** @type {HTMLElement} */ (e.currentTarget));
            }
        });

        container.querySelector('.variants-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const host = options.variantsHost || activeClassTarget || container;
            this.toggleVariantsPanel(map, host);
        });

        syncState();
    }

    /** @param {unknown} dateStr @returns {number | null} */
    parseDateToTimestamp(dateStr) {
        if (!dateStr) return null;
        if (typeof dateStr === 'number') return new Date(dateStr, 0, 1).getTime();
        const str = String(dateStr);
        if (/^\d{4}$/.test(str)) return new Date(parseInt(str), 0, 1).getTime();
        if (/^\d{4}-\d{2}$/.test(str)) {
            const [y, m] = /** @type {[number, number]} */ (str.split('-').map(Number));
            return new Date(y, m - 1, 1).getTime();
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
            const [y, m, d] = /** @type {[number, number, number]} */ (str.split('-').map(Number));
            return new Date(y, m - 1, d).getTime();
        }
        return null;
    }

    /** @param {unknown} dateStr @param {{ id?: string, name?: string, dateEffective?: string } | null} [map] */
    formatMapDate(dateStr, map = null) {
        if (!dateStr) return '';
        const str = String(dateStr);
        if (/^\d{4}$/.test(str)) return str;
        // 1 January standing for a year ("1977-01-01" for the 1977 DEDs) reads as the year,
        // unless the map says the day ("1 Jan 1919" in its name, or in force from that day).
        if (map && /^\d{4}-01-01$/.test(str) && map.dateEffective !== str
            && !/\b1 Jan(uary)?\b|-01-01\b/i.test(`${map.id || ''} ${map.name || ''}`)) return str.slice(0, 4);
        if (/^\d{4}-\d{2}(-\d{2})?$/.test(str)) {
            return `<span class="date-mono">${formatDisplayDate(str)}</span>`;
        }
        return str;
    }

    /** @param {unknown} dateStr */
    getYear(dateStr) {
        if (!dateStr) return null;
        const str = String(dateStr);
        const match = str.match(/^(\d{4})/);
        return match ? match[1] : null;
    }

    // ============================================
    // Map Cards and Feature Info
    // ============================================

    /** @param {MapRecord} map @param {MapListOptions} [options] */
    createMapCard(map, options = {}) {
        const card = document.createElement('div');
        const isLoaded = this.isMapLoadedState(map.id, options);
        const isVisible = options.visibleIds?.includes(map.id);
        card.className = `map-card${isLoaded ? ' map-card--active' : ''}`;
        card.dataset['mapId'] = map.id;

        const color = map.style?.color || MAP_COLOURS.layer;
        const providers = (map.provider || []).join(', ');
        const dateStr = this.formatMapDate(map.date, map);
        // Note field if present
        const noteHtml = map.note ? `<div class="map-card__note">${this.escapeHtml(map.note)}</div>` : '';

        card.innerHTML = `
            ${this.renderThumbnailZone(this.getThumbnailId(map), 'map-card__thumbnail', '40px')}
            <div class="map-card__color" style="background-color: ${color}"></div>
            <div class="map-card__info">
                <a href="#" class="map-card__name map-card__name-link" data-detail-map-id="${map.id}">${this.escapeHtml(map.name)}</a>
                <div class="map-card__meta">${this.escapeHtml(providers)}${dateStr ? ` · <em>${dateStr}</em>` : ''}</div>
                ${noteHtml}
            </div>
            ${this.renderMapActionStrip(map, {
                isLoaded,
                isVisible,
                buttonSize: 'sm',
                wrapperClass: 'map-card__actions'
            })}
        `;

        this.bindMapActionStrip(card, map, { activeClassTarget: card, variantsHost: card });

        // Row click toggles map
        card.addEventListener('click', () => {
            if (this.onMapToggle) this.onMapToggle(map.id);
        });

        return card;
    }

    /** @param {string} mapId @param {HTMLElement | null | undefined} buttonEl */
    copyMapUrl(mapId, buttonEl) {
        const url = new URL(window.location.href);
        const params = new URLSearchParams(url.hash.replace(/^#/, ''));
        const layerIds = (params.get('layers') || '')
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean);

        if (!layerIds.includes(mapId)) layerIds.push(mapId);

        params.set('layers', layerIds.join(','));
        url.hash = params.toString();

        navigator.clipboard.writeText(url.toString()).then(() => {
            // Show feedback
            const originalTitle = buttonEl?.getAttribute('title');
            if (buttonEl) {
                buttonEl.setAttribute('title', 'Copied!');
                setTimeout(() => {
                    buttonEl.setAttribute('title', originalTitle || 'Copy shareable URL');
                }, 1500);
            }
            this.announce('URL copied to clipboard');
        }).catch(err => {
            console.error('[UIController] Failed to copy URL:', err);
        });
    }

    /** @param {MapRecord} map @param {HtmlElementRoot} cardEl */
    toggleVariantsPanel(map, cardEl) {
        const existingPanel = cardEl.querySelector('.variants-panel');
        if (existingPanel) {
            existingPanel.remove();
            cardEl.querySelector('.variants-btn')?.classList.remove('variants-btn--active');
            return;
        }

        if (!map.variants || map.variants.length === 0) return;

        const panel = document.createElement('div');
        panel.className = 'variants-panel';
        panel.innerHTML = `
            ${map.variants.map(v => `
                <div class="variants-panel__item" data-variant-id="${v.id}">
                    <div class="variant-info">
                        <span class="variant-label">${this.escapeHtml(v.label || v.id)}</span>
                        ${v.description ? `<span class="variant-desc">${this.escapeHtml(v.description)}</span>` : ''}
                    </div>
                    <div class="variant-actions">
                        <button class="btn--variant-load" data-variant-id="${v.id}" title="Load ${v.label || v.id}">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                <polyline points="17 8 12 3 7 8"/>
                                <line x1="12" y1="3" x2="12" y2="15"/>
                            </svg>
                            Load
                        </button>
                    </div>
                </div>
            `).join('')
            }
        `;

        /** @type {NodeListOf<ViewButton>} */ (panel.querySelectorAll('.btn--variant-load')).forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const variantId = /** @type {string} */ (btn.dataset['variantId']);
                if (this.onMapLoad) this.onMapLoad(variantId);
                btn.textContent = 'Loading...';
                btn.disabled = true;
            });
        });

        cardEl.appendChild(panel);
        cardEl.querySelector('.variants-btn')?.classList.add('variants-btn--active');
    }

    // ============================================
    // Authors Filter (Step 7)
    // ============================================

    setupAuthorsFilter() {
        const toggle = document.getElementById('authorsToggle');
        const list = document.getElementById('authorsList');

        if (!toggle || !list) return;

        // Setup toggle
        toggle.addEventListener('click', () => {
            const isExpanded = toggle.getAttribute('aria-expanded') === 'true';
            toggle.setAttribute('aria-expanded', String(!isExpanded));
            list.classList.toggle('filter-section__list--collapsed', isExpanded);
        });

        // Populate authors
        this.populateAuthorsFilter();
    }

    populateAuthorsFilter() {
        const list = document.getElementById('authorsList');
        if (!list) return;

        const data = dataService.getData();
        if (!data) return;

        // Extract all unique authors/providers
        const authors = new Map(); // author -> count

        (data.maps || []).forEach(map => {
            (map.provider || []).forEach(provider => {
                const trimmed = provider.trim();
                if (trimmed) {
                    authors.set(trimmed, (authors.get(trimmed) || 0) + 1);
                }
            });
        });

        // Sort by count descending
        const sortedAuthors = Array.from(authors.entries())
            .sort((a, b) => b[1] - a[1]);

        if (sortedAuthors.length === 0) {
            list.innerHTML = '<p class="text-muted text-sm">No authors found</p>';
            return;
        }

        this.selectedAuthors = new Set();

        list.innerHTML = sortedAuthors.map(([author, count]) => `
            < label class="filter-checkbox" >
                <input type="checkbox" value="${this.escapeHtml(author)}" class="author-checkbox">
                    <span class="filter-checkbox__label">${this.escapeHtml(author)}</span>
                    <span class="filter-checkbox__count">(${count})</span>
                </label>
        `).join('');

        // Add change listeners
        list.querySelectorAll('.author-checkbox').forEach(checkbox => {
            checkbox.addEventListener('change', (e) => {
                // The author checkboxes are inputs.
                const input = /** @type {HTMLInputElement} */ (e.target);
                const author = input.value;
                if (input.checked) {
                    this.selectedAuthors.add(author);
                } else {
                    this.selectedAuthors.delete(author);
                }
                this.applyAuthorFilter();
            });
        });
    }

    applyAuthorFilter() {
        if (this.selectedAuthors.size === 0) {
            // Clear filter - show all
            if (this.onAuthorFilter) {
                this.onAuthorFilter(null);
            }
            return;
        }

        // Filter maps by selected authors
        if (this.onAuthorFilter) {
            this.onAuthorFilter(Array.from(this.selectedAuthors));
        }
    }

    clearAuthorFilter() {
        this.selectedAuthors = new Set();
        const list = document.getElementById('authorsList');
        if (list) {
            /** @type {NodeListOf<HTMLInputElement>} */ (list.querySelectorAll('.author-checkbox')).forEach(cb => {
                cb.checked = false;
            });
        }
        this.applyAuthorFilter();
    }

    /** @param {string} mapId @param {boolean} isVisible */
    updateMapCardState(mapId, isVisible) {
        const card = /** @type {ViewElement | null} */ (/** @type {HtmlRoot} */ (document).querySelector(`.map-card[data-map-id="${mapId}"]`));
        if (!card) return;
        card.classList.toggle('map-card--active', isVisible);
        const btn = /** @type {ViewElement | null} */ (card.querySelector('.toggle-layer-btn'));
        if (btn) {
            btn.title = isVisible ? 'Hide layer' : 'Show layer';
            const svg = btn.querySelector('svg');
            if (svg) {
                svg.innerHTML = isVisible
                    ? '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'
                    : '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><line x1="1" y1="1" x2="23" y2="23"/>';
            }
        }
    }

    /** @param {unknown} _categories the categories (the pills list their own) @param {string} [activeId] */
    renderCategoryPills(_categories, activeId = 'all') {
        const container = document.getElementById('categoryPills');
        const toggle = document.getElementById('categoryToggle');

        if (!container) return;
        container.innerHTML = '';

        // Count maps per group
        const data = dataService.getData();
        const groupCounts = new Map();
        const categoriesList = data?.categories || [];

        // Build a map of category ID to group name
        const categoryToGroup = new Map();
        categoriesList.forEach(cat => {
            if (cat.group) {
                categoryToGroup.set(cat.id, cat.group);
            }
        });

        // Count maps in each group
        (data?.maps || []).forEach(m => {
            if (!m.hidden && m.category) {
                const group = categoryToGroup.get(m.category);
                if (group) {
                    groupCounts.set(group, (groupCounts.get(group) || 0) + 1);
                }
            }
        });

        // Define groups with their IDs and display names
        const groups = [
            { id: 'all', name: 'All', icon: '' },
            { id: 'communities', name: 'Communities', icon: '' },
            { id: 'history', name: 'History', icon: '' },
            { id: 'elections-and-government', name: 'Elections and Government', icon: '' },
            { id: 'public-services', name: 'Public Services', icon: '' },
            { id: 'physical-geography', name: 'Physical Geography', icon: '' },
            { id: 'built-environment', name: 'Built Environment', icon: '' }
        ];

        // Get total maps for 'All' button
        const totalMaps = (data?.maps || []).filter(m => !m.hidden).length;

        // Create pills for each group
        groups.forEach(group => {
            const count = group.id === 'all' ? totalMaps : groupCounts.get(group.name) || 0;
            const pill = this.createCategoryPill({ ...group, count }, group.id === activeId);
            container.appendChild(pill);
        });

        // Hide toggle button since we're showing all groups
        if (toggle) {
            toggle.classList.add('hidden');
        }
    }

    /** @param {{ id: string, name: string, icon?: string, count?: number }} category @param {boolean} [isActive] */
    createCategoryPill(category, isActive = false) {
        const pill = document.createElement('button');
        pill.className = `category-pill${isActive ? ' category-pill--active' : ''}`;
        pill.dataset['categoryId'] = category.id;

        const countBadge = category.count !== undefined ?
            `<span class="category-pill__count">${category.count}</span>` : '';

        pill.innerHTML = `
            <span class="category-pill__icon">${category.icon || ''}</span>
            <span class="category-pill__name">${this.escapeHtml(category.name)}</span>
            ${countBadge}
        `;

        pill.addEventListener('click', () => {
            if (this.onCategoryChange) this.onCategoryChange(category.id);
            /** @type {NodeListOf<ViewElement>} */ (/** @type {HtmlRoot} */ (document).querySelectorAll('.category-pill')).forEach(p => {
                p.classList.toggle('category-pill--active', p.dataset['categoryId'] === category.id);
            });
        });
        return pill;
    }

    /**
     * Render provider category pills for filtering by data provider
     */
    renderProviderPills(activeProviderId = 'all-providers') {
        const container = document.getElementById('providerPills');
        if (!container) return;
        container.innerHTML = '';

        // Define provider categories and their associated providers
        const providerCategories = [
            {
                id: 'all-providers',
                name: 'All',
                icon: '',
                providers: [] // Empty means all
            },
            {
                id: 'northern-ireland',
                name: 'Northern Ireland',
                icon: '',
                providers: ['ABC Council', 'DAERA', 'Department for Communities', 'NIEA', 'NISRA', 'OSNI', 'OSNI Open Data', 'PRONI']
            },
            {
                id: 'ireland',
                name: 'Ireland',
                icon: '',
                providers: ['CSO', 'EPA', 'OSI', 'OSi', 'TÉ']
            },
            {
                id: 'united-kingdom',
                name: 'United Kingdom',
                icon: '',
                providers: ['Electoral Commission', 'Northern Ireland Office']
            },
            {
                id: 'european-union',
                name: 'European Union',
                icon: '',
                providers: ['European Commission', 'Eurostat']
            },
            {
                id: 'organizations',
                name: 'Organisations',
                icon: '',
                providers: ['IHO', 'OpenTopography.org', 'OSM']
            },
            {
                id: 'individuals',
                name: 'Individuals',
                icon: '',
                providers: ['Global Watersheds', 'Paddy Matthews', 'Parlconst.org', 'Scott Moore', 'XrysD']
            }
        ];

        // Count maps per provider category
        const data = dataService.getData();
        const allMaps = (data?.maps || []).filter(m => !m.hidden);

        providerCategories.forEach(category => {
            // Count maps for this provider category
            let count;
            if (category.id === 'all-providers') {
                count = allMaps.length;
            } else {
                count = allMaps.filter(m => {
                    const mapProviders = m.provider || [];
                    return mapProviders.some(p => category.providers.includes(p));
                }).length;
            }

            const pill = this.createProviderPill({ ...category, count }, category.id === activeProviderId);
            container.appendChild(pill);
        });
    }

    /** @param {{ id: string, name: string, icon?: string, count?: number, providers: string[] }} category @param {boolean} [isActive] */
    createProviderPill(category, isActive = false) {
        const pill = document.createElement('button');
        pill.className = `category-pill${isActive ? ' category-pill--active' : ''}`;
        pill.dataset['providerId'] = category.id;

        const countBadge = category.count !== undefined ?
            `<span class="category-pill__count">${category.count}</span>` : '';

        pill.innerHTML = `
            <span class="category-pill__icon">${category.icon || ''}</span>
            <span class="category-pill__name">${this.escapeHtml(category.name)}</span>
            ${countBadge}
        `;

        pill.addEventListener('click', () => {
            if (this.onProviderCategoryChange) this.onProviderCategoryChange(category.id, category.providers);
            /** @type {NodeListOf<ViewElement>} */ (/** @type {HtmlRoot} */ (document).querySelectorAll('#providerPills .category-pill')).forEach(p => {
                p.classList.toggle('category-pill--active', p.dataset['providerId'] === category.id);
            });
        });
        return pill;
    }

    /** @param {InfoFeature} feature */
    isTimelineTransitionFeature(feature) {
        return Boolean(feature?.isTimelineTransitionFeature || feature?.mapId === '__timeline_transition__' || feature?.sourceLayer === 'timeline-transition');
    }

    /** @param {Record<string, unknown> | null | undefined} props @param {string[]} [excludeKeys] */
    renderTimelineTransitionPropertyRows(props, excludeKeys = []) {
        const excluded = new Set(excludeKeys);
        const rows = Object.entries(props || {})
            .filter(([key, value]) => !excluded.has(key) && value !== null && value !== undefined && value !== '' && typeof value !== 'object')
            .map(([key, value]) => `
                <div class="feature-info__property">
                    <span class="feature-info__key">${this.escapeHtml(key)}</span>
                    <span class="feature-info__value">${this.escapeHtml(this.formatDisplayValue(value))}</span>
                </div>
            `)
            .join('');
        return rows || '<div class="feature-info__property"><span class="feature-info__value">No additional properties</span></div>';
    }

    /** @param {InfoFeature} feature */
    renderTimelineTransitionFeatureInfo(feature) {
        const props = feature?.properties || {};
        const layerName = feature.layerName || props['transitionLayerName'] || `${props['fromMapName'] || 'Earlier layer'} to ${props['toMapName'] || 'Later layer'}`;
        const fromName = props['fromFeatureName'] || 'Earlier feature';
        const toName = props['toFeatureName'] || 'Later feature';
        const transitionType = props['transitionType'] || feature.transitionType || 'transfer';
        const transitionLabel = transitionType === 'split'
            ? 'Split / non-primary successor'
            : transitionType === 'unchanged'
                ? 'Retained overlap'
                : 'Transferred / non-primary overlap';
        const areaM2 = Number(props['area_m2'] ?? props['areaM2'] ?? props['area']);
        let metrics = '';
        if (Number.isFinite(areaM2) && areaM2 > 0) {
            const areaKm2 = areaM2 / 1000000;
            const areaSqMi = areaKm2 * 0.386102;
            metrics += `<div class="feature-info__metric feature-info__metric--top">
                <span class="feature-info__metric-label">Part area</span>
                <span class="feature-info__metric-value"><span class="metric-km">${this.formatNumber(areaKm2, 4)} km<sup>2</sup></span><br><span class="metric-mi">(${this.formatNumber(areaSqMi, 4)} sq mi)</span></span>
            </div>`;
        }
        const geometryMetrics = feature.geometry ? this.calculateGeodesicMetrics(feature.geometry) : null;
        if (geometryMetrics?.perimeter) {
            const perimKm = Number(geometryMetrics.perimeter);
            const perimMi = perimKm * 0.621371;
            metrics += `<div class="feature-info__metric feature-info__metric--top">
                <span class="feature-info__metric-label">Part perimeter</span>
                <span class="feature-info__metric-value"><span class="metric-km">${this.formatNumber(perimKm, 3)} km</span><br><span class="metric-mi">(${this.formatNumber(perimMi, 3)} mi)</span></span>
            </div>`;
        }
        /** @type {string[]} */
        const fromExcluded = [];
        /** @type {string[]} */
        const toExcluded = [];
        const transitionExcluded = [
            'fromProperties', 'toProperties', 'geometry', 'transitionId', 'name', 'transitionName',
            'fromFeatureName', 'toFeatureName', 'fromMapName', 'toMapName', 'transitionLayerName'
        ];
        return `
            <div class="feature-info__header-row">
                <span class="feature-info__color" style="background: ${this.escapeHtml(feature.color || MAP_COLOURS.featureSwatch)}"></span>
                <h4 class="feature-info__layer-name">${this.escapeHtml(layerName)}</h4>
            </div>
            <div class="feature-info__primary-name">${this.escapeHtml(feature.featureName || feature.name || `${fromName} to ${toName}`)}</div>
            ${metrics ? `<div class="feature-info__metrics">${metrics}</div>` : ''}
            <details class="feature-info__details" open>
                <summary class="feature-info__summary">Transition part</summary>
                <div class="feature-info__properties">
                    <div class="feature-info__property"><span class="feature-info__key">Type</span><span class="feature-info__value">${this.escapeHtml(transitionLabel)}</span></div>
                    ${this.renderTimelineTransitionPropertyRows(props, transitionExcluded)}
                </div>
            </details>
            <details class="feature-info__details" open>
                <summary class="feature-info__summary">Earlier feature: ${this.escapeHtml(fromName)}</summary>
                <div class="feature-info__properties">${this.renderTimelineTransitionPropertyRows(/** @type {Record<string, unknown>} */ (props['fromProperties'] || {}), fromExcluded)}</div>
            </details>
            <details class="feature-info__details" open>
                <summary class="feature-info__summary">Later feature: ${this.escapeHtml(toName)}</summary>
                <div class="feature-info__properties">${this.renderTimelineTransitionPropertyRows(/** @type {Record<string, unknown>} */ (props['toProperties'] || {}), toExcluded)}</div>
            </details>
        `;
    }
    /** @param {InfoFeature[]} features @param {MapRecord[]} mapConfigs */
    showFeatureInfo(features, mapConfigs) {
        const panel = document.getElementById('featureInfo');
        const content = document.getElementById('featureInfoContent');
        if (!panel || !content) return;

        content.innerHTML = '';

        features.forEach((feature, featureIndex) => {
            const mapConfig = mapConfigs.find(m => m.id === feature.mapId)
                || /** @type {MapRecord | undefined} */ (dataService.getMapById(/** @type {string} */ (feature.mapId)))
                || window.mapController?.layerStates?.get(/** @type {string} */ (feature.mapId))?.config;
            const props = feature.properties || {};
            const geometry = feature.geometry;

            const div = document.createElement('div');
            div.className = 'feature-info__section';

            if (this.isTimelineTransitionFeature(feature)) {
                div.innerHTML = this.renderTimelineTransitionFeatureInfo(feature);
                content.appendChild(div);
                return;
            }

            let html = `
            <div class="feature-info__header-row">
                    <span class="feature-info__color" style="background: ${mapConfig?.style?.color || MAP_COLOURS.swatch}"></span>
                    <h4 class="feature-info__layer-name">${this.escapeHtml(this.catalogueMapName(mapConfig) || 'Unknown Layer')}</h4>
                </div>
            `;

            // Resolve primary name using map label config first, then common fallback keys.
            /** @type {string[]} */
            const preferredKeys = [];
            if (mapConfig?.labelProperty) preferredKeys.push(mapConfig.labelProperty);
            if (Array.isArray(mapConfig?.labelPropertyFallbacks)) {
                preferredKeys.push(...mapConfig.labelPropertyFallbacks);
            }
            preferredKeys.push(
                'Name', 'name', 'NAME',
                'FinalR_DEA', 'DEA', 'DEANAME', 'WARDNAME', 'LGDNAME',
                'CONSTITUENCY', 'COUNTY', 'PARISH', 'BARONY'
            );
            const seenNameKeys = new Set();
            // A census statistic names its area itself ("Aldergrove_1", "Abbey (Antrim and
            // Newtownabbey LGD)"), where the tiles may carry only a code.
            let primaryName = String(feature.statistic?.areaName || '').trim();
            for (const key of primaryName ? [] : preferredKeys) {
                if (!key || seenNameKeys.has(key)) continue;
                seenNameKeys.add(key);
                const val = props[key];
                if (typeof val === 'string' && val.trim()) {
                    primaryName = val.trim();
                    break;
                }
            }
            if (!primaryName) {
                const fallback = Object.entries(props).find(([k, v]) =>
                    typeof v === 'string' &&
                    v.trim() &&
                    /(name|title|label|dea|ward|district|constituency|county)/i.test(k)
                );
                // find() kept a string value.
                if (fallback) primaryName = /** @type {string} */ (fallback[1]).trim();
            }
            if (!primaryName) primaryName = 'Unnamed Feature';

            const detailId = this.cacheFeatureDetailEntry(mapConfig, feature, primaryName, feature.id || primaryName);

            // Interface in Irish (language preview, assets/i18n/i18n.js): the feature's own Irish
            // name leads when its data has one, and the English name follows it.
            const irishField = window.civgraphI18n?.placeNameField?.(mapConfig) || null;
            const irishName = irishField && typeof props[irishField] === 'string' ? /** @type {string} */ (props[irishField]).trim() : '';
            const showIrish = Boolean(irishName && irishName !== primaryName);
            const shownName = showIrish ? irishName : primaryName;
            const nameLang = showIrish ? ' lang="ga"' : '';
            if (mapConfig?.id) {
                html += `<button type="button" class="feature-info__primary-name feature-info__primary-name-link" data-feature-detail-id="${this.escapeHtml(detailId)}"${nameLang}>${this.escapeHtml(shownName)}</button>`;
            } else {
                html += `<div class="feature-info__primary-name"${nameLang}>${this.escapeHtml(shownName)}</div>`;
            }
            if (showIrish) {
                html += `<div class="feature-info__name-en"><span>English name</span>: <span lang="en" translate="no">${this.escapeHtml(primaryName)}</span></div>`;
            }

            if (feature.statistic) html += this._censusStatisticHtml(feature.statistic);

            html += this._featureMetricsHtml(feature, props, geometry);

            // A Wikipedia-style locator map of the current view with this feature in red
            // (packages/map/app/map-image-export.js); offered where the app can draw one.
            if (mapConfig?.id && typeof this.onExportMapImage === 'function') {
                html += `<div class="feature-info__export"><button type="button" class="btn btn--sm btn--outline feature-info__export-btn" data-map-id="${this.escapeHtml(mapConfig.id)}" data-feature-index="${featureIndex}" data-feature-name="${this.escapeHtml(primaryName === 'Unnamed Feature' ? '' : primaryName)}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg><span data-export-label>Download locator map (SVG)</span></button></div>`;
            }

            // Render all properties in a collapsible table
            const excludeKeys = ['Name', 'name', 'NAME', 'Area', 'area', 'AREA',
                'Perimeter', 'perimeter', 'PERIMETER', 'geometry',
                'minElev_m', 'maxElev_m', 'meanElev_m', 'minElev_ft', 'maxElev_ft', 'meanElev_ft'];
            // Row ids the tiles carry for the renderer (civ_fid, OBJECTID, FID, a numeric id)
            // and GIS bookkeeping fields mean nothing to a reader: "civ_fid 35.00" was the
            // first line of the properties a reader opened.
            /** @param {string} key @param {unknown} value */
            const internalKey = (key, value) =>
                /^(civ_fid|fid|objectid(_\d+)?|ogc_fid|shape_{1,2}(area|length|leng)|globalid|st_area\(shape\)|st_length\(shape\))$/i.test(key)
                || (key === 'id' && (typeof value === 'number' || /^\d+$/.test(String(value))));
            const filteredProps = Object.entries(props)
                .filter(([key, value]) =>
                    !excludeKeys.includes(key) &&
                    !internalKey(key, value) &&
                    value !== null &&
                    value !== undefined &&
                    value !== ''
                );

            if (filteredProps.length > 0) {
                html += `
            <details class="feature-info__details">
                        <summary class="feature-info__summary">All Properties (${filteredProps.length})</summary>
                        <div class="feature-info__properties">
                `;

                filteredProps.forEach(([key, value]) => {
                    // Whole numbers as whole numbers: a count or a code read as "19.00".
                    const displayValue = typeof value === 'number'
                        ? (Number.isInteger(value)
                            // Separators only from 10,000: a year or a code stays "1969", not "1,969".
                            ? (Math.abs(value) >= 10000 ? siteNumber(value) : String(value))
                            : this.formatNumber(value))
                        : this.escapeHtml(String(value));
                    html += `<div class="feature-info__property">
                        <span class="feature-info__key">${this.escapeHtml(key)}</span>
                        <span class="feature-info__value">${displayValue}</span>
                    </div>`;
                });

                html += '</div></details>';
            }

            div.innerHTML = html;
            content.appendChild(div);
        });

        // Setup close button
        const closeBtn = document.getElementById('featureInfoClose');
        if (closeBtn) {
            closeBtn.onclick = () => this.hideFeatureInfo();
        }

        // Setup metric precision toggle
        this._bindFeatureMetricToggles(content);

        /** @type {NodeListOf<ViewElement>} */ (content.querySelectorAll('.feature-info__export-btn')).forEach((btn) => {
            btn.addEventListener('click', () => {
                const feature = /** @type {Partial<InfoFeature>} */ (features[Number(btn.dataset['featureIndex'])] || {});
                this.onExportMapImage?.(/** @type {string} */ (btn.dataset['mapId']), 'svg', {
                    trigger: btn,
                    selection: { properties: feature.properties || {}, name: btn.dataset['featureName'] || '' }
                });
            });
        });

        /** @type {NodeListOf<ViewElement>} */ (content.querySelectorAll('.feature-info__primary-name-link')).forEach((btn) => {
            btn.addEventListener('click', () => {
                const detailId = btn.dataset['featureDetailId'];
                if (detailId) this.showFeatureDetailInCatalogue(detailId);
            });
        });

        panel.classList.remove('hidden');
    }

    /**
     * A census statistic's figures for one area: the mapped value, the count and the total it
     * is a share of, the table's other columns, and the source with its licence.
     */
    /** @param {FeatureStatisticView} statistic */
    _censusStatisticHtml(statistic) {
        /** @param {unknown} value */
        const esc = (value) => this.escapeHtml(String(value ?? ''));
        const rows = [];
        if (statistic.missing) {
            rows.push(`<div class="feature-info__metric"><span class="feature-info__metric-label">${esc(statistic.valueLabel)}</span><span class="feature-info__metric-value">No figure</span></div>`);
        } else {
            rows.push(`<div class="feature-info__metric feature-info__statistic-value"><span class="feature-info__metric-label">${esc(statistic.valueLabel)}</span><span class="feature-info__metric-value" data-census-value>${esc(statistic.valueText)}</span></div>`);
            if (statistic.numeratorText && statistic.denominatorText) {
                rows.push(`<div class="feature-info__metric"><span class="feature-info__metric-label">Count</span><span class="feature-info__metric-value" data-census-denominator>${esc(statistic.summary)}</span></div>`);
            } else if (statistic.denominatorText || statistic.denominatorLabel) {
                rows.push(`<div class="feature-info__metric"><span class="feature-info__metric-label">Share of</span><span class="feature-info__metric-value" data-census-denominator>${esc(statistic.denominatorText ? `${statistic.denominatorText} ${statistic.denominatorLabel || ''}` : statistic.denominatorLabel)}</span></div>`);
            }
            for (const item of statistic.other || []) {
                rows.push(`<div class="feature-info__metric"><span class="feature-info__metric-label">${esc(item.label)}</span><span class="feature-info__metric-value">${esc(item.text)}</span></div>`);
            }
        }
        const sourceText = statistic.sourceTitle ? esc(statistic.sourceTitle) : '';
        const source = statistic.sourceUrl && sourceText
            ? `<a href="${esc(statistic.sourceUrl)}" target="_blank" rel="noopener">${sourceText}</a>`
            : sourceText;
        const licence = statistic.licence
            ? (statistic.licence.url ? `<a href="${esc(statistic.licence.url)}" target="_blank" rel="noopener">${esc(statistic.licence.short || statistic.licence.name)}</a>` : esc(statistic.licence.short || statistic.licence.name))
            : '';
        const cite = source || licence
            ? `<p class="feature-info__statistic-source">Source: ${source}${source && licence ? ', ' : ''}${licence}</p>`
            : '';
        return `<div class="feature-info__metrics feature-info__statistic" data-census-statistic="${esc(statistic.entryId)}">${rows.join('')}</div>${cite}`;
    }

    /**
     * Area, perimeter and elevation for a feature, with both units. Shared by the map popup and
     * the feature's page in the catalogue (UX review 2026-10-31, M7), which showed only the raw
     * SHAPE_AREA and SHAPE_LENGTH. The area and perimeter are buttons (M9): a click shows more
     * decimal places, and a keyboard could not reach them as divs.
     */
    /** @param {InfoFeature | DetailFeature | FeatureDetailEntry['feature']} feature @param {Record<string, unknown>} props @param {Geometry | null | undefined} geometry */
    _featureMetricsHtml(feature, props, geometry) {
        let html = '';
        // Calculate area and perimeter if available. Prefer a stored
        // full-feature area attribute (e.g. Shape_Area) — it is duplicated
        // onto every tile fragment, so it is correct even when the polygon
        // is split across tiles, unlike area derived from clipped geometry.
        // The source's figures: numbers, or numbers written as text.
        let area = /** @type {number | string | undefined} */ (props['Area'] || props['area'] || props['AREA'] || props['Shape_Area'] || props['SHAPE_AREA'] || props['Shape__Area'] || props['SHAPE__AREA']);
        let perimeter = /** @type {number | string | undefined} */ (props['Perimeter'] || props['perimeter'] || props['PERIMETER']);

        // Derived metrics are LABELLED when the geometry they came from is a fragment.
        //
        // Geometry reaches here from queryRenderedFeatures, which clips to the tile a
        // feature was drawn in. A polygon wholly inside one tile measures correctly; one
        // crossing a boundary measures only the piece that was found. That is how the
        // same feature reported 446.84 km² one way and 71.15 km² the other, with
        // nothing to say which was which -- Lisburn's district is about 440.
        //
        // Suppressing the figure entirely was the first attempt and it was worse: BOTH
        // paths here use rendered features, so it removed the correct 446.84 as well.
        // A stored attribute such as Shape_Area is duplicated onto every fragment and
        // is always whole, so where one exists it is used and the label stays plain.
        // Where none exists the measurement is still shown, as "Part area" and
        // "Part perimeter" -- the same words renderTimelineTransitionFeatureInfo uses
        // for the same reason a few hundred lines above.
        let metricsArePartial = false;
        // Whole-feature figures measured from the source at build time (feature index),
        // attached by the map adapter. In km, the same units the clipped path produces.
        if (!area && Number(feature.wholeAreaM2) > 0) area = Number(feature.wholeAreaM2) / 1e6;
        if (!perimeter && Number(feature.wholePerimeterM) > 0) perimeter = Number(feature.wholePerimeterM) / 1000;
        if (geometry && (!area || !perimeter)) {
            const metrics = this.calculateGeodesicMetrics(geometry);
            if (!area && metrics.area) {
                area = metrics.area;
                if (feature.geometryIsClipped) metricsArePartial = true;
            }
            if (!perimeter && metrics.perimeter) {
                perimeter = metrics.perimeter;
                if (feature.geometryIsClipped) metricsArePartial = true;
            }
        }
        const areaLabel = metricsArePartial ? 'Part area' : 'Area';
        const perimeterLabel = metricsArePartial ? 'Part perimeter' : 'Perimeter';

        // Get elevation data
        // The elevation model's figures, where the source has them.
        const minElevM = /** @type {number | null | undefined} */ (props['minElev_m']);
        const maxElevM = /** @type {number | null | undefined} */ (props['maxElev_m']);
        const minElevFt = /** @type {number | null | undefined} */ (props['minElev_ft']);
        const maxElevFt = /** @type {number | null | undefined} */ (props['maxElev_ft']);
        let meanElevM = /** @type {number | null | undefined} */ (props['meanElev_m']);
        let meanElevFt = /** @type {number | null | undefined} */ (props['meanElev_ft']);
        if ((meanElevM === undefined || meanElevM === null || isNaN(meanElevM)) &&
            minElevM !== undefined && minElevM !== null && !isNaN(minElevM) &&
            maxElevM !== undefined && maxElevM !== null && !isNaN(maxElevM)) {
            meanElevM = (Number(minElevM) + Number(maxElevM)) / 2;
        }
        if ((meanElevFt === undefined || meanElevFt === null || isNaN(meanElevFt)) &&
            meanElevM !== undefined && meanElevM !== null && !isNaN(meanElevM)) {
            meanElevFt = Math.round(Number(meanElevM) * 3.28084);
        }

        // Format spatial metrics with dual units and toggle precision
        if (area || perimeter || (minElevM !== undefined && maxElevM !== undefined)) {
            html += '<div class="feature-info__metrics">';
            if (area) {
                let areaKm2 = typeof area === 'number' ? area : parseFloat(area);
                if (Number.isFinite(areaKm2) && areaKm2 > 100000) {
                    areaKm2 = areaKm2 / 1000000;
                }
                if (!isNaN(areaKm2)) {
                    const areaSqMi = areaKm2 * 0.386102;
                    html += `<button type="button" class="feature-info__metric feature-info__metric--clickable feature-info__metric--top" title="Show more decimal places" data-area-km="${areaKm2}" data-area-mi="${areaSqMi}" data-precision="2">
                        <span class="feature-info__metric-label">${areaLabel}</span>
                        <span class="feature-info__metric-value feature-info__metric-value--underline">
                            <span class="metric-km">${this.formatNumber(areaKm2, 2)} km<sup>2</sup></span><br>
                            <span class="metric-mi">(${this.formatNumber(areaSqMi, 2)} sq mi)</span>
                        </span>
                    </button>`;
                }
            }
            if (perimeter) {
                let perimKm = typeof perimeter === 'number' ? perimeter : parseFloat(perimeter);
                if (Number.isFinite(perimKm) && perimKm > 100000) {
                    perimKm = perimKm / 1000;
                }
                if (!isNaN(perimKm)) {
                    const perimMi = perimKm * 0.621371;
                    html += `<button type="button" class="feature-info__metric feature-info__metric--clickable feature-info__metric--top" title="Show more decimal places" data-perim-km="${perimKm}" data-perim-mi="${perimMi}" data-precision="2">
                        <span class="feature-info__metric-label">${perimeterLabel}</span>
                        <span class="feature-info__metric-value feature-info__metric-value--underline">
                            <span class="metric-km">${this.formatNumber(perimKm, 2)} km</span><br>
                            <span class="metric-mi">(${this.formatNumber(perimMi, 2)} mi)</span>
                        </span>
                    </button>`;
                }
            }
            // Elevation on one line -- range, then mean -- where all three are known. Three
            // separate cards took a third of a phone screen to say three numbers.
            /** @param {unknown} v */
            const hasElev = (v) => v !== undefined && v !== null && !isNaN(/** @type {number} */ (v));
            if (hasElev(minElevM) && hasElev(maxElevM)) {
                // A minimum a little below sea level inland (West Tyrone's -0.7 m) is the elevation
                // model's noise, not a hollow: it reads as about 0 (UX review 2026-10-31, L8).
                const nearZero = Number(minElevM) < 0 && Number(minElevM) > -5;
                const minText = nearZero ? '≈0' : this.formatNumber(Number(minElevM), 1);
                const minFt = nearZero ? '≈0' : (minElevFt || Math.round(Number(minElevM) * 3.28084));
                const maxFt = maxElevFt || Math.round(Number(maxElevM) * 3.28084);
                html += `<div class="feature-info__metric feature-info__metric--elevation">
                    <span class="feature-info__metric-label">Elevation</span>
                    <span class="feature-info__metric-value">
                        <span class="metric-km"${nearZero ? ` title="${this.formatNumber(Number(minElevM), 1)} m in the elevation model"` : ''}>${minText}–${this.formatNumber(Number(maxElevM), 1)} m</span><br>
                        <span class="metric-mi">(${minFt}–${maxFt} ft)${hasElev(meanElevM) ? ` · mean ${this.formatNumber(Number(meanElevM), 1)} m` : ''}</span>
                    </span>
                </div>`;
            } else if (minElevM !== undefined && minElevM !== null && !isNaN(minElevM)) {
                html += `<div class="feature-info__metric">
                    <span class="feature-info__metric-label">Min Elevation</span>
                    <span class="feature-info__metric-value">
                        <span class="metric-km">${this.formatNumber(minElevM, 1)} m</span><br>
                        <span class="metric-mi">(${minElevFt || Math.round(minElevM * 3.28084)} ft)</span>
                    </span>
                </div>`;
            }
            const elevationCombined = hasElev(minElevM) && hasElev(maxElevM);
            if (!elevationCombined && meanElevM !== undefined && meanElevM !== null && !isNaN(meanElevM)) {
                html += `<div class="feature-info__metric">
                    <span class="feature-info__metric-label">Mean Elevation</span>
                    <span class="feature-info__metric-value">
                        <span class="metric-km">${this.formatNumber(meanElevM, 1)} m</span><br>
                        <span class="metric-mi">(${meanElevFt || Math.round(meanElevM * 3.28084)} ft)</span>
                    </span>
                </div>`;
            }
            if (!elevationCombined && maxElevM !== undefined && maxElevM !== null && !isNaN(maxElevM)) {
                html += `<div class="feature-info__metric">
                    <span class="feature-info__metric-label">Max Elevation</span>
                    <span class="feature-info__metric-value">
                        <span class="metric-km">${this.formatNumber(maxElevM, 1)} m</span><br>
                        <span class="metric-mi">(${maxElevFt || Math.round(maxElevM * 3.28084)} ft)</span>
                    </span>
                </div>`;
            }
            html += '</div>';
        }
        return html;
    }

    /** The area and perimeter buttons' precision toggle, wherever they are rendered. */
    /** @param {HtmlElementRoot} container */
    _bindFeatureMetricToggles(container) {
        container?.querySelectorAll('.feature-info__metric--clickable').forEach((metric) => {
            metric.addEventListener('click', () => {
                const currentPrecision = parseInt(/** @type {string} */ (metric.dataset['precision'])) || 2;
                const newPrecision = currentPrecision === 2 ? 10 : 2;
                metric.dataset['precision'] = String(newPrecision);
                const kmSpan = metric.querySelector('.metric-km');
                const miSpan = metric.querySelector('.metric-mi');
                if (metric.dataset['areaKm']) {
                    const areaKm = parseFloat(metric.dataset['areaKm']);
                    const areaMi = parseFloat(/** @type {string} */ (metric.dataset['areaMi']));
                    if (kmSpan) kmSpan.textContent = `${this.formatNumber(areaKm, newPrecision)} km2`;
                    if (miSpan) miSpan.textContent = `(${this.formatNumber(areaMi, newPrecision)} sq mi)`;
                }
                if (metric.dataset['perimKm']) {
                    const perimKm = parseFloat(metric.dataset['perimKm']);
                    const perimMi = parseFloat(/** @type {string} */ (metric.dataset['perimMi']));
                    if (kmSpan) kmSpan.textContent = `${this.formatNumber(perimKm, newPrecision)} km`;
                    if (miSpan) miSpan.textContent = `(${this.formatNumber(perimMi, newPrecision)} mi)`;
                }
            });
        });
    }

    /**
     * A feature's name for display: source capitals ("WEST TYRONE") in title case (UX review
     * 2026-10-31, M7); a name already in mixed case is left as it is.
     */
    /** @param {string} name */
    featureDisplayName(name) {
        const text = String(name || '').trim();
        if (!text || /[a-z]/.test(text) || !/[A-Z]{2}/.test(text)) return text;
        const small = new Set(['and', 'of', 'the', 'on', 'upon', 'in', 'with', 'by']);
        return text.toLowerCase().replace(/[a-zÀ-ɏ']+/g, (word, offset) => {
            if (offset > 0 && small.has(word)) return word;
            return word.charAt(0).toUpperCase() + word.slice(1);
        });
    }

    /** Which election history a map's features have, judged from the map's name: a Westminster
     * or Assembly constituency, a District Electoral Area or a council. Null for any other map. */
    /** @param {MapRecord | null | undefined} mapConfig */
    featureElectionKind(mapConfig) {
        const name = `${mapConfig?.name || ''} ${mapConfig?.category || ''} ${mapConfig?.id || ''}`;
        if (/district electoral area|\bdeas?\b/i.test(name)) return 'dea';
        if (/local government district|\blgds?\b|council/i.test(name)) return 'lgd';
        if (/constituenc/i.test(name)) return 'constituency';
        return null;
    }

    /** @param {string} detailId @param {boolean} [addToHistory] @param {{ restoreState?: boolean, focus?: boolean }} [options] */
    showFeatureDetailInCatalogue(detailId, addToHistory = true, options = {}) {
        const entry = this._featureDetailCache?.get(detailId);
        if (!entry) return;
        const { feature, mapConfig, primaryName } = entry;
        // Back to the catalogue returns to the feature's map's row (showCatalogueListView).
        this._returnMapId = mapConfig?.id || null;
        const activeTabId = this._getActivePaneTabId();

        if (addToHistory) {
            const current = this.catalogueHistory[this.catalogueHistoryIndex];
            if (current?.type === 'feature-detail' && current.detailId === detailId) {
                this.updateCatalogueNavButtons();
                this.updateCatalogueHomeButton();
                return;
            }
            this._pushCatalogueTabHistoryIfNeeded(activeTabId);
            this._pushCatalogueHistoryEntry({ type: 'feature-detail', detailId });
        }

        if (activeTabId !== 'catalogue') {
            this.showTab('catalogue');
        }
        if (this._currentDetailViewKey !== `feature:${detailId}`) this._rememberDetailViewState();
        const detailView = this._revealCatalogueDetailView();
        if (!detailView) return;
        const viewState = this._detailViewStateFor(`feature:${detailId}`, Boolean(options.restoreState));

        /** @param {unknown} value */
        const esc = (value) => this.escapeHtml(value);
        const props = feature?.properties || {};
        const displayName = this.featureDisplayName(primaryName || 'Feature');
        const electoralHistory = entry?.electoralHistory || null;
        const historyKind = electoralHistory?.kind === 'dea' || electoralHistory?.kind === 'lgd' ? electoralHistory.kind : null;
        const historyColumns = historyKind ? this._areaHistoryColumns(historyKind) : null;
        const historyRows = historyKind ? (electoralHistory?.historyRows || []) : null;
        const historyTableId = historyKind ? `catalogue-feature-${historyKind}-history-table` : null;

        // The popup's area, perimeter and elevation, first (M7): the attribute list below gave
        // SHAPE_AREA 2,115,199,905.278 with no unit instead.
        const metricsHtml = this._featureMetricsHtml(feature, props, feature?.geometry || null);

        // Attributes a reader can use first; the renderer's ids and GIS bookkeeping (civ_fid,
        // OBJECTID, Shape_*) behind "All attributes", with the units the bookkeeping is in.
        /** @param {string} key @param {unknown} value */
        const internalKey = (key, value) =>
            /^(civ_fid|fid|objectid(_\d+)?|ogc_fid|shape_{1,2}(area|length|leng)|globalid|st_area\(shape\)|st_length\(shape\)|(min|max|mean)elev_(m|ft))$/i.test(key)
            || (key === 'id' && (typeof value === 'number' || /^\d+$/.test(String(value))));
        /** @param {string} key */
        const unitOf = (key) => (/^shape_{1,2}area$|^st_area/i.test(key) ? ' (m²)' : /^shape_{1,2}(length|leng)$|^st_length/i.test(key) ? ' (m)' : '');
        const present = Object.entries(props).filter(([, value]) => value !== null && value !== undefined && value !== '');
        /** @param {[string, unknown]} entry */
        const metaRow = ([key, value]) => `
            <div class="catalogue-detail__meta-row">
                <span class="catalogue-detail__meta-label">${esc(key)}${esc(unitOf(key))}</span>
                <span class="catalogue-detail__meta-value">${esc(typeof value === 'string' ? value : this.formatDisplayValue(value))}</span>
            </div>`;
        const plain = present.filter(([key, value]) => !internalKey(key, value));
        const internal = present.filter(([key, value]) => internalKey(key, value));

        const electionKind = this.featureElectionKind(mapConfig);
        const featureBbox = this.getFeatureBBox(feature?.geometry);
        /** @param {string} cls @param {string} label @param {string} icon @param {string} [extra] */
        const actionButton = (cls, label, icon, extra = '') => `<button type="button" class="btn btn--sm catalogue-detail__action ${cls}" ${extra}>${icon}<span class="catalogue-detail__action-label">${esc(label)}</span></button>`;
        const linkIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
        const downloadIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
        const zoomIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
        const historyIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 3v18h18"/><rect x="7" y="12" width="3" height="6"/><rect x="12" y="8" width="3" height="10"/><rect x="17" y="4" width="3" height="14"/></svg>';

        detailView.setAttribute('aria-busy', 'false');
        detailView.innerHTML = `
            <div class="catalogue-detail__card">
                <div class="catalogue-detail__color" style="background-color: ${esc((mapConfig?.id && this._catalogueNext?.detailNames?.(mapConfig.id)?.colour) || mapConfig?.style?.color || MAP_COLOURS.swatch)}"></div>
                <h2 class="catalogue-detail__name" id="catalogueDetailHeading" tabindex="-1">${esc(displayName)}</h2>
                <div class="catalogue-detail__date">${esc(this.catalogueMapName(mapConfig))}</div>
            </div>
            <div class="catalogue-detail__feature-actions">
                ${actionButton('feature-load-btn', 'Add to map', this.getLoadButtonIcon(false))}
                ${actionButton('feature-visibility-btn', 'Show', this.getVisibilityButtonIcon(false))}
                ${featureBbox ? actionButton('feature-zoom-btn', 'Zoom to', zoomIcon) : ''}
                ${actionButton('feature-copy-url-btn', 'Copy link', linkIcon)}
                <div class="download-btn-group">
                    ${actionButton('feature-download-fgb-btn', 'Download', downloadIcon, 'title="Download as FlatGeobuf"')}
                    <button type="button" class="btn btn--icon btn--sm download-btn--dropdown feature-download-menu-btn" title="More download formats" aria-label="More download formats">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
                    </button>
                    <div class="download-dropdown hidden feature-download-dropdown">
                        <button type="button" class="download-dropdown__item feature-download-alt-btn" data-format="geojson">GeoJSON</button>
                        <button type="button" class="download-dropdown__item feature-download-alt-btn" data-format="json">JSON</button>
                        <button type="button" class="download-dropdown__item feature-download-alt-btn" data-format="csv">CSV</button>
                    </div>
                </div>
                ${electionKind && !historyKind ? actionButton('feature-election-history-btn', 'Election history', historyIcon, `data-election-entity-detail-kind="${esc(electionKind)}" data-election-entity-detail-key="${esc(displayName)}" data-entity-label="${esc(displayName)}"`) : ''}
            </div>
            ${metricsHtml}
            ${historyColumns && historyRows
                ? `<section class="catalogue-detail__section" aria-labelledby="${historyTableId}-h">
                <h3 class="catalogue-detail__section-title" id="${historyTableId}-h">Election history (${historyRows.length})</h3>
                <div data-entity-table-host="${historyTableId}"></div>
            </section>`
                : ''}
            <section class="catalogue-detail__section" aria-labelledby="catalogueFeatureAttrsH">
                <h3 class="catalogue-detail__section-title" id="catalogueFeatureAttrsH">Attributes</h3>
                <div class="catalogue-detail__meta">${plain.map(metaRow).join('') || '<div class="catalogue-detail__meta-row"><span class="catalogue-detail__meta-value">No attributes</span></div>'}</div>
                ${internal.length ? `<details class="catalogue-detail__technical">
                    <summary>All attributes (${present.length})</summary>
                    <div class="catalogue-detail__meta">${present.map(metaRow).join('')}</div>
                </details>` : ''}
            </section>
        `;

        detailView.querySelector('.feature-load-btn')?.addEventListener('click', async () => {
            const mapId = mapConfig?.id;
            const featureIndex = feature?.id;
            if (!mapId || featureIndex === undefined || featureIndex === null) return;
            const isLoaded = this.onCheckFeatureLoaded ? !!this.onCheckFeatureLoaded(mapId, featureIndex) : false;
            if (isLoaded) {
                this.onPartialFeatureUnload?.(mapId, featureIndex);
            } else if (this.onFeatureLoad) {
                await this.onFeatureLoad(mapId, featureIndex, primaryName, featureBbox);
            }
            this.syncFeatureDetailActionButtons(detailView, detailId);
        });

        detailView.querySelector('.feature-visibility-btn')?.addEventListener('click', () => {
            const mapId = mapConfig?.id;
            const featureIndex = feature?.id;
            if (!mapId || featureIndex === undefined || featureIndex === null) return;
            if (this.onPartialFeatureToggle) {
                this.onPartialFeatureToggle(mapId, featureIndex);
            }
            this.syncFeatureDetailActionButtons(detailView, detailId);
        });

        detailView.querySelector('.feature-zoom-btn')?.addEventListener('click', () => {
            if (!featureBbox || !this.onZoomToBbox) return;
            this.onZoomToBbox([[featureBbox[1], featureBbox[0]], [featureBbox[3], featureBbox[2]]]);
            // On a phone the catalogue covers the map: show the map it zoomed.
            this.onShowOnMap?.(displayName);
        });

        detailView.querySelector('.feature-copy-url-btn')?.addEventListener('click', (event) => {
            this.copyFeatureUrl(detailId, /** @type {HTMLElement | null} */ (event.currentTarget));
        });

        detailView.querySelector('.feature-download-fgb-btn')?.addEventListener('click', () => {
            this.downloadFeature(detailId, 'fgb');
        });

        const dropdown = /** @type {ViewElement | null} */ (detailView.querySelector('.feature-download-dropdown'));
        detailView.querySelector('.feature-download-menu-btn')?.addEventListener('click', (event) => {
            event.stopPropagation();
            if (dropdown) this.toggleDownloadDropdown(dropdown, /** @type {HTMLElement} */ (event.currentTarget));
        });

        /** @type {NodeListOf<ViewElement>} */ (detailView.querySelectorAll('.feature-download-alt-btn')).forEach((btn) => {
            btn.addEventListener('click', (event) => {
                event.stopPropagation();
                this.downloadFeature(detailId, /** @type {string} */ (btn.dataset['format']));
                if (dropdown) this.closeDownloadDropdown(dropdown);
            });
        });
        this._bindFeatureMetricToggles(detailView);
        if (historyColumns && historyRows) {
            // The history's columns and rows are made with its table id (historyKind).
            const tableId = /** @type {string} */ (historyTableId);
            const host = /** @type {ViewElement | null} */ (detailView.querySelector(`[data-entity-table-host="${tableId}"]`));
            if (!viewState.tables[tableId]) viewState.tables[tableId] = {};
            if (host) {
                this._mountEntityTable(host, {
                    tableId,
                    columns: historyColumns,
                    rows: historyRows,
                    caption: `${displayName}: elections`,
                    rowClassNameFn: (/** @type {EntityRow} */ row) => (row.isByElection ? 'catalogue-detail__entity-row--by-election' : ''),
                    persist: viewState.tables[tableId]
                });
            }
        }
        this._bindEntityDetailClicks(detailView);
        this.syncFeatureDetailActionButtons(detailView, detailId);
        this._settleDetailView(detailView, viewState, options);
    }

    /** @param {EntityColumns} columns */
    _buildEntityGroupedHeaderMarkup(columns) {
        const headerRows = Array.isArray(columns.headerRows) ? columns.headerRows : [];
        return headerRows.map((row, rowIndex) => `
            <tr class="catalogue-detail__entity-header-row catalogue-detail__entity-header-row--${rowIndex + 1}${rowIndex === headerRows.length - 1 ? ' catalogue-detail__entity-header-row--leaf' : ''}">
                ${row.map((cell) => {
                    const classes = [];
                    if (cell.align === 'num') classes.push('catalogue-detail__entity-num');
                    if (cell.leafIndex !== undefined && cell.leafIndex !== null) classes.push('catalogue-detail__entity-header-leaf');
                    const attrs = [
                        cell.colspan ? `colspan="${Number(cell.colspan)}"` : '',
                        cell.rowspan ? `rowspan="${Number(cell.rowspan)}"` : '',
                        cell.leafIndex !== undefined && cell.leafIndex !== null ? `data-leaf-col-idx="${Number(cell.leafIndex)}"` : '',
                        cell.leafIndex !== undefined && cell.leafIndex !== null ? `data-leaf-label="${this.escapeHtml(cell.label || '')}"` : ''
                    ].filter(Boolean).join(' ');
                    return `<th class="${classes.join(' ')}" ${attrs}>${this.escapeHtml(cell.label || '')}</th>`;
                }).join('')}
            </tr>
        `).join('');
    }

    /**
     * A table's markup, its rows still to come. options.cards: on a phone (600px or less) each row
     * is drawn as a card (main.css, catalogue-detail__entity-table--cards), still one table.
     * @param {string} tableId @param {EntityColumns} columns @param {{ caption?: string | undefined, cards?: boolean | undefined }} [options]
     */
    _buildEntityTableMarkup(tableId, columns, options = {}) {
        const isHistoryTable = String(tableId || '').includes('history-table');
        const isGroupedHeaderTable = Array.isArray(columns.headerRows) && columns.headerRows.length > 0;
        const headerMarkup = isGroupedHeaderTable
            ? this._buildEntityGroupedHeaderMarkup(columns)
            : `
                        <tr>
                            ${columns.map((column, idx) => `
                                <th scope="col" class="${column.align === 'num' ? 'catalogue-detail__entity-num' : ''}" data-leaf-col-idx="${idx}">${this.escapeHtml(column.label)}</th>
                            `).join('')}
                        </tr>
                    `;
        return `
            <div class="catalogue-detail__table-wrap${isHistoryTable ? ' catalogue-detail__table-wrap--history' : ''}">
                <table class="catalogue-detail__entity-table${isGroupedHeaderTable ? ' catalogue-detail__entity-table--grouped' : ''}${options.cards && !isGroupedHeaderTable ? ' catalogue-detail__entity-table--cards' : ''}" data-entity-table-id="${this.escapeHtml(tableId)}">
                    ${options.caption ? `<caption class="visually-hidden">${this.escapeHtml(options.caption)}</caption>` : ''}
                    <thead>
                        ${headerMarkup}
                    </thead>
                    <tbody></tbody>
                </table>
            </div>
        `;
    }

    /** @param {EntityColumn[]} columns @param {EntityRow[]} rows @param {((row: EntityRow) => string) | null} [rowClassNameFn] */
    _renderEntityTableRows(columns, rows, rowClassNameFn = null) {
        if (!rows.length) {
            return `<tr><td colspan="${columns.length}">Nothing to show</td></tr>`;
        }

        return rows.map((row) => {
            const rowClassName = typeof rowClassNameFn === 'function' ? rowClassNameFn(row) : '';
            return `
                <tr class="${this.escapeHtml(rowClassName || '')}">
                    ${columns.map((column) => `
                        <td class="${column.align === 'num' ? 'catalogue-detail__entity-num' : ''}" data-col="${this.escapeHtml(column.key)}" data-label="${this.escapeHtml(column.label)}">
                            ${column.render ? column.render(row) : this.escapeHtml(this.formatDisplayValue(column.getValue ? column.getValue(row) : row[column.key]))}
                        </td>
                    `).join('')}
                </tr>
            `;
        }).join('');
    }

    /** @param {EntityRow} row @param {EntityColumn} column */
    _getEntityTableFilterValue(row, column) {
        const raw = column.filterValue ? column.filterValue(row) : (column.getValue ? column.getValue(row) : row[column.key]);
        if (raw === null || raw === undefined || raw === '') return '';
        return String(raw);
    }

    /** @param {EntityRow} a @param {EntityRow} b @param {EntityColumn} column @param {string} dir */
    _compareEntityTableValues(a, b, column, dir) {
        const kind = column.kind || 'text';
        const av = column.getValue ? column.getValue(a) : a[column.key];
        const bv = column.getValue ? column.getValue(b) : b[column.key];
        const asc = dir === 'asc' ? 1 : -1;

        if (kind === 'year') {
            // A year or a span of years, by its first year; a row without one sorts last.
            const aText = av === null || av === undefined ? '' : String(av);
            const bText = bv === null || bv === undefined ? '' : String(bv);
            if (!aText || !bText) return aText ? -1 : (bText ? 1 : 0);
            return compareColumnValues(kind, aText, bText) * asc;
        }
        if (kind === 'numeric' || kind === 'ordinal' || kind === 'date') {
            // Date.parse reads any value as its text.
            const aNum = kind === 'date' ? Date.parse(/** @type {string} */ (av)) : Number(av);
            const bNum = kind === 'date' ? Date.parse(/** @type {string} */ (bv)) : Number(bv);
            const aFinite = Number.isFinite(aNum);
            const bFinite = Number.isFinite(bNum);
            if (aFinite && bFinite) return (aNum - bNum) * asc;
            if (aFinite) return -1;
            if (bFinite) return 1;
        }

        const aText = av === null || av === undefined ? '' : String(av);
        const bText = bv === null || bv === undefined ? '' : String(bv);
        return aText.localeCompare(bText, undefined, { numeric: true, sensitivity: 'base' }) * asc;
    }

    /**
     * @param {HtmlElementRoot} container @param {string} tableId @param {EntityColumn[]} columns @param {EntityRow[]} rows
     * @param {{ rowClassNameFn?: ((row: EntityRow) => string) | null | undefined, groupOf?: ((row: EntityRow) => string | null | undefined) | undefined, pageSize?: number | undefined, persist?: EntityTablePersist, flow?: boolean | undefined, signal?: AbortSignal | undefined }} [options]
     */
    _initEntityDataTable(container, tableId, columns, rows, options = {}) {
        const table = /** @type {HTMLTableElement | null} */ (container.querySelector(`table[data-entity-table-id="${tableId}"]`));
        if (!table) return;
        // options.flow: a long, narrow table flows into side-by-side blocks on a wide pane
        // (packages/ui/src/columns.mjs), and again after each sort or filter.
        const wrap = /** @type {HTMLElement | null} */ (table.closest('.catalogue-detail__table-wrap'));
        const flow = options.flow && wrap
            ? createTableFlow(wrap, { table, ...(options.signal ? { signal: options.signal } : {}) })
            : null;

        const headers = [...table.querySelectorAll('thead th[data-leaf-col-idx]')];
        // The table's markup (_buildEntityTableMarkup) has its body.
        const tbody = /** @type {HTMLTableSectionElement} */ (table.querySelector('tbody'));
        // Sort, filters, body chip and depth live in options.persist when the page keeps them
        // (M10), so they survive a re-render and Back; otherwise in a throwaway object.
        const persist = options.persist || {};
        if (!(persist.filters instanceof Map)) persist.filters = new Map();
        if (!persist.sort) persist.sort = { key: null, dir: 'default' };
        const pageSize = Number(options.pageSize) || 0;
        /**
         * @type {{ filters: Map<string, Set<string>>, sort: { key: string | null, dir: string }, activeMenu: HTMLElement | null,
         *   activeMenuBtn: HTMLElement | null, documentClickHandler: ((event: MouseEvent) => void) | null, filteredRows: EntityRow[] }}
         */
        const state = {
            filters: persist.filters,
            sort: persist.sort,
            activeMenu: null,
            activeMenuBtn: null,
            documentClickHandler: null,
            filteredRows: [...rows]
        };

        const closeMenu = () => {
            if (state.activeMenu) state.activeMenu.remove();
            if (state.activeMenuBtn) state.activeMenuBtn.classList.remove('election-th-btn--open');
            if (state.documentClickHandler) {
                document.removeEventListener('click', state.documentClickHandler);
                state.documentClickHandler = null;
            }
            state.activeMenu = null;
            state.activeMenuBtn = null;
        };

        const renderRows = () => {
            // A long table shows its first rows and a button for the rest, rather than building
            // every row of a 2,000-candidate party at once.
            const shown = pageSize && !persist.showAll ? state.filteredRows.slice(0, pageSize) : state.filteredRows;
            tbody.innerHTML = this._renderEntityTableRows(columns, shown, options.rowClassNameFn);
            const more = container.querySelector(`[data-entity-table-more="${tableId}"]`);
            if (more) more.remove();
            if (shown.length < state.filteredRows.length) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'cn-link catalogue-detail__show-all';
                button.dataset['entityTableMore'] = tableId;
                button.textContent = `Show all ${siteNumber(state.filteredRows.length)}`;
                button.addEventListener('click', () => {
                    persist.showAll = true;
                    renderRows();
                    /** @type {HTMLElement | null | undefined} */ (tbody.rows[shown.length]?.querySelector('a, button'))?.focus();
                });
                // After the blocks when the table is flowed into several.
                (wrap?.closest('.cg-columns') || wrap)?.after(button);
            }
            headers.forEach((th, idx) => {
                const btn = /** @type {ViewElement | null} */ (th.querySelector('[data-table-filter-sort-btn]'));
                if (!btn) return;
                const column = /** @type {import("./ui-controller-types.js").EntityColumn} */ (columns[idx]);
                const filtered = state.filters.has(column.key) && (state.filters.get(column.key)?.size ?? 0) > 0;
                const sorted = state.sort.key === column.key && state.sort.dir !== 'default';
                btn.classList.toggle('election-th-btn--active', filtered || sorted);
                if (sorted && state.sort.dir === 'asc') btn.innerHTML = '&#8593;';
                else if (sorted && state.sort.dir === 'desc') btn.innerHTML = '&#8595;';
                else btn.innerHTML = '&#8645;';
            });
            flow?.update();
        };

        const applyState = () => {
            let visible = rows.filter((row) => {
                if (persist.group && typeof options.groupOf === 'function' && options.groupOf(row) !== persist.group) return false;
                for (const [key, selected] of state.filters.entries()) {
                    if (!(selected instanceof Set) || selected.size === 0) continue;
                    const column = columns.find((entry) => entry.key === key);
                    if (!column) continue;
                    if (!selected.has(this._getEntityTableFilterValue(row, column))) return false;
                }
                return true;
            });

            if (state.sort.key && state.sort.dir !== 'default') {
                const column = columns.find((entry) => entry.key === state.sort.key);
                if (column) {
                    visible = [...visible].sort((a, b) => {
                        const cmp = this._compareEntityTableValues(a, b, column, state.sort.dir);
                        return cmp !== 0 ? cmp : rows.indexOf(a) - rows.indexOf(b);
                    });
                }
            }

            state.filteredRows = visible;
            renderRows();
        };

        /** @param {EntityColumn} column @param {HTMLElement} anchorBtn */
        const openMenuForColumn = (column, anchorBtn) => {
            closeMenu();
            /** @type {ColumnKind} */
            const kind = column.kind || 'text';
            const optionsList = [...new Set(rows.map((row) => this._getEntityTableFilterValue(row, column)))]
                .sort((a, b) => compareColumnValues(kind, a, b));
            const current = state.filters.get(column.key);
            const selected = new Set(current instanceof Set ? current : optionsList);
            const sortItems = columnSortActions(kind)
                .map((item) => `<button type="button" class="election-filter-menu__action" data-action="${item.action}">${item.label}</button>`).join('');

            const menu = document.createElement('div');
            menu.className = 'election-filter-menu';
            menu.innerHTML = `
                ${sortItems}
                <button type="button" class="election-filter-menu__action" data-action="reset-sort">Reset Sort</button>
                <div class="election-filter-menu__divider"></div>
                <input type="search" class="election-filter-menu__search" placeholder="Search values..." aria-label="Search values">
                <div class="election-filter-menu__row">
                    <button type="button" class="election-filter-menu__mini" data-action="select-all">Select All</button>
                    <button type="button" class="election-filter-menu__mini" data-action="deselect-all">Deselect All</button>
                </div>
                <div class="election-filter-menu__values" data-role="values"></div>
                <div class="election-filter-menu__row election-filter-menu__row--footer">
                    <button type="button" class="election-filter-menu__mini" data-action="clear-filter">Clear Filter</button>
                    <button type="button" class="election-filter-menu__mini election-filter-menu__mini--primary" data-action="apply">Apply</button>
                </div>
            `;
            document.body.appendChild(menu);
            state.activeMenu = menu;
            state.activeMenuBtn = anchorBtn;
            anchorBtn.classList.add('election-th-btn--open');

            const rect = anchorBtn.getBoundingClientRect();
            const menuWidth = 248;
            const margin = 8;
            const scrollX = window.scrollX || window.pageXOffset || 0;
            const scrollY = window.scrollY || window.pageYOffset || 0;
            const preferredLeft = scrollX + rect.right - menuWidth;
            const maxLeft = scrollX + window.innerWidth - menuWidth - margin;
            menu.style.left = `${Math.max(scrollX + margin, Math.min(preferredLeft, maxLeft))}px`;

            const menuHeight = menu.offsetHeight || 320;
            const belowTop = scrollY + rect.bottom + 4;
            const aboveTop = scrollY + rect.top - menuHeight - 4;
            const viewportBottom = scrollY + window.innerHeight - margin;
            const viewportTop = scrollY + margin;
            const fitsBelow = belowTop + menuHeight <= viewportBottom;
            const fitsAbove = aboveTop >= viewportTop;
            menu.style.top = `${(fitsBelow || !fitsAbove) ? belowTop : aboveTop}px`;

            // The menu's own markup, just written.
            const valuesHost = /** @type {HTMLElement} */ (menu.querySelector('[data-role="values"]'));
            const renderValues = (needle = '') => {
                const q = needle.trim().toLowerCase();
                valuesHost.innerHTML = '';
                optionsList
                    .filter((value) => columnValueMatches(kind, value, q))
                    .forEach((value) => {
                        const item = document.createElement('label');
                        item.className = 'election-filter-menu__value';
                        item.innerHTML = `<input type="checkbox" ${selected.has(value) ? 'checked' : ''}><span>${this.escapeHtml(columnValueLabel(kind, value) || '(Blank)')}</span>`;
                        const cb = /** @type {HTMLInputElement} */ (item.querySelector('input'));
                        cb.addEventListener('change', () => {
                            if (cb.checked) selected.add(value);
                            else selected.delete(value);
                        });
                        valuesHost.appendChild(item);
                    });
            };
            renderValues();

            const search = /** @type {HTMLInputElement | null} */ (menu.querySelector('.election-filter-menu__search'));
            search?.addEventListener('input', () => renderValues(search.value || ''));
            menu.addEventListener('click', (event) => {
                const btn = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('button[data-action]'));
                if (!btn) return;
                const action = btn.dataset['action'];
                if (action === 'sort-asc') {
                    state.sort.key = column.key;
                    state.sort.dir = 'asc';
                    applyState();
                    closeMenu();
                } else if (action === 'sort-desc') {
                    state.sort.key = column.key;
                    state.sort.dir = 'desc';
                    applyState();
                    closeMenu();
                } else if (action === 'reset-sort') {
                    state.sort.key = null;
                    state.sort.dir = 'default';
                    applyState();
                    closeMenu();
                } else if (action === 'select-all') {
                    optionsList.forEach((value) => selected.add(value));
                    renderValues(search?.value || '');
                } else if (action === 'deselect-all') {
                    selected.clear();
                    renderValues(search?.value || '');
                } else if (action === 'clear-filter') {
                    state.filters.delete(column.key);
                    applyState();
                    closeMenu();
                } else if (action === 'apply') {
                    if (selected.size === 0 || selected.size === optionsList.length) state.filters.delete(column.key);
                    else state.filters.set(column.key, new Set(selected));
                    applyState();
                    closeMenu();
                }
            });

            state.documentClickHandler = (event) => {
                if (!state.activeMenu) return;
                if (state.activeMenu.contains(/** @type {Node | null} */ (event.target))) return;
                if (state.activeMenuBtn && state.activeMenuBtn.contains(/** @type {Node | null} */ (event.target))) return;
                closeMenu();
            };
            document.addEventListener('click', state.documentClickHandler);
        };

        /** @type {ViewElement[]} */ (headers).forEach((th, idx) => {
            const leafIndex = Number(th.dataset['leafColIdx']);
            const column = columns[Number.isFinite(leafIndex) ? leafIndex : idx];
            if (!column) return;
            const leafLabel = th.dataset['leafLabel'] || column.label;
            th.innerHTML = '';
            const wrap = document.createElement('div');
            wrap.className = 'election-th-controls';
            const labelSpan = document.createElement('span');
            labelSpan.className = 'election-th-label';
            labelSpan.textContent = leafLabel;
            wrap.appendChild(labelSpan);

            const actions = document.createElement('span');
            actions.className = 'election-th-actions';
            const menuBtn = document.createElement('button');
            menuBtn.type = 'button';
            menuBtn.className = 'election-th-btn';
            menuBtn.setAttribute('data-table-filter-sort-btn', '1');
            menuBtn.setAttribute('aria-label', `Sort or filter by ${leafLabel}`);
            menuBtn.setAttribute('title', `Sort or filter by ${leafLabel}`);
            menuBtn.innerHTML = '&#8645;';
            menuBtn.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                // A click on the copy of this button in another block of a flowed table opens
                // the menu by that copy.
                const anchor = takeProxyAnchor(menuBtn) || menuBtn;
                if (state.activeMenu && state.activeMenuBtn === anchor) closeMenu();
                else openMenuForColumn(column, anchor);
            });
            actions.appendChild(menuBtn);
            wrap.appendChild(actions);
            th.appendChild(wrap);
        });

        applyState();
    }

    /**
     * A detail page's table with its controls: chips that keep one body's elections (Dáil,
     * Westminster, ...) when a history spans several, and, where the rows have them, a switch
     * for the changes since the previous election (M2: the party table was 21 columns, most of
     * them empty, 1,373px wide in a 485px pane). A column that is empty on every row is left
     * out (H1), as is a change column until the switch is on.
     *
     * spec: { tableId, columns, rows, caption, rowClassNameFn, groupBy, pageSize, persist }.
     * persist keeps the reader's sort, filters, chip and switch for Back (M10).
     */
    /** @param {HtmlElementRoot} host @param {EntityTableSpec} spec */
    _mountEntityTable(host, spec) {
        const persist = spec.persist || {};
        /** @param {unknown} value */
        const esc = (value) => this.escapeHtml(value);
        /** @param {EntityColumn} column @param {EntityRow} row */
        const valueOf = (column, row) => (column.getValue ? column.getValue(row) : row[column.key]);
        /** @param {unknown} value */
        const filled = (value) => value !== null && value !== undefined && value !== '' && !(typeof value === 'number' && Number.isNaN(value));
        /** @type {Map<string, number>} */
        const groupCounts = new Map();
        if (typeof spec.groupBy === 'function') {
            for (const row of spec.rows) {
                const group = spec.groupBy(row);
                if (group) groupCounts.set(group, (groupCounts.get(group) || 0) + 1);
            }
        }
        const known = [...BODY_GROUP_ORDER, 'General elections', 'By-elections'];
        /** @param {string} group */
        const order = (group) => {
            const at = known.indexOf(group);
            return at < 0 ? known.length : at;
        };
        const groups = [...groupCounts.keys()].sort((a, b) => order(a) - order(b) || a.localeCompare(b));
        if (persist.group && !groupCounts.has(persist.group)) persist.group = '';
        const hasChanges = spec.columns.some((column) => column.delta && spec.rows.some((row) => filled(valueOf(column, row))));
        /** This drawing of the table: a chip or the switch draws it afresh and ends the last one's flow. @type {AbortController | null} */
        let drawing = null;
        const render = () => {
            drawing?.abort();
            drawing = new AbortController();
            const pageSignal = this._detailViewAbort?.signal;
            const current = drawing;
            pageSignal?.addEventListener('abort', () => current.abort(), { once: true, signal: current.signal });
            const columns = spec.columns
                .filter((column) => !column.delta || persist.showChanges)
                .filter((column) => !column.optional || spec.rows.some((row) => filled(valueOf(column, row))));
            const chips = groups.length > 1
                ? `<div class="catalogue-detail__table-chips" role="group" aria-label="Show only">
                    ${['', ...groups].map((group) => `<button type="button" class="catalogue-detail__chip" data-table-group="${esc(group)}" aria-pressed="${String((persist.group || '') === group)}">${esc(group || 'All')} <span class="catalogue-detail__chip-count">${siteNumber(group ? /** @type {number} */ (groupCounts.get(group)) : spec.rows.length)}</span></button>`).join('')}
                </div>`
                : '';
            const toggle = hasChanges
                ? `<label class="catalogue-detail__changes-toggle"><input type="checkbox" data-table-changes${persist.showChanges ? ' checked' : ''}> Show changes since the previous election</label>`
                : '';
            host.innerHTML = `${chips || toggle ? `<div class="catalogue-detail__table-controls">${chips}${toggle}</div>` : ''}${this._buildEntityTableMarkup(spec.tableId, columns, { caption: spec.caption, cards: spec.cards })}`;
            this._initEntityDataTable(host, spec.tableId, columns, spec.rows, {
                rowClassNameFn: spec.rowClassNameFn,
                groupOf: spec.groupBy,
                pageSize: spec.pageSize,
                persist,
                flow: spec.flow,
                signal: drawing.signal
            });
            /** @type {NodeListOf<ViewElement>} */ (host.querySelectorAll('[data-table-group]')).forEach((button) => {
                button.addEventListener('click', () => {
                    persist.group = button.dataset['tableGroup'] || '';
                    persist.showAll = false;
                    render();
                    host.querySelector(`[data-table-group="${CSS.escape(persist.group)}"]`)?.focus();
                });
            });
            host.querySelector('[data-table-changes]')?.addEventListener('change', (event) => {
                // The switch is a checkbox.
                persist.showChanges = /** @type {HTMLInputElement} */ (event.target).checked;
                render();
                host.querySelector('[data-table-changes]')?.focus();
            });
        };
        render();
    }

    /** @param {unknown} value @param {number} [precision] @param {string} [suffix] */
    _formatEntityDelta(value, precision = 0, suffix = '') {
        if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) {
            return '<span class="catalogue-detail__delta catalogue-detail__delta--neutral">—</span>';
        }
        const numeric = Number(value);
        if (numeric === 0) {
            // No change, said as such: a dash would read as "not known".
            return '<span class="catalogue-detail__delta catalogue-detail__delta--neutral">0</span>';
        }
        const cls = numeric > 0 ? 'catalogue-detail__delta--positive' : 'catalogue-detail__delta--negative';
        const magnitude = Math.abs(numeric).toLocaleString(undefined, {
            minimumFractionDigits: precision,
            maximumFractionDigits: precision
        });
        const sign = numeric > 0 ? '+' : '-';
        return `<span class="catalogue-detail__delta ${cls}">${sign}${magnitude}${suffix}</span>`;
    }

    /** @param {unknown} value */
    _formatEntityRankDelta(value) {
        if (value === null || value === undefined || Number.isNaN(Number(value)) || Number(value) === 0) {
            return '<span class="catalogue-detail__rank-delta catalogue-detail__rank-delta--neutral">-</span>';
        }
        const numeric = Number(value);
        const direction = numeric > 0 ? 'up' : 'down';
        const triangle = numeric > 0 ? '&#9650;' : '&#9660;';
        return `<span class="catalogue-detail__rank-delta catalogue-detail__rank-delta--${direction}">${triangle} ${Math.abs(numeric)}</span>`;
    }

    /** @param {Array<{ constituency?: string, mapLayerYear?: string | number, level?: string, body?: string, date?: string, elected?: boolean }>} [entries] */
    _renderConstituencyEntryList(entries = []) {
        if (!Array.isArray(entries) || entries.length === 0) return '-';
        return entries.map((entry) => {
            const showYear = entry.constituency && entry.constituency !== 'Northern Ireland' && entry.mapLayerYear;
            const label = `${entry.constituency || '-'}${showYear ? ` (${entry.mapLayerYear})` : ''}`;
            const link = `
                <a href="#"
                    class="catalogue-detail__entity-link catalogue-detail__entity-link--text catalogue-detail__entity-link--constituency"
                    data-election-constituency-feature="1"
                    data-election-constituency-level="${this.escapeHtml(entry.level || 'dea')}"
                    data-election-constituency-body="${this.escapeHtml(entry.body || '')}"
                    data-election-constituency-date="${this.escapeHtml(entry.date || '')}"
                    data-election-constituency-name="${this.escapeHtml(entry.constituency || '')}">
                    ${this.escapeHtml(label)}
                </a>`;
            return entry.elected ? `<strong>${link}</strong>` : link;
        }).join(', ');
    }

    /**
     * Formatters for the detail pages. A figure the record does not carry renders as a dash,
     * never as 0 or 0.00% (UX review 2026-10-31, H1): the pages once said every party had won
     * "0.00%" of seats because a missing total was coerced to zero.
     */
    _entityFormatters() {
        const dash = '—';
        /** @param {unknown} value */
        const fmt = (value) => (hasNumber(value) ? this.formatNumber(Math.round(Number(value)), 0) : dash);
        /** @param {unknown} value @param {number} [digits] */
        const pct = (value, digits = 1) => (hasNumber(value) ? `${Number(value).toFixed(digits)}%` : dash);
        /** @param {unknown} n */
        const ord = (n) => {
            if (!hasNumber(n) || Number(n) <= 0) return dash;
            const num = Number(n);
            if (num % 10 === 1 && num % 100 !== 11) return `${num}st`;
            if (num % 10 === 2 && num % 100 !== 12) return `${num}nd`;
            if (num % 10 === 3 && num % 100 !== 13) return `${num}rd`;
            return `${num}th`;
        };
        return { dash, fmt, pct, ord };
    }

    /** The detail view, shown in place of the list, with the pane's controls brought up to date. */
    _revealCatalogueDetailView() {
        const detailView = document.getElementById('catalogueDetailView');
        const listView = document.getElementById('catalogueListView');
        const nav = document.getElementById('catalogueNav');
        if (!detailView || !listView || !nav) return null;
        nav.classList.remove('hidden');
        listView.classList.add('hidden');
        detailView.classList.remove('hidden');
        this.catalogueView = 'detail';
        // What the page before started (a flowed table's resize observer) ends with it (R8).
        this._detailViewAbort?.abort();
        this._detailViewAbort = new AbortController();
        // A page is a region named by its heading (M9), so a screen reader can find and skip it.
        detailView.setAttribute('role', 'region');
        detailView.setAttribute('aria-labelledby', 'catalogueDetailHeading');
        this.updateCatalogueNavButtons();
        this.updateCatalogueHomeButton();
        return detailView;
    }

    _catalogueScroller() {
        return this._cataloguePane || /** @type {HtmlRoot} */ (document).querySelector('.pane__content[data-tab-content="catalogue"]');
    }

    /**
     * Where the reader was on the page being left: its scroll and each table's sort, filters,
     * body chip and depth, so Back returns to the same place rather than to the top of a
     * 200-row table with the sort undone (UX review 2026-10-31, M10).
     */
    _rememberDetailViewState() {
        const key = this._currentDetailViewKey;
        if (!key) return;
        const detailView = document.getElementById('catalogueDetailView');
        if (!detailView || detailView.classList.contains('hidden')) return;
        const state = this._detailViewStates.get(key) || { tables: {} };
        state.scrollTop = this._catalogueScroller()?.scrollTop || 0;
        this._detailViewStates.set(key, state);
        // Only the last few pages are worth remembering.
        // More than 30 entries: the map has a first key.
        if (this._detailViewStates.size > 30) this._detailViewStates.delete(/** @type {string} */ (this._detailViewStates.keys().next().value));
    }

    /** The state object for a page about to render: the remembered one when returning to it,
     * otherwise a fresh one. Tables keep their state in it as the reader changes them. */
    /** @param {string} key @param {boolean} restore @returns {DetailViewState} */
    _detailViewStateFor(key, restore) {
        if (!this._detailViewStates) this._detailViewStates = new Map();
        let state = restore ? this._detailViewStates.get(key) : null;
        if (!state) {
            state = { tables: {}, scrollTop: 0 };
            this._detailViewStates.set(key, state);
        }
        this._currentDetailViewKey = key;
        return state;
    }

    /** After a page renders: its scroll (restored, or the top) and focus on its heading (M9). */
    /** @param {HtmlElementRoot} detailView @param {DetailViewState} viewState @param {{ restoreState?: boolean, focus?: boolean }} [options] */
    _settleDetailView(detailView, viewState, options = {}) {
        const pane = this._catalogueScroller();
        pane?.scrollTo({ top: options.restoreState ? (viewState.scrollTop || 0) : 0, behavior: 'auto' });
        if (options.focus !== false) {
            const heading = detailView.querySelector('#catalogueDetailHeading');
            heading?.focus({ preventScroll: true });
        }
        this.updateCatalogueNavButtons();
    }

    /**
     * The page shell for a party, person or constituency before (or instead of) its data (UX
     * review 2026-10-31, H6): its name at once with a skeleton while it loads, then -- if the
     * record cannot be had -- a message saying so with Retry and a way to look in Browse, or,
     * for a name more than one person shares, a choice between them.
     *
     * info: { kind, key, label, typeLabel, state: 'loading'|'error'|'missing'|'choice', choices,
     *         browseUrl, retry }
     */
    /** @param {EntityPlaceholderInfo} [info] @param {{ addToHistory?: boolean }} [options] */
    showElectionEntityPlaceholder(info = {}, { addToHistory = true } = {}) {
        if (!info.kind || !info.key) return;
        this._rememberDetailViewState();
        const detailId = this.createElectionEntityDetailId(info.kind, info.key);
        const activeTabId = this._getActivePaneTabId();
        if (addToHistory) {
            const current = this.catalogueHistory[this.catalogueHistoryIndex];
            if (!(current?.type === 'election-entity-detail' && current.detailId === detailId)) {
                this._pushCatalogueTabHistoryIfNeeded(activeTabId);
                this._pushCatalogueHistoryEntry({ type: 'election-entity-detail', detailId });
            }
        }
        if (activeTabId !== 'catalogue') this.showTab('catalogue');
        const detailView = this._revealCatalogueDetailView();
        if (!detailView) return;
        this._currentDetailViewKey = detailId;
        const label = info.label || info.key;
        const state = ENTITY_PLACEHOLDER.check(info.state || 'loading');
        /** @param {unknown} value */
        const esc = (value) => this.escapeHtml(value);
        let body = '';
        if (state === 'loading') {
            body = `<div class="catalogue-detail__skeleton" aria-hidden="true">
                <span class="catalogue-detail__skeleton-line catalogue-detail__skeleton-line--wide"></span>
                <span class="catalogue-detail__skeleton-grid"><span></span><span></span><span></span><span></span></span>
                <span class="catalogue-detail__skeleton-line"></span>
                <span class="catalogue-detail__skeleton-line"></span>
                <span class="catalogue-detail__skeleton-line catalogue-detail__skeleton-line--short"></span>
            </div>
            <p class="catalogue-detail__status" role="status">Loading ${esc(label)}…</p>`;
        } else if (state === 'choice') {
            body = `<p class="catalogue-detail__status" role="status">More than one person called ${esc(label)} stood. Which one?</p>
                <ul class="catalogue-detail__choices">${(info.choices || []).map((choice) => `<li>
                    <a href="#" class="catalogue-detail__entity-link catalogue-detail__entity-link--text" data-election-entity-detail-kind="candidate" data-election-entity-detail-key="${esc(choice.key)}">${esc(choice.name)}</a>
                    ${choice.subtitle ? `<span class="catalogue-detail__muted">${esc(choice.subtitle)}</span>` : ''}
                </li>`).join('')}</ul>`;
        } else {
            const message = state === 'missing'
                ? `No record of ${esc(label)} was found.`
                : `${esc(label)} could not be loaded. Check the connection and try again.`;
            body = `<p class="catalogue-detail__status catalogue-detail__status--error" role="alert">${message}</p>
                <div class="catalogue-detail__page-actions">
                    ${typeof info.retry === 'function' ? '<button type="button" class="btn btn--sm catalogue-detail__retry">Retry</button>' : ''}
                    ${info.browseUrl ? `<a class="catalogue-detail__browse-link" href="${esc(info.browseUrl)}">Search for it in Browse</a>` : ''}
                </div>`;
        }
        detailView.setAttribute('aria-busy', state === 'loading' ? 'true' : 'false');
        detailView.innerHTML = `
            <div class="catalogue-detail__card">
                <div class="catalogue-detail__color" style="background-color: #888"></div>
                <h2 class="catalogue-detail__name" id="catalogueDetailHeading" tabindex="-1">${esc(label)}</h2>
                <div class="catalogue-detail__date">${esc(info.typeLabel || '')}</div>
            </div>
            ${body}`;
        // The Retry button is drawn only when info.retry is a function.
        detailView.querySelector('.catalogue-detail__retry')?.addEventListener('click', () => /** @type {() => void} */ (info.retry)());
        this._bindEntityDetailClicks(detailView);
        if (state !== 'loading') {
            /** @type {HTMLElement | null} */ (detailView.querySelector('#catalogueDetailHeading'))?.focus({ preventScroll: true });
        } else {
            this._catalogueScroller()?.scrollTo({ top: 0, behavior: 'auto' });
        }
        this.updateCatalogueNavButtons();
    }

    /** One click handler for every link on a detail page: elections, constituencies, parties and
     * people. Installed once per render, replacing the previous page's. */
    /** @param {HtmlElementRoot & { _entityDetailClickHandler?: (event: MouseEvent) => Promise<void> }} detailView */
    _bindEntityDetailClicks(detailView) {
        if (detailView._entityDetailClickHandler) {
            detailView.removeEventListener('click', detailView._entityDetailClickHandler);
        }
        detailView._entityDetailClickHandler = async (event) => {
            const electionLink = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('[data-election-body][data-election-date]'));
            if (electionLink) {
                event.preventDefault();
                this.onElectionEntityElectionOpen?.({
                    key: electionLink.dataset['electionKey'] || '',
                    body: /** @type {string} */ (electionLink.dataset['electionBody']),
                    date: /** @type {string} */ (electionLink.dataset['electionDate']),
                    constituency: electionLink.dataset['electionConstituency'] || null
                });
                return;
            }
            const constituencyLink = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('[data-election-constituency-feature="1"]'));
            if (constituencyLink) {
                event.preventDefault();
                await this.onOpenElectionConstituencyFeature?.({
                    body: /** @type {string} */ (constituencyLink.dataset['electionConstituencyBody']),
                    date: /** @type {string} */ (constituencyLink.dataset['electionConstituencyDate']),
                    constituency: /** @type {string} */ (constituencyLink.dataset['electionConstituencyName']),
                    level: constituencyLink.dataset['electionConstituencyLevel'] || 'dea'
                });
                return;
            }
            const entityLink = /** @type {ViewElement | null} */ (/** @type {Element} */ (event.target).closest('[data-election-entity-detail-kind][data-election-entity-detail-key]'));
            if (!entityLink) return;
            event.preventDefault();
            if (typeof this.onOpenElectionEntityDetail === 'function') {
                await this.onOpenElectionEntityDetail(
                    /** @type {string} */ (entityLink.dataset['electionEntityDetailKind']),
                    /** @type {string} */ (entityLink.dataset['electionEntityDetailKey']),
                    entityLink.dataset['entityLabel'] || /** @type {string} */ (entityLink.textContent).replace(/\s+/g, ' ').trim()
                );
                return;
            }
            const nextDetailId = this.createElectionEntityDetailId(
                /** @type {string} */ (entityLink.dataset['electionEntityDetailKind']),
                /** @type {string} */ (entityLink.dataset['electionEntityDetailKey'])
            );
            this.showElectionEntityDetailInCatalogue(nextDetailId, true);
        };
        detailView.addEventListener('click', detailView._entityDetailClickHandler);
    }

    /** Link and cell renderers shared by the person, party, constituency and feature pages. */
    _entityRenderers() {
        /** @param {unknown} value */
        const esc = (value) => this.escapeHtml(value);
        const { dash } = this._entityFormatters();
        /** @param {EntityRow} row @param {unknown} label @param {boolean} [includeConstituency] */
        const renderElectionLink = (row, label, includeConstituency = false) => `<a href="#"
                class="catalogue-detail__entity-link catalogue-detail__entity-link--text"
                data-election-key="${esc(row.electionKey || '')}"
                data-election-body="${esc(row.electionBodyForOpen || row.body || '')}"
                data-election-date="${esc(row.date || '')}"
                ${includeConstituency && row.constituency ? `data-election-constituency="${esc(row.constituency)}"` : ''}>${esc(label)}</a>`;
        /** @param {string} kind @param {unknown} key @param {unknown} label */
        const renderEntityLink = (kind, key, label) => (key
            ? `<a href="#" class="catalogue-detail__entity-link catalogue-detail__entity-link--text" data-election-entity-detail-kind="${esc(kind)}" data-election-entity-detail-key="${esc(key)}">${esc(label)}</a>`
            : esc(label || dash));
        /** @param {string | null | undefined} key */
        const renderPartyLink = (key) => (key
            ? `<a href="#" class="catalogue-detail__entity-link catalogue-detail__entity-link--text" data-election-entity-detail-kind="party" data-election-entity-detail-key="${esc(key)}">${partyLabelHtml(key, esc)}</a>`
            : dash);
        /** @param {EntityRow} row */
        const renderLeadingParty = (row) => {
            if (!row?.winnerParty) return dash;
            const colour = esc(row.winnerColour || MAP_COLOURS.noResult);
            return `<span class="catalogue-detail__leading-party"><span class="catalogue-detail__leading-party-tab" style="background:${colour}"></span>${renderPartyLink(row.winnerParty)}</span>`;
        };
        /** @param {EntityRow} row */
        const renderDeaList = (row) => {
            const deas = row?.districtElectoralAreas || [];
            if (!deas.length) return dash;
            const links = deas.map((dea) => renderEntityLink('dea', dea, dea)).join(', ');
            return `<details class="catalogue-detail__inline-list">
                    <summary class="catalogue-detail__inline-list-toggle">Show DEAs (${deas.length})</summary>
                    <div class="catalogue-detail__inline-list-body">${links}</div>
                </details>`;
        };
        /** @param {EntityRow} row */
        const renderElectedNames = (row) => {
            const names = row?.electedNames || [];
            if (!names.length) return dash;
            return names.map((person) => (hasNumber(person.personId)
                ? renderEntityLink('candidate', String(person.personId), person.name)
                : renderEntityLink('candidate', `${person.name}|${person.party || ''}|${row.date || ''}`, person.name))).join(', ');
        };
        return { esc, renderElectionLink, renderEntityLink, renderPartyLink, renderLeadingParty, renderDeaList, renderElectedNames };
    }

    /**
     * The history table of a constituency, DEA or council (on its own page, and on a map
     * feature's page). The leading party is the one with the most votes, summed over its
     * candidates (H3); "Valid poll" is the contest's, not a candidate's (M5).
     */
    /** @param {string} kind @returns {EntityColumn[]} */
    _areaHistoryColumns(kind) {
        const { fmt, pct } = this._entityFormatters();
        const r = this._entityRenderers();
        /** @type {EntityColumn} */
        const date = { key: 'date', label: 'Date', kind: 'date', getValue: (row) => row.date, render: (row) => r.esc(formatElectionDate(row.date || '')) };
        /** @type {EntityColumn} */
        const election = { key: 'electionDisplayName', label: 'Election', kind: 'text', getValue: (row) => row.electionDisplayName, render: (row) => r.renderElectionLink(row, row.electionDisplayName, kind !== 'lgd') };
        /** @type {EntityColumn} */
        const leading = { key: 'winnerParty', label: 'Leading party (votes)', kind: 'text', getValue: (row) => row.winnerParty, render: (row) => r.renderLeadingParty(row) };
        /** @type {EntityColumn} */
        const votes = { key: 'winnerVotes', label: 'Party votes', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['winnerVotes'], render: (row) => fmt(row['winnerVotes']) };
        /** @type {EntityColumn} */
        const share = { key: 'winnerPct', label: 'Party share', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['winnerPct'], render: (row) => pct(row['winnerPct']) };
        /** @type {EntityColumn} */
        const valid = { key: 'validVotes', label: 'Valid poll', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['validVotes'], render: (row) => fmt(row['validVotes']) };
        /** @type {EntityColumn} */
        const seats = { key: 'seats', label: 'Seats', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['seats'], render: (row) => fmt(row['seats']) };
        /** @type {EntityColumn} */
        const elected = { key: 'electedNames', label: 'Elected', kind: 'text', optional: true, getValue: (row) => (row.electedNames || []).map((person) => person.name).join(', ') || null, render: (row) => r.renderElectedNames(row) };
        if (kind === 'lgd') {
            return [
                date, election,
                { key: 'deaCount', label: 'DEAs', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['deaCount'], render: (row) => fmt(row['deaCount']) },
                { key: 'districtElectoralAreas', label: 'District Electoral Areas', kind: 'text', optional: true, getValue: (row) => (row.districtElectoralAreas || []).join(', ') || null, render: (row) => r.renderDeaList(row) },
                leading, votes, share, valid, seats
            ];
        }
        /** @type {EntityColumn[]} */
        const columns = [date, election];
        if (kind === 'dea') {
            columns.push({ key: 'localGovernmentDistrict', label: 'Council', kind: 'text', optional: true, getValue: (row) => row.localGovernmentDistrict || null, render: (row) => r.renderEntityLink('lgd', row.localGovernmentDistrict, row.localGovernmentDistrict) });
        }
        columns.push(leading, votes, share, elected, valid, seats);
        return columns;
    }

    /** One table section of an entity page: its heading, any notes, and the host its table mounts in. */
    /** @param {string} title @param {string} tableId @param {string} [html] @param {string} [attrs] */
    _entityTableSection(title, tableId, html = '', attrs = '') {
        return `<section class="catalogue-detail__section" aria-labelledby="${tableId}-h"${attrs}>
                <h3 class="catalogue-detail__section-title" id="${tableId}-h">${title}</h3>
                ${html || ''}<div data-entity-table-host="${tableId}"></div>
            </section>`;
    }

    /**
     * A party page's candidate list: { html, table }. While it loads (entry.candidatesLoading, 11 Nov
     * 2026: the page no longer waits for it) the section says so and is busy, and
     * refreshElectionEntityPartyCandidates() puts the list in its place.
     */
    /** @param {EntityDetail} entry @returns {{ html: string, table: EntityTableSpec | null }} */
    _partyCandidatesSection(entry) {
        const { dash, fmt } = this._entityFormatters();
        const r = this._entityRenderers();
        const esc = r.esc;
        /** @param {string} title @param {string} tableId @param {string} [html] @param {string} [attrs] */
        const tableSection = (title, tableId, html, attrs) => this._entityTableSection(title, tableId, html, attrs);
        if (entry.candidatesLoading) {
            return {
                html: tableSection('Candidates', 'catalogue-party-candidates-table', '<p class="catalogue-detail__note" role="status">Loading the candidates…</p>', ' data-party-candidates-loading="1" aria-busy="true"'),
                table: null
            };
        }
        const candidates = (entry.candidateSummaries || []).map((row, idx) => ({ ...row, candidateRank: idx + 1 }));
        /** @type {EntityColumn[]} */
        const candidateColumns = [
            { key: 'candidateRank', label: '#', kind: 'ordinal', align: 'num', getValue: (row) => row['candidateRank'], render: (row) => fmt(row['candidateRank']) },
            { key: 'name', label: 'Candidate', kind: 'text', getValue: (row) => row.name, render: (row) => r.renderEntityLink('candidate', row.personId, row.name) },
            { key: 'timesStood', label: 'Contests', kind: 'numeric', align: 'num', getValue: (row) => row['timesStood'], render: (row) => fmt(row['timesStood']) },
            { key: 'timesElected', label: 'Won', kind: 'numeric', align: 'num', getValue: (row) => row['timesElected'], render: (row) => fmt(row['timesElected']) },
            { key: 'totalFirstPrefs', label: 'Votes (1st pref.)', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['totalFirstPrefs'], render: (row) => fmt(row['totalFirstPrefs']) },
            { key: 'years', label: 'Years', kind: 'year', getValue: (row) => yearRange(row.firstYear, row.lastYear) || null, render: (row) => esc(yearRange(row.firstYear, row.lastYear) || dash) },
            { key: 'byGroup', label: 'Won / stood by body', kind: 'text', getValue: (row) => (row.byGroup || []).map((g) => `${g.group} ${g.won}/${g.stood}`).join(' · ') || null, render: (row) => esc((row.byGroup || []).map((g) => `${g.group} ${g.won}/${g.stood}`).join(' · ') || dash) },
            {
                key: 'constituencies',
                label: 'Stood in',
                kind: 'text',
                optional: true,
                getValue: (row) => (row.constituencyGroups || []).map((g) => g.label).join(', ') || null,
                render: (row) => esc((row.constituencyGroups || []).map((g) => `${g.label} ${g.years}`).join(' · ') || dash)
            }
        ];
        const capNote = entry.candidatesCapped
            ? `<p class="catalogue-detail__note">The first ${fmt(candidates.length)} people found; the party has more. ${entry.browseUrl ? `<a href="${esc(entry.browseUrl)}">The full record is in Browse</a>.` : ''}</p>`
            : '';
        const listNote = entry.listEntriesLeftOut
            ? `<p class="catalogue-detail__note">${fmt(entry.listEntriesLeftOut)} party-list ${entry.listEntriesLeftOut === 1 ? 'entry' : 'entries'} (such as the 1996 Forum's regional lists) ${entry.listEntriesLeftOut === 1 ? 'is' : 'are'} not a person and ${entry.listEntriesLeftOut === 1 ? 'is' : 'are'} left out.</p>`
            : '';
        const html = tableSection(entry.candidatesCapped ? `Candidates (first ${fmt(candidates.length)})` : `Candidates (${fmt(candidates.length)})`, 'catalogue-party-candidates-table', capNote + listNote);
        return { html, table: { tableId: 'catalogue-party-candidates-table', columns: candidateColumns, rows: candidates, caption: `${entry.name}: candidates`, pageSize: 50, cards: true } };
    }

    /**
     * Put a party page's candidate list in place of its loading note once the list has arrived,
     * if that page is still the one shown. The rest of the page, its scroll and its other tables'
     * state are left as they are. Returns whether it did.
     */
    /** @param {EntityDetail | null | undefined} entry */
    refreshElectionEntityPartyCandidates(entry) {
        const detailView = document.getElementById('catalogueDetailView');
        if (!entry || entry.candidatesLoading || !detailView || this.catalogueView !== 'detail') return false;
        if (!this._currentDetailViewKey || this._electionEntityDetailCache?.get(this._currentDetailViewKey) !== entry) return false;
        const section = detailView.querySelector('[data-party-candidates-loading]');
        if (!section) return false;
        const part = this._partyCandidatesSection(entry);
        const holder = document.createElement('div');
        holder.innerHTML = part.html.trim();
        const fresh = holder.firstElementChild;
        if (!fresh) return false;
        section.replaceWith(fresh);
        if (part.table) {
            const host = /** @type {ViewElement | null} */ (fresh.querySelector(`[data-entity-table-host="${part.table.tableId}"]`));
            const viewState = this._detailViewStates?.get(this._currentDetailViewKey);
            /** @type {EntityTablePersist} */
            let persist = {};
            if (viewState) {
                if (!viewState.tables[part.table.tableId]) viewState.tables[part.table.tableId] = {};
                persist = /** @type {import("./ui-controller-types.js").EntityTablePersist} */ (viewState.tables[part.table.tableId]);
            }
            if (host) this._mountEntityTable(host, { ...part.table, persist });
        }
        return true;
    }

    /** @param {string | Partial<EntityDetail>} detailOrId @param {boolean} [addToHistory] @param {{ restoreState?: boolean, focus?: boolean }} [options] */
    showElectionEntityDetailInCatalogue(detailOrId, addToHistory = true, options = {}) {
        const detailId = typeof detailOrId === 'string'
            ? detailOrId
            : this.cacheElectionEntityDetailEntry(detailOrId);
        // A null id (an entity with no kind or key) finds nothing, as the test below expects.
        const entry = this._electionEntityDetailCache?.get(/** @type {string} */ (detailId));
        if (!entry || !detailId) return;
        const activeTabId = this._getActivePaneTabId();

        if (addToHistory) {
            const current = this.catalogueHistory[this.catalogueHistoryIndex];
            if (current?.type === 'election-entity-detail' && current.detailId === detailId) {
                this.updateCatalogueNavButtons();
                this.updateCatalogueHomeButton();
                return;
            }
            this._pushCatalogueTabHistoryIfNeeded(activeTabId);
            this._pushCatalogueHistoryEntry({ type: 'election-entity-detail', detailId });
        }

        if (activeTabId !== 'catalogue') {
            this.showTab('catalogue');
        }
        if (this._currentDetailViewKey !== detailId) this._rememberDetailViewState();
        const detailView = this._revealCatalogueDetailView();
        if (!detailView) return;
        const viewState = this._detailViewStateFor(detailId, Boolean(options.restoreState));

        const { dash, fmt, pct, ord } = this._entityFormatters();
        const r = this._entityRenderers();
        const esc = r.esc;
        const isCandidate = entry.kind === 'candidate';
        const isParty = entry.kind === 'party';
        const isArea = entry.kind === 'constituency' || entry.kind === 'dea' || entry.kind === 'lgd';
        const years = yearRange(entry.firstYear ?? entry.metrics?.firstYear, entry.lastYear ?? entry.metrics?.lastYear);

        // ---------------------------------------------------------------- heading
        // As a map's Details page heads it (owner, 28 Nov 2026): the colour, the name, party and
        // years, life dates, and the headline figures on one line beneath, not four big cards.
        // A person's latest party is a link to its page (the summary's Party row went: it said
        // the same, follow-up of 28 Nov 2026), unless they stood for several.
        const subtitleParts = isCandidate
            ? [entry.latestParty
                ? `<a href="#" class="catalogue-detail__entity-link catalogue-detail__entity-link--text" data-election-entity-detail-kind="party" data-election-entity-detail-key="${esc(entry.latestParty)}">${esc(partyFullName(entry.latestParty))}</a>`
                : 'Independent', esc(years)]
            : (isParty
                ? [entry.shortName && entry.shortName !== entry.name ? entry.shortName : '', 'Political party', years]
                : [entry.subtitle || '', years]).map((part) => esc(part));
        const lifeDates = isCandidate && (entry.born || entry.died)
            ? `<div class="catalogue-detail__life">${entry.born ? `Born ${esc(formatDisplayDate(entry.born))}` : ''}${entry.born && entry.died ? ' · ' : ''}${entry.died ? `Died ${esc(formatDisplayDate(entry.died))}` : ''}</div>`
            : '';

        // ---------------------------------------------------------------- headline figures
        // Only figures the record has; one with nothing to say is left out.
        /** @type {Array<{ label: string, value: unknown, subtext: string }>} */
        const metrics = [];
        /** @param {string} label @param {unknown} value @param {string} [subtext] */
        const card = (label, value, subtext = '') => {
            if (value === null || value === undefined || value === '' || value === dash) return;
            metrics.push({ label, value, subtext });
        };
        if (isCandidate) {
            card('Contests', fmt(entry.stoodCount));
            card('Won', fmt(entry.electedCount));
            card('Votes (1st pref.)', entry.firstPrefs === null ? null : fmt(entry.firstPrefs));
            card('Constituencies', fmt((entry.constituencyGroups || []).length));
        } else if (isParty) {
            for (const headline of entry.headlineCards || []) card(headline.label, headline.value, headline.subtext);
            card('Linked elections', fmt(entry.relatedElectionCount));
            card('Years', years || null);
        } else if (isArea) {
            const m = entry.metrics || {};
            card('Elections', fmt(m.elections), m.byElections ? `incl. ${m.byElections} by-election${m.byElections === 1 ? '' : 's'}` : '');
            card('Contested', years || null);
            if (entry.kind === 'lgd') card('DEAs', fmt(m.deas), 'at the latest election');
            if (entry.kind === 'dea') card('Councils', fmt(m.districts));
            card('Latest leading party', m.latestLeadingParty ? partyFullName(m.latestLeadingParty) : null, m.latestDate ? formatElectionDate(m.latestDate) : '');
        }
        const figuresHtml = metrics.length ? `<dl class="catalogue-detail__figures">${metrics.map((m) => `
            <div class="catalogue-detail__figure"><dt>${esc(m.label)}</dt><dd>${esc(m.value)}${m.subtext ? ` <span class="catalogue-detail__muted">(${esc(m.subtext)})</span>` : ''}</dd></div>`).join('')}</dl>` : '';

        // ---------------------------------------------------------------- summary list
        /** @param {string} label @param {string} valueHtml */
        const fact = (label, valueHtml) => (valueHtml ? `<dt>${esc(label)}</dt><dd>${valueHtml}</dd>` : '');
        let summaryHtml = '';
        // A person's summary sits in the heading's card, under the figures (follow-up of 28 Nov
        // 2026: on a phone it came after every card).
        let cardFactsHtml = '';
        let footerHtml = '';
        if (isCandidate) {
            // Each constituency once, with its years (M3); the record's ids in the footer.
            const constituencies = (entry.constituencyGroups || []).map((group) => {
                const level = group.latest?.electionType === 'Local' ? 'dea' : 'constituency';
                const link = group.name === 'Northern Ireland' || !group.latest?.body
                    ? esc(group.label)
                    : `<a href="#" class="catalogue-detail__entity-link catalogue-detail__entity-link--text" data-election-entity-detail-kind="${level}" data-election-entity-detail-key="${esc(group.name)}">${esc(group.label)}</a>`;
                const text = `${link} <span class="catalogue-detail__muted">${esc(group.years)}</span>`;
                return `<li>${group.elected ? `<strong>${text}</strong>` : text}</li>`;
            }).join('');
            const parties = (entry.parties || []).map((party) => r.renderPartyLink(party)).join(', ');
            const profiles = (entry.officialProfiles || []).map((profile) => `<li><a href="${esc(profile.url)}" target="_blank" rel="noopener noreferrer">${esc(profile.source || profile.label || profile.url)}</a></li>`).join('');
            cardFactsHtml = `<dl class="catalogue-detail__facts catalogue-detail__facts--card">
                ${(entry.parties?.length ?? 0) > 1 || !entry.latestParty ? fact((entry.parties?.length ?? 0) > 1 ? 'Parties' : 'Party', parties) : ''}
                ${fact('Constituencies', constituencies ? `<ul class="catalogue-detail__inline-items" aria-label="Constituencies, those won in bold">${constituencies}</ul>` : '')}
                ${fact('Gender', esc(genderLabel(entry.gender)))}
                ${fact('Official records', profiles ? `<ul class="catalogue-detail__inline-items catalogue-detail__inline-items--links">${profiles}</ul>` : '')}
            </dl>`;
            footerHtml = `<footer class="catalogue-detail__footer">
                ${entry.lifeSource ? `<p class="catalogue-detail__note">Born and died: ${esc(entry.lifeSource)}.</p>` : ''}
                ${entry.gender && entry.genderSource ? `<p class="catalogue-detail__note">Gender: ${esc(entry.genderSource)}.</p>` : ''}
                <details class="catalogue-detail__technical">
                    <summary>Technical details</summary>
                    <dl class="catalogue-detail__facts catalogue-detail__facts--small">
                        ${fact('Person ID', esc(entry.personId || dash))}
                        ${fact('Record', `<span class="catalogue-detail__meta-value--mono">${esc(entry.slug || entry.key || '')}</span>`)}
                    </dl>
                </details>
            </footer>`;
        } else if (!isParty && entry.metrics?.latestElected?.length) {
            const latestRow = { electedNames: entry.metrics.latestElected };
            summaryHtml = `<dl class="catalogue-detail__facts">${fact(`Elected at the ${entry.metrics.latestElection || 'latest election'}`, r.renderElectedNames(latestRow))}</dl>`;
        } else if (isParty && (entry.knownAliases || []).length) {
            const names = [...new Set([...(entry.observedNames || []), ...(entry.knownAliases || [])])].filter((name) => name !== entry.name && name !== entry.shortName);
            if (names.length) {
                footerHtml = `<footer class="catalogue-detail__footer">
                    <details class="catalogue-detail__technical">
                        <summary>Also written as (${names.length})</summary>
                        <p class="catalogue-detail__note">${names.map(esc).join(' · ')}</p>
                    </details>
                </footer>`;
            }
        }

        // ---------------------------------------------------------------- tables
        /** @param {EntityRow} row */
        const byElectionRow = (row) => (row.isByElection ? 'catalogue-detail__entity-row--by-election' : '');
        /** @type {EntityTableSpec[]} */
        const tables = [];
        /** @param {string} title @param {string} tableId @param {string} [html] */
        const tableSection = (title, tableId, html) => this._entityTableSection(title, tableId, html);
        /**
         * Votes and share in one column, "1,574 · 2.5%" (owner, 28 Nov 2026); sorted and filtered
         * by the votes.
         * @param {string} votesKey @param {string} shareKey @returns {EntityColumn}
         */
        const votesAndShare = (votesKey, shareKey) => ({
            key: votesKey,
            label: 'Votes · %',
            kind: 'numeric',
            align: 'num',
            optional: true,
            getValue: (row) => row[votesKey],
            render: (row) => {
                const votes = hasNumber(row[votesKey]) ? fmt(row[votesKey]) : '';
                const share = hasNumber(row[shareKey]) ? pct(row[shareKey]) : '';
                if (!votes && !share) return dash;
                return `${votes || dash}${share ? ` <span class="catalogue-detail__muted">· ${share}</span>` : ''}`;
            }
        });
        /**
         * The Election column with shorter names (owner, 28 Nov 2026): the Date column has the
         * year and the Constituency column the place, so "1983 UK general election in Northern
         * Ireland" is "UK general election"; the full name is the link's title, and a name two
         * elections of one day would share stays whole (shortElectionLabels).
         * @param {EntityRow[]} rows @param {boolean} includeConstituency @returns {EntityColumn}
         */
        const shortElectionColumn = (rows, includeConstituency) => {
            const electionLabel = shortElectionLabels(rows);
            return {
                key: 'electionDisplayName',
                label: 'Election',
                kind: 'text',
                getValue: (row) => row.electionDisplayName,
                filterValue: (row) => electionLabel(row),
                render: (row) => {
                    const label = electionLabel(row);
                    const link = r.renderElectionLink(row, label, includeConstituency);
                    return label === row.electionDisplayName ? link : link.replace('<a href="#"', `<a href="#" title="${esc(row.electionDisplayName)}"`);
                }
            };
        };
        let sectionsHtml = '';
        if (isParty) {
            const history = entry.historyRows || [];
            /** @param {EntityRow} row */
            const changeTitle = (row) => (row.comparedWith ? `Change since ${row.comparedWith}` : '');
            /** @param {string} key @param {string} label @param {number} [precision] @param {string} [suffix] @returns {EntityColumn} */
            const delta = (key, label, precision = 0, suffix = '') => ({
                key, label, kind: 'numeric', align: 'num', optional: true, delta: true,
                getValue: (row) => row[key],
                render: (row) => `<span title="${esc(changeTitle(row))}">${this._formatEntityDelta(row[key], precision, suffix)}</span>`
            });
            /** @type {EntityColumn[]} */
            const partyHistoryColumns = [
                { key: 'date', label: 'Date', kind: 'date', getValue: (row) => row.date, render: (row) => esc(formatElectionDate(row.date || '')) },
                shortElectionColumn(history, false),
                { key: 'electionType', label: 'Type', kind: 'text', getValue: (row) => row.electionType || null, render: (row) => esc(row.electionType || dash) },
                { key: 'rank', label: 'Rank', kind: 'ordinal', align: 'num', optional: true, getValue: (row) => row['rank'], render: (row) => ord(row['rank']) },
                { key: 'stood', label: 'Stood', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['stood'], render: (row) => fmt(row['stood']) },
                delta('stoodDelta', '± stood'),
                { key: 'elected', label: 'Seats', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['elected'], render: (row) => fmt(row['elected']) },
                delta('electedDelta', '± seats'),
                { key: 'totalSeats', label: 'Of', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['totalSeats'], render: (row) => fmt(row['totalSeats']) },
                { key: 'seatPct', label: '% seats', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['seatPct'], render: (row) => pct(row['seatPct']) },
                { key: 'constituenciesContested', label: 'Constituencies', kind: 'numeric', align: 'num', optional: true, getValue: (row) => row['constituenciesContested'], render: (row) => fmt(row['constituenciesContested']) },
                votesAndShare('firstPrefs', 'validVotePct'),
                delta('firstPrefsDelta', '± votes'),
                delta('validVotePctDelta', '± share', 1, '%')
            ];
            sectionsHtml += tableSection(`Election history (${history.length})`, 'catalogue-party-history-table');
            tables.push({ tableId: 'catalogue-party-history-table', columns: partyHistoryColumns, rows: history, caption: `${entry.name}: elections contested`, rowClassNameFn: byElectionRow, groupBy: (row) => row.bodyGroup, pageSize: 60, cards: true });

            const candidatesPart = this._partyCandidatesSection(entry);
            sectionsHtml += candidatesPart.html;
            if (candidatesPart.table) tables.push(candidatesPart.table);
        } else if (isCandidate) {
            const appearances = entry.appearances || [];
            /**
             * The result. Which contest and which win this was ("7th contest (4th Westminster),
             * 6th win (3rd Westminster)") is the result's title and is read to a screen reader:
             * these were the Contest and Win columns, numbered in date order, so the Date sort
             * orders them too (follow-up of 28 Nov 2026: the table fits a 564px pane).
             * @param {EntityRow} row
             */
            const resultHtml = (row) => {
                const type = row.electionType || '';
                /** @param {unknown} overall @param {unknown} inBody @param {string} noun */
                const nth = (overall, inBody, noun) => (overall ? `${ord(overall)} ${noun}${inBody ? ` (${ord(inBody)}${type ? ` ${type}` : ''})` : ''}` : '');
                const detail = [nth(row['overallStandingNumber'], row['bodyStandingNumber'], 'contest'), nth(row['overallElectedNumber'], row['bodyElectedNumber'], 'win')].filter(Boolean).join(', ');
                const title = [row.statusSource && row.statusSource !== row.status ? `As the source puts it: ${row.statusSource}.` : '', detail].filter(Boolean).join(' ');
                return `<span${title ? ` title="${esc(title)}"` : ''}>${esc(row.status || dash)}</span>${detail ? `<span class="visually-hidden">: ${esc(detail)}</span>` : ''}`;
            };
            // One party all along is the heading's; several are named in the Constituency cell
            // ("DUP · North Antrim"), not a column of their own, so the table fits a 564px pane.
            const oneParty = new Set(appearances.map((row) => row.party || '')).size <= 1;
            /** @type {EntityColumn[]} */
            const candidateHistoryColumns = [
                { key: 'date', label: 'Date', kind: 'date', getValue: (row) => row.date, render: (row) => esc(formatElectionDate(row.date || '')) },
                shortElectionColumn(appearances, true),
                {
                    key: 'constituency',
                    label: 'Constituency',
                    kind: 'text',
                    getValue: (row) => row.constituency,
                    render: (row) => {
                        const party = oneParty ? '' : `${row.party ? r.renderPartyLink(row.party) : 'Independent'} <span class="catalogue-detail__muted">·</span> `;
                        const label = row.constituency || dash;
                        if (!row.constituency || !row.body || !row.date || row.constituency === 'Northern Ireland') return party + esc(label);
                        // Whole, on one line where it fits (a narrow column cut "Longford Westmeath" in two).
                        return party + renderElectionConstituencyFeatureLink(row.body, row.date, row.constituency, row.constituency, 'election-cell-wrap election-cell-wrap--full', row.electionType === 'Local' ? 'dea' : 'constituency');
                    }
                },
                { key: 'status', label: 'Result', kind: 'text', getValue: (row) => row.status || null, render: resultHtml },
                votesAndShare('firstPref', 'firstPrefPct')
            ];
            sectionsHtml += tableSection(`Election history (${appearances.length})`, 'catalogue-candidate-history-table');
            tables.push({ tableId: 'catalogue-candidate-history-table', columns: candidateHistoryColumns, rows: appearances, caption: `${entry.name}: elections stood in`, rowClassNameFn: byElectionRow, groupBy: (row) => row.bodyGroup, cards: true, flow: true });
        } else {
            const rows = entry.historyRows || [];
            const tableId = `catalogue-${entry.kind}-history-table`;
            sectionsHtml += tableSection(`Election history (${rows.length})`, tableId);
            // The same shorter election names as a person's history.
            const columns = this._areaHistoryColumns(entry.kind).map((column) => (column.key === 'electionDisplayName' ? shortElectionColumn(rows, entry.kind !== 'lgd') : column));
            tables.push({ tableId, columns, rows, caption: `${entry.name}: elections`, rowClassNameFn: byElectionRow, groupBy: (row) => (row.isByElection ? 'By-elections' : 'General elections'), cards: true });
        }

        // On a phone the history comes straight after the heading, and the summary list after it
        // (M2): the table is what the page is for.
        const browseLink = entry.browseUrl
            ? `<div class="cn cn-detail-actions catalogue-detail__page-actions" role="group" aria-label="${esc(entry.name || '')}: actions"><div class="cn-actions">
                <a class="cn-btn catalogue-detail__browse-link" href="${esc(entry.browseUrl)}">${catalogueIcon('file-text')}<span>${isCandidate || isParty ? 'Open full record in Browse' : 'Find it in Browse'}</span></a>
            </div></div>`
            : '';
        detailView.setAttribute('aria-busy', 'false');
        detailView.innerHTML = `
            <div class="catalogue-detail__card catalogue-detail__card--entity">
                <div class="catalogue-detail__color" style="background-color: ${esc(entry.colour || MAP_COLOURS.swatch)}"></div>
                <h2 class="catalogue-detail__name" id="catalogueDetailHeading" tabindex="-1">${esc(isCandidate ? (entry.name || entry.personId) : entry.name)}</h2>
                <div class="catalogue-detail__date">${subtitleParts.filter(Boolean).join(' · ')}</div>
                ${lifeDates}
                ${figuresHtml}
                ${cardFactsHtml}
            </div>
            ${browseLink}
            <div class="catalogue-detail__body catalogue-detail__body--entity">
                ${summaryHtml ? `<div class="catalogue-detail__summary">${summaryHtml}</div>` : ''}
                <div class="catalogue-detail__sections">${sectionsHtml}</div>
            </div>
            ${footerHtml}
        `;

        for (const spec of tables) {
            const host = /** @type {ViewElement | null} */ (detailView.querySelector(`[data-entity-table-host="${spec.tableId}"]`));
            if (!viewState.tables[spec.tableId]) viewState.tables[spec.tableId] = {};
            if (host) this._mountEntityTable(host, { ...spec, persist: /** @type {import("./ui-controller-types.js").EntityTablePersist} */ (viewState.tables[spec.tableId]) });
        }
        this._bindEntityDetailClicks(detailView);
        this._settleDetailView(detailView, viewState, options);
    }

    /** @param {Geometry | null | undefined} geometry */
    calculateGeodesicMetrics(geometry) {
        /** @type {{ area: number | null, perimeter: number | null }} */
        const result = { area: null, perimeter: null };

        // A geometry collection has no coordinates, and measures nothing.
        if (!geometry || !(/** @type {{ coordinates?: unknown }} */ (geometry)).coordinates) return result;

        const R = 6371; // Earth radius in km

        try {
            if (geometry.type === 'Polygon') {
                const coords = /** @type {import("geojson").Position[]} */ (geometry.coordinates[0]);
                result.area = this.calculatePolygonArea(coords, R);
                result.perimeter = this.calculatePolygonPerimeter(coords, R);
            } else if (geometry.type === 'MultiPolygon') {
                let totalArea = 0;
                let totalPerimeter = 0;

                geometry.coordinates.forEach(polygon => {
                    const coords = /** @type {import("geojson").Position[]} */ (polygon[0]);
                    totalArea += this.calculatePolygonArea(coords, R);
                    totalPerimeter += this.calculatePolygonPerimeter(coords, R);
                });

                result.area = totalArea;
                result.perimeter = totalPerimeter;
            }
        } catch (e) {
            console.warn('[UIController] Error calculating geodesic metrics:', e);
        }

        return result;
    }

    /** @param {number[][]} coords @param {number} R */
    calculatePolygonArea(coords, R) {
        // Spherical excess formula (Shoelace for spherical coordinates)
        let total = 0;

        for (let i = 0; i < coords.length - 1; i++) {
            const lon1 = /** @type {number} */ (/** @type {number[]} */ (coords[i])[0]) * Math.PI / 180;
            const lat1 = /** @type {number} */ (/** @type {number[]} */ (coords[i])[1]) * Math.PI / 180;
            const lon2 = /** @type {number} */ (/** @type {number[]} */ (coords[i + 1])[0]) * Math.PI / 180;
            const lat2 = /** @type {number} */ (/** @type {number[]} */ (coords[i + 1])[1]) * Math.PI / 180;

            total += (lon2 - lon1) * (2 + Math.sin(lat1) + Math.sin(lat2));
        }

        return Math.abs(total * R * R / 2);
    }

    /** @param {number[][]} coords @param {number} R */
    calculatePolygonPerimeter(coords, R) {
        // Haversine formula for each segment
        let total = 0;

        for (let i = 0; i < coords.length - 1; i++) {
            const [lon1, lat1] = /** @type {[number, number]} */ (/** @type {number[]} */ (coords[i]));
            const [lon2, lat2] = /** @type {[number, number]} */ (/** @type {number[]} */ (coords[i + 1]));

            const dLat = (lat2 - lat1) * Math.PI / 180;
            const dLon = (lon2 - lon1) * Math.PI / 180;
            const lat1Rad = lat1 * Math.PI / 180;
            const lat2Rad = lat2 * Math.PI / 180;

            const a = Math.sin(dLat / 2) ** 2 +
                Math.cos(lat1Rad) * Math.cos(lat2Rad) * Math.sin(dLon / 2) ** 2;
            const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

            total += R * c;
        }

        return total;
    }

    /** @param {unknown} num @param {number | null} [precision] */
    formatNumber(num, precision = null) {
        if (typeof num !== 'number' || isNaN(num)) return String(num);

        // Handle small numbers
        if (Math.abs(num) < 0.0001 && num !== 0) {
            return '< 0.0001';
        }

        // Use explicit precision if provided
        if (precision !== null) {
            return num.toLocaleString(undefined, {
                minimumFractionDigits: precision,
                maximumFractionDigits: precision
            });
        }

        // Use locale-aware formatting with appropriate precision
        if (Math.abs(num) >= 0.01) {
            return num.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            });
        } else {
            return num.toLocaleString(undefined, {
                minimumFractionDigits: 4,
                maximumFractionDigits: 4
            });
        }
    }

    /** @param {unknown} value */
    formatDisplayValue(value) {
        if (typeof value === 'number' && Number.isFinite(value)) {
            if (Math.abs(value) >= 1000) {
                return siteNumber(value);
            }
            return String(value);
        }
        if (value === null || value === undefined) return '';
        return String(value);
    }

    /** @param {string | undefined} mapId @param {{ loadedIds?: string[] }} [options] */
    isMapLoadedState(mapId, options = {}) {
        if (!mapId) return false;

        if (typeof this.onCheckMapLoaded === 'function') {
            try {
                return !!this.onCheckMapLoaded(mapId);
            } catch (err) {
                // Fall through to loadedIds fallback below.
            }
        }

        return !!options.loadedIds?.includes(mapId);
    }

    /** @param {boolean} isLoaded @param {boolean} [isBusy] */
    getLoadButtonIcon(isLoaded, isBusy = false) {
        // A spinner while the layer is loading or unloading. Some layers take several
        // seconds -- a 214 MB PMTiles archive fetched over range requests is not instant --
        // and until now the button sat on '+' throughout, so the only feedback that a click
        // had registered was the map eventually changing. That reads as a dead control, and
        // invites a second click on a load that is already running.
        if (isBusy) {
            return '<svg class="load-btn__spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9" stroke-linecap="round"/></svg>';
        }
        if (isLoaded) {
            return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
        }
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
    }

    // Which layers have a load or unload in flight. Keyed by map id rather than held on the
    // button, because a load re-renders the catalogue -- syncCatalogueMapState() runs part
    // way through -- and the button element the user clicked is often replaced before the
    // work finishes. Anything that repaints a load button consults this, so the spinner
    // survives a re-render instead of flicking back to '+' halfway through.
    /** @param {string} mapId */
    isLoadTogglePending(mapId) {
        return Boolean(mapId) && Boolean(this._pendingLoadToggles?.has(mapId));
    }

    // true when the in-flight operation is an unload. Stored per map id because the
    // direction is fixed for the operation while `isLoaded` changes underneath it.
    /** @param {string} mapId */
    isPendingUnload(mapId) {
        return Boolean(this._pendingLoadToggles?.get(mapId));
    }

    /** @param {string} mapId */
    loadButtonSelector(mapId) {
        const id = CSS.escape(mapId);
        return `.load-btn[data-map-id="${id}"], .c1-load-btn[data-map-id="${id}"]`;
    }

    /** @param {HTMLElement & { disabled?: boolean }} btn a load button @param {boolean} isLoaded @param {boolean} isBusy */
    applyLoadButtonVisual(btn, isLoaded, isBusy) {
        // Skip if already correct. The observer below reacts to DOM changes, and rewriting
        // innerHTML unconditionally would retrigger it in a loop.
        const hasSpinner = Boolean(btn.querySelector('.load-btn__spinner'));
        if (hasSpinner !== isBusy) btn.innerHTML = this.getLoadButtonIcon(isLoaded, isBusy);
        btn.classList.toggle('load-btn--busy', isBusy);
        btn.disabled = isBusy;
        if (isBusy) btn.setAttribute('aria-busy', 'true');
        else btn.removeAttribute('aria-busy');
        // While busy the tooltip describes the operation in flight, which is fixed for the
        // duration. It must not be derived from whether the layer is loaded right now: that
        // flips to true part way through a load, which had the button reading
        // "Unloading..." while it was still loading.
        if (isBusy) {
            btn.title = this._pendingLoadToggles?.get(btn.dataset['mapId']) ? 'Unloading...' : 'Loading...';
        } else {
            btn.title = isLoaded ? 'Unload' : 'Load';
        }
    }

    // Paint every button for this map id immediately, so the spinner appears on click
    // rather than after the first await yields.
    /** @param {string} mapId @param {boolean} isBusy @param {boolean} isLoaded */
    setLoadButtonBusy(mapId, isBusy, isLoaded) {
        if (!this._pendingLoadToggles) this._pendingLoadToggles = new Map();
        if (isBusy) this._pendingLoadToggles.set(mapId, Boolean(isLoaded));
        else this._pendingLoadToggles.delete(mapId);

        /** @type {HtmlRoot} */ (document).querySelectorAll(this.loadButtonSelector(mapId)).forEach((btn) => {
            this.applyLoadButtonVisual(btn, isLoaded, isBusy);
        });
        this.syncPendingLoadObserver();
    }

    /**
     * Keep the spinner on through a re-render.
     *
     * A load rebuilds catalogue markup while it runs, and a dozen separate render sites
     * emit these buttons from getLoadButtonIcon(isLoaded) with no knowledge of pending
     * state. Any of them replaces the spinner with a '+' or 'X' mid-flight -- which is
     * exactly what happened: the button flipped to 'X' about 50ms after the click and
     * stayed there while the layer was still loading.
     *
     * Rather than thread busy state through every render site -- and require the next one
     * ever added to remember -- this watches for replaced buttons and re-applies. It is
     * attached only while something is pending and disconnected as soon as the set empties,
     * so it costs nothing in the normal case.
     */
    syncPendingLoadObserver() {
        const pending = this._pendingLoadToggles;
        if (!pending || pending.size === 0) {
            this._pendingLoadObserver?.disconnect();
            this._pendingLoadObserver = null;
            return;
        }
        if (this._pendingLoadObserver) return;
        this._pendingLoadObserver = new MutationObserver(() => {
            // The observer runs only while toggles are pending.
            for (const mapId of /** @type {Map<string, boolean>} */ (this._pendingLoadToggles).keys()) {
                const isLoaded = this.isMapLoadedState(mapId, this._lastMapListOptions);
                /** @type {HtmlRoot} */ (document).querySelectorAll(this.loadButtonSelector(mapId)).forEach((btn) => {
                    this.applyLoadButtonVisual(btn, isLoaded, true);
                });
                // T1-01: the replacement node is what needs focus, so restore here too --
                // this observer fires precisely when the old button was swapped out.
                this.restoreLoadButtonFocus(mapId);
            }
        });
        this._pendingLoadObserver.observe(document.body, { childList: true, subtree: true });
    }

    /**
     * Run a load or unload with the button showing a spinner until it settles.
     *
     * Guards against a second click while one is in flight: the button is disabled, but a
     * keyboard activation or a duplicate handler can still arrive, and loading the same
     * layer twice concurrently is not harmless.
     *
     * The finally block is what matters most -- if a load throws, the spinner must not be
     * left turning forever. The final state is read back from isMapLoadedState rather than
     * assumed, so a failed load correctly falls back to '+' instead of showing an X for a
     * layer that never arrived.
     */
    /** @param {string} mapId @param {boolean} isLoaded */
    async handleLoadToggle(mapId, isLoaded) {
        if (!mapId || this.isLoadTogglePending(mapId)) return;
        const handler = isLoaded ? this.onMapUnload : this.onMapLoad;
        if (!handler) return;

        // T1-01: a load rebuilds the catalogue markup, so the focused button node is
        // discarded and focus falls to <body> -- dropping a keyboard user at the top of a
        // ~198-stop tab order. Record whether this map's button held focus so it can be
        // restored to the replacement node.
        const hadFocus = Boolean(document.activeElement
            && document.activeElement.matches?.(this.loadButtonSelector(mapId)));
        this._loadFocusMapId = hadFocus ? mapId : null;

        // T1-02: the live regions were byte-identical before, during and after a
        // 16-second load, so a screen-reader user got silence. Reuse the same announcer
        // the copy-URL button already uses.
        const label = this.layerLabelForAnnounce(mapId);
        this.announce(isLoaded ? `Removing ${label}` : `Loading ${label}`);

        this.setLoadButtonBusy(mapId, true, isLoaded);
        try {
            await handler(mapId);
        } catch (error) {
            console.error(`[catalogue] ${isLoaded ? 'unload' : 'load'} failed for ${mapId}`, error);
        } finally {
            // onCheckMapLoaded asks the map controller directly and is the more reliable
            // answer where it is wired; isMapLoadedState reads catalogue-side state.
            const settled = this.onCheckMapLoaded
                ? Boolean(this.onCheckMapLoaded(mapId))
                : this.isMapLoadedState(mapId, this._lastMapListOptions);
            this.setLoadButtonBusy(mapId, false, settled);
            this.applyLoadedStateToRows(mapId, settled);

            // T1-02: announce the outcome, read back from settled rather than assumed --
            // so a load that never arrived says so instead of claiming success. This also
            // gives the user-visible half of T0-05 without depending on map.on('error'),
            // which the PMTiles protocol never fires.
            //
            // T0-05 completed: `settled` above is style membership, which is true the
            // moment the layer is added regardless of whether any tile arrives. On its
            // own it cannot tell "drawn" from "still waiting", so a twenty-second stall
            // announced "loaded" over a blank map -- a false success, which is worse than
            // silence. onCheckMapSettled reports how waitUntilSettled() actually ended,
            // giving the third state: gave up.
            const outcome = !isLoaded && this.onCheckMapSettled
                ? String(this.onCheckMapSettled(mapId) || 'unknown')
                : 'unknown';
            const gaveUp = settled && outcome === 'timeout';
            this.applyStalledStateToRows(mapId, gaveUp);
            if (isLoaded) {
                this.announce(settled ? `${label} could not be removed` : `${label} removed`);
            } else if (!settled) {
                this.announce(`${label} failed to load`);
            } else if (gaveUp) {
                this.announce(`${label} is taking too long. Its tiles have not arrived; it may appear blank. Use the layer's load button to try again.`);
            } else {
                this.announce(`${label} loaded`);
            }

            // T1-01: restore focus to the replacement button, if this map's button had it.
            this.restoreLoadButtonFocus(mapId);
            this._loadFocusMapId = null;
        }
    }

    /** Short human label for a map id, for announcements. Falls back to the id. */
    /** @param {string} mapId */
    layerLabelForAnnounce(mapId) {
        const map = dataService.getMapById?.(mapId);
        const name = map?.name || map?.['title'] || '';
        return String(name || mapId).replace(/\s+/g, ' ').trim();
    }

    /**
     * Put focus back on a load button after a re-render replaced it.
     *
     * preventScroll matters: without it the catalogue pane jumps to the row. Only ever
     * called when the button held focus beforehand, so a mouse-driven load does not
     * steal focus.
     */
    /** @param {string} mapId */
    restoreLoadButtonFocus(mapId) {
        if (!mapId || this._loadFocusMapId !== mapId) return;
        const btn = /** @type {HtmlRoot} */ (document).querySelector(this.loadButtonSelector(mapId));
        if (btn && btn.isConnected) btn.focus({ preventScroll: true });
    }

    // syncCatalogueMapState() normally repaints these, but it is only called by the app's
    // own load/unload callbacks. Toggling the row classes here too keeps the row highlight
    // in step for the paths that do not go through it.
    /**
     * T0-05's visible half. The announcement above reaches a screen-reader user; a
     * sighted user staring at an empty map gets nothing from it, so mark the row too.
     *
     * Separate from applyLoadedStateToRows because the two are orthogonal: a stalled
     * layer IS loaded (it is in the style) and must keep its loaded affordances --
     * unload, reorder, opacity. This adds "and nothing has drawn yet" on top.
     */
    /** @param {string} mapId @param {boolean} isStalled */
    applyStalledStateToRows(mapId, isStalled) {
        if (!mapId) return;
        /** @type {HtmlRoot} */ (document).querySelectorAll(`[data-map-id="${CSS.escape(mapId)}"]`).forEach((el) => {
            el.classList.toggle('map-row--stalled', Boolean(isStalled));
            if (isStalled) el.setAttribute('data-load-stalled', 'true');
            else el.removeAttribute('data-load-stalled');
        });
    }

    /** @param {string} mapId @param {boolean} isLoaded */
    applyLoadedStateToRows(mapId, isLoaded) {
        if (!mapId) return;
        const selector = `[data-map-id="${CSS.escape(mapId)}"]`;
        /** @type {NodeListOf<ViewElement>} */ (/** @type {HtmlRoot} */ (document).querySelectorAll(selector)).forEach((el) => {
            if (el.classList.contains('class-member')) el.classList.toggle('class-member--loaded', isLoaded);
            if (el.classList.contains('c1-grid-entry')) el.classList.toggle('c1-grid-entry--loaded', isLoaded);
            if (el.classList.contains('variant-item')) el.classList.toggle('variant-item--loaded', isLoaded);
        });
    }

    hideFeatureInfo() {
        const panel = document.getElementById('featureInfo');
        if (panel) panel.classList.add('hidden');
    }

    /** @param {string} _mapId @param {number} _progress */
    showLoadProgress(_mapId, _progress) {
        // Could show loading indicator - simplified for now
    }

    /**
     * @param {MapRecord[]} loadedMaps
     * @param {Map<string, boolean> | null | undefined} visibilityMap
     * @param {Map<string, { isPartial?: boolean, featureNames?: unknown[], featureItems: Array<{ index: string | number, name?: unknown, visible?: boolean }> }> | null | undefined} partialLayerInfo
     */
    updateActiveLayers(loadedMaps, visibilityMap, partialLayerInfo) {
        const container = /** @type {HtmlElementRoot | null} */ (document.getElementById('activeLayersList'));
        if (!container) return;

        // Preserve which opacity panels are open, so a re-render (e.g. from a
        // visibility toggle) doesn't collapse a panel the user has expanded.
        const openOpacityPanels = new Set(
            [...container.querySelectorAll('.active-layer-item__opacity-panel')]
                .filter((panel) => panel.style.display && panel.style.display !== 'none')
                .map((panel) => panel.dataset['mapId'])
        );

        if (!loadedMaps || loadedMaps.length === 0) {
            container.innerHTML = '<p class="text-muted text-sm">No layers loaded</p>';
            /** @type {string | null} */
            this._activeLayersHtml = null;
            return;
        }

        const html = loadedMaps.map(map => {
            const isVisible = visibilityMap?.get(map.id) ?? true;
            const partial = partialLayerInfo?.get(map.id);
            // The colour the layer is drawn in now: its load-order colour, or the reader's own.
            const color = mapController?.getLayerColour?.(map.id) || map.style?.color || MAP_COLOURS.layer;
            const authors = map.authors?.join(', ') || '';
            // The legend's name for the layer (its catalogue row and edition, "Counties, 1922"), so
            // the panel and the legend agree (Phelim Birch's notes, 19 Nov 2026).
            const layerTitle = this._catalogueNext?.mapLabel?.(map.id) || dataService.getMapDisplayTitle?.(/** @type {CatalogueMap} */ (map)) || map.name;
            // "1929 NI Parliament / 1929": the year under a title that already starts with it
            // cost every row a second line.
            const year = map.date ? this.getYear(map.date) : '';
            const date = year && !String(layerTitle).includes(String(year)) ? year : '';
            const featureRows = partial?.featureItems?.length
                ? (partial.featureItems || []).map((item) => `
                    <div class="active-layer-item__feature" data-map-id="${map.id}" data-feature-index="${item.index}">
                        <span class="active-layer-item__feature-name" title="${this.escapeHtml(item.name || `Feature ${item.index}`)}">${this.escapeHtml(item.name || `Feature ${item.index}`)}</span>
                        <div class="active-layer-item__feature-actions">
                            <button class="active-layer-item__feature-btn partial-visibility-btn" data-map-id="${map.id}" data-feature-index="${item.index}" title="${item.visible ? 'Hide feature' : 'Show feature'}">${item.visible ? 'Hide' : 'Show'}</button>
                            <button class="active-layer-item__feature-btn partial-unload-btn" data-map-id="${map.id}" data-feature-index="${item.index}" title="Unload feature">Unload</button>
                        </div>
                    </div>
                `).join('')
                : '';

            const isRaster = !!(map.files?.['image'] && !map.files?.fgb);
            const layerState = mapController?.getLayerState?.(map.id) || mapController?.layerStates?.get(map.id);
            const curStrokeOp = Math.round((layerState?._strokeOpacity ?? 1) * 100);
            const curFillOp = Math.round((layerState?._fillOpacity ?? (map.style?.fillOpacity ?? 0)) * 100);
            const curRasterOp = Math.round((layerState?._rasterOpacity ?? (map.opacity ?? 0.8)) * 100);

            const opacityRows = isRaster ? `
                <div class="active-layer-item__opacity">
                    <label class="active-layer-item__opacity-label">Opacity</label>
                    <input type="range" class="active-layer-item__slider raster-opacity-slider" data-map-id="${map.id}" aria-label="Opacity, ${this.escapeHtml(layerTitle)}" min="0" max="100" value="${curRasterOp}">
                    <div class="active-layer-item__opacity-val"><input type="number" class="active-layer-item__opacity-input raster-opacity-input" data-map-id="${map.id}" aria-label="Opacity percentage, ${this.escapeHtml(layerTitle)}" min="0" max="100" value="${curRasterOp}"><span>%</span></div>
                </div>` : `
                <div class="active-layer-item__opacity">
                    <label class="active-layer-item__opacity-label">Stroke</label>
                    <input type="range" class="active-layer-item__slider stroke-opacity-slider" data-map-id="${map.id}" aria-label="Stroke opacity, ${this.escapeHtml(layerTitle)}" min="0" max="100" value="${curStrokeOp}">
                    <div class="active-layer-item__opacity-val"><input type="number" class="active-layer-item__opacity-input stroke-opacity-input" data-map-id="${map.id}" aria-label="Stroke opacity percentage, ${this.escapeHtml(layerTitle)}" min="0" max="100" value="${curStrokeOp}"><span>%</span></div>
                </div>
                <div class="active-layer-item__opacity">
                    <label class="active-layer-item__opacity-label">Fill</label>
                    <input type="range" class="active-layer-item__slider fill-opacity-slider" data-map-id="${map.id}" aria-label="Fill opacity, ${this.escapeHtml(layerTitle)}" min="0" max="100" value="${curFillOp}">
                    <div class="active-layer-item__opacity-val"><input type="number" class="active-layer-item__opacity-input fill-opacity-input" data-map-id="${map.id}" aria-label="Fill opacity percentage, ${this.escapeHtml(layerTitle)}" min="0" max="100" value="${curFillOp}"><span>%</span></div>
                </div>`;
            // A boundary or point layer's colour can be changed here (Phelim Birch's notes, 19 Nov 2026);
            // the choice is kept with the layer's preferences until it is reset.
            const colourRow = !isRaster && /^#[0-9a-f]{6}$/i.test(color) && mapController?.setLayerColour ? `
                <div class="active-layer-item__opacity active-layer-item__colour">
                    <label class="active-layer-item__opacity-label" for="layerColour-${map.id}">Colour</label>
                    <input type="color" id="layerColour-${map.id}" class="active-layer-item__colour-input layer-colour-input" data-map-id="${map.id}" value="${color.toLowerCase()}" aria-label="Colour, ${this.escapeHtml(layerTitle)}">
                    <button type="button" class="active-layer-item__feature-btn layer-colour-reset" data-map-id="${map.id}" aria-label="Reset the colour of ${this.escapeHtml(layerTitle)}">Reset</button>
                </div>` : '';
            const opacityControls = `<div class="active-layer-item__opacity-panel" data-map-id="${map.id}" style="display:none;">${colourRow}${opacityRows}</div>`;

            return `
                <div class="active-layer-item ${isVisible ? '' : 'active-layer-item--hidden'}${partial?.isPartial ? ' active-layer-item--partial' : ''}" data-map-id="${map.id}" style="--layer-colour: ${color}" tabindex="0" title="Drag to reorder, or press the up or down arrow key" aria-label="${this.escapeHtml(layerTitle)}. Drag, or press the up or down arrow key, to reorder.">
                    <div class="active-layer-item__info">
                        <span class="active-layer-item__name">${this.escapeHtml(layerTitle)}</span>${isVisible ? '' : '<span class="active-layer-item__hidden-badge">Hidden</span>'}
                        ${authors || date || partial?.featureItems?.length ? `<span class="active-layer-item__meta">${authors}${authors && date ? ' · ' : ''}${date ? `<em>${date}</em>` : ''}${partial?.featureItems?.length ? `<span class="active-layer-item__partial-badge">${partial.featureNames?.length || partial.featureItems.length || 1} feature${(partial.featureNames?.length || partial.featureItems.length || 1) > 1 ? 's' : ''}</span>` : ''}</span>` : ''}
                        ${partial?.featureItems?.length ? `<div class="active-layer-item__feature-list">${featureRows}</div>` : ''}
                    </div>
                    <div class="active-layer-item__actions">
                        <button class="active-layer-item__btn opacity-toggle-btn" data-map-id="${map.id}" title="${isRaster ? 'Transparency' : 'Colour and transparency'}" aria-label="${isRaster ? 'Transparency' : 'Colour and transparency'}, ${this.escapeHtml(layerTitle)}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10" opacity="0.3"/><circle cx="12" cy="12" r="6"/></svg>
                        </button>
                        <button class="active-layer-item__btn visibility-btn${isVisible ? '' : ' visibility-btn--off'}" data-map-id="${map.id}" aria-pressed="${isVisible ? 'false' : 'true'}" title="${isVisible ? 'Hide' : 'Show'}" aria-label="${isVisible ? 'Hide' : 'Show'} ${this.escapeHtml(layerTitle)}">
                            ${isVisible
                                ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'
                                : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/><line x1="3" y1="21" x2="21" y2="3"/></svg>'}
                        </button>
                        ${partial?.isPartial ? `<button class="active-layer-item__btn expand-btn" data-map-id="${map.id}" title="Load full map"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg></button>` : ''}
                        <button class="active-layer-item__btn remove-btn" data-map-id="${map.id}" title="Remove">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                        </button>
                    </div>
                    ${opacityControls}
                </div>`;
        }).join('');

        // The list is asked for again after every camera move and every idle map. Redrawing it
        // when nothing in it changed replaced every node under the reader's pointer, replayed the
        // hover styles and made the panel shake (Alessio Coci, 2026-10-18): leave it as it is.
        if (html === this._activeLayersHtml && container.querySelector('.active-layer-item')) return;
        this._activeLayersHtml = html;
        container.innerHTML = html;

        // Add event listeners
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.visibility-btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const mapId = /** @type {string} */ (btn.dataset['mapId']);
                if (this.onMapToggle) this.onMapToggle(mapId);
            });
        });

        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.expand-btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const mapId = /** @type {string} */ (btn.dataset['mapId']);
                if (this.onExpandToFullMap) this.onExpandToFullMap(mapId);
            });
        });

        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.remove-btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const mapId = /** @type {string} */ (btn.dataset['mapId']);
                if (this.onMapUnload) this.onMapUnload(mapId);
            });
        });

        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.partial-visibility-btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const mapId = /** @type {string} */ (btn.dataset['mapId']);
                const rawFeatureIndex = btn.dataset['featureIndex'];
                const numericFeatureIndex = Number(rawFeatureIndex);
                const featureIndex = Number.isFinite(numericFeatureIndex) && rawFeatureIndex !== '' ? numericFeatureIndex : rawFeatureIndex;
                if (this.onPartialFeatureToggle && featureIndex !== undefined && featureIndex !== null && featureIndex !== '') {
                    this.onPartialFeatureToggle(mapId, featureIndex);
                }
            });
        });

        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.partial-unload-btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const mapId = /** @type {string} */ (btn.dataset['mapId']);
                const rawFeatureIndex = btn.dataset['featureIndex'];
                const numericFeatureIndex = Number(rawFeatureIndex);
                const featureIndex = Number.isFinite(numericFeatureIndex) && rawFeatureIndex !== '' ? numericFeatureIndex : rawFeatureIndex;
                if (this.onPartialFeatureUnload && featureIndex !== undefined && featureIndex !== null && featureIndex !== '') {
                    this.onPartialFeatureUnload(mapId, featureIndex);
                }
            });
        });

        // Opacity panel toggle
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.opacity-toggle-btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const mapId = btn.dataset['mapId'];
                const panel = /** @type {ViewElement | null} */ (container.querySelector(`.active-layer-item__opacity-panel[data-map-id="${mapId}"]`));
                if (panel) {
                    const showing = panel.style.display !== 'none';
                    panel.style.display = showing ? 'none' : 'block';
                    btn.classList.toggle('active', !showing);
                }
            });
        });

        // A colour chosen (the picker closed: 'change', so the panel is not redrawn under an open picker).
        /** @type {NodeListOf<HTMLInputElement>} */ (container.querySelectorAll('.layer-colour-input')).forEach((input) => {
            input.addEventListener('change', () => {
                const mapId = input.dataset['mapId'];
                if (mapId && /^#[0-9a-f]{6}$/i.test(input.value)) mapController?.setLayerColour?.(mapId, input.value);
            });
        });
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.layer-colour-reset')).forEach((btn) => {
            btn.addEventListener('click', () => {
                const mapId = btn.dataset['mapId'];
                if (mapId) mapController?.resetLayerColour?.(mapId);
            });
        });

        // Re-open any opacity panels that were expanded before this re-render.
        openOpacityPanels.forEach((mapId) => {
            const panel = /** @type {ViewElement | null} */ (container.querySelector(`.active-layer-item__opacity-panel[data-map-id="${mapId}"]`));
            const btn = /** @type {ViewElement | null} */ (container.querySelector(`.opacity-toggle-btn[data-map-id="${mapId}"]`));
            if (panel) panel.style.display = 'block';
            if (btn) btn.classList.add('active');
        });

        // Opacity sliders and inputs
        /** @param {string} mapId @param {string} type @param {string} rawValue */
        const syncOpacity = (mapId, type, rawValue) => {
            const value = Math.max(0, Math.min(100, parseInt(rawValue) || 0));
            const frac = value / 100;
            const state = mapController?.getLayerState?.(mapId) || mapController?.layerStates?.get(mapId);
            if (!state) return;

            if (type === 'raster') {
                state._rasterOpacity = frac;
                state.group?.eachLayer(layer => {
                    if (layer.setOpacity) layer.setOpacity(frac);
                });
            } else if (type === 'stroke') {
                state._strokeOpacity = frac;
                state.geoJsonLayers?.forEach(l => l.setStyle({ opacity: frac }));
            } else if (type === 'fill') {
                state._fillOpacity = frac;
                state.geoJsonLayers?.forEach(l => l.setStyle({ fillOpacity: frac }));
            }

            // Sync slider <-> input
            const item = /** @type {ViewElement | null} */ (container.querySelector(`.active-layer-item[data-map-id="${mapId}"]`));
            if (item) {
                const slider = /** @type {HTMLInputElement | null} */ (item.querySelector(`.${type}-opacity-slider`));
                const input = /** @type {HTMLInputElement | null} */ (item.querySelector(`.${type}-opacity-input`));
                if (slider) slider.value = String(value);
                if (input) input.value = String(value);
            }
        };

        ['raster', 'stroke', 'fill'].forEach(type => {
            /** @type {NodeListOf<ViewElement & HTMLInputElement>} */ (container.querySelectorAll(`.${type}-opacity-slider`)).forEach(slider => {
                slider.addEventListener('input', () => syncOpacity(/** @type {string} */ (slider.dataset['mapId']), type, slider.value));
            });
            /** @type {NodeListOf<ViewElement & HTMLInputElement>} */ (container.querySelectorAll(`.${type}-opacity-input`)).forEach(input => {
                input.addEventListener('change', () => syncOpacity(/** @type {string} */ (input.dataset['mapId']), type, input.value));
            });
        });

        this._attachActiveLayerDragReorder(container);
    }

    /**
     * Pointer-based drag-to-reorder for the Active Layers list. The whole row is the handle (there
     * is no grip, which saved width): a drag starts only once the pointer has moved a few pixels
     * (a mouse) or after a short hold (touch, so a swipe still scrolls the list), and never from
     * the row's buttons, sliders or feature links, which keep their clicks. Rows are rearranged in
     * the DOM live, and on pointerup the new order is passed to onReorderLayers (top-to-bottom).
     */
    /** @param {HtmlElementRoot} container */
    _attachActiveLayerDragReorder(container) {
        const grips = container.querySelectorAll('.active-layer-item');
        if (!grips.length) return;
        const INTERACTIVE = 'button, input, select, textarea, a, label, .active-layer-item__opacity-panel, .active-layer-item__feature-list';

        const FLIP_DURATION = 180;

        // T3-07 / WCAG 2.1.1: a keyboard alternative to drag-to-reorder.
        //
        // Reordering was reachable ONLY by dragging a 16px handle, so layer draw order --
        // which decides what is visible on top of what -- was unavailable to anyone not
        // using a mouse, and to anyone whose pointer accuracy is limited.
        //
        // Arrow keys on the focused row move it one step. Focus is deliberately restored to
        // the same row after the re-render, so a user can press Down three times without
        // hunting for it again; without that the list rebuilds and focus falls to <body>.
        grips.forEach(grip => {
            grip.addEventListener('keydown', (event) => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                if (event.target !== grip) return;   // a button or slider inside the row
                const row = grip;
                if (!row) return;
                const rows = [...container.querySelectorAll('.active-layer-item')];
                const index = rows.indexOf(row);
                const target = event.key === 'ArrowUp' ? index - 1 : index + 1;
                if (target < 0 || target >= rows.length) return;   // already at the end
                event.preventDefault();

                if (event.key === 'ArrowUp') container.insertBefore(row, /** @type {import("./ui-controller-types.js").ViewElement} */ (rows[target]));
                else container.insertBefore(/** @type {import("./ui-controller-types.js").ViewElement} */ (rows[target]), row);

                const newOrder = [...container.querySelectorAll('.active-layer-item')].map(r => /** @type {string} */ (r.dataset['mapId']));
                if (typeof this.onReorderLayers === 'function') this.onReorderLayers(newOrder);

                const name = row.querySelector('.active-layer-item__name')?.textContent?.trim() || 'Layer';
                this.announce?.(`${name} moved to position ${newOrder.indexOf(/** @type {string} */ (row.dataset['mapId'])) + 1} of ${newOrder.length}`);

                // The list re-renders asynchronously; re-find this layer's handle by id.
                const mapId = grip.dataset['mapId'];
                requestAnimationFrame(() => {
                    const again = container.querySelector(`.active-layer-item[data-map-id="${mapId}"]`);
                    (again || grip).focus();
                });
            });
        });

        grips.forEach(grip => {
            grip.addEventListener('pointerdown', (down) => {
                if (down.button !== undefined && down.button !== 0) return;
                if (/** @type {Element} */ (down.target).closest(INTERACTIVE)) return;
                const row = grip;
                // Wait to see a drag: a few pixels of movement with a mouse or pen, or a 300 ms
                // hold on touch (moving sooner is a scroll, and is left to the list).
                const touch = down.pointerType === 'touch';
                let held = false;
                const timer = touch ? setTimeout(() => { held = true; }, 300) : null;
                const stopWaiting = () => {
                    // clearTimeout ignores a null timer (no hold to wait for).
                    clearTimeout(/** @type {ReturnType<typeof setTimeout> | undefined} */ (/** @type {unknown} */ (timer)));
                    window.removeEventListener('pointermove', onWait, true);
                    window.removeEventListener('pointerup', stopWaiting, true);
                    window.removeEventListener('pointercancel', stopWaiting, true);
                };
                /** @param {PointerEvent} ev */
                const onWait = (ev) => {
                    if (ev.pointerId !== down.pointerId) return;
                    const moved = Math.hypot(ev.clientX - down.clientX, ev.clientY - down.clientY);
                    if (touch && !held) { if (moved > 8) stopWaiting(); return; }
                    if (moved < 5) return;
                    stopWaiting();
                    ev.preventDefault();
                    startDrag(row, down);
                };
                window.addEventListener('pointermove', onWait, true);
                window.addEventListener('pointerup', stopWaiting, true);
                window.addEventListener('pointercancel', stopWaiting, true);
            });
        });

        /** @param {ViewElement} row @param {PointerEvent} e */
        const startDrag = (row, e) => {
            {

                const startOrder = [...container.querySelectorAll('.active-layer-item')].map(r => r.dataset['mapId']);
                const startPointerId = e.pointerId;
                const rowRect = row.getBoundingClientRect();
                const pointerStartX = e.clientX;
                const pointerStartY = e.clientY;

                // The original row stays in the DOM as a faded placeholder so
                // layout reserves its slot; a cloned node floats with the
                // cursor so it reads as a dragged card.
                row.classList.add('active-layer-item--dragging');
                const clone = /** @type {HTMLElement} */ (row.cloneNode(true));
                clone.classList.remove('active-layer-item--dragging');
                clone.classList.add('active-layer-item--clone');
                Object.assign(clone.style, {
                    position: 'fixed',
                    left: rowRect.left + 'px',
                    top: rowRect.top + 'px',
                    width: rowRect.width + 'px',
                    margin: '0',
                    pointerEvents: 'none',
                    zIndex: '9999',
                    transition: 'none',
                    willChange: 'transform'
                });
                document.body.appendChild(clone);

                // FLIP the siblings: measure before mutation, apply an inverse
                // translate immediately so they look unchanged, then transition
                // the translate to zero so they glide to their new slot.
                /** @param {() => void} mutate */
                const flipReorder = (mutate) => {
                    const tracked = [...container.querySelectorAll('.active-layer-item')];
                    const before = new Map(tracked.map(el => [el, el.getBoundingClientRect()]));
                    mutate();
                    for (const el of tracked) {
                        if (el === row) continue;
                        const a = el.getBoundingClientRect();
                        // Every tracked row was measured before.
                        const b = /** @type {DOMRect} */ (before.get(el));
                        const dx = b.left - a.left;
                        const dy = b.top - a.top;
                        if (!dx && !dy) continue;
                        el.style.transition = 'none';
                        el.style.transform = `translate(${dx}px, ${dy}px)`;
                        // Force reflow so the next frame treats the translated
                        // position as the starting point of the animation.
                        void el.offsetHeight;
                        el.style.transition = `transform ${FLIP_DURATION}ms ease`;
                        el.style.transform = '';
                    }
                };

                /** @param {PointerEvent} ev */
                const onMove = (ev) => {
                    if (ev.pointerId !== startPointerId) return;
                    const dx = ev.clientX - pointerStartX;
                    const dy = ev.clientY - pointerStartY;
                    clone.style.transform = `translate(${dx}px, ${dy}px)`;

                    const others = [...container.querySelectorAll('.active-layer-item:not(.active-layer-item--dragging)')];
                    let insertBefore = null;
                    for (const sib of others) {
                        const rect = sib.getBoundingClientRect();
                        if (ev.clientY < rect.top + rect.height / 2) {
                            insertBefore = sib;
                            break;
                        }
                    }

                    const wantsReorder = insertBefore
                        ? row.nextSibling !== insertBefore
                        : container.lastElementChild !== row;
                    if (wantsReorder) {
                        flipReorder(() => {
                            if (insertBefore) container.insertBefore(row, insertBefore);
                            else container.appendChild(row);
                        });
                    }
                };

                const cleanupListeners = () => {
                    window.removeEventListener('pointermove', onMove, true);
                    window.removeEventListener('pointerup', onUp, true);
                    window.removeEventListener('pointercancel', onCancel, true);
                };

                // Smoothly settle the clone into the placeholder's final slot
                // (wherever the DOM landed) before removing it.
                const settle = () => {
                    const finalRowRect = row.getBoundingClientRect();
                    const cloneRect = clone.getBoundingClientRect();
                    const dx = finalRowRect.left - cloneRect.left;
                    const dy = finalRowRect.top - cloneRect.top;
                    const cur = clone.style.transform.match(/translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px\s*\)/);
                    const curX = cur ? parseFloat(/** @type {string} */ (cur[1])) : 0;
                    const curY = cur ? parseFloat(/** @type {string} */ (cur[2])) : 0;
                    clone.style.transition = `transform ${FLIP_DURATION}ms ease`;
                    clone.style.transform = `translate(${curX + dx}px, ${curY + dy}px)`;
                    const done = () => {
                        clone.removeEventListener('transitionend', done);
                        if (clone.parentNode) clone.parentNode.removeChild(clone);
                        row.classList.remove('active-layer-item--dragging');
                    };
                    clone.addEventListener('transitionend', done);
                    // Fallback if transitionend doesn't fire (e.g. zero-distance).
                    setTimeout(done, FLIP_DURATION + 80);
                };

                /** @param {PointerEvent} ev */
                const onUp = (ev) => {
                    if (ev.pointerId !== startPointerId) return;
                    cleanupListeners();
                    settle();
                    // The click that ends a drag is not a click on the row (the layer's name opens its page).
                    /** @param {MouseEvent} click */
                    const swallow = (click) => { click.stopPropagation(); click.preventDefault(); };
                    window.addEventListener('click', swallow, { capture: true, once: true });
                    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 80);
                    const newOrder = [...container.querySelectorAll('.active-layer-item')].map(r => /** @type {string} */ (r.dataset['mapId']));
                    const changed = newOrder.length !== startOrder.length
                        || newOrder.some((id, i) => id !== startOrder[i]);
                    if (changed && typeof this.onReorderLayers === 'function') {
                        this.onReorderLayers(newOrder);
                    }
                };

                /** @param {PointerEvent} ev */
                const onCancel = (ev) => {
                    if (ev.pointerId !== startPointerId) return;
                    cleanupListeners();
                    settle();
                };

                window.addEventListener('pointermove', onMove, true);
                window.addEventListener('pointerup', onUp, true);
                window.addEventListener('pointercancel', onCancel, true);
            }
        };
    }

    // ============================================
    // Tables Tab (Step 6)
    // ============================================

    initializeTables() {
        if (this.tablesInitialized) return;
        this.setupTablesTab();
        this.loadTablesData();
        this.tablesInitialized = true;
    }

    setupTablesTab() {
        const dataTypeSelect = document.getElementById('tablesDataType');
        const searchInput = document.getElementById('tablesSearch');

        if (!dataTypeSelect) return;

        // State for tables
        this.tablesState = {
            dataType: 'maps',
            searchQuery: '',
            sortKey: null,
            sortDir: 'asc',
            currentPage: 1,
            pageSize: 50,
            allData: [],
            filteredData: [],
            columns: [],
            // New: Dynamic column management for All Features
            allColumns: [],              // All discovered columns sorted by coverage
            columnCoverage: new Map(),   // column -> Set of mapIds that have this column
            visibleColumnCount: 3,       // Start with base columns (name, map, category)
            manifestData: null           // Cache the manifest for column recalculation
        };

        dataTypeSelect.addEventListener('change', (e) => {
            // The data type control is a select.
            this.tablesState.dataType = /** @type {HTMLSelectElement} */ (e.target).value;
            this.tablesState.currentPage = 1;
            this.loadTablesData();
        });

        if (searchInput) {
            /** @type {ReturnType<typeof setTimeout> | undefined} */
            let debounce;
            searchInput.addEventListener('input', (e) => {
                clearTimeout(debounce);
                debounce = setTimeout(() => {
                    // The search control is an input.
                    this.tablesState.searchQuery = /** @type {HTMLInputElement} */ (e.target).value.trim().toLowerCase();
                    this.tablesState.currentPage = 1;
                    this.filterAndRenderTable();
                }, 200);
            });
        }
    }

    loadTablesData() {
        const container = document.getElementById('tablesContainer');
        if (!container) return;

        const data = dataService.getData();
        if (!data) {
            container.innerHTML = '<p class="text-muted">Loading data...</p>';
            return;
        }

        switch (this.tablesState.dataType) {
            case 'maps':
                this.tablesState.allData = (data.maps || []).map(m => ({
                    id: m.id,
                    name: m.name,
                    category: m.category || '',
                    provider: (m.provider || []).join(', '),
                    date: m.date || '',
                    featured: m.featured ? 'Yes' : 'No'
                }));
                this.tablesState.columns = ['name', 'category', 'provider', 'date', 'featured'];
                break;

            case 'books':
                this.tablesState.allData = (data.books || []).map(b => ({
                    id: b.id,
                    title: b.title || b['name'],
                    authors: (b.authors || []).join(', '),
                    year: b['year'] || '',
                    publisher: b['publisher'] || ''
                }));
                this.tablesState.columns = ['title', 'authors', 'year', 'publisher'];
                break;

            case 'allFeatures':
                // This would need async loading from multiple FGB files
                container.innerHTML = '<p class="text-muted">Loading all features... This may take a moment.</p>';
                this.loadAllFeatures();
                return;

            case 'features':
                // Only loaded features
                if (this.onGetLoadedFeatures) {
                    this.tablesState.allData = this.onGetLoadedFeatures() || [];
                    this.tablesState.columns = this.calculateDynamicColumns(this.tablesState.allData);
                } else {
                    this.tablesState.allData = [];
                    this.tablesState.columns = [];
                }
                break;
        }

        this.filterAndRenderTable();
    }

    async loadAllFeatures() {
        const container = document.getElementById('tablesContainer');
        if (!container) return;

        // Clear existing data immediately to avoid stale data being shown
        this.tablesState.allData = [];
        this.tablesState.filteredData = [];
        this.tablesState.columns = [];
        this.tablesState.allColumns = [];
        this.tablesState.columnCoverage = new Map();
        this.tablesState.visibleColumnCount = 3; // Reset to base columns
        container.innerHTML = '<p class="text-muted">Loading all features... This may take a moment.</p>';

        try {
            // Load the build manifest which contains all individual features
            const response = await fetch('./data/build-manifest.json');
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            /** @type {BuildManifest} */
            const manifest = await response.json();
            this.tablesState.manifestData = manifest; // Cache for column recalculation

            const data = dataService.getData();
            /** @type {TableRow[]} */
            const allFeatures = [];
            /** @type {Map<string, Set<string>>} */
            const columnCoverage = new Map(); // column -> Set<mapId>
            const totalMapCount = Object.keys(manifest.files || {}).length;

            // Extract all individual features from each map and track property coverage
            for (const [mapId, mapData] of Object.entries(manifest.files || {})) {
                if (!mapData.features) continue;

                // Get map metadata for display name and category
                const mapInfo = (data?.maps || []).find(m => m.id === mapId);
                const mapName = mapInfo?.name || mapId;
                const category = mapInfo?.category || '';

                // Track which properties this map has (for coverage reporting)
                /** @type {Set<string>} */
                const mapProperties = new Set();

                for (const feature of mapData.features) {
                    // Build feature object with base columns
                    /** @type {TableRow} */
                    const featureObj = {
                        name: feature.name || `Feature ${feature.index + 1}`,
                        map: mapName,
                        mapId: mapId,
                        category: category,
                        index: feature.index
                    };

                    // Handle properties - can be array (old format) or object (new format with values)
                    const props = feature.properties;
                    if (props && typeof props === 'object' && !Array.isArray(props)) {
                        // New format: object with key-value pairs
                        for (const [propName, propValue] of Object.entries(props)) {
                            mapProperties.add(propName);
                            // Add property value to feature object for display
                            featureObj[propName] = propValue;
                        }
                    } else if (Array.isArray(props)) {
                        // Old format: array of property names (no values available)
                        for (const propName of props) {
                            mapProperties.add(propName);
                        }
                    }

                    allFeatures.push(featureObj);
                }

                // Update columnCoverage for all properties found in this map
                for (const prop of mapProperties) {
                    if (!columnCoverage.has(prop)) {
                        columnCoverage.set(prop, new Set());
                    }
                    /** @type {Set<string>} */ (columnCoverage.get(prop)).add(mapId);
                }
            }

            this.tablesState.allData = allFeatures;
            this.tablesState.columnCoverage = columnCoverage;
            this.tablesState.totalMapCount = totalMapCount;

            // Now calculate sorted columns since we have actual property values
            this.calculateSortedColumns();

            this.filterAndRenderTable();
        } catch (e) {
            console.error('[UIController] Failed to load build manifest:', e);
            container.innerHTML = '<p class="text-muted">Failed to load features. The build manifest may not be available.</p>';
        }
    }

    /**
     * Calculate columns sorted by coverage (universal first, then descending by map count)
     * Called on initial load and when filter changes
     */
    /** @param {Set<unknown> | null} [filteredMapIds] */
    calculateSortedColumns(filteredMapIds = null) {
        const baseColumns = ['name', 'map', 'category'];
        const columnCoverage = this.tablesState.columnCoverage;

        // Determine which maps to consider
        /** @type {Set<unknown>} */
        let relevantMapIds;
        if (filteredMapIds && filteredMapIds.size > 0) {
            relevantMapIds = filteredMapIds;
        } else {
            // Use all maps
            relevantMapIds = new Set();
            for (const mapSet of columnCoverage.values()) {
                for (const mapId of mapSet) {
                    relevantMapIds.add(mapId);
                }
            }
        }

        const totalMaps = relevantMapIds.size;
        if (totalMaps === 0) {
            this.tablesState.columns = baseColumns;
            this.tablesState.allColumns = baseColumns;
            return;
        }

        // Calculate coverage for each column relative to the relevant maps
        /** @type {Array<{ column: string, mapCount: number, isUniversal: boolean }>} */
        const columnStats = [];
        for (const [col, mapSet] of columnCoverage.entries()) {
            // Count how many of the relevant maps have this column
            let relevantCount = 0;
            for (const mapId of mapSet) {
                if (relevantMapIds.has(mapId)) {
                    relevantCount++;
                }
            }
            if (relevantCount > 0) {
                columnStats.push({
                    column: col,
                    mapCount: relevantCount,
                    isUniversal: relevantCount === totalMaps
                });
            }
        }

        // Sort: universal columns first (alphabetically), then by mapCount descending, then alphabetically
        columnStats.sort((a, b) => {
            if (a.isUniversal !== b.isUniversal) {
                return a.isUniversal ? -1 : 1; // Universal first
            }
            if (a.mapCount !== b.mapCount) {
                return b.mapCount - a.mapCount; // Higher coverage first
            }
            return a.column.localeCompare(b.column); // Alphabetical tiebreaker
        });

        // Build final column list
        const sortedColumns = columnStats.map(s => s.column);
        this.tablesState.allColumns = [...baseColumns, ...sortedColumns];

        // Count universal columns and high-coverage columns (>50% of maps)
        const universalCount = columnStats.filter(s => s.isUniversal).length;
        const highCoverageCount = columnStats.filter(s => s.mapCount >= totalMaps * 0.5).length;

        // Initial visible columns: base + universal + up to 7 more high-coverage columns
        // Show at least 10 total columns by default (or all if fewer exist)
        const minDynamicColumns = 7; // Show at least 7 dynamic columns beyond base
        const targetVisible = baseColumns.length + Math.max(universalCount + highCoverageCount, minDynamicColumns);
        this.tablesState.visibleColumnCount = Math.min(targetVisible, this.tablesState.allColumns.length);

        // Update columns to show
        this.tablesState.columns = this.tablesState.allColumns.slice(0, this.tablesState.visibleColumnCount);

    }

    /** @param {TableRow[]} features */
    calculateDynamicColumns(features) {
        if (!features || features.length === 0) return ['name', 'mapName'];

        /** @type {Set<string>} */
        const allKeys = new Set();
        features.slice(0, 100).forEach(f => {
            Object.keys(f).forEach(k => allKeys.add(k));
        });

        // Prioritize common columns
        const priority = ['name', 'Name', 'NAME', 'mapName', 'area', 'perimeter', 'date'];
        const columns = priority.filter(k => allKeys.has(k));

        // Add remaining columns
        allKeys.forEach(k => {
            if (!columns.includes(k) && !['geometry', 'id'].includes(k)) {
                columns.push(k);
            }
        });

        return columns.slice(0, 10); // Limit columns
    }

    filterAndRenderTable() {
        const container = document.getElementById('tablesContainer');
        if (!container) return;

        const query = this.tablesState.searchQuery;

        // Filter
        this.tablesState.filteredData = this.tablesState.allData.filter(row => {
            if (!query) return true;
            return Object.values(row).some(v =>
                String(v).toLowerCase().includes(query)
            );
        });

        // Recalculate columns based on filtered data (for All Features only)
        if (this.tablesState.dataType === 'allFeatures' && this.tablesState.columnCoverage.size > 0) {
            // Get unique mapIds from filtered data
            const filteredMapIds = new Set(this.tablesState.filteredData.map(row => row['mapId']));
            this.calculateSortedColumns(filteredMapIds);
        }

        // Sort
        if (this.tablesState.sortKey) {
            const key = this.tablesState.sortKey;
            const dir = this.tablesState.sortDir === 'asc' ? 1 : -1;
            this.tablesState.filteredData.sort((a, b) => {
                const aVal = a[key] ?? '';
                const bVal = b[key] ?? '';
                if (typeof aVal === 'number' && typeof bVal === 'number') {
                    return (aVal - bVal) * dir;
                }
                return String(aVal).localeCompare(String(bVal)) * dir;
            });
        }

        this.renderTable(container);
    }

    /** @param {HtmlElementRoot} container */
    renderTable(container) {
        const { filteredData, columns, currentPage, pageSize, allColumns, visibleColumnCount } = this.tablesState;
        const totalPages = Math.ceil(filteredData.length / pageSize);
        const start = (currentPage - 1) * pageSize;
        const pageData = filteredData.slice(start, start + pageSize);

        // Check if there are more columns to show
        const hasMoreColumns = allColumns && allColumns.length > visibleColumnCount;
        const remainingColumns = hasMoreColumns ? allColumns.length - visibleColumnCount : 0;

        let html = `
            <div class="tables-stats">
                Showing ${this.formatDisplayValue(start + 1)}-${this.formatDisplayValue(Math.min(start + pageSize, filteredData.length))} of ${this.formatDisplayValue(filteredData.length)} features
                ${allColumns && allColumns.length > 3 ? ` &middot; ${this.formatDisplayValue(columns.length)} of ${this.formatDisplayValue(allColumns.length)} columns` : ''}
            </div>
            <div class="tables-wrapper tables-wrapper--scrollable">
                <table class="data-table data-table--scrollable">
                    <thead>
                        <tr>
                            ${columns.map(col => `
                                <th class="data-table__header" data-sort-key="${col}">
                                    <span class="data-table__text">${this.escapeHtml(col)}${this.tablesState.sortKey === col ?
                (this.tablesState.sortDir === 'asc' ? ' ▲' : ' ▼') : ''}</span>
                                </th>
                            `).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${pageData.map(row => `
                            <tr>
                                ${columns.map(col => `
                                    <td class="data-table__cell"><span class="data-table__text">${this.escapeHtml(this.formatDisplayValue(row[col]))}</span></td>
                                `).join('')}
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;

        // Load More Columns button
        if (hasMoreColumns) {
            html += `
                <div class="tables-column-controls">
                    <button class="btn btn--sm btn--secondary tables-load-more-columns">
                        Load ${Math.min(20, remainingColumns)} More Columns (${remainingColumns} remaining)
                    </button>
                </div>
            `;
        }

        // Pagination
        if (totalPages > 1) {
            html += `
                <div class="tables-pagination">
                    <button class="btn btn--sm tables-pagination__btn" data-page="prev" ${currentPage === 1 ? 'disabled' : ''}>&larr; Prev</button>
                    <span class="tables-pagination__info">Page ${currentPage} of ${totalPages}</span>
                    <button class="btn btn--sm tables-pagination__btn" data-page="next" ${currentPage === totalPages ? 'disabled' : ''}>Next &rarr;</button>
                </div>
            `;
        }

        container.innerHTML = html;

        // Apply Excel-like sort/filter controls to feature attribute tables.
        const dataTable = container.querySelector('.data-table');
        if (dataTable && this.onSetupElectionTableControls) {
            this.onSetupElectionTableControls(dataTable);
        }

        // Load More Columns listener
        const loadMoreBtn = container.querySelector('.tables-load-more-columns');
        if (loadMoreBtn) {
            loadMoreBtn.addEventListener('click', () => {
                // Add 20 more columns
                this.tablesState.visibleColumnCount = Math.min(
                    this.tablesState.visibleColumnCount + 20,
                    this.tablesState.allColumns.length
                );
                this.tablesState.columns = this.tablesState.allColumns.slice(0, this.tablesState.visibleColumnCount);
                this.renderTable(container);
            });
        }

        // Pagination listeners
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.tables-pagination__btn')).forEach(btn => {
            btn.addEventListener('click', () => {
                const action = btn.dataset['page'];
                if (action === 'prev' && this.tablesState.currentPage > 1) {
                    this.tablesState.currentPage--;
                } else if (action === 'next' && this.tablesState.currentPage < totalPages) {
                    this.tablesState.currentPage++;
                }
                this.renderTable(container);
            });
        });
    }

    // ============================================
    // Search & Discovery (Step 1)
    // ============================================

    setupSearch() {
        const searchInput = /** @type {HTMLInputElement | null} */ (document.getElementById('searchInput'));
        const searchClear = document.getElementById('searchClear');
        const autocomplete = document.getElementById('searchAutocomplete');

        if (!searchInput) return;

        // Initialize Fuse.js with weighted search
        this.initializeFuse();

        /** @type {ReturnType<typeof setTimeout> | undefined} */
        let debounceTimer;
        searchInput.addEventListener('input', (e) => {
            const query = /** @type {HTMLInputElement} */ (e.target).value.trim();
            clearTimeout(debounceTimer);

            // Show/hide clear button
            if (searchClear) {
                searchClear.classList.toggle('visible', query.length > 0);
            }

            // A search started from a party, person or map page shows its results: they render in
            // the list view, and the page stayed over them until Home was pressed (UX review
            // 2026-10-31, H7). The list is a step of its own, so Back returns to the page.
            if (query.length > 0 && !document.getElementById('catalogueDetailView')?.classList.contains('hidden')) {
                this.showCatalogueListView(true);
            }

            if (query.length < 1) {
                this.hideAutocomplete();
                if (this.onSearch) this.onSearch('');
                return;
            }

            // T1-03: 60ms meant a nine-character query fired nine searches, and with the
            // live region now on the summary that is nine announcements. 280ms collapses
            // normal typing into one or two, which is the point of the debounce; it is
            // still well inside the threshold where the field feels responsive.
            debounceTimer = setTimeout(() => {
                this.performSearch(query);
            }, 280);
        });

        // Clear button
        if (searchClear) {
            searchClear.addEventListener('click', () => {
                searchInput.value = '';
                searchClear.classList.remove('visible');
                this.hideAutocomplete();
                if (this.onSearch) this.onSearch('');
            });
        }

        // Handle autocomplete selection
        if (autocomplete) {
            autocomplete.addEventListener('click', (e) => {
                const item = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest('.search-autocomplete__item'));
                if (!item) return;
                const type = /** @type {string} */ (item.dataset['type']);
                if (type === 'feature') {
                    const bboxNums = (item.dataset['bbox'] || '').split(',').map(Number).filter(n => Number.isFinite(n));
                    const bbox = bboxNums.length === 4 ? bboxNums : null;
                    const mapId = item.dataset['mapId'];
                    const featureId = /** @type {string} */ (item.dataset['featureId']);
                    const featureName = item.dataset['featureName'] || featureId || '';
                    if (mapId) {
                        this.zoomToFeature(bbox, mapId, featureId, featureName);
                    }
                } else if (type === 'address') {
                    const lat = parseFloat(/** @type {string} */ (item.dataset['lat']));
                    const lon = parseFloat(/** @type {string} */ (item.dataset['lon']));
                    const name = item.dataset['name'] || '';
                    if (Number.isFinite(lat) && Number.isFinite(lon)) {
                        this.handleAddressSelection(lat, lon, name);
                    }
                } else {
                    const id = /** @type {string} */ (item.dataset['id']);
                    this.handleSearchSelection(type, id);
                }
                this.hideAutocomplete();
                searchInput.value = '';
                if (searchClear) searchClear.classList.remove('visible');
            });
        }

        // Close autocomplete on outside click
        document.addEventListener('click', (e) => {
            if (!/** @type {Element} */ (e.target).closest('.search-input')) {
                this.hideAutocomplete();
            }
        });

        // Keyboard navigation
        searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                this.hideAutocomplete();
                searchInput.blur();
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                this.navigateAutocomplete(e.key === 'ArrowDown' ? 1 : -1);
            } else if (e.key === 'Enter') {
                e.preventDefault();
                // 1. Arrow-key selected an item — commit it
                const selected = /** @type {HTMLElement | null | undefined} */ (autocomplete?.querySelector('.search-autocomplete__item--selected'));
                if (selected) {
                    selected.click();
                    return;
                }
                // 2. Dropdown already has results — commit the top (most relevant) one
                const firstItem = /** @type {HTMLElement | null | undefined} */ (autocomplete?.querySelector('.search-autocomplete__item'));
                if (firstItem) {
                    firstItem.click();
                    return;
                }
                // 3. No results yet (debounce hasn't fired) — force an immediate search
                //    and then commit the top result
                const query = searchInput.value.trim();
                if (query.length >= 1) {
                    clearTimeout(debounceTimer);
                    Promise.resolve(this.performSearch(query)).then(() => {
                        const first = /** @type {HTMLElement | null | undefined} */ (autocomplete?.querySelector('.search-autocomplete__item'));
                        if (first) first.click();
                    });
                }
            }
        });
    }

    initializeFuse() {
        const data = dataService.getData();
        if (!data) return;

        /** @type {SearchIndexItem[]} */
        const searchItems = [];

        // Add maps
        (data.maps || []).forEach(map => {
            if (!map.hidden) {
                searchItems.push({
                    type: 'map',
                    id: map.id,
                    name: map.name,
                    keywords: (map.keywords || []).join(' '),
                    provider: (map.provider || []).join(' '),
                    category: map.category || ''
                });
            }
        });

        // Add classes
        (data.classes || []).forEach(cls => {
            searchItems.push({
                type: 'class',
                id: cls.id,
                name: cls.name,
                keywords: '',
                provider: '',
                category: ''
            });
        });

        // Add categories
        (data.categories || []).forEach(cat => {
            searchItems.push({
                type: 'category',
                id: cat.id,
                name: cat.name,
                keywords: '',
                provider: '',
                category: ''
            });
        });

        // Configure Fuse with weighted fields
        /** @type {import('./globals.d.ts').FuseIndex<SearchIndexItem> | null | undefined} */
        this.fuse = new Fuse(searchItems, {
            keys: [
                { name: 'name', weight: 2.0 },
                { name: 'keywords', weight: 1.5 },
                { name: 'provider', weight: 1.0 },
                { name: 'category', weight: 0.5 }
            ],
            threshold: 0.3,
            includeMatches: true,
            minMatchCharLength: 2
        });

        this.searchItems = searchItems;
    }

    /** @param {string} query @returns {Promise<string[] | void>} (the app's search, set by search.js, answers the ids it found) */
    async performSearch(query) {
        if (!this.fuse) {
            this.initializeFuse();
            if (!this.fuse) return;
        }

        const shouldLookupAddresses = query.length >= 3;
        const [results, featureResults, addressResults] = await Promise.all([
            Promise.resolve(this.fuse.search(query, { limit: 8 })),
            this.searchFeatures(query).catch(() => []),
            shouldLookupAddresses
                ? this.searchAddressSuggestions(query, 5).catch(() => [])
                : Promise.resolve([])
        ]);
        this.renderCombinedAutocomplete(results, featureResults, addressResults, query);

        // Notify app for filtering
        if (this.onSearch) this.onSearch(query);
    }

    /** @param {SearchIndexResult[]} results @param {FeatureSearchResult[]} featureResults @param {NominatimPlace[]} addressResults @param {string} query */
    renderCombinedAutocomplete(results, featureResults, addressResults, query) {
        const autocomplete = document.getElementById('searchAutocomplete');
        if (!autocomplete) return;

        const sections = [];
        if (featureResults.length > 0) {
            const featureHtml = featureResults.slice(0, 50).map(result => {
                // Resolve display name via getMapById so hidden maps and
                // variant-only maps still get a human-readable layer label.
                const mapConfig = /** @type {MapRecord | undefined} */ (dataService.getMapById(result.mapId));
                const mapName = mapConfig?.name || result.mapId;
                const colour = mapConfig?.style?.color || MAP_COLOURS.layer;
                const thumb = this._buildFeatureLocatorSvg(result.bbox, colour);
                return `<div class="search-autocomplete__item search-autocomplete__item--feature"
                         data-type="feature"
                         data-feature-id="${this.escapeHtml(String(result.id))}"
                         data-feature-name="${this.escapeHtml(String(result.name || ''))}"
                         data-map-id="${this.escapeHtml(String(result.mapId || ''))}"
                         data-bbox="${(result.bbox || []).join(',')}">
                    <span class="search-autocomplete__feature-thumb" aria-hidden="true">${thumb}</span>
                    <div class="search-autocomplete__content">
                        <span class="search-autocomplete__name">${this.highlightText(result.name, query)}</span>
                        <span class="search-autocomplete__meta">${this.escapeHtml(mapName)}</span>
                    </div>
                </div>`;
            }).join('');
            sections.push(`<div class="search-autocomplete__section-header">Features</div>${featureHtml}`);
        }

        if (results.length > 0) {
            const mapHtml = results.map(result => {
                const item = result.item;
                const highlightedName = this.highlightMatches(item.name, result.matches);
                return `<div class="search-autocomplete__item" data-type="${item.type}" data-id="${item.id}">
                    <span class="search-autocomplete__icon" aria-hidden="true">${this.getSearchTypeIconSvg(item.type)}</span>
                    <div class="search-autocomplete__content">
                        <span class="search-autocomplete__name">${highlightedName}</span>
                        ${item.category ? `<span class="search-autocomplete__meta">${item.category}</span>` : ''}
                    </div>
                </div>`;
            }).join('');
            sections.push(`<div class="search-autocomplete__section-header">Maps</div>${mapHtml}`);
        }

        if (addressResults.length > 0) {
            const addressHtml = addressResults.map(result => {
                const displayName = this.buildAddressDisplayName(result);
                const placeType = (result.type || '').replace(/_/g, ' ');
                return `<div class="search-autocomplete__item search-autocomplete__item--address"
                         data-type="address"
                         data-lat="${result.lat}"
                         data-lon="${result.lon}"
                         data-name="${this.escapeHtml(displayName)}">
                    <span class="search-autocomplete__icon" aria-hidden="true">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                            <circle cx="12" cy="10" r="3" />
                        </svg>
                    </span>
                    <div class="search-autocomplete__content">
                        <span class="search-autocomplete__name">${this.highlightText(displayName, query)}</span>
                        ${placeType ? `<span class="search-autocomplete__meta">${this.escapeHtml(placeType)}</span>` : ''}
                    </div>
                </div>`;
            }).join('');
            sections.push(`<div class="search-autocomplete__section-header">Places</div>${addressHtml}`);
        }

        if (sections.length === 0) {
            autocomplete.innerHTML = '<div class="search-autocomplete__empty">No maps, features, or places found</div>';
            autocomplete.classList.remove('hidden');
            return;
        }
        autocomplete.innerHTML = sections.join('');
        autocomplete.classList.remove('hidden');
    }

    /** @param {string} query */
    isAddressQuery(query) {
        // Check for postcode pattern (UK format)
        const postcodePattern = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;
        // Check for address-like patterns (contains numbers and common suffixes)
        const addressPattern = /\d+\s+(road|street|avenue|lane|drive|place|close|way|court|gardens|park|terrace|crescent)/i;

        return postcodePattern.test(query) || addressPattern.test(query) || query.includes(',');
    }

    /** @param {SearchIndexResult[]} results @param {string} _query */
    renderAutocomplete(results, _query) {
        const autocomplete = document.getElementById('searchAutocomplete');
        if (!autocomplete) return;

        if (results.length === 0) {
            autocomplete.innerHTML = '<div class="search-autocomplete__empty">No maps found</div>';
            autocomplete.classList.remove('hidden');
            return;
        }

        const html = results.map(result => {
            const item = result.item;
            const highlightedName = this.highlightMatches(item.name, result.matches);

            return `<div class="search-autocomplete__item" data-type="${item.type}" data-id="${item.id}">
                <span class="search-autocomplete__icon">${this.getSearchTypeIconSvg(item.type)}</span>
                <div class="search-autocomplete__content">
                    <span class="search-autocomplete__name">${highlightedName}</span>
                    ${item.category ? `<span class="search-autocomplete__meta">${item.category}</span>` : ''}
                </div>
            </div>`;
        }).join('');

        autocomplete.innerHTML = html;
        autocomplete.classList.remove('hidden');
        autocomplete.classList.remove('hidden');
    }

    /** @param {string} text @param {SearchIndexResult['matches']} matches */
    highlightMatches(text, matches) {
        if (!matches || matches.length === 0) return this.escapeHtml(text);

        const nameMatch = matches.find(m => m.key === 'name');
        if (!nameMatch) return this.escapeHtml(text);

        let result = '';
        let lastIndex = 0;

        nameMatch.indices.forEach(([start, end]) => {
            result += this.escapeHtml(text.slice(lastIndex, start));
            result += `<mark>${this.escapeHtml(text.slice(start, end + 1))}</mark>`;
            lastIndex = end + 1;
        });
        result += this.escapeHtml(text.slice(lastIndex));

        return result;
    }

    hideAutocomplete() {
        const autocomplete = document.getElementById('searchAutocomplete');
        if (autocomplete) {
            autocomplete.classList.add('hidden');
        }
    }

    /** @param {number} direction */
    navigateAutocomplete(direction) {
        const autocomplete = document.getElementById('searchAutocomplete');
        if (!autocomplete || autocomplete.classList.contains('hidden')) return;

        const items = Array.from(autocomplete.querySelectorAll('.search-autocomplete__item'));
        if (items.length === 0) return;

        const currentIndex = items.findIndex(i => i.classList.contains('search-autocomplete__item--selected'));
        let newIndex;

        if (currentIndex === -1) {
            newIndex = direction === 1 ? 0 : items.length - 1;
        } else {
            /** @type {Element} */ (items[currentIndex]).classList.remove('search-autocomplete__item--selected');
            newIndex = (currentIndex + direction + items.length) % items.length;
        }

        /** @type {Element} */ (items[newIndex]).classList.add('search-autocomplete__item--selected');
        /** @type {Element} */ (items[newIndex]).scrollIntoView({ block: 'nearest' });
    }

    /** @param {string} type @param {string} id */
    handleSearchSelection(type, id) {
        if (type === 'map') {
            if (this.onMapLoad) this.onMapLoad(id);
        } else if (type === 'class') {
            // Scroll to class card
            const classCard = /** @type {HtmlRoot} */ (document).querySelector(`.map-card--class[data-class-id="${id}"]`);
            if (classCard) {
                classCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
                classCard.classList.add('highlight');
                setTimeout(() => classCard.classList.remove('highlight'), 2000);
            }
        } else if (type === 'category') {
            // Filter by category
            if (this.onCategoryChange) this.onCategoryChange(id);
        }
    }

    // ============================================
    // Address/Postcode Geocoding (Step 2)
    // ============================================

    /** @param {string} query */
    async performAddressSearch(query) {
        const autocomplete = document.getElementById('searchAutocomplete');

        // Show loading state in autocomplete
        if (autocomplete) {
            autocomplete.innerHTML = '<div class="search-autocomplete__loading">Searching addresses...</div>';
            autocomplete.classList.remove('hidden');
        }

        try {
            // Use Nominatim API (OpenStreetMap)
            const encoded = encodeURIComponent(query + ', Northern Ireland, UK');
            const response = await fetch(
                `https://nominatim.openstreetmap.org/search?q=${encoded}&format=json&addressdetails=1&limit=5&countrycodes=gb`,
                { headers: { 'Accept': 'application/json' } }
            );

            if (!response.ok) throw new Error('Geocoding failed');

            /** @type {NominatimPlace[]} */
            const results = await response.json();

            if (results.length === 0) {
                if (autocomplete) {
                    autocomplete.innerHTML = '<div class="search-autocomplete__empty">No addresses found</div>';
                }
                return;
            }

            this.renderAddressResults(results);

        } catch (error) {
            console.error('[UIController] Address search error:', error);
            if (autocomplete) {
                autocomplete.innerHTML = '<div class="search-autocomplete__empty">Address search unavailable</div>';
            }
        }
    }

    /** @param {NominatimPlace[]} results */
    renderAddressResults(results) {
        const autocomplete = document.getElementById('searchAutocomplete');
        if (!autocomplete) return;

        const html = results.map(result => {
            const displayName = /** @type {string} */ (result.display_name).split(',').slice(0, 3).join(', ');
            const type = result.type || 'place';

            return `<div class="search-autocomplete__item search-autocomplete__item--address" 
                         data-type="address" 
                         data-lat="${result.lat}" 
                         data-lon="${result.lon}"
                         data-name="${this.escapeHtml(displayName)}">
                <span class="search-autocomplete__icon">&#128269;</span>
                <div class="search-autocomplete__content">
                    <span class="search-autocomplete__name">${this.escapeHtml(displayName)}</span>
                    <span class="search-autocomplete__meta">${type}</span>
                </div>
            </div>`;
        }).join('');

        autocomplete.innerHTML = html;
        autocomplete.classList.remove('hidden');

        // Add click handlers for address results
        /** @type {NodeListOf<ViewElement>} */ (autocomplete.querySelectorAll('.search-autocomplete__item--address')).forEach(item => {
            item.addEventListener('click', () => {
                const lat = parseFloat(/** @type {string} */ (item.dataset['lat']));
                const lon = parseFloat(/** @type {string} */ (item.dataset['lon']));
                const name = /** @type {string} */ (item.dataset['name']);
                this.handleAddressSelection(lat, lon, name);
                this.hideAutocomplete();
            });
        });
    }

    /** @param {number} lat @param {number} lon @param {string} name */
    handleAddressSelection(lat, lon, name) {
        // Notify map controller to zoom to location
        if (this.onAddressSelect) {
            this.onAddressSelect(lat, lon, name);
        }

        // Also check what layers contain this point
        this.checkSpatialIntersection(lat, lon, name);
    }

    /** @param {number} lat @param {number} lon @param {string} name */
    async checkSpatialIntersection(lat, lon, name) {
        const addressResults = document.getElementById('addressResults');
        if (!addressResults) return;

        // Show the address results panel
        addressResults.classList.remove('hidden');
        addressResults.innerHTML = `
            <div class="address-results__header">
                <h4>&#128269; ${this.escapeHtml(name)}</h4>
                <button class="address-results__close" title="Close">&times;</button>
            </div>
            <div class="address-results__content">
                <p class="text-muted text-sm">Checking loaded boundaries...</p>
            </div>
        `;

        // Close button handler
        addressResults.querySelector('.address-results__close')?.addEventListener('click', () => {
            addressResults.classList.add('hidden');
            this.removeAddressMarker();
        });

        // Request intersection check from map controller
        if (this.onCheckIntersection) {
            const intersections = await this.onCheckIntersection(lat, lon);
            this.renderIntersectionResults(intersections, lat, lon);
        }
    }

    /** @param {IntersectionItem[]} intersections @param {number} _lat @param {number} _lon */
    renderIntersectionResults(intersections, _lat, _lon) {
        const addressResults = document.getElementById('addressResults');
        const contentEl = addressResults?.querySelector('.address-results__content');
        if (!contentEl) return;

        if (!intersections || intersections.length === 0) {
            contentEl.innerHTML = '<p class="text-muted text-sm">No loaded boundaries contain this location. Load some maps to see which areas include this address.</p>';
            return;
        }

        const html = `
            <p class="text-sm mb-2">This location is within:</p>
            <ul class="address-results__list">
                ${intersections.map(item => `
                    <li class="address-results__item">
                        <span class="address-results__color" style="background: ${item.color || MAP_COLOURS.swatch}"></span>
                        <span class="address-results__name">${this.escapeHtml(item.featureName)}</span>
                        <span class="address-results__layer">${this.escapeHtml(item.mapName)}</span>
                    </li>
                `).join('')}
            </ul>
        `;

        contentEl.innerHTML = html;
    }

    removeAddressMarker() {
        if (this.onRemoveAddressMarker) {
            this.onRemoveAddressMarker();
        }
    }

    // ============================================
    // Utilities

    /** @param {unknown} text a value other than a string is written as its text, as textContent writes it */
    escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = /** @type {string} */ (text);
        return div.innerHTML;
    }

    /** @param {number} bytes */
    formatFileSize(bytes) {
        if (bytes >= 1048576) return `${Math.round(bytes / 1048576)} MB`;
        if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
        return `${bytes} B`;
    }

    // ============================================
    // PHASE 7: Explore Tab (Knowledge Graph)
    // ============================================

    initializeExplore() {
        if (this.exploreInitialized) return;
        this.exploreHistory = [];
        this.exploreHistoryIndex = -1;
        this.setupExploreListeners();
        this.renderExploreHierarchy();
        this.exploreInitialized = true;
    }

    setupExploreListeners() {
        const backBtn = document.getElementById('exploreBack');
        const forwardBtn = document.getElementById('exploreForward');
        const historyBtn = document.getElementById('exploreHistory');
        const homeBtn = document.getElementById('exploreHome');
        const searchInput = /** @type {HTMLInputElement | null} */ (document.getElementById('exploreSearch'));

        if (backBtn) backBtn.addEventListener('click', () => this.exploreGoBack());
        if (forwardBtn) forwardBtn.addEventListener('click', () => this.exploreGoForward());
        if (homeBtn) homeBtn.addEventListener('click', () => this.showExploreHome());

        // History dropdown toggle
        if (historyBtn) {
            historyBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleExploreHistoryDropdown();
            });
        }

        if (searchInput) {
            /** @type {ReturnType<typeof setTimeout> | undefined} */
            let debounce;
            searchInput.addEventListener('input', () => {
                clearTimeout(debounce);
                debounce = setTimeout(() => this.handleExploreSearch(searchInput.value), 200);
            });
        }

        // Close dropdown when clicking outside
        document.addEventListener('click', () => {
            this.closeExploreHistoryDropdown();
        });
    }

    toggleExploreHistoryDropdown() {
        const existing = /** @type {HtmlRoot} */ (document).querySelector('.explore-history-dropdown');
        if (existing) {
            existing.remove();
            return;
        }

        if (this.exploreHistory.length === 0) {
            return; // Nothing to show
        }

        const historyBtn = document.getElementById('exploreHistory');
        if (!historyBtn) return;

        const dropdown = document.createElement('div');
        dropdown.className = 'explore-history-dropdown';
        dropdown.innerHTML = this.exploreHistory.map((entry, idx) => `
            <button class="explore-history-item ${idx === this.exploreHistoryIndex ? 'explore-history-item--current' : ''}" 
                    data-idx="${idx}">
                ${this.getEntityLabel(entry.type, entry.id)}
            </button>
        `).join('');

        // Position near button
        const btnRect = historyBtn.getBoundingClientRect();
        dropdown.style.position = 'absolute';
        dropdown.style.top = (btnRect.bottom + 4) + 'px';
        dropdown.style.left = btnRect.left + 'px';

        document.body.appendChild(dropdown);

        // Add click listeners
        /** @type {NodeListOf<ViewElement>} */ (dropdown.querySelectorAll('.explore-history-item')).forEach(item => {
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                const idx = parseInt(/** @type {string} */ (item.dataset['idx']), 10);
                this.exploreHistoryIndex = idx;
                const { type, id } = /** @type {import("./ui-controller-types.js").ExploreHistoryEntry} */ (this.exploreHistory[idx]);
                this.showEntityInfoWithoutHistory(type, id);
                this.updateExploreNavButtons();
                this.closeExploreHistoryDropdown();
            });
        });
    }

    closeExploreHistoryDropdown() {
        const existing = /** @type {HtmlRoot} */ (document).querySelector('.explore-history-dropdown');
        if (existing) existing.remove();
    }

    /** @param {string} type @param {string} id */
    getEntityLabel(type, id) {
        const data = dataService.getData();
        if (!data) return id;

        if (type === 'category') {
            const cat = (data.categories || []).find(c => c.id === id);
            return cat ? `[cat] ${cat.name}` : id;
        } else if (type === 'class') {
            const cls = (data.classes || []).find(c => c.id === id);
            return cls ? `[class] ${cls.name}` : id;
        } else if (type === 'map') {
            const map = (data.maps || []).find(m => m.id === id);
            return map ? `[map] ${map.name}` : id;
        } else if (type === 'book') {
            const book = (data.books || []).find(b => b.id === id);
            return book ? `[book] ${book.title || book['name']}` : id;
        }
        return id;
    }

    renderExploreHierarchy() {
        const container = document.getElementById('exploreContent');
        if (!container) return;

        const data = dataService.getData();
        if (!data) {
            container.innerHTML = '<p class="text-muted">Loading...</p>';
            return;
        }

        const { categories, classes, maps, books } = data;

        let html = '<div class="explore-hierarchy">';

        // Categories section
        html += '<div class="explore-section"><h3 class="explore-section__title">Categories</h3>';
        (categories || []).forEach(cat => {
            const mapCount = (maps || []).filter(m => m.category === cat.id).length;
            html += `<div class="explore-item explore-item--category" data-type="category" data-id="${cat.id}">
                <span class="explore-item__icon">${cat.icon || '[cat]'}</span>
                <span class="explore-item__name">${this.escapeHtml(cat.name)}</span>
                <span class="explore-item__count">${mapCount}</span>
            </div>`;
        });
        html += '</div>';

        // Classes section
        html += '<div class="explore-section"><h3 class="explore-section__title">Classes</h3>';
        (classes || []).slice(0, 10).forEach(cls => {
            html += `<div class="explore-item explore-item--class" data-type="class" data-id="${cls.id}">
                <span class="explore-item__icon">[class]</span>
                <span class="explore-item__name">${this.escapeHtml(cls.name)}</span>
                <span class="explore-item__count">${(cls.maps || []).length}</span>
            </div>`;
        });
        if ((classes || []).length > 10) {
            html += `<div class="explore-item explore-item--more">...and ${classes.length - 10} more classes</div>`;
        }
        html += '</div>';

        // Recent maps
        html += '<div class="explore-section"><h3 class="explore-section__title">Featured Maps</h3>';
        (maps || []).filter(m => m.featured).slice(0, 8).forEach(map => {
            html += `<div class="explore-item explore-item--map" data-type="map" data-id="${map.id}">
                <span class="explore-item__color" style="background: ${map.style?.['color'] || MAP_COLOURS.swatch}"></span>
                <span class="explore-item__name">${this.escapeHtml(map.name)}</span>
            </div>`;
        });
        html += '</div>';

        // Books section
        if ((books || []).length > 0) {
            html += '<div class="explore-section"><h3 class="explore-section__title">Books</h3>';
            books.slice(0, 5).forEach(book => {
                html += `<div class="explore-item explore-item--book" data-type="book" data-id="${book.id}">
                    <span class="explore-item__icon">[book]</span>
                    <span class="explore-item__name">${this.escapeHtml(book.title || book['name'])}</span>
                </div>`;
            });
            html += '</div>';
        }

        html += '</div>';
        container.innerHTML = html;

        // Add click listeners
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.explore-item[data-type]')).forEach(item => {
            item.addEventListener('click', () => {
                const type = /** @type {string} */ (item.dataset['type']);
                const id = /** @type {string} */ (item.dataset['id']);
                this.showEntityInfo(type, id);
            });
        });
    }

    /** @param {string} type @param {string} id */
    showEntityInfo(type, id) {
        const container = document.getElementById('exploreContent');
        if (!container) return;

        // Push to history
        this.exploreHistory = this.exploreHistory.slice(0, this.exploreHistoryIndex + 1);
        this.exploreHistory.push({ type, id });
        this.exploreHistoryIndex = this.exploreHistory.length - 1;
        this.updateExploreNavButtons();

        let html = '<div class="explore-detail">';

        // Back button header
        html += `<div class="explore-detail__header">
            <button class="explore-detail__back" onclick="uiController.showExploreHome()">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M19 12H5M12 19l-7-7 7-7"/>
                </svg>
                Back to Explore
            </button>
        </div>`;

        if (type === 'category') {
            const categories = dataService.getMapCategories();
            const cat = categories.find(c => c.id === id);
            if (cat) {
                const maps = dataService.getMapsByCategory(id);
                html += `<div class="explore-detail__hero explore-detail__hero--category">
                    <span class="explore-detail__icon">${cat.icon || '[cat]'}</span>
                    <h2 class="explore-detail__title">${this.escapeHtml(cat.name)}</h2>
                    <p class="explore-detail__subtitle">${maps.length} map${maps.length !== 1 ? 's' : ''} in this category</p>
                </div>`;

                if (cat.description) {
                    html += `<div class="explore-detail__card">
                        <p class="explore-detail__desc">${this.escapeHtml(cat.description)}</p>
                    </div>`;
                }

                html += `<div class="explore-detail__section">
                    <h3 class="explore-detail__section-title">Maps</h3>
                    <div class="explore-detail__grid">`;
                maps.forEach(map => {
                    html += `<div class="explore-detail__item" data-type="map" data-id="${map.id}">
                        <span class="explore-detail__color" style="background: ${map.style?.['color'] || MAP_COLOURS.swatch}"></span>
                        <span class="explore-detail__item-name">${this.escapeHtml(map.name)}</span>
                        ${map.date ? `<span class="explore-detail__item-date">${this.formatMapDate(map.date, map)}</span>` : ''}
                    </div>`;
                });
                html += '</div></div>';
            }
        } else if (type === 'class') {
            const classes = dataService.getClasses();
            const cls = classes.find(c => c.id === id);
            if (cls) {
                // filter(Boolean) keeps the maps found.
                const clsMaps = /** @type {MapRecord[]} */ ((cls.maps || []).map(mid => /** @type {MapRecord | undefined} */ (dataService.getMapById(mid))).filter(Boolean));
                html += `<div class="explore-detail__hero explore-detail__hero--class">
                    <span class="explore-detail__icon">[class]</span>
                    <h2 class="explore-detail__title">${this.escapeHtml(cls.name)}</h2>
                    <p class="explore-detail__subtitle">${clsMaps.length} map${clsMaps.length !== 1 ? 's' : ''} in this class</p>
                </div>`;

                if (cls.scope) {
                    html += `<div class="explore-detail__card">
                        <div class="explore-detail__meta-row">
                            <span class="explore-detail__label">Scope</span>
                            <span class="explore-detail__value">${this.escapeHtml(cls.scope)}</span>
                        </div>
                    </div>`;
                }

                html += `<div class="explore-detail__section">
                    <h3 class="explore-detail__section-title">Maps in Class</h3>
                    <div class="explore-detail__grid">`;
                clsMaps.forEach(map => {
                    html += `<div class="explore-detail__item" data-type="map" data-id="${map.id}">
                        <span class="explore-detail__color" style="background: ${map.style?.color || MAP_COLOURS.swatch}"></span>
                        <span class="explore-detail__item-name">${this.escapeHtml(map.name)}</span>
                        ${map.date ? `<span class="explore-detail__item-date">${this.formatMapDate(map.date, map)}</span>` : ''}
                    </div>`;
                });
                html += '</div></div>';
            }
        } else if (type === 'map') {
            const map = /** @type {MapRecord | undefined} */ (dataService.getMapById(id));
            if (map) {
                html += `<div class="explore-detail__hero explore-detail__hero--map">
                    <span class="explore-detail__color-large" style="background: ${map.style?.color || MAP_COLOURS.swatch}"></span>
                    <h2 class="explore-detail__title">${this.escapeHtml(map.name)}</h2>
                    ${map.date ? `<p class="explore-detail__subtitle">${this.formatMapDate(map.date, map)}</p>` : ''}
                </div>`;

                // Action button
                const mapLoaded = this.getMapIdsFromURL().includes(map.id);
                html += `<div class="explore-detail__actions">
                    <button class="btn btn--primary btn--lg" data-explore-map-toggle="${map.id}">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            ${mapLoaded ? '<path d="M18 6L6 18M6 6l12 12"/>' : '<polygon points="5 3 19 12 5 21 5 3"/>'}
                        </svg>
                        ${mapLoaded ? 'Unload Map' : 'Load Map'}
                    </button>
                </div>`;

                // Metadata card
                html += '<div class="explore-detail__card">';
                if (map.provider && map.provider.length > 0) {
                    html += `<div class="explore-detail__meta-row">
                        <span class="explore-detail__label">Provider</span>
                        <span class="explore-detail__value">${this.escapeHtml(map.provider.join(', '))}</span>
                    </div>`;
                }
                if (map.category) {
                    html += `<div class="explore-detail__meta-row">
                        <span class="explore-detail__label">Category</span>
                        <span class="explore-detail__value explore-detail__link" data-type="category" data-id="${map.category}">${this.escapeHtml(map.category)}</span>
                    </div>`;
                }
                if (map.labelProperty) {
                    html += `<div class="explore-detail__meta-row">
                        <span class="explore-detail__label">Label Field</span>
                        <span class="explore-detail__value"><code>${this.escapeHtml(map.labelProperty)}</code></span>
                    </div>`;
                }
                html += '</div>';

                // Keywords
                if (map.keywords && map.keywords.length > 0) {
                    html += `<div class="explore-detail__section">
                        <h3 class="explore-detail__section-title">Keywords</h3>
                        <div class="explore-detail__tags">
                            ${map.keywords.map(k => `<span class="explore-detail__tag">${this.escapeHtml(k)}</span>`).join('')}
                        </div>
                    </div>`;
                }

                // Variants
                if (map.variants && map.variants.length > 0) {
                    html += `<div class="explore-detail__section">
                        <h3 class="explore-detail__section-title">Variants (${map.variants.length})</h3>
                        <div class="explore-detail__grid">`;
                    map.variants.forEach(v => {
                        html += `<div class="explore-detail__item" data-type="map" data-id="${v.id}">
                            <span class="explore-detail__item-name">${this.escapeHtml(v.label || v.id)}</span>
                        </div>`;
                    });
                    html += '</div></div>';
                }
            }
        } else if (type === 'book') {
            const book = dataService.getBookById(id);
            if (book) {
                html += `<div class="explore-detail__hero explore-detail__hero--book">
                    <span class="explore-detail__icon">[book]</span>
                    <h2 class="explore-detail__title">${this.escapeHtml(book.title || book['name'])}</h2>
                    ${book['year'] ? `<p class="explore-detail__subtitle">${book['year']}</p>` : ''}
                </div>`;

                html += '<div class="explore-detail__card">';
                if (book.authors && book.authors.length > 0) {
                    html += `<div class="explore-detail__meta-row">
                        <span class="explore-detail__label">Authors</span>
                        <span class="explore-detail__value">${this.escapeHtml(book.authors.join(', '))}</span>
                    </div>`;
                }
                if (book['publisher']) {
                    html += `<div class="explore-detail__meta-row">
                        <span class="explore-detail__label">Publisher</span>
                        <span class="explore-detail__value">${this.escapeHtml(book['publisher'])}</span>
                    </div>`;
                }
                html += '</div>';

                if (book['description']) {
                    html += `<div class="explore-detail__section">
                        <p class="explore-detail__desc">${this.escapeHtml(book['description'])}</p>
                    </div>`;
                }
            }
        }

        html += '</div>';
        container.innerHTML = html;

        // Add link listeners for all clickable items
        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.explore-detail__item[data-type], .explore-detail__link[data-type]')).forEach(link => {
            link.addEventListener('click', () => {
                this.showEntityInfo(/** @type {string} */ (link.dataset['type']), /** @type {string} */ (link.dataset['id']));
            });
        });
        const exploreMapToggle = container.querySelector('[data-explore-map-toggle]');
        if (exploreMapToggle) {
            exploreMapToggle.addEventListener('click', async () => {
                // The toggle was found by this attribute.
                const mapId = /** @type {string} */ (exploreMapToggle.getAttribute('data-explore-map-toggle'));
                const loadedIds = this.getMapIdsFromURL();
                if (loadedIds.includes(mapId)) {
                    if (this.onMapUnload) this.onMapUnload(mapId);
                    this.showEntityInfoWithoutHistory('map', mapId);
                    return;
                }
                if (this.onMapLoad) await this.onMapLoad(mapId);
                this.showEntityInfoWithoutHistory('map', mapId);
            });
        }
    }

    exploreGoBack() {
        if (this.exploreHistoryIndex > 0) {
            this.exploreHistoryIndex--;
            const { type, id } = /** @type {import("./ui-controller-types.js").ExploreHistoryEntry} */ (this.exploreHistory[this.exploreHistoryIndex]);
            // Don't push to history when navigating back
            const container = document.getElementById('exploreContent');
            if (container) this.showEntityInfoWithoutHistory(type, id);
            this.updateExploreNavButtons();
        } else {
            this.showExploreHome();
        }
    }

    exploreGoForward() {
        if (this.exploreHistoryIndex < this.exploreHistory.length - 1) {
            this.exploreHistoryIndex++;
            const { type, id } = /** @type {import("./ui-controller-types.js").ExploreHistoryEntry} */ (this.exploreHistory[this.exploreHistoryIndex]);
            this.showEntityInfoWithoutHistory(type, id);
            this.updateExploreNavButtons();
        }
    }

    /** @param {string} type @param {string} id */
    showEntityInfoWithoutHistory(type, id) {
        // Same as showEntityInfo but doesn't modify history
        const container = document.getElementById('exploreContent');
        if (!container) return;
        // Simplified - just show the entity
        this.showEntityInfo(type, id);
        // Pop the duplicate entry we just added
        this.exploreHistory.pop();
        this.exploreHistoryIndex--;
    }

    showExploreHome() {
        this.renderExploreHierarchy();
        this.exploreHistory = [];
        this.exploreHistoryIndex = -1;
        this.updateExploreNavButtons();
    }

    updateExploreNavButtons() {
        const backBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('exploreBack'));
        const forwardBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('exploreForward'));
        if (backBtn) backBtn.disabled = this.exploreHistoryIndex <= 0;
        if (forwardBtn) forwardBtn.disabled = this.exploreHistoryIndex >= this.exploreHistory.length - 1;
    }

    /** @param {string} query */
    handleExploreSearch(query) {
        const container = document.getElementById('exploreContent');
        if (!container) return;

        if (!query || query.trim().length < 2) {
            this.renderExploreHierarchy();
            return;
        }

        const q = query.toLowerCase().trim();
        const data = dataService.getData();
        if (!data) return;

        /** @type {Array<{ type: string, item: { id: string }, name: unknown, icon?: string, color?: unknown }>} */
        const results = [];

        // Search categories
        (data.categories || []).forEach(cat => {
            if (cat.name.toLowerCase().includes(q) || cat.id.includes(q)) {
                results.push({ type: 'category', item: cat, name: cat.name, icon: cat.icon || '[cat]' });
            }
        });

        // Search classes
        (data.classes || []).forEach(cls => {
            if (cls.name.toLowerCase().includes(q) || cls.id.includes(q)) {
                results.push({ type: 'class', item: cls, name: cls.name, icon: '[class]' });
            }
        });

        // Search maps
        (data.maps || []).forEach(map => {
            const searchText = [map.name, map.id, ...(map.keywords || [])].join(' ').toLowerCase();
            if (searchText.includes(q)) {
                results.push({ type: 'map', item: map, name: map.name, color: map.style?.['color'] });
            }
        });

        // Search books
        (data.books || []).forEach(book => {
            const searchText = [book.title || book['name'], book.id, ...(book.keywords || [])].join(' ').toLowerCase();
            if (searchText.includes(q)) {
                results.push({ type: 'book', item: book, name: book.title || book['name'], icon: '[book]' });
            }
        });

        // Render results
        let html = `<div class="explore-search-results"><h3>Search results for "${this.escapeHtml(query)}" (${results.length})</h3>`;
        if (results.length === 0) {
            html += '<p class="text-muted">No results found.</p>';
        } else {
            results.slice(0, 50).forEach(r => {
                html += `<div class="explore-item explore-item--${r.type}" data-type="${r.type}" data-id="${r.item.id}">
                    ${r.color ? `<span class="explore-item__color" style="background: ${r.color}"></span>` : `<span class="explore-item__icon">${r.icon || ''}</span>`}
                    <span class="explore-item__name">${this.escapeHtml(r.name)}</span>
                    <span class="explore-item__type">${r.type}</span>
                </div>`;
            });
        }
        html += '</div>';
        container.innerHTML = html;

        /** @type {NodeListOf<ViewElement>} */ (container.querySelectorAll('.explore-item[data-type]')).forEach(item => {
            item.addEventListener('click', () => {
                this.showEntityInfo(/** @type {string} */ (item.dataset['type']), /** @type {string} */ (item.dataset['id']));
            });
        });
    }

    // ============================================
    // Advanced Features
    // ============================================

    // Class collapse/expand persistence
    /** @param {string} classId */
    isClassCollapsed(classId) {
        try {
            return readStored(`class-collapsed.${classId}`) === 'true';
        } catch { return false; }
    }

    /** @param {string} classId @param {boolean} collapsed */
    setClassCollapsed(classId, collapsed) {
        try {
            writeStored(`class-collapsed.${classId}`, collapsed ? 'true' : 'false');
        } catch { /* ignore */ }
    }

    /** @param {string} classId @param {HtmlElementRoot} cardElement */
    toggleClassCollapse(classId, cardElement) {
        const membersEl = cardElement.querySelector('.class-card__members');
        const isCollapsed = membersEl?.classList.contains('collapsed');
        if (membersEl) {
            membersEl.classList.toggle('collapsed', !isCollapsed);
            this.setClassCollapsed(classId, !isCollapsed);
        }
    }

    // Variants expansion — track expanded state so it persists across re-renders
    _expandedVariants = new Set();

    /** @param {string} mapId @param {HtmlElementRoot} parentElement */
    toggleVariants(mapId, parentElement) {
        const variantContainer = parentElement.querySelector(`.variants-container[data-parent-id="${mapId}"]`);
        if (variantContainer) {
            const expanding = !variantContainer.classList.contains('variants-container--expanded');
            variantContainer.classList.toggle('variants-container--expanded', expanding);
            const btn = /** @type {ViewElement | null} */ (parentElement.querySelector(`.variants-toggle[data-map-id="${mapId}"]`));
            if (btn) btn.classList.toggle('active', expanding);
            if (expanding) this._expandedVariants.add(mapId);
            else this._expandedVariants.delete(mapId);
        }
    }

    restoreExpandedVariants() {
        for (const mapId of this._expandedVariants) {
            const container = /** @type {HtmlRoot} */ (document).querySelector(`.variants-container[data-parent-id="${mapId}"]`);
            if (container) {
                container.classList.add('variants-container--expanded');
                const btn = /** @type {ViewElement | null} */ (/** @type {HtmlRoot} */ (document).querySelector(`.variants-toggle[data-map-id="${mapId}"]`));
                if (btn) btn.classList.add('active');
            }
        }
    }

    /** @param {MapRecord} map @param {boolean} _isLoaded */
    renderVariantsDropdown(map, _isLoaded) {
        if (!map.variants || map.variants.length === 0) return '';

        const visibleVariants = map.variants.filter(variant => !variant['hidden']);
        if (!visibleVariants.length) return '';
        const expandedByDefault = this.shouldExpandVariantsByDefault(map);
        let html = `<div class="variants-container ${expandedByDefault ? 'variants-container--expanded variants-container--default-expanded' : ''}" data-parent-id="${map.id}">`;
        visibleVariants.forEach(variant => {
            const variantLoaded = this.isMapLoadedState(variant.id, {});
            const description = variant.description || '';
            const hasFgb = !!(variant.files?.fgb || variant.files?.['image']);
            const variantThumb = this.renderThumbnailImage(variant.id, '', '40px');
            const variantPreview = this.renderThumbnailImage(variant.id, '', '120px', { defer: 'hover' });
            html += `<div class="variant-item ${variantLoaded ? 'variant-item--loaded' : ''}" data-map-id="${variant.id}">
                ${variantThumb ? `<div class="variant-item__thumb">${variantThumb}<div class="variant-item__preview">${variantPreview}</div></div>` : '<div class="variant-item__thumb variant-item__thumb--missing"></div>'}
                <div class="variant-item__info">
                    <div class="variant-item__name">${this.escapeHtml(variant.label || variant.id)}</div>
                    ${description ? `<div class="variant-item__description">${this.escapeHtml(description)}</div>` : ''}
                </div>
                <div class="variant-item__actions">
                    ${hasFgb ? `<button class="btn btn--icon btn--xs visibility-btn" data-map-id="${variant.id}" title="${variantLoaded ? 'Hide' : 'Show'}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                    </button>` : ''}
                    ${hasFgb ? `<button class="btn btn--icon btn--xs load-btn" data-map-id="${variant.id}" title="${variantLoaded ? 'Unload' : 'Load'}">${this.getLoadButtonIcon(variantLoaded)}</button>` : ''}
                    <button class="btn btn--icon btn--xs copy-url-btn" data-map-id="${variant.id}" title="Copy shareable URL">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                    </button>
                    <button class="btn btn--icon btn--xs download-fgb-btn" data-map-id="${variant.id}" title="Download FGB">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                    </button>
                    <div class="overflow-menu">
                        <button class="overflow-menu__trigger" title="More actions"></button>
                        <div class="overflow-menu__dropdown">
                            <button class="overflow-menu__item visibility-btn" data-map-id="${variant.id}">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                Toggle visibility
                            </button>
                            <button class="overflow-menu__item copy-url-btn" data-map-id="${variant.id}">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                                Copy URL
                            </button>
                            <button class="overflow-menu__item download-fgb-btn" data-map-id="${variant.id}">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                Download FGB
                            </button>
                            ${variant.files?.geojson ? `<a href="${variant.files.geojson}" class="overflow-menu__item" download>
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                Download Original
                            </a>` : ''}
                        </div>
                    </div>
                </div>
            </div>`;
        });
        html += '</div>';
        return html;
    }

    /** @param {MapRecord} _map */
    shouldExpandVariantsByDefault(_map) {
        // NOTHING EXPANDS ITS VARIANTS BY DEFAULT. This used to name four layers --
        // eds-1971, eds-1977, eds-1980 and eds-1983 -- and every one of them was an
        // Electoral Divisions card, so collapsing the ED items empties the rule entirely
        // rather than leaving a filtered remnant behind.
        //
        // Kept as a method rather than deleted because both call sites pass a map and the
        // toggle they drive still works: a user opens the variants they want. Add an id
        // here only to override that deliberately.
        return false;
    }

    // URL state helpers
    getMapIdsFromURL() {
        const hash = window.location.hash;
        const layersMatch = hash.match(/layers=([^&]+)/);
        if (layersMatch) {
            return /** @type {string} */ (layersMatch[1]).split('%2C').map(decodeURIComponent);
        }
        return [];
    }

    // ============================================
    // Global Entity Search - Spatial Index (Step 10)
    // ============================================

    async loadSpatialIndex() {
        // Delegate to featureLoader — avoids duplicating the 15 MB fetch
        await featureLoader.ensureInitialized();
        return { features: featureLoader.spatialIndex || [] };
    }

    /** @param {string} query @param {number} [limit] @returns {Promise<NominatimPlace[]>} */
    async searchAddressSuggestions(query, limit = 5) {
        if (!query || query.trim().length < 3) return [];

        if (this._searchAddressAbortController) {
            this._searchAddressAbortController.abort();
        }
        this._searchAddressAbortController = new AbortController();

        const encoded = encodeURIComponent(query.trim());
        const url = `https://nominatim.openstreetmap.org/search?q=${encoded}&format=json&addressdetails=1&limit=${limit}&countrycodes=gb,ie`;
        const response = await fetch(url, {
            headers: { 'Accept': 'application/json' },
            signal: this._searchAddressAbortController.signal
        });
        if (!response.ok) throw new Error(`Address lookup failed (${response.status})`);
        const data = await response.json();
        return Array.isArray(data) ? data : [];
    }

    /** @param {NominatimPlace | null | undefined} place */
    buildAddressDisplayName(place) {
        if (!place) return '';
        const addr = place.address || {};
        const parts = [];
        if (addr['house_number'] && addr['road']) parts.push(`${addr['house_number']} ${addr['road']}`);
        else if (addr['road']) parts.push(addr['road']);
        else if (addr['name']) parts.push(addr['name']);
        if (addr['suburb']) parts.push(addr['suburb']);
        else if (addr['neighbourhood']) parts.push(addr['neighbourhood']);
        if (addr['city']) parts.push(addr['city']);
        else if (addr['town']) parts.push(addr['town']);
        else if (addr['village']) parts.push(addr['village']);
        if (addr['county']) parts.push(addr['county']);
        if (parts.length > 0) return parts.join(', ');
        return place.display_name || '';
    }

    /** @param {string} type */
    getSearchTypeIconSvg(type) {
        if (type === 'map') {
            return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4z"></path>
                <path d="M8 2v16"></path>
                <path d="M16 6v16"></path>
            </svg>`;
        }
        if (type === 'class') {
            return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="3" y="3" width="7" height="7"></rect>
                <rect x="14" y="3" width="7" height="7"></rect>
                <rect x="3" y="14" width="7" height="7"></rect>
                <rect x="14" y="14" width="7" height="7"></rect>
            </svg>`;
        }
        return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M3 7h18"></path>
            <path d="M3 12h18"></path>
            <path d="M3 17h18"></path>
        </svg>`;
    }

    /**
     * Does a query token look like it's referring to a layer rather than a
     * feature name? Tight rule — only a substring match against fields that
     * actually identify a map (id/slug/category). We deliberately exclude
     * `keywords` and the human-readable `name`, otherwise common words like
     * "grange" that happen to appear in some keyword list would be
     * misclassified.
     */
    /** @param {string} lowerToken @param {MapRecord | null | undefined} map */
    _tokenMatchesMap(lowerToken, map) {
        if (!map || !lowerToken) return false;
        if (map.id && map.id.toLowerCase().includes(lowerToken)) return true;
        if (map.slug && String(map.slug).toLowerCase().includes(lowerToken)) return true;
        if (map.category && String(map.category).toLowerCase().includes(lowerToken)) return true;
        return false;
    }

    /**
     * Split the query into feature-tokens and layer-tokens. Single-token
     * queries are always treated as a feature search even if they happen to
     * match a layer id — that's the more common intent.
     */
    /** @param {string} query @param {MapRecord[]} maps */
    _classifyQueryTokens(query, maps) {
        const raw = (query || '').trim().toLowerCase().split(/\s+/).filter(t => t.length >= 2);
        if (raw.length === 0) return { featureTokens: [], layerTokens: [] };
        if (raw.length === 1) return { featureTokens: raw, layerTokens: [] };
        /** @type {string[]} */
        const featureTokens = [];
        /** @type {string[]} */
        const layerTokens = [];
        for (const tok of raw) {
            const isLayer = maps.some(m => this._tokenMatchesMap(tok, m));
            (isLayer ? layerTokens : featureTokens).push(tok);
        }
        // Pathological case — every token classifies as a layer. Demote the
        // longest one to a feature token so we still show some matches.
        if (featureTokens.length === 0 && layerTokens.length > 0) {
            const longest = /** @type {string} */ (layerTokens.slice().sort((a, b) => b.length - a.length)[0]);
            const idx = layerTokens.indexOf(longest);
            layerTokens.splice(idx, 1);
            featureTokens.push(longest);
        }
        return { featureTokens, layerTokens };
    }

    /**
     * Build a small inline-SVG locator thumbnail for a search result. Shows
     * a rough Ireland silhouette with the feature's bbox highlighted as a
     * coloured marker, so the user can see at a glance where each result
     * sits geographically.
     *
     * Cheap (no network), self-contained, and works for every feature
     * because we always have its bbox from the index.
     */
    /** @param {number[] | null | undefined} bbox @param {string | undefined} colour */
    _buildFeatureLocatorSvg(bbox, colour) {
        const W = 36, H = 44;
        // Rough island bounding box (lon -10.7..-5.3, lat 51.3..55.5) — these
        // are slightly padded so even features on the coast aren't clipped.
        const IRE = { minX: -10.7, maxX: -5.3, minY: 51.3, maxY: 55.5 };
        /** @param {number} lon */
        const lonToPx = (lon) => ((lon - IRE.minX) / (IRE.maxX - IRE.minX)) * W;
        /** @param {number} lat */
        const latToPx = (lat) => ((IRE.maxY - lat) / (IRE.maxY - IRE.minY)) * H;
        // Coarse silhouette of the island (32 vertices, hand-traced from the
        // 1m-coastline FGB, lat-lon → SVG-px). Enough to be recognisable at
        // 36×44.
        const silhouette = '7.5,9 9,5 12,3 16,2 20,2 24,4 27,7 30,11 32,15 32,19 31,22 32,26 31,30 29,33 27,36 24,38 20,39 16,39 13,37 11,35 9,32 7,28 6,24 5,20 5,16 6,13';
        const safeColour = String(colour || MAP_COLOURS.layer).replace(/[^#0-9a-zA-Z(),. ]/g, '');
        if (!Array.isArray(bbox) || bbox.length !== 4) {
            return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><polygon points="${silhouette}" fill="#e5edf3" stroke="#a8b5be" stroke-width="0.8"/></svg>`;
        }
        const [minLon, minLat, maxLon, maxLat] = /** @type {[number, number, number, number]} */ (bbox);
        const cx = (minLon + maxLon) / 2;
        const cy = (minLat + maxLat) / 2;
        const px = lonToPx(cx);
        const py = latToPx(cy);
        // Scale dot radius by feature size, clamped — tiny features still
        // get a visible dot.
        const diagDeg = Math.hypot(maxLon - minLon, maxLat - minLat);
        const radius = Math.max(1.5, Math.min(8, diagDeg * 6));
        return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="search-autocomplete__locator">
            <polygon points="${silhouette}" fill="#e5edf3" stroke="#a8b5be" stroke-width="0.8"/>
            <circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="${radius.toFixed(2)}" fill="${safeColour}" fill-opacity="0.65" stroke="${safeColour}" stroke-width="1"/>
        </svg>`;
    }

    /**
     * Load + cache a townland feature-index. Schema:
     *   { mapId, totalFeatures, columns: [...,'name'], features: [[minX,minY,maxX,maxY,diag,chunk,name], ...] }
     * Returns an array of { name, bbox, chunk } objects, or null on failure.
     */
    /** @param {string} mapId */
    async _loadTownlandFeatureIndex(mapId) {
        this._townlandIndexCache ||= new Map();
        if (this._townlandIndexCache.has(mapId)) {
            return this._townlandIndexCache.get(mapId);
        }
        try {
            const url = `data/maps/townlands/${mapId}-feature-index.json`;
            const resp = await fetch(url);
            if (!resp.ok) { this._townlandIndexCache.set(mapId, null); return null; }
            /** @type {{ columns?: string[], features?: unknown[][] }} */
            const data = await resp.json();
            const cols = data.columns || ['minX', 'minY', 'maxX', 'maxY', 'diag', 'chunk', 'name'];
            const ix = {
                minX: cols.indexOf('minX'),
                minY: cols.indexOf('minY'),
                maxX: cols.indexOf('maxX'),
                maxY: cols.indexOf('maxY'),
                chunk: cols.indexOf('chunk'),
                name: cols.indexOf('name'),
            };
            if (ix.name < 0) {
                // Old-format index without names; can't search by name.
                this._townlandIndexCache.set(mapId, null);
                return null;
            }
            // A row is [minX, minY, maxX, maxY, diag, chunk, name] in its columns' order.
            const out = (data.features || []).map(r => ({
                name: /** @type {string} */ (r[ix.name]),
                bbox: /** @type {number[]} */ ([r[ix.minX], r[ix.minY], r[ix.maxX], r[ix.maxY]]),
                chunk: r[ix.chunk],
            }));
            this._townlandIndexCache.set(mapId, out);
            return out;
        } catch {
            this._townlandIndexCache.set(mapId, null);
            return null;
        }
    }

    /** @param {string} query */
    async searchFeatures(query) {
        if (!query || query.length < 2) return [];

        // Use the raw maps array (includes hidden maps like deds-ni-1926) so
        // those are findable as layer-qualifiers, plus inline variants so a
        // user can scope by ni-townlands / roi-townlands etc.
        const rawMaps = /** @type {MapRecord[]} */ (dataService.maps?.maps || []);
        /** @type {MapRecord[]} */
        const maps = [];
        for (const m of rawMaps) {
            maps.push(m);
            if (Array.isArray(m.variants)) {
                for (const v of m.variants) {
                    // Variants inherit category from the parent unless overridden; a variant is a map of its own.
                    maps.push(/** @type {MapRecord} */ ({ ...v, category: v['category'] || m.category }));
                }
            }
        }
        const mapById = new Map(maps.map(m => [m.id, m]));
        const { featureTokens, layerTokens } = this._classifyQueryTokens(query, maps);
        if (featureTokens.length === 0) return [];

        // The substring-API/index doesn't handle space-separated feature names
        // well, so probe with the longest feature-token and re-filter locally.
        const probe = /** @type {string} */ (featureTokens.slice().sort((a, b) => b.length - a.length)[0]);
        const candidatePoolSize = layerTokens.length > 0 ? 100 : 60;

        // The index's features, and townland rows (which have no id).
        /** @type {Array<{ id?: string | null | undefined, mapId: string, name?: string | undefined, bbox: number[], [key: string]: unknown }> | null} */
        let candidates = await featureLoader.searchViaAPI(probe, candidatePoolSize);
        if (!candidates) {
            await featureLoader.ensureInitialized();
            if (featureLoader.useChunkedIndex) {
                await featureLoader._ensureFullIndex();
            }
            candidates = [];
            for (const feature of (featureLoader.spatialIndex || [])) {
                const name = (feature.name || '').toLowerCase();
                if (name.includes(probe)) {
                    candidates.push({
                        id: feature.id,
                        name: feature.name,
                        mapId: feature.mapId,
                        bbox: feature.bbox,
                        centroid: feature['centroid'],
                    });
                    if (candidates.length >= candidatePoolSize) break;
                }
            }
        }

        // When the query has a layer-qualifier the API's global top-100 may
        // truncate before reaching matches in that specific layer (e.g. there
        // are many "Grange" townlands but they sort alphabetically after
        // "Grange" features in other maps). Augment the candidate pool by
        // searching the per-map indices for the matching layers directly.
        // Townlands have a distinct on-R2 feature-index format keyed under
        // data/maps/townlands/ and are handled separately.
        if (layerTokens.length > 0) {
            // Score each layer-matching map so canonical/whole-id matches
            // (e.g. "ni-townlands") rank above peripheral ones (e.g. county
            // variants which don't even have a per-map index). Then cap.
            /** @param {string} lt @param {MapRecord} m */
            const _layerMatchScore = (lt, m) => {
                if (!m) return 0;
                const id = (m.id || '').toLowerCase();
                const slug = String(m.slug || '').toLowerCase();
                const cat = String(m.category || '').toLowerCase();
                let s = 0;
                if (id === lt) s += 6;
                else if (id.startsWith(lt + '-') || id.endsWith('-' + lt)) s += 5;
                else if (id.includes(lt)) s += 3;
                if (slug === lt) s += 4;
                else if (slug.includes(lt)) s += 2;
                if (cat === lt) s += 3;
                else if (cat.includes(lt)) s += 1;
                return s;
            };
            const matchingMaps = maps
                .map(m => ({
                    m,
                    s: layerTokens.reduce((acc, lt) => acc + _layerMatchScore(lt, m), 0),
                }))
                .filter(x => x.s > 0)
                .sort((a, b) => b.s - a.s)
                .slice(0, 8)
                .map(x => x.m);
            const seen = new Set(candidates.map(c => `${c.mapId}::${c.id ?? c.name}`));
            // The maps' indexes in one request, not one each (QA 2026-11-11, M9); the loop below
            // then reads them from featureLoader's cache.
            await featureLoader.loadMapIndexes(matchingMaps.map(m => m.id).filter(id => !this._isTownlandMapId(id))).catch(() => null);
            for (const m of matchingMaps) {
                const isTownland = m.id === 'ni-townlands' || m.id === 'roi-townlands'
                    || m.id === 'all-ireland-townlands';
                if (isTownland) {
                    const tl = await this._loadTownlandFeatureIndex(m.id);
                    if (!tl) continue;
                    for (const f of tl) {
                        const name = (f.name || '').toLowerCase();
                        if (!name.includes(probe)) continue;
                        const k = `${m.id}::${f.name}::${f.bbox?.join?.(',') || ''}`;
                        if (seen.has(k)) continue;
                        seen.add(k);
                        candidates.push({
                            id: null,
                            name: f.name,
                            mapId: m.id,
                            bbox: f.bbox,
                            centroid: null,
                        });
                    }
                    continue;
                }
                let perMap;
                try { perMap = await featureLoader.loadMapIndex(m.id); }
                catch { perMap = null; }
                if (!perMap) continue;
                for (const f of perMap) {
                    const name = (f.name || '').toLowerCase();
                    if (!name.includes(probe)) continue;
                    const k = `${f.mapId || m.id}::${f.id ?? f.name}`;
                    if (seen.has(k)) continue;
                    seen.add(k);
                    candidates.push({
                        id: f.id,
                        name: f.name,
                        mapId: f.mapId || m.id,
                        bbox: f.bbox,
                        centroid: f['centroid'],
                    });
                }
            }
        }

        if (candidates.length === 0) return [];

        const scored = [];
        for (const c of candidates) {
            const name = (c.name || '').toLowerCase();

            // All feature-tokens must appear in the name; otherwise drop.
            let allMatch = true;
            let nameScore = 0;
            for (const ft of featureTokens) {
                if (!name.includes(ft)) { allMatch = false; break; }
                nameScore += 1;
                if (name.startsWith(ft)) nameScore += 1;
                // Whole-word bonus
                if (new RegExp(`\\b${ft.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(name)) nameScore += 1;
            }
            if (!allMatch) continue;

            // Layer-token boost — heavy weight so layer-qualified matches
            // float to the top.
            const map = mapById.get(c.mapId);
            let layerScore = 0;
            for (const lt of layerTokens) {
                if (this._tokenMatchesMap(lt, map)) layerScore += 1;
            }

            scored.push({ ...c, score: nameScore + layerScore * 10, layerScore });
        }

        scored.sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            return (a.name || '').localeCompare(b.name || '');
        });

        // The /_api/search endpoint and the global _names.json index both
        // omit bbox to keep the index small. For the locator-thumb to work
        // we need bbox per result, so enrich any missing bbox by consulting
        // already-cached per-map indices. Limited to a fixed pool of unique
        // mapIds in the top results to bound network cost.
        await this._enrichResultsWithBbox(scored.slice(0, 50));

        return scored;
    }

    /**
     * Best-effort bbox enrichment for results that came back from the
     * lightweight names index without one. Loads the per-map spatial-index
     * for the ~10 most-common mapIds in the result set and fills in bbox
     * by name lookup. Cached, so subsequent searches over the same map
     * don't re-fetch.
     */
    /** @param {string} mapId */
    _isTownlandMapId(mapId) {
        return mapId === 'ni-townlands' || mapId === 'roi-townlands' || mapId === 'all-ireland-townlands';
    }

    /** @param {FeatureSearchResult[]} results */
    async _enrichResultsWithBbox(results) {
        const needs = results.filter(r => !Array.isArray(r.bbox) || r.bbox.length !== 4);
        if (needs.length === 0) return;
        // Group by mapId; load each map's index once.
        const mapIds = new Set(needs.map(r => r.mapId).filter(Boolean));
        // Cap to avoid loading dozens of indices at once. Take the most
        // frequent mapIds first.
        /** @type {Map<string, number>} */
        const counts = new Map();
        for (const r of needs) counts.set(r.mapId, (counts.get(r.mapId) || 0) + 1);
        const ranked = [...mapIds].sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0)).slice(0, 30);
        // One /_api/spatial request for all of them (it was one per map, about 30 per search:
        // QA 2026-11-11, M9); the per-map reads below then come from featureLoader's cache.
        await featureLoader.loadMapIndexes(ranked.filter(mid => !this._isTownlandMapId(mid))).catch(() => null);
        const lookups = await Promise.all(ranked.map(async mid => {
            try {
                const isTownland = mid === 'ni-townlands' || mid === 'roi-townlands' || mid === 'all-ireland-townlands';
                const features = isTownland
                    ? await this._loadTownlandFeatureIndex(mid)
                    : await featureLoader.loadMapIndex(mid);
                if (!features) return /** @type {[string, null]} */ ([mid, null]);
                /** @type {Map<string, number[]>} */
                const byName = new Map();
                for (const f of features) {
                    if (f?.name && Array.isArray(f.bbox)) byName.set(String(f.name).toLowerCase(), f.bbox);
                }
                return /** @type {[string, Map<string, number[]>]} */ ([mid, byName]);
            } catch {
                return /** @type {[string, null]} */ ([mid, null]);
            }
        }));
        const tableByMap = new Map(lookups);
        for (const r of needs) {
            const t = tableByMap.get(r.mapId);
            if (!t) continue;
            const bb = t.get(String(r.name || '').toLowerCase());
            if (bb) r.bbox = bb;
        }
    }

    /** @param {FeatureSearchResult[]} results @param {string} query */
    renderFeatureSearchResults(results, query) {
        const autocomplete = document.getElementById('searchAutocomplete');
        if (!autocomplete) return;

        if (results.length === 0) {
            autocomplete.innerHTML = '<div class="search-autocomplete__empty">No features found</div>';
            autocomplete.classList.remove('hidden');
            return;
        }

        const html = results.map(result => {
            const data = dataService.getData();
            const mapConfig = data?.maps?.find(m => m.id === result.mapId);
            const mapName = mapConfig?.name || result.mapId;

            return `<div class="search-autocomplete__item search-autocomplete__item--feature"
                         data-type="feature"
                         data-feature-id="${result.id}"
                         data-map-id="${result.mapId}"
                         data-bbox="${result.bbox?.join(',') || ''}"
                         data-centroid="${/** @type {number[] | undefined} */ (result['centroid'])?.join(',') || ''}">
                <span class="search-autocomplete__icon">&#128269;</span>
                <div class="search-autocomplete__content">
                    <span class="search-autocomplete__name">${this.highlightText(result.name, query)}</span>
                    <span class="search-autocomplete__meta">${this.escapeHtml(mapName)}</span>
                </div>
            </div>`;
        }).join('');

        autocomplete.innerHTML = html;
        autocomplete.classList.remove('hidden');

        // Add click handlers
        /** @type {NodeListOf<ViewElement>} */ (autocomplete.querySelectorAll('.search-autocomplete__item--feature')).forEach(item => {
            item.addEventListener('click', () => {
                const bboxStr = item.dataset['bbox'];
                const mapId = /** @type {string} */ (item.dataset['mapId']);
                const featureId = /** @type {string} */ (item.dataset['featureId']);

                if (bboxStr) {
                    const bbox = bboxStr.split(',').map(Number);
                    this.zoomToFeature(bbox, mapId, featureId);
                }

                this.hideAutocomplete();
            });
        });
    }

    /** @param {number[] | null | undefined} bbox @param {string} mapId @param {string | number} featureId @param {string | null} [featureName] */
    zoomToFeature(bbox, mapId, featureId, featureName = null) {
        // Load only the selected feature when supported, otherwise fallback to full layer load.
        if (mapId && featureId && this.onLoadSingleFeature) {
            this.onLoadSingleFeature(mapId, featureId, featureName, bbox, { isolate: true });
        } else if (mapId && this.onMapLoad) {
            const loadedIds = this.getMapIdsFromURL();
            if (!loadedIds.includes(mapId)) this.onMapLoad(mapId);
        }

        // Zoom to bbox
        if (bbox && bbox.length === 4 && this.onZoomToBbox) {
            // bbox format: [minLon, minLat, maxLon, maxLat]
            const [minLon, minLat, maxLon, maxLat] = bbox;
            this.onZoomToBbox([
                [minLat, minLon],
                [maxLat, maxLon]
            ]);
        }

        // Highlight the feature after loading
        if (featureId && this.onHighlightFeature) {
            setTimeout(() => {
                this.onHighlightFeature(mapId, featureId);
            }, 500);
        }

        this.announce(`Zooming to ${featureName || featureId}`);
    }

    /** @param {string | undefined} text @param {string} query */
    highlightText(text, query) {
        if (!query || !text) return this.escapeHtml(text);

        const lowerText = text.toLowerCase();
        const lowerQuery = query.toLowerCase();
        const index = lowerText.indexOf(lowerQuery);

        if (index === -1) return this.escapeHtml(text);

        const before = text.slice(0, index);
        const match = text.slice(index, index + query.length);
        const after = text.slice(index + query.length);

        return `${this.escapeHtml(before)}<mark>${this.escapeHtml(match)}</mark>${this.escapeHtml(after)}`;
    }

    /** @param {number[][]} bounds [[south, west], [north, east]] @param {string[]} loadedMapIds */
    async getFeaturesInViewport(bounds, loadedMapIds) {
        /** @type {import('./feature-loader.js').SpatialFeature[]} */
        const results = [];
        const [southWest, northEast] = /** @type {[number[], number[]]} */ (bounds);

        for (const mapId of loadedMapIds) {
            // Use featureLoader's per-map data (loaded by loadMapIndex in app.js loadMap)
            const mapFeatures = featureLoader.spatialIndexByMap.get(mapId) || [];

            for (const feature of mapFeatures) {
                if (!feature['centroid']) continue;

                const [lon, lat] = /** @type {[number, number]} */ (/** @type {number[]} */ (feature['centroid']));

                if (lat >= /** @type {number} */ (southWest[0]) && lat <= /** @type {number} */ (northEast[0]) &&
                    lon >= /** @type {number} */ (southWest[1]) && lon <= /** @type {number} */ (northEast[1])) {
                    results.push(feature);
                }
            }
        }

        return results;
    }
}

// Export singleton
const uiController = new UIController();

// Attach to window for onclick handlers in dynamic HTML
if (typeof window !== 'undefined') {
    window.uiController = uiController;
}

// ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ Thumbnail hover preview ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬
(function initThumbnailPreview() {
    const preview = document.createElement('div');
    preview.className = 'thumbnail-preview';
    preview.innerHTML = '<img>';
    document.body.appendChild(preview);
    // The preview's own image, just written.
    const previewImg = /** @type {HTMLImageElement} */ (preview.querySelector('img'));

    const ZONE_SELECTOR = '.thumb-zone';
    const OFFSET_X = 16;
    const OFFSET_Y = 16;

    document.addEventListener('mouseenter', (e) => {
        if (!e.target || !(/** @type {Element} */ (e.target)).closest) return;
        const zone = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest(ZONE_SELECTOR));
        if (!zone) return;
        const img = zone.querySelector('img');
        if (!img || img.style.display === 'none') return;
        previewImg.src = img.src;
        preview.style.display = 'block';
    }, { capture: true, signal: uiController.lifecycle.signal });

    document.addEventListener('mouseleave', (e) => {
        if (!e.target || !(/** @type {Element} */ (e.target)).closest) return;
        const zone = /** @type {ViewElement | null} */ (/** @type {Element} */ (e.target).closest(ZONE_SELECTOR));
        if (!zone) return;
        // Only hide if we're actually leaving the zone (not entering a child)
        if (!zone.contains(/** @type {Node | null} */ (e.relatedTarget))) {
            preview.style.display = 'none';
        }
    }, { capture: true, signal: uiController.lifecycle.signal });

    document.addEventListener('mousemove', (e) => {
        if (preview.style.display !== 'block') return;
        const pw = 162;
        const ph = 162;
        let x = e.clientX + OFFSET_X;
        let y = e.clientY + OFFSET_Y;
        if (x + pw > window.innerWidth) x = e.clientX - OFFSET_X - pw;
        if (y + ph > window.innerHeight) y = e.clientY - OFFSET_Y - ph;
        preview.style.left = x + 'px';
        preview.style.top = y + 'px';
    }, { signal: uiController.lifecycle.signal });
    uiController.ensureMobileThumbnailDismissal?.();
})();

export default uiController;



