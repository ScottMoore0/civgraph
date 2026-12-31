// @ts-check
/**
 * What the Downloads page (site/pages/downloads.html) and the combined files offer, worked out from
 * the catalogue: the maps by licence and the statistics' tables by licence. Nothing here is typed
 * by hand: a map's licence is mapRights() (scripts/lib/map-licence.mjs), as the Browse map page
 * and the licence notes read it, and a statistic's is its source's own.
 *
 * Which maps are offered:
 *   - a map a visitor can open on the site (open-maps.mjs) with a file of its own on the public bucket, under a recorded licence; or
 *   - one whose rights the owner has confirmed although its publisher named no licence
 *     (config/map-rights-confirmed.json), in a group of its own that says so.
 * A visible map with a file and neither (data/database/map-licence-pending.json, and the maps whose
 * licence is left blank on purpose) is listed in `withheld`, with its page and no file; so is one
 * whose publisher's terms are narrower than the licence the catalogue gives (NARROWER). A map the
 * site does not open is not listed at all, nor is a part of a map that the catalogue keeps out. Pure: the callers read the files.
 */
import { SITE } from '@civgraph/config/node';
import { mapRights } from '../map-licence.mjs';

/**
 * The flood maps under CC BY-NC-ND 4.0 (Office of Public Works, Geological Survey Ireland): whether
 * our converted copies are offered for download, or their publishers' own files, is the owner's to
 * say (asked 28 Dec 2026), so the Downloads page offers none of them until he does.
 */
export const NARROWER = new Set([
  'community-scale-coastal-flood-extents-high-end-future-scenario',
  'community-scale-coastal-flood-extents-mid-range-future-scenario',
  'community-scale-flood-model-nodes-current-scenario',
  'opw-nifm-river-flood-extents-current',
  'opw-coastal-flood-extents-2021-current',
  'gsi-groundwater-flooding-low',
  'gsi-groundwater-flooding-medium',
]);

/** The public bucket, behind the CDN. */
export const BUCKET = `${SITE.dataOrigin}/`;

/**
 * @typedef {import('../map-licence.mjs').MapRightsFields & {
 *   id: string, name?: unknown, slug?: unknown, hidden?: unknown, provider?: unknown, date?: unknown,
 *   files?: unknown, downloads?: unknown, variants?: unknown }} CatalogueMap
 * @typedef {{ url: string, format: string, label: string, whole?: true }} DownloadFile  one file: its address, its format and, for a part of a map, which part; `whole`: the one file of a map that also has a file a part
 * @typedef {{ id: string, title: string, page: string, credit: string[], date: string, files: DownloadFile[] }} MapDownload
 * @typedef {{ name: string, url?: string }} LicenceName
 * @typedef {{ key: string, licences: LicenceName[], maps: MapDownload[] }} MapGroup  maps under one licence, or under the same set of them
 * @typedef {{ groups: MapGroup[], confirmed: MapDownload[], withheld: MapDownload[] }} MapDownloads
 */

/** @param {unknown} value @returns {string} */
const text = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : typeof value === 'number' ? String(value) : '');

/** @param {unknown} value @returns {Record<string, unknown>} */
const record = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? /** @type {Record<string, unknown>} */ (value) : {});

/** The file formats a map is offered in, by the catalogue's field. */
const FORMATS = Object.freeze({ fgb: 'FlatGeobuf', geojson: 'GeoJSON', shp_zip: 'Shapefile' });

/**
 * Files a map's list still names beside the corrected copy that took their place, which is the one
 * offered: Paddy Matthews's files as he made them, linked from the map's own page.
 */
export const REPLACED = new Set(['UlsterElectoralDivisions1911.fgb', 'Leinster1926EDs.fgb'].map((name) => `${BUCKET}data/maps/electoral-divisions/${name}`));

/** A file's key on the bucket, without its query. @param {string} url */
export const bucketKey = (url) => decodeURIComponent(url.slice(BUCKET.length).split(/[?#]/)[0] || '');

/**
 * A map's own files on the public bucket: each address once, its parts' files after its own.
 * `downloads` has two shapes: an address a format, or a list of { label, url, type, whole }. From a
 * list come the map files (its orders and lookup tables are on the map's page) that are not a
 * closed part's; the file of the whole map goes first.
 * @param {CatalogueMap} map
 * @param {import('./open-maps.mjs').OpenMaps['parts']} openParts
 * @returns {DownloadFile[]}
 */
export function mapFiles(map, openParts) {
  /** @type {DownloadFile[]} */
  const out = [];
  const seen = new Set();
  const add = (/** @type {unknown} */ value, /** @type {string} */ format, /** @type {string} */ label) => {
    const url = text(value);
    if (!url.startsWith(BUCKET) || seen.has(url)) return;
    seen.add(url);
    out.push({ url, format, label });
  };
  const listed = (Array.isArray(map.downloads) ? map.downloads : []).map(record);
  const own = [record(map.files), record(map.downloads)];
  for (const [field, format] of Object.entries(FORMATS)) for (const files of own) add(files[field], format, '');
  const parts = (Array.isArray(map.variants) ? map.variants : []).map(record);
  const open = openParts(parts, out.length > 0);
  for (const v of open) {
    const label = text(record(v)['label']) || text(record(v)['name']) || text(v.id);
    for (const [field, format] of Object.entries(FORMATS)) add(record(record(v)['files'])[field], format, label);
  }
  const closed = new Set(parts.filter((v) => !open.includes(v)).flatMap((v) => Object.values(record(v['files'])).map(text)));
  for (const d of listed) {
    const url = text(d['url']);
    const format = Object.values(FORMATS).find((f) => f === text(d['type']));
    if (format && !closed.has(url) && !REPLACED.has(url)) add(url, format, text(d['label']));
  }
  const whole = new Set(listed.filter((d) => d['whole'] === true).map((d) => text(d['url'])));
  return [...out.filter((f) => whole.has(f.url)).map((f) => ({ ...f, whole: /** @type {const} */ (true) })), ...out.filter((f) => !whole.has(f.url))];
}

/**
 * A map's files for a combined ZIP: without the file of the whole map where its parts' files are
 * there, as it repeats them (28 Dec 2026).
 * @param {DownloadFile[]} files
 */
export const zipFiles = (files) => (files.some((f) => !f.whole) ? files.filter((f) => !f.whole) : files);

/** Licences from the least condition to the most, then by name: the order of the page and the bundles. */
const LICENCE_ORDER = ['CC0 1.0', 'Open Government Licence v3.0', 'CC BY 4.0', 'CC BY-SA 4.0', 'Open Database Licence (ODbL)', 'CC BY-NC-SA 4.0'];

/** @param {string} name */
const rank = (name) => { const i = LICENCE_ORDER.indexOf(name); return i < 0 ? LICENCE_ORDER.length : i; };

/** @param {LicenceName} a @param {LicenceName} b */
const byLicence = (a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, 'en');

/**
 * Groups in the page's order: one licence before several, then the licences' own order.
 * @param {{ licences: LicenceName[] }} a @param {{ licences: LicenceName[] }} b
 */
export function compareLicenceGroups(a, b) {
  if (a.licences.length !== b.licences.length) return a.licences.length - b.licences.length;
  for (let i = 0; i < a.licences.length; i += 1) {
    const d = byLicence(/** @type {LicenceName} */ (a.licences[i]), /** @type {LicenceName} */ (b.licences[i]));
    if (d) return d;
  }
  return 0;
}

/**
 * Every map with a file, by licence.
 * @param {CatalogueMap[]} maps
 * @param {Parameters<typeof mapRights>[1]} resolve  the standing-licence resolver (catalogueLicenceResolver)
 * @param {import('./open-maps.mjs').OpenMaps} open  which maps and parts a visitor can open
 * @param {ReadonlySet<string>} confirmedIds  the maps whose rights the owner has confirmed (scripts/lib/map-rights-confirmed.mjs)
 * @returns {MapDownloads}
 */
export function mapDownloads(maps, resolve, open, confirmedIds) {
  /** @type {Map<string, MapGroup>} */
  const groups = new Map();
  /** @type {MapDownload[]} */
  const confirmed = [];
  /** @type {MapDownload[]} */
  const withheld = [];
  for (const map of maps) {
    if (!open.map(map.id)) continue;
    const files = mapFiles(map, open.parts);
    if (!files.length) continue;
    const row = {
      id: map.id,
      title: text(map.name) || map.id,
      page: `/browse/maps/${encodeURIComponent(text(map.slug) || map.id)}`,
      credit: (Array.isArray(map.provider) ? map.provider : [map.provider]).map(text).filter(Boolean),
      date: text(map.date),
      files,
    };
    const rights = mapRights(map, resolve);
    const named = rights.licence ? [rights.licence] : rights.licences;
    /** @type {Map<string, LicenceName>} each licence once, however many of the map's makers it covers */
    const once = new Map(named.map((l) => [l.name, { name: l.name, ...(l.url ? { url: l.url } : {}) }]));
    const licences = [...once.values()].sort(byLicence);
    if (NARROWER.has(map.id)) { withheld.push(row); continue; }
    if (!licences.length) { (confirmedIds.has(map.id) ? confirmed : withheld).push(row); continue; }
    const key = licences.map((l) => l.name).join(' + ');
    const group = groups.get(key) || { key, licences, maps: [] };
    groups.set(key, group);
    group.maps.push(row);
  }
  const byTitle = (/** @type {MapDownload} */ a, /** @type {MapDownload} */ b) => a.title.localeCompare(b.title, 'en', { numeric: true }) || a.id.localeCompare(b.id);
  for (const group of groups.values()) group.maps.sort(byTitle);
  return { groups: [...groups.values()].sort(compareLicenceGroups), confirmed: confirmed.sort(byTitle), withheld: withheld.sort(byTitle) };
}

/**
 * @typedef {{ id: string, name: string, slug?: string, hidden?: boolean, csv?: string, parts?: { csv?: string }[],
 *   joinKey?: string, csvKeyColumn?: string, valueColumn?: string, areaType?: string, unit?: string, year?: number | string, period?: string,
 *   provider?: string, topicLabel?: string,
 *   source: { title: string, url?: string, licence: { name: string, url?: string } } }} Statistic
 * @typedef {{ key: string, url: string, statistics: Statistic[], sources: string[], areas: string[], years: string[], credit: string[], licences: LicenceName[] }} StatisticTable
 *   one CSV file, with the statistics that read it
 * @typedef {{ key: string, licences: LicenceName[], tables: StatisticTable[] }} StatisticGroup
 */

/**
 * The usual names of the statistics' licences, as the maps' groups name them, each with the
 * licence's own address: a source may give its publisher's copyright page instead.
 */
const STATISTIC_LICENCES = new Map([
  ['Creative Commons Attribution 4.0 International', { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' }],
  ['Open Government Licence v3.0', { name: 'Open Government Licence v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/' }],
]);

/**
 * A statistic's licence by its usual name. Those out of copyright each say which paper and what
 * was taken from it ("Public domain (a parliamentary paper of 1901); facts only from the scan…"):
 * one group, with the wording kept in the list of the statistics.
 * @param {{ name: string, url?: string }} licence
 * @returns {LicenceName}
 */
export function statisticLicence(licence) {
  const name = text(licence.name);
  if (/^public domain\b/i.test(name)) return { name: 'Public domain' };
  if (/^crown copyright, expired\b/i.test(name)) return { name: 'Crown copyright, expired' };
  return { ...(STATISTIC_LICENCES.get(name) || { name }) };
}

/** @param {string[]} values */
const unique = (values) => [...new Set(values.filter(Boolean))];

/**
 * The statistics' CSV files by licence. A file two licences cover (one publisher's counts, another's
 * share of them) is in the group that names both.
 * @param {Statistic[]} statistics
 * @returns {StatisticGroup[]}
 */
export function statisticDownloads(statistics) {
  /** @type {Map<string, Statistic[]>} */
  const byFile = new Map();
  for (const s of statistics) {
    if (s.hidden === true) continue;
    for (const file of unique([text(s.csv), ...(s.parts || []).map((p) => text(p.csv))])) {
      const list = byFile.get(file) || [];
      list.push(s);
      byFile.set(file, list);
    }
  }
  /** @type {Map<string, StatisticGroup>} */
  const groups = new Map();
  for (const [file, list] of byFile) {
    const once = new Map(list.map((s) => statisticLicence(s.source.licence)).map((l) => [l.name, l]));
    const licences = [...once.values()].sort(byLicence);
    const key = licences.map((l) => l.name).join(' + ');
    const group = groups.get(key) || { key, licences, tables: [] };
    groups.set(key, group);
    group.tables.push({
      key: file,
      url: `${BUCKET}${file.split('/').map(encodeURIComponent).join('/')}`,
      statistics: list,
      sources: unique(list.map((s) => text(s.source.title))),
      areas: unique(list.map((s) => text(s.areaType))),
      years: unique(list.map((s) => text(s.period) || text(s.year))).sort(),
      credit: unique(list.map((s) => text(s.provider))),
      licences,
    });
  }
  for (const group of groups.values()) group.tables.sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
  return [...groups.values()].sort(compareLicenceGroups);
}
