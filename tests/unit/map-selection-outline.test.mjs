// A selected polygon's outline from its vector-tile fragments, the tile seams cut away
// (packages/map/src/renderer/selection-outline.mjs; map UI review 28 Nov 2026, item 5).
//   node --test map-selection-outline.test.mjs (from the unit tests' folder)
import test from 'node:test';
import assert from 'node:assert/strict';

const { tileBounds, clipSegment, outlineFromFragments } = await import('@civgraph/map/renderer/selection-outline.mjs');

const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 1e-9;

test('a tile’s square in degrees', () => {
  const [w, s, e, n] = tileBounds(0, 0, 0);
  assert.equal(w, -180);
  assert.equal(e, 180);
  assert.ok(near(n, 85.0511287798066) && near(s, -85.0511287798066));
  const [w1, s1, e1, n1] = tileBounds(1, 1, 0);
  assert.deepEqual([w1, e1], [0, 180]);
  assert.ok(near(s1, 0) && n1 > 85);
});

test('a segment cut to a box', () => {
  assert.deepEqual(clipSegment([-1, 0.5], [2, 0.5], [0, 0, 1, 1]), [[0, 0.5], [1, 0.5]]);
  assert.equal(clipSegment([-1, 2], [2, 2], [0, 0, 1, 1]), null);
  assert.deepEqual(clipSegment([0.2, 0.2], [0.4, 0.4], [0, 0, 1, 1]), [[0.2, 0.2], [0.4, 0.4]]);
});

/**
 * Two tiles side by side at zoom 2 (x 1 and 2, y 1), and a square across the line between them,
 * each tile holding its half with a buffer: the clip edges lie outside each tile's square.
 */
const [w1, s1, e1, n1] = tileBounds(2, 1, 1);
const [, , e2] = tileBounds(2, 2, 1);
const mid = e1; // the line between the two tiles
const south = s1 + (n1 - s1) * 0.25;
const north = s1 + (n1 - s1) * 0.75;
const west = w1 + (e1 - w1) * 0.5;
const east = mid + (e2 - mid) * 0.5;
const buffer = (e1 - w1) * 0.02;
const ring = (/** @type {number} */ x0, /** @type {number} */ x1) => [[[x0, south], [x1, south], [x1, north], [x0, north], [x0, south]]];

test('two tiles’ fragments: the outline has no seam down the middle', () => {
  const fragments = [
    { z: 2, x: 1, y: 1, geometry: { type: 'Polygon', coordinates: ring(west, mid + buffer) } },
    { z: 2, x: 2, y: 1, geometry: { type: 'Polygon', coordinates: ring(mid - buffer, east) } }
  ];
  const lines = outlineFromFragments(fragments);
  const segments = lines.flatMap((line) => line.slice(1).map((p, i) => [/** @type {number[]} */ (line[i]), p]));
  const verticals = segments.filter(([a, b]) => near(/** @type {number} */ (a?.[0]), /** @type {number} */ (b?.[0])));
  assert.deepEqual(verticals.map(([a]) => a?.[0]).sort((x, y) => Number(x) - Number(y)), [west, east], 'only the two real sides are vertical');
  // The south and north edges are drawn across both tiles, end to end.
  const span = (/** @type {number} */ y) => segments.filter(([a, b]) => near(Number(a?.[1]), y) && near(Number(b?.[1]), y)).flatMap(([a, b]) => [Number(a?.[0]), Number(b?.[0])]);
  assert.ok(near(Math.min(...span(south)), west) && near(Math.max(...span(south)), east));
  assert.ok(near(Math.min(...span(north)), west) && near(Math.max(...span(north)), east));
});

test('a tile built with no buffer: the clip edge on the tile’s own edge is dropped too', () => {
  const lines = outlineFromFragments([
    { z: 2, x: 1, y: 1, geometry: { type: 'Polygon', coordinates: ring(west, mid) } },
    { z: 2, x: 2, y: 1, geometry: { type: 'Polygon', coordinates: ring(mid, east) } }
  ]);
  assert.equal(lines.filter((line) => line.every((p) => near(p[0], mid))).length, 0);
});

test('a parent tile kept while its child loads: the child’s stretch is not drawn twice', () => {
  // The child (zoom 2, x 2, y 1) lies inside the parent (zoom 1, x 1, y 0); a square inside the child.
  const [cw, cs, ce, cn] = tileBounds(2, 2, 1);
  const x0 = cw + (ce - cw) * 0.25;
  const x1 = cw + (ce - cw) * 0.75;
  const y0 = cs + (cn - cs) * 0.25;
  const y1 = cs + (cn - cs) * 0.75;
  const square = [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
  const lines = outlineFromFragments([
    { z: 1, x: 1, y: 0, geometry: { type: 'Polygon', coordinates: square } },
    { z: 2, x: 2, y: 1, geometry: { type: 'Polygon', coordinates: square } }
  ]);
  assert.equal(lines.length, 1, 'drawn once, from the deeper tile');
  assert.equal(lines[0]?.length, 5);
});

test('a whole feature with no tile (a GeoJSON source) is its rings', () => {
  const lines = outlineFromFragments([{ geometry: { type: 'MultiPolygon', coordinates: [ring(0, 1), ring(2, 3)] } }]);
  assert.equal(lines.length, 2);
  assert.equal(lines[0]?.length, 5);
});
