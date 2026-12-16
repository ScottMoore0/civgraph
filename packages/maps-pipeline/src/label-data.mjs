/**
 * Shared rules for the names and anchor points the map shows: where a feature index puts a
 * feature's centre, which label text counts as damaged, and which files a layer's label points
 * may be built from.
 *
 * - Centres are lon/lat (EPSG:4326). A source in another CRS has its centre transformed; before
 *   11 Nov 2026 it was not, and dail-1998-vector (TM65 / Irish Grid, EPSG:29902) shipped centres
 *   in metres, so search and fly-to for that layer pointed into the Atlantic.
 * - Every map in the catalogue is on the island of Ireland, so a centre outside
 *   IRELAND_LONLAT_BOUNDS is a CRS or geometry fault, never a real place.
 * - Label text is NFC (precomposed: "á", not "a" + U+0301) and carries no U+FFFD (the
 *   replacement character a wrong-encoding decode leaves where a fada was).
 *
 * Used by packages/maps-pipeline/src/tiles/feature-indexes.mjs,
 * scripts/build/build-test2-election-manifest.mjs, scripts/check/rules/map-label-data.mjs and
 * packages/maps-pipeline/src/tiles/repair-label-text.mjs (repairApplies).
 */

/** The island of Ireland with its offshore islands (Tory, Inishtrahull, the Blaskets, Fastnet), in degrees. */
export const IRELAND_LONLAT_BOUNDS = Object.freeze({ west: -11, south: 51.2, east: -5.2, north: 55.7 });

/**
 * True when `center` is a finite [lon, lat] pair on or around the island of Ireland.
 * @param {unknown} center
 * @returns {boolean}
 */
export function centreInIreland(center) {
  if (!Array.isArray(center) || center.length < 2) return false;
  const [lon, lat] = /** @type {[number, number, ...number[]]} two or more (checked above) */ (center.map(Number));
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
  const b = IRELAND_LONLAT_BOUNDS;
  return lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north;
}

/**
 * The SQLite-dialect columns (for ogr2ogr -dialect SQLite) giving a feature's centroid as lon/lat.
 * A source with a known EPSG code other than 4326 has the centroid transformed to 4326; a source
 * with no EPSG code (SRID 0) cannot be transformed, so its centroid is returned as stored and the
 * index check (scripts/check/rules/map-label-data.mjs) fails it if that is not lon/lat.
 * @param {number | null | undefined} epsg
 * @returns {string[]}
 */
export function featureCentreColumns(epsg) {
  const centroid = 'ST_Centroid(geometry)';
  const point = Number.isInteger(epsg) && Number(epsg) > 0 && epsg !== 4326 ? `ST_Transform(${centroid}, 4326)` : centroid;
  return [`ST_X(${point}) AS lon`, `ST_Y(${point}) AS lat`];
}

/**
 * The SQLite-dialect columns (ogr2ogr -dialect SQLite, aggregated with GROUP BY the feature id)
 * giving each area one label point and its area: ST_PointOnSurface of the area's pieces joined,
 * which lies inside the area by construction (a centroid can fall outside a concave or
 * many-part shape), as lon/lat; and the geodesic area in square metres. A source with no EPSG
 * code (SRID 0) cannot be transformed or measured: its point is returned as stored and its area
 * is 0 (the label-point check then refuses the file if the points are not lon/lat), unless
 * `lonLatWithoutCode` says its coordinates are lon/lat (extentIsIrelandLonLat): then it is
 * measured as EPSG:4326, so larger areas are placed first on those maps too.
 * @param {number | null | undefined} epsg
 * @param {boolean} [lonLatWithoutCode]
 * @returns {string[]}
 */
export function labelPointColumns(epsg, lonLatWithoutCode = false) {
  const known = Number.isInteger(epsg) && Number(epsg) > 0;
  const assumed = !known && lonLatWithoutCode;
  const lonLat = known && epsg !== 4326 ? 'ST_Transform(ST_MakeValid(geometry), 4326)'
    : assumed ? 'SetSRID(ST_MakeValid(geometry), 4326)' : 'ST_MakeValid(geometry)';
  const point = `ST_PointOnSurface(ST_Union(${lonLat}))`;
  return [
    `${known || assumed ? `SUM(ST_Area(${lonLat}, 1))` : '0'} AS area_m2`,
    `${point} AS geometry`
  ];
}

/**
 * True when a source's extent [minX, minY, maxX, maxY] is lon/lat on the island of Ireland
 * (IRELAND_LONLAT_BOUNDS). Five label sources have no EPSG code (ni-townlands-1844, pc-1995,
 * ireland-island, ni-1921, roi-1938), so their label points carried area 0 (found 12 Dec 2026);
 * every coordinate of a source whose extent passes this is in degrees, since no projected
 * coordinate used in Ireland (Irish Grid, ITM, UTM 29N) falls within these few degrees.
 * @param {unknown} extent
 * @returns {boolean}
 */
export function extentIsIrelandLonLat(extent) {
  if (!Array.isArray(extent) || extent.length !== 4) return false;
  const [minX, minY, maxX, maxY] = extent.map(Number);
  return centreInIreland([minX, minY]) && centreInIreland([maxX, maxY]);
}

/**
 * The published FlatGeobuf (files.fgb) of each map of data/database/maps.json, by map id, and of
 * each part of a grouped map, by the part's id: a province's civil parishes or a county's townlands
 * is a layer of its own but a variant of its group (found 15 Dec 2026, when 13 such layers counted
 * as having no source).
 * @param {Array<{ id?: string, files?: { fgb?: unknown }, variants?: Array<{ id?: string, files?: { fgb?: unknown } } | null> }>} maps
 * @returns {Map<string, string>}
 */
export function publishedFgbUrls(maps) {
  /** @type {Map<string, string>} */
  const urls = new Map();
  for (const record of [...maps, ...maps.flatMap((map) => map.variants || [])]) {
    if (record?.id && typeof record.files?.fgb === 'string' && !urls.has(record.id)) urls.set(record.id, record.files.fgb);
  }
  return urls;
}

/**
 * The files a layer's label points may be built from, as paths under the checkout: its
 * sourceFile, then its map's published FlatGeobuf in the local map mirror (data/maps/ repeats
 * the data origin's keys), as tiles/label-points.mjs reads them. A label-point file whose
 * recorded source is neither was built from a source the layer no longer draws from: its
 * names and points can disagree with the tiles (eds-leinster-1910 to 1963 kept the names of
 * the source the 23 Nov 2026 tiles replaced, found 12 Dec 2026).
 * The mirror holds a key by its name: the URL's escapes ("Electoral%20Divisions%201986-2019") are
 * undone and its cache-busting query left off, or a source on disk is taken for missing (10 were,
 * found 15 Dec 2026).
 *
 * Last comes the layer's own tile archive, the very areas and ids the map draws, for a layer whose
 * source is gone. A layer numbered by row (civ_fid) goes straight there from its sourceFile: the
 * published FlatGeobuf can hold the same areas in another order (Munster 1986, 1994 and 1997: 1,161
 * of 1,200 rows; nine of Leinster 1985), and would put most names on the wrong area.
 * @param {{ sourceFile?: unknown, promoteId?: unknown, tileUrl?: unknown }} layer
 * @param {string} publishedFgbUrl the map's files.fgb in data/database/maps.json, '' for none
 * @param {string} dataOrigin
 * @returns {string[]}
 */
export function labelPointSourcePaths(layer, publishedFgbUrl, dataOrigin) {
  const own = typeof layer.sourceFile === 'string' ? layer.sourceFile.replace(/^\/+/, '') : '';
  const origin = `${dataOrigin.replace(/\/+$/, '')}/`;
  const keyOf = (/** @type {unknown} */ url) => (typeof url === 'string' && url.startsWith(origin) ? decodeURIComponent(url.slice(origin.length).replace(/[?#].*$/, '')) : '');
  const archive = keyOf(layer.tileUrl);
  return [own, layer.promoteId === 'civ_fid' ? '' : keyOf(publishedFgbUrl), isTileArchive(archive) ? archive : ''].filter(Boolean);
}

/** Whether a source path is a tile archive. @param {string} path */
export const isTileArchive = (path) => path.endsWith('.pmtiles');

/**
 * True when the text holds U+FFFD, the replacement character.
 * @param {unknown} value
 * @returns {boolean}
 */
export function hasReplacementChar(value) {
  return typeof value === 'string' && value.includes('�');
}

/**
 * True when the text is not in Unicode Normalization Form C (for example a combining acute
 * accent, U+0301, after its letter instead of the precomposed letter).
 * @param {unknown} value
 * @returns {boolean}
 */
export function notNfc(value) {
  return typeof value === 'string' && value !== value.normalize('NFC');
}

/**
 * Whether a keyed repair from data/database/label-text-repairs.json is written into its source.
 * The file's `apply.confidence` lists the confidence levels the owner has accepted (12 Nov 2026:
 * "high" only); a reading at any other level (medium, open) is held back and the source keeps
 * its damaged text. With no such list every reading applies, and a reading with no confidence
 * is certain and always applies.
 * @param {{ confidence?: string | null }} record
 * @param {readonly string[] | null | undefined} accepted
 * @returns {boolean}
 */
export function repairApplies(record, accepted) {
  if (!Array.isArray(accepted)) return true;
  if (!record.confidence) return true;
  return accepted.includes(record.confidence);
}

/**
 * Label text as the map should carry it: NFC-normalised. Anything that is not a string is
 * returned unchanged.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function nfcLabel(value) {
  return /** @type {T} */ (typeof value === 'string' ? value.normalize('NFC') : value);
}
