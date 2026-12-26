/**
 * Which feature the pointer is on, from one layer's hover query (w59-hover, 18 Dec 2026).
 *
 * WHY
 *
 * An area layer is drawn as a fill with an outline layer above it, and the hover query asks both.
 * MapLibre lists hits top layer first, so every outline under the pointer comes before any fill.
 * On a boundary line the outlines of both areas sharing it are hit, in drawing order, and the first
 * was often the neighbour's: with the pointer just inside one area, the area next to it lit, and
 * coming from that neighbour it stayed lit. On a map made of several layers (one per province), a
 * layer with only its outline under the pointer lit its area over the area another layer's fill
 * held (found by w58-maps, 17 Dec 2026).
 *
 * Only a fill says which area a point is in. So a fill hit wins. Without one, an area's outline
 * means the pointer is outside that area and lights nothing; a line's or a point's own hit (a
 * line or point layer, or a line feature in an area layer) still counts.
 *
 * Pure: no MapLibre, no DOM.
 */

/** @typedef {{ layer?: { id?: string } | null, geometry?: { type?: string } | null }} HoverHit */

const AREA_GEOMETRIES = new Set(['Polygon', 'MultiPolygon']);

/**
 * The hit the pointer is on, or undefined for none.
 * @template {HoverHit} T
 * @param {readonly T[]} hits  the query's hits, top layer first
 * @param {string} fillLayerId  the layer's fill (absent for a line or point layer)
 * @returns {T | undefined}
 */
export function pickHoverHit(hits, fillLayerId) {
  const fill = hits.find((hit) => hit.layer?.id === fillLayerId);
  if (fill) return fill;
  return hits.find((hit) => !AREA_GEOMETRIES.has(String(hit.geometry?.type)));
}

/**
 * The hit a click opens: the one the pointer is on, as the hover lights it. Only where it is on
 * none does the nearest hit of the box round it count (a thin line, a point, an islet), and then not
 * another area where some other layer's area holds the pointer: a click just inside a border opened
 * the neighbour (26 Dec 2026).
 * @template {HoverHit} T
 * @param {{ at: readonly T[], near: readonly T[], fillLayerId: string, heldElsewhere: boolean }} hits
 *   at: under the pointer; near: in the box round it, both top layer first
 * @returns {T | undefined}
 */
export function pickClickHit({ at, near, fillLayerId, heldElsewhere }) {
  return pickHoverHit(at, fillLayerId)
    ?? near.find((hit) => !heldElsewhere || !AREA_GEOMETRIES.has(String(hit.geometry?.type)));
}
