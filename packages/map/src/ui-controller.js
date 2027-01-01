/**
 * NI Boundaries - UI Controller
 * Handles split-pane layout, search, filtering, map catalogue, and UI interactions
 *
 * UIController keeps the pane's state (the constructor) and its start-up (init). Its other methods are in the
 * modules under packages/map/src/ui/, one concern each, installed on UIController.prototype by installMethods
 * (./app/install-methods.mjs), so `this.renderFlatView()` and the rest work as before (refactor R8a, 5 Dec 2026).
 */
import { readStored } from './storage-keys.mjs';
import { catalogueNextRequested, initialCatalogueRoute } from './catalogue/flag.js';
import { CATALOGUE_VIEW, MOBILE_CATALOGUE, SPLIT_LAYOUT } from './ui-state-machines.mjs';
import { createFlag, createState } from './state-helpers.mjs';
import { installMethods } from './app/install-methods.mjs';
import { CatalogueNavMethods } from './ui/catalogue-nav.js';
import { MapDetailsMethods } from './ui/map-details.js';
import { FeatureActionMethods } from './ui/feature-actions.js';
import { BookViewerMethods } from './ui/books.js';
import { SplitLayoutMethods } from './ui/split-layout.js';
import { ThumbnailMethods } from './ui/thumbnails.js';
import { CatalogueSearchMethods } from './ui/catalogue-search.js';
import { FlatViewMethods } from './ui/flat-view.js';
import { FlatViewRenderMethods } from './ui/flat-view-render.js';
import { MapListMethods } from './ui/map-list.js';
import { C1CardMethods } from './ui/c1-cards.js';
import { MapCardMethods } from './ui/map-cards.js';
import { CatalogueFilterMethods } from './ui/catalogue-filters.js';
import { FeatureInfoMethods } from './ui/feature-info.js';
import { EntityTableMethods } from './ui/entity-table.js';
import { EntityPageMethods } from './ui/entity-pages.js';
import { LoadButtonMethods } from './ui/load-buttons.js';
import { ActiveLayerMethods } from './ui/active-layers.js';
import { TablesTabMethods } from './ui/tables-tab.js';
import { SearchBoxMethods } from './ui/search-box.js';
import { setupMapsIntro } from './ui/maps-intro.js';
import { FeatureSearchMethods } from './ui/feature-search.js';
import { ExploreTabMethods } from './ui/explore-tab.js';

/** @typedef {import('./ui-controller-types.d.ts').UiCallbacks} UiCallbacks */
/** @typedef {import('./ui-controller-types.d.ts').CatalogueHistoryEntry} CatalogueHistoryEntry */
/** @typedef {import('./data-service.js').BooksDocument} BooksDocument */
/** @typedef {import('./catalogue/catalogue-types.d.ts').CatalogueSearchRecord} CatalogueSearchRecord */
/** @typedef {import('./ui-controller-types.d.ts').ViewElement} ViewElement */
/** @typedef {import('./ui-controller-types.d.ts').HtmlElementRoot} HtmlElementRoot */
/** @typedef {import('./ui-controller-types.d.ts').MapListOptions} MapListOptions */
/** @typedef {import('./ui-controller-types.d.ts').DetailViewState} DetailViewState */
/** @typedef {import('./ui-controller-types.d.ts').FeatureThumbnailManifest} FeatureThumbnailManifest */
/** @typedef {import('./ui-controller-types.d.ts').BrowseItem} BrowseItem */
/** @typedef {import('./ui-controller-types.d.ts').EntityDetail} EntityDetail */
/** @typedef {import('./ui-controller-types.d.ts').TablesState} TablesState */
/** @typedef {import('./ui-controller-types.d.ts').ExploreHistoryEntry} ExploreHistoryEntry */

// Derived kinds, not state (architecture rule R7): each is worked out from data where it is read.
/** @typedef {'candidate' | 'party' | 'constituency' | 'dea' | 'lgd'} EntityKind the kind of record an entity page shows (an entry's `kind`) */

/**
 * The controller as its methods see it: UIController with every method module's methods (installMethods, below).
 * @typedef {UIController
 *   & CatalogueNavMethods & MapDetailsMethods & FeatureActionMethods & BookViewerMethods & SplitLayoutMethods & ThumbnailMethods
 *   & CatalogueSearchMethods & FlatViewMethods & FlatViewRenderMethods & MapListMethods & C1CardMethods & MapCardMethods
 *   & CatalogueFilterMethods & FeatureInfoMethods & EntityTableMethods & EntityPageMethods & LoadButtonMethods & ActiveLayerMethods
 *   & TablesTabMethods & SearchBoxMethods & FeatureSearchMethods & ExploreTabMethods} UIControllerThis
 */
/**
 * The class alone, whose constructor declares the controller's fields: a method module types a field it sets
 * by it (`@type {UIControllerFields['name']}`), so its class does not declare the field a second time.
 * @typedef {UIController} UIControllerFields
 */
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
        /** @type {UiCallbacks['onClearAllLayers']} */ this.onClearAllLayers = undefined;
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
        /** @type {AbortController | null} */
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
        /** The map whose source list each open Details page was reached from (ui/map-details.js). and how far down it the reader was. @type {Map<string, { id: string, scrollTop: number }>} */
        this._detailFrom = new Map();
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

    /** @this {UIControllerThis} */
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
                } catch {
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
                } catch {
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
        // Phelim Birch's introduction to the Maps page, closed for good by its button (owner, 23 Dec 2026).
        setupMapsIntro(document, (() => { try { return window.localStorage; } catch { return null; } })(), this.lifecycle.signal);
        this.setupCatalogueNav();
        this.setupCatalogueViewToggle();
        this.setupMobileMenu();
        this.ensureThumbnailManifest().catch(() => {});
        this.ensureFeatureCountManifest().catch(() => {});
        return this;
    }

    /** Removes the listeners the controller put on document and its containers, and the catalogue's (R8). @this {UIControllerThis} */
    dispose() {
        this.lifecycle.abort();
        this._catalogueSplit?.dispose();
        this._catalogueNext?.dispose();
    }

    /** @param {string} message @this {UIControllerThis} */
    announce(message) {
        const announcer = document.getElementById('announcer');
        if (announcer) {
            announcer.textContent = '';
            requestAnimationFrame(() => { announcer.textContent = message; });
        }
    }

    /**
     * The rebuilt catalogue (packages/map/src/catalogue/), mounted in place of the flat view when
     * catalogueNextRequested() -- on the test site only, until it is approved. Loaded on demand,
     * so the live pane carries none of its code.
     */
    /** The rebuilt catalogue, made once however many ask: each listens to the page's history. @this {UIControllerThis} */
    async _catalogueNextReady() {
        if (this._catalogueNext) return;
        this._catalogueNextLoading = this._catalogueNextLoading || import('./catalogue/index.js')
            .then(({ CatalogueNext }) => { this._catalogueNext = new CatalogueNext(this); });
        await this._catalogueNextLoading;
    }

    /** @param {HtmlElementRoot} container @param {{ query?: string }} [options] @this {UIControllerThis} */
    async _renderCatalogueNext(container, options = {}) {
        await this._catalogueNextReady();
        container.classList.remove('catalogue-flat-view--search', 'catalogue-flat-view--book-viewer');
        // Made by the import above.
        await /** @type {import('./catalogue/index.js').CatalogueNext} */ (this._catalogueNext).render(container, options);
        container.dataset['rendered'] = 'next';
        return true;
    }

    /** A statistic's subject and choices, once the catalogue has loaded, for the strip under the map. @param {string} id @this {UIControllerThis} */
    statisticCard(id) { return this._catalogueNext?.statisticCard(id) || null; }

    /** Another place, year or area, chosen in the strip. @param {string} id @param {string} from @this {UIControllerThis} */
    changeStatistic(id, from) { return this._catalogueNext?.changeStatistic(id, from); }

    /** The two maps being compared, for the strip's controls. @this {UIControllerThis} */
    comparison() { return this._catalogueNext?.comparison() || null; }

    /** The strip's menu for a statistic. @param {HTMLElement} anchor @param {string} id @param {import('./catalogue/statistics.js').StripActions} strip @this {UIControllerThis} */
    async openStatisticMenu(anchor, id, strip) {
        await this.loadStatisticCards();
        // A phone that has not opened the catalogue yet: the menu and a comparison are the catalogue's.
        if (!this._catalogueNext?.root) await this.renderFlatView();
        this._catalogueNext?.openStatisticMenu(anchor, id, strip);
    }

    /** Load the catalogue for the strip's choices, without drawing it. @this {UIControllerThis} */
    async loadStatisticCards() {
        await this._catalogueNextReady();
        await this._catalogueNext?.load().catch(() => {});
    }

    /** The rebuilt catalogue's current view, for the page address (app.updateURLState). @this {UIControllerThis} */
    catalogueNextRoute() {
        if (this._catalogueNext) return this._catalogueNext.routeString();
        return catalogueNextRequested() ? initialCatalogueRoute() : '';
    }

    // ============================================
    // Utilities

    /** @param {unknown} text a value other than a string is written as its text, as textContent writes it @this {UIControllerThis} */
    escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = /** @type {string} */ (text);
        return div.innerHTML;
    }

    /** @param {number} bytes @this {UIControllerThis} */
    formatFileSize(bytes) {
        if (bytes >= 1048576) return `${Math.round(bytes / 1048576)} MB`;
        if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
        return `${bytes} B`;
    }

    // Variants expansion — track expanded state so it persists across re-renders
    _expandedVariants = new Set();

    // URL state helpers
    /** @this {UIControllerThis} */
    getMapIdsFromURL() {
        const hash = window.location.hash;
        const layersMatch = hash.match(/layers=([^&]+)/);
        if (layersMatch) {
            return /** @type {string} */ (layersMatch[1]).split('%2C').map(decodeURIComponent);
        }
        return [];
    }
}

// The methods live in the modules under packages/map/src/ui/, one concern each; installMethods puts them on
// UIController.prototype exactly as if they were written in this class.
installMethods(UIController, [
    CatalogueNavMethods,
    MapDetailsMethods,
    FeatureActionMethods,
    BookViewerMethods,
    SplitLayoutMethods,
    ThumbnailMethods,
    CatalogueSearchMethods,
    FlatViewMethods,
    FlatViewRenderMethods,
    MapListMethods,
    C1CardMethods,
    MapCardMethods,
    CatalogueFilterMethods,
    FeatureInfoMethods,
    EntityTableMethods,
    EntityPageMethods,
    LoadButtonMethods,
    ActiveLayerMethods,
    TablesTabMethods,
    SearchBoxMethods,
    FeatureSearchMethods,
    ExploreTabMethods
]);

// Export singleton
const uiController = /** @type {UIControllerThis} */ (new UIController());

// Attach to window for onclick handlers in dynamic HTML
if (typeof window !== 'undefined') {
    window.uiController = uiController;
}

// ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ Thumbnail hover preview ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬
(function initThumbnailPreview() {
    const preview = document.createElement('div');
    preview.className = 'thumbnail-preview';
    // A larger copy of a thumbnail already on the page, which has its own text: decoration.
    preview.setAttribute('aria-hidden', 'true');
    preview.innerHTML = '<img alt="">';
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



