/**
 * The places a search finds, as the catalogue's Places block lists them (view-maps.js draws it).
 * Pure: no DOM, no controller (its unit test is catalogue-place-model.test.mjs).
 *
 * The owner's choices of 28 Nov 2026:
 *   - places are grouped by name AND kind, not by name alone: "LISBURN" the gazetteer's town is a
 *     row of its own, apart from "LISBURN", Local Government District, whose row lists its editions
 *     by year. A kind is what the catalogue row a map belongs to calls its areas (placeKindName);
 *   - a feature that is a point, such as a gazetteer's town, has no shape to draw, and its thumbnail
 *     was a dot that read as a very small area: it shows a pin instead; an area or a line keeps its
 *     thumbnail.
 */
import { normalise } from './search.js';

/** @typedef {import('./catalogue-types.d.ts').CatalogueSearchRecord} CatalogueSearchRecord */
/** A place the search found, with its kind ("Local Government District") and its map's date, for sorting ("1993-05-19", "" when undated). @typedef {{ record: CatalogueSearchRecord, kind: string, date: string }} PlaceEntry */
/** The places of one name and kind: the rows of the Places block. `thumb` is the record whose picture the closed row shows. @typedef {{ name: string, kind: string, items: PlaceEntry[], thumb: CatalogueSearchRecord | null }} PlaceGroup */

/** What a place's picture is: its shape, a pin for a point, or neither when its box is not known. @typedef {'shape' | 'pin' | 'unknown'} PlaceThumbKind */

/**
 * Whether a feature's box is a point's: four numbers, with no width and no height. A point's box
 * in the spatial index is its one position twice ([x, y, x, y]).
 * @param {unknown} bbox
 * @returns {boolean}
 */
export function isPointBox(bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every((n) => typeof n === 'number' && Number.isFinite(n))) return false;
  const [minX, minY, maxX, maxY] = /** @type {[number, number, number, number]} */ (bbox);
  return maxX - minX === 0 && maxY - minY === 0;
}

/**
 * A place record's box: its own, else its thumbnail's.
 * @param {CatalogueSearchRecord} record
 * @returns {number[] | null}
 */
const boxOf = (record) => (Array.isArray(record.bbox) && record.bbox.length === 4 ? record.bbox : record.featureThumbnail?.bbox || null);

/**
 * What a place record's picture is. A rendered thumbnail is a shape unless the feature is a point:
 * the renderer drew points as a dot too.
 * @param {CatalogueSearchRecord} record
 * @returns {PlaceThumbKind}
 */
export function placeThumbKind(record) {
  const box = boxOf(record);
  if (isPointBox(box)) return 'pin';
  if (record.featureThumbnail?.url || (Array.isArray(box) && box.length === 4)) return 'shape';
  return 'unknown';
}

/**
 * The record whose picture a group of places shows on its closed row: its first area or line, as a
 * shape says more than a pin; a group of points only shows its first point's pin. Each record keeps
 * its own picture inside the opened group.
 * @param {ReadonlyArray<{ record: CatalogueSearchRecord }>} items
 * @returns {CatalogueSearchRecord | null}
 */
export function groupThumbRecord(items) {
  const shape = items.find(({ record }) => placeThumbKind(record) === 'shape');
  return (shape || items[0])?.record || null;
}

/**
 * A map colour that is safe in an inline style: a hex value, or a colour function of numbers.
 * Anything else gives null, and the pin keeps its default colour.
 * @param {unknown} colour
 * @returns {string | null}
 */
export function safePinColour(colour) {
  const s = String(colour || '').trim();
  if (/^#[0-9a-f]{3,8}$/i.test(s)) return s;
  if (/^(?:rgb|rgba|hsl|hsla)\([0-9.,%\s/]+\)$/i.test(s)) return s;
  return null;
}

/**
 * A singular unit: "Local Government Districts" -> "Local Government District", "Counties" ->
 * "County". (index.js unitWord does the same for a count of one; this module stays free of the DOM.)
 * @param {string} unit
 */
export function singularUnit(unit) {
  return String(unit).trim().replace(/(\w+)$/, (w) => (/ies$/i.test(w) ? `${w.slice(0, -3)}y` : /(ches|shes|sses|xes)$/i.test(w) ? w.slice(0, -2) : /s$/i.test(w) && !/ss$/i.test(w) ? w.slice(0, -1) : w));
}

/**
 * A place's kind, from the catalogue row its map belongs to: the row's unit, else the row's name
 * ("Local Government Districts", "Urban Place Names"); a map in no row (a hidden map, a council's
 * excerpt) takes its own unit, else what its name calls its areas, less any date and bracket.
 * Always singular: "Local Government District".
 * @param {{ seriesUnit?: string | undefined, seriesName?: string | undefined, mapUnit?: string | undefined, mapName?: string | undefined }} from
 * @returns {string}
 */
export function placeKindName({ seriesUnit, seriesName, mapUnit, mapName }) {
  const bare = (/** @type {string | undefined} */ s) => String(s || '').replace(/\s*\([^)]*\)/g, '').replace(/\b\d{1,2} [A-Z][a-z]{2} \d{4}\b|\b\d{4}\b/g, '').replace(/\s{2,}/g, ' ').trim();
  const what = bare(seriesUnit) || bare(seriesName) || bare(mapUnit) || bare(mapName);
  return what ? singularUnit(what) : '';
}

/**
 * The places a search found, grouped by name and kind. Inside a group the editions run by year,
 * oldest first (the owner's "1973, 1984, 1993"), undated ones last. The groups keep the search's
 * order but for two keys: the one named exactly as searched comes first, then those with most
 * editions. A closed row shows its newest edition's shape.
 * @param {ReadonlyArray<PlaceEntry>} entries in the search's order
 * @param {string} query
 * @returns {PlaceGroup[]}
 */
export function groupPlaces(entries, query) {
  const q = normalise(query);
  /** @type {Map<string, PlaceGroup>} */
  const groups = new Map();
  for (const e of entries) {
    const key = `${normalise(e.record.title)}|${normalise(e.kind)}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { name: String(e.record.title), kind: e.kind, items: [], thumb: null }));
    g.items.push(e);
  }
  const list = [...groups.values()];
  for (const g of list) {
    const order = g.items.map((e, i) => ({ e, i }));
    order.sort((a, b) => {
      if (a.e.date && b.e.date) return a.e.date === b.e.date ? a.i - b.i : (a.e.date < b.e.date ? -1 : 1);
      if (a.e.date || b.e.date) return a.e.date ? -1 : 1;
      return a.i - b.i;
    });
    g.items = order.map((x) => x.e);
    g.thumb = groupThumbRecord([...g.items].reverse());
  }
  const exact = (/** @type {PlaceGroup} */ g) => Number(normalise(g.name) === q);
  return list.sort((a, b) => exact(b) - exact(a) || b.items.length - a.items.length);
}

/**
 * What a closed row says after the place's name: its kind, then how many editions it lists, or the
 * year of its one edition ("Local Government District · 3 editions", "Settlement · 2015").
 * Several places of one name in one map count as places, not editions.
 * @param {PlaceGroup} g
 * @param {(date: string) => number | null} yearOf
 * @returns {string}
 */
export function placeGroupLine(g, yearOf) {
  const maps = new Set(g.items.map((e) => e.record.mapId || e.record.subtitle || ''));
  const n = g.items.length;
  let count = '';
  if (maps.size > 1) count = `${maps.size} editions`;
  else if (n > 1) count = `${n} places`;
  else count = String(yearOf(g.items[0]?.date || '') || '');
  return [g.kind, count].filter(Boolean).join(' · ');
}
