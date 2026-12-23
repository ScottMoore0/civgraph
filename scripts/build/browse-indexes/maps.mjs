// Stage: catalogue maps -> Browse map records.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { normalizeFiles, normalizeLinks } from '../../lib/browse-links.mjs';
import { catalogueLicenceResolver, licenceDisplay, mapRights } from '../../lib/map-licence.mjs';
import { combinedReferences } from '../../lib/map-sources.mjs';
import { statisticCsvs } from '@civgraph/map/public-map.mjs';
import { CDN_BASE } from '@civgraph/map/cdn-url.js';
import { ROOT } from './context.mjs';
import { cleanText, normalizeArray, normalizeReferences, collectYears, formatDateRange, geographyLabel, compactJoin, compactObject, slugify, interactiveLayerUrl, sortByTitle } from './records.mjs';
import { thumbnailForCandidates } from './thumbnails.mjs';
/**
 * @template T
 * @typedef {import('./types.mjs').Kept<T>} Kept
 */
/** @typedef {import('./types.mjs').RawCategory} RawCategory */
/** @typedef {import('./types.mjs').RawMapsFile} RawMapsFile */
/** @typedef {import('./types.mjs').MapClassInfo} MapClassInfo */
/** @typedef {import('./types.mjs').MapTitleSource} MapTitleSource */
/** @typedef {import('./types.mjs').RawDataEntriesFile} RawDataEntriesFile */

// IA download links for agency map layers (mirrored by scripts/ingest/internet-archive/build-agency-ia-mirror.mjs).
/** @type {Record<string, { files?: { name: string, iaUrl: string }[] }>} */
const AGENCY_IA_MIRRORS = (() => {
  try { return JSON.parse(readFileSync(path.join(ROOT, 'data/database/agency-ia-mirrors.json'), 'utf8')).items || {}; }
  catch { return {}; }
})();

/**
 * @param {RawMapsFile} mapsData
 * @param {RawDataEntriesFile} dataEntriesData
 * @param {Map<string | undefined, RawCategory>} categoriesById
 * @param {Map<string | undefined, MapClassInfo>} mapClassInfoById
 * @param {Set<string>} thumbnailIds
 * @param {Record<string, { sources?: import('../../lib/map-sources.mjs').SourceGroup[], further?: import('../../lib/map-sources.mjs').Reference[], downloads?: import('../../lib/map-sources.mjs').Reference[] }>} [mapAbout] map-about.json `maps`
 */
export function buildMaps(mapsData, dataEntriesData, categoriesById, mapClassInfoById, thumbnailIds, mapAbout = {}) {
  // A map with no licence of its own takes its source map's, or its providers' standing licence
  // (data/database/provider-licences.json; owner decision D1, 29 Nov 2026).
  const resolveLicence = catalogueLicenceResolver(mapsData.maps || []);
  const mapRecords = (mapsData.maps || []).filter((map) => !map.hidden).map((map) => {
    /** @type {RawCategory} */
    const category = categoriesById.get(map.category) || {};
    const files = normalizeFiles(map.files || map.file || map.sourceFile || map.data || null);
    const variantFiles = normalizeArray(map.variants).some((variant) => {
      if (!variant || typeof variant === 'string') return false;
      return Boolean(variant.files || variant.file || variant.sourceFile || variant.data || variant.url || variant.source);
    });
    // The map's one list of sources, as its Details page has it: Phelim Birch's, then ours that add
    // something, marked `further` (scripts/lib/map-sources.mjs; owner, 23 Dec 2026).
    const about = mapAbout[map.id];
    const own = normalizeReferences(map.references || map.sourceReferences || map.sources);
    const references = combinedReferences(about, own, interactiveLayerUrl);
    const iaLinks = (AGENCY_IA_MIRRORS[map.id]?.files || []).map((f) => ({ label: `Internet Archive: ${f.name}`, url: f.iaUrl }));
    const downloads = normalizeLinks([map.downloads || map.sourceDownload || map.sourceDownloads || map.download || files, ...iaLinks, ...(about?.downloads || [])]);
    const rawTitle = cleanText(map.name || map.title || map.id);
    const title = mapDisplayTitle(map, mapClassInfoById.get(map.id), rawTitle);
    // The licence, the attribution it asks for and the sources' credits, shown in the map
    // page's "Licence and sources" block (scripts/lib/map-licence.mjs; citations review, 24 Nov 2026).
    const rights = mapRights(map, resolveLicence);
    return compactObject({
      id: map.id,
      slug: map.slug || slugify(map.id || title),
      type: 'map',
      title,
      subtitle: compactJoin([formatDateRange(map), geographyLabel(map)]),
      categoryId: map.category || null,
      category: category.name || map.category || null,
      group: category.group || map.group || null,
      // The map's own description or none: its category's tagline is not a description of the
      // map, and the page shows the map's dates and area in its place (owner, 19 Nov 2026).
      description: cleanText(map.description || ''),
      // Who wrote the description, credited under it ("Description: OSNI"; owner, 29 Nov 2026).
      descriptionBy: map.description ? cleanText(map.descriptionBy || '') || undefined : undefined,
      // A plain fact about the data, such as records the map cannot place (owner, 29 Nov 2026).
      dataNote: cleanText(map.dataNote || '') || undefined,
      date: yearPrecisionDate(map.date || map.year || map.dateAdded || null, map),
      years: collectYears(map),
      provider: normalizeArray(map.provider || map.providers),
      credits: normalizeArray(map.credits || map.credit || map.sourceCredit),
      licence: rights.licence,
      // A map under more than one licence (its providers' differ): each, with whom it covers.
      licences: rights.licences,
      // The sources its credits name, under their own licences (owner, 29 Nov 2026).
      sourceLicences: rights.sourceLicences,
      licenceBasis: rights.licenceBasis,
      licenceNote: rights.licenceNote,
      attribution: rights.attribution,
      sourceCredits: rights.sourceCredits,
      keywords: normalizeArray(map.keywords),
      status: map.placeholder ? 'not yet converted' : 'available',
      featured: Boolean(map.featured),
      loadable: Boolean(map.files || map.file || map.url || map.source || map.tiles || map.pmtiles || map.geojson || variantFiles),
      labelProperty: map.labelProperty || null,
      // approximate stretches of a reconstructed edition, drawn dotted on the map; Browse prints the note
      approximate: map.approximateSegments?.note
        ? { count: map.approximateSegments.count, totalKm: map.approximateSegments.totalKm, note: cleanText(map.approximateSegments.note) }
        : null,
      parentCard: mapClassInfoById.get(map.id)?.className || null,
      thumbnail: thumbnailForCandidates(thumbnailIds, [map.id, map.cloneOf], map.name || map.title || map.id, 'map'),
      variants: normalizeArray(map.variants).filter((variant) => typeof variant === 'string' || !variant.hidden).map((variant) => typeof variant === 'string' ? { id: variant } : compactObject({
        id: variant.id || variant.mapId || variant.slug || variant.name,
        title: mapDisplayTitle(
          { ...map, ...variant, id: variant.id || variant.mapId || variant.slug || variant.name, name: variant.name || variant.title || variant.label || variant.id || variant.mapId },
          mapClassInfoById.get(variant.id || variant.mapId || variant.slug || variant.name),
          variant.name || variant.title || variant.label || variant.id || variant.mapId
        ),
        date: yearPrecisionDate(variant.date || variant.year || null, variant)
      })),
      sourceFiles: files,
      references,
      downloads,
      interactiveUrl: interactiveLayerUrl(map.id),
      browseUrl: `/browse/maps/${encodeURIComponent(map.id)}`
    });
  }).filter((map) => map.id);

  const dataEntries = normalizeArray(dataEntriesData.dataEntries || dataEntriesData.entries).filter((entry) => !entry.hidden).map((entry) => {
    const id = entry.id || entry.slug || slugify(entry.name || entry.title);
    // The statistics CSVs live on the data bucket, not in the Pages build (data/census/ is
    // gitignored), so a bare path would link to a 404 on civgraph.net.
    const csvUrls = statisticCsvs(entry).map((file) => `${CDN_BASE}/${file}`);
    const licence = entry.source?.licence || null;
    // "Drawn on Wards 2012", not the bare id "wards-2012".
    const geographyName = (mapsData.maps || []).find((map) => map.id === entry.geography)?.name || entry.geography;
    return compactObject({
      id,
      slug: slugify(id),
      type: 'data-entry',
      title: cleanText(entry.name || entry.title || id),
      subtitle: compactJoin([entry.year || entry.period, entry.region, geographyName ? `Drawn on ${geographyName}` : null]),
      categoryId: entry.category || 'data-entry',
      category: entry.categoryName || (String(entry.category || '').startsWith('data-') ? 'Census statistics' : entry.category) || 'Tables and data',
      group: entry.group || 'Tables and data',
      description: cleanText(entry.description || ''),
      date: entry.date || entry.year || null,
      years: collectYears(entry),
      provider: normalizeArray(entry.provider || entry.providers),
      credits: normalizeArray(entry.credits || entry.credit),
      keywords: normalizeArray(entry.keywords),
      status: 'available',
      // Drawn on the map as its geography's boundaries shaded by the CSV (src/census-overlay.mjs).
      loadable: Boolean(entry.mapId || entry.layerId || entry.sourceMapId || (entry.geography && entry.csv)),
      geography: entry.geography || null,
      license: licence?.short || licence?.name || null,
      // The statistic's own licence, shown in the page's "Licence and sources" block as a map's is.
      licence: licenceDisplay(licence?.short || licence?.name, licence?.url),
      licenceBasis: licence?.short || licence?.name ? 'own' : null,
      thumbnail: thumbnailForCandidates(thumbnailIds, [entry.layerId, entry.mapId, entry.sourceMapId, entry.geography, id], entry.name || entry.title || id, 'table'),
      sourceFiles: normalizeFiles([entry.files, entry.file, entry.sourceFile, ...csvUrls].filter(Boolean)),
      references: [
        ...normalizeReferences(entry.references || entry.sources || entry.source),
        ...(licence?.url ? [{ label: `Licence: ${licence.name || licence.short}`, url: licence.url }] : [])
      ],
      downloads: normalizeLinks([entry.downloads, entry.download, entry.sourceDownload, entry.file, entry.files, ...csvUrls].filter(Boolean)),
      interactiveUrl: interactiveLayerUrl(entry.layerId || entry.mapId || entry.sourceMapId || id),
      browseUrl: `/browse/maps/${encodeURIComponent(id)}`
    });
  }).filter((entry) => entry.id);

  return [...mapRecords, ...dataEntries].sort(sortByTitle);
}

/**
 * A map's date stored as 1 January when only the year is known ("1977-01-01" for the 1977
 * DEDs, a 2016 pothole survey) is a year: it read "1 Jan 1977" in Browse and in the graph.
 * Kept as the day only where the map says the day: "1 Jan" or "-01-01" in its name or id
 * (the 1 January 1919 and 1929 administrative areas), or a date in force of that day.
 * @template V
 * @param {V} value
 * @param {{ id?: string, name?: string, title?: string, dateEffective?: string }} [map]
 * @returns {V | string}
 */
function yearPrecisionDate(value, map = {}) {
  const text = String(value || '');
  if (!/^\d{4}-01-01$/.test(text)) return value;
  const named = `${map.id || ''} ${map.name || ''} ${map.title || ''}`;
  if (/\b1 Jan(uary)?\b|-01-01\b/i.test(named) || map.dateEffective === text) return value;
  return text.slice(0, 4);
}

/**
 * @param {RawMapsFile} mapsData
 * @returns {Map<string, MapClassInfo>}
 */
export function buildMapClassInfo(mapsData) {
  const infoById = new Map();
  const mapsById = new Map((mapsData.maps || []).map((map) => [map.id, map]));

  for (const cls of mapsData.classes || []) {
    for (const mapId of cls.maps || []) {
      if (!infoById.has(mapId)) {
        infoById.set(mapId, {
          classId: cls.id,
          className: cls.name,
          scope: cls.scope || null
        });
      }
    }
  }

  for (const map of mapsData.maps || []) {
    for (const variant of map.variants || []) {
      const variantId = variant?.id || variant?.mapId || variant?.slug || variant?.name;
      if (!variantId || infoById.has(variantId)) continue;
      const parent = mapsById.get(map.id) || map;
      infoById.set(variantId, {
        classId: parent.id,
        className: parent.name || parent.title || parent.id,
        scope: parent.scope || null,
        parentId: parent.id
      });
    }
  }

  return infoById;
}

/**
 * @param {MapTitleSource | null | undefined} map
 * @param {MapClassInfo | null | undefined} classInfo
 * @param {string} [fallbackTitle]
 */
function mapDisplayTitle(map, classInfo, fallbackTitle = '') {
  const title = cleanText(fallbackTitle || map?.name || map?.title || map?.label || map?.id);
  if (!title) return title;
  const parentTitle = cleanText(classInfo?.className || map?.parentName || '');
  const derivedName = derivedMapNamePart(map, title, parentTitle);
  if (!parentTitle || !derivedName) return title;
  return `${parentTitle} - ${derivedName}`;
}

/**
 * @param {MapTitleSource | null | undefined} map
 * @param {string} title
 * @param {string} [parentTitle]
 */
function derivedMapNamePart(map, title, parentTitle = '') {
  const text = cleanText(title);
  if (!text) return '';
  if (parentTitle) {
    const parentPattern = escapeRegExp(parentTitle).replace(/\\ /g, '\\s+');
    const parentDateMatch = text.match(new RegExp(`^${parentPattern}\\s+(.+)$`, 'i'));
    if (parentDateMatch && isDerivedMapName(map, /** @type {string} */ (parentDateMatch[1]))) {
      return /** @type {string} */ (parentDateMatch[1]).trim();
    }
  }
  return isDerivedMapName(map, text) ? text : '';
}

/**
 * @param {MapTitleSource | null | undefined} map
 * @param {string} title
 */
function isDerivedMapName(map, title) {
  const text = cleanText(title);
  if (!text) return false;
  if (/^\d{4}$/.test(text)) return true;
  if (/^\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}(?:\s*\([^)]*\))?$/.test(text)) return true;
  if (/^[A-Za-z]{3,9}\s+\d{4}$/.test(text)) return true;

  const normalText = normalizeDisplayText(text);
  for (const candidate of [formatPlainMapDate(map?.date), plainMapYear(map?.date)]) {
    const normalCandidate = normalizeDisplayText(candidate);
    if (normalCandidate && (normalText === normalCandidate || normalText.startsWith(`${normalCandidate} (`))) {
      return true;
    }
  }
  return false;
}

/**
 * @param {unknown} dateStr
 */
function formatPlainMapDate(dateStr) {
  if (!dateStr) return '';
  const str = String(dateStr);
  const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const longMonths = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  if (/^\d{4}$/.test(str)) return str;
  if (/^\d{4}-\d{2}$/.test(str)) {
    const [year, month] = /** @type {[number, number]} */ (str.split('-').map(Number));
    return `${shortMonths[month - 1]} ${year}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [year, month, day] = /** @type {[number, number, number]} */ (str.split('-').map(Number));
    return `${String(day).padStart(2, '0')} ${longMonths[month - 1]} ${year}`;
  }
  return str;
}

/**
 * @param {unknown} dateStr
 */
function plainMapYear(dateStr) {
  const match = String(dateStr || '').match(/^(\d{4})/);
  return match ? match[1] : '';
}

/**
 * @param {unknown} value
 */
function normalizeDisplayText(value) {
  return cleanText(value)
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * @param {unknown} value
 */
function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
