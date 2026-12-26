// Which feature a hover query's hits put the pointer on: an area's fill, never the neighbour's
// outline (packages/map/src/renderer/hover-hit.mjs; w59-hover, 18 Dec 2026).
//   node --test map-hover-hit.test.mjs (from the unit tests' folder)
import test from 'node:test';
import assert from 'node:assert/strict';

const { pickClickHit, pickHoverHit } = await import('@civgraph/map/renderer/hover-hit.mjs');

const FILL = 'eds-fill';
const LINE = 'eds-line';
/** @param {string} layer @param {string} type @param {number} id */
const hit = (layer, type, id) => ({ layer: { id: layer }, geometry: { type }, id });

test('on a boundary line, the area whose fill holds the pointer wins over the neighbour listed first', () => {
  const hits = [hit(LINE, 'Polygon', 881), hit(LINE, 'Polygon', 878), hit(FILL, 'Polygon', 878)];
  assert.equal(pickHoverHit(hits, FILL)?.id, 878);
});

test('inside an area, away from any line, its fill is the hit', () => {
  assert.equal(pickHoverHit([hit(FILL, 'MultiPolygon', 82)], FILL)?.id, 82);
});

test('an area’s outline alone (the pointer just outside it) is no hit', () => {
  assert.equal(pickHoverHit([hit(LINE, 'Polygon', 47)], FILL), undefined);
  assert.equal(pickHoverHit([hit(LINE, 'MultiPolygon', 47), hit(LINE, 'Polygon', 48)], FILL), undefined);
});

test('a line or point layer has no fill: its own hit counts', () => {
  assert.equal(pickHoverHit([hit(LINE, 'LineString', 5), hit(LINE, 'LineString', 6)], FILL)?.id, 5);
  assert.equal(pickHoverHit([hit(LINE, 'MultiLineString', 7)], FILL)?.id, 7);
  assert.equal(pickHoverHit([hit(LINE, 'Point', 9)], FILL)?.id, 9);
});

test('a line feature in an area layer counts when no fill holds the pointer, after an outline', () => {
  assert.equal(pickHoverHit([hit(LINE, 'Polygon', 1), hit(LINE, 'LineString', 2)], FILL)?.id, 2);
});

test('no hits, no hit', () => {
  assert.equal(pickHoverHit([], FILL), undefined);
});

test('a click just inside a border opens the area it is in, not the neighbour within reach', () => {
  const near = [hit(LINE, 'Polygon', 2), hit(FILL, 'Polygon', 2), hit(LINE, 'Polygon', 1), hit(FILL, 'Polygon', 1)];
  assert.equal(pickClickHit({ at: [hit(FILL, 'Polygon', 1)], near, fillLayerId: FILL, heldElsewhere: false })?.id, 1);
});

test('a click beside a thin line, a point or an islet still opens it; beside an area, not where another layer holds the pointer', () => {
  const beside = (type, heldElsewhere) => pickClickHit({ at: [], near: [hit(LINE, type, 7)], fillLayerId: FILL, heldElsewhere })?.id;
  assert.equal(beside('LineString', true), 7);
  assert.equal(beside('Point', false), 7);
  assert.equal(beside('Polygon', false), 7);
  assert.equal(beside('Polygon', true), undefined);
});
