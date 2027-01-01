/**
 * The rebuilt catalogue pane.
 *
 * Mounted by UIController (packages/map/src/ui-controller.js) in place of the current pane when
 * catalogueNextRequested() (packages/map/src/catalogue/flag.js) is true; nothing here runs otherwise.
 *
 * Three sections, Maps (first), Elections and Books, plus the Tables tab. Maps lists every series
 * as one row whose editions are chips: each adds its map in one click and fills with the map's own
 * colour while it is on. Rows open in place for the timeline, facts, versions, parts and the
 * remaining actions; nothing needs a separate page. Filters (where, kind, years on a slider,
 * on the map, to be added) and search narrow the same list in place; a jump bar keeps every shelf
 * in reach. Search also finds places (each named feature, with its own buttons) and people,
 * parties and sources, through the current pane's own search code.
 *
 * Data: data/catalogue/catalogue.json, built by scripts/build/catalogue/build-catalogue.mjs; places on
 * demand from data/catalogue/places.json. Map actions go through the callbacks the app already
 * gives UIController (onMapLoad, onMapUnload, onMapToggle, onDownloadFgb, onLoadElection...).
 *
 * Addresses (#...&cat=<route>, kept by app.updateURLState): maps | series/<id>[/<mapId>] |
 * elections[/<body>] | books | here/<lng>/<lat>; old #flat-card-<id> links land on their series.
 */
import { CatalogueSearch, PeopleSearch, STOP_WORDS, coveringPoint, normalise } from './search.js';
import { AddressGeocoder, parsePostcode } from './geocoder.js';
import { CATALOGUE_CSS } from './styles.js';
import { groupPlaces, singularUnit } from './place-model.mjs';
import dataService, { resolveMapDownloadUrl } from '../data-service.js';
import { CATALOGUE_CONTESTS_URL, CATALOGUE_MAP_ABOUT_URL, CATALOGUE_MAP_NOTES_URL, CATALOGUE_PEOPLE_URL, CATALOGUE_PLACES_URL } from '../api-client.mjs';
import { initialCatalogueRoute, takeCatalogueData } from './flag.js';
import { fetchWithRetry } from './fetch-retry.mjs';
import { catalogueLoadFailureText } from '../app/load-failure-text.mjs';
import { compositeChildIds } from '../map-relations.mjs';
import { icon, SHELF_ICON_IN, BOOK_CATEGORY_ICONS, MERGED_SHELVES, FLAT_SECTIONS, STATISTICS_ICONS, categoryShelfId, shelfLook } from './icons.js';
import catalogueKinds from '../../../registries/src/browser/catalogue-kinds.mjs';
import { plural, esc, yearOf, mapDate, shortProvider, inkOn, span } from './util.js';
import { accessedOn, citations } from '../../../core/src/citation-styles.mjs';
import { creditLine, derivedFromLines, derivedFromSources, mapCredit, mapCreditNames, rowCreditLine } from '../../../core/src/credits.mjs';
import { cdnUrl, namedDownload } from '../cdn-url.js';
import { openMenu, closeMenu } from './menu.js';
import { loadAuth, loginHref, openEditDialog, suggestEditOffered } from './edit.js';
import { decadeDomain, binCounts, indexOf, updateSlider, stepYear } from './slider.js';
import * as MapsView from './view-maps.js';
import * as Cards from './statistics.js';
import * as ElectionsView from './view-elections.js';
import { BODY_GROUPS, groupOfBody, shelvesOf } from './view-elections.js';
import { electionLoadIdentity } from '../election-groups.mjs';
import * as BooksView from './view-books.js';
import { CATALOGUE_TAB, followSeriesRedirect } from './route-state.mjs';
import { defineFlagFields, setHidden } from '../state-helpers.mjs';
import { forgetTypedPhrase, isLanguagePhrase, languageOptionsShown, revealLanguageOptions, typedLanguagePhrase } from './lang-reveal.js';
import { siteNumber } from '../../../core/src/format.js';
import { statisticCsvs } from '../public-map.mjs';
import { aboutFor, catalogueTrail, comparable, detailHolders, hasNoMaps, listsRow, mapTitle, ownDescription, partLabel, passesProviders, providerCounts, rowMapCount, rowProviderIds, shownCount, statisticName, topicCount, topicOf } from './row-model.mjs';
import { CREDIT_MAKERS, PROVIDERS } from './util.js';
import { nextProviderOrder, providerOrderOf } from './filter-model.mjs';
import { MAP_COLOURS } from '../views/colours.mjs';

/** @typedef {import('./catalogue-types.d.ts').CatalogueDoc} CatalogueDoc */
/** @typedef {import('./catalogue-types.d.ts').CatalogueRow} CatalogueRow */
/** @typedef {import('./catalogue-types.d.ts').CatalogueRowMember} CatalogueRowMember */
/** @typedef {import('./catalogue-types.d.ts').CatalogueRowElection} CatalogueRowElection */
/** @typedef {import('./catalogue-types.d.ts').CatalogueShelf} CatalogueShelf */
/** @typedef {import('./catalogue-types.d.ts').CatalogueSubject} CatalogueSubject */
/** @typedef {import('./catalogue-types.d.ts').CatalogueMapRec} CatalogueMapRec */
/** @typedef {import('./catalogue-types.d.ts').CataloguePeopleDoc} CataloguePeopleDoc */
/** @typedef {import('./catalogue-types.d.ts').CatalogueSearchRecord} CatalogueSearchRecord */
/** @typedef {import('./catalogue-types.d.ts').CatalogueUi} CatalogueUi */
/** @typedef {import('./catalogue-types.d.ts').CatalogueApp} CatalogueApp */
/** @typedef {import('./filter-model.mjs').ProviderOrder} ProviderOrder */
/** @typedef {import('./filter-model.mjs').ProviderOrderStep} ProviderOrderStep */
/** @typedef {import('./filter-model.mjs').ProviderChoice} ProviderChoice */
/** @typedef {import('./catalogue-types.d.ts').CatalogueMapView} CatalogueMapView */
/** @typedef {import('./search.js').PersonRow} PersonRow */
/** @typedef {import('./search.js').SearchHit} SearchHit */
/** @typedef {import('./geocoder.js').AddressResult} AddressResult */
/** @typedef {import('./menu.js').MenuItem} MenuItem */
/** @typedef {import('./slider.js').YearBin} YearBin */
/** @typedef {import('./slider.js').SliderState} SliderState */
/** @typedef {import('../data-service.js').BooksDocument} BooksDocument */
/** @typedef {import('../ui-controller-types.d.ts').MapRecord} MapRecord */
/**
 * The Maps tab's filters (toAdd: an older store's, dropped on load).
 * @typedef {{ scope: string, kind: string, from: number | null, to: number | null, onMap: boolean, undated: boolean, providers: string[], toAdd?: unknown }} MapFilters
 */
/** The Elections tab's filters. @typedef {{ body: string, ekind: string, escope: string, from: number | null, to: number | null }} ElectionFilters */
/** Which filters: the Maps tab's or the Elections tab's. @typedef {'maps' | 'elections'} FilterKey */
/**
 * A shelf as the list draws it: its subjects with the rows they show, how many, and the best search score.
 * @typedef {{ sh: CatalogueShelf, subjects: Array<{ sub: CatalogueSubject, series: CatalogueRow[], best: number }>, count: number, best: number }} VisibleShelf
 */
/**
 * The addresses for the search box (geocoder.js), with how the search for them went.
 * @typedef {{ query: string, results: AddressResult[], loading?: boolean, paused?: boolean, searched?: boolean, failed?: boolean, source?: string }} AddressState
 */
/** @typedef {import('./place-model.mjs').PlaceGroup} PlaceGroup */
/** @typedef {import('./place-model.mjs').PlaceEntry} PlaceEntry */
/**
 * What a search found besides maps: places, people, parties and sources, and people who stood; or that it is still looking.
 * @typedef {{ loading?: boolean, places?: PlaceGroup[], people?: CatalogueSearchRecord[], persons?: Array<{ row: PersonRow, score: number }> }} SearchExtras
 */
/**
 * A person whose elections are listed: each contest's key with where, for which party and whether elected.
 * @typedef {{ id: string, name: string, row: PersonRow, contests: Map<string, { place: string, party: string, won: boolean }> }} CataloguePerson
 */
/** Two maps compared: the second fades in over the first. focus: the slider takes the focus when drawn. @typedef {{ a: string, b: string, value: number, focus: boolean }} CatalogueCompare */
/** A point on the map ("What's here"). @typedef {{ lng: number, lat: number }} LngLat */
/** Who is signed in (edit.js loadAuth). @typedef {{ authenticated?: boolean, allowed?: boolean, loginUrl?: string | null, email?: string }} CatalogueAuth */
/**
 * An element the catalogue found by a data attribute (data-cn-*): the attributes its handler reads
 * are written with it in the views, and one that may be absent is tested where it is read.
 * @typedef {HTMLElement & { dataset: Record<string, string> }} DataTarget
 */
/** A part of the catalogue's markup: what it holds are HTML elements. @typedef {{ querySelector(selectors: string): HTMLElement | null }} HtmlScope */
/** A section of the open tab, for the contents drawer. @typedef {{ id: string, label: string | undefined, count: number, level: number, icon?: string, colour?: string }} ContentsSection */
const STORE = 'civgraph.catalogueNext.v2';
/** @type {MapFilters} */
const BLANK_FILTERS = { scope: '', kind: '', from: null, to: null, onMap: false, undated: false, providers: [] };
/** @type {ElectionFilters} */
const BLANK_EFILTERS = { body: '', ekind: 'general', escope: '', from: null, to: null };

const app = () => (typeof window !== 'undefined' ? /** @type {CatalogueApp | undefined} */ (window.__civgraphTest2?.['app']) : null);
// JSON.parse(null), nothing stored, is null, so the empty record.
/** @returns {{ v?: number, filters?: Partial<MapFilters>, efilters?: Partial<ElectionFilters>, opened?: string[], providerOrder?: unknown, withoutMaps?: unknown }} */
const readStore = () => { try { return JSON.parse(/** @type {string} */ (sessionStorage.getItem(STORE))) || {}; } catch { return {}; } };
// The map sections, each the maps of one kind.
// [section, kind, label, icon]: the catalogue-kinds registry's kinds (data/registries/catalogue-kinds.json), in order.
export const SECTIONS = catalogueKinds.sections.map(([id, kind, label, ic]) => [id, kind, label, ic]);
/** @type {Record<string, string>} */
const KIND_OF_SECTION = Object.fromEntries(SECTIONS.map(([id, kind]) => [id, kind]));
const SECTION_OF_KIND = Object.fromEntries(SECTIONS.map(([id, kind]) => [kind, id]));
/** @param {string | undefined} kind */
// No kind (a row not found) finds no section: the default.
export const sectionOfKind = (kind) => SECTION_OF_KIND[/** @type {string} */ (kind)] || 'boundaries';

/**
 * A count's noun, singular for one: "1 County", "32 Counties".
 * @param {string} unit
 * @param {number} n
 */
export function unitWord(unit, n) {
  return n === 1 ? singularUnit(unit) : unit;
}

// CSS.escape is missing from some old browsers, which the lib types do not allow for.
/** @param {string} s */
const cssId = (s) => (/** @type {{ escape?: unknown } | undefined} */ (window.CSS)?.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'));

export class CatalogueNext {
  /**
   * The open tab, a checked choice (route-state.mjs CATALOGUE_TAB; any other value throws).
   * @returns {'maps' | 'elections' | 'books'}
   */
  // The constructor sets the tab before anything reads it.
  get tab() { return /** @type {'maps' | 'elections' | 'books'} */ (this._tab); }
  set tab(value) { this._tab = CATALOGUE_TAB.check(value); }

  /** @param {CatalogueUi} ui */
  constructor(ui) {
    // The catalogue's lifetime (R8): its listeners on document and window pass this signal, and
    // dispose() takes them away.
    this.lifecycle = new AbortController();
    // Two-state fields as flags, and placesReady as a latch (MA-L): reads and writes unchanged.
    defineFlagFields(this, ['drawn', 'picking', 'electionsFirst', 'langNotice', 'filtersOpen', 'providerListOpen', 'showWithoutMaps']);
    defineFlagFields(this, ['placesReady', 'contestsReady'], { latch: true });
    this.ui = ui;
    // Made by load() and mount(); what reads them before then tests for them first.
    /** @type {CatalogueDoc} */
    this.data = /** @type {CatalogueDoc} */ (/** @type {unknown} */ (null));
    /** @type {Promise<void> | null} */
    this.loading = null;
    /** @type {HTMLElement} */
    this.root = /** @type {HTMLElement} */ (/** @type {unknown} */ (null));
    // Made by mount() and load(), as root and data are; declared here as made.
    /** @type {HTMLElement} */
    this.tabsEl = /** @type {HTMLElement} */ (/** @type {unknown} */ (undefined));
    /** @type {HTMLElement} */
    this.viewEl = /** @type {HTMLElement} */ (/** @type {unknown} */ (undefined));
    /** @type {HTMLElement} */
    this.pickEl = /** @type {HTMLElement} */ (/** @type {unknown} */ (undefined));
    /** @type {HTMLElement} */
    /** @type {Map<string, CatalogueRow>} */
    this.seriesById = /** @type {Map<string, CatalogueRow>} */ (/** @type {unknown} */ (undefined));
    /** @type {Map<string, CatalogueSubject>} */
    this.subjectById = /** @type {Map<string, CatalogueSubject>} */ (/** @type {unknown} */ (undefined));
    /** @type {Map<string, CatalogueShelf>} */
    this.shelfById = /** @type {Map<string, CatalogueShelf>} */ (/** @type {unknown} */ (undefined));
    /** @type {Map<string, string>} each map's row */
    this.seriesOfMap = /** @type {Map<string, string>} */ (/** @type {unknown} */ (undefined));
    /** @type {Map<string, CatalogueRowElection>} */
    this.electionByKey = /** @type {Map<string, CatalogueRowElection>} */ (/** @type {unknown} */ (undefined));
    /** @type {CatalogueSearch} */
    this.search = /** @type {CatalogueSearch} */ (/** @type {unknown} */ (undefined));
    /** @type {YearBin[]} */
    this.mapBins = /** @type {YearBin[]} */ (/** @type {unknown} */ (undefined));
    /** @type {YearBin[]} */
    this.electionBins = /** @type {YearBin[]} */ (/** @type {unknown} */ (undefined));
    /** @type {[number, number] | [null, null]} */
    this.allMapYears = /** @type {[number, number] | [null, null]} */ (/** @type {unknown} */ (undefined));
    /** @type {[number, number] | [null, null]} */
    this.allElectionYears = /** @type {[number, number] | [null, null]} */ (/** @type {unknown} */ (undefined));
    const saved = readStore();
    this.tab = 'maps';
    this.section = 'boundaries';
    /** @type {MapFilters} */
    this.filters = { ...BLANK_FILTERS, ...(saved.filters || {}) };
    // Providers chosen (registry ids), kept with the other filters; anything else stored is dropped.
    this.filters.providers = Array.isArray(this.filters.providers) ? this.filters.providers.filter((id) => typeof id === 'string') : [];
    // "On the map" has no button for now, so it cannot be left on unseen; "to be added" is per row.
    this.filters.onMap = false;
    delete this.filters.toAdd;
    // The kind is the section now, not a filter.
    this.filters.kind = '';
    // Before v3 an empty kind was the default (All); General elections are now.
    const efilters = { ...(saved.efilters || {}) };
    if ((saved.v || 0) < 3) delete efilters.ekind;
    /** @type {ElectionFilters} */
    this.efilters = { ...BLANK_EFILTERS, ...efilters, body: '' };
    /** @type {Set<string>} the shelves open */
    this.opened = new Set(saved.opened || []);
    // The filter box starts hidden behind the button beside the tabs (owner, 28 Nov 2026), and the
    // Provider list beside its button closed; the list's order is kept for the session.
    this.filtersOpen = false;
    this.providerListOpen = false;
    /** @type {ProviderOrder} */
    this.providerOrder = providerOrderOf(saved.providerOrder);
    // Categories with no maps are left out until asked for (owner, 23 Dec 2026); the choice is kept
    // with the others. It says what the list holds rather than narrowing it, so it is not counted
    // among the filters set, and clearing the filters leaves it. A link to one shows that one.
    this.showWithoutMaps = saved.withoutMaps === true;
    /** @type {Set<string>} */
    this.linkedWithoutMaps = new Set();
    /** @type {ResizeObserver | null} follows the filter box's height (measureFilterBox) */
    this.filterBoxObserver = null;
    /** @type {HTMLElement | null} */
    this.observedFilterBox = null;
    /** @type {Set<string>} the rows open */
    this.expanded = new Set();
    /** @type {Map<string, string>} each row's chosen edition */
    this.selected = new Map();
    /** @type {number | null} the place last chosen in a statistic's strip, which the next one added starts in */
    this.statisticPlace = null;
    /** @type {Set<string>} rows whose list of maps has its open map closed (none opened beneath it) */
    this.closedMaps = new Set();
    /** @type {string | null} */
    this.focusSeries = null;
    /** @type {Set<string>} */
    this.moreChips = new Set();
    /** @type {Set<string>} */
    this.moreParts = new Set();
    /** @type {Set<string>} */
    this.showTodo = new Set();
    /** @type {Set<string>} */
    this.showLocal = new Set();
    /** @type {Record<string, boolean>} which lists show in full */
    this.limits = {};
    this.query = '';
    /** @type {Map<string, SearchHit> | null} */
    this.searchHits = null;
    /** @type {{ from: number, to: number } | null} */
    this.searchPeriod = null;
    /** @type {Map<string, string> | null} each election the search found, with why */
    this.electionHits = null;
    this.electionsFirst = false;
    /** @type {Set<string> | null} */
    this.bookHits = null;
    /** @type {SearchExtras | null} */
    this.extras = null;
    // The search is the language phrase (lang-reveal.js): one line in place of the results.
    this.langNotice = false;
    this.searchToken = 0;
    /** @type {LngLat | null} */
    this.here = null;
    /** @type {CataloguePerson | null} */
    this.person = null;
    // Addresses for the search box (geocoder.js): { loading, results, source, paused, query }.
    this.geocoder = new AddressGeocoder();
    /** @type {AddressState | null} */
    this.addresses = null;
    /** @type {AbortController | null} */
    this.addressController = null;
    /** @type {PeopleSearch | null} */
    this.peopleSearch = null;
    this.placesReady = false;
    // The contest index is not in the first load (?view=pane-core): ensureContests asks for it.
    this.contestsReady = false;
    // The maps' own descriptions and the rows' source lists (?view=map-about), not in the first
    // load either: ensureMapAbout asks for them when a Details page opens, once.
    /** @type {import('./catalogue-types').CatalogueMapAboutDocument | null} */
    this.mapAbout = null;
    /** Whether the last ask for them failed (fillDescriptions). */
    this.mapAboutFailed = false;
    /** @type {Promise<void> | undefined} */
    this.mapAboutPromise = undefined;
    // The maps' notes (?view=map-notes), not in the first load either: fillNotes asks for them when
    // a row is first opened.
    /** @type {Record<string, string> | null} */
    this.mapNotes = null;
    /** @type {Promise<void> | undefined} */
    this.mapNotesPromise = undefined;
    /** @type {CatalogueCompare | null} */
    this.compare = null;
    this.picking = false;
    /** @type {Set<string>} maps and elections loading */
    this.busy = new Set();
    /** When a letter was last typed on a row's menu, and the choice waiting for the typing to stop (onYearTyped). */
    this.pickTyped = -Infinity;
    /** @type {number | undefined} */
    this.pickTimer = undefined;
    /** How many choices were made from each statistic on the map (statistics.js changeStatistic). @type {Map<string, number>} */
    this.statisticTurns = new Map();
    /** @type {Set<string>} */
    this.pendingToggle = new Set();
    if (typeof window !== 'undefined') {
      // Capture phase: the site's own popstate handlers, registered earlier, rewrite the address
      // from the current view, so this one has to take the new view first.
      window.addEventListener('popstate', () => this.onLocationChange({ rewrite: true }), { capture: true, signal: this.lifecycle.signal });
      window.addEventListener('hashchange', () => this.onLocationChange(), { capture: true, signal: this.lifecycle.signal });
      // The control's Hide action: the phrase leaves the search box with it.
      document.addEventListener('civgraph:langhide', () => {
        forgetTypedPhrase();
        const input = document.getElementById('searchInput');
        if (!this.langNotice || !input) return;
        /** @type {HTMLInputElement} */ (input).value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }, { signal: this.lifecycle.signal });
    }
  }

  /* ================================================================ lifecycle */

  /** Removes the listeners the catalogue put on document and window (R8). */
  dispose() {
    this.lifecycle.abort();
  }

  async load() {
    // this.data is set mid-load, before the year spans and the route; a second render that
    // arrives then must wait for the whole load, not draw from half-built state.
    if (!this.loading) {
      this.loading = (async () => {
        // The books list is fetched alongside the catalogue rather than after it.
        const books = dataService.ensureBooksLoaded().catch(() => null);
        const [res] = await Promise.all([
          // Asked again after a network error, a 5xx or a 429 (fetch-retry.mjs); the first try takes
          // the request the app started early, the others ask afresh.
          fetchWithRetry(() => takeCatalogueData()),
          this.ui.ensureThumbnailManifest?.().catch(() => null),
          this.ui.ensureFeatureCountManifest?.().catch(() => null),
        ]);
        if (!res.ok) throw new Error(`catalogue data: ${res.status}`);
        this.data = /** @type {CatalogueDoc} */ (await res.json());
        this.seriesById = new Map(this.data.series.map((s) => [s.id, s]));
        loadAuth().then((auth) => { this.auth = auth; if (auth.allowed && this.drawn && this.expanded.size) this.refreshResults(); }).catch(() => {});
        this.subjectById = new Map(this.data.subjects.map((s) => [s.id, s]));
        this.shelfById = new Map(this.data.shelves.map((s) => [s.id, s]));
        this.seriesOfMap = new Map();
        for (const s of this.data.series) for (const m of [...s.members, ...(s.local || [])]) this.seriesOfMap.set(m.id, s.id);
        for (const s of this.data.series) for (const m of s.members) for (const p of [...(this.data.maps[m.id]?.parts || []), ...(this.data.maps[m.id]?.counties || [])]) if (!this.seriesOfMap.has(p.id)) this.seriesOfMap.set(p.id, s.id);
        // Parts, and maps in no row that the catalogue links to one of its maps, have no pages of
        // their own: Details for one opens that map (row-model.mjs detailHolders, data-service.js
        // detailPageId), and so does an address naming one that opened before now.
        dataService.setPartHolders(detailHolders(this.data));
        // A Details page drawn before now (an address naming a map) is drawn again: with the names
        // the catalogue gives the map (detailNames), and a part's under the map it is listed under.
        const asked = app()?.requestedDetailId;
        const shown = app()?.currentDetailMapId;
        if (shown) {
          this.ui.showCatalogueDetailView?.(asked && dataService.detailPageId(asked) !== shown ? asked : shown, false);
          app()?.updateURLState?.();
        }
        this.electionByKey = new Map(this.data.elections.map((e) => [e.key, e]));
        /** @type {BooksDocument | null} */
        this.books = await books;
        if (this.books && !this.ui.booksData) this.ui.booksData = this.books;
        this.search = new CatalogueSearch(this.data, { books: this.books?.books || [] });
        // The whole pane document (?view=pane) brings its contest index with it.
        if (this.data.contestIndex) this.contestsReady = true;
        /** @type {Array<number | null>} */
        const editionYears = [];
        for (const s of this.data.series) for (const m of s.members) editionYears.push(yearOf(this.rec(m.id).date));
        this.mapBins = decadeDomain(editionYears);
        /** @param {Array<number | null>} ys @returns {[number, number] | [null, null]} */
        const span2 = (ys) => { const v = /** @type {number[]} */ (ys.filter(Number.isFinite)); return v.length ? [Math.min(...v), Math.max(...v)] : [null, null]; };
        this.allMapYears = span2(editionYears);
        this.allElectionYears = span2(this.data.elections.map((e) => yearOf(e.date)));
        this.electionBins = decadeDomain(this.data.elections.map((e) => yearOf(e.date)));
        // The strip of a statistic already on the map gets its choices.
        if (Cards.statisticsOnMap(this).length) app()?.updateMapLegend?.();
        this.applyRoute(this.resolveRoute(initialCatalogueRoute()) || this.routeFromLocation() || 'maps');
      })();
      // A load that failed is not kept: the next render (the "Try again" button, or the pane opened
      // again) asks afresh instead of meeting the same failure until the page is reloaded.
      const loading = this.loading;
      loading.catch(() => { if (this.loading === loading) this.loading = null; });
    }
    await this.loading;
  }

  /**
   * Draw the catalogue into the container (mounting it there first), then search for the query.
   * @param {HTMLElement} container
   * @param {{ query?: string }} [options]
   * @returns {Promise<boolean>} false when the catalogue could not be loaded
   */
  async render(container, options = {}) {
    /** @type {HTMLElement} */
    this.container = container;
    if (!this.root || !container.contains(this.root)) this.mount(container);
    try {
      await this.load();
    } catch (err) {
      // fetch, res.json and load's own throw each reject with an Error; the reason goes to the
      // console, the reader gets a plain sentence and a way to ask again.
      console.warn('[catalogue] load failed:', err);
      this.viewEl.innerHTML = `<div class="cn-empty cn-load-failed" role="alert"><p>${esc(catalogueLoadFailureText())}</p><button type="button" class="cg-button" data-cn-load-retry>Try again</button></div>`;
      this.viewEl.querySelector('[data-cn-load-retry]')?.addEventListener('click', () => { void this.render(container, options); }, { once: true });
      return false;
    }
    // The section bar and jump bar stick below the title-and-search shell; the current pane's
    // code measures the shell for exactly this.
    this.ui._syncCatalogueShellHeight?.();
    this.ensureContentsButton();
    const q = String((options.query !== undefined ? options.query : this.ui?._catalogueSearchQuery) || '').trim();
    if (q !== this.query) this.setQuery(q);
    else if (!this.drawn) this.draw();
    this.syncState();
    return true;
  }

  /** @param {HTMLElement} container */
  mount(container) {
    if (!document.getElementById('cn-styles')) {
      const style = document.createElement('style');
      style.id = 'cn-styles';
      style.textContent = CATALOGUE_CSS;
      document.head.appendChild(style);
    }
    container.innerHTML = `<div class="cn" data-cn-root>
      <nav class="catalogue-flat__sections cn-tabs" aria-label="Catalogue sections" data-cn-tabs></nav>
      <div class="cn-pick" data-cn-pick role="status" hidden></div>
      <div class="cn-view" data-cn-view><p class="cn-empty">Loading the catalogue…</p></div>
    </div>`;
    // Each is in the markup set just above.
    this.root = /** @type {HTMLElement} */ (container.querySelector('[data-cn-root]'));
    this.tabsEl = /** @type {HTMLElement} */ (this.root.querySelector('[data-cn-tabs]'));
    this.viewEl = /** @type {HTMLElement} */ (this.root.querySelector('[data-cn-view]'));
    this.pickEl = /** @type {HTMLElement} */ (this.root.querySelector('[data-cn-pick]'));
    // Clicks and keys in the catalogue land on its elements.
    this.root.addEventListener('click', (e) => this.onClick(e));
    this.root.addEventListener('keydown', (e) => this.onKeyDown(e));
    this.root.addEventListener('input', (e) => this.onInput(e));
    this.root.addEventListener('change', (e) => this.onYearTyped(e));
    // (toggle does not bubble)
    this.root.addEventListener('toggle', (e) => this.openElectionText(/** @type {HTMLDetailsElement} */ (e.target)), true);
    // Thumbnail hover previews and the reused search and book buttons are handled by the
    // current pane's delegates on the container.
    this.ui.bindFlatViewDelegates?.(container);
    this.drawn = false;
    this.scroller = this.findScroller();
    this.watchChrome();
    // Dragging the divider between the pane and the map changes how many chips fit on a row's
    // two lines and how far apart a timeline's labels sit: redraw the list once the width
    // settles (Phelim Birch's review, 2026-10-11). The layout itself follows by container queries.
    if (typeof ResizeObserver === 'function') {
      this.resizeObs?.disconnect();
      this.paneWidth = 0;
      /** @type {ResizeObserver | undefined} */
      this.resizeObs = new ResizeObserver(([entry]) => {
        const w = Math.round(/** @type {ResizeObserverEntry} */ (entry).contentRect.width);
        if (!w || Math.abs(w - (this.paneWidth || 0)) < 24) return;
        const first = !this.paneWidth;
        this.paneWidth = w;
        if (first) return;
        clearTimeout(this.resizeTimer);
        this.resizeTimer = setTimeout(() => {
          if (this.tab !== 'maps' || this.here || !this.drawn) return;
          const s = this.scroller || this.findScroller();
          const top = s?.scrollTop;
          this.refreshResults();
          if (s) s.scrollTop = /** @type {number} */ (top);
        }, 200);
      });
      this.resizeObs.observe(this.root);
    }
  }

  /** Keep each row's chips to one line: measure the chips as drawn and hide those that would
   * wrap, with "+N more" (itself on the first line) to show them all. A row whose chips are all
   * showing ("Hide" is drawn instead) is left as it is; so is one in a closed shelf, which is
   * fitted when it opens. */
  /** @param {ParentNode} scope */
  fitChips(scope) {
    scope.querySelectorAll?.('.cn-chips').forEach((box) => {
      const more = /** @type {HTMLElement | null} */ (box.querySelector(':scope > [data-cn-more]'));
      if (!more || !/** @type {HTMLElement} */ (box).offsetParent) return;
      // The to-be-added switch is a control, not a map: it stays on the line beside "+N more".
      const keep = /** @type {HTMLElement | null} */ (box.querySelector(':scope > [data-cn-todo]'));
      const items = [.../** @type {HTMLCollectionOf<HTMLElement>} */ (box.children)].filter((el) => el !== more && el !== keep);
      items.forEach((el) => { setHidden(el, false); });
      setHidden(more, true);
      const top = items[0]?.offsetTop;
      // The first chip's top: there is one, as the row has more than fit.
      /** @param {HTMLElement} el */
      const wraps = (el) => el.offsetTop > /** @type {number} */ (top) + 2;
      const firstWrapped = items.findIndex(wraps);
      if (firstWrapped < 0) return;
      let shown = firstWrapped;
      items.slice(shown).forEach((el) => { setHidden(el, true); });
      const label = () => { more.textContent = `+${items.length - shown} more`; };
      setHidden(more, false);
      label();
      // "+N more" sits on the first line too: give it room by hiding chips from the end.
      while (shown > 1 && (wraps(more) || (keep && wraps(keep)))) {
        shown -= 1;
        setHidden(/** @type {HTMLElement} */ (items[shown]), true);
        label();
      }
      more.setAttribute('aria-label', `Show ${items.length - shown} more`);
    });
  }

  /** The element the pane scrolls in: the catalogue's nearest scrolling ancestor. @returns {HTMLElement | null} */
  findScroller() {
    for (let el = /** @type {HTMLElement | null | undefined} */ (this.container); el; el = el.parentElement) {
      const oy = getComputedStyle(el).overflowY;
      if (oy === 'auto' || oy === 'scroll') return el;
    }
    return null;
  }

  /* ================================================================ drawing */

  draw() {
    if (!this.root || !this.data) return;
    closeMenu({ restoreFocus: false });
    this.tabsEl.innerHTML = this.tabsHtml();
    let toolbar = '';
    let results = '';
    if (this.langNotice) {
      results = langNoticeHtml();
    } else if (this.tab === 'elections') {
      toolbar = ElectionsView.toolbarHtml(this);
      results = ElectionsView.resultsHtml(this);
    } else if (this.tab === 'books') {
      results = BooksView.booksHtml(this);
    } else {
      toolbar = this.here ? '' : MapsView.toolbarHtml(this);
      results = MapsView.resultsHtml(this);
    }
    this.viewEl.innerHTML = `${toolbar}<div class="cn-results" data-cn-results>${results}</div>`;
    /** @type {HTMLElement | null | undefined} */
    this.resultsEl = /** @type {HTMLElement | null} */ (this.viewEl.querySelector('[data-cn-results]'));
    this.drawn = true;
    this.afterDraw(this.root);
  }

  /** Redraw the list only: the filters stay (a slider handle may be held). */
  refreshResults() {
    if (!this.resultsEl || !this.resultsEl.isConnected) return this.draw();
    closeMenu({ restoreFocus: false });
    this.tabsEl.innerHTML = this.tabsHtml();
    this.resultsEl.innerHTML = this.langNotice ? langNoticeHtml() : this.tab === 'elections' ? ElectionsView.resultsHtml(this)
      : this.tab === 'books' ? BooksView.booksHtml(this) : MapsView.resultsHtml(this);
    this.refreshToolbar();
    this.afterDraw(this.resultsEl);
    return undefined;
  }

  refreshToolbar() {
    const bar = /** @type {HTMLElement | null} */ (this.viewEl.querySelector('[data-cn-toolbar]'));
    if (!bar) return;
    const key = /** @type {FilterKey} */ (bar.dataset['cnToolbar']);
    // Read by each button's filter name.
    const f = /** @type {Record<string, unknown>} */ (key === 'maps' ? this.filters : this.efilters);
    /** @type {NodeListOf<DataTarget>} */ (bar.querySelectorAll('[data-cn-filter]')).forEach((b) => {
      const g = /** @type {string} */ (b.dataset['cnFilter']);
      const on = g === 'onMap' ? Boolean(f[g]) : (f[g] || '') === (b.dataset['value'] || '');
      b.setAttribute('aria-pressed', String(on));
    });
    const { i, j, narrowed } = this.yearRange(key);
    const bins = key === 'maps' ? this.mapBins : this.electionBins;
    updateSlider(bar.querySelector('[data-cn-slider]'), bins, i, j, this.yearState(key));
    const undated = /** @type {HTMLElement | null} */ (bar.querySelector('[data-cn-undated-wrap]'));
    if (undated) setHidden(undated, !narrowed);
    if (key === 'maps') {
      MapsView.updateProviderFilter(bar, this.providerChoices());
      MapsView.updateWithoutMaps(bar, this);
    }
  }

  /** The toolbar of the open tab (the filter box), if it has one. @returns {HTMLElement | null} */
  filterBox() {
    return /** @type {HTMLElement | null} */ (this.viewEl?.querySelector('[data-cn-toolbar]') || null);
  }

  /**
   * The filter box's height, for what sticks below it (the shelf headings): 0 while it is hidden.
   * A ResizeObserver follows it as the Provider list opens or a line wraps; it is released with
   * the catalogue (R8).
   */
  measureFilterBox() {
    const box = this.filterBox();
    const h = box && !box.hidden ? box.offsetHeight : 0;
    this.root.style.setProperty('--cn-filters-h', `${h}px`);
    if (!box || typeof ResizeObserver === 'undefined') return;
    if (!this.filterBoxObserver) {
      this.filterBoxObserver = new ResizeObserver(() => this.measureFilterBox());
      const observer = this.filterBoxObserver;
      this.lifecycle.signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    }
    if (this.observedFilterBox !== box) {
      if (this.observedFilterBox) this.filterBoxObserver.unobserve(this.observedFilterBox);
      this.filterBoxObserver.observe(box);
      this.observedFilterBox = box;
    }
  }

  /** Show or hide the filter box (the filter button beside the tabs). @param {boolean} open */
  setFiltersOpen(open) {
    this.filtersOpen = open;
    const box = this.filterBox();
    if (box) setHidden(box, !open);
    this.tabsEl?.querySelector('[data-cn-act="filters"]')?.setAttribute('aria-expanded', String(open));
    this.measureFilterBox();
  }

  /** Open or close the Provider list beside its button. @param {boolean} open @param {{ focus?: boolean }} [options] */
  setProviderListOpen(open, { focus = false } = {}) {
    this.providerListOpen = open;
    const box = this.filterBox();
    const button = /** @type {HTMLElement | null | undefined} */ (box?.querySelector('[data-cn-act="providers"]'));
    button?.setAttribute('aria-expanded', String(open));
    const panel = /** @type {HTMLElement | null | undefined} */ (box?.querySelector('#cn-prov-panel'));
    if (panel) setHidden(panel, !open);
    if (focus) button?.focus();
    this.measureFilterBox();
  }

  /** The Provider list in another order (its Count, A–Z and reverse controls). @param {ProviderOrderStep} step */
  orderProviders(step) {
    this.providerOrder = nextProviderOrder(this.providerOrder, step);
    this.saveStore();
    const box = this.filterBox();
    if (box) MapsView.reorderProviders(box, this.providerChoices(), this.providerOrder, step);
  }

  /** @param {ParentNode} scope */
  afterDraw(scope) {
    // Sticky headings sit just below the section tabs, which wrap to two rows in a narrow pane, and
    // below the filter box while it is open.
    if (this.tabsEl?.offsetHeight) this.root.style.setProperty('--cn-tabs-h', `${this.tabsEl.offsetHeight}px`);
    this.measureFilterBox();
    this.fitChips(scope);
    this.observeThumbs(scope);
    this.ui.hydrateLazyThumbnails?.(scope);
    this.ui.syncCatalogueSearchActionButtons?.(scope);
    this.ui.syncDownloadButtons?.(scope);
    this.rovingChips(scope);
    this.fillNotes(scope);
    this.fillDescriptions(scope);
    this.syncState();
    if (this.scrollTarget) requestAnimationFrame(() => this.scrollToTarget());
  }

  /** A search is narrowing the lists (the language phrase does not). */
  get searching() { return Boolean(this.query) && !this.langNotice; }

  /** The open section: one of SECTIONS' ids, or elections (or books, reached only by an old link). */
  get openSection() { return this.tab === 'maps' ? this.section : this.tab; }

  tabsHtml() {
    const counts = this.tabCounts();
    // Every width shows the section's one name ("Places", "Scanned"; never a shortened form): a
    // phone puts it under the icon (styles.js).
    /** @param {string} id @param {string} ic @param {string} label @param {number} n */
    const tab = (id, ic, label, n) => `<button type="button" class="catalogue-flat__section-tab cn-tab" data-cn-tab="${id}" aria-current="${String(this.openSection === id)}">${icon(ic, 'catalogue-flat__section-icon')}<span class="cn-tab__label">${label}</span><span class="cn-tab__count">${siteNumber(n)}</span></button>`;
    return /** @type {Array<[string, string, string, string]>} */ (SECTIONS).map(([id, , label, ic]) => tab(id, ic, label, /** @type {number} */ (counts[id]))).join('') + tab('elections', 'vote', 'Elections', /** @type {number} */ (counts['elections'])) + this.filterButtonHtml();
  }

  /** Whether the open tab has a filter box: a section of maps (not "What's here?") or Elections. */
  get hasFilters() {
    return !this.langNotice && (this.tab === 'elections' || (this.tab === 'maps' && !this.here));
  }

  /**
   * The filter button, right of the Elections tab (owner, 28 Nov 2026): it shows and hides the
   * filter box, and carries a count of the filters set, so filters hidden with the box are not
   * forgotten.
   */
  filterButtonHtml() {
    if (!this.hasFilters) return '';
    const n = this.activeFilterCount(this.tab === 'elections' ? 'elections' : 'maps');
    const label = n ? `Filters (${n} set)` : 'Filters';
    return `<button type="button" class="catalogue-flat__section-tab cn-filter-btn" data-cn-act="filters" aria-expanded="${String(this.filtersOpen)}" aria-controls="cn-filterbox" aria-label="${label}" title="${label}">${icon('funnel')}${n ? `<span class="cn-filter-btn__count" aria-hidden="true">${n}</span>` : ''}</button>`;
  }

  /** Series per section (those a search found, while searching) and elections. */
  tabCounts() {
    const searching = this.searching;
    /** @type {Record<string, number>} */
    const out = { elections: this.visibleElections().length, books: searching ? this.bookHits?.size || 0 : this.books?.books?.length || 0 };
    // Each section counts its maps (every map a row can add: editions, versions, council maps), not its rows;
    // Statistics counts its topics (owner, 9 Dec 2026), as each has a map for every place, year and area.
    /** @param {CatalogueRow} s */
    const mapsIn = (s) => (searching ? (this.searchHits?.get(s.id)?.members?.length || s.members.length) : s.members.length + (s.local?.length || 0));
    for (const [id, kind] of /** @type {Array<[string, string]>} */ (SECTIONS)) out[id] = this.data.series.filter((s) => s.kind === kind && (!searching || this.searchHits?.has(s.id))).reduce((n, s) => n + (Cards.isCard(s) ? (searching && this.searchHits?.get(s.id)?.topics || s.topics).length : id === 'statistics' && !searching ? topicCount(s) : mapsIn(s)), 0);
    return out;
  }

  /** When the open section has nothing for a search but another does, say so. */
  otherTabHint() {
    if (!this.query) return '';
    const n = this.tabCounts();
    const others = /** @type {Array<[string, string, number]>} */ ([.../** @type {Array<[string, string, string]>} */ (SECTIONS).map(([id, , label]) => [id, label.toLowerCase(), n[id]]), ['elections', 'elections', n['elections']]]).filter(([id, , k]) => id !== this.openSection && k);
    const link = (/** @type {string} */ id, /** @type {string} */ text) => `<button type="button" class="cn-link" data-cn-tab="${id}">${text}</button>`;
    const found = others.length ? ` ${others.map(([id, label, k]) => link(id, `${siteNumber(k)} in ${label}`)).join(', ')} match it.` : '';
    // A category with no maps counts for no maps on its tab, so it is named apart (owner, 23 Dec 2026).
    const bare = /** @type {Array<[string, string, string]>} */ (SECTIONS).map(([id, kind, label]) => /** @type {[string, string, number]} */ ([id, label.toLowerCase(), this.data.series.filter((s) => s.kind === kind && this.searchHits?.has(s.id) && this.withoutMaps(s)).length])).filter(([id, , k]) => id !== this.openSection && k);
    return `${found}${bare.length ? ` ${bare.map(([id, label, k]) => link(id, `${plural(k, 'category', 'categories')} in ${label}`)).join(', ')} found with no maps yet.` : ''}`;
  }

  /* ================================================================ data helpers (used by the views) */

  /** @param {string} id @returns {CatalogueMapRec} */
  rec(id) { return this.data?.maps[id] || {}; }
  /** @param {string} id @returns {MapRecord | null} the record as the UI reads it (ui-controller-types.d.ts) */
  full(id) { try { return /** @type {MapRecord | undefined} */ (this.data?.maps[id]?.kind === 'statistic' ? dataService.getStatistic(id) : dataService.getMapById(id)) || null; } catch { return null; } }
  /**
   * A thumbnail, as the current pane draws it (same classes, so the same hover preview), but loaded
   * by observeThumbs: the current pane's loader watches the window, and the pane scrolls inside
   * its own box, which hides everything below its edge from that loader until it is on screen.
   */
  /** @param {string | undefined} id */
  thumb(id) {
    const ui = this.ui;
    const small = (id && (ui.thumbnailPath?.(id, '-60') || ui.thumbnailPath?.(id))) || '';
    if (!small) return '<span class="catalogue-flat__toc-thumb catalogue-flat__toc-thumb--fallback"></span>';
    // A thumbnail was found above, so there is an id.
    const full = ui.thumbnailPath?.(/** @type {string} */ (id)) || '';
    const blank = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    const zoom = full ? `<span class="catalogue-flat__toc-thumbzoom" aria-hidden="true"><img src="${blank}" data-thumbnail-src="${full}" data-thumbnail-defer="hover" alt="" loading="lazy"></span>` : '';
    return `<span class="catalogue-flat__toc-thumbwrap"><img class="catalogue-flat__toc-thumb" src="${blank}" data-cn-src="${small}" alt="" decoding="async">${zoom}</span>`;
  }

  /** Load thumbnails a screen or two before they scroll into the pane. */
  /** @param {ParentNode} scope */
  observeThumbs(scope) {
    const imgs = /** @type {NodeListOf<HTMLImageElement>} */ (scope.querySelectorAll?.('img[data-cn-src]') || []);
    if (!imgs.length) return;
    /** @param {HTMLImageElement} img one still to load, so with its data-cn-src */
    const load = (img) => { img.src = /** @type {string} */ (img.dataset['cnSrc']); img.removeAttribute('data-cn-src'); };
    if (!('IntersectionObserver' in window)) { imgs.forEach(load); return; }
    if (!this.thumbObserver || this.thumbObserverRoot !== this.scroller) {
      this.thumbObserver?.disconnect();
      this.thumbObserverRoot = this.scroller;
      this.thumbObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          /** @type {IntersectionObserver} */ (this.thumbObserver).unobserve(entry.target);
          load(/** @type {HTMLImageElement} */ (entry.target));
        }
      }, { root: this.scroller || null, rootMargin: '900px 0px' });
    }
    imgs.forEach((img) => /** @type {IntersectionObserver} */ (this.thumbObserver).observe(img));
  }

  /** "OSNI - 11 Local Government Districts": provider and feature count, as the current pane writes it. */
  /** @param {string} id @param {{ full?: boolean }} [options] */
  providerLine(id, { full: fullText = false } = {}) {
    const m = this.full(id);
    let line = '';
    if (m && this.ui.renderMapProviderSummary) line = this.ui.renderMapProviderSummary(m) || '';
    if (!line) {
      const r = this.rec(id);
      line = [creditLine(r.provider || [], r.derivedFrom || []), r.features ? `${siteNumber(r.features)} features` : ''].filter(Boolean).join(' - ');
    }
    return fullText || line.length <= 90 ? line : `${line.slice(0, 88)}…`;
  }

  /** @param {unknown} d @returns {number | null} */
  decimalYear(d) {
    const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(String(d || ''));
    if (!m) return null;
    return Number(m[1]) + (m[2] ? (Number(m[2]) - 1) / 12 : 0.5) + (m[3] ? (Number(m[3]) - 1) / 365 : 0);
  }

  /** What a map's own name adds to its label: "2022 (Final Recommendations)" in LGDs, labelled 2022 -> "Final Recommendations". */
  /** @param {string | undefined} name @param {string} label @param {string} [seriesName] */
  nameBeyondLabel(name, label, seriesName = '') {
    if (!name || name === label) return '';
    let rest = name;
    for (const part of [label, seriesName.replace(/\s*\([^)]*\)$/, '')]) {
      const i = part ? rest.toLowerCase().indexOf(part.toLowerCase()) : -1;
      if (i >= 0) rest = rest.slice(0, i) + rest.slice(i + part.length);
    }
    const clean = rest.replace(/\(\s*\)/g, '').replace(/^[\s—–:·,-]+|[\s—–:·,-]+$/g, '').replace(/^\((.*)\)$/, '$1').trim();
    return clean.length > 1 ? clean : '';
  }

  /** @param {CatalogueRow} s */
  selectedMember(s) {
    if (Cards.isCard(s)) return /** @type {import("./catalogue-types.js").CatalogueRowMember} */ (s.members.find((m) => m.id === Cards.chosenStatistic(this, s)));
    const id = this.selected.get(s.id);
    return s.members.find((m) => m.id === id) || s.members.find((m) => this.isLoaded(m.id)) || s.members.find((m) => this.rec(m.id).status !== 'placeholder') || /** @type {import("./catalogue-types.js").CatalogueRowMember} */ (s.members[0]);
  }

  /** @param {CatalogueRow} s */
  hitFor(s) { return this.query ? this.searchHits?.get(s.id) : null; }

  /* ================================================================ filters */

  /** @param {FilterKey} key */
  yearRange(key) {
    const f = key === 'maps' ? this.filters : this.efilters;
    // The pane can be drawn before the year bins exist (a slow first load): treat them as empty.
    const bins = (key === 'maps' ? this.mapBins : this.electionBins) || [];
    const last = Math.max(0, bins.length - 1);
    // The years are exact (typed, or a decade's first year from a handle); the handles show
    // the decades they fall in.
    const from = Number.isFinite(f.from) ? f.from : null;
    const to = Number.isFinite(f.to) ? f.to : null;
    const i = indexOf(bins, from, 0);
    const j = Math.max(i, indexOf(bins, to, last));
    return { i, j, from, to, lo: from ?? -Infinity, hi: to ?? Infinity, narrowed: from !== null || to !== null };
  }

  /** What the year boxes show: the chosen years and the data's span. */
  /** @param {FilterKey} key @returns {SliderState} */
  yearState(key) {
    const r = this.yearRange(key);
    const all = key === 'maps' ? this.allMapYears : this.allElectionYears;
    return { from: r.from, to: r.to, min: all[0], max: all[1] };
  }

  /** @param {FilterKey} key @param {number | null} y */
  inYears(key, y) {
    const r = this.yearRange(key);
    if (!r.narrowed) return true;
    // Number.isFinite has passed the year compared.
    return Number.isFinite(y) && /** @type {number} */ (y) >= r.lo && /** @type {number} */ (y) <= r.hi;
  }

  // A map with no date (Civil Parishes, Baronies) shows until years are chosen; then only if the
  // reader includes undated maps (Phelim Birch's review, 2026-10-08: off by default).
  /** @param {string} id */
  editionInYears(id) {
    const r = this.rec(id);
    if (r.years?.length) return r.years.some((y) => this.inYears('maps', y));
    const y = yearOf(r.date);
    // A map of a span of years is in a chosen range that any of its years is in.
    const last = yearOf(r.dateEnd);
    if (y && last) { const { lo, hi, narrowed } = this.yearRange('maps'); return !narrowed || (y <= Number(hi) && last >= Number(lo)); }
    if (Number.isFinite(y)) return this.inYears('maps', y);
    return !this.yearRange('maps').narrowed || Boolean(this.filters.undated);
  }

  /** What a map is, in one form everywhere (hover, rows): "date · credit · count", the date
   * left out when there is none. `short`: the makers by their short names, as a row shows them. */
  /** @param {string} id @param {{ date?: boolean, short?: boolean }} [options] */
  mapSummary(id, { date = true, short = false } = {}) {
    const r = this.rec(id);
    const m = this.full(id);
    const providers = short ? creditLine(mapCreditNames(this.madeBy(id), CREDIT_MAKERS).map(shortProvider), []) : this.creditOf(id);
    let count = '';
    const n = shownCount(r.features || (m && this.ui.getMapFeatureCount ? this.ui.getMapFeatureCount(m) : null), r);
    if (n) count = `${siteNumber(n)} ${unitWord(r.unit || (m && this.ui.getMapFeatureUnitLabel ? this.ui.getMapFeatureUnitLabel(m, n) : 'features'), n)}`;
    const constituencies = /^constituencies-/.test(this.seriesOfMap?.get(id) || '');
    return [date && r.date && !constituencies ? mapDate(r) : '', providers, count].filter(Boolean).join(' · ');
  }

  /** Who made a map, and the lines saying what it was derived from. @param {string} id */
  madeBy(id) {
    const m = this.full(id);
    const r = this.rec(id);
    return {
      provider: (r.provider?.length ? r.provider : [m?.provider || []].flat()).filter(Boolean),
      derivedFrom: r.derivedFrom?.length ? r.derivedFrom : derivedFromLines(m?.sourceCredits),
    };
  }

  /** A map's credit, the one its hover text, its Details page and its citation all show: names
   * alone, as its derived-from lines are in its sources (credits.mjs mapCredit). @param {string} id */
  creditOf(id) {
    return mapCredit({ ...this.madeBy(id), creator: this.rec(id).creator }, CREDIT_MAKERS);
  }

  /** Contributors suggest edits to a map; anyone else is sent to sign in first (packages/map/src/catalogue/edit.js). */
  /** @param {string} id @param {HTMLElement} [host] where the dialog opens (the catalogue's root by default) */
  suggestEdit(id, host) {
    const record = this.full(id);
    if (!record) return;
    if (!this.auth?.allowed) {
      if (this.auth?.authenticated) { this.announce?.('Your account is not on the contributor list.'); window.alert(`Signed in as ${this.auth.email}, which is not on the contributor list. Ask the site owner to add it.`); return; }
      location.href = loginHref();
      return;
    }
    openEditDialog(record, { host: host || this.root || document.body });
  }

  /** A map's own description (row-model.mjs ownDescription), shown in its row and on its Details
   * page; '' when it has none. @param {string} id */
  mapDescription(id) {
    return ownDescription(this.full(id));
  }

  /** The description of the row a map is in, for its Details page ('' when it has none). */
  /** @param {string} mapId */
  rowAboutHtml(mapId) {
    // A map in no row finds no row.
    const s = this.seriesById?.get(/** @type {string} */ (this.seriesOfMap?.get(mapId)));
    // A statistic's is its topic's.
    const m = s?.members.find((x) => x.id === mapId);
    const of = (s && m && topicOf(s, m)) || s;
    // A topic's description written for another place or measure is not this statistic's, nor its sources.
    if (!of?.about || (of !== s && s && m && !aboutFor(s, m, of.about))) return '';
    // A topic's own source list is its maps'; a row's are each map's own (mapSourcesHtml).
    const sources = of !== s ? this.mapAbout?.rows[of.id] : undefined;
    return MapsView.aboutHtml(sources ? { ...of.about, sources } : of.about, { heading: of.name, sources: true });
  }

  /** A map's one list of sources for its Details page. @param {string} mapId @param {import('./catalogue-types.d.ts').CatalogueReference[]} references its own references */
  mapSourcesHtml(mapId, references) { return MapsView.mapSourcesHtml(this.mapAbout?.maps[mapId], references, derivedFromSources(this.madeBy(mapId).derivedFrom)); }

  /** The facts a map's details list adds to its Details page. @param {string} mapId */
  detailRowsHtml(mapId) {
    const details = this.mapDetails(mapId);
    const { licence, shortId } = this.rec(mapId);
    const facts = this.mapAbout?.maps[mapId];
    // A map with no details list still names its licence here: the opened row no longer does.
    if (!details) return MapsView.detailRowsHtml(licence ? { licence: [{ name: licence }] } : {}, '', facts);
    return MapsView.detailRowsHtml(details.licence?.length || !licence ? details : { ...details, licence: [{ name: licence }] }, shortId || mapId, facts);
  }

  /** What Phelim Birch's details list settles for a map, once the descriptions have come. @param {string} mapId */
  mapDetails(mapId) { return this.mapAbout?.maps[mapId]?.details || null; }

  /** Whether the maps' descriptions have come (or a Details page need not wait for them). */
  get mapAboutLoaded() {
    return this.mapAbout !== null;
  }

  /**
   * The maps' own descriptions and the rows' source lists (?view=map-about), which the first load
   * leaves out: asked for when a map's Details page opens, and kept. Never rejects: a failed answer
   * leaves the page without them, and the next Details page asks again.
   * @returns {Promise<void>}
   */
  ensureMapAbout() {
    if (this.mapAbout) return Promise.resolve();
    this.mapAboutPromise ||= fetch(CATALOGUE_MAP_ABOUT_URL).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`map-about: ${r.status}`))))
      .then((/** @type {import('./catalogue-types').CatalogueMapAboutDocument} */ doc) => {
        this.mapAbout = { schemaVersion: doc.schemaVersion, maps: doc.maps || {}, rows: doc.rows || {} };
        this.mapAboutFailed = false;
      })
      .catch(() => { this.mapAboutPromise = undefined; this.mapAboutFailed = true; });
    return this.mapAboutPromise;
  }

  /** A map's note, '' when it has none, null when the notes have not come. @param {string} id @returns {string | null} */
  noteOf(id) {
    return this.rec(id).note || (this.mapNotes ? this.mapNotes[id] || '' : null);
  }

  /**
   * The notes of the opened rows just drawn before the maps' notes came (view-maps.js factsHtml marks
   * them): asked for with the first opened row and kept, then written into the facts on the page.
   * Never rejects: a failed answer leaves a row without its note, and the next opened row asks again.
   * @param {ParentNode} scope
   */
  fillNotes(scope) {
    if (!scope.querySelector('[data-cn-note-of]')) return;
    this.mapNotesPromise ||= fetch(CATALOGUE_MAP_NOTES_URL).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`map-notes: ${r.status}`))))
      .then((/** @type {import('../../../types/index.js').ApiV1.CatalogueMapNotesAnswer} */ doc) => {
        this.mapNotes = doc.notes || {};
        this.root?.querySelectorAll('[data-cn-note-of]').forEach((facts) => {
          const id = facts.getAttribute('data-cn-note-of') || '';
          facts.removeAttribute('data-cn-note-of');
          facts.insertAdjacentHTML('beforeend', MapsView.noteHtml(this.noteOf(id)));
        });
      })
      .catch(() => { this.mapNotesPromise = undefined; });
  }

  /** The map's own description and sources (descriptions.json `maps`), for its Details page under
   * its row's, headed by the map's name in its row; '' when it has none or they have not come. @param {string} mapId */
  mapAboutHtml(mapId) {
    const about = this.mapAbout?.maps[mapId];
    if (!about) return '';
    // A row of one map has the row's name for its map, which already heads the row's description.
    const label = this.labelOf(mapId);
    const row = this.seriesById?.get(/** @type {string} */ (this.seriesOfMap?.get(mapId)));
    return MapsView.mapAboutHtml(about, { heading: label === row?.name ? '' : label });
  }

  /** Whether an opened row shows a map's description in place of its date: it has one, and a failed
   * answer has not left the row without it. @param {string} id */
  describedHere(id) { return Boolean(this.rec(id).described && !this.mapAboutFailed); }

  /**
   * The descriptions of the maps in the rows just opened, drawn before the maps' descriptions came
   * (view-maps.js mapDescriptionHtml keeps the place). A failed answer draws the rows again with the
   * dates they would have had.
   * @param {ParentNode} scope
   */
  fillDescriptions(scope) {
    if (this.mapAbout || !scope.querySelector('[data-cn-description-of]')) return;
    void this.ensureMapAbout().then(() => {
      if (this.mapAboutFailed) { this.refreshResults(); return; }
      this.root?.querySelectorAll('[data-cn-description-of]').forEach((box) => {
        box.innerHTML = MapsView.mapAboutHtml(this.mapAbout?.maps[box.getAttribute('data-cn-description-of') || '']);
      });
    });
  }

  /** @param {FilterKey} key */
  activeFilterCount(key) {
    // Either tab's filters: each reads its own fields.
    const f = /** @type {Partial<MapFilters & ElectionFilters>} */ (key === 'maps' ? this.filters : this.efilters);
    const n = key === 'maps'
      ? [f.scope, f.kind, f.onMap, f.providers?.length].filter(Boolean).length
      : [f.ekind !== 'general', f.escope].filter(Boolean).length;
    return n + (this.yearRange(key).narrowed ? 1 : 0);
  }

  /** @param {CatalogueRow} s */
  seriesOnMap(s) {
    return [...s.members, ...(s.local || [])].some((m) => this.isLoaded(m.id) || (this.rec(m.id).parts || []).some((p) => this.isLoaded(p.id)));
  }

  /** The providers a row credits, as registry ids (row-model.mjs rowProviderIds), worked out once a row.
   * @param {CatalogueRow} s @returns {Set<string>} */
  providersOf(s) {
    if (!this._rowProviders) /** @type {Map<string, Set<string>>} */ (this._rowProviders = new Map());
    let ids = this._rowProviders.get(s.id);
    if (!ids) { ids = rowProviderIds(s, (id) => this.rec(id), PROVIDERS.idOf); this._rowProviders.set(s.id, ids); }
    return ids;
  }

  /**
   * The provider filter's choices for the open section: every provider credited on one of its rows,
   * with how many rows show for it under the other filters (Where, Years, a search), its
   * jurisdiction and the name the list shows. A chosen provider stays listed whatever its count.
   * The list orders them (filter-model.mjs sortProviders).
   * @returns {ProviderChoice[]}
   */
  providerChoices() {
    const inSection = this.data.series.filter((s) => s.kind === KIND_OF_SECTION[this.section]);
    const counts = providerCounts(inSection.filter((s) => this.seriesShown(s, { ignoreProviders: true })).map((s) => this.providersOf(s)));
    const listed = new Set([...inSection.flatMap((s) => [...this.providersOf(s)]), ...(this.filters.providers || [])]);
    return [...listed].map((id) => {
      const p = PROVIDERS.byId.get(id) || { id, full: id, short: id, listed: id, jurisdiction: '' };
      return { id, full: p.full, short: p.short, listed: p.listed, jurisdiction: p.jurisdiction, count: counts.get(id) || 0, chosen: (this.filters.providers || []).includes(id) };
    });
  }

  /** Whether every map of a row is still to be added (row-model.mjs). @param {CatalogueRow} s */
  withoutMaps(s) { return hasNoMaps(s, (id) => this.rec(id)); }

  /** How many of the open section's rows have no maps, whether or not the list shows them. */
  withoutMapsCount() {
    return this.data.series.filter((s) => s.kind === KIND_OF_SECTION[this.section] && this.withoutMaps(s)).length;
  }

  /** Show the categories with no maps, or leave them out again. @param {boolean} on */
  setShowWithoutMaps(on) {
    this.showWithoutMaps = on;
    if (!on) this.linkedWithoutMaps.clear();
    this.saveStore();
    this.refreshResults();
  }

  /**
   * Whether a row shows. ignoreFilters leaves out every filter of the box (Where, Provider, Years,
   * On the map), so the section's own count can stand beside the filtered one; a search still counts.
   * @param {CatalogueRow} s @param {{ ignoreYears?: boolean, ignoreSection?: boolean, ignoreProviders?: boolean, ignoreFilters?: boolean }} [options] */
  seriesShown(s, { ignoreYears = false, ignoreSection = false, ignoreProviders = false, ignoreFilters = false } = {}) {
    if (!listsRow(this.withoutMaps(s), { asked: this.showWithoutMaps, searching: this.searching, linked: this.linkedWithoutMaps.has(s.id) })) return false;
    if (ignoreFilters) return (ignoreSection || s.kind === KIND_OF_SECTION[this.section]) && (!this.searching || Boolean(this.searchHits?.has(s.id)));
    const f = this.filters;
    if (f.scope && !(s.scopes || [s.scope]).includes(f.scope)) return false;
    if (!ignoreProviders && !passesProviders(this.providersOf(s), f.providers)) return false;
    if (!ignoreSection && s.kind !== KIND_OF_SECTION[this.section]) return false;
    if (!ignoreYears && this.yearRange('maps').narrowed && !s.members.some((m) => this.editionInYears(m.id))) return false;
    if (f.onMap && !this.seriesOnMap(s)) return false;
    if (this.searching && !this.searchHits?.has(s.id)) return false;
    return true;
  }

  /** The category a series of statistics is in (Census, Other), as a shelf of the Statistics section. */
  /** @param {CatalogueRow} s @returns {{ id: string, name: string, flat: true, category: true } | undefined} */
  categoryOf(s) {
    const category = this.subjectById?.get(s.subject)?.categories?.find((x) => x.series.includes(s.id));
    return category && { id: categoryShelfId(category.id), name: category.name, flat: true, category: true };
  }

  /** The shelf a series sits on in the open section (Boundaries merges four into Environment). */
  /** @param {CatalogueRow} s */
  shelfIn(s) {
    for (const [id, m] of Object.entries(MERGED_SHELVES[this.section] || {})) if (m.shelves.includes(s.shelf)) return id;
    return this.categoryOf(s)?.id || s.shelf;
  }

  /** @returns {VisibleShelf[]} */
  /** @param {{ ignoreFilters?: boolean }} [options] ignoreFilters: the section's rows whatever the filters (seriesShown) */
  visibleShelves({ ignoreFilters = false } = {}) {
    /** @param {CatalogueRow} s */
    const score = (s) => this.searchHits?.get(s.id)?.score || 0;
    let shelves = this.data.shelves.map((sh) => {
      // Every id the document lists is in it: filter(Boolean) only guards against one that is not.
      const subjects = /** @type {CatalogueSubject[]} */ (sh.subjects.map((sid) => this.subjectById.get(sid)).filter(Boolean)).map((sub) => {
        let series = /** @type {CatalogueRow[]} */ (sub.series.map((id) => this.seriesById.get(id)).filter((s) => s && this.seriesShown(s, { ignoreFilters })));
        if (this.query) series = series.sort((a, b) => score(b) - score(a));
        return { sub, series, best: Math.max(0, ...series.map(score)) };
      }).filter((x) => x.series.length);
      if (this.query) subjects.sort((a, b) => b.best - a.best);
      return { sh, subjects, count: subjects.reduce((n, x) => n + x.series.length, 0), best: Math.max(0, ...subjects.map((x) => x.best)) };
    }).filter((x) => x.subjects.length);
    for (const [id, m] of Object.entries(MERGED_SHELVES[this.section] || {})) {
      const parts = shelves.filter((x) => m.shelves.includes(x.sh.id));
      if (!parts.length) continue;
      /** @type {VisibleShelf} */
      const merged = {
        // Each part's `first` rows still come first and its `last` rows go to the end (Water
        // Districts (Roscommon), a council's map).
        sh: { id, name: m.name, subjects: parts.flatMap((x) => x.sh.subjects), flat: true, first: parts.flatMap((x) => x.sh.first || []), last: parts.flatMap((x) => x.sh.last || []) },
        subjects: parts.flatMap((x) => x.subjects),
        count: parts.reduce((n, x) => n + x.count, 0),
        best: Math.max(...parts.map((x) => x.best)),
      };
      const at = shelves.indexOf(/** @type {(typeof parts)[number]} */ (parts[0]));
      shelves = shelves.filter((x) => !parts.includes(x));
      // Before the shelf it names (Environment before Water, as Phelim Birch's document has them), else in its first part's place.
      const before = shelves.findIndex((x) => x.sh.id === m.before);
      shelves.splice(before >= 0 ? before : at, 0, merged);
    }
    // The Statistics section has a shelf for each category; a statistic of another subject keeps its own.
    if (this.section === 'statistics') {
      shelves = shelves.flatMap((x) => {
        const parts = x.subjects.flatMap(({ sub, series }) => (sub.categories || []).flatMap((category) => {
          const own = series.filter((s) => category.series.includes(s.id));
          const best = Math.max(0, ...own.map(score));
          return own[0] ? [{ sh: { .../** @type {CatalogueShelf} its rows are in it */ (this.categoryOf(own[0])), subjects: [sub.id] }, subjects: [{ sub, series: own, best }], count: own.length, best }] : [];
        }));
        return parts.length ? parts : [x];
      });
    }
    if (this.query) shelves = shelves.filter((x) => x.count).sort((a, b) => b.best - a.best);
    return shelves;
  }

  mapCounts() {
    /** @type {Array<number | null>} */
    const years = [];
    for (const s of this.data.series) {
      if (!this.seriesShown(s, { ignoreYears: true })) continue;
      for (const m of s.members) years.push(yearOf(this.rec(m.id).date));
    }
    return binCounts(this.mapBins, years);
  }

  /** @param {CatalogueRowElection} e @param {{ ignoreYears?: boolean, ignoreKind?: boolean }} [options] */
  electionShown(e, { ignoreYears = false, ignoreKind = false } = {}) {
    const f = this.efilters;
    // A grouped entry held in several places (the European elections) is in each place's list.
    if (f.escope && e.scope !== f.escope && !e.scopes?.includes(f.escope)) return false;
    // A person's record is every contest they stood in, by-elections included.
    const kind = ignoreKind || this.person ? '' : f.ekind;
    if (kind === 'by-election' && e.kind !== 'by-election') return false;
    if (kind === 'general' && e.kind === 'by-election') return false;
    if (!ignoreYears && !this.inYears('elections', yearOf(e.date))) return false;
    if (this.searching && !this.electionHits?.has(e.key)) return false;
    if (this.person && !this.person.contests.has(e.key)) return false;
    return true;
  }

  visibleElections() { return this.data.elections.filter((e) => this.electionShown(e)); }

  electionCounts() { return binCounts(this.electionBins, this.data.elections.filter((e) => this.electionShown(e, { ignoreYears: true })).map((e) => yearOf(e.date))); }

  /** By-elections the default (general elections only) leaves out of the list as it stands. */
  byElectionsHidden() {
    return this.data.elections.filter((e) => e.kind === 'by-election' && this.electionShown(e, { ignoreKind: true })).length;
  }

  /** Where and body are one-of-several with an All; kind (maps) and where (elections) have no All:
   * a pressed button is pressed again to show everything. */
  /** @param {string} group @param {string} value */
  setFilter(group, value) {
    if (group === 'scope') this.filters.scope = value;
    else if (group === 'kind') this.filters.kind = this.filters.kind === value ? '' : value;
    else if (group === 'onMap') this.filters.onMap = !this.filters.onMap;
    else if (group === 'ekind') this.efilters.ekind = value;
    else if (group === 'escope') this.efilters.escope = this.efilters.escope === value ? '' : value;
    this.saveStore();
    this.refreshResults();
  }

  clearFilters() {
    if (this.tab === 'elections') this.efilters = { ...BLANK_EFILTERS };
    else this.filters = { ...BLANK_FILTERS };
    this.saveStore();
    this.draw();
    this.replaceRoute();
  }

  saveStore() {
    try {
      sessionStorage.setItem(STORE, JSON.stringify({ v: 3, filters: this.filters, efilters: this.efilters, opened: [...this.opened], providerOrder: this.providerOrder, withoutMaps: this.showWithoutMaps }));
    } catch { /* private mode */ }
  }

  /* ================================================================ search */

  /** @param {string} q */
  setQuery(q) {
    this.query = q;
    if (q) this.person = null;
    this.limits = {};
    this.moreChips.clear();
    // The language phrase, typed into the box, turns the language control on; the line saying so
    // stands in for the results (also when the phrase comes back from the address afterwards).
    const revealed = isLanguagePhrase(q) && typedLanguagePhrase() && revealLanguageOptions();
    this.langNotice = isLanguagePhrase(q) && (revealed || languageOptionsShown() || typedLanguagePhrase());
    if (!q || this.langNotice) {
      this.addressController?.abort();
      this.addresses = null;
      this.searchHits = null;
      this.searchPeriod = null;
      this.electionHits = null;
      this.electionsFirst = false;
      this.bookHits = null;
      this.extras = null;
      this.draw();
      return;
    }
    const r = this.search.query(q, { includeToAdd: true });
    this.searchHits = new Map(r.series.map((h) => [h.id, h]));
    this.searchPeriod = r.period;
    this.electionHits = new Map(r.elections.map((h) => [h.id, '']));
    // "Dáil 2020" or "Westminster" is a search for elections: list them above any party or person
    // that shares a word, which used to push the election off the first screen.
    this.electionsFirst = r.elections.length > 0 && (r.namesBody || Boolean(r.period));
    this.addContestHits(r.contests);
    // The first search asks for the contest index, then adds what it finds to this search.
    if (!this.contestsReady) {
      this.ensureContests()?.then(() => {
        if (q !== this.query || !this.contestsReady || !this.electionHits) return;
        const found = this.search.query(q, { includeToAdd: true }).contests;
        if (this.addContestHits(found) && this.drawn) this.refreshResults();
      });
    }
    this.bookHits = new Set(r.books.map((h) => h.id));
    this.extras = normalise(q).length >= 2 ? { loading: true } : null;
    this.loadAddresses(q);
    this.draw();
    if (this.extras) this.loadExtras(q);
  }

  /**
   * Address suggestions as the reader types (Photon, or postcodes.io for a BT postcode). The
   * box's own input debounce (280ms) spaces the requests; a newer query aborts the older one.
   * While Photon is paused (it failed, or turned us away) nothing is asked per keystroke: the
   * block says press Enter, and searchAddressesNow() makes the one request.
   */
  /** @param {string} q */
  loadAddresses(q) {
    this.addressController?.abort();
    this.addressController = null;
    const query = String(q || '').trim();
    if (query.length < 3 && !parsePostcode(query)) {
      this.addresses = null;
      return;
    }
    if (this.geocoder.paused && !parsePostcode(query)) {
      this.addresses = { query, results: [], paused: true };
      // Enter was pressed before the box's debounce passed this query on: search it now.
      if (this.enterQuery === query) {
        this.enterQuery = null;
        this.searchAddressesNow(query);
      }
      return;
    }
    const controller = new AbortController();
    this.addressController = controller;
    this.addresses = { query, loading: true, results: [] };
    this.geocoder.suggest(query, { signal: controller.signal }).then((r) => {
      if (controller.signal.aborted || query !== this.query) return;
      this.addresses = { query, ...r };
      this.refreshExtras();
    }).catch(() => {
      if (controller.signal.aborted || query !== this.query) return;
      this.addresses = { query, results: [], paused: this.geocoder.paused };
      this.refreshExtras();
    });
  }

  /** Enter in the search box: while suggestions are paused, the one Nominatim search. */
  /** @param {string} q */
  async searchAddressesNow(q) {
    const query = String(q || '').trim();
    if (!query || !this.geocoder.paused) return;
    if (query !== this.query) {
      this.enterQuery = query;
      return;
    }
    this.addresses = { query, loading: true, results: [], paused: true };
    this.refreshExtras();
    try {
      const r = await this.geocoder.search(query);
      if (query !== this.query) return;
      this.addresses = { query, ...r, paused: true, searched: true };
    } catch {
      this.addresses = { query, results: [], paused: true, searched: true, failed: true };
    }
    this.refreshExtras();
  }

  /** An address chosen from the results: fly there, with a marker; on a phone, show the map. */
  /** @param {string | number | undefined} index */
  goToAddress(index) {
    const hit = this.addresses?.results?.[Number(index)];
    if (!hit) return;
    this.ui.onAddressSelect?.(hit.lat, hit.lon, [hit.name, hit.detail].filter(Boolean).join(', '));
    app()?.dismissMobileCatalogueAfterLoad?.(hit.name);
    this.announce(`Showing ${hit.name} on the map`);
  }

  /**
   * Mark the elections of the contests a search found ("Belfast West contested").
   * @param {Array<{ name: string, keys: string[] }>} contests
   * @returns {boolean} whether any election was added
   */
  addContestHits(contests) {
    const hits = this.electionHits;
    if (!hits) return false;
    const before = hits.size;
    for (const c of contests) for (const k of c.keys) if (!hits.has(k)) hits.set(k, `${c.name} contested`);
    return hits.size > before;
  }

  /**
   * The contest index and the elections' results texts (?view=contests), which the first load leaves
   * out: asked for on the first search, or when a text is opened. A failed answer is asked for again
   * by the next.
   * @returns {Promise<void> | undefined}
   */
  ensureContests() {
    if (this.contestsReady || this.contestsPromise) return this.contestsPromise;
    /** @type {Promise<void> | undefined} */
    this.contestsPromise = fetch(CATALOGUE_CONTESTS_URL).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`contests: ${r.status}`))))
      .then((/** @type {import('../../../types/index.js').ApiV1.CatalogueContestsAnswer} */ doc) => {
        this.search.setContests(doc.contestIndex);
        this.data.electionTexts = /** @type {Record<string, import('./catalogue-types').CatalogueAbout>} */ (doc.electionTexts || {});
        this.contestsReady = true;
      })
      .catch(() => { this.contestsPromise = undefined; });
    return this.contestsPromise;
  }

  /**
   * An opened election whose results text was not in the first load: read the texts, then show it.
   * @param {HTMLDetailsElement} details
   */
  async openElectionText(details) {
    const key = details.dataset?.['cnElectionText'];
    if (!key || !details.open) return;
    await this.ensureContests();
    const about = this.data.electionTexts?.[key];
    const body = details.lastElementChild;
    if (!body || !details.dataset['cnElectionText']) return;
    if (!about) { body.textContent = 'This could not be loaded. Close it and open it again to retry.'; return; }
    delete details.dataset['cnElectionText'];
    body.outerHTML = MapsView.aboutHtml(about);
  }

  /** Places (named features, with their own buttons) and people, parties and sources, from the
   * current pane's search code, so they behave exactly as they do there. */
  /** @param {string} q */
  async loadExtras(q) {
    const token = ++this.searchToken;
    const norm = normalise(q);
    const ui = this.ui;
    const [features, index] = await Promise.all([
      ui.searchFeatures ? ui.searchFeatures(q).catch(() => []) : [],
      ui.ensureCatalogueSearchIndex ? ui.ensureCatalogueSearchIndex().catch(() => []) : [],
      ui.ensureFeatureThumbnailManifest ? ui.ensureFeatureThumbnailManifest().catch(() => null) : null,
      norm.length >= 3 ? this.ensurePeople() : null,
    ]);
    if (token !== this.searchToken || q !== this.query) return;
    // Grouped by name and kind, each kind's editions by year (place-model.mjs; owner, 28 Nov 2026).
    /** @type {PlaceEntry[]} */
    const entries = [];
    for (const f of (features || []).slice(0, 150)) {
      const record = ui.featureSearchResultToCatalogueRecord ? ui.featureSearchResultToCatalogueRecord(f) : null;
      if (record) entries.push(MapsView.placeEntry(this, record));
    }
    const places = groupPlaces(entries, q);
    const qn = ui.normalizeCatalogueSearchText ? ui.normalizeCatalogueSearchText(q) : norm;
    const terms = qn.split(/\s+/).filter(Boolean);
    // The current pane's scorer counts a record that matches ANY word, so "general election 2020"
    // listed sixty parties and "Dáil 2020" put Renua above the election. Here every word but a
    // year must start a word of the record; a year alone names no party, person or source.
    const words = terms.filter((t) => !/^(1[5-9]\d\d|20\d\d)s?$/.test(t) && !STOP_WORDS.has(t));
    // A party's words are its own names (name, short name, other names), not its subtitle: every
    // party's subtitle says "linked elections", so "general election 2020" listed the Irish
    // Transport and General Workers' Union (wave 42 lander, 5 Dec 2026).
    /** @param {CatalogueSearchRecord} r */
    const ownText = (r) => {
      if (r.type !== 'party') return r.searchText || '';
      const aliases = Array.isArray(r['knownAliases']) ? r['knownAliases'].map(String) : [];
      const raw = [r.title, r['shortName'] ? String(r['shortName']) : '', ...aliases].join(' ');
      return ui.normalizeCatalogueSearchText ? ui.normalizeCatalogueSearchText(raw) : normalise(raw);
    };
    /** @param {CatalogueSearchRecord} r */
    const allWords = (r) => {
      const text = ` ${ownText(r)}`;
      return words.length > 0 && words.every((w) => text.includes(` ${w}`));
    };
    // Parties rank by how many elections they are linked to, after how well they match: "Ulster
    // Unionist" put sixty ballot-paper descriptions ("Ulster Unionist Farmer", each with 0 linked
    // elections) ahead of the UUP (UX review 2026-10-31, H8). Labels with no linked election are
    // left out of the index (ensureCatalogueSearchIndex).
    /** @param {CatalogueSearchRecord} r */
    const linked = (r) => Number(r.relatedElectionCount) || 0;
    const people = (index || [])
      .filter((r) => r.type === 'person' || r.type === 'party' || r.type === 'source')
      .filter(allWords)
      .map((r) => ({ r, s: ui.scoreCatalogueSearchRecord ? ui.scoreCatalogueSearchRecord(r, terms, qn, new Map()) : 0 }))
      .filter((x) => x.s > 0)
      .map((x) => (x.r.type === 'party' ? { ...x, s: x.s + Math.min(400, Math.log10(1 + linked(x.r)) * 150) } : x))
      .sort((a, b) => b.s - a.s || linked(b.r) - linked(a.r))
      .slice(0, 60)
      .map((x) => x.r);
    const persons = this.peopleSearch && norm.length >= 3 ? this.peopleSearch.query(q) : [];
    this.extras = { places, people, persons };
    this.refreshExtras();
  }

  /** Redraw what a search found besides maps, on the Maps or Elections tab, where it sits on top. */
  refreshExtras() {
    const slot = (this.tab === 'maps' && !this.here) || this.tab === 'elections' ? this.resultsEl?.querySelector('[data-cn-extras]') : null;
    if (!slot) return;
    slot.innerHTML = MapsView.extrasHtml(this, { places: this.tab === 'maps' });
    this.afterDraw(slot);
  }

  /** Empty the search box and the search, as when the reader clears it. */
  clearSearch() {
    const input = document.getElementById('searchInput');
    if (input) /** @type {HTMLInputElement} */ (input).value = '';
    this.query = '';
    this.langNotice = false;
    this.searchHits = null;
    this.searchPeriod = null;
    this.electionHits = null;
    this.electionsFirst = false;
    this.bookHits = null;
    this.extras = null;
    if (this.ui) this.ui._catalogueSearchQuery = '';
    const a = app();
    if (a) { a.searchQuery = ''; a.workerSearchQuery = ''; a.workerSearchResultIds = null; }
  }

  /** The person index (data/catalogue/people.json), on the first search that needs it. */
  /** @returns {Promise<PeopleSearch | null>} */
  ensurePeople() {
    if (this.peopleSearch) return Promise.resolve(this.peopleSearch);
    if (!this.peoplePromise) {
      /** @type {Promise<PeopleSearch | null> | undefined} */
      this.peoplePromise = fetchWithRetry(() => fetch(CATALOGUE_PEOPLE_URL)).then((r) => (r.ok ? r.json() : null)).then((/** @type {CataloguePeopleDoc | null} */ doc) => {
        // A failed answer is not kept: the next search that needs the index asks again.
        if (!doc) { this.peoplePromise = undefined; return null; }
        /** @type {CataloguePeopleDoc | undefined} */
        this.peopleDoc = doc;
        this.peopleSearch = new PeopleSearch(doc);
        this.peopleById = new Map(doc.people.map((row) => [String(row[0]), row]));
        return this.peopleSearch;
      }).catch(() => { this.peoplePromise = undefined; return null; });
    }
    return this.peoplePromise;
  }

  /** The elections a person stood in, each with where, for which party, and whether elected. */
  /** @param {PersonRow} row */
  setPerson(row) {
    // A person's row comes from the people index, so it is loaded.
    const { parties, constituencies } = /** @type {CataloguePeopleDoc} */ (this.peopleDoc);
    /** @type {CataloguePerson['contests']} */
    const contests = new Map();
    for (const [ei, pi, won, party] of /** @type {Array<[number, number, number, number]>} */ (row[8])) {
      const e = this.data.elections[ei];
      if (e) contests.set(e.key, { place: constituencies[pi] || '', party: party !== undefined ? /** @type {string} */ (parties[party]) : (parties[row[2]] || ''), won: Boolean(won) });
    }
    this.person = { id: String(row[0]), name: row[1], row, contests };
  }

  /** @param {string} id */
  async showPersonElections(id) {
    await this.ensurePeople();
    const row = this.peopleById?.get(String(id));
    if (!row) return;
    this.setPerson(row);
    this.clearSearch();
    this.efilters = { ...BLANK_EFILTERS };
    this.saveStore();
    this.go(`elections/person/${row[0]}`);
  }

  /* ================================================================ routing */

  /** @returns {string} */
  routeFromLocation() {
    const hash = location.hash.replace(/^#/, '');
    if (hash.startsWith('flat-card-')) return this.resolveRoute(hash);
    try {
      return this.resolveRoute(new URLSearchParams(hash).get('cat') || '');
    } catch {
      return '';
    }
  }

  /** @param {string} route @returns {string} */
  resolveRoute(route) {
    if (!route) return '';
    if (route.startsWith('flat-card-')) {
      const s = this.data?.redirects?.[route.slice('flat-card-'.length)];
      return s ? `series/${s}` : 'maps';
    }
    const [view, id, ...rest] = /** @type {[string, string, ...string[]]} */ (route.split('/'));
    // A link to one map or set (Browse's "open on the map"): the row it is in, opened at it.
    if (view === 'map') {
      const sid = this.seriesOfMap?.get(id);
      if (sid && this.seriesById?.has(sid)) return /** @type {CatalogueRow} */ (this.seriesById.get(sid)).members.some((m) => m.id === id) ? `series/${sid}/${id}` : `series/${sid}`;
      // A map to be added opens its row with the maps to come collapsed behind the "Show N to be added"
      // toggle until the reader asks for them; a hidden map opens the row of the map it belongs to.
      const link = this.data?.mapLinks?.[id];
      if (link?.route) return link.route;
      if (link && this.seriesById?.has(link.series)) {
        if (link.todo) return `series/${link.series}/${id}`;
        return link.map ? `series/${link.series}/${link.map}` : `series/${link.series}`;
      }
      const old = this.data?.redirects?.[id];
      return old && this.seriesById?.has(old) ? `series/${old}` : '';
    }
    if (view === 'series' && !this.seriesById?.has(id)) {
      // A row merged into another (seriesRedirects) opens that row, at the same map if it has it; a
      // row that is now a topic of a series of statistics, or a measure of one, at that topic.
      const to = followSeriesRedirect(this.data?.seriesRedirects, id, (x) => Boolean(this.seriesById?.has(x)));
      const row = to ? this.seriesById?.get(to) : undefined;
      const start = row && !rest[0] ? Cards.formerStatistic(this, row, id) : '';
      return to ? ['series', to, ...(start ? [start] : rest)].join('/') : 'maps';
    }
    // A link to a map since taken out of its row opens the map that replaced it there.
    const gone = view === 'series' && rest[0] ? this.data?.mapLinks?.[rest[0]] : null;
    if (gone?.map && gone.series === id) return `series/${id}/${gone.map}`;
    // A link to a map since moved to another row (a scanned sheet, once a part of its ward map)
    // opens it there.
    const now = view === 'series' && rest[0] && this.data?.maps?.[rest[0]]?.kind !== 'statistic' ? this.seriesOfMap?.get(rest[0]) : '';
    /** @param {string} row */
    const has = (row) => Boolean(this.seriesById?.get(row)?.members.some((m) => m.id === rest[0]));
    if (now && now !== id && has(now) && !has(id)) return `series/${now}/${rest[0]}`;
    if (view === 'subject' && !this.subjectById?.has(id)) return 'maps';
    return route;
  }

  routeString() {
    if (!this.data) return initialCatalogueRoute();
    if (this.here) return `here/${this.here.lng.toFixed(5)}/${this.here.lat.toFixed(5)}`;
    if (this.tab === 'elections') {
      if (this.person) return `elections/person/${this.person.id}`;
      return 'elections';
    }
    if (this.tab === 'books') return 'books';
    if (this.focusSeries && this.expanded.has(this.focusSeries)) {
      const sel = this.selected.get(this.focusSeries);
      return `series/${this.focusSeries}${sel ? `/${sel}` : ''}`;
    }
    return this.section;
  }

  /** @param {string} route */
  applyRoute(route) {
    const [view, a, b] = /** @type {[string, string, string]} */ (String(route || 'maps').split('/'));
    this.here = null;
    if (view === 'series' && this.seriesById.has(a)) {
      this.tab = 'maps';
      // Each of these is a row found above.
      this.section = sectionOfKind(/** @type {CatalogueRow} */ (this.seriesById.get(a)).kind);
      this.expanded.add(a);
      this.focusSeries = a;
      // Maps still to be added stay hidden behind the row's "Show N to be added" toggle until the reader asks for them.
      if (b && !/** @type {CatalogueRow} */ (this.seriesById.get(a)).todo?.some((t) => t.id === b)) {
        this.selected.set(a, b);
        this.closedMaps.delete(a);
      }
      this.revealSeries(this.seriesById.get(a));
      this.scrollTarget = a;
    } else if (view === 'subject' && this.subjectById.has(a)) {
      this.tab = 'maps';
      const first = this.seriesById.get(/** @type {string} */ (/** @type {CatalogueSubject} */ (this.subjectById.get(a)).series?.[0]));
      if (first) this.section = sectionOfKind(first.kind);
      this.scrollTarget = `subject:${a}`;
    } else if (view === 'elections' && a === 'person' && b) {
      this.tab = 'elections';
      // The person index loads on demand: the list is drawn again once it is in.
      const row = this.peopleById?.get(b);
      if (row) this.setPerson(row);
      else this.ensurePeople().then(() => { const r = this.peopleById?.get(b); if (r) { this.setPerson(r); if (this.drawn) this.draw(); } });
    } else if (view === 'elections') {
      this.tab = 'elections';
      this.person = null;
      // elections/<body>: that body's shelf, opened (the body filter it once set is gone).
      const g = a && (BODY_GROUPS.some((x) => x.id === a) ? a : groupOfBody(a));
      if (g) { this.opened.add(`e-${g}`); this.scrollTarget = `shelf:e-${g}`; }
    } else if (view === 'books') {
      this.tab = 'books';
    } else if (KIND_OF_SECTION[view]) {
      this.tab = 'maps';
      this.section = view;
    } else if (view === 'here' && a && b && Number.isFinite(Number(a)) && Number.isFinite(Number(b))) {
      this.tab = 'maps';
      this.here = { lng: Number(a), lat: Number(b) };
      this.ensurePlaces();
    } else {
      this.tab = 'maps';
    }
  }

  /** A linked series must be visible: open its shelf, and lift filters that would hide it. */
  /** @param {CatalogueRow | undefined} s */
  revealSeries(s) {
    if (!s) return;
    this.opened.add(this.shelfIn(s));
    // A category with no maps is shown for its link, whatever the switch says; its maps to come
    // stay collapsed behind "Show N to be added" until the reader asks for them.
    if (this.withoutMaps(s)) { this.linkedWithoutMaps.add(s.id); }
    if (!this.query && !this.seriesShown(s)) {
      this.filters = { ...BLANK_FILTERS };
      this.saveStore();
    }
  }

  /**
   * Back from a map's Details page: the list at that map's row, its shelf opened and the row
   * expanded, not the top of the catalogue (Phelim Birch, 27 Nov 2026). False for a map in no row
   * or while a search is shown (the results stay as they were).
   * @param {string} id
   */
  returnToMap(id) {
    const sid = this.seriesOfMap?.get(id);
    const s = sid ? this.seriesById?.get(sid) : undefined;
    if (!sid || !s || this.query || !this.root) return false;
    this.here = null;
    this.tab = 'maps';
    this.section = sectionOfKind(s.kind);
    this.expanded.add(sid);
    this.focusSeries = sid;
    this.revealSeries(s);
    this.scrollTarget = sid;
    this.draw();
    return true;
  }

  /** @param {string} route */
  go(route) {
    app()?.updateURLState?.();
    this.applyRoute(route);
    const raw = location.hash.replace(/^#/, '');
    const params = new URLSearchParams(raw.startsWith('flat-') ? '' : raw);
    params.set('cat', this.routeString());
    history.pushState(null, '', `${location.pathname}${location.search}#${params.toString()}`);
    this.draw();
    this.scrollToTop();
  }

  replaceRoute() { app()?.updateURLState?.(); }

  /** @param {{ rewrite?: boolean }} [options] */
  onLocationChange({ rewrite = false } = {}) {
    if (!this.data || !this.root) return;
    const r = this.routeFromLocation();
    if (!r || r === this.routeString()) return;
    this.applyRoute(r);
    if (rewrite) app()?.updateURLState?.();
    this.draw();
  }

  scrollToTop() {
    const s = this.scroller || this.findScroller();
    if (s) s.scrollTop = 0;
  }

  /**
   * On a phone (the pane fills a screen at most 768px wide) the pinned search bar and section tabs
   * step aside while the list scrolls down and come back on any scroll up, near the top, or when
   * focus moves into them; styles.js does the moving. A jump to a heading keeps them in place, as
   * its scroll position allows for them.
   */
  watchChrome() {
    const s = this.scroller;
    if (!s || this.chromeWatched) return;
    this.chromeWatched = true;
    const phone = window.matchMedia?.('(max-width: 768px)');
    let last = s.scrollTop;
    /** @param {boolean} away */
    const set = (away) => { if (s.hasAttribute('data-chrome-away') !== away) s.toggleAttribute('data-chrome-away', away); };
    // A jump shows them at once (no slide), so it measures where the tabs end up, not where they were.
    /** @type {((holdMs?: number) => void) | undefined} */
    this.showChrome = (holdMs = 0) => {
      this.chromeHold = Date.now() + holdMs;
      last = s.scrollTop;
      if (!holdMs) return set(false);
      s.setAttribute('data-chrome-instant', '');
      set(false);
      requestAnimationFrame(() => requestAnimationFrame(() => s.removeAttribute('data-chrome-instant')));
    };
    s.addEventListener('scroll', () => {
      const y = s.scrollTop;
      const dy = y - last;
      if (Math.abs(dy) < 8) return;
      last = y;
      set(Boolean(phone?.matches) && dy > 0 && y > 160 && Date.now() > (this.chromeHold || 0));
    }, { passive: true });
    s.addEventListener('focusin', (e) => { if (/** @type {Element} */ (e.target).closest?.('.catalogue-sticky-shell, [data-cn-tabs]')) /** @type {(holdMs?: number) => void} */ (this.showChrome)(); });
  }

  scrollToTarget() {
    const t = this.scrollTarget;
    this.scrollTarget = null;
    if (!t || !this.root) return;
    this.showChrome?.(800);
    const el = t.startsWith('subject:') ? this.root.querySelector(`[data-cn-subject="${cssId(t.slice(8))}"]`)
      : t.startsWith('shelf:') ? this.root.querySelector(`#cn-shelf-${cssId(t.slice(6))}`)
        : this.root.querySelector(`[data-cn-series="${cssId(t)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    // The section tabs stick to the top of the pane: start the row just below them, not under them.
    const s = this.scroller || this.findScroller();
    // So does a sticky heading.
    const head = el.closest('.cn-block')?.querySelector('.cn-block__head--sticky') || el.closest('.cn-shelf')?.querySelector('.cn-shelf__head');
    const stuck = head && !head.contains(el) && el !== head.parentElement ? head.getBoundingClientRect().bottom : 0;
    const under = Math.max(this.tabsEl?.getBoundingClientRect().bottom || 0, stuck) + 8 - el.getBoundingClientRect().top;
    if (s && under > 0) s.scrollTop -= under;
    /** @type {HTMLElement | null} */ (el.querySelector('[data-cn-expand], .cn-add'))?.focus({ preventScroll: true });
  }

  /* ================================================================ events */

  /** @param {MouseEvent} e */
  onClick(e) {
    /** @param {string} sel @returns {DataTarget | null} */
    const b = (sel) => /** @type {Element} */ (e.target).closest(sel);
    /** @type {DataTarget | null} */
    let el;
    if ((el = b('[data-cn-address]'))) { e.preventDefault(); this.goToAddress(el.dataset['cnAddress']); return; }
    if ((el = b('[data-cn-tab]'))) {
      e.preventDefault();
      if (el.dataset['cnTab'] !== this.openSection || this.here) this.go(/** @type {string} */ (el.dataset['cnTab']));
      return;
    }
    if ((el = b('[data-cn-toggle]'))) { e.preventDefault(); this.toggleMap(/** @type {string} */ (el.dataset['cnToggle']), el); return; }
    if ((el = b('[data-cn-election-toggle]'))) { e.preventDefault(); this.toggleElection(/** @type {string} */ (el.dataset['cnElectionToggle']), el); return; }
    if ((el = b('[data-cn-expand]'))) { e.preventDefault(); this.toggleExpand(/** @type {string} */ (el.dataset['cnExpand'])); return; }
    if ((el = b('[data-cn-select]'))) {
      e.preventDefault();
      const [sid, mid] = /** @type {[string, string]} */ (/** @type {string} */ (el.dataset['cnSelect']).split('|'));
      // The previous and next buttons keep the focus on themselves, to step on (pickerHtml).
      const dir = el.dataset['cnStep'];
      this.select(sid, mid, dir ? `[data-cn-step="${dir}"]:not(:disabled), [data-cn-pick-edition]` : undefined);
      return;
    }
    if ((el = b('[data-cn-more]'))) { e.preventDefault(); this.moreChips.add(/** @type {string} */ (el.dataset['cnMore'])); this.rerenderRow(/** @type {string} */ (el.dataset['cnMore']), { focus: 'chips' }); return; }
    if ((el = b('[data-cn-fewer]'))) { e.preventDefault(); this.moreChips.delete(/** @type {string} */ (el.dataset['cnFewer'])); this.rerenderRow(/** @type {string} */ (el.dataset['cnFewer']), { focus: 'chips' }); return; }
    if ((el = b('[data-cn-more-parts]'))) { e.preventDefault(); this.moreParts.add(/** @type {string} */ (el.dataset['cnMoreParts'])); this.rerenderPanel(/** @type {string} */ (this.seriesOfMap.get(/** @type {string} */ (el.dataset['cnMoreParts']).replace(/:counties$/, '')))); return; }
    if ((el = b('[data-cn-visibility]'))) { e.preventDefault(); this.toggleVisible(/** @type {string} */ (el.dataset['cnVisibility'])); return; }
    if ((el = b('[data-cn-filter]'))) { e.preventDefault(); this.setFilter(/** @type {string} */ (el.dataset['cnFilter']), el.dataset['value'] || ''); return; }
    if ((el = b('[data-cn-shelf]'))) { e.preventDefault(); this.toggleShelf(el); return; }
    if ((el = b('[data-cn-person]'))) { e.preventDefault(); this.showPersonElections(/** @type {string} */ (el.dataset['cnPerson'])); return; }
    // A person or party found by search opens its page here in the pane (UX review 2026-10-31, M6),
    // with the full record a link away in Browse; the name used to leave the map for Browse.
    if ((el = b('[data-cn-open-page]'))) {
      e.preventDefault();
      const [kind, ...rest] = /** @type {[string, ...string[]]} */ (/** @type {string} */ (el.dataset['cnOpenPage']).split(':'));
      this.ui.onOpenElectionEntityDetail?.(kind, rest.join(':'), /** @type {string} */ (el.textContent).trim());
      return;
    }
    if ((el = b('[data-cn-local]'))) {
      e.preventDefault();
      const id = /** @type {string} */ (el.dataset['cnLocal']);
      if (this.showLocal.has(id)) this.showLocal.delete(id); else this.showLocal.add(id);
      this.rerenderRow(id);
      /** @type {HtmlScope} */ (this.root).querySelector(`[data-cn-series="${cssId(id)}"] [data-cn-local]`)?.focus({ preventScroll: true });
      return;
    }
    if ((el = b('[data-cn-todo]'))) {
      e.preventDefault();
      const id = /** @type {string} */ (el.dataset['cnTodo']);
      if (this.showTodo.has(id)) this.showTodo.delete(id); else this.showTodo.add(id);
      this.rerenderRow(id);
      /** @type {HtmlScope} */ (this.root).querySelector(`[data-cn-series="${cssId(id)}"] [data-cn-todo]`)?.focus({ preventScroll: true });
      return;
    }
    if ((el = b('[data-cn-goto]'))) {
      e.preventDefault();
      const sid = el.dataset['cnGoto'];
      if (!sid) return;
      this.here = null;
      this.tab = 'maps';
      this.section = sectionOfKind(this.seriesById.get(sid)?.kind);
      this.expanded.add(sid);
      this.focusSeries = sid;
      if (el.dataset['map']) { this.selected.set(sid, el.dataset['map']); this.closedMaps.delete(sid); }
      this.revealSeries(this.seriesById.get(sid));
      this.scrollTarget = sid;
      this.draw();
      this.replaceRoute();
      return;
    }
    if ((el = b('[data-cn-act]'))) { e.preventDefault(); this.act(/** @type {string} */ (el.dataset['cnAct']), el); }
  }

  /** @param {KeyboardEvent} e */
  onKeyDown(e) {
    if (e.key.length === 1 && /** @type {Element} */ (e.target).matches?.('[data-cn-pick-edition]')) this.pickTyped = performance.now();
    // Escape in the Provider list closes it, back to its button.
    if (e.key === 'Escape' && this.providerListOpen && /** @type {Element} */ (e.target).closest?.('[data-cn-providers]')) {
      e.preventDefault();
      this.setProviderListOpen(false, { focus: true });
      return;
    }
    // Arrow keys move along a row's chips; Tab moves on to the next control.
    const chip = /** @type {HTMLButtonElement | null} */ (/** @type {Element} */ (e.target).closest?.('.cn-chips .cn-chip'));
    if (chip && ['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
      const list = [.../** @type {NodeListOf<HTMLButtonElement>} */ (/** @type {Element} */ (chip.closest('.cn-chips')).querySelectorAll('button.cn-chip'))].filter((x) => !x.closest('[hidden]'));
      const i = list.indexOf(chip);
      const next = e.key === 'Home' ? list[0] : e.key === 'End' ? list[list.length - 1] : list[(i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
      if (next) {
        list.forEach((x) => { x.tabIndex = -1; });
        next.tabIndex = 0;
        next.focus();
        e.preventDefault();
      }
    }
  }

  /** @param {Event} e */
  onInput(e) {
    const r = /** @type {HTMLInputElement | null} */ (/** @type {Element} */ (e.target).closest?.('[data-cn-range]'));
    if (!r) return;
    const key = /** @type {FilterKey} */ (r.dataset['key']);
    const bins = key === 'maps' ? this.mapBins : this.electionBins;
    const wrap = /** @type {Element} */ (r.closest('[data-cn-slider]'));
    const [a, b] = /** @type {NodeListOf<HTMLInputElement> & [HTMLInputElement, HTMLInputElement]} */ (wrap.querySelectorAll('input[type="range"]')); // the slider's two range inputs
    let from = Number(a.value);
    let to = Number(b.value);
    if (from > to) {
      if (r === a) { to = from; b.value = String(to); } else { from = to; a.value = String(from); }
    }
    const f = key === 'maps' ? this.filters : this.efilters;
    // A handle stands for its decade's first year (1830, 1840 ...); at either end, no limit.
    f.from = stepYear(bins, from, 'from');
    f.to = stepYear(bins, to, 'to');
    this.saveStore();
    updateSlider(wrap, bins, from, to, this.yearState(key));
    cancelAnimationFrame(/** @type {number} */ (this.rangeRaf));
    this.rangeRaf = requestAnimationFrame(() => this.refreshResults());
  }

  /** A year typed into a box: applied when the box is left or Enter is pressed, not per key. */
  /** @param {Event} e */
  onYearTyped(e) {
    // An opened row's "Details for" menu chooses the map whose details show (view-maps.js pickerHtml).
    const pick = /** @type {HTMLSelectElement | null} */ (/** @type {Element} */ (e.target).closest?.('[data-cn-pick-edition]'));
    if (pick) {
      // A statistic's place, year, area or measure keeps the focus on its own menu.
      const choice = pick.dataset['cnChoice'];
      const choose = () => {
        if (choice === 'place') Cards.choosePlace(this, pick.value);
        this.select(/** @type {string} */ (pick.dataset['cnPickEdition']), pick.value, choice ? `[data-cn-choice="${choice}"], [data-cn-pick-edition]` : '[data-cn-pick-edition]');
      };
      // A name typed on a closed menu ("reli") chooses at each letter: the row is drawn again, with a
      // new menu, once the typing has stopped.
      clearTimeout(this.pickTimer);
      if (performance.now() - this.pickTyped < 100) this.pickTimer = window.setTimeout(choose, 500); else choose();
      return;
    }
    const provider = /** @type {HTMLInputElement | null} */ (/** @type {Element} */ (e.target).closest?.('[data-cn-provider]'));
    if (provider) {
      const id = /** @type {string} */ (provider.dataset['cnProvider']);
      const chosen = new Set(this.filters.providers || []);
      if (provider.checked) chosen.add(id); else chosen.delete(id);
      this.filters.providers = [...chosen];
      this.saveStore();
      this.refreshResults();
      return;
    }
    if (/** @type {Element} */ (e.target).matches?.('[data-cn-undated]')) {
      this.filters.undated = /** @type {HTMLInputElement} */ (e.target).checked;
      this.saveStore();
      this.refreshResults();
      return;
    }
    if (/** @type {Element} */ (e.target).matches?.('[data-cn-without-maps]')) {
      this.setShowWithoutMaps(/** @type {HTMLInputElement} */ (e.target).checked);
      return;
    }
    const box = /** @type {HTMLInputElement | null} */ (/** @type {Element} */ (e.target).closest?.('[data-cn-year]'));
    if (!box) return;
    const key = /** @type {FilterKey} */ (box.dataset['key']);
    const f = key === 'maps' ? this.filters : this.efilters;
    const v = box.value.trim() === '' ? null : Math.round(Number(box.value));
    /** @type {Record<string, unknown>} */ (f)[/** @type {string} */ (box.dataset['cnYear'])] = Number.isFinite(v) ? v : null;
    if (f.from !== null && f.to !== null && f.from > f.to) [f.from, f.to] = [f.to, f.from];
    this.saveStore();
    const r = this.yearRange(key);
    updateSlider(box.closest('[data-cn-slider]'), key === 'maps' ? this.mapBins : this.electionBins, r.i, r.j, this.yearState(key));
    this.refreshResults();
  }

  /** @param {ParentNode} scope */
  rovingChips(scope) {
    scope.querySelectorAll?.('.cn-chips').forEach((group) => {
      [.../** @type {NodeListOf<HTMLButtonElement>} */ (group.querySelectorAll('button.cn-chip'))].forEach((x, i) => { x.tabIndex = i === 0 ? 0 : -1; });
    });
  }

  /** @param {string} kind @param {DataTarget} el */
  act(kind, el) {
    // The actions on a map carry it (data-map); the rest do not read it.
    const id = /** @type {string} */ (el.dataset['map']);
    switch (kind) {
      case 'tables':
        if (this.ui.showTab) this.ui.showTab('tables');
        else /** @type {HTMLElement | null} */ (document.querySelector('[data-tab-target="tables"]'))?.click();
        break;
      case 'filters': this.setFiltersOpen(!this.filtersOpen); break;
      case 'providers': this.setProviderListOpen(!this.providerListOpen); break;
      case 'provider-order': this.orderProviders(/** @type {ProviderOrderStep} */ (el.dataset['step'])); break;
      case 'years-reset': {
        const f = el.dataset['key'] === 'maps' ? this.filters : this.efilters;
        f.from = null;
        f.to = null;
        this.saveStore();
        this.refreshResults();
        break;
      }
      case 'clear-filters': this.clearFilters(); break;
      case 'clear-providers': this.filters.providers = []; this.saveStore(); this.refreshResults(); break;
      case 'clear-person': this.person = null; this.draw(); this.replaceRoute(); break;
      case 'zoom': this.zoom(id); break;
      case 'details': this.details(id); break;
      // The dialog opens in the catalogue element it was asked from (a row, or the Details page's
      // actions, outside the list), so it is shown and takes the catalogue's tokens.
      case 'edit': this.suggestEdit(id, /** @type {HTMLElement | null} */ (el.closest('.cn')) || undefined); break;
      case 'downloads': Promise.all([dataService.ensureStatistics(id), this.ensureMapAbout()]).then(() => openMenu(el, this.downloadsFor(id), { label: 'Download' })); break;
      case 'copy-link': this.copyLink(id, el); break;
      case 'cite': this.cite(id, this.seriesById.get(/** @type {string} */ (el.dataset['series'])), el); break;
      case 'row-link': this.copyRowLink(el.dataset['series'], el); break;
      case 'row-cite': this.citeRow(el.dataset['series'], el); break;
      case 'row-compare': this.openRowCompare(el, el.dataset['series']); break;
      case 'add-parts': this.addParts(id); break;
      case 'more-text': {
        const p = el.previousElementSibling;
        if (p) { p.toggleAttribute('data-open'); el.textContent = p.hasAttribute('data-open') ? 'Show less' : 'Read more'; }
        break;
      }
      case 'show-all': {
        this.limits[/** @type {string} */ (el.dataset['what'])] = true;
        if (el.dataset['what'] === 'here') { this.refreshResults(); break; }
        this.refreshExtras();
        break;
      }
      case 'toggle-all': {
        // Show every place, or go back to the first five; the button keeps its place and focus.
        this.limits[/** @type {string} */ (el.dataset['what'])] = !this.limits[/** @type {string} */ (el.dataset['what'])];
        this.refreshExtras();
        /** @type {HtmlScope | null | undefined} */ (this.resultsEl)?.querySelector(`[data-cn-act="toggle-all"][data-what="${el.dataset['what']}"]`)?.focus({ preventScroll: true });
        break;
      }
      case 'statistic-more': Cards.openMore(this, el, id); break;
      case 'pick-here': this.startPick(); break;
      case 'cancel-pick': this.stopPick(); break;
      case 'close-here': this.here = null; this.draw(); this.replaceRoute(); break;
      default:
    }
  }

  /* ================================================================ rows */

  /** @param {string} id */
  toggleExpand(id) {
    if (this.expanded.has(id)) {
      this.expanded.delete(id);
      if (this.focusSeries === id) this.focusSeries = [...this.expanded].pop() || null;
    } else {
      this.expanded.add(id);
      this.focusSeries = id;
    }
    this.rerenderRow(id, { focus: 'title' });
    this.replaceRoute();
  }

  /** @param {string} sid @param {string} mid @param {string} [focusSel]  what takes the focus after (default: the map's own button) */
  select(sid, mid, focusSel) {
    // The open map's button closes it again; before, only opening another closed it (Phelim
    // Birch, 26 Nov 2026).
    const s = this.seriesById?.get(sid);
    const sel = s && !this.closedMaps.has(sid) ? this.selectedMember(s) : null;
    if (sel && (sel.of || sel.id) === mid) this.closedMaps.add(sid);
    else {
      this.closedMaps.delete(sid);
      this.selected.set(sid, mid);
    }
    this.focusSeries = sid;
    this.rerenderPanel(sid, focusSel || `[data-cn-select="${cssId(`${sid}|${mid}`)}"]`);
    this.replaceRoute();
  }

  /** @param {CatalogueRow} s @returns {{ members?: string[] } | null | undefined} */
  rowHit(s) {
    if (!this.here) return this.hitFor(s);
    const hit = coveringPoint({ series: [s], maps: this.data.maps }, null, this.here.lng, this.here.lat);
    return { members: hit.series[0]?.members || [] };
  }

  /** @param {string} id @param {{ focus?: 'title' | 'chips' }} [options] */
  rerenderRow(id, { focus } = {}) {
    const li = this.root?.querySelector(`[data-cn-series="${cssId(id)}"]`);
    const s = this.seriesById.get(id);
    if (!li || !s) return;
    const tmp = document.createElement('ul');
    tmp.innerHTML = MapsView.seriesRowHtml(this, s, this.rowHit(s));
    // The row's markup is one list item.
    const fresh = /** @type {HTMLElement} */ (tmp.firstElementChild);
    li.replaceWith(fresh);
    this.afterDraw(fresh);
    if (focus === 'title') /** @type {HTMLElement | null} */ (fresh.querySelector('[data-cn-expand]'))?.focus({ preventScroll: true });
    if (focus === 'chips') /** @type {HTMLElement | null} */ (fresh.querySelector('.cn-chips .cn-chip'))?.focus({ preventScroll: true });
  }

  /** @param {string} sid @param {string} [focusSel] */
  rerenderPanel(sid, focusSel) {
    const panel = this.root?.querySelector(`[data-cn-panel="${cssId(sid)}"]`);
    const s = this.seriesById.get(sid);
    if (!panel || !s) { this.rerenderRow(sid); return; }
    panel.innerHTML = MapsView.panelHtml(this, s);
    this.afterDraw(panel);
    // A list of selectors ("a, b"): the first that matches takes the focus, in the order given.
    const target = focusSel ? focusSel.split(', ').map((sel) => panel.querySelector(sel)).find(Boolean) : null;
    /** @type {HTMLElement | null | undefined} */ (target)?.focus({ preventScroll: true });
  }

  /** @param {HTMLElement} btn */
  toggleShelf(btn) {
    const id = /** @type {string} */ (btn.dataset['cnShelf']);
    const open = btn.getAttribute('aria-expanded') !== 'true';
    if (open) this.opened.add(id); else this.opened.delete(id);
    btn.setAttribute('aria-expanded', String(open));
    const body = /** @type {HTMLElement | null | undefined} */ (btn.closest('.cn-shelf')?.querySelector('.cn-shelf__body'));
    if (body) setHidden(body, !open);
    if (open && body) this.fitChips(body);
    this.saveStore();
  }

  /* ================================================================ contents */

  /**
   * The contents button, left of the search box, styled as its neighbours (History, Home). It opens
   * a panel from the right listing the sections of the open tab -- shelves and their subjects,
   * decades, or book categories -- and dims the rest of the pane.
   */
  ensureContentsButton() {
    const shell = document.querySelector('.catalogue-sticky-shell');
    if (!shell || document.getElementById('catalogueContents')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'catalogueContents';
    btn.className = 'btn btn--icon btn--sm cn-contents-btn';
    btn.title = 'Contents';
    btn.setAttribute('aria-label', 'Contents: jump to a section');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 12h16"/><path d="M4 6h16"/><path d="M4 18h16"/></svg>';
    btn.addEventListener('click', () => (this.contentsEl ? this.closeContents() : this.openContents()));
    // In a .catalogue-nav of its own, so the site's styles for History and Home apply to it too.
    const wrap = document.createElement('div');
    wrap.className = 'catalogue-nav cn-contents-nav';
    wrap.appendChild(btn);
    shell.insertBefore(wrap, shell.querySelector('.search-input'));
    shell.classList.add('cn-shell--contents');
    this.contentsBtn = btn;
  }

  /** Each section of the open tab: { id (an element's id), label, count, level, icon, colour }. */
  /** @returns {ContentsSection[]} */
  sections() {
    if (this.tab === 'elections') {
      return shelvesOf(this.visibleElections()).map(({ g, es }) => ({ id: `cn-shelf-e-${g.id}`, label: g.label, count: es.length, level: 1, icon: g.icon, colour: g.colour }));
    }
    if (this.tab === 'books') {
      const all = this.books?.books || [];
      const shown = this.query ? all.filter((b) => this.bookHits?.has(b.id)) : all;
      return (this.books?.categories || []).map((cat) => ({ cat, n: shown.filter((b) => b.category === cat.id).length })).filter((x) => x.n)
        .map(({ cat, n }) => ({ id: `cn-books-${cat.id}`, label: cat.name, count: n, level: 1, icon: BOOK_CATEGORY_ICONS[cat.id] || 'book-open' }));
    }
    if (this.here) return [];
    /** @type {ContentsSection[]} */
    const out = [];
    const shelves = this.visibleShelves();
    for (const { sh, subjects, count } of shelves) {
      const [look, col] = shelfLook(sh.id) || ['map', MAP_COLOURS.catalogueFallback];
      const ic = SHELF_ICON_IN[this.section]?.[sh.id] || look;
      out.push({ id: `cn-shelf-${sh.id}`, label: MapsView.shelfName(this.section, sh), count, level: 1, icon: ic, colour: col });
      // A category of the statistics (Census, Other) lists its series, each with its topics counted.
      if (sh.category) for (const s of subjects.flatMap((x) => x.series)) out.push({ id: `cn-row-${s.id}`, label: s.name, count: topicCount(s), level: 2, ...(STATISTICS_ICONS[s.id] ? { icon: STATISTICS_ICONS[s.id], colour: col } : {}) });
      if (!sh.flat && subjects.length > 1 && !FLAT_SECTIONS.has(this.section)) for (const { sub, series } of subjects) out.push({ id: `cn-subject-${sub.id}`, label: sub.name, count: series.length, level: 2 });
    }
    return out;
  }

  /** The section now at the top of the pane. */
  /** @param {ContentsSection[]} list */
  currentSection(list) {
    const s = this.scroller || this.findScroller();
    const top = (s ? s.getBoundingClientRect().top : 0) + (this.tabsEl?.getBoundingClientRect().bottom || 0) - (s ? s.getBoundingClientRect().top : 0) + 16;
    let current = null;
    for (const item of list) {
      const el = document.getElementById(item.id);
      if (!el || el.closest('[hidden]')) continue;
      if (el.getBoundingClientRect().top <= top) current = item.id;
    }
    return current || list[0]?.id;
  }

  openContents() {
    // The search row travels with the Tables tab; contents always mean the catalogue's.
    const catalogue = document.querySelector('.pane__content[data-tab-content="catalogue"]');
    if (catalogue?.classList.contains('pane-tab-content--hidden')) this.ui.showTab?.('catalogue');
    const pane = this.root?.closest('.pane') || document.querySelector('.pane--info');
    if (!pane) return;
    const list = this.sections();
    const current = this.currentSection(list);
    const tabName = this.tab === 'maps' ? (SECTIONS.find(([id]) => id === this.section)?.[2] || 'Maps') : ({ elections: 'Elections', books: 'Books' }[this.tab] || 'Maps');
    const el = document.createElement('div');
    el.className = 'cn-drawer';
    el.innerHTML = `<div class="cn-drawer__scrim" data-cn-drawer-close></div>
      <div class="cn-drawer__panel" role="dialog" aria-modal="true" aria-labelledby="cn-drawer-title">
        <div class="cn-drawer__head">
          <h2 class="cn-drawer__title" id="cn-drawer-title">${tabName}: contents</h2>
          <button type="button" class="cn-iconbtn" data-cn-drawer-close aria-label="Close contents">${icon('x')}</button>
        </div>
        ${list.length ? `<ul class="cn-toc">${list.map((it) => `<li class="cn-toc__item cn-toc__item--l${it.level}"><button type="button" class="cn-toc__link" data-cn-goto-section="${esc(it.id)}"${it.id === current ? ' aria-current="true"' : ''}${it.colour ? ` style="--shelf:${it.colour}"` : ''}>${it.icon ? `<span class="cn-toc__icon">${icon(it.icon)}</span>` : ''}<span class="cn-toc__label">${esc(it.label)}</span><span class="cn-count">${siteNumber(it.count)}</span></button></li>`).join('')}</ul>`
          : `<p class="cn-empty">${this.here ? 'Close “What’s here” to see the shelves.' : 'Nothing to list with these filters.'}</p>`}
      </div>`;
    document.body.appendChild(el);
    this.contentsEl = el;
    this.placeContents(pane);
    this.contentsBtn?.setAttribute('aria-expanded', 'true');
    el.addEventListener('click', (e) => {
      // A click in the drawer lands on an element of it.
      const go = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-cn-goto-section]'));
      if (go) { this.closeContents({ focus: false }); this.goToSection(/** @type {string} */ (go.dataset['cnGotoSection'])); return; }
      if (/** @type {Element} */ (e.target).closest('[data-cn-drawer-close]')) this.closeContents();
    });
    // Escape closes the panel wherever focus is: it moves into the panel a frame after opening,
    // and a key pressed before then would otherwise be lost.
    /** @type {((e: KeyboardEvent) => void) | undefined} */
    this.onContentsKey = (e) => { if (e.key === 'Escape' && this.contentsEl) { e.preventDefault(); this.closeContents(); } };
    document.addEventListener('keydown', this.onContentsKey, true);
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const focusables = [...el.querySelectorAll('button')];
      // Focus elsewhere (or on nothing) is not in the list: -1.
      const i = focusables.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
      if (e.shiftKey && i <= 0) { /** @type {HTMLButtonElement} */ (focusables[focusables.length - 1]).focus(); e.preventDefault(); } else if (!e.shiftKey && i === focusables.length - 1) { /** @type {HTMLButtonElement} */ (focusables[0]).focus(); e.preventDefault(); }
    });
    /** @type {(() => void) | undefined} */
    this.onContentsResize = () => this.placeContents(pane);
    window.addEventListener('resize', this.onContentsResize);
    requestAnimationFrame(() => {
      el.classList.add('cn-drawer--open');
      const target = /** @type {HTMLElement | null} */ (el.querySelector('[aria-current="true"]') || el.querySelector('.cn-toc__link') || el.querySelector('[data-cn-drawer-close]'));
      // Scroll only the list to the current section: scrollIntoView would also scroll the drawer
      // itself sideways to reach the panel while it is still sliding in, and the two movements
      // made the panel shake as it opened.
      const toc = el.querySelector('.cn-toc');
      if (target && toc?.contains(target)) {
        const top = target.getBoundingClientRect().top - toc.getBoundingClientRect().top;
        if (top < 0 || top + target.offsetHeight > toc.clientHeight) toc.scrollTop += top - (toc.clientHeight - target.offsetHeight) / 2;
      }
      target?.focus({ preventScroll: true });
    });
  }

  /** The panel covers the catalogue pane exactly, whatever the split between pane and map. */
  /** @param {Element} pane */
  placeContents(pane) {
    if (!this.contentsEl) return;
    const r = pane.getBoundingClientRect();
    Object.assign(this.contentsEl.style, { top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px` });
  }

  /** @param {{ focus?: boolean }} [options] */
  closeContents({ focus = true } = {}) {
    const el = this.contentsEl;
    if (!el) return;
    this.contentsEl = null;
    // Both were set when the drawer opened.
    window.removeEventListener('resize', /** @type {() => void} */ (this.onContentsResize));
    document.removeEventListener('keydown', /** @type {(e: KeyboardEvent) => void} */ (this.onContentsKey), true);
    this.contentsBtn?.setAttribute('aria-expanded', 'false');
    el.classList.remove('cn-drawer--open');
    const done = () => el.remove();
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) done(); else setTimeout(done, 200);
    if (focus) this.contentsBtn?.focus();
  }

  /** @param {string} id */
  goToSection(id) {
    const el = document.getElementById(id);
    if (!el) return;
    // A subject in a closed shelf: open the shelf first.
    const shelf = el.closest('.cn-shelf');
    const toggle = /** @type {HTMLElement | null | undefined} */ (shelf?.querySelector('[data-cn-shelf][aria-expanded="false"]'));
    if (toggle) this.toggleShelf(toggle);
    el.scrollIntoView({ block: 'start' });
    const focusTarget = /** @type {HTMLElement | null} */ (el.querySelector('[data-cn-shelf], .cn-subject__head, .category-section__title, .cn-category, [data-cn-expand]'));
    if (focusTarget) {
      if (!focusTarget.matches('button')) focusTarget.tabIndex = -1;
      focusTarget.focus({ preventScroll: true });
    }
  }

  /* ================================================================ actions on the map */

  /** @param {string} id */
  isLoaded(id) { try { return Boolean(this.ui?.onCheckMapLoaded?.(id, { single: this.data?.maps[id]?.kind === 'statistic' })); } catch { return false; } }
  /** @param {string} id */
  isVisible(id) { try { return this.ui?.onCheckMapVisible ? Boolean(this.ui.onCheckMapVisible(id)) : true; } catch { return true; } }
  /** @param {CatalogueRowElection} e */
  electionLoaded(e) { try { const { body, date } = electionLoadIdentity(e); return Boolean(this.ui?.onCheckElectionLoaded?.(body, date)); } catch { return false; } }

  /** @param {string} text */
  announce(text) {
    const el = document.getElementById('announcer') || document.querySelector('[aria-live="polite"]');
    if (el) { el.textContent = ''; setTimeout(() => { el.textContent = text; }, 30); }
  }

  /** @param {string} id @param {HTMLElement} [btn] */
  async toggleMap(id, btn) {
    if (!id) return;
    // A click while the map is still loading is remembered and acted on when the load is done,
    // so a quick second click takes the map back off rather than being lost.
    if (this.busy.has(id)) {
      if (this.pendingToggle.has(id)) this.pendingToggle.delete(id); else this.pendingToggle.add(id);
      return;
    }
    this.busy.add(id);
    btn?.setAttribute('aria-busy', 'true');
    try {
      if (this.isLoaded(id)) {
        await this.ui.onMapUnload?.(id);
      } else {
        // A statistic takes the place of the one on the map.
        await this.ui.onMapLoad?.(id, this.rec(id).kind === 'statistic' ? { replace: Cards.statisticsOnMap(this) } : undefined);
        Cards.drawn(this, id);
      }
    } catch {
      // The app has said what went wrong, with a Retry, and taken the layer back off; the
      // syncState below puts the button back to Add rather than leaving it on "On map".
      this.pendingToggle.delete(id);
    } finally {
      this.busy.delete(id);
      btn?.removeAttribute('aria-busy');
      this.syncState();
    }
    if (this.pendingToggle.delete(id)) await this.toggleMap(id, btn);
  }

  /** @param {string} id */
  async addParts(id) {
    for (const p of this.rec(id).parts || []) if (!this.isLoaded(p.id)) await this.ui.onMapLoad?.(p.id);
    this.syncState();
  }

  /** @param {string} id */
  toggleVisible(id) { this.ui.onMapToggle?.(id); setTimeout(() => this.syncState(), 60); }

  /** @param {string} key @param {HTMLElement} [btn] */
  async toggleElection(key, btn) {
    const e = this.electionByKey.get(key);
    if (!e || this.busy.has(key)) return;
    this.busy.add(key);
    btn?.setAttribute('aria-busy', 'true');
    try {
      // A grouped entry opens all its elections together (packages/map/src/election-groups.mjs).
      const { body, date } = electionLoadIdentity(e);
      if (this.electionLoaded(e)) await this.ui.onUnloadElection?.();
      else await this.ui.onLoadElection?.(body, date);
    } catch {
      // Reported by the app, with a Retry; the button goes back to Open below.
    } finally {
      this.busy.delete(key);
      btn?.removeAttribute('aria-busy');
      this.syncState();
    }
  }

  /**
   * A map's extent as [west, south, east, north]: the catalogue's, else its layer's (a part or
   * county map the catalogue lists without one); null when neither is known.
   * @param {string} id @returns {number[] | null}
   */
  boundsOf(id) {
    const own = this.rec(id).bounds;
    if (own) return own;
    const b = /** @type {unknown} */ (app()?.mapController?.resolveLayer?.(id)?.bounds);
    if (Array.isArray(b) && b.length === 2 && b.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) {
      const [[s, w], [n, e]] = /** @type {[[number, number], [number, number]]} */ (b);
      return [w, s, e, n];
    }
    return null;
  }

  /** @param {string} id */
  zoom(id) {
    const host = app();
    if (host) host.fitTarget = null;
    const controller = host?.mapController;
    // A 3D map on the map is framed by its layer, which tilts the view.
    if (controller?.is3dLayer?.(id)) { controller.fitToLayer?.(id); return; }
    const b = this.boundsOf(id);
    if (b) controller?.fitToBounds?.(b, { smooth: true });
  }
  /** What the strip shows for a statistic (ui-controller.js). @param {string} id */
  statisticCard(id) { return Cards.stripCard(this, id); }
  /** @param {HTMLElement} anchor @param {string} id @param {Cards.StripActions} strip */
  openStatisticMenu(anchor, id, strip) { return Cards.openStripMenu(this, anchor, id, strip); }
  /** @param {string} id @param {string} from */
  changeStatistic(id, from) { return Cards.changeStatistic(this, id, from); }
  /** @returns {string[]} the maps on the map */
  loadedIds() { return app()?.getLoadedLayerIds?.() || []; }
  /** @param {string} id */
  details(id) { this.ui.showCatalogueDetailView?.(id, true); }

  /** A map's own data file, or the file of the map it draws (`cloneOf`). @param {string} id @returns {string | null} */
  fileUrlOf(id) { return resolveMapDownloadUrl(this.full(id), (other) => this.full(other)); }

  /**
   * What a map can be downloaded as: its data files (FlatGeobuf, GeoJSON, the source's own files,
   * statistics), then, unless `images` is false, a picture of the current view.
   * @param {string} id @param {{ images?: boolean }} [options] @returns {MenuItem[]}
   */
  downloadsFor(id, { images = true } = {}) {
    const full = this.full(id);
    /** @type {MenuItem[]} */
    const out = [];
    if (!full) return out;
    if (this.fileUrlOf(id)) out.push({ label: 'FlatGeobuf (.fgb)', icon: 'download', onSelect: () => this.ui.onDownloadFgb?.(id) });
    // A map made of several layers with no file of its own (the electoral divisions: one layer per
    // province) offers each layer's own file, named by its part. It offered only a picture of the
    // view (Phelim Birch, 17 Dec 2026: "the ED download issue").
    else {
      const variants = /** @type {Array<string | { id?: string, label?: string }>} */ ((/** @type {{ variants?: unknown[] }} */ (full)).variants || []);
      for (const cid of compositeChildIds(full)) {
        if (!this.fileUrlOf(cid)) continue;
        const v = variants.find((x) => typeof x === 'object' && x?.id === cid);
        const part = (typeof v === 'object' && v?.label) || this.labelOf(cid);
        out.push({ label: `${part}: FlatGeobuf (.fgb)`, icon: 'download', onSelect: () => this.ui.onDownloadFgb?.(cid) });
      }
    }
    if (/** @type {{ geojson?: string } | undefined} */ (full.files)?.geojson) out.push({ label: 'Original GeoJSON', icon: 'download', href: namedDownload(/** @type {{ geojson: string }} */ (full.files).geojson, this.shortIdOf(id)).url, download: true });
    for (const d of this.ui.getSourceDownloads?.(full) || []) if (d?.file) out.push({ label: d.label || 'Source file', icon: 'download', href: d.file, download: true });
    // The publisher's own files of the data (reference-verdicts.json `download`): links, not sources.
    for (const d of this.mapAbout?.maps[id]?.downloads || []) if (d.url) out.push({ label: d.label || d.url, icon: 'link', href: d.url, external: true });
    // The statistics CSVs are on the data bucket (data/census/ is not in the Pages build).
    if (full.isDataEntry) for (const file of statisticCsvs(/** @type {{ csv?: string, parts?: { csv?: string }[] }} */ (full))) out.push({ label: 'Statistics (CSV)', icon: 'download', href: cdnUrl(file), download: true });
    // The map drawn as a Wikipedia-style locator map of the current view (packages/map/app/map-image-export.js):
    // any map with a vector data file of its own or in its members.
    if (images) out.push(...this.mapImagesFor(id));
    return out;
  }

  /** The map drawn as a picture of the current view, SVG or PNG: any map with a vector data file
   * of its own or in its members. @param {string} id @returns {MenuItem[]} */
  mapImagesFor(id) {
    const full = this.full(id);
    if (!full || !this.ui.onExportMapImage) return [];
    const vector = this.fileUrlOf(id) || compositeChildIds(full).some((cid) => this.fileUrlOf(cid));
    if (!vector) return [];
    const exportImage = /** @type {(mapId: string, format: string) => unknown} */ (this.ui.onExportMapImage);
    return [
      { label: 'Map image of this view (SVG)', icon: 'download', onSelect: () => exportImage(id, 'svg') },
      { label: 'Map image of this view (PNG)', icon: 'download', onSelect: () => exportImage(id, 'png') },
    ];
  }

  /**
   * The Details page's actions for a map (ui-controller.js showCatalogueDetailView): put it on the
   * map, zoom to it, download it (every format, the source's own files too), copy its link, cite
   * it, a picture of the current view, and, for contributors, Suggest an edit.
   * @param {string} id
   */
  detailActionsHtml(id) {
    const r = this.rec(id);
    const full = this.full(id);
    const name = this.labelOf(id);
    const sid = this.seriesOfMap?.get(id) || '';
    // The row's colour first, as the catalogue's own buttons use it: a map's own older colour showed
    // only on this Add/Remove button (Phelim Birch, 28 Nov 2026: "the old colours are still used for
    // the Remove from map button"). The map's own colour only for a map in no row.
    const col = this.seriesById?.get(sid)?.color || r.color || MAP_COLOURS.catalogueFallback;
    const btn = (/** @type {string} */ act, /** @type {string} */ ic, /** @type {string} */ text, menu = false) => `<button type="button" class="cn-btn" data-cn-act="${act}" data-map="${esc(id)}"${act === 'cite' ? ` data-series="${esc(sid)}"` : ''}${menu ? ' aria-haspopup="menu" aria-expanded="false"' : ''}>${icon(ic)}<span>${text}</span>${menu ? icon('chevron-down') : ''}</button>`;
    return `<div class="cn cn-detail-actions" data-cn-detail-actions="${esc(id)}" role="group" aria-label="${esc(name)}: actions"><div class="cn-actions">
      ${r.status === 'placeholder' ? '' : `<button type="button" class="cn-btn cn-btn--primary" data-cn-toggle="${esc(id)}" data-series="${esc(sid)}" aria-pressed="${this.isLoaded(id)}" style="--c:${col};--on:${inkOn(col)}">${icon('plus', 'cn-icon cn-when-off')}${icon('x', 'cn-icon cn-when-on')}<span class="cn-when-off">Add to map</span><span class="cn-when-on">Remove from map</span></button>`}
      ${this.boundsOf(id) ? btn('zoom', 'maximize', 'Zoom to') : ''}
      ${this.downloadsFor(id, { images: false }).length ? btn('downloads-data', 'download', 'Download', true) : ''}
      ${btn('copy-link', 'link', 'Copy link')}
      ${btn('cite', 'quote', 'Cite')}
      ${this.mapImagesFor(id).length ? btn('map-image', 'image', 'Map image', true) : ''}
      ${full && suggestEditOffered(this.auth) ? btn('edit', 'pencil', this.auth?.allowed ? 'Suggest an edit' : 'Suggest an edit (contributor sign-in)') : ''}
    </div></div>`;
  }

  /**
   * Wire the Details page's actions (detailActionsHtml). The strip is drawn afresh with the page,
   * so its listener goes with it.
   * @param {HTMLElement | null} strip
   */
  bindDetailActions(strip) {
    if (!strip) return;
    const sync = () => strip.querySelectorAll('[data-cn-toggle]').forEach((b) => b.setAttribute('aria-pressed', String(this.isLoaded(String(/** @type {HTMLElement} */ (b).dataset['cnToggle'])))));
    strip.addEventListener('click', async (e) => {
      const el = /** @type {DataTarget | null} */ (/** @type {Element} */ (e.target).closest('button'));
      // Suggest an edit's dialog opens inside the strip (for the catalogue's tokens): its buttons are its own.
      if (!el || el.closest('dialog')) return;
      e.preventDefault();
      if (el.dataset['cnToggle']) { await this.toggleMap(el.dataset['cnToggle'], el); sync(); return; }
      const id = /** @type {string} */ (el.dataset['map']);
      switch (el.dataset['cnAct']) {
        case 'downloads-data': void this.ensureMapAbout().then(() => openMenu(el, this.downloadsFor(id, { images: false }), { label: 'Download' })); break;
        case 'map-image': openMenu(el, this.mapImagesFor(id), { label: 'Map image' }); break;
        default: this.act(/** @type {string} */ (el.dataset['cnAct']), el);
      }
    });
    sync();
  }

  /** @param {string} text @param {string} what */
  async copyText(text, what) {
    try { await navigator.clipboard.writeText(text); this.announce(`${what} copied`); return true; } catch { window.prompt(`Copy the ${what.toLowerCase()}:`, text); return false; }
  }

  /** A map's ID in Phelim Birch's document, where it gives one: its short address and its files'
   * name (scripts/build/catalogue/short-links.mjs). @param {string} id */
  shortIdOf(id) { return this.rec(id).shortId; }

  /** A map's link opens its row at that map, whatever the pane showed when it was copied (a link
   * copied with the row closed said only cat=boundaries; Phelim Birch's review, 2026-10-11). */
  /** @param {string} id */
  shareUrl(id) {
    const short = this.shortIdOf(id);
    if (short) return `${location.origin}/maps/${short}`;
    const url = app()?.buildLayerShareUrl?.(id) || `${location.origin}/maps/#layers=${encodeURIComponent(id)}`;
    const route = this.resolveRoute(`map/${id}`);
    if (!route) return url;
    try {
      const u = new URL(url);
      const params = new URLSearchParams(u.hash.slice(1));
      params.set('cat', route);
      u.hash = params.toString();
      return u.toString();
    } catch {
      return url;
    }
  }

  /** @param {string} id @param {HTMLElement} [btn] */
  async copyLink(id, btn) {
    await this.copyText(this.shareUrl(id), 'Link');
    this.flash(btn, 'Link copied');
  }

  /**
   * Cite: a menu of citation styles (owner approval, 18 Dec 2026), each made from the map's own
   * fields (citation-styles.mjs) and copied when chosen. Plain is the line Cite copied before.
   * @param {string} id @param {CatalogueRow | undefined} s @param {HTMLElement} [btn]
   */
  cite(id, s, btn) {
    const r = this.rec(id);
    const local = s?.local?.find((x) => x.id === id);
    const m = s?.members.find((x) => x.id === id) || local;
    const year = yearOf(r.date);
    const who = this.creditOf(id) || 'Civgraph';
    const title = (s && statisticName(s, m)) || (s && (s.members.length > 1 || local) ? `${s.name}, ${m?.label || ''}` : (s?.name || r.name || id));
    this.citeMenu(btn, { who, title, year: year || undefined, kind: 'map layer', url: this.shareUrl(id), accessed: accessedOn(new Date()) }, () => this.flash(btn, 'Citation copied'));
  }

  /**
   * The citation styles as a menu under the button; choosing one copies it.
   * @param {HTMLElement | undefined} btn @param {import('../../../core/src/citation-styles.mjs').CitationFields} fields @param {() => void} done
   */
  citeMenu(btn, fields, done) {
    const list = citations(fields);
    const copy = async (/** @type {string} */ text) => { await this.copyText(text, 'Citation'); done(); };
    if (!btn) { if (list[0]) copy(list[0].text); return; }
    openMenu(btn, [{ heading: 'Copy a citation' }, ...list.map((c) => ({ label: c.label, icon: 'quote', onSelect: () => { copy(c.text); } }))], { label: 'Cite' });
  }

  /** @param {HTMLElement | undefined} btn @param {string} text */
  flash(btn, text) {
    const label = btn?.querySelector('span');
    if (!label) return;
    const before = label.textContent;
    label.textContent = text;
    setTimeout(() => { if (label.isConnected) label.textContent = before; }, 1600);
  }

  /** A row's own address: the catalogue opened at the row, nothing put on the map.
   * @param {CatalogueRow} s */
  rowShareUrl(s) {
    if (s.shortId && typeof location !== 'undefined') return `${location.origin}/maps/${s.shortId}`;
    const base = typeof location !== 'undefined' ? `${location.origin}${location.pathname.startsWith('/maps') ? location.pathname : '/maps/'}` : '/maps/';
    return `${base}#cat=${encodeURIComponent(`series/${s.id}`).replace(/%2F/g, '/')}`;
  }

  /** @param {string | undefined} sid @param {HTMLElement} [btn] */
  async copyRowLink(sid, btn) {
    const s = this.seriesById.get(/** @type {string} */ (sid));
    if (!s) return;
    await this.copyText(this.rowShareUrl(s), 'Link');
    this.flashTitle(btn, 'Link copied');
  }

  /** A row's citation: whom to credit, the row's name and years, and its address, in the style chosen
   * from the Cite menu (Plain is rowCitation's line).
   * @param {string | undefined} sid @param {HTMLElement} [btn] */
  citeRow(sid, btn) {
    const s = this.seriesById.get(/** @type {string} */ (sid));
    if (!s) return;
    const years = span(s.years, s.present);
    this.citeMenu(btn, { who: rowCreditLine(s) || 'Civgraph', title: s.name, year: years || undefined, kind: 'map series', url: this.rowShareUrl(s), accessed: accessedOn(new Date()) }, () => this.flashTitle(btn, 'Citation copied'));
  }

  /** An icon button says what it did in its tooltip and to screen readers (it has no text to swap).
   * @param {HTMLElement | undefined} btn @param {string} text */
  flashTitle(btn, text) {
    if (!btn) return;
    const before = btn.title;
    btn.title = text;
    setTimeout(() => { if (btn.isConnected) btn.title = before; }, 1600);
  }

  /** Compare two maps of a row: choose the first, then the one to fade it into.
   * @param {HTMLElement} anchor @param {string | undefined} sid */
  openRowCompare(anchor, sid) {
    const s = this.seriesById.get(/** @type {string} */ (sid));
    if (!s) return;
    const all = comparable(s, (id) => this.rec(id));
    if (all.length < 2) return;
    /** @param {CatalogueRowMember} m */
    const name = (m) => (m.of ? `${m.label} (${s.members.find((x) => x.id === m.of)?.label || ''})` : m.label);
    openMenu(anchor, [{ heading: 'Compare: choose the first' }, ...all.map((a) => ({
      label: name(a),
      icon: 'columns',
      onSelect: () => openMenu(anchor, [{ heading: `Compare ${name(a)} with` }, ...all.filter((b) => b.id !== a.id).map((b) => ({ label: name(b), icon: 'columns', onSelect: () => this.startCompare(a.id, b.id) }))], { label: `Compare ${name(a)} with` }),
    }))], { label: `Compare two editions of ${s.name}` });
  }

  /* ================================================================ compare */

  /** A map's name as the legend, the loaded-layers panel and messages give it: its row and
   * edition as the catalogue shows them ("Counties, 1922"; "Townlands" for a row of one map), or ''
   * for a map in no row. @param {string} id */
  mapLabel(id) {
    // A map in no series looks up undefined, which names no series (row-model.mjs mapTitle).
    return mapTitle(this.seriesById?.get(/** @type {string} */ (this.seriesOfMap?.get(id))), id);
  }

  /**
   * The names a map's Details page gives it, as /maps shows them (ui-controller.js
   * showCatalogueDetailView): its name (mapLabel), the headings its row sits under, its colour, and
   * its parts' names. Null for a map in no row, or before the catalogue has loaded: the page then
   * keeps the map's own record. Phelim Birch's review, owner-approved 20 Nov 2026: the Details page
   * had the old layer list's names.
   * @param {string} id
   * @returns {{ title: string, date: string, trail: string[], colour: string, partLabel: (partId: string) => string } | null}
   */
  detailNames(id) {
    const s = this.seriesById?.get(/** @type {string} */ (this.seriesOfMap?.get(id)));
    if (!s) return null;
    const section = sectionOfKind(s.kind);
    const shelf = this.categoryOf(s) || this.shelfById?.get(s.shelf);
    const r = this.rec(id);
    // The row's one main map stands for the row, also under a name of its own ("Municipal Districts, 2019 (current)").
    const main = s.members.filter((m) => !m.of);
    return {
      title: mapTitle(s, id),
      // The date the row shows for it, so a date derived from its name or its row is on the page too.
      date: r.date ? mapDate(r) : '',
      trail: catalogueTrail({
        section: /** @type {string} */ (SECTIONS.find(([sid]) => sid === section)?.[2] || ''),
        flatSection: FLAT_SECTIONS.has(section),
        shelf: shelf && { name: MapsView.shelfName(section, shelf), flat: shelf.flat },
        subject: this.subjectById?.get(s.subject),
        row: { name: s.name, maps: rowMapCount(s), title: main.length === 1 && main[0]?.id === id ? s.name : mapTitle(s, id) },
      }),
      // The row's colour, as the catalogue draws every map in the row: a map's own older colour
      // (Administrative Counties 1921 and 1927 kept their purple) showed only here (Phelim Birch, 27 Nov 2026).
      colour: s.color || r.color || '',
      partLabel: (partId) => partLabel(r, partId),
    };
  }

  /** @param {string} id */
  labelOf(id) {
    // A map in no row finds no row.
    const s = this.seriesById.get(/** @type {string} */ (this.seriesOfMap.get(id)));
    const m = s?.members.find((x) => x.id === id);
    const local = s?.local?.find((x) => x.id === id);
    // A member or council map found is the row's.
    if (local) return `${/** @type {CatalogueRow} */ (s).name}: ${local.label}`;
    const statistic = s && statisticName(s, m);
    if (statistic) return statistic;
    return m ? (/** @type {CatalogueRow} */ (s).members.length > 1 ? m.label : /** @type {CatalogueRow} */ (s).name) : (this.rec(id).name || id);
  }

  /** @param {string} a @param {string} b */
  async startCompare(a, b) {
    // The second map is loaded last, so it draws on top; the slider fades it in over the first.
    if (!this.isLoaded(a)) await this.ui.onMapLoad?.(a);
    if (this.isLoaded(b)) await this.ui.onMapUnload?.(b);
    await this.ui.onMapLoad?.(b);
    this.compareLoaded(a, b, true);
    this.syncState();
  }

  /** Fade between two maps that are on the map, the second over the first. @param {string} a @param {string} b @param {boolean} [focus] */
  compareLoaded(a, b, focus = false) {
    this.releaseCompare();
    // Two shaded maps half faded mix their colours: the second starts in full, and the slider goes back to the first.
    const value = this.rec(b).kind === 'statistic' ? 100 : 50;
    this.compare = { a, b, value, focus };
    this.setFade(value);
    app()?.updateMapLegend?.();
  }

  /** A map's name beside another's: its own within a row, the row's too across rows. @param {string} id @param {string} other */
  compareLabel(id, other) {
    return this.seriesOfMap.get(id) === this.seriesOfMap.get(other) ? this.labelOf(id) : this.mapLabel(id) || this.labelOf(id);
  }

  /**
   * What the strip under the map needs for its compare controls (views/compare-controls.mjs), or null.
   * @returns {import('../views/compare-controls.mjs').Comparison | null}
   */
  comparison() {
    const pair = this.compare;
    if (!pair) return null;
    const { a, b, value, focus } = pair;
    const [aLabel, bLabel] = [this.compareLabel(a, b), this.compareLabel(b, a)];
    const [aShort, bShort] = Cards.shortPair(this, a, b) || [aLabel, bLabel];
    return { a, b, aLabel, bLabel, aShort, bShort, value, focus, fade: (to) => this.setFade(to), end: () => this.endCompare() };
  }

  /** @param {number} value 0 for the first map alone, 100 for the second in full */
  setFade(value) {
    if (!this.compare) return;
    const { a, b } = this.compare;
    const flipped = (this.compare.value >= 50) !== (value >= 50);
    this.compare.value = value;
    // A narrow strip keys the map in front.
    if (flipped) app()?.updateMapLegend?.();
    const mc = app()?.mapController;
    // Only the map in front names its areas: two sets of names overlap. Under a shaded map in full
    // the other is not drawn, so the colours are the key's; under boundaries it stays faintly.
    const under = this.rec(b).kind === 'statistic' ? 0 : 0.15;
    mc?.setCompared?.(a, value >= 100 ? under : 1, value >= 50);
    mc?.setCompared?.(b, value / 100, value < 50);
  }

  /** Put back the two maps of a comparison as they were. */
  releaseCompare() {
    const mc = app()?.mapController;
    const pair = this.compare;
    // Over before the map changes: a change runs syncState, which ends a comparison missing a map.
    this.compare = null;
    for (const id of pair ? [pair.a, pair.b] : []) mc?.setCompared?.(id, 1, false);
  }

  endCompare() {
    this.releaseCompare();
    app()?.updateMapLegend?.();
  }

  /* ================================================================ what's here */

  ensurePlaces() {
    if (this.placesReady || this.placesPromise) return this.placesPromise;
    /** @type {Promise<void> | undefined} */
    // Asked again after a network error, a 5xx or a 429; a failure after that leaves "What's here"
    // without its places for the visit (placesReady is a latch), never waiting on them.
    this.placesPromise = fetchWithRetry(() => fetch(CATALOGUE_PLACES_URL)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`places: ${r.status}`)))).then((/** @type {import('./search.js').PlacesDoc} */ doc) => {
      this.search.setPlaces(doc);
      this.placesReady = true;
      if (this.here && this.drawn) this.refreshResults();
    }).catch(() => { this.placesReady = true; });
    return this.placesPromise;
  }

  hereResult() {
    // Asked for only while a point is chosen.
    const { lng, lat } = /** @type {LngLat} */ (this.here);
    const hit = coveringPoint(this.data, this.placesReady ? this.search.places : null, lng, lat);
    // The rows found and shown (filter drops a row not found).
    const series = /** @type {Array<{ s: CatalogueRow, members: string[] }>} */ (hit.series.map((h) => ({ s: this.seriesById.get(h.id), members: h.members })).filter((x) => x.s && this.seriesShown(x.s)));
    // Named features whose box holds the point, smallest first: the most local place leads, and
    // whole regions and seas sink. Grid squares and codes ("H 86 62") are not places.
    /** @param {string} name */
    const codeLike = (name) => (name.match(/\d/g) || []).length > name.length * 0.3;
    /** @param {number[]} b */
    const area = (b) => (/** @type {number} */ (b[2]) - /** @type {number} */ (b[0])) * (/** @type {number} */ (b[3]) - /** @type {number} */ (b[1]));
    const seen = new Set();
    /** @type {Array<{ name: string, map: string, seriesId: string | undefined, mapName: string | undefined }>} */
    const places = [];
    for (const n of hit.named.filter((x) => !codeLike(x.name)).sort((a, b) => area(a.bbox) - area(b.bbox))) {
      const k = normalise(n.name);
      if (seen.has(k)) continue;
      seen.add(k);
      places.push({ name: n.name, map: n.map, seriesId: this.seriesOfMap.get(n.map), mapName: this.rec(n.map).name });
    }
    return { series, places };
  }

  startPick() {
    const map = app()?.mapController?.map;
    if (!map) { this.announce('The map is not ready yet'); return; }
    this.ensurePlaces();
    this.picking = true;
    setHidden(this.pickEl, false);
    this.pickEl.innerHTML = `${icon('crosshair')}<span>Click a point on the map to list the maps that cover it</span><button type="button" class="cn-btn" data-cn-act="cancel-pick">Cancel</button>`;
    const canvas = map.getCanvas?.();
    if (canvas) canvas.style.cursor = 'crosshair';
    /** @type {((ev: { lngLat: { lng: number, lat: number } }) => void) | null | undefined} */
    this.pickHandler = (ev) => {
      const { lng, lat } = ev.lngLat;
      this.stopPick();
      this.go(`here/${lng.toFixed(5)}/${lat.toFixed(5)}`);
    };
    map.once('click', this.pickHandler);
  }

  stopPick() {
    const map = app()?.mapController?.map;
    if (map && this.pickHandler) map.off('click', this.pickHandler);
    const canvas = map?.getCanvas?.();
    if (canvas) canvas.style.cursor = '';
    this.pickHandler = null;
    this.picking = false;
    setHidden(this.pickEl, true);
    this.pickEl.innerHTML = '';
  }

  /* ================================================================ state from the map */

  /** Reflect what is on the map: called after every load, unload and visibility change. */
  syncState() {
    if (!this.root || !this.data) return;
    // A comparison ends when a map in it leaves the map.
    if (this.compare && !this.busy.size && [this.compare.a, this.compare.b].some((id) => !this.isLoaded(id))) this.endCompare();
    Cards.syncCards(this);
    // A chip keeps its row's colour on and off the map: maps take their colours by load order,
    // which the loaded-layers panel shows (Phelim Birch, 20 Nov 2026).
    /** @type {NodeListOf<DataTarget>} */ (this.root.querySelectorAll('[data-cn-toggle]')).forEach((btn) => {
      const on = String(this.isLoaded(/** @type {string} */ (btn.dataset['cnToggle'])));
      if (btn.getAttribute('aria-pressed') !== on) btn.setAttribute('aria-pressed', on);
    });
    /** @type {NodeListOf<DataTarget>} */ (this.root.querySelectorAll('[data-cn-visibility]')).forEach((btn) => {
      const id = /** @type {string} */ (btn.dataset['cnVisibility']);
      const on = this.isLoaded(id);
      setHidden(btn, !on);
      if (on) {
        const vis = this.isVisible(id);
        const html = `${icon(vis ? 'eye-off' : 'eye')}<span>${vis ? 'Hide' : 'Show'}</span>`;
        if (btn.innerHTML !== html) btn.innerHTML = html;
      }
    });
    /** @type {NodeListOf<DataTarget>} */ (this.root.querySelectorAll('[data-cn-series]')).forEach((li) => {
      const s = this.seriesById.get(/** @type {string} */ (li.dataset['cnSeries']));
      li.classList.toggle('cn-row--on', Boolean(s && this.seriesOnMap(s)));
    });
    /** @type {NodeListOf<DataTarget>} */ (this.root.querySelectorAll('[data-cn-election-toggle]')).forEach((btn) => {
      const e = this.electionByKey.get(/** @type {string} */ (btn.dataset['cnElectionToggle']));
      const on = String(Boolean(e && this.electionLoaded(e)));
      if (btn.getAttribute('aria-pressed') !== on) btn.setAttribute('aria-pressed', on);
      btn.closest('.cn-erow')?.classList.toggle('cn-erow--on', on === 'true');
    });
    const n = app()?.getLoadedLayerIds?.()?.length ?? 0;
    this.root.querySelectorAll('[data-cn-onmap-count]').forEach((el) => { el.textContent = String(n); });
  }
}

/** The search box held the language phrase: say what it did, in place of the results. */
function langNoticeHtml() {
  return '<p class="cn-summary cn-summary--count" role="status" data-cn-lang-notice>Language options are now shown.</p>';
}
