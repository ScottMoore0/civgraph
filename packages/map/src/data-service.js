import { debugLog } from './debug-log.js';
import { compositeChildIds, partParentId } from './map-relations.mjs';
import { licenceFor } from './census-overlay.mjs';
import { SHORT_MONTHS } from '../../core/src/date-format.mjs';
import { MONTH_NAMES } from '../../core/src/format.js';
import { statisticFile } from '../../core/src/statistic-files.mjs';
import { fetchCatalogue } from './api-client.mjs';

/** @typedef {import('../../types/index.js').MapEntry} MapEntry */
/** @typedef {import('../../types/index.js').MapCatalogue} MapCatalogue */
/** @typedef {import('../../types/index.js').CatalogueSeries} CatalogueSeries */
/** @typedef {import('../../types/index.js').CatalogueClass} CatalogueClass */
/** @typedef {import('../../types/index.js').CatalogueCategory} CatalogueCategory */
/** @typedef {import('./census-overlay.mjs').CensusEntry} CensusEntry */
/** @typedef {import('./globals.d.ts').FuseIndex<MapEntry>} MapFuseIndex */

/**
 * A census statistic of data/database/data-entries.json as the catalogue lists it: a statistic
 * (CensusEntry) with the catalogue fields every entry carries.
 * @typedef {CensusEntry & {
 *   name: string,
 *   slug: string,
 *   category: string,
 *   provider?: string | string[],
 *   references?: unknown[],
 *   hidden?: boolean,
 *   [key: string]: unknown
 * }} CatalogueDataEntry
 */

/**
 * A census statistic as getMapById answers it (dataEntryAsMap): flagged, with a publisher and references.
 * @typedef {CatalogueDataEntry & { isDataEntry: true, provider: string[], references: unknown[] }} DataEntryMap
 */

/** Anything getMapById answers: a map of the catalogue (a variant merged with its parent included) or a statistic. @typedef {MapEntry | DataEntryMap} CatalogueMap */

/**
 * One variant (part) of a grouped map, the fields read here.
 * @typedef {{
 *   id: string,
 *   label?: string,
 *   files?: { fgb?: string, [key: string]: unknown },
 *   sourceFile?: string,
 *   downloads?: MapEntry['downloads'],
 *   style?: { [key: string]: unknown },
 *   labelProperty?: string | null,
 *   priorityProperty?: unknown,
 *   [key: string]: unknown
 * }} MapVariant
 */

/**
 * The catalogue document loadCatalogue answers (data/database/maps.json), with the statistics
 * init joins in from data-entries.json. (The ?catalogue=v2 preview of a reorganised document,
 * data/database/maps-v2.json, was retired on 28 Nov 2026: the rebuilt catalogue replaced it.)
 * @typedef {MapCatalogue & { dataEntries?: CatalogueDataEntry[] }} CatalogueDocument
 */

/**
 * A book of data/database/books.json, the fields read here.
 * @typedef {{
 *   id: string,
 *   title?: string,
 *   authors?: string[],
 *   keywords?: string[],
 *   category?: string,
 *   relatedMaps?: string[],
 *   date?: string,
 *   dateDisplay?: string,
 *   archiveUrl?: string,
 *   file?: string,
 *   markdownFile?: string,
 *   transcriptionNotice?: string,
 *   [key: string]: unknown
 * }} Book
 */

/** data/database/books.json. @typedef {{ categories: Array<{ id: string, name?: string, [key: string]: unknown }>, books: Book[], [key: string]: unknown }} BooksDocument */

/** data/database/geographies.json. @typedef {{ geographyTypes: Array<{ id: string, [key: string]: unknown }>, hierarchies: Record<string, unknown>, [key: string]: unknown }} GeographiesDocument */

/** Where a loadable map sits in the catalogue (buildMapClassIndex). @typedef {{ classId: string, className: string, scope: string | null, parentId?: string }} MapClassInfo */

/** A map of a series with its class and date (getMapsInChain). @typedef {{ map: CatalogueMap, classId: string, timestamp: number | null }} ChainMap */

/**
 * A census statistic as the catalogue and the map read a map: flagged, credited to its
 * publisher, and with its source and licence as a reference, so its Details page cites it.
 * @param {CatalogueDataEntry} entry
 * @returns {DataEntryMap}
 */
function dataEntryAsMap(entry) {
  const source = entry.source || {};
  const licence = licenceFor(entry);
  const references = source.title || source.url
    ? [{ label: source.title || source.url, url: source.url || null, note: licence ? `Licence: ${licence.name}` : null }]
    : [];
  return {
    ...entry,
    isDataEntry: true,
    provider: entry.provider ? [entry.provider].flat() : [],
    references: entry.references || references
  };
}

/**
 * NI Boundaries - Data Service
 * Handles loading and querying the maps/books database
 */

class DataService {
  constructor() {
    /** @type {CatalogueDocument | null} */
    this.maps = null;
    /** The map each part is listed under in the catalogue (setPartHolders). @type {Map<string, string> | null} */
    this.partHolders = null;
    /** @type {BooksDocument | null} */
    this.books = null;
    /** @type {GeographiesDocument | null} */
    this.geographies = null;
    /** The files of statistics asked for, and their fetches (ensureStatistics). @type {Map<string, Promise<void>>} */
    this.statisticFiles = new Map();
    this.baseUrl = '';
    /** @type {MapFuseIndex | null} */
    this.fuse = null;
    /** @type {Map<string, MapClassInfo>} */
    this.mapClassIndex = new Map();
    /** The column of each parallel timeline last on the map (noteTimelineColumns). @type {Map<string, number>} */
    this.timelineColumns = new Map();
  }

  /**
   * Initialize the data service by loading all database files
   */
  /**
   * The catalogue now lives in D1 and is served by functions/_api/catalogue.
   * The endpoint returns exactly the document this file previously loaded from
   * data/database/maps.json, so nothing downstream changes -- in particular the
   * 68 synchronous call sites that read the catalogue out of memory afterwards.
   *
   * Since data design phase 3 the endpoint reads the records database (D1
   * civgraph-records), loaded by the publish from data/database/maps.json, and
   * /data/database/maps.json is answered by a Function from the same rows. The
   * fallback is kept: the Function caches a last good copy, so it can still
   * answer while /_api/catalogue cannot.
   * @returns {Promise<CatalogueDocument>}
   */
  async loadCatalogue() {
    try {
      const response = await fetchCatalogue();
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      // The v1 contract (CatalogueDocumentAnswer) lists only the fields every client needs; the
      // document is the whole maps.json, classes and c1s with it.
      const doc = /** @type {CatalogueDocument | null} */ (/** @type {unknown} */ (await response.json()));
      if (!Array.isArray(doc?.maps) || !doc.maps.length) throw new Error('empty catalogue');
      return doc;
    } catch (error) {
      console.warn('[DataService] /_api/catalogue unavailable, falling back to the static catalogue', error);
      return /** @type {Promise<CatalogueDocument>} */ (this.loadJson('data/database/maps.json'));
    }
  }

  /**
   * @param {{ loadBooks?: boolean, loadGeographies?: boolean } | null} [options]
   * @returns {Promise<this>}
   */
  async init(options = {}) {
    const {
      loadBooks = true,
      loadGeographies = true
    } = options || {};
    // A statistic's entry is fetched when it is first asked for: ensureStatistics.
    const [mapsData, booksData, geographiesData] = await Promise.all([
      this.loadCatalogue(),
      /** @type {Promise<BooksDocument | null>} */ (loadBooks ? this.loadJson('data/database/books.json') : Promise.resolve(null)),
      /** @type {Promise<GeographiesDocument | null>} */ (loadGeographies ? this.loadJson('data/database/geographies.json') : Promise.resolve(null))
    ]);

    this.maps = mapsData;
    this.books = booksData || this.books || { categories: [], books: [] };
    this.geographies = geographiesData || this.geographies || { geographyTypes: [], hierarchies: {} };
    this.buildMapClassIndex();

    // Initialize Fuse.js for fuzzy search
    this.initFuseSearch();

    debugLog(`[DataService] Loaded ${this.maps.maps.length} maps, ${this.books.books.length} books`);
    return this;
  }

  /** Whether an id the maps do not have could be a statistic's whose file is not fetched yet. @param {string | null | undefined} id @returns {id is string} */
  mayBeStatistic(id) {
    return Boolean(id && !id.startsWith('election-') && !this.getMapById(id) && !this.statisticFiles.has(statisticFile(id)));
  }

  /**
   * Fetch the entries of any of these ids that may be statistics: a file of a few dozen entries
   * each, or the whole list if that file cannot be read. A failed fetch is tried again at the next
   * call; the id then reads as unknown meanwhile.
   * @param {...(string | null | undefined)} ids
   * @returns {Promise<void>}
   */
  async ensureStatistics(...ids) {
    for (const id of ids) {
      if (!this.mayBeStatistic(id)) continue;
      const file = statisticFile(id);
      this.statisticFiles.set(file, this.loadJson(file).catch(() => this.loadJson('data/database/data-entries.json')).then((doc) => {
        const maps = /** @type {CatalogueDocument} */ (this.maps);
        const held = maps.dataEntries || [];
        const known = new Set(held.map((e) => e.id));
        maps.dataEntries = [...held, .../** @type {{ dataEntries: CatalogueDataEntry[] }} */ (doc).dataEntries.filter((e) => !known.has(e.id))];
      }).catch((error) => {
        this.statisticFiles.delete(file);
        console.warn('[DataService] The statistics could not be loaded', error);
      }));
    }
    await Promise.all(ids.map((id) => id && this.statisticFiles.get(statisticFile(id))));
  }

  /** @returns {Promise<BooksDocument>} */
  async ensureBooksLoaded() {
    if (this.books?.books?.length) return this.books;
    this.books = /** @type {BooksDocument} */ (await this.loadJson('data/database/books.json'));
    return this.books;
  }

  /** @returns {Promise<GeographiesDocument>} */
  async ensureGeographiesLoaded() {
    if (this.geographies?.geographyTypes?.length || Object.keys(this.geographies?.hierarchies || {}).length) {
      // Either test passing means the document is loaded.
      return /** @type {GeographiesDocument} */ (this.geographies);
    }
    this.geographies = /** @type {GeographiesDocument} */ (await this.loadJson('data/database/geographies.json'));
    return this.geographies;
  }

  /**
   * Initialize Fuse.js search index
   */
  initFuseSearch() {
    if (typeof Fuse !== 'undefined' && this.maps?.maps) {
      this.fuse = new Fuse(this.getAllMaps(), {
        keys: [
          { name: 'name', weight: 2 },
          { name: 'keywords', weight: 1.5 },
          { name: 'provider', weight: 1 },
          { name: 'category', weight: 0.5 }
        ],
        threshold: 0.4,
        includeScore: true,
        ignoreLocation: true
      });
      debugLog('[DataService] Fuse.js search initialized');
    }
  }

  /**
   * Load and parse a JSON file
   * @param {string} url
   * @returns {Promise<unknown>}
   */
  async loadJson(url) {
    // cache:'no-cache' forces revalidation (ETag/If-Modified-Since) on every
    // load. The CDN serves these JSONs with stale-while-revalidate=86400, so
    // without this flag a browser can hold a stale copy for up to 24 h after
    // a deploy — which silently hides newly added catalogue entries.
    const response = await fetch(this.baseUrl + url, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`Failed to load ${url}: ${response.status}`);
    }
    return response.json();
  }

  // ============================================
  // Map Queries
  // ============================================

  /**
   * Get all maps (excluding hidden ones)
   * @returns {MapEntry[]}
   */
  getAllMaps() {
    const maps = this.maps?.maps || [];
    return maps.filter(m => !m.hidden);
  }

  /**
   * The map each part (and county map) is listed under in the catalogue, which detailPageId
   * prefers to the map that names it a part in maps.json (a county townland map is a part of the
   * 1844 map but listed under Townlands). Set by the catalogue when its data arrives.
   * @param {Map<string, string>} holders  part id -> map id
   */
  setPartHolders(holders) {
    this.partHolders = holders;
  }

  /**
   * The id whose page a map's Details opens: its own, or, for a part of a map, that map's (parts
   * have no page of their own: Phelim Birch's review, owner-approved 20 Nov 2026). The map is the
   * one the catalogue lists the part under, else the one naming it a part (map-relations.mjs
   * partParentId).
   * @param {string} id
   * @returns {string}
   */
  detailPageId(id) {
    const parent = this.partHolders?.get(id) || partParentId(this.maps?.maps || [], id);
    return parent && parent !== id && this.getMapById(parent) ? parent : id;
  }

  /** A statistic as a map, if its entry has been fetched (ensureStatistics). @param {string | null | undefined} id @returns {CatalogueMap | undefined} */
  getStatistic(id) {
    const entry = this.maps?.dataEntries?.find((e) => e.id === id);
    return entry && dataEntryAsMap(entry);
  }

  /**
   * Get a map by ID
   * Also searches within variants - if a variant is found, returns it merged with parent properties
   * @param {string | null | undefined} id
   * @returns {CatalogueMap | undefined}
   */
  getMapById(id) {
    const maps = this.maps?.maps || [];

    // First check all top-level maps, including hidden child maps.
    const directMatch = maps.find(m => m.id === id);
    if (directMatch) return directMatch;

    // Data entries — joined-CSV catalogue items that load a geography
    // and recolour by a numeric value. Returned with a synthetic
    // type marker so callers can branch.
    const statistic = this.getStatistic(id);
    if (statistic) return statistic;

    // Search within group variants and merge parent properties.
    for (const map of maps) {
      if (map.variants) {
        const variant = /** @type {MapVariant[]} */ (map.variants).find(v => v.id === id);
        if (variant) {
          // Merge variant with parent map properties. Clear group-only fields
          // so the variant loads as a standalone map (otherwise the merged
          // object still has the parent's members/isGroup and loadMap
          // re-enters the group branch).
          return {
            ...map,
            ...variant,
            parentId: map.id,
            // A part with a file of its own downloads that file, not its parent's whole-map
            // download (Phelim Birch, 2026-10-11: a county townland map gave the all-island file).
            downloads: variant.downloads || (variant.files?.fgb || variant.sourceFile ? undefined : map.downloads),
            style: variant.style || map.style,
            labelProperty: variant.labelProperty || map.labelProperty,
            priorityProperty: variant.priorityProperty || map['priorityProperty'],
            name: variant.label || variant.id,
            variants: undefined,
            members: undefined,
            isGroup: false
          };
        }
      }

      if (compositeChildIds(map).includes(/** @type {string} */ (id))) {
        const member = maps.find(m => m.id === id);
        if (member) return member;
      }
    }
    return undefined;
  }

  /**
   * Build a lookup from loadable map IDs to the catalogue card/section they
   * appear under. This lets UI surfaces disambiguate date-derived titles such
   * as "1972" without hard-coding individual map IDs.
   */
  buildMapClassIndex() {
    this.mapClassIndex = new Map();
    const maps = this.maps?.maps || [];
    const classes = this.maps?.classes || [];

    for (const cls of classes) {
      for (const mapId of cls.maps || []) {
        if (!this.mapClassIndex.has(mapId)) {
          this.mapClassIndex.set(mapId, {
            classId: cls.id,
            className: cls.name,
            scope: cls.scope || null
          });
        }
      }
    }

    for (const map of maps) {
      for (const variant of /** @type {MapVariant[]} */ (map.variants || [])) {
        if (variant?.id && !this.mapClassIndex.has(variant.id)) {
          this.mapClassIndex.set(variant.id, {
            classId: map.id,
            className: map.name || /** @type {string | undefined} */ (map['title']) || map.id,
            scope: /** @type {string | undefined} */ (map['scope']) || null,
            parentId: map.id
          });
        }
      }
    }
  }

  /**
   * @param {string | null | undefined} id
   * @returns {MapClassInfo | null}
   */
  getMapClassInfo(id) {
    if (!id) return null;
    return this.mapClassIndex?.get(id) || null;
  }

  /**
   * @param {CatalogueMap | string | null | undefined} mapOrId
   * @returns {string}
   */
  getMapDisplayTitle(mapOrId) {
    const map = typeof mapOrId === 'string' ? this.getMapById(mapOrId) : mapOrId;
    if (!map) return typeof mapOrId === 'string' ? mapOrId : '';
    const name = String(map.name || map['title'] || map['label'] || map.id || '').trim();
    if (!name) return '';

    const classInfo = this.getMapClassInfo(map.id) || (map.parentId ? this.getMapClassInfo(/** @type {string} */ (map.parentId)) : null);
    const parentTitle = String(classInfo?.className || map['parentName'] || '').trim();
    const derivedName = this.getDerivedMapNamePart(map, name, parentTitle);
    if (!parentTitle || !derivedName) return name;
    return `${parentTitle} - ${derivedName}`;
  }

  /**
   * @param {CatalogueMap | null | undefined} map
   * @param {unknown} [name]
   * @param {unknown} [parentTitle]
   * @returns {string}
   */
  getDerivedMapNamePart(map, name = map?.name || map?.['title'] || '', parentTitle = '') {
    const text = String(name || '').trim();
    if (!text) return '';

    const parent = String(parentTitle || '').trim();
    if (parent) {
      const parentPattern = this.escapeRegExp(parent).replace(/\\ /g, '\\s+');
      const parentDateMatch = text.match(new RegExp(`^${parentPattern}\\s+(.+)$`, 'i'));
      if (parentDateMatch && this.isDerivedMapName(map, parentDateMatch[1])) {
        return /** @type {string} */ (parentDateMatch[1]).trim();
      }
    }

    return this.isDerivedMapName(map, text) ? text : '';
  }

  /**
   * @param {CatalogueMap | null | undefined} map
   * @param {unknown} [name]
   * @returns {boolean}
   */
  isDerivedMapName(map, name = map?.name || map?.['title'] || '') {
    const text = String(name || '').trim();
    if (!text) return false;
    if (/^\d{4}$/.test(text)) return true;
    if (/^\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}(?:\s*\([^)]*\))?$/.test(text)) return true;
    if (/^[A-Za-z]{3,9}\s+\d{4}$/.test(text)) return true;

    const formattedDate = this.formatPlainMapDate(map?.date);
    const year = this.getPlainMapYear(map?.date);
    const normalText = this.normaliseDisplayText(text);
    for (const candidate of [formattedDate, year]) {
      const normalCandidate = this.normaliseDisplayText(candidate);
      if (normalCandidate && (normalText === normalCandidate || normalText.startsWith(`${normalCandidate} (`))) {
        return true;
      }
    }
    return false;
  }

  /** @param {unknown} value */
  escapeRegExp(value) {
    return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * @param {unknown} dateStr
   * @returns {string}
   */
  formatPlainMapDate(dateStr) {
    if (!dateStr) return '';
    const str = String(dateStr);
    // The shared formatter's month names (packages/core/src): "Apr 1969", "01 April 1969".
    const months = SHORT_MONTHS;
    const monthNames = MONTH_NAMES;
    if (/^\d{4}$/.test(str)) return str;
    if (/^\d{4}-\d{2}$/.test(str)) {
      const [y, m] = /** @type {[number, number]} */ (str.split('-').map(Number));
      return `${months[m - 1]} ${y}`;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      const [y, m, d] = /** @type {[number, number, number]} */ (str.split('-').map(Number));
      return `${String(d).padStart(2, '0')} ${monthNames[m - 1]} ${y}`;
    }
    return str;
  }

  /** @param {unknown} dateStr */
  getPlainMapYear(dateStr) {
    const match = String(dateStr || '').match(/^(\d{4})/);
    return match ? match[1] : '';
  }

  /** @param {unknown} value */
  normaliseDisplayText(value) {
    return String(value || '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  /**
   * Get maps by category or group
   * If categoryId matches a category.id, filters by that category
   * If categoryId matches a group name (lowercase), filters by all categories in that group
   * @param {string} categoryId
   * @returns {MapEntry[]}
   */
  getMapsByCategory(categoryId) {
    if (categoryId === 'all') return this.getAllMaps();

    // Check if this is a group ID (lowercase of a group name)
    const categories = this.maps?.categories || [];
    const groupNames = ['communities', 'history', 'elections-and-government', 'public-services', 'physical-geography', 'built-environment'];

    if (groupNames.includes(categoryId)) {
      // Convert ID back to group name for matching
      const groupName = categoryId
        .split('-')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');

      // Get all category IDs that belong to this group
      const categoryIdsInGroup = categories
        .filter(c => c.group === groupName)
        .map(c => c.id);

      return this.getAllMaps().filter(m => categoryIdsInGroup.includes(m.category));
    }

    // Otherwise, filter by specific category
    return this.getAllMaps().filter(m => m.category === categoryId);
  }

  /**
   * Search maps by query string (uses Fuse.js for fuzzy matching)
   * @param {string | null | undefined} query
   * @returns {MapEntry[]}
   */
  searchMaps(query) {
    if (!query || !query.trim()) return this.getAllMaps();

    // Use Fuse.js if available
    if (this.fuse) {
      const results = this.fuse.search(query.trim());
      return results.map(r => r.item);
    }

    // Fallback to simple search
    const terms = query.toLowerCase().trim().split(/\s+/);
    return this.getAllMaps().filter(map => {
      const searchText = [
        map.name,
        map.category,
        ...(map.keywords || []),
        ...(map.provider || [])
      ].join(' ').toLowerCase();

      return terms.every(term => searchText.includes(term));
    });
  }

  /**
   * Get all map categories (excluding hidden ones)
   */
  getMapCategories() {
    const categories = this.maps?.categories || [];
    return categories.filter(c => !c.hidden);
  }

  /**
   * Get all classes (groupings of related maps), excluding hidden ones
   * Use getAllClasses() if you need hidden classes (e.g., for C1 rendering)
   */
  getClasses() {
    const classes = this.maps?.classes || [];
    return classes.filter(cls => !cls.hidden);
  }

  /**
   * Get all classes including hidden ones (for internal use by C1s)
   */
  getAllClasses() {
    return this.maps?.classes || [];
  }

  /**
   * Get all C1s (top-level class groups containing C2s)
   */
  getC1s() {
    return this.maps?.c1s || [];
  }

  /**
   * Get all data (for Explore tab)
   * Returns categories, classes, maps, and books
   */
  getData() {
    // Return null if data is not yet loaded
    if (!this.maps) return null;

    return {
      categories: this.getMapCategories(),
      classes: this.getClasses(),
      maps: this.getAllMaps(),
      books: this.getAllBooks()
    };
  }

  /**
   * Get the default-on maps
   */
  getDefaultMaps() {
    return this.getAllMaps().filter(m => m['defaultOn']);
  }

  /**
   * Get the primary FGB file path for a map
   * Handles cloned maps by resolving to the source map's files
   * @param {CatalogueMap | null | undefined} map
   * @returns {unknown} the path, or null; `files` is not always an object of paths
   */
  getMapFilePath(map) {
    if (!map) return null;

    // If this is a cloned map, get files from the source map
    if (map.cloneOf) {
      const sourceMap = this.getMapById(/** @type {string} */ (map.cloneOf));
      if (sourceMap?.files) {
        // `files` is an object of paths here, or a tile count (then every read is undefined).
        return /** @type {Record<string, unknown>} */ (sourceMap.files)['fgb'] || /** @type {Record<string, unknown>} */ (sourceMap.files)['geojson'] || Object.values(sourceMap.files)[0];
      }
    }

    if (!map.files) return null;
    return /** @type {Record<string, unknown>} */ (map.files)['fgb'] || /** @type {Record<string, unknown>} */ (map.files)['geojson'] || Object.values(map.files)[0];
  }

  /**
   * Get all available file formats for a map
   * @param {CatalogueMap | null | undefined} map
   * @returns {Array<{ format: string, path: unknown }>}
   */
  getMapFormats(map) {
    if (!map?.files) return [];
    return Object.entries(/** @type {Record<string, unknown>} */ (map.files))
      .filter(([_, path]) => path)
      .map(([format, path]) => ({ format, path }));
  }

  // ============================================
  // Book Queries
  // ============================================

  /**
   * Get all books
   * @returns {Book[]}
   */
  getAllBooks() {
    return this.books?.books || [];
  }

  /**
   * Get a book by ID
   */
  /** @param {string} id */
  getBookById(id) {
    return this.getAllBooks().find(b => b.id === id);
  }

  /**
   * Get books by category
   */
  /** @param {string} categoryId */
  getBooksByCategory(categoryId) {
    if (categoryId === 'all') return this.getAllBooks();
    return this.getAllBooks().filter(b => b.category === categoryId);
  }

  /**
   * Search books by query string
   */
  /** @param {string | null | undefined} query */
  searchBooks(query) {
    if (!query || !query.trim()) return this.getAllBooks();

    const terms = query.toLowerCase().trim().split(/\s+/);
    return this.getAllBooks().filter(book => {
      const searchText = [
        book.title,
        ...(book.authors || []),
        ...(book.keywords || [])
      ].join(' ').toLowerCase();

      return terms.every(term => searchText.includes(term));
    });
  }

  /**
   * Get all book categories
   */
  getBookCategories() {
    return this.books?.categories || [];
  }

  /**
   * Get books related to a map
   */
  /** @param {string} mapId */
  getBooksForMap(mapId) {
    return this.getAllBooks().filter(b =>
      b.relatedMaps && b.relatedMaps.includes(mapId)
    );
  }

  // ============================================
  // Geography Queries
  // ============================================

  /**
   * Get all geography types
   */
  getGeographyTypes() {
    return this.geographies?.geographyTypes || [];
  }

  /**
   * Get all hierarchies
   */
  getHierarchies() {
    return this.geographies?.hierarchies || {};
  }

  // ============================================
  // Time-Series Chain Queries
  // ============================================

  /**
   * Get all time-series chains
   * @returns {CatalogueSeries[]}
   */
  getTimeSeriesChains() {
    return this.maps?.timeSeriesChains || [];
  }

  /**
   * Find which chain a class belongs to
   * @param {string} classId
   * @returns {CatalogueSeries | null}
   */
  getChainForClass(classId) {
    const chains = this.getTimeSeriesChains();
    for (const chain of chains) {
      // Check direct classIds
      if (chain.classIds?.includes(classId)) {
        return chain;
      }
      // Check segments
      if (chain.segments) {
        for (const segment of chain.segments) {
          if (segment.classIds?.includes(classId)) {
            return chain;
          }
        }
      }
      // Check parallel columns
      if (chain.columns) {
        for (const col of chain.columns) {
          if (col.classIds?.includes(classId)) {
            return chain;
          }
        }
      }
      // Check predecessor
      if (chain.predecessor?.classIds?.includes(classId)) {
        return chain;
      }
    }
    return null;
  }

  /**
   * Find which chain a map belongs to (by looking up its class)
   * @param {string} mapId
   * @returns {CatalogueSeries | null}
   */
  getChainForMap(mapId) {
    const map = this.getMapById(mapId);
    if (!map) return null;

    // Find the class that contains this map (use ALL classes including hidden ones)
    const classes = this.getAllClasses();
    for (const cls of classes) {
      if (cls.maps?.includes(mapId)) {
        return this.getChainForClass(cls.id);
      }
    }
    return null;
  }

  /**
   * Get all class IDs that belong to a chain (including all segments, columns, predecessors)
   * @param {CatalogueSeries} chain
   * @returns {string[]}
   */
  getAllClassIdsInChain(chain) {
    /** @type {Set<string>} */
    const classIds = new Set();

    if (chain.classIds) {
      chain.classIds.forEach(id => classIds.add(id));
    }
    if (chain.segments) {
      chain.segments.forEach(seg => {
        seg.classIds?.forEach(id => classIds.add(id));
      });
    }
    if (chain.columns) {
      chain.columns.forEach(col => {
        col.classIds?.forEach(id => classIds.add(id));
      });
    }
    if (chain.predecessor?.classIds) {
      chain.predecessor.classIds.forEach(id => classIds.add(id));
    }

    return [...classIds];
  }

  /**
   * For a parallel chain, the classes of the column a map belongs to, plus the chain's
   * predecessor (which precedes every column). Null for an ordinary chain: all its classes
   * form one sequence.
   * @param {CatalogueSeries | null | undefined} chain
   * @param {string} mapId
   * @returns {string[] | null}
   */
  getColumnClassIds(chain, mapId) {
    if (!chain?.parallel || !Array.isArray(chain.segments)) return null;
    const cls = this.getAllClasses().find((c) => c.maps?.includes(mapId));
    let segment = cls && chain.segments.find((seg) => seg.classIds?.includes(cls.id));
    // A map before the columns divide continues the column it was reached from, else the first: the 1918
    // constituencies step to Westminster's, and to the Dáil's when stepped back to from a Dáil map
    // (Phelim Birch's list of timelines, 24 Dec 2026).
    if (!segment && cls && chain.predecessor?.classIds?.includes(cls.id)) segment = chain.segments[this.timelineColumns.get(chain.id) || 0];
    if (!segment) return null;
    // The segment was found by its classIds, so it has them.
    return [.../** @type {string[]} */ (segment.classIds), ...(chain.predecessor?.classIds || [])];
  }

  /**
   * Remember which column of each parallel chain is on the map, for the maps before the columns divide;
   * a chain with no map on is forgotten.
   * @param {string[]} activeMapIds
   */
  noteTimelineColumns(activeMapIds) {
    const classes = this.getAllClasses();
    for (const chain of this.getTimeSeriesChains().filter((c) => c.parallel)) {
      const active = classes.filter((c) => activeMapIds.some((id) => c.maps?.includes(id))).map((c) => c.id);
      const column = (chain.segments || []).findIndex((seg) => seg.classIds?.some((id) => active.includes(id)));
      if (column >= 0) this.timelineColumns.set(chain.id, column);
      else if (!chain.predecessor?.classIds?.some((id) => active.includes(id))) this.timelineColumns.delete(chain.id);
    }
  }

  /**
   * Parse a map's date field to a timestamp
   * Handles formats: "YYYY", "YYYY-MM-DD", "DD MMM YYYY"
   * @param {unknown} dateStr
   * @returns {number | null}
   */
  parseMapDate(dateStr) {
    if (!dateStr) return null;
    // test() and Date.parse() read their argument as a string, and a date that passes a test is one.
    // Year only: "1972"
    if (/^\d{4}$/.test(/** @type {string} */ (dateStr))) {
      return new Date(`${dateStr}-01-01`).getTime();
    }

    // ISO format: "1972-01-01"
    if (/^\d{4}-\d{2}-\d{2}$/.test(/** @type {string} */ (dateStr))) {
      return new Date(/** @type {string} */ (dateStr)).getTime();
    }

    // Try generic parse
    const parsed = Date.parse(/** @type {string} */ (dateStr));

    return isNaN(parsed) ? null : parsed;
  }

  /**
   * Get all maps in a chain, sorted by date (newest first)
   * @param {CatalogueSeries} chain
   * @param {string[] | null} [onlyClassIds]
   * @returns {ChainMap[]}
   */
  getMapsInChain(chain, onlyClassIds = null) {
    const classIds = onlyClassIds || this.getAllClassIdsInChain(chain);
    const classes = this.getAllClasses();
    /** @type {ChainMap[]} */
    const maps = [];

    for (const classId of classIds) {
      const cls = classes.find(c => c.id === classId);
      if (cls?.maps) {
        for (const mapId of cls.maps) {
          const map = this.getMapById(mapId);
          if (map) {
            maps.push({
              map,
              classId,
              timestamp: this.parseMapDate(map.date)
            });
          }
        }
      }
    }

    // Sort by date, newest first
    return maps.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }

  /**
   * Get all unique dates from maps in the given chains
   * @param {Iterable<CatalogueSeries>} chains
   * @param {string[]} [activeMapIds]
   * @returns {number[]}
   */
  getApplicableDates(chains, activeMapIds = []) {
    /** @type {Set<number>} */
    const timestamps = new Set();

    for (const chain of chains) {
      // A parallel chain's stops are those of the columns actually loaded: with the 1929 NI
      // Parliament map open, the slider stepped through Dáil and Westminster dates as well.
      /** @type {string[] | null} */
      let onlyClassIds = null;
      if (chain.parallel && activeMapIds.length) {
        /** @type {Set<string>} */
        const ids = new Set();
        for (const mapId of activeMapIds) {
          if (this.getChainForMap(mapId)?.id !== chain.id) continue;
          for (const id of this.getColumnClassIds(chain, mapId) || []) ids.add(id);
        }
        if (ids.size) onlyClassIds = [...ids];
      }
      const maps = this.getMapsInChain(chain, onlyClassIds);
      maps.forEach(m => {
        if (m.timestamp) timestamps.add(m.timestamp);
      });
    }

    // Sort timestamps (newest first)
    return [...timestamps].sort((a, b) => b - a);
  }

  /**
   * Given active map IDs and a target date, find the equivalent maps for that date
   * Returns an object mapping old mapId -> new mapId (or null if no equivalent)
   * @param {Iterable<string>} activeMapIds
   * @param {number} targetTimestamp
   * @returns {Record<string, string | null>}
   */
  getEquivalentMapsForDate(activeMapIds, targetTimestamp) {
    /** @type {Record<string, string | null>} */
    const result = {};

    debugLog('[DataService] getEquivalentMapsForDate - activeMapIds:', activeMapIds, 'targetTimestamp:', targetTimestamp);

    for (const mapId of activeMapIds) {
      const chain = this.getChainForMap(mapId);
      debugLog('[DataService] Map:', mapId, 'chain:', chain?.id || 'none');
      if (!chain) {
        // Not part of a time-series, keep as-is
        result[mapId] = mapId;
        continue;
      }

      // Find the map in this chain that was active at the target date -- within the map's
      // own column when the chain runs columns side by side. Searching the whole chain made
      // the 1929 NI Parliament map step to dail-1969 or pc-1948, whichever body had the
      // nearest date, and left two maps loaded at once.
      const mapsInChain = this.getMapsInChain(chain, this.getColumnClassIds(chain, mapId));
      debugLog('[DataService] mapsInChain:', mapsInChain.map(m => ({ id: m.map.id, timestamp: m.timestamp })));

      // Find the map whose date is closest to but not after the target date
      /** @type {{ map: CatalogueMap, timestamp: number } | null} */
      let bestMatch = null;
      for (const { map, timestamp } of mapsInChain) {
        if (timestamp && timestamp <= targetTimestamp) {
          if (!bestMatch || timestamp > bestMatch.timestamp) {
            bestMatch = { map, timestamp };
          }
        }
      }

      debugLog('[DataService] bestMatch for', mapId, ':', bestMatch ? bestMatch.map.id : 'null');
      result[mapId] = bestMatch ? bestMatch.map.id : null;
    }

    return result;
  }
}

/**
 * The one file of the whole map, for a map drawn from a file per province: the entry marked `whole`
 * in its list of `downloads` (scripts/maps/whole_map_downloads.py; Phelim Birch asked for the
 * electoral divisions as a whole, 27 Dec 2026).
 * @param {{ downloads?: unknown, [key: string]: unknown } | null | undefined} mapConfig
 * @returns {string | null}
 */
export function wholeMapFile(mapConfig) {
  const list = /** @type {Array<{ url?: string, whole?: boolean } | null>} */ (Array.isArray(mapConfig?.downloads) ? mapConfig.downloads : []);
  return list.find((d) => d?.whole)?.url || null;
}

/**
 * Resolve a genuinely downloadable data-file URL for a map, or null.
 *
 * Guards, in order of the traps they avoid:
 *  - `files` is an integer tile-count on most catalogue records, so
 *    `mapConfig.files.fgb` silently yields undefined; only read it when it is
 *    actually an object.
 *  - `sourceFile` is usually a build-time input path such as
 *    `render/source-cache/vector-intake/<name>.fgb`, which is not a deployed
 *    asset. Requesting it returns the SPA shell as text/html, so an unguarded
 *    download saves an HTML page with a .fgb extension.
 *
 * Only absolute http(s) URLs are treated as downloadable. Shared by the
 * download handler and by the catalogue renderer, which hides the download
 * control when this returns null.
 * A clone (`cloneOf`) has no file of its own: it draws another map's, so given `getMapById` it
 * downloads that map's. The Assembly, Forum and Convention maps drawn from the constituency maps
 * could not be downloaded (Phelim Birch, 29 Nov 2026).
 * @param {{ downloads?: unknown, files?: unknown, sourceFile?: unknown, cloneOf?: unknown, [key: string]: unknown } | null | undefined} mapConfig  any catalogue record (a statistic has none of the three, so none)
 * @param {(id: string) => Record<string, unknown> | null | undefined} [getMapById]
 * @returns {string | null}
 */
export function resolveMapDownloadUrl(mapConfig, getMapById) {
  if (!mapConfig) return null;
  const candidates = [
    /** @type {Record<string, unknown> | null | undefined} */ (mapConfig.downloads)?.['fgb'],
    wholeMapFile(mapConfig),
    typeof mapConfig.files === 'object' && mapConfig.files ? /** @type {Record<string, unknown>} */ (mapConfig.files)['fgb'] : null,

    mapConfig.sourceFile
  ];
  // find() answers a candidate that passed the test, a string.
  const own = /** @type {string | undefined} */ (candidates.find(value => typeof value === 'string' && /^https?:\/\//i.test(value)));
  if (own) return own;
  const source = typeof mapConfig.cloneOf === 'string' && mapConfig.cloneOf !== mapConfig['id'] ? getMapById?.(mapConfig.cloneOf) : null;
  return source ? resolveMapDownloadUrl(source) : null;
}



// Export singleton instance
const dataService = new DataService();
export default dataService;
