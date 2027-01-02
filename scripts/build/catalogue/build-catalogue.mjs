#!/usr/bin/env node
/**
 * Build the rebuilt catalogue's client data from its curated source and the site's own records.
 *
 *   node scripts/build/catalogue/build-catalogue.mjs [--check]
 *
 * Inputs
 *   data/catalogue/catalogue.source.json   the arrangement: shelves, subjects, series (curated)
 *   scripts/build/catalogue/records.mjs          every map the site can load: maps.json, the renderer's
 *                                          own layers (maps-test.json), census statistics
 *   render/metadata/maps-test-index.json   per-layer bounds, geometry type, renderer
 *   assets/thumbnails/manifest.json        which thumbnails exist
 *   data/database/spatial-index.json       named features with their bounding boxes
 *   render/metadata/elections-test2.json   every election
 *   packages/map/src/ui/flat-view-render.js the current pane's card ids, for redirects only
 * Outputs
 *   data/catalogue/catalogue.json          what the pane loads: arrangement + derived fields
 *   data/catalogue/places.json             place names -> maps, loaded when a search needs it
 *   data/catalogue/people.json             everyone who stood, for person search, loaded likewise
 *   data/catalogue/map-about.json          the maps' own descriptions, sources and details, and the
 *                                          source lists of the rows whose list covers several maps
 *                                          (descriptions.json, reference-verdicts.json), loaded when a
 *                                          Details page opens, so /maps/'s first load stays as it was
 *
 * Nothing the pane shows is typed twice. A series' years come from its maps' dates, its
 * jurisdiction from its scope, an edition's label from its date, a thumbnail only from a file
 * that exists. With --check it builds in memory and fails if the files on disk differ.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { thumbnailShown } from '@civgraph/core/thumbnail-shown.mjs';
import { compareElectionsNewestFirst } from '../../lib/election-names.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { electionBody, jurisdictionLabel } from '@civgraph/registries/election-bodies.mjs';
import path from 'node:path';
import { loadRecords, otherSubject } from './records.mjs';
import { catalogueLicenceResolver, mapRights } from '../../lib/map-licence.mjs';
import { formatDatesInText, formatDisplayDate } from '@civgraph/core/date-format.mjs';
import { cutNote } from '@civgraph/core/text-cut.mjs';
import { combinedDerivedFromLines, derivedFromLines, rowCreditGroups } from '@civgraph/core/credits.mjs';
import { openSqliteHandle } from '@civgraph/storage/node';
import { BROWSE_DIR, ELECTION_MANIFEST, RECORDS_DB } from '@civgraph/loader/paths.mjs';
import { loadLanguageStrings } from '../../i18n/bundles.mjs';
import { altNames, catalogueIrishNames, oldIdsByRow } from './alt-names.mjs';
import { labelDashes } from './label-dashes.mjs';
import { currentLabel, editionYears, fullNames, rowYears } from './row-years.mjs';
import { withStatistics } from './statistics.mjs';
import { settleCategory, settleDetails, shortIds, wordsOf } from './map-details.mjs';
import { shortLinks, withShortLinks } from './short-links.mjs';
import { mapSources } from '../../lib/map-sources.mjs';
import { MONTH_NAMES } from '@civgraph/core/format.js';
import { approvedRowFacts } from '@civgraph/core/row-facts.mjs';
import { readElectionAbouts } from '../../lib/election-about.mjs';
import { buildNiLocalGroupEntry, groupNiLocalRounds, isIrelandLocalYear, isNiLocalCouncilRound, niLocalGroupKey } from '@civgraph/map/ni-local-groups.mjs';
import { ELECTION_GROUPS, catalogueGroupRow } from '@civgraph/map/election-groups.mjs';

/** @typedef {import('./records.mjs').PartLink} PartLink */
/**
 * A record as records.mjs loads it, with the fields this build reads given their maps.json shapes.
 * @typedef {import('./records.mjs').CatalogueRecord & {
 *   parts?: { geography: string }[], date?: unknown, dateEffective?: unknown, dateKind?: string, dateNote?: unknown, geography?: string, bounds?: unknown,
 *   cloneOf?: string, parentId?: string, aliasOf?: string, variants?: { id: string }[], placeholder?: unknown, csv?: unknown,
 *   incomplete?: unknown, provider?: unknown, sourceCredits?: unknown, licence?: string, license?: string, featureUnit?: string, featureCount?: number,
 *   description?: unknown, changeNote?: unknown, dataNote?: unknown, boundaryOrders?: { divisions?: unknown, made?: unknown, purposes?: unknown }[],
 *   boundaryOrdersSource?: unknown, files?: { fgb?: unknown }, sourceDownloads?: unknown[], keywords?: string[],
 *   unlocated?: { n: number, of: number },
 *   style?: { color?: string, fillColor?: string }, alternateDates?: { date: string, note?: string }[]
 * }} MapRecord
 */
/** @typedef {{ id: string, name: string, blurb?: string, subjects: string[] }} SourceShelf */
/** @typedef {{ id: string, name: string, kind?: string, seriesKind?: string, series?: string[], toBeAdded?: string[], themes?: import('./statistics.mjs').Theme[], categories?: (import('./statistics.mjs').Category & { series?: string[] })[], cards?: import('./statistics.mjs').Card[], areas?: import('./statistics.mjs').Area[], tables?: number }} SourceSubject */
/**
 * A series as the curator writes it in catalogue.source.json.
 * @typedef {{
 *   id: string, name: string, subject: string, scope?: string, scopes?: string[], arrangement: string, kind?: string, members: string[],
 *   toBeAdded?: string[], local?: string[], undated?: boolean | string[], variantOf?: Record<string, string>,
 *   moreYears?: Record<string, number[]>, localOf?: Record<string, string>, countiesFrom?: Record<string, string>,
 *   versionLabels?: Record<string, string>, labels?: Record<string, string>, notes?: Record<string, string>,
 *   units?: Record<string, string>, unit?: string, unitFromLabel?: boolean, aliases?: string[], description?: string,
 *   at?: Record<string, import('./statistics.mjs').StatisticAt>, measure?: Record<string, number>, measures?: string[],
 *   formerly?: Record<string, number>, topics?: import('./statistics.mjs').Topic[], shows?: Record<number, number>,
 *   current?: string[], range?: import('./row-years.mjs').CuratedRange, noCount?: boolean, ownNames?: boolean, rowNames?: Record<string, string>,
 *   noOrders?: string[], credit?: string, placesFrom?: string
 * }} SourceSeries
 *   current: the maps still in force ("2019 (current)", and a span ending "present"); range: the
 *   span the curator gives; noCount: no feature counts; ownNames: its maps go by their own names
 *   ("Garda Regions", not "Garda Areas, Garda Regions"); rowNames: the name some maps go by in
 *   place of the row's ("District Electoral Divisions/Wards, 1994"); undated: true when no map of the
 *   row has a date, or the maps that have none; noOrders: the maps whose boundary orders are not listed
 *   credit: the curator's short credit, which a collapsed row shows in place of the one built from
 *   its maps' providers (packages/core/src/credits.mjs shortRowCredit)
 *   placesFrom: the map outside the row that Browse's place pages of the row are made from, when a hidden
 *   map keeps the addresses they have (ingest-browse-entities.mjs)
 */
/**
 * @typedef {{
 *   shelves: SourceShelf[], subjects: SourceSubject[], series: SourceSeries[],
 *   hidden?: { id: string, why?: string, to?: string, route?: string }[], electionsHidden?: string[], doubledIds?: Record<string, string>, titlesHeld?: Record<string, string>,
 *   seriesRedirects?: Record<string, string>
 * }} CatalogueSource
 */
/** @typedef {{ id: string, label: string }} Labelled */
/**
 * A map as catalogue.json carries it.
 * @typedef {{
 *   name?: string | undefined, shortId?: string, creator?: string, described?: boolean, date: string, status: string, dateAsAt?: boolean, dateNote?: string, provider?: string[], derivedFrom?: string[], thumb?: string,
 *   bounds?: number[], features?: number, geometry?: string, description?: string, note?: string,
 *   orders?: { divisions?: unknown, made?: unknown, purposes?: unknown }[], ordersSource?: unknown, licence?: string,
 *   download?: boolean, kind?: string, keywords?: string[], color?: string, parts?: Labelled[], years?: number[],
 *   counties?: Labelled[], unit?: string, noCount?: boolean, dateEffective?: string, dateEnd?: string,
 *   alternateDates?: { date: string, note?: string }[]
 * }} MapOut
 */
/** @typedef {{ id: string, label: string, of?: string, version?: string, at?: import('./statistics.mjs').StatisticAt, measure?: number, rowName?: string, title?: string }} Member */
/**
 * A series as catalogue.json carries it.
 * @typedef {{
 *   id: string, shortId?: string, slug: string, name: string, subject: string, shelf: string | undefined, scope: string, scopes?: string[], arrangement: string,
 *   kind: string, members: Member[], todo?: Labelled[], local?: (Labelled & { of?: string })[], years?: number[], present?: boolean, fullName?: string, ownNames?: boolean,
 *   thumb?: string, color?: string, provider?: string[], derivedFrom?: string[], credits?: import('@civgraph/core/credits.mjs').RowCreditGroup[],
 *   status?: Record<string, number>, aliases?: string[], alt?: string[],
 *   description?: string, about?: unknown, measures?: string[], formerly?: Record<string, number>, credit?: string, placesFrom?: string,
 *   topics?: (Omit<import('./statistics.mjs').Topic, 'scope'> & { alt?: string[], about?: unknown, fullName?: string })[]
 * }} SeriesOut
 */
/**
 * An election in the manifest (every one has a string key and bodySlug).
 * @typedef {import('@civgraph/core/election-view-model.mjs').ElectionRecord & {
 *   key: string, bodySlug: string, bodyType?: string, date?: string, isByElection?: boolean, kind?: string,
 *   totalConstituencies?: number, constituencies?: string[], layerId?: string, sourceMapId?: string,
 *   placeholder?: boolean, loadable?: boolean, displaySubtitle?: string
 * }} ManifestElection
 */
/**
 * An election as catalogue.json carries it.
 * @typedef {{
 *   key: string, title: string, body?: string | undefined, bodySlug: string, date?: string | undefined, kind: string, seats: number,
 *   subtitle?: string, scope?: string, thumb?: string | undefined, thumbBorrowed?: boolean, contestType?: string, layerId?: string,
 *   sourceMapId?: string, bodyGroup?: string | null, mapless?: boolean, about?: unknown, described?: boolean,
 *   members?: import('@civgraph/map/election-groups.mjs').CatalogueGroupMember[], bodySlugs?: string[], scopes?: string[], shortLabel?: string
 * }} ElectionOut
 */
/**
 * A person card (records database or Browse person shards), the fields people.json takes from it.
 * @typedef {{
 *   id: string | number, name: string, slug?: string, firstYear?: number, lastYear?: number,
 *   parties?: { name?: string }[], constituencies?: { name?: string }[], names?: { name?: string }[],
 *   totals?: { stood?: number, elected?: number },
 *   elections?: { key: string, constituency?: string, elected?: boolean, party?: string }[]
 * }} PersonCard
 */
/** @typedef {(string | number | undefined | (string | undefined)[] | (number | undefined)[][])[]} PersonRow */
/** @typedef {{ series?: string, map?: string, todo?: boolean, route?: string }} MapLink */

const ROOT = process.cwd();
const ELECTION_BODIES = loadRegistry('election-bodies');
const CATALOGUE_KINDS = loadRegistry('catalogue-kinds');
const rel = (/** @type {string} */ p) => path.resolve(ROOT, p);
const read = (/** @type {string} */ p) => JSON.parse(readFileSync(rel(p), 'utf8'));
const CHECK = process.argv.includes('--check');
/** The most characters of a map's change note the pane document keeps (a longer note ends at a sentence). */
const NOTE_LIMIT = 1200;

// The curator's arrangement, with the statistics no row lists placed by topic (statistics.mjs).
/** @type {CatalogueSource} */
const source = withStatistics(read('data/catalogue/catalogue.source.json'), read('data/database/data-entries.json').dataEntries);
// A row's other names, which search indexes (alt-names.mjs): Irish names, and the names of the
// rows merged into it or renamed to it.
const ALT = {
  irishNames: catalogueIrishNames(loadLanguageStrings('en', ROOT).strings, loadLanguageStrings('ga', ROOT).strings),
  overlay: /** @type {Record<string, { ga?: string }>} */ (read('data/i18n/map-names.overlay.json').maps || {}),
  oldIds: oldIdsByRow(source.seriesRedirects || {}, new Set(source.series.flatMap((s) => (s.topics || []).map((t) => t.id)))),
  subjectIds: source.subjects.map((/** @type {{ id: string }} */ s) => s.id),
};
// What a row or an election is, in a few sentences with their links (Phelim Birch's
// descriptions document): shown when it is opened, on a map's Details page and on Browse.
/** @type {{ rows?: Record<string, unknown>, maps?: Record<string, { text?: unknown, refs?: unknown, sources?: unknown }>, author?: unknown }} */
const descriptions = read('data/catalogue/descriptions.json');
/** Who wrote the descriptions (descriptions.json `author`), '' when it names nobody. */
const descriptionAuthor = typeof descriptions.author === 'string' ? descriptions.author.trim() : '';
/**
 * A description with its author, credited under it wherever it is shown: "Description: Phelim
 * Birch" (citations review P07, owner-approved 24 Nov 2026). A description's own `by` names its
 * author where it is not the file's: the Northern Ireland rows were written by Scott Moore (Phelim
 * Birch's comment 62 on his document; owner, 28 Nov 2026).
 * @param {unknown} about
 * @returns {unknown}
 */
const describedBy = (about) => {
  if (!about || typeof about !== 'object') return about;
  const own = /** @type {{ by?: unknown }} */ (about).by;
  const by = (typeof own === 'string' && own.trim()) || descriptionAuthor;
  return by ? { ...about, by } : about;
};
// What a row is as a short table, with a sentence or a quotation where it needs one (row-facts.json):
// only the rows the owner has approved as they stand (data/owner-wording.json; owner, 26 Dec 2026).
const rowFacts = approvedRowFacts(read('data/catalogue/row-facts.json'), read('data/owner-wording.json'));
// An election's description, or the results text written from the records where it has none, and its
// Context section (scripts/lib/election-about.mjs, as Browse).
const electionAbout = readElectionAbouts(ROOT);
/**
 * What an election's row says of it. A person's description is in the row. A results text (a long
 * list of them) goes to electionTexts instead, which /maps/ reads when one is opened
 * (packages/core/src/catalogue-pane.mjs), and the row is marked `described`.
 * @type {Record<string, import('../../lib/election-about.mjs').ElectionAbout>}
 */
const electionTexts = {};
/** @param {ElectionOut} rec */
function describeElection(rec) {
  const about = electionAbout(rec.key);
  if (!about) return;
  if (about.text && !about.credit) rec.about = about;
  else { rec.described = true; electionTexts[rec.key] = about; }
}
// Maps kept out of the pane on purpose, each with its reason; their parts may be placed instead.
const hiddenIds = new Set((source.hidden || []).map((h) => h.id));
/** @type {{ records: Map<string, MapRecord>, parts: Map<string, PartLink[]> }} */
const { records: mapById, parts: partsOf } = loadRecords(ROOT);
/** @type {{ id: string, sourceMapId?: string, bounds?: unknown, geometryType?: string }[]} */
const layerIndex = read('render/metadata/maps-test-index.json').layers || [];
// A thumbnail is used only for a map that can be shown (packages/core/src/thumbnail-shown.mjs). The
// manifest already leaves the others out; records the catalogue adds (parts, data entries) are checked here.
const thumbLayerIds = new Set(layerIndex.flatMap((l) => [l.id, l.sourceMapId]).filter(Boolean));
/** @type {Set<string>} */
const thumbs = new Set(
  /** @type {string[]} */ (read('site/assets/thumbnails/manifest.json')).filter((id) =>
    thumbnailShown(/** @type {{ placeholder?: boolean, hidden?: boolean } | undefined} */ (mapById.get(id)), thumbLayerIds.has(id))),
);
/** @type {{ features?: { name?: unknown, mapId?: string, bbox?: unknown }[] }} */
const spatial = read('data/database/spatial-index.json');
// A party's own ballots (bodyType "party-internal": leadership and nomination contests) have no
// map and no shelf here; Browse shows them on the election and party pages (docs/facts-model.md).
// Elections the curator keeps off the Elections section (catalogue.source.json `electionsHidden`:
// presidential years with no popular vote, Phelim Birch's review of 11 Nov 2026). Their maps stay
// listed as boundaries, and Browse still has their pages.
const electionsHidden = new Set(source.electionsHidden || []);
/** @type {ManifestElection[]} */
const elections = (read(ELECTION_MANIFEST).elections || []).filter((/** @type {ManifestElection} */ e) => e.bodyType !== 'party-internal' && !electionsHidden.has(e.key));

// Maps whose boundary orders the curator keeps off their facts (catalogue.source.json `noOrders`).
const ORDERS_OFF = new Set(source.series.flatMap((s) => s.noOrders || []));

// ------------------------------------------------------------------ per map
/** @type {Map<string, (typeof layerIndex)[number]>} */
const layerBySource = new Map();
for (const l of layerIndex) if (l.sourceMapId && !layerBySource.has(l.sourceMapId)) layerBySource.set(l.sourceMapId, l);

const YEAR = /(1[5-9]\d\d|20\d\d)/;
/** @param {MapRecord} m */
function dateOf(m) {
  const d = String(m.dateEffective || m.date || '').trim();
  if (/^\d{4}(-\d{2}(-\d{2})?)?$/.test(d)) return d;
  const y = YEAR.exec(d) || YEAR.exec(`${m.id} ${m.name}`);
  return y ? /** @type {string} */ (y[1]) : '';
}
const round = (/** @type {number} */ n) => Math.round(n * 1e4) / 1e4;
/**
 * @param {MapRecord} m
 * @returns {number[] | null}
 */
function boundsOf(m) {
  // A census statistic is drawn on its geography, so it covers what that map covers.
  if (m.origin === 'data') {
    const boxes = (m.parts || [{ geography: m.geography || '' }]).map((part) => mapById.get(part.geography)).map((map) => (map ? boundsOf(map) : null));
    const found = /** @type {[number, number, number, number][]} */ (boxes.filter(Boolean));
    return found.length ? [Math.min(...found.map((b) => b[0])), Math.min(...found.map((b) => b[1])), Math.max(...found.map((b) => b[2])), Math.max(...found.map((b) => b[3]))] : null;
  }
  const b = layerBySource.get(m.id)?.bounds || m.bounds;
  if (Array.isArray(b) && b.length === 4 && b.every(Number.isFinite)) return b.map(round);
  if (!Array.isArray(b) || b.length !== 2) return null;
  const [[s, w], [n, e]] = b;
  if (![s, w, n, e].every(Number.isFinite)) return null;
  return [round(Math.min(w, e)), round(Math.min(s, n)), round(Math.max(w, e)), round(Math.max(s, n))];
}
/** @param {MapRecord} m */
function thumbOf(m) {
  for (const id of [m.id, m.cloneOf, m.parentId, m.variants?.[0]?.id, partsOf.get(m.id)?.[0]?.id, m.geography]) if (id && thumbs.has(id)) return id;
  return null;
}
// The map engine (packages/map/app/maplibre-main-adapter.js) draws a map only through a converted layer in
// render/metadata/maps-test.json. A census statistic (a data entry) is drawn on its geography's
// layer, its CSV joined to the tiles (packages/map/src/census-overlay.mjs), so it is on the map exactly when
// that geography is; one whose geography is not converted stays "to be added".
/** @type {Set<string | undefined>} looked up with a map's optional geography */
const drawable = new Set();
for (const l of read('render/metadata/maps-test.json').layers || []) {
  if (l.loadable === false) continue;
  for (const k of [l.id, l.sourceMapId, l.migration?.sourceMapId, l.parentId]) if (k) drawable.add(k);
}
const statusOf = (/** @type {MapRecord} */ m) => (m.placeholder ? 'placeholder'
  : m.origin === 'data' && !(m.csv && (m.parts || [{ geography: m.geography }]).every((part) => drawable.has(part.geography))) ? 'placeholder'
    : m.incomplete ? 'incomplete' : 'ready');
const providers = (/** @type {MapRecord} */ m) => (Array.isArray(m.provider) ? m.provider : m.provider ? [m.provider] : []).map(String);
// A map with no licence of its own takes its source map's, or its providers' standing licence
// (data/database/provider-licences.json; owner decision D1, 29 Nov 2026), by its usual name.
const resolveLicence = catalogueLicenceResolver(read('data/database/maps.json').maps || []);
// A map under more than one licence names each with whom it covers: "Open Government Licence
// v3.0 (OSNI); CC BY 4.0 (Tailte Éireann)" (owner, 29 Nov 2026).
const standingLicenceOf = (/** @type {MapRecord} */ m) => {
  const rights = mapRights(/** @type {import('../../lib/map-licence.mjs').MapRightsFields} */ (m), resolveLicence);
  return rights.licence?.name || rights.licences.map((l) => `${l.name} (${l.credit.join(', ')})`).join('; ');
};
const licenceOf = (/** @type {MapRecord} */ m) => m.licence || m.license
  || (m.origin === 'maps' ? standingLicenceOf(m) : '')
  // A census statistic records its licence with its source (data-entries.json source.licence).
  || (m.origin === 'data' ? String(/** @type {{ source?: { licence?: { short?: unknown } } }} */ (m).source?.licence?.short || '') : '');

// A part is named by what sets it apart from its parent: "NI LiDAR 1 m — Ballycastle (2010)" -> "Ballycastle (2010)".
/**
 * @param {unknown} label
 * @param {string | undefined} parentName
 */
function shortPart(label, parentName) {
  const l = String(label || '');
  const head = l.split(/\s+[—–]\s+/);
  if (head.length > 1 && parentName && parentName.toLowerCase().startsWith(/** @type {string} */ (head[0]).toLowerCase())) return head.slice(1).join(' — ');
  return l;
}
// Labels that all open the same way lose it: "NI LiDAR 1 m — Ballycastle (2010)" -> "Ballycastle (2010)".
/**
 * @param {Labelled[]} items
 * @returns {Labelled[]}
 */
function dropSharedPrefix(items) {
  if (items.length < 2) return items;
  const parts = items.map((x) => x.label.split(/\s+[—–]\s+/));
  let k = 0;
  while (parts.every((p) => p.length > k + 1 && p[k] === /** @type {string[]} */ (parts[0])[k])) k += 1;
  return k ? items.map((x, i) => ({ ...x, label: /** @type {string[]} */ (parts[i]).slice(k).join(' — ') })) : items;
}
/** @type {{ maps: Record<string, MapOut> }} */
const out = { maps: {} };
// Feature counts (data/database/map-feature-counts.json, from each map's FlatGeobuf header or its
// tiles' statistics), built into the catalogue so every hover shows one whenever one is known.
/** @type {Record<string, number>} */
const featureCounts = (() => { try { return read('data/database/map-feature-counts.json').counts || {}; } catch { return {}; } })();

// What a map counts, as a plural noun ("32 Counties"): the map's own unit, else its row's
// (`unit`, or `units` per map), else the row's name without its qualifiers; in a row that gathers
// different things (`unitFromLabel`), the map's own label.
const DATE_WORDS = /\b\d{1,2}\s+[A-Z][a-z]+\s+\d{4}\b|\b(1[5-9]\d\d|20\d\d)\b/g;
const cleanUnit = (/** @type {unknown} */ text) => String(text || '').replace(/\([^)]*\)/g, '').replace(DATE_WORDS, '').replace(/[—–-]\s*$/, '').replace(/\s{2,}/g, ' ').trim();
/**
 * @param {SourceSeries} s
 * @param {string} id
 * @param {string} label
 * @returns {string}
 */
function unitFor(s, id, label) {
  const own = mapById.get(id)?.featureUnit;
  if (own) return own;
  if (s.units?.[id]) return s.units[id];
  if (s.unit) return s.unit;
  if (s.unitFromLabel) {
    const u = cleanUnit(label);
    if (/[a-z]{3}/i.test(u)) return u;
  }
  return cleanUnit(s.name) || s.name;
}

/**
 * The layer of a map's default version (the one marked isDefault, else the first), if it has one.
 * @param {MapRecord} m
 */
function defaultVariantLayer(m) {
  const versions = /** @type {{ id: string, isDefault?: boolean }[]} */ (m.variants || []);
  const v = versions.find((x) => x.isDefault) || versions[0];
  return v ? layerBySource.get(v.id) : undefined;
}

/**
 * @param {string} id
 * @returns {MapOut}
 */
function addMap(id) {
  if (out.maps[id]) return out.maps[id];
  // every map a series places is a record (check:catalogue asserts it); a missing one throws below, as before
  const m = /** @type {MapRecord} */ (mapById.get(id));
  const layer = layerBySource.get(id);
  /** @type {MapOut} */
  const rec = {
    name: m.name,
    date: dateOf(m),
    status: statusOf(m),
  };
  // A live dataset is dated by its snapshot (maps.json dateKind "as-at"), which the catalogue
  // shows as the plain date (Phelim Birch, 29 Dec 2026), with what the snapshot is (dateNote) beside it.
  if (m.dateKind === 'as-at' && rec.date) rec.dateAsAt = true;
  // A map in force from 1 January itself (util.js mapDate reads any other 1 January as the year alone).
  if (/-01-01$/.test(rec.date) && m.dateEffective === rec.date && m.date === rec.date) rec.dateEffective = rec.date;
  // A map of a span of years, such as a plan's or a survey's (maps.json `dateEnd`): "2022–2028".
  if (rec.date && m['dateEnd']) rec.dateEnd = String(m['dateEnd']);
  // The map's other dates, filled in by hand in maps.json (checked by scripts/check/rules/catalogue.mjs).
  if (m.alternateDates?.length) rec.alternateDates = m.alternateDates;
  if (m.dateKind === 'as-at' && m.dateNote) rec.dateNote = String(m.dateNote).slice(0, 300);
  const p = providers(m);
  if (p.length) rec.provider = p;
  // What a layer built from other people's maps was derived from (sourceCredits "Derived from ..."),
  // shown with its provider wherever the credit shows (packages/core/src/credits.mjs).
  const derived = derivedFromLines(m.sourceCredits);
  if (derived.length) rec.derivedFrom = derived;
  const t = thumbOf(m);
  if (t) rec.thumb = t;
  const b = boundsOf(m);
  if (b) rec.bounds = b;
  const n = m.featureCount || featureCounts[id] || (m.cloneOf && featureCounts[m.cloneOf]) || (m.aliasOf && featureCounts[m.aliasOf]);
  // n is read as a number only once Number.isFinite(n) has held
  if (Number.isFinite(n) && /** @type {number} */ (n) > 0) rec.features = /** @type {number} */ (n);
  // A map drawn only through its versions (maps.json `variants`, such as GSNI's 1:250,000 bedrock
  // and superficial geology) takes the geometry of its default version's layer.
  const drawn = layer || defaultVariantLayer(m);
  if (drawn?.geometryType) rec.geometry = drawn.geometryType;
  if (m.description) rec.description = formatDatesInText(String(m.description)).slice(0, 600);
  // The note on what changed since the edition before: whole up to NOTE_LIMIT characters, else
  // cut at the end of a sentence (Phelim Birch's review, #5: notes stopped mid-word at 300).
  if (m.changeNote) rec.note = cutNote(m.changeNote, NOTE_LIMIT);
  // A plain fact about the data, such as records the map cannot place (owner, 29 Nov 2026), after it.
  if (typeof m.dataNote === 'string' && m.dataNote.trim()) rec.note = rec.note ? `${rec.note} ${m.dataNote.trim()}` : m.dataNote.trim();
  // The orders a boundary edition follows, with the dates each took effect for each purpose
  // (registration, valuation, elections...), since an order rarely took effect on one day.
  if (m.boundaryOrders?.length && !ORDERS_OFF.has(id)) {
    rec.orders = m.boundaryOrders.slice(0, 8).map((o) => ({ divisions: o.divisions, made: o.made, purposes: o.purposes }));
    if (m.boundaryOrdersSource) rec.ordersSource = m.boundaryOrdersSource;
  }
  if (licenceOf(m)) rec.licence = licenceOf(m);
  if (m.files?.fgb || (m.origin === 'layer' && m.sourceDownloads?.length)) rec.download = true;
  if (m.origin === 'data') rec.kind = 'statistic';
  // The statistics are many and the pane loads them all, so theirs leave out what it does not read:
  // keywords (search uses the names) and, below, the unit of a feature count they do not have.
  if (m.keywords?.length && m.origin !== 'data') rec.keywords = m.keywords.slice(0, 12);
  // The colour the layer is drawn in, so the catalogue can show it (census statistics are drawn
  // on the viridis ramp; its middle stands for it).
  const color = m.style?.color || m.style?.fillColor || (m.origin === 'data' ? '#21918c' : '');
  if (/^#[0-9a-f]{6}$/i.test(color)) rec.color = color.toLowerCase();
  const parts = partsOf.get(id);
  const shown = (parts || []).filter((p) => !hiddenIds.has(p.id));
  if (shown.length) rec.parts = dropSharedPrefix(shown.map((p) => ({ id: p.id, label: shortPart(p.label, m.name) })));
  out.maps[id] = rec;
  return rec;
}

// ------------------------------------------------------------------ series
const subjectById = new Map(source.subjects.map((s) => [s.id, s]));
/** @type {Map<string, string>} */
const shelfOfSubject = new Map();
for (const sh of source.shelves) for (const sid of sh.subjects) shelfOfSubject.set(sid, sh.id);
const slugify = (/** @type {unknown} */ s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// the second exec() repeats the first, which matched
const yearOfDate = (/** @type {string | undefined} */ d) => (YEAR.exec(d || '') ? Number(/** @type {RegExpExecArray} */ (YEAR.exec(/** @type {string} */ (d)))[1]) : null);

/**
 * @param {SourceSeries} series
 * @param {{ name?: string | undefined, date: string }} rec
 * @param {{ date: string }[]} all
 * @returns {string}
 */
function editionLabel(series, rec, all, rowShowsDates = false) {
  if (series.arrangement === 'editions') {
    // A date the map's name gives as approximate ("~20 Jan 1919") keeps its tilde on the chip.
    const approx = /~\s*\d/.test(rec.name || '') ? '~' : '';
    const sameYear = all.filter((r) => yearOfDate(r.date) === yearOfDate(rec.date)).length > 1;
    // Once any chip in the row needs a full date (two editions share a year, counting the editions
    // still to be added), every edition with a full date shows it, so the row reads one way.
    if (rec.date && (sameYear || rowShowsDates) && rec.date.length === 10) {
      return approx + formatDisplayDate(rec.date);
    }
    if (yearOfDate(rec.date)) return approx + String(yearOfDate(rec.date));
  }
  // A set's member is named by what distinguishes it from the series: "Habitat Network — Bog".
  const stem = series.name.toLowerCase();
  // Dashes between parts of a name become spaced em dashes; a range's en dash stays (label-dashes.mjs).
  // every map record has a name (records.mjs); a nameless one throws here, as before
  let label = labelDashes(/** @type {string} */ (rec.name));
  if (label.toLowerCase().startsWith(stem)) label = label.slice(stem.length).replace(/^[\s—:–-]+/, '').replace(/^(of|in|for|the)\s+/i, '') || /** @type {string} */ (rec.name);
  return label.replace(/^\((.*)\)$/, '$1');
}

// What a series draws, for the Kind filter: areas with edges, places and routes (points and
// lines), or figures mapped onto areas. The curator can say (`kind`); otherwise a Boundary
// subject's series are boundaries, census figures are statistics, and the rest places & routes.
/**
 * @param {SourceSeries} s
 * @param {{ kind?: string }[]} recs
 */
function kindOf(s, recs) {
  if (s.kind) return s.kind;
  const sub = subjectById.get(s.subject);
  if (sub?.seriesKind) return sub.seriesKind;
  if (sub?.kind === 'Boundary') return 'Boundary';
  if (recs.length && recs.every((r) => r.kind === 'statistic')) return 'Statistics';
  return 'Places';
}

/** @type {SeriesOut[]} */
const seriesOut = [];
// What a map's Details page adds when it opens (data/catalogue/map-about.json): each map's own
// description and numbered sources from Phelim Birch's document (descriptions.json `maps`), word
// for word, credited like the rows' (owner, 10 Dec 2026), and each row's source lists.
/** @type {{ schemaVersion: number, maps: Record<string, unknown>, rows: Record<string, unknown> }} */
const aboutDoc = { schemaVersion: 1, maps: {}, rows: {} };
/** @type {Set<string>} */
const slugsSeen = new Set();
/**
 * A topic of a series of statistics as the pane reads it: its other names for search, and its
 * description (Phelim Birch wrote them for the topics' own rows, 20 Dec 2026).
 * @param {import('./statistics.mjs').Topic} t
 */
const topicOut = ({ scope: _scope, ...t }) => {
  const alt = altNames({ name: t.name, members: [] }, { irishNames: ALT.irishNames, mapIrish: () => undefined, oldIds: ALT.oldIds.get(t.id) || [], subjectIds: ALT.subjectIds });
  const about = descriptions.rows?.[t.id];
  const { sources, details: _lists, ...shown } = /** @type {{ sources?: unknown, details?: unknown }} */ (about || {});
  if (sources) aboutDoc.rows[t.id] = sources;
  return { ...t, ...(alt.length ? { alt } : {}), ...(about ? { about: describedBy(shown) } : {}) };
};
for (const s of source.series) {
  const recs = s.members.map((id) => ({ id, ...addMap(id) }));
  // A series of geographies treated as constant (townlands, like civil parishes) carries no
  // dates: its maps are not editions, and the year filter always shows them.
  const isUndated = (/** @type {string} */ id) => (Array.isArray(s.undated) ? s.undated.includes(id) : Boolean(s.undated));
  for (const r of recs) if (isUndated(r.id)) { r.date = ''; /** @type {MapOut} */ (out.maps[r.id]).date = ''; }
  if (s.arrangement === 'editions') recs.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  // A series spans the years of its editions, and of a version newer than its map (row-years.mjs).
  const mapYears = editionYears(recs.map((r) => ({ id: r.id, year: yearOfDate(r.date) })), s.variantOf);
  // The last year of a map of a span of years is in the row's span too. filter(Boolean) dropped the nulls.
  const moreYears = /** @type {number[]} */ (recs.map((r) => yearOfDate(r.dateEnd)).filter(Boolean));
  // A map of a span of years is in every year of it, so the year filter finds it in any of them.
  for (const r of recs) {
    const from = yearOfDate(r.date), to = yearOfDate(r.dateEnd);
    if (from && to && to > from) /** @type {MapOut} */ (out.maps[r.id]).years = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  }
  // A map drawn for more than one year (Fingal's polling stations, 2011 and 2016) is in each.
  for (const [id, more] of Object.entries(s.moreYears || {})) {
    // filter(Boolean) dropped the nulls
    /** @type {MapOut} */ (out.maps[id]).years = /** @type {number[]} */ ([...new Set([yearOfDate(/** @type {MapOut} */ (out.maps[id]).date), ...more].filter(Boolean))].sort());
    moreYears.push(...more);
  }
  // Unique across the catalogue: names no longer carry their scope ("Administrative Counties" is
  // a series for NI, the Republic and the island before partition), so a clash takes the scope.
  let slug = slugify(s.name) || s.id;
  if (slugsSeen.has(slug)) slug = `${slug}-${slugify(s.scope || s.id)}`;
  if (slugsSeen.has(slug)) slug = `${slug}-${slugify(s.id)}`;
  slugsSeen.add(slug);
  const provs = [...new Set(recs.flatMap((r) => r.provider || []))];
  // said once for the row: "the 1 Apr 1921, 1911 census and 1907-12 ... maps" (packages/core/src/credits.mjs)
  const derivedFrom = combinedDerivedFromLines(recs.flatMap((r) => r.derivedFrom || []));
  const statusCounts = recs.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), /** @type {Record<string, number>} */ ({}));
  // Variants (another scale, a council's excerpt) are labelled as a set member is, by what sets
  // them apart, and listed straight after the edition they are a version of.
  const variantOf = s.variantOf || {};
  const editions = recs.filter((r) => !variantOf[r.id]);
  /** @type {Member[]} */
  const members = [];
  // The editions still to be added count when deciding whether the row shows full dates.
  const rowDated = [...editions, ...(s.toBeAdded || []).map((id) => ({ date: dateOf(/** @type {MapRecord} */ (mapById.get(id))) }))];
  const rowShowsDates = rowDated.some((r) => r.date && rowDated.filter((x) => yearOfDate(x.date) === yearOfDate(r.date)).length > 1);
  for (const r of editions) {
    members.push({ id: r.id, label: editionLabel(s, r, editions, rowShowsDates) });
    for (const v of recs.filter((x) => variantOf[x.id] === r.id)) members.push({ id: v.id, label: editionLabel({ ...s, arrangement: 'set' }, v, recs), of: r.id });
  }
  if (s.arrangement === 'set') {
    for (const m of members) m.label = m.label.replace(/^\((1[5-9]\d\d|20\d\d)\)\s*—\s*(.+)$/, '$2 ($1)');
  }
  // Set members lose a prefix every one of them shares ("1990 — 2018 — pH" -> "pH").
  if (s.arrangement === 'set' && members.length > 1) {
    const parts = members.map((m) => m.label.split(' — '));
    let k = 0;
    while (parts.every((p) => p.length > k + 1 && p[k] === /** @type {string[]} */ (parts[0])[k])) k += 1;
    if (k) members.forEach((m, i) => { m.label = /** @type {string[]} */ (parts[i]).slice(k).join(' — '); });
  }
  // A variant's label drops the edition's year it repeats: "(1993) — OSNI 50k" -> "OSNI 50k".
  for (const m of members) if (m.of) m.label = m.label.replace(YEAR, '').replace(/^[\s()—–:-]+/, '').replace(/\(\s*\)/g, '').trim() || m.label;
  // A part placed as a map of its own, because its parent is hidden (source.hidden), is named as
  // its parent names it ("Northern Ireland"), not by its record's name ("Ireland").
  for (const m of members) {
    const parent = mapById.get(m.id)?.partOf;
    if (!parent || !hiddenIds.has(parent)) continue;
    const label = partsOf.get(parent)?.find((p) => p.id === m.id)?.label;
    if (label) { m.label = label; /** @type {MapOut} */ (out.maps[m.id]).name = label; }
  }
  // Two editions with one date (a national map and a council's copy) are told apart by who
  // published them, or failing that by name.
  /** @type {Map<string, Member[]>} */
  const byLabel = new Map();
  for (const m of members) if (!m.of) byLabel.set(m.label, [...(byLabel.get(m.label) || []), m]);
  for (const group of byLabel.values()) {
    if (group.length < 2) continue;
    const provs = group.map((m) => /** @type {MapOut} */ (out.maps[m.id]).provider?.[0] || '');
    const useProvider = provs.every(Boolean) && new Set(provs).size === group.length;
    group.forEach((m, i) => {
      const rec = /** @type {MapOut} */ (out.maps[m.id]);
      const name = editionLabel({ ...s, arrangement: 'set' }, { ...rec, name: /** @type {string} */ (rec.name).replace(YEAR, '').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim() }, recs);
      m.label = `${m.label} · ${useProvider ? provs[i] : (name || m.id)}`;
    });
  }
  // A map that also comes split by county elsewhere (`countiesFrom`: {map: map whose parts are
  // its counties}) lists those county maps as buttons of its own when the row is opened.
  for (const [mapId, from] of Object.entries(s.countiesFrom || {})) {
    // countiesFrom names a map whose parts are its labelled counties
    const counties = (partsOf.get(from) || []).map((p) => ({ id: p.id, label: /** @type {string} */ (p.label).replace(/^County\s+/i, '') }));
    if (counties.length && out.maps[mapId]) out.maps[mapId].counties = counties.sort((a, b) => a.label.localeCompare(b.label));
  }
  // What sets a main map apart from its versions (`versionLabels`: "Ungeneralised" beside
  // "Generalised 20m"), shown with its versions.
  for (const m of members) if (s.versionLabels?.[m.id]) m.version = /** @type {string} */ (s.versionLabels[m.id]);
  // A label the curator gives (catalogue.source.json `labels`) wins over a derived one.
  for (const m of members) if (s.labels?.[m.id]) m.label = /** @type {string} */ (s.labels[m.id]);
  // A map still in force is marked so; a map that goes by another name than the row's carries it.
  for (const m of members) {
    m.label = currentLabel(m.label, Boolean(s.current?.includes(m.id)));
    if (s.rowNames?.[m.id]) m.rowName = /** @type {string} */ (s.rowNames[m.id]);
  }
  // Where a statistic sits among its card's choices (statistics.mjs).
  for (const m of members) {
    const at = s.at?.[m.id];
    if (at) m.at = at;
    // Which of its row's measures it is (Religion: Catholic, Presbyterian ...); the first goes unsaid.
    const measure = s.measure?.[m.id];
    if (at && measure) m.measure = measure;
  }
  // Dates in labels follow the site's one form, "1 Apr 1969" (packages/core/src/date-format.mjs), whether they
  // came from a map's name ("01 April 1969") or a curator's label ("04/10/1920").
  for (const m of members) m.label = formatDatesInText(m.label);
  // A row's own note on one of its maps (why 2001 Wards sit with the census areas).
  for (const [id, note] of Object.entries(s.notes || {})) if (out.maps[id]) out.maps[id].note = note;
  for (const m of members) if (!/** @type {MapOut} */ (out.maps[m.id]).unit && /** @type {MapOut} */ (out.maps[m.id]).kind !== 'statistic') /** @type {MapOut} */ (out.maps[m.id]).unit = unitFor(s, m.id, m.label);
  /** @type {SeriesOut} */
  const entry = {
    id: s.id,
    slug,
    name: s.name,
    subject: s.subject,
    shelf: shelfOfSubject.get(s.subject),
    scope: s.scope || '',
    // A topic counted both north and south, whichever country is asked for.
    ...(s.scopes ? { scopes: s.scopes } : {}),
    // A series of statistics: its topics, their measures in order, and the measure each old measure
    // row's links open on. A topic has the description and other names its own row had.
    ...(s.topics ? { topics: s.topics.map(topicOut) } : {}),
    ...(s.measures ? { measures: s.measures } : {}),
    ...(s.shows ? { shows: s.shows } : {}),
    ...(s.formerly && Object.keys(s.formerly).length ? { formerly: s.formerly } : {}),
    // The curator's short credit for the collapsed row (credits.mjs shortRowCredit).
    ...(typeof s.credit === 'string' && s.credit.trim() ? { credit: s.credit.trim() } : {}),
    arrangement: s.arrangement,
    kind: kindOf(s, recs),
    members,
  };
  // Maps listed but not yet drawn, which a row shows on request ("52 to be added"), labelled
  // the way the series labels its own maps.
  const todoRecs = (s.toBeAdded || []).map((id) => ({ id, ...addMap(id) }));
  if (todoRecs.length) {
    if (s.arrangement === 'editions') todoRecs.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    entry.todo = todoRecs.map((r) => ({ id: r.id, label: formatDatesInText(s.labels?.[r.id] || editionLabel(s, r, [...editions, ...todoRecs], rowShowsDates)) }));
  }
  // One council's copy of a national map (`local`): kept off the row until a reader asks for
  // the local maps, labelled by the council the curator names.
  const localRecs = (s.local || []).map((id) => ({ id, ...addMap(id) }));
  for (const r of localRecs) if (isUndated(r.id)) { r.date = ''; /** @type {MapOut} */ (out.maps[r.id]).date = ''; }
  if (localRecs.length) {
    localRecs.sort((a, b) => String(s.labels?.[a.id] || a.name).localeCompare(String(s.labels?.[b.id] || b.name)));
    entry.local = localRecs.map((r) => ({ id: r.id, label: formatDatesInText(s.labels?.[r.id] || editionLabel({ ...s, arrangement: 'set' }, r, localRecs)), ...(s.localOf?.[r.id] ? { of: s.localOf[r.id] } : {}) }));
    for (const m of entry.local) if (!/** @type {MapOut} */ (out.maps[m.id]).unit) /** @type {MapOut} */ (out.maps[m.id]).unit = unitFor({ ...s, unitFromLabel: false }, m.id, m.label);
  }
  // The row's span, and whether it runs to the present (row-years.mjs).
  Object.assign(entry, rowYears({ maps: s.undated === true ? [] : mapYears, more: moreYears, todo: todoRecs.map((r) => yearOfDate(r.date)), range: s.range, current: Boolean(s.current?.length) }));
  if (s.ownNames) entry.ownNames = true;
  if (s.placesFrom) entry.placesFrom = s.placesFrom;
  // No count where the row's features are not things to count (Phelim Birch, 30 Nov and 2 Dec 2026).
  if (s.noCount) for (const m of [...members, ...(entry.local || [])]) /** @type {MapOut} */ (out.maps[m.id]).noCount = true;
  const t = recs.find((r) => r.thumb)?.thumb || todoRecs.find((r) => r.thumb)?.thumb;
  if (t) entry.thumb = t;
  const c = members.map((x) => out.maps[x.id]?.color).find(Boolean) || todoRecs.map((r) => r.color).find(Boolean);
  if (c) entry.color = c;
  if (provs.length) entry.provider = provs;
  if (derivedFrom.length) entry.derivedFrom = derivedFrom;
  // A row whose maps have different makers credits each maker with its own maps' derived-from
  // lines, in the row's order; a one-map group names its edition (packages/core/src/credits.mjs).
  const credits = rowCreditGroups(members.map((m) => {
    const rec = /** @type {MapOut} */ (out.maps[m.id]);
    return { provider: rec.provider, derivedFrom: rec.derivedFrom, label: s.arrangement === 'editions' && !m.of ? `${m.label} edition` : '' };
  }));
  if (credits.length) entry.credits = credits;
  if (!recs.length) entry.status = { placeholder: todoRecs.length };
  else if (statusCounts['ready'] !== recs.length) entry.status = statusCounts;
  if (s.aliases?.length) entry.aliases = s.aliases;
  const alt = s.topics ? [] : altNames(entry, { irishNames: ALT.irishNames, mapIrish: (id) => ALT.overlay[id]?.ga, oldIds: ALT.oldIds.get(s.id) || [], subjectIds: ALT.subjectIds });
  if (alt.length) entry.alt = alt;
  if (s.description) entry.description = s.description;
  // A row's source lists are not in the pane: they go with the maps' descriptions (map-about.json).
  const rowAbout = s.topics ? undefined : descriptions.rows?.[s.id];
  if (rowAbout) {
    // Its sources and details are its maps' (aboutMaps below).
    const { sources: _sources, details: _lists, ...shown } = /** @type {{ sources?: unknown, details?: unknown }} */ (rowAbout);
    if (Object.keys(shown).length) entry.about = describedBy(shown);
  }
  // Its table; the credit is the row's own (`by`), never the descriptions' author by default.
  if (rowFacts[s.id]) entry.about = rowFacts[s.id];
  seriesOut.push(entry);
}
/** The tab a kind's rows are under (data/registries/catalogue-kinds.json). @param {string} kind */
const sectionLabelOfKind = (kind) => CATALOGUE_KINDS.kinds.find((/** @type {{ id: string }} */ k) => k.id === kind)?.sectionLabel || kind;
// Rows that share a name are told apart wherever one of their maps is named (Phelim Birch, 27 Nov 2026).
// A topic of the statistics stands for its series there, as its maps go by its name.
const topics = source.series.flatMap((s) => (s.topics || []).map((/** @type {import('./statistics.mjs').Topic} */ t) => ({ id: t.id, name: t.name, scope: t.scope, section: sectionLabelOfKind('Statistics'), until: undefined })));
const fullNameOf = fullNames([...topics, ...seriesOut.filter((s) => s.members.length && !s.topics).map((s) => ({ id: s.id, name: s.name, scope: s.scope, section: sectionLabelOfKind(s.kind), until: s.present ? undefined : s.years?.[1] }))]);
for (const s of seriesOut) {
  const full = s.topics ? undefined : fullNameOf.get(s.id);
  if (full) s.fullName = full;
  for (const t of s.topics || []) { const name = fullNameOf.get(t.id); if (name) t.fullName = name; }
}
for (const sub of source.subjects) for (const id of sub.toBeAdded || []) addMap(id);

// ------------------------------------------------------------------ elections
// The order of the body list: the election-bodies registry's catalogueOrder; a body it does not
// list follows, alphabetically.
const ELECTION_BODY_ORDER = ELECTION_BODIES.groups.catalogueOrder;
// The pre-1973 Northern Ireland council rounds are listed one entry a year, "1946 Northern Ireland
// local elections" (packages/map/src/ni-local-groups.mjs); a round's own key still finds its year (people's
// contests, constituency search).
const niLocalGroups = groupNiLocalRounds(elections);
/** @type {Map<string, string>} */
const niLocalGroupOfRound = new Map();
for (const [year, rounds] of niLocalGroups) for (const round of rounds) niLocalGroupOfRound.set(round.key, niLocalGroupKey(year));
const niLocalThumb = ['admin-areas-1930-04-01', 'ded-1930-04-01', 'county-ed-1924-06-20', 'counties-ni-1915'].find((id) => thumbs.has(id));
const niLocalGroupRecords = [...niLocalGroups].map(([year, rounds]) => {
  const group = buildNiLocalGroupEntry(year, rounds);
  /** @type {ElectionOut} */
  const rec = {
    key: group.key,
    title: group.displayTitle,
    body: group.body,
    bodySlug: group.bodySlug,
    date: group.date,
    kind: 'general',
    seats: group.councilCount,
    subtitle: group.displaySubtitle,
    // Before 1921, "Irish local elections": the island's year.
    scope: isIrelandLocalYear(year) ? 'Ireland' : 'Northern Ireland',
  };
  const thumb = isIrelandLocalYear(year) && thumbs.has('administrative-counties-1899') ? 'administrative-counties-1899' : niLocalThumb;
  if (thumb) rec.thumb = thumb;
  // The owner's description of the round, under its key (ni-local__1949), or its results text.
  describeElection(rec);
  return rec;
});
const electionsOut = [...elections.filter((e) => !isNiLocalCouncilRound(e)).map((e) => {
  /** @type {ElectionOut} */
  const rec = {
    key: e.key,
    title: e.displayTitle || `${e.date} ${e.body}`,
    body: e.body,
    bodySlug: e.bodySlug,
    date: e.date,
    kind: e.isByElection ? 'by-election' : (e.kind || 'general'),
    seats: e.totalConstituencies || (e.constituencies || []).length,
  };
  if (e.contestType && e.contestType !== 'election') rec.contestType = e.contestType;
  if (e.layerId) rec.layerId = e.layerId;
  if (e.sourceMapId) rec.sourceMapId = e.sourceMapId;
  if (e.bodyGroup) rec.bodyGroup = e.bodyGroup;
  if (e.placeholder || e.loadable === false) rec.mapless = true;
  if (e.displaySubtitle) rec.subtitle = e.displaySubtitle;
  describeElection(rec);
  // Where it was held: Westminster elections before 1922 were all-Ireland ones.
  // The 1918 general election, filed as the first Dail's, was an all-island Westminster election.
  // A body data/registries/election-bodies.json describes says where its elections were held
  // (the Dáil's, after its first, which is placed by its date before the registry is asked).
  rec.scope = (e.bodySlug === 'dail-eireann' && String(e.date) < '1921-05-03' ? 'Ireland' : jurisdictionLabel(electionBody(ELECTION_BODIES, e.bodySlug))) || (
    ['dail-eireann', 'ireland-referendum', 'ireland-local', 'ireland-european', 'ireland-president'].includes(e.bodySlug) ? 'Republic of Ireland'
    // Partition took effect on 3 May 1921: the Westminster by-elections after it (Mid Down, West
    // Down, South Londonderry, and Belfast Duncairn, Mid Armagh and North Down on 23 June) were
    // all for Northern Ireland seats.
    : e.bodySlug === 'house-of-commons-of-the-united-kingdom' && String(e.date) < '1921-05-03' ? 'Ireland' : 'Northern Ireland');
  // The map the election is drawn on, for its thumbnail.
  // get(undefined) is just a miss
  const own = [e.sourceMapId, e.layerId, mapById.get(/** @type {string} */ (e.sourceMapId))?.cloneOf].find((id) => id && thumbs.has(id));
  if (own) rec.thumb = own;
  return rec;
}), ...niLocalGroupRecords].sort(compareElectionsNewestFirst);
// An election with no map of its own (results only) borrows the thumbnail of the nearest election
// of the same body that has one, as today's pane does from a hand-kept table.
{
  /** @type {Map<string, ElectionOut[]>} */
  const byBody = new Map();
  for (const e of electionsOut) if (e.thumb) byBody.set(e.bodySlug, [...(byBody.get(e.bodySlug) || []), e]);
  const t = (/** @type {unknown} */ d) => Date.parse(String(d).slice(0, 10)) || 0;
  for (const e of electionsOut) {
    if (e.thumb) continue;
    const near = (byBody.get(e.bodySlug) || []).reduce((best, x) => (!best || Math.abs(t(x.date) - t(e.date)) < Math.abs(t(best.date) - t(e.date)) ? x : best), /** @type {ElectionOut | null} */ (null));
    if (near) { e.thumb = near.thumb; e.thumbBorrowed = true; }
  }
}
// The grouped entries (data/registries/election-bodies.json groups.groupedElections,
// packages/map/src/election-groups.mjs): one row standing for several elections that open together
// on one map, each keeping its own results (the European elections in the Republic and Northern
// Ireland of a year, the 2019 mayoral plebiscites). The row takes its members' places; their keys
// count under it (people's contests, constituency search); their records and pages are unchanged.
/** @type {Map<string, string>} */
const groupOfElection = new Map();
{
  // A member's text may be in electionTexts (describeElection): the entry's is built from it all the same.
  const rowsByKey = new Map(electionsOut.map((e) => [e.key, e.described ? { ...e, about: electionTexts[e.key] } : e]));
  for (const group of ELECTION_GROUPS) {
    const row = catalogueGroupRow(group, /** @type {Map<string, import('@civgraph/map/election-groups.mjs').GroupMemberRow>} */ (/** @type {unknown} */ (rowsByKey)));
    if (!row) continue;
    for (const member of row.members) groupOfElection.set(member.key, row.key);
    const seats = row.members.reduce((n, member) => n + (rowsByKey.get(member.key)?.seats || 0), 0);
    /** @type {ElectionOut} */
    const rec = { ...row, seats };
    // Where a member's text is read when it is opened, so is the entry's, under the entry's key: the
    // members are not listed, so nothing would ask for theirs.
    const later = row.members.filter((member) => rowsByKey.get(member.key)?.described);
    if (later.length && row.about) {
      delete rec.about;
      rec.described = true;
      electionTexts[row.key] = /** @type {import('../../lib/election-about.mjs').ElectionAbout} */ (row.about);
      for (const member of later) delete electionTexts[member.key];
    }
    electionsOut.push(rec);
  }
  const kept = electionsOut.filter((e) => !groupOfElection.has(e.key)).sort(compareElectionsNewestFirst);
  electionsOut.splice(0, electionsOut.length, ...kept);
}
// Constituency names -> elections, so a search for "Dungannon" finds the elections it was fought in.
/** @type {Record<string, string[]>} */
const contestIndex = {};
for (const e of elections) {
  for (const c of new Set(e.constituencies || [])) {
    const k = String(c).trim();
    if (!k) continue;
    const key = niLocalGroupOfRound.get(e.key) || groupOfElection.get(e.key) || e.key;
    if (!(contestIndex[k] ||= []).includes(key)) contestIndex[k].push(key);
  }
}
const bodies = [...new Set(electionsOut.map((e) => e.bodySlug))].sort((a, b) => {
  const ia = ELECTION_BODY_ORDER.indexOf(a); const ib = ELECTION_BODY_ORDER.indexOf(b);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
// slug was taken from electionsOut, so find() hits
}).map((slug) => ({ slug, name: /** @type {ElectionOut} */ (electionsOut.find((e) => e.bodySlug === slug)).body, count: electionsOut.filter((e) => e.bodySlug === slug).length }));

// ------------------------------------------------------------------ places
// Named features (wards, districts, townlands...) with their maps and boxes, for place search.
/** @type {string[]} */
const placeMaps = [];
/** @type {Map<string, number>} */
const placeMapIndex = new Map();
/** @type {(string | number | undefined)[][]} */
const places = [];
for (const f of spatial.features || []) {
  if (!f.name || !f.mapId || !Array.isArray(f.bbox) || !out.maps[f.mapId]) continue;
  if (!placeMapIndex.has(f.mapId)) { placeMapIndex.set(f.mapId, placeMaps.length); placeMaps.push(f.mapId); }
  places.push([String(f.name).trim(), placeMapIndex.get(f.mapId), ...f.bbox.map((n) => Math.round(n * 1000) / 1000)]);
}

// ------------------------------------------------------------------ redirects from today's cards
// The current pane's anchors (#flat-card-<id>) keep working: each card points to the series that
// holds most of its maps. Cards are read from the UI controller's flat view only for this.
/** @type {Record<string, string>} */
const redirects = {};
try {
  // The cards are in the flat view's render, split out of ui-controller.js (R8a, 5 Dec 2026).
  const ui = readFileSync(rel('packages/map/src/ui/flat-view-render.js'), 'utf8');
  /** @type {Map<string, string[]>} */
  const classes = new Map((read('data/database/maps.json').classes || []).map((/** @type {{ id: string, maps?: string[] }} */ c) => [c.id, c.maps || []]));
  /** @type {Map<string, string>} */
  const seriesOfMap = new Map();
  for (const s of seriesOut) for (const m of s.members) seriesOfMap.set(m.id, s.id);
  // A card whose maps are all hidden points to the row their `hidden` entries send them to (a
  // duplicate: the row of the copy kept).
  /** @type {Map<string, string>} */
  const hiddenTo = new Map();
  for (const h of source.hidden || []) {
    const to = h.to && (seriesOfMap.get(h.to) || (seriesOut.some((s) => s.id === h.to) ? h.to : ''));
    if (to) hiddenTo.set(h.id, to);
  }
  for (const m of ui.matchAll(/\{\s*id:\s*'(flat-[a-z0-9-]+)'[^{}]*?\}/g)) {
    const body = m[0];
    const ids = [...(body.match(/mapIds:\s*\[([^\]]*)\]/)?.[1] || '').matchAll(/'([a-z0-9-]+)'/g)].map((x) => /** @type {string} */ (x[1]));
    for (const c of (body.match(/classIds:\s*\[([^\]]*)\]/)?.[1] || '').matchAll(/'([a-z0-9-]+)'/g)) ids.push(...(classes.get(/** @type {string} */ (c[1])) || []));
    /** @type {Map<string, number>} */
    const tally = new Map();
    for (const id of ids) { const s = seriesOfMap.get(id); if (s) tally.set(s, (tally.get(s) || 0) + 1); }
    if (!tally.size) for (const id of ids) { const s = hiddenTo.get(id); if (s) tally.set(s, (tally.get(s) || 0) + 1); }
    const best = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best) redirects[/** @type {string} */ (m[1])] = best[0];
  }
} catch { /* redirects are a convenience */ }

// ------------------------------------------------------------------ people
// Everyone who stood in an election here, from the Browse pages' person index
// (data/browse/person-shards, about 42 MB), boiled down to what search shows and does: name and
// its other forms, main party and constituency, years, contests stood and won, and each contest
// as [election (an index into `elections`), constituency, elected 0/1, party if not the main one].
// A row is [id, name, party, constituency, firstYear, lastYear, stood, elected, contests,
// otherNames?, slug?]; the slug (their Browse page) is given only when it is not name-id.
// The person cards come from the records database (tmp/records/civgraph-records.sqlite, in source
// order) when it has been built, else from the Browse person shards as before.
/** @returns {PersonCard[] | null} */
function personCards() {
  if (existsSync(RECORDS_DB)) {
    const db = openSqliteHandle(RECORDS_DB, { readOnly: true });
    try {
      return db.prepare('SELECT card FROM person_cards ORDER BY ord').all().map((r) => JSON.parse(/** @type {string} */ (r['card']))); // the card column holds JSON text
    } finally {
      db.close();
    }
  }
  const dir = rel(path.join(BROWSE_DIR, 'person-shards'));
  if (!existsSync(dir)) return null;
  return readdirSync(dir).filter((x) => /^persons-\d+\.json$/.test(x)).sort()
    .flatMap((f) => /** @type {{ items?: PersonCard[] }} */ (JSON.parse(readFileSync(path.join(dir, f), 'utf8'))).items || []);
}

const peopleDoc = (() => {
  const cards = personCards();
  if (!cards) return null;
  /** @type {string[]} */
  const parties = [];
  /** @type {string[]} */
  const constituencies = [];
  /** @type {Map<string, number>} */
  const partyIndex = new Map();
  /** @type {Map<string, number>} */
  const placeIndex = new Map();
  const at = (/** @type {string[]} */ table, /** @type {Map<string, number>} */ index, /** @type {string} */ v) => {
    if (!v) return -1;
    if (!index.has(v)) { index.set(v, table.length); table.push(v); }
    return index.get(v);
  };
  const electionIndex = new Map(electionsOut.map((e, i) => [e.key, i]));
  // A council round's contest counts under its year's entry.
  for (const [roundKey, groupKey] of niLocalGroupOfRound) {
    // has() is checked in the same statement
    if (electionIndex.has(groupKey)) electionIndex.set(roundKey, /** @type {number} */ (electionIndex.get(groupKey)));
  }
  // A grouped election's contest counts under its entry.
  for (const [memberKey, groupKey] of groupOfElection) {
    if (electionIndex.has(groupKey)) electionIndex.set(memberKey, /** @type {number} */ (electionIndex.get(groupKey)));
  }
  /** @type {PersonRow[]} */
  const people = [];
  {
    for (const p of cards) {
      const party = p.parties?.[0]?.name || '';
      const contests = (p.elections || []).filter((e) => electionIndex.has(e.key)).map((e) => {
        const c = [electionIndex.get(e.key), at(constituencies, placeIndex, e.constituency || ''), e.elected ? 1 : 0];
        if (e.party && e.party !== party) c.push(at(parties, partyIndex, e.party));
        return c;
      });
      /** @type {PersonRow} */
      const row = [String(p.id), p.name, at(parties, partyIndex, party), at(constituencies, placeIndex, p.constituencies?.[0]?.name || ''),
        p.firstYear || 0, p.lastYear || 0, p.totals?.stood ?? contests.length, p.totals?.elected ?? contests.filter((c) => c[2]).length, contests];
      const others = [...new Set((p.names || []).map((n) => n.name).filter((n) => n && slugify(n) !== slugify(p.name)))];
      const slug = p.slug && p.slug !== `${slugify(p.name)}-${p.id}` ? p.slug : '';
      if (others.length || slug) row.push(others);
      if (slug) row.push(slug);
      people.push(row);
    }
  }
  return { schemaVersion: 1, parties, constituencies, people };
})();

// ------------------------------------------------------------------ links to maps without a row
// A link to one map (Browse's "open on the map", #layers=<id>) opens that map's row. A map still
// to be added opens its row with the maps to come showing; a hidden map opens the row of the map
// it is part of, a version of or the source of (or the row its `hidden` entry names in `to`, or
// the catalogue view in `route`: Roscommon's local results go to the Irish local elections).
/** @type {Record<string, MapLink>} */
const mapLinks = {};
// The hidden maps whose link opens a map on another subject: a copy of that map's areas in
// another category (records.mjs otherSubject: the referendums counted by Westminster constituency
// open the constituency map). A link to one still opens that row; its Details page stays its own
// (row-model.mjs detailHolders; owner, 21 Nov 2026).
/** @type {string[]} */
const ownDetails = [];
/** @type {Map<string, MapLink>} */
const rowOfMap = new Map();
for (const s of seriesOut) for (const m of [...s.members, ...(s.local || [])]) rowOfMap.set(m.id, { series: s.id, map: m.id });
for (const s of seriesOut) for (const m of s.members) {
  for (const p of [...(out.maps[m.id]?.parts || []), ...(out.maps[m.id]?.counties || [])]) if (!rowOfMap.has(p.id)) rowOfMap.set(p.id, { series: s.id, map: m.id });
}
for (const s of seriesOut) for (const t of s.todo || []) mapLinks[t.id] = { series: s.id, todo: true };
const holderOf = (/** @type {string} */ id) => {
  for (const [pid, m] of mapById) {
    if (pid !== id && ((m.variants || []).some((v) => v.id === id) || (partsOf.get(pid) || []).some((p) => p.id === id)) && rowOfMap.has(pid)) return rowOfMap.get(pid);
  }
  const own = mapById.get(id);
  for (const k of [own?.parentId, own?.cloneOf, own?.aliasOf]) {
    if (!k || !rowOfMap.has(k)) continue;
    if (otherSubject(own, mapById.get(String(k)))) ownDetails.push(id);
    return rowOfMap.get(k);
  }
  for (const s of source.series) for (const [main, from] of Object.entries(s.countiesFrom || {})) if (from === id && rowOfMap.has(main)) return rowOfMap.get(main);
  return null;
};
for (const h of source.hidden || []) {
  const to = h.to ? (rowOfMap.get(h.to) || (seriesOut.some((s) => s.id === h.to) ? { series: h.to } : null)) : holderOf(h.id);
  if (h.route) mapLinks[h.id] = { route: h.route };
  else if (to) mapLinks[h.id] = to;
}

// ------------------------------------------------------------------ write
const catalogue = {
  schemaVersion: 1,
  about: 'Built by scripts/build/catalogue/build-catalogue.mjs from data/catalogue/catalogue.source.json; do not edit.',
  shelves: source.shelves,
  subjects: source.subjects.map((s) => ({ id: s.id, name: s.name, kind: s.kind, shelf: shelfOfSubject.get(s.id), series: s.series, toBeAdded: s.toBeAdded || [], ...(s.categories ? { categories: s.categories } : {}), ...(s.tables ? { tables: s.tables } : {}), ...(s.areas ? { areas: s.areas.map((a) => [a.name, a.official, a.size]) } : {}) })),
  series: seriesOut,
  maps: out.maps,
  elections: electionsOut,
  electionBodies: bodies,
  contestIndex,
  electionTexts,
  redirects,
  mapLinks,
  ownDetails: ownDetails.filter((id) => mapLinks[id]?.map).sort(),
  // A merged row's old id -> the row it went into, so old series/<id> links keep working
  // (the pane follows chains; check:catalogue fails on a loop or a redirect to no row).
  seriesRedirects: source.seriesRedirects || {},
};
const placesDoc = { schemaVersion: 1, maps: placeMaps, places };
// What a map's Details page shows of Phelim Birch's document: the description of its heading, the
// one list of sources with ours that add something (scripts/lib/map-sources.mjs), and what their details
// list settles (map-details.mjs). A map goes in only when it is in the pane.
const verdicts = read('data/catalogue/reference-verdicts.json').verdicts;
/** @typedef {import('../../lib/map-sources.mjs').Description} Described */
/** @typedef {import('../../lib/map-sources.mjs').DetailList} DetailList */
const texts = /** @type {{ rows: Record<string, Described>, maps: Record<string, Described> }} */ ({ rows: descriptions.rows || {}, maps: descriptions.maps || {} });
const listed = mapSources({ rows: seriesOut.filter((s) => !s.topics), descriptions: texts, references: (id) => /** @type {{ references?: import('../../lib/map-sources.mjs').Reference[] } | undefined} */ (mapById.get(id))?.references || [], verdicts });
/** Where their details lists and our records differ, for the owner (--details-report <file>). @type {import('./map-details.mjs').Difference[]} */
const detailDifferences = [];
/** The field of each layer that holds its Irish names (npm run i18n:build), which its labels' second line reads. @type {Record<string, string>} */
const irishFields = existsSync(rel('site/assets/i18n/place-name-fields.json')) ? read('site/assets/i18n/place-name-fields.json').layers || {} : {};
/** A provider by any name the registry has for it, the full one included. @type {Map<string, string>} */
const providerIds = new Map(loadRegistry('providers').providers.flatMap((/** @type {{ id: string, name: string, full: string, aliases?: string[] }} */ p) => [p.name, p.full, ...(p.aliases || [])].map((n) => [n, p.id])));
// The names Phelim Birch's document has for two of them.
for (const b of read('data/intake/phelim-description-heading-matches.json').bodies) providerIds.set(b.name, b.provider);
const providerKey = (/** @type {string} */ name) => providerIds.get(name) || name.toLowerCase();
/** The fields a map is labelled by, from its layer. @param {string} id */
const labelFieldsOf = (id) => {
  const layer = /** @type {{ id?: string, labelProperty?: string } | undefined} */ (layerBySource.get(id));
  const english = String(layer?.labelProperty || /** @type {{ labelProperty?: string } | undefined} */ (mapById.get(id))?.labelProperty || '');
  const irish = (layer?.id && irishFields[layer.id]) || '';
  return { english, irish: irish === english ? '' : irish };
};
/** Each short id given out, and to what. @type {Map<string, string>} */
const shortTaken = new Map();
/** How often each ID held back as doubled (source.doubledIds) is really in his document. @type {Map<string, number>} */
const doubledSeen = new Map();
for (const s of seriesOut) {
  if (s.topics) continue;
  const row = texts.rows[s.id];
  // A local map is a Member without the fields a row's own maps carry (a row name among them).
  const members = /** @type {Member[]} */ ([...s.members, ...(s.local || [])]);
  // Their IDs, for short links and the names of files (shortIds).
  const short = shortIds({ row, members, headings: texts.maps });
  for (const [id, of] of /** @type {[string, string][]} */ ([...(short.row ? [[short.row, `row ${s.id}`]] : []), ...[...short.maps].map(([map, id]) => [id, map])])) {
    // One the document gives to two maps is no address of either until he says whose it is.
    if (source.doubledIds?.[id]) { doubledSeen.set(id, (doubledSeen.get(id) || 0) + 1); continue; }
    if (shortTaken.has(id)) throw new Error(`the ID ${id} of Phelim Birch's document names both ${shortTaken.get(id)} and ${of}`);
    shortTaken.set(id, of);
  }
  if (short.row && shortTaken.has(short.row)) s.shortId = short.row;
  for (const [map, id] of short.maps) if (shortTaken.has(id)) /** @type {MapOut} */ (out.maps[map]).shortId = id;
  const trail = [sectionLabelOfKind(s.kind), source.shelves.find((x) => x.id === s.shelf)?.name || '', s.fullName || s.name].join(' › ');
  for (const list of row?.details || []) {
    if (list.fields['dates']) detailDifferences.push(...settleCategory(list, { id: s.id, slug: s.slug, years: s.years, present: Boolean(s.present), scope: s.scope, by: /** @type {Described} */ (describedBy(row)).by || '', links: (row?.links || []).map((l) => l.url) }));
  }
  members.forEach((m, i) => {
    const heading = texts.maps[m.id];
    const base = listed.maps.get(m.id)?.base;
    const own = heading || (base ? texts.maps[base] : undefined);
    const lists = [...(heading?.details || []).filter((d) => (d.map || m.id) === m.id), ...(base ? texts.maps[base]?.details || [] : []).filter((d) => d.map === m.id),
      ...(row?.details || []).filter((d) => !d.fields['dates'] && (d.map ? d.map === m.id : i === 0))];
    const { sources = [], further = [], downloads = [], ours } = listed.maps.get(m.id) || {};
    /** @type {import('./map-details.mjs').DetailsOut | undefined} */
    let details;
    if (lists[0]) {
      // The name his list gives the map, on its Details page, in the layers panel and the legend (mapTitle).
      const ownTitle = members.length === 1 ? m.rowName || s.fullName || s.name : s.ownNames ? m.label : `${m.rowName || s.fullName || s.name}, ${m.label}`;
      const title = formatDatesInText(wordsOf(lists[0].fields['name']));
      if (title && !/\?/.test(title) && !source.titlesHeld?.[m.id] && title !== ownTitle) m.title = title;
      const rec = /** @type {MapOut} */ (out.maps[m.id]);
      const record = /** @type {MapRecord} */ (mapById.get(m.id));
      const rights = mapRights(/** @type {import('../../lib/map-licence.mjs').MapRightsFields} */ (record), resolveLicence);
      const settled = settleDetails(lists[0], {
        id: m.id,
        name: m.title || ownTitle,
        date: rec.date,
        provider: rec.provider || [],
        section: trail,
        extent: s.scope,
        labels: labelFieldsOf(m.id),
        // His list asks for a count or not, whatever the row shows (its "noCount" is the row's).
        features: rec.features || null,
        unit: rec.unit || s.name,
        licences: rights.licence ? [{ name: rights.licence.name, ...(rights.licence.url ? { url: rights.licence.url } : {}) }] : rights.licences.map((l) => ({ name: l.name, ...(l.url ? { url: l.url } : {}), credit: l.credit })),
        links: (row?.links || []).map((l) => l.url),
      }, { providerKey, months: MONTH_NAMES });
      details = settled.details;
      detailDifferences.push(...settled.differences);
    }
    // What the first load needs of it: its creator where that is not its providers' names as they stand
    // (credits.mjs mapCredit), and that its description takes its date's and its note's place in the row.
    const drawn = /** @type {MapOut} */ (out.maps[m.id]);
    if (details?.creator && (drawn.derivedFrom || details.creator !== (drawn.provider || []).join(', '))) drawn.creator = details.creator;
    if (own?.text?.length) { drawn.described = true; delete drawn.note; }
    // Facts of the record that its Details page keeps whatever its description says (owner, 26 Dec 2026).
    // The "Changes made" row was removed at Phelim Birch's request (owner approved, 29 Dec 2026).
    const held = /** @type {MapRecord | undefined} */ (mapById.get(m.id));
    const facts = {
      ...(held?.unlocated ? { unlocated: { ...held.unlocated, unit: details?.count?.unit || out.maps[m.id]?.unit || s.name } } : {}),
    };
    if (!own && !sources.length && !downloads.length && !details && !Object.keys(facts).length) return;
    aboutDoc.maps[m.id] = {
      ...(own ? /** @type {object} */ (describedBy({ text: own.text, ...(own.refs ? { refs: own.refs } : {}) })) : { text: [] }),
      ...(sources.length ? { sources } : {}), ...(further.length ? { further } : {}), ...(downloads.length ? { downloads } : {}), ...(ours ? { ours } : {}), ...(details ? { details } : {}), ...facts,
    };
  });
}
for (const id of Object.keys(source.doubledIds || {})) if ((doubledSeen.get(id) || 0) < 2) throw new Error(`the ID ${id} is no longer doubled in Phelim Birch's document: take it out of doubledIds`);
// A map whose row the pane does not list, or a topic's, keeps its own description.
for (const [id, own] of Object.entries(descriptions.maps || {})) {
  if (out.maps[id] && !aboutDoc.maps[id]) aboutDoc.maps[id] = describedBy({ text: own.text, ...(own.refs ? { refs: own.refs } : {}), ...(own.sources ? { sources: own.sources } : {}) });
}
const detailsReport = process.argv.indexOf('--details-report');
if (detailsReport > 0) writeFileSync(String(process.argv[detailsReport + 1]), `${JSON.stringify({ differences: detailDifferences, shared: listed.shared }, null, 1)}\n`);
/** @type {[string, unknown][]} */
const files = [['data/catalogue/catalogue.json', catalogue], ['data/catalogue/places.json', placesDoc], ['data/catalogue/map-about.json', aboutDoc]];
if (peopleDoc) files.push(['data/catalogue/people.json', peopleDoc]);
files.push(['site/_redirects', withShortLinks(readFileSync(rel('site/_redirects'), 'utf8'), shortLinks(seriesOut, out.maps))]);
let stale = false;
for (const [p, doc] of files) {
  // The redirects are text already.
  const text = typeof doc === 'string' ? doc : JSON.stringify(doc) + '\n';
  if (CHECK) {
    if (!existsSync(rel(p)) || readFileSync(rel(p), 'utf8') !== text) { console.error(`stale: ${p}`); stale = true; }
  } else writeFileSync(rel(p), text);
}
if (CHECK && stale) process.exit(1);
console.log(JSON.stringify({
  shelves: catalogue.shelves.length, subjects: catalogue.subjects.length, series: seriesOut.length,
  maps: Object.keys(out.maps).length, withThumb: Object.values(out.maps).filter((m) => m.thumb).length,
  withBounds: Object.values(out.maps).filter((m) => m.bounds).length, elections: electionsOut.length,
  places: places.length, redirects: Object.keys(redirects).length, people: peopleDoc?.people.length || 0,
  bytes: { catalogue: JSON.stringify(catalogue).length, places: JSON.stringify(placesDoc).length, people: peopleDoc ? JSON.stringify(peopleDoc).length : 0 },
}));
