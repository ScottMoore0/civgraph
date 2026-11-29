/**
 * The spatial index's entries for a map, one per feature the map counts (pure: no file access).
 *
 * WHY
 *
 * The spatial index (data/database/spatial-index/<mapId>.json, the names index _names.json, the
 * whole-site spatial-index.json) lists a map's named features with their boxes, for the global
 * search (packages/api/src/handlers/search.js) and for framing a feature link or a search result
 * (packages/map/src/app/feature-bounds.mjs). It was written in May 2026 by a Python tool since
 * lost, which kept one entry per NAME: of a map's features that share a name only one survived,
 * and of a feature in several parts only one part's box. Wards 1993 listed 568 entries for 582
 * wards (14 same-named wards could not be searched or framed), and KILLOUGH's box was one 40 m
 * fragment of the ward.
 *
 * scripts/build/build-spatial-index.mjs rebuilds the maps config/spatial-index-sources.json
 * lists with these functions: one entry per unit (the features sharing the source's id field,
 * their boxes joined), carrying the id, and a qualifier in brackets on every name two units
 * share ("CENTRAL (BELFAST)"). Names shared by no other unit stay as they were, so links and
 * other consumers that match by name keep working.
 */

/** [west, south, east, north] @typedef {[number, number, number, number]} BBox */
/** A position. @typedef {[number, number]} Point */
/** A geometry as GeoJSON gives it, the fields read here. @typedef {{ type: string, coordinates?: unknown, geometries?: GeometryLike[] }} GeometryLike */
/** A feature as a FlatGeobuf reader gives it. @typedef {{ properties?: Record<string, unknown> | null, geometry?: GeometryLike | null }} FeatureLike */
/** One unit of a map: the features with one id. @typedef {{ id: string, name: string, bbox: BBox, geometries: GeometryLike[] }} Unit */
/** An entry of the spatial index (per-map file and spatial-index.json). @typedef {{ name: string, mapId: string, bbox: BBox, id?: string }} SpatialEntry */
/** An entry of the names index (_names.json). @typedef {{ name: string, mapId: string, id?: string }} NameEntry */

/**
 * Every position of a geometry, at any depth.
 * @param {unknown} coords
 * @param {(point: Point) => void} visit
 */
function eachPosition(coords, visit) {
  if (!Array.isArray(coords)) return;
  if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
    visit(/** @type {Point} */ ([coords[0], coords[1]]));
    return;
  }
  for (const child of coords) eachPosition(child, visit);
}

/**
 * The box around a geometry, or null for an empty one.
 * @param {GeometryLike | null | undefined} geometry
 * @returns {BBox | null}
 */
export function geometryBbox(geometry) {
  if (!geometry) return null;
  if (geometry.type === 'GeometryCollection') return unionBboxes((geometry.geometries || []).map(geometryBbox));
  let w = Infinity; let s = Infinity; let e = -Infinity; let n = -Infinity;
  eachPosition(geometry.coordinates, ([x, y]) => {
    if (x < w) w = x;
    if (x > e) e = x;
    if (y < s) s = y;
    if (y > n) n = y;
  });
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

/**
 * The box holding every box given (nulls skipped), or null for none.
 * @param {(BBox | null | undefined)[]} boxes
 * @returns {BBox | null}
 */
export function unionBboxes(boxes) {
  const real = /** @type {BBox[]} */ (boxes.filter(Boolean));
  if (!real.length) return null;
  return [
    Math.min(...real.map((b) => b[0])), Math.min(...real.map((b) => b[1])),
    Math.max(...real.map((b) => b[2])), Math.max(...real.map((b) => b[3]))
  ];
}

/**
 * The polygons of a geometry, each a list of rings (the first the outer).
 * @param {GeometryLike | null | undefined} geometry
 * @returns {Point[][][]}
 */
function polygonsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [/** @type {Point[][]} */ (geometry.coordinates)];
  if (geometry.type === 'MultiPolygon') return /** @type {Point[][][]} */ (geometry.coordinates);
  if (geometry.type === 'GeometryCollection') return (geometry.geometries || []).flatMap(polygonsOf);
  return [];
}

/**
 * Whether a point lies in a ring (even-odd ray casting).
 * @param {Point} point
 * @param {Point[]} ring
 */
function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = /** @type {Point} */ (ring[i]);
    const [xj, yj] = /** @type {Point} */ (ring[j]);
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Whether a point lies in a polygon or multipolygon (inside an outer ring, outside its holes).
 * @param {Point} point
 * @param {GeometryLike | null | undefined} geometry
 */
export function pointInGeometry(point, geometry) {
  return polygonsOf(geometry).some((rings) => rings.length > 0
    && inRing(point, /** @type {Point[]} */ (rings[0]))
    && !rings.slice(1).some((hole) => inRing(point, hole)));
}

/**
 * A point inside a geometry's largest polygon (by box area): its box's centre when that is inside,
 * else the first point inside on a 15 by 15 grid over the box, else a vertex of the outer ring.
 * @param {GeometryLike | null | undefined} geometry
 * @returns {Point | null}
 */
export function interiorPoint(geometry) {
  const polygons = polygonsOf(geometry);
  if (!polygons.length) return null;
  const area = (/** @type {BBox | null} */ b) => (b ? (b[2] - b[0]) * (b[3] - b[1]) : -1);
  const boxed = polygons.map((rings) => ({ rings, bbox: geometryBbox({ type: 'Polygon', coordinates: rings }) }));
  boxed.sort((a, b) => area(b.bbox) - area(a.bbox));
  const { rings, bbox } = /** @type {{ rings: Point[][], bbox: BBox | null }} */ (boxed[0]);
  if (!bbox) return null;
  const polygon = { type: 'Polygon', coordinates: rings };
  const steps = 15;
  /** @type {Point} */
  const centre = [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2];
  if (pointInGeometry(centre, polygon)) return centre;
  for (let i = 1; i < steps; i += 1) {
    for (let j = 1; j < steps; j += 1) {
      /** @type {Point} */
      const p = [bbox[0] + ((bbox[2] - bbox[0]) * i) / steps, bbox[1] + ((bbox[3] - bbox[1]) * j) / steps];
      if (pointInGeometry(p, polygon)) return p;
    }
  }
  const first = rings[0]?.[0];
  return first ? [first[0], first[1]] : null;
}

const clean = (/** @type {unknown} */ value) => String(value ?? '').replace(/\s+/g, ' ').trim();

/**
 * A map's units: its features grouped by the id field, in the order the ids first appear, each
 * with its name (the first non-empty one among its features) and the box of all its parts.
 * Features with no id or no name are left out, as the old index left out unnamed ones.
 * @param {FeatureLike[]} features
 * @param {{ idField: string, nameField: string }} fields
 * @returns {Unit[]}
 */
export function groupUnits(features, { idField, nameField }) {
  /** @type {Map<string, { id: string, name: string, boxes: (BBox | null)[], geometries: GeometryLike[] }>} */
  const units = new Map();
  for (const feature of features) {
    const id = clean(feature.properties?.[idField]);
    if (!id) continue;
    const unit = units.get(id) || { id, name: '', boxes: [], geometries: [] };
    if (!unit.name) unit.name = clean(feature.properties?.[nameField]);
    if (feature.geometry) {
      unit.boxes.push(geometryBbox(feature.geometry));
      unit.geometries.push(feature.geometry);
    }
    units.set(id, unit);
  }
  /** @type {Unit[]} */
  const out = [];
  for (const unit of units.values()) {
    const bbox = unionBboxes(unit.boxes);
    if (unit.name && bbox) out.push({ id: unit.id, name: unit.name, bbox, geometries: unit.geometries });
  }
  return out;
}

/**
 * The name of the area (from `areas`) that holds each unit, by a point inside the unit's largest
 * part: a council for a ward, say. Null where no area holds it.
 * @param {Unit[]} units
 * @param {{ name: string, geometry: GeometryLike | null | undefined }[]} areas
 * @returns {Map<string, string | null>} by unit id
 */
export function areaOfUnits(units, areas) {
  const boxed = areas.map((area) => ({ ...area, bbox: geometryBbox(area.geometry) }));
  /** @type {Map<string, string | null>} */
  const out = new Map();
  for (const unit of units) {
    const largest = unit.geometries
      .map((geometry) => ({ geometry, bbox: geometryBbox(geometry) }))
      .sort((a, b) => ((b.bbox ? (b.bbox[2] - b.bbox[0]) * (b.bbox[3] - b.bbox[1]) : 0) - (a.bbox ? (a.bbox[2] - a.bbox[0]) * (a.bbox[3] - a.bbox[1]) : 0)))[0];
    const point = interiorPoint(largest?.geometry);
    const hit = point && boxed.find((area) => area.bbox
      && point[0] >= area.bbox[0] && point[0] <= area.bbox[2] && point[1] >= area.bbox[1] && point[1] <= area.bbox[3]
      && pointInGeometry(point, area.geometry));
    out.set(unit.id, hit ? clean(hit.name) || null : null);
  }
  return out;
}

/**
 * The index entries for a map's units. A name two or more units share takes its qualifier in
 * brackets ("CENTRAL (BELFAST)"); where the qualifier is missing or does not tell them apart, the
 * id as well ("GLEBE (STRABANE, 1093)"). Other names are kept as they are.
 * @param {string} mapId
 * @param {Unit[]} units
 * @param {(unit: Unit) => string | null | undefined} [qualifierOf]
 * @returns {SpatialEntry[]}
 */
export function unitEntries(mapId, units, qualifierOf = () => null) {
  const key = (/** @type {string} */ name) => name.toLowerCase();
  /** @type {Map<string, Unit[]>} */
  const byName = new Map();
  for (const unit of units) byName.set(key(unit.name), [...(byName.get(key(unit.name)) || []), unit]);
  /** @type {Map<string, string>} */
  const names = new Map();
  for (const group of byName.values()) {
    if (group.length === 1) {
      const only = /** @type {Unit} */ (group[0]);
      names.set(only.id, only.name);
      continue;
    }
    const qualifiers = group.map((unit) => clean(qualifierOf(unit)) || '');
    for (const [i, unit] of group.entries()) {
      const q = /** @type {string} */ (qualifiers[i]);
      const unique = q && qualifiers.filter((other) => other.toLowerCase() === q.toLowerCase()).length === 1;
      names.set(unit.id, `${unit.name} (${unique ? q : [q, unit.id].filter(Boolean).join(', ')})`);
    }
  }
  return units.map((unit) => ({ name: /** @type {string} */ (names.get(unit.id)), mapId, bbox: unit.bbox, id: unit.id }));
}

/**
 * A list of index entries with one map's entries replaced: the others keep their order, and the
 * new ones stand where the map's first old entry stood (at the end if it had none).
 * @template {{ mapId: string }} T
 * @param {T[]} list
 * @param {string} mapId
 * @param {T[]} entries
 * @returns {T[]}
 */
export function replaceMapEntries(list, mapId, entries) {
  const at = list.findIndex((entry) => entry.mapId === mapId);
  const others = list.filter((entry) => entry.mapId !== mapId);
  const insertAt = at < 0 ? others.length : list.slice(0, at).filter((entry) => entry.mapId !== mapId).length;
  return [...others.slice(0, insertAt), ...entries, ...others.slice(insertAt)];
}

/**
 * JSON as Python's json.dumps writes it with ensure_ascii off (", " and ": " separators, no spaces inside
 * brackets, non-ASCII characters as they are), the format of _names.json and
 * _manifest.json, so a rebuild changes only the entries it rebuilds.
 * @param {unknown} value
 * @returns {string}
 */
export function pythonJson(value) {
  if (Array.isArray(value)) return `[${value.map(pythonJson).join(', ')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => `${JSON.stringify(k)}: ${pythonJson(v)}`).join(', ')}}`;
  }
  return JSON.stringify(value);
}
