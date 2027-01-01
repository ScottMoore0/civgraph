/**
 * The rebuilt catalogue's data and neighbours as its modules (index.js, view-*.js) read them, so
 * the type check (packages/map/tsconfig.project.json) knows them. Declarations only: nothing here
 * exists at run time.
 *
 * - The catalogue document (/_api/catalogue, built by scripts/build/catalogue/build-catalogue.mjs):
 *   search.js types the part its search reads (Catalogue); the rows, shelves and records here add
 *   what the views draw.
 * - CatalogueUi: what the catalogue calls on the UI controller (packages/map/src/ui-controller.js),
 *   each optional as the catalogue calls it (`?.`), so the catalogue and the controller type-check
 *   apart; the controller passes itself, which the check holds to this interface.
 * - CatalogueApp: what it reads of the map app (window.__civgraphTest2.app, packages/map/app/app.js).
 */
import type { Quotation } from '../../../ui/src/templates/components/index.js';
import type { Book } from '../data-service.js';
import type { MapRecord } from '../ui-controller-types.d.ts';
import type { Catalogue, CatalogueElection, CatalogueMapRecord, CatalogueMember, CatalogueSeries, PersonRow } from './search.js';

/** One part or county of a map: a button each. */
export interface CataloguePart {
  id: string;
  label: string;
}

/** An order that made a map's divisions, with what it did and when. */
export interface CatalogueOrder {
  divisions?: string;
  made?: string;
  purposes?: Array<[string, string]>;
}

/** A stretch of a description's words, with the address it links to where it is a link. */
export interface CatalogueSegment {
  text: string;
  url?: string;
}

/** A paragraph, or a source's words: text, or text with links (Phelim Birch's own, as written). */
export type CatalogueWords = string | CatalogueSegment[];

/** A row of the catalogue a description names (and the map in it, when it names one), by the words that name it. */
export interface CatalogueRef {
  text: string;
  row: string;
  map?: string;
}

/** One numbered source of a description: its number as written, its words, and the map it names. */
export interface CatalogueSource {
  n: string;
  text: CatalogueWords;
  /** the Civgraph map the source is, when the whole source names one ("Counties, 1977 (current)") */
  map?: string;
}

/** A "Sources:" list, or a labelled one ("Sources (Ungeneralised):" has the label "Ungeneralised"). */
/** One of our own references to a map (maps.json `references`). */
export interface CatalogueReference {
  label?: string;
  url?: string;
  note?: string;
  /** the reference's facts as fields, in place of a note (packages/core/src/reference-fields.mjs) */
  fields?: import('../../../core/src/reference-fields.mjs').ReferenceFields;
  accessed?: string;
}

/**
 * What a map's Details page shows of Phelim Birch's details list (map-about.json `details`), settled
 * against our records when the catalogue is built (scripts/build/catalogue/map-details.mjs).
 */
export interface CatalogueMapDetails {
  creator?: string;
  extent?: string;
  labels?: { english?: string; irish?: string; ulsterScots?: string };
  count?: { n: number; unit: string };
  licence?: Array<{ name: string; url?: string; credit?: string[] }>;
  further?: string[];
}

/**
 * One change made to another's map: areas joined, or an area moved, and where it went; or two ward
 * names exchanged; or the areas whose lines were drawn again.
 */
export type CatalogueMapChange = { area?: string; from: string[]; to: string } | { wardNames: [string, string] } | { redrawn: string[] };

/** A map's own part of map-about.json: its description, its one list of sources, its details. */
export interface CatalogueMapAbout extends CatalogueAbout {
  /** ours that add something to Phelim Birch's sources (scripts/lib/map-sources.mjs) */
  further?: CatalogueReference[];
  /** links of ours to files of the data: in the Download menu */
  downloads?: CatalogueReference[];
  /** on a map with none of Phelim Birch's sources whose files are in the Download menu: the rest of ours, its sources */
  ours?: CatalogueReference[];
  details?: CatalogueMapDetails;
  /** how many of its features have no location, so are in its file and not on the map, of how many (maps.json `unlocated`) */
  unlocated?: { n: number; of: number; unit: string };
  /** what was changed in another's map, as CC BY asks (maps.json `changesMade`) */
  changesMade?: CatalogueMapChange[];
}

export interface CatalogueSourceGroup {
  label?: string;
  /** the map a version's own list is for, in a row's whole list */
  map?: string;
  items: CatalogueSource[];
}

/**
 * What a row, a map or an election is (data/catalogue/descriptions.json): its paragraphs, then its
 * links, its numbered sources (a map's, or those under a row's heading), and who wrote it.
 */
export interface CatalogueAbout {
  text?: CatalogueWords[];
  /** the publisher's own words about it, credited and linked (packages/core/src/row-facts.mjs) */
  quote?: import('../../../core/src/row-facts.mjs').RowQuote;
  /** what it is as a short table, each [field, value] (data/catalogue/row-facts.json) */
  facts?: import('../../../core/src/row-facts.mjs').RowFactsShown['facts'];
  /** a topic's description written for one place and some of its measures: shown only with a statistic of them (row-model.mjs aboutFor) */
  for?: { place?: string; measures?: string[] };
  /** words of the text that name another row of the catalogue, each a link to it; the text stays as written */
  refs?: CatalogueRef[];
  links?: Array<{ url: string; label: string }>;
  sources?: CatalogueSourceGroup[];
  /** who wrote it (descriptions.json `author`), credited under it */
  by?: string;
  /** in place of `by` under a text the program wrote: "Generated from Civgraph's records" */
  credit?: string;
  /** an election's Context section: its author's words, quotations with their sources, or both */
  context?: { text?: string[]; by?: string; quotations?: Quotation[] };
  /** a grouped entry's: what each of its elections says, under its label (packages/map/src/election-groups.mjs groupAbout) */
  members?: Array<CatalogueAbout & { label: string }>;
}

/** A map of the catalogue as its row draws it (the document's `maps`, by id). */
export interface CatalogueMapRec extends CatalogueMapRecord {
  /** Its ID in Phelim Birch's document: its short address, /maps/<shortId>, and its files' name. */
  shortId?: string;
  /** "statistic" for a statistic drawn on a boundary map. */
  kind?: string;
  provider?: string[];
  /** Its creator as Phelim Birch's document names it, where that differs from `provider` (credits.mjs mapCredit). */
  creator?: string;
  /** It has a description of its own (?view=map-about), shown in its opened row in place of its date. */
  described?: boolean;
  /** "Derived from ...": the maps a layer built for Civgraph was made from (packages/core/src/credits.mjs). */
  derivedFrom?: string[];
  features?: number;
  unit?: string;
  /** Its features are not things to count: no count is shown. */
  noCount?: boolean;
  /** Set when the map is in force from 1 January itself (util.js mapDate). */
  dateEffective?: string;
  /** The last year of a map of a span of years (a plan, a survey). */
  dateEnd?: string;
  status?: string;
  years?: number[];
  parts?: CataloguePart[];
  counties?: CataloguePart[];
  color?: string;
  note?: string;
  dateNote?: string;
  /** The other dates that belong to the map, filled in by hand (row-model.mjs alternateDatesText). */
  alternateDates?: { date: string, note?: string }[];
  licence?: string;
  orders?: CatalogueOrder[];
  ordersSource?: string;
}

/** An edition, version or council map of a row. */
export interface CatalogueRowMember extends CatalogueMember {
  /** The name the map goes by in place of its row's ("District Electoral Divisions/Wards"). */
  rowName?: string;
  /** The map's whole name, where Phelim Birch's document gives it one its row and label do not make. */
  title?: string;
  version?: string;
  /** A statistic's place, year and area among its topic's choices. */
  at?: import('../views/statistic-choices.mjs').StatisticAt;
  /** Which of its row's measures it is (an index into `measures`; the first where there is none). */
  measure?: number;
}

/** A row of the catalogue: a series of maps, its editions as chips. */
export interface CatalogueRow extends CatalogueSeries {
  /** Its ID in Phelim Birch's document: its short address, /maps/<shortId>. */
  shortId?: string;
  kind: string;
  /** Its span runs to the present: it has a map still in force. */
  present?: boolean;
  /** Its name with the place or section that sets it apart from a row of the same name. */
  fullName?: string;
  /** Its maps go by their own names, without the row's. */
  ownNames?: boolean;
  /** The hidden map Browse's place pages of the row are made from. */
  placesFrom?: string;
  /** The countries of a statistic counted in more than one, for the Country filter. */
  scopes?: string[];
  /** The curator's short credit, shown on the collapsed row (credits.mjs shortRowCredit). */
  credit?: string;
  /** A series of statistics: its topics, in order. */
  topics?: CatalogueTopic[];
  /** The measures of a series' topics, one topic's after another's. */
  measures?: string[];
  /** The measures that are not one category: 1 the most common category, 2 an average (views/statistic-choices.mjs SHOWS). */
  shows?: Record<number, number>;
  /** Each old row that is now a measure of a topic, and that measure (an index into `measures`), which the old row's links open on. */
  formerly?: Record<string, number>;
  /** The derived-from lines of the row's maps, each once. */
  derivedFrom?: string[];
  /** A row whose maps have different makers: each maker's group, in the row's order (rowCreditLine). */
  credits?: import('../../../core/src/credits.mjs').RowCreditGroup[];
  members: CatalogueRowMember[];
  local?: CatalogueRowMember[];
  todo?: CatalogueRowMember[];
  about?: CatalogueAbout;
  arrangement?: string;
  color?: string;
  thumb?: string;
  unit?: string;
}

/** A topic of a series of statistics (Age, under Population). */
export interface CatalogueTopic {
  /** Its own row's id before it joined its series' row (21 Dec 2026): an old link to it opens the series at it. */
  id: string;
  name: string;
  /** Its first measure in the row's `measures`; its last is the one before the next topic's first. */
  from: number;
  /** The topics of its series that answer the same question another way (Religion, Religious Community Background). */
  versions?: string[];
  /** Its name with the place that sets it apart from a topic of the same name in another series. */
  fullName?: string;
  /** The words and the old names a search finds it by. */
  aliases?: string[];
  alt?: string[];
  about?: CatalogueAbout;
}

/** A subject: the rows under one heading of a shelf. */
export interface CatalogueSubject {
  id: string;
  name: string;
  kind?: string;
  series: string[];
  /** The categories its rows are in (Statistics: Census, Other). */
  categories?: Array<{ id: string; name: string; series: string[] }>;
  /** How many source tables its statistics are made from. */
  tables?: number;
  /** The area types its statistics are by. */
  areas?: import('../views/statistic-choices.mjs').StatisticArea[];
}

/** A shelf of a section: its subjects, and the rows it sends to the end. */
export interface CatalogueShelf {
  id: string;
  name: string;
  subjects: string[];
  flat?: boolean;
  /** A category of the Statistics section (Census, Other): a heading over its rows, always open. */
  category?: true;
  first?: string[];
  last?: string[];
}

/** An election as its row draws it. */
export interface CatalogueRowElection extends CatalogueElection {
  seats?: number;
  contestType?: string;
  mapless?: boolean;
  thumb?: string;
  about?: CatalogueAbout;
  /** It has a results text in `electionTexts`, read when the row's About is opened. */
  described?: boolean;
}

/** Where a link to a hidden map or a map to be added opens (built into mapLinks). */
export interface CatalogueMapLink {
  route?: string;
  series: string;
  todo?: boolean;
  map?: string;
}

/** The catalogue document. */
export interface CatalogueDoc extends Catalogue {
  subjects: CatalogueSubject[];
  shelves: CatalogueShelf[];
  series: CatalogueRow[];
  maps: Record<string, CatalogueMapRec>;
  elections: CatalogueRowElection[];
  /** The elections' results texts by key; not in the first load (?view=pane-core), read by ?view=contests. */
  electionTexts?: Record<string, CatalogueAbout>;
  redirects?: Record<string, string>;
  mapLinks?: Record<string, CatalogueMapLink>;
  /** Hidden maps whose link opens a map on another subject; their Details page is their own (row-model.mjs detailHolders). */
  ownDetails?: string[];
  /** A merged row's old id -> the row it went into (catalogue.source.json seriesRedirects). */
  seriesRedirects?: Record<string, string>;
}

/** data/catalogue/people.json: everyone who stood, and the tables their rows index. */
export interface CataloguePeopleDoc {
  people: PersonRow[];
  parties: string[];
  constituencies: string[];
}

/** A feature's thumbnail in the search results: an image, or a box to draw a locator in. */
export interface FeatureThumbnail {
  url?: string;
  bbox?: number[];
  colour?: string;
}

/**
 * One record of the current pane's search (ui-controller.js makeCatalogueSearchRecord): a map, an
 * election, a party, a person, a source or a feature, with the text the search matches.
 */
export interface CatalogueSearchRecord {
  type: string;
  title: string;
  subtitle: string;
  provider: string;
  searchText: string;
  id?: string | undefined;
  typeLabel?: string;
  mapId?: string;
  featureId?: string;
  url?: string;
  slug?: string;
  relatedElectionCount?: number | string;
  bbox?: number[] | null;
  featureThumbnail?: FeatureThumbnail | null;
  [key: string]: unknown;
}

/** A source file to download, as the current pane lists them (ui-controller.js getSourceDownloads). */
export interface SourceDownload {
  file?: string;
  label?: string;
  [key: string]: unknown;
}

/** What the catalogue calls on the UI controller: each member optional, as it is called. */
export interface CatalogueUi {
  isMobile?: boolean;
  booksData?: unknown;
  _catalogueSearchQuery?: string;
  ensureThumbnailManifest?(): Promise<unknown>;
  ensureFeatureCountManifest?(): Promise<unknown>;
  ensureFeatureThumbnailManifest?(): Promise<unknown>;
  _syncCatalogueShellHeight?(): void;
  bindFlatViewDelegates?(container: HTMLElement): void;
  hydrateLazyThumbnails?(root: ParentNode): void;
  syncCatalogueSearchActionButtons?(container: ParentNode): void;
  syncDownloadButtons?(container: ParentNode): void;
  thumbnailPath?(id: string, sizeSuffix?: string): string | null | undefined;
  renderMapProviderSummary?(map: MapRecord): string;
  getMapFeatureCount?(map: MapRecord): number | null;
  getMapFeatureUnitLabel?(map: MapRecord, count: number): string;
  getSourceDownloads?(map: MapRecord): SourceDownload[];
  searchFeatures?(query: string): Promise<unknown[]>;
  ensureCatalogueSearchIndex?(): Promise<CatalogueSearchRecord[]>;
  featureSearchResultToCatalogueRecord?(result: unknown): CatalogueSearchRecord | null;
  normalizeCatalogueSearchText?(value: string): string;
  scoreCatalogueSearchRecord?(record: CatalogueSearchRecord, terms: string[], normalizedQuery: string, mapOrder: Map<string, number>): number;
  renderCatalogueSearchActionStrip?(record: CatalogueSearchRecord): string;
  _buildFeatureLocatorSvg?(bbox: number[], colour?: string): string;
  _buildBookCardHtml?(book: Book): string;
  showTab?(tabId: string): void;
  showCatalogueDetailView?(mapId: string, addToHistory?: boolean): void;
  onAddressSelect?: ((lat: number, lon: number, label: string) => void) | null;
  onOpenElectionEntityDetail?: ((kind: string, id: string, name: string) => void) | null;
  onCheckMapLoaded?: ((mapId: string, how?: { single?: boolean }) => unknown) | null;
  onCheckMapVisible?: ((mapId: string) => unknown) | null;
  onCheckElectionLoaded?: ((body: string, date: string) => unknown) | null;
  onMapLoad?: ((mapId: string, options?: { replace?: string[] }) => unknown) | null;
  onMapUnload?: ((mapId: string) => unknown) | null;
  onMapToggle?: ((mapId: string) => unknown) | null;
  onLoadElection?: ((body: string, date: string) => unknown) | null;
  onUnloadElection?: (() => unknown) | null;
  onDownloadFgb?: ((mapId: string) => unknown) | null;
  onExportMapImage?: ((mapId: string, format: string) => unknown) | null;
}

/** What the catalogue reads of the MapLibre map (its controller's `map`). */
export interface CatalogueMapView {
  getCanvas?(): HTMLCanvasElement;
  once(type: 'click', listener: (ev: { lngLat: { lng: number; lat: number } }) => void): unknown;
  off(type: 'click', listener: (ev: { lngLat: { lng: number; lat: number } }) => void): unknown;
}

/** What the catalogue reads of the map app (window.__civgraphTest2.app), each part optional. */
export interface CatalogueApp {
  updateMapLegend?: () => void;
  searchQuery?: string;
  workerSearchQuery?: string;
  workerSearchResultIds?: unknown;
  mapController?: {
    map?: CatalogueMapView | null;
    fitToBounds?(bounds: unknown, options?: { smooth?: boolean }): void;
    fitToLayer?(mapId: string): void;
    /** Whether a loaded map is drawn in 3D (terrain or a point cloud). */
    is3dLayer?(mapId: string): boolean;
    setCompared?(mapId: string, fade: number, behind: boolean): void;
    /** The colour a loaded map is drawn in now (its load-order or visitor's colour), or ''. */
    getLayerColour?(mapId: string): string;
    /** A map's layer as the renderer knows it (its bounds as [[south, west], [north, east]]). */
    resolveLayer?(mapId: string): { bounds?: unknown } | null | undefined;
  } | null;
  updateURLState?(): void;
  /** The map whose details page is open (a part's resolves to its map: data-service.js detailPageId). */
  currentDetailMapId?: string | null;
  /** The id the last details request named, before a part was resolved to its map. */
  requestedDetailId?: string | null;
  /** The `#fit=` geography target framing the map, cleared when the reader zooms elsewhere. */
  fitTarget?: string | null;
  dismissMobileCatalogueAfterLoad?(label: string): void;
  buildLayerShareUrl?(mapId: string): string;
  getLoadedLayerIds?(): string[];
}

/**
 * The maps' own descriptions, sources and details, and the rows' whole source lists (data/catalogue/map-about.json,
 * /_api/catalogue?view=map-about), which a map's Details page asks for when it opens.
 */
export interface CatalogueMapAboutDocument {
  schemaVersion: number;
  /** map id -> its description, credited, its sources and its details */
  maps: Record<string, CatalogueMapAbout>;
  /** row (series) id -> the whole source list of a row whose list covers several maps, or a topic's */
  rows: Record<string, CatalogueSourceGroup[]>;
}
