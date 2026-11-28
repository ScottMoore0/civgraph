/**
 * The outline of a selected or hovered polygon, from its vector-tile fragments, without the tile
 * seams (owner-approved 28 Nov 2026, map UI review item 5).
 *
 * WHY
 *
 * A selected area was a light orange fill over its party colour, which made a new colour: Fine Gael
 * blue read as mauve, a green as brown-grey, and in the dark theme the area read as dark grey. The
 * selection is now an orange outline with a contrasting casing, and no fill. But a polygon from a
 * vector tile arrives clipped to its tile (plus the tile's buffer), so stroking the fragments draws
 * the clip edges as lines across the area. That is why polygons were never stroked here.
 *
 * Each fragment MapLibre returns (querySourceFeatures) knows its tile (`_z`, `_x`, `_y`). The tiles of
 * one zoom partition the plane, so the true outline is, tile by tile, the part of its fragment's rings
 * inside that tile's own square: the clip edges lie in the buffer outside it (or, with no buffer, on
 * its edge) and fall away. Where tiles of several zooms are loaded at once (a parent kept while its
 * children load), a stretch inside a deeper tile is taken from that tile alone. The result is one
 * MultiLineString, drawn from a single GeoJSON overlay above the layer.
 *
 * Pure: no MapLibre, no DOM. Coordinates are [longitude, latitude].
 */

/** @typedef {[number, number]} Position */
/** @typedef {[number, number, number, number]} Bounds  [west, south, east, north] */
/**
 * A fragment: its geometry and, for a tiled source, its tile.
 * @typedef {{ geometry: { type: string, coordinates?: unknown } | null | undefined, z?: number | undefined, x?: number | undefined, y?: number | undefined }} Fragment
 */

/**
 * A tile's square in degrees (web mercator).
 * @param {number} z @param {number} x @param {number} y
 * @returns {Bounds}
 */
export function tileBounds(z, x, y) {
  const n = 2 ** z;
  const lon = (/** @type {number} */ tx) => tx / n * 360 - 180;
  const lat = (/** @type {number} */ ty) => Math.atan(Math.sinh(Math.PI * (1 - 2 * ty / n))) * 180 / Math.PI;
  return [lon(x), lat(y + 1), lon(x + 1), lat(y)];
}

/**
 * The part of a segment inside a box (Liang-Barsky), or null.
 * @param {Position} a @param {Position} b @param {Bounds} box
 * @returns {[Position, Position] | null}
 */
export function clipSegment(a, b, [w, s, e, n]) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of /** @type {Array<[number, number]>} */ ([[-dx, a[0] - w], [dx, e - a[0]], [-dy, a[1] - s], [dy, n - a[1]]])) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return null;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return null;
      if (r < t1) t1 = r;
    }
  }
  return [[a[0] + t0 * dx, a[1] + t0 * dy], [a[0] + t1 * dx, a[1] + t1 * dy]];
}

/**
 * The rings of a Polygon or MultiPolygon geometry.
 * @param {Fragment['geometry']} geometry
 * @returns {Position[][]}
 */
function ringsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return /** @type {Position[][]} */ (geometry.coordinates || []);
  if (geometry.type === 'MultiPolygon') return /** @type {Position[][][]} */ (geometry.coordinates || []).flat();
  return [];
}

/**
 * Whether a clipped piece runs along one edge of its tile's square (a clip edge of a tile built
 * with no buffer): both ends on the same edge, within a fraction of a tile unit.
 * @param {Position} a @param {Position} b @param {Bounds} box
 */
function onTileEdge(a, b, [w, s, e, n]) {
  const ex = (e - w) / 8192;
  const ey = (n - s) / 8192;
  return (Math.abs(a[0] - w) < ex && Math.abs(b[0] - w) < ex)
    || (Math.abs(a[0] - e) < ex && Math.abs(b[0] - e) < ex)
    || (Math.abs(a[1] - s) < ey && Math.abs(b[1] - s) < ey)
    || (Math.abs(a[1] - n) < ey && Math.abs(b[1] - n) < ey);
}

/** @param {Position} a @param {Position} b */
const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-12 && Math.abs(a[1] - b[1]) < 1e-12;

/**
 * The outline of a polygon from its fragments, as MultiLineString coordinates: each fragment's rings
 * cut to its tile's square, the stretches a deeper loaded tile covers taken from that tile only,
 * consecutive pieces joined into lines. A fragment with no tile (a GeoJSON source's whole feature)
 * gives its rings as they are.
 * @param {Fragment[]} fragments
 * @returns {Position[][]}
 */
export function outlineFromFragments(fragments) {
  const tiles = fragments
    .filter((f) => Number.isFinite(f.z) && Number.isFinite(f.x) && Number.isFinite(f.y))
    .map((f) => ({ z: /** @type {number} */ (f.z), box: tileBounds(/** @type {number} */ (f.z), /** @type {number} */ (f.x), /** @type {number} */ (f.y)) }));
  /** @type {Position[][]} */
  const lines = [];
  /** @type {Set<string>} */
  const seenTiles = new Set();
  for (const fragment of fragments) {
    const tiled = Number.isFinite(fragment.z) && Number.isFinite(fragment.x) && Number.isFinite(fragment.y);
    if (!tiled) {
      for (const ring of ringsOf(fragment.geometry)) if (ring.length > 1) lines.push(ring.map((p) => /** @type {Position} */ ([p[0], p[1]])));
      continue;
    }
    const z = /** @type {number} */ (fragment.z);
    // One feature can come twice from one tile (a source queried twice): draw it once.
    const tileKey = `${z}/${fragment.x}/${fragment.y}/${JSON.stringify(fragment.geometry?.coordinates)?.length}`;
    if (seenTiles.has(tileKey)) continue;
    seenTiles.add(tileKey);
    const box = tileBounds(z, /** @type {number} */ (fragment.x), /** @type {number} */ (fragment.y));
    const deeper = tiles.filter((t) => t.z > z).map((t) => t.box);
    const insideDeeper = (/** @type {Position} */ p) => deeper.some(([w, s, e, n]) => p[0] > w && p[0] < e && p[1] > s && p[1] < n);
    for (const ring of ringsOf(fragment.geometry)) {
      /** @type {Position[] | null} */
      let line = null;
      for (let i = 1; i < ring.length; i += 1) {
        const a = /** @type {Position} */ (ring[i - 1]);
        const b = /** @type {Position} */ (ring[i]);
        const piece = clipSegment(a, b, box);
        const keep = piece && !same(piece[0], piece[1]) && !onTileEdge(piece[0], piece[1], box)
          && !insideDeeper([(piece[0][0] + piece[1][0]) / 2, (piece[0][1] + piece[1][1]) / 2]);
        if (!piece || !keep) {
          line = null;
          continue;
        }
        const last = line ? /** @type {Position} */ (line[line.length - 1]) : null;
        if (line && last && same(last, piece[0])) {
          line.push(piece[1]);
        } else {
          line = [piece[0], piece[1]];
          lines.push(line);
        }
      }
    }
  }
  return lines;
}
