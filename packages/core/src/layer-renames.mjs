/**
 * The wave-3 rename rules for layer ids and their PMTiles keys (site-restructure renames.csv).
 *
 *   <mapId>-vector-test   ->  <mapId>-vector
 *   <mapId>-raster-test   ->  <mapId>-raster
 *   <mapId>-alias-test    ->  <mapId>-alias
 *   <id>-raster-image-test -> <id>-raster-image   (29 Nov 2026: the 70 scanned-map overlays
 *                                                  the first rename missed; launch decision D6)
 *
 *   data/maps/test/pmtiles/generated/<mapId>-vector-test.pmtiles
 *                         ->  data/maps/pmtiles/<mapId>-vector.pmtiles
 *
 * Pure and dependency-free, so the same rule can serve the R2 copy (scripts/publish/
 * r2-copy-keys.mjs), the layer_aliases rows D3 loads, and the client resolver's suffix rule
 * (resolveLegacyLayerId in packages/map/app/app.js, which D3 extends; not edited here).
 */

/** @type {ReadonlyArray<readonly [string, string]>} [old suffix, new suffix] */
export const LAYER_ID_SUFFIXES = [
  ['-vector-test', '-vector'],
  ['-raster-test', '-raster'],
  ['-alias-test', '-alias'],
  // The scanned-map image overlays (sourceType image, e.g. wards-1984-wards85-antrim-1-raster-image)
  // kept "-test" until 29 Nov 2026. Their images are not PMTiles, so no R2 key moves with them.
  ['-raster-image-test', '-raster-image'],
];

export const OLD_PMTILES_PREFIX = 'data/maps/test/pmtiles/generated/';
export const NEW_PMTILES_PREFIX = 'data/maps/pmtiles/';

/**
 * Which side of the rename an id is on (state-machine catalogue RC-L, light; the R2 key
 * migration PL-03 moves keys from 'legacy' to 'current'): 'legacy' ends in an old suffix,
 * 'current' in a new one, 'other' in neither (not a renamed layer id).
 * @typedef {'legacy'|'current'|'other'} LayerIdForm
 * @param {unknown} id
 * @returns {LayerIdForm}
 */
export function layerIdForm(id) {
  const value = String(id ?? '');
  if (renameLayerId(value) !== value) return 'legacy';
  if (legacyLayerId(value) !== value) return 'current';
  return 'other';
}

/**
 * The new id for an old one; an id without an old suffix is returned unchanged.
 * @param {unknown} id
 * @returns {string}
 */
export function renameLayerId(id) {
  const value = String(id ?? '');
  for (const [from, to] of LAYER_ID_SUFFIXES) {
    if (value.endsWith(from) && value.length > from.length) return value.slice(0, -from.length) + to;
  }
  return value;
}

/**
 * The old id a new one came from, for the reverse lookup; unchanged when not renamed.
 * @param {unknown} id
 * @returns {string}
 */
export function legacyLayerId(id) {
  const value = String(id ?? '');
  for (const [from, to] of LAYER_ID_SUFFIXES) {
    if (value.endsWith(to) && value.length > to.length) return value.slice(0, -to.length) + from;
  }
  return value;
}

/**
 * A feature id (or a slug that ends in one) numbered under an old layer id, with the layer id's
 * new spelling: tailte-centres-of-population-vector-test-1557 -> ...-vector-1557. A feature index
 * built before the rename numbered its features `<layer id>-<n>`, and Browse place slugs end in
 * that id (abbey-tailte-centres-of-population-vector-test-1557 until 29 Nov 2026; launch decision
 * D6). The feature ids themselves stay as they are (the map's feature search and links use them);
 * only the public slug drops the "-test", and the old slug answers 301 to the new one
 * (entity-slug-aliases.js). Anything else is returned unchanged.
 * @param {unknown} value
 * @returns {string}
 */
export function renameNumberedFeatureId(value) {
  const text = String(value ?? '');
  const number = /-(\d+)$/.exec(text);
  if (!number) return text;
  const head = text.slice(0, number.index);
  for (const [from, to] of LAYER_ID_SUFFIXES) {
    if (head.endsWith(from) && head.length > from.length) return `${head.slice(0, -from.length)}${to}${number[0]}`;
  }
  return text;
}

/**
 * The new R2 key for an old PMTiles key or CDN URL, or null when it is not one the rename
 * covers (another prefix, not .pmtiles, or a name without an old suffix).
 * @param {unknown} keyOrUrl
 * @returns {{ from: string, to: string } | null}
 */
export function renamePmtilesKey(keyOrUrl) {
  let key = String(keyOrUrl ?? '');
  key = key.replace(/^https?:\/\/[^/]+\//i, '').replace(/^\/+/, '');
  if (!key.startsWith(OLD_PMTILES_PREFIX)) return null;
  const name = key.slice(OLD_PMTILES_PREFIX.length);
  if (name.includes('/') || !name.endsWith('.pmtiles')) return null;
  const stem = name.slice(0, -'.pmtiles'.length);
  // An archive uploaded after the layer-id rename already carries the new id
  // (e.g. eds-ulster-1912-vector.pmtiles); it still moves to the new prefix. So does a
  // rebuild uploaded under a dated name beside its old key (eds-leinster-1910-vector-2026-11-23
  // .pmtiles), which keeps its name.
  const renamed = renameLayerId(stem);
  if (renamed === stem && !/-(vector|raster|alias)(-\d{4}-\d{2}-\d{2}[a-z]?)?$/.test(stem)) return null;
  return { from: key, to: `${NEW_PMTILES_PREFIX}${renamed}.pmtiles` };
}

/**
 * Layer ids that have been renamed, mapped old -> new.
 *
 * A layer id is not private. It appears in `#layers=` share links, so renaming one
 * breaks every link anyone has posted, bookmarked or cited -- silently, as an empty map
 * rather than an error. This is the cost that makes id renames worth avoiding, and the
 * reason to accept a slightly wrong id is usually stronger than it looks.
 *
 * `roi-local-authorities-*` was renamed to `local-authorities-*` on 2026-08-22. The
 * prefix was wrong for four of the 26 layers outright -- 1915 and the three 1920 dates
 * cover the whole island, before partition -- and anachronistic for a dozen more, since
 * there was no republic before 1949. The fix was not a better jurisdiction prefix but
 * none at all: the display name carries the scope, and encoding a jurisdiction that
 * changes over the life of a series is what went wrong in the first place.
 *
 * Kept as a prefix rewrite rather than 26 entries so the table cannot fall out of step
 * with the rename.
 */
/**
 * The Republic's statistics by electoral division that the whole island's took in (owner, 26 Dec 2026:
 * keep the fuller map and send the old address to it): the same figures, with Northern Ireland's
 * divisions beside them. Each id is the island's with roi- for ireland-.
 * @type {ReadonlyArray<readonly [string, string]>} [old id, new id]
 */
export const ISLAND_STATISTIC_IDS = [
  '1911-1926-population-change', '1961-1966-population-change', '1966-1971-population-change',
  '1926-population-density', '1951-population-density', '1961-population-density', '1966-population-density', '1971-population-density',
  '1926-female-share',
].map((name) => /** @type {const} */ ([`roi-${name}-ded`, `ireland-${name}-ded`]));

/** @type {ReadonlyArray<readonly [string, string]>} [old prefix, new prefix] */
export const LEGACY_LAYER_ID_PREFIXES = [
  ['roi-local-authorities-', 'local-authorities-'],
  // NI editions re-dated to the census date on 2026-11-01 (the id carries the date): Newtownards RD
  // was renamed North Down RD on 1 Aug 1954, not 1 Apr (Census 1961); Londonderry's wards were
  // reduced on 15 May 1938, not 16 May (Census 1951). The 1939 edition became a layer of its own
  // (Ballymena made a borough), and the 1957 "CED" edition was the county map counties-ireland-1957.
  ['admin-areas-1954-04-01', 'admin-areas-1954-08-01'],
  ['ded-1954-04-01', 'ded-1954-08-01'],
  ['county-ed-1954-04-01', 'county-ed-1954-08-01'],
  ['admin-areas-1938-05-16', 'admin-areas-1938-05-15'],
  ['ded-1938-05-16', 'ded-1938-05-15'],
  ['county-ed-1938-05-16', 'county-ed-1938-05-15'],
  ['admin-areas-1939-05-23-alias-test', 'admin-areas-1939-05-23-vector-test'],
  ['county-ed-1957-04-01-vector-test', 'counties-ireland-1957-vector-test'],
  // The NI DEDs of 1926 were the map of 24 Jun 1925 again, shape for shape, and went on 8 Dec 2026
  // (owner). The layer's row comes before the map's, which is a prefix of it.
  ['deds-ni-1926-vector', 'ded-1925-06-24-alias'],
  ['deds-ni-1926', 'ded-1925-06-24'],
  // The 1920 NI Parliament map's two versions went on 22 Dec 2026 (owner: "I approve the 1920
  // Parliament map", w61-catalogue decision 4): the map is version 2 (PC_1920.fgb, which has
  // Rathlin Island in Antrim), and links to either version open it.
  ['stormont-1920-v1-vector', 'stormont-1920-vector'],
  ['stormont-1920-v2-vector', 'stormont-1920-vector'],
  ...ISLAND_STATISTIC_IDS
];
