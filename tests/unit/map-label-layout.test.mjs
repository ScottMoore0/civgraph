import test from 'node:test';
import assert from 'node:assert/strict';
import { createLabelLayout, LABEL_GAP_X_PX, labelElementsOverlap, labelsCollide, leastLabelSize, wrapLabel } from '@civgraph/map/renderer/label-layout.mjs';

/** Every letter half the text size wide, as a canvas would answer. */
const measure = (/** @type {string} */ text, /** @type {number} */ size) => text.length * size * 0.5;
const at10 = (/** @type {string} */ line) => measure(line.trim(), 10);

test('a label breaks after spaces, hyphens, dashes and slashes, and its lines joined are the label', () => {
  for (const [text, lines] of /** @type {Array<[string, string[]]>} */ ([
    ['Ballybough', ['Ballybough']],
    ['Londonderry/Derry/Strabane/Omagh', ['Londonderry/Derry/Strabane/', 'Omagh']],
    ['Tipperary (North Riding) County Council', ['Tipperary (North Riding) ', 'County Council']],
    ['Stillorgan-Leopardstown-Kilmacud', ['Stillorgan-Leopardstown-', 'Kilmacud']],
    ['Northern Ireland/Tuaisceart Eireann', ['Northern Ireland/Tuaisceart ', 'Eireann']]
  ])) {
    const out = wrapLabel(text, at10);
    assert.deepEqual(out.lines, lines);
    assert.equal(out.lines.join(''), text);
    assert.deepEqual(out.widths, lines.map((line) => at10(line.trimEnd())), 'a trailing space takes no room');
  }
});

test('a word wider than the limit keeps its line and its true width', () => {
  assert.deepEqual(wrapLabel('Llanfairpwllgwyngyllgogerychwyrndrobwll Two', at10), { lines: ['Llanfairpwllgwyngyllgogerychwyrndrobwll ', 'Two'], widths: [195, 15] });
});

test('a layout grows with the text size and the Irish line, and is measured once', () => {
  let calls = 0;
  const layout = createLabelLayout((text, size) => { calls += 1; return measure(text, size); });
  const one = layout('Ballybough', '', 12);
  assert.deepEqual([one.width, one.height, one.secondLines], [60, 12 * 1.15, []]);
  const two = layout('Ballybough', 'An Baile Bocht', 12);
  assert.equal(two.secondSize, 10);
  assert.equal(two.width, 70, 'the Irish line is the wider');
  assert.ok(two.height > one.height);
  assert.ok(layout('Ballybough', '', 24).height > one.height);
  assert.equal(layout('Baile  Bocht ', '', 12).width, layout('Baile Bocht', '', 12).width, 'spaces are drawn as one');
  const before = calls;
  assert.equal(layout('Ballybough', '', 12), one);
  assert.equal(calls, before, 'remembered');
});

test('Westmeath County Council no longer keeps a neighbour 130 px away off the map', () => {
  const size = createLabelLayout(measure)('Westmeath County Council', '', 13);
  assert.equal(size.lines.length, 2);
  const here = { x: 100, y: 100, size };
  assert.equal(labelsCollide(here, { x: 230, y: 100, size }), false);
  assert.equal(labelsCollide(here, { x: 100 + size.width + LABEL_GAP_X_PX - 1, y: 100, size }), true, 'closer than the gap');
});

test('a short line takes only its own room, but two elements never overlap', () => {
  const layout = createLabelLayout(measure);
  const cavan = { x: 100, y: 100, size: layout('Cavan County Council', 'Comhairle Contae an Chabhain Theas', 12) };
  const below = { x: 10, y: 100 + cavan.size.height / 2 + 9, size: layout('Longford', '', 12) };
  assert.equal(cavan.size.rows.length, 3);
  assert.equal(labelsCollide(cavan, below), false, 'beside the short last line');
  assert.equal(labelsCollide(below, cavan), false, 'the same from the other side');
  const under = { ...below, x: 100 };
  assert.equal(labelsCollide(cavan, under), true, 'right under it, within the gap');
  assert.equal(labelElementsOverlap(cavan, under), false);
  assert.equal(labelsCollide(cavan, { ...below, y: below.y - 5 }), true, 'the elements would overlap');
});

test('where the least label overlaps an element, so does every label', () => {
  const layout = createLabelLayout(measure);
  const there = { x: 0, y: 0, size: layout('Galway County Council', '', 12) };
  for (let x = 0; x < 120; x += 3) for (let y = 0; y < 60; y += 3) {
    if (labelElementsOverlap(there, { x, y, size: leastLabelSize(12) })) assert.ok(labelsCollide(there, { x, y, size: layout('Ely', '', 12) }));
  }
});
