// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemListFlags } from '../../scripts/lib/item-lists.mjs';

const row = (/** @type {object} */ x = {}) => ({ id: 'papers', stage: { reached: 'stored', extracted: 'part' }, locations: [{}], ...x });
/** @type {Record<string, import('../../scripts/lib/item-lists.mjs').List>} */
const lists = {
  'papers.json': { items: [{ id: 'a', held: 'yes', read: { state: 'not read' } }, { id: 'b', held: 'part', readFor: [{ what: 'Table 1' }] }, { id: 'c', held: 'no' }] },
  'blank.json': { items: [{ id: 'a', held: 'yes', stage: 'held; no reading recorded' }, { id: 'b', held: 'yes', read: {} }, { id: 'c', held: 'yes', read: 'not read' }, { id: 'd', held: 'no' }] },
  'whole.json': { reading: 'every file read by program', items: [{ id: 'a', held: 'yes' }] },
  'empty.json': { items: [] },
};
const disk = { listOf: (/** @type {string} */ f) => lists[f] ?? null, exists: (/** @type {string} */ p) => p === 'E:/manifest.csv' };
const flags = (/** @type {object} */ x) => itemListFlags([row(x)], disk);
const checked = '2026-12-27';

test('a held collection that only gives a count is flagged', () => assert.match(flags({})[0] ?? '', /^no item list: papers/));
test('a list, a manifest of its own, or a reason will do', () => {
  assert.deepEqual(flags({ itemList: { file: 'papers.json', items: 3, checked } }), []);
  assert.deepEqual(flags({ itemList: { manifest: 'E:/manifest.csv', checked } }), []);
  assert.deepEqual(flags({ itemList: { none: 'one book', checked } }), []);
});
test('a list that is gone, unreadable, empty or of another length is flagged', () => {
  assert.match(flags({ itemList: { file: 'lost.json', checked } })[0] ?? '', /cannot be read/);
  assert.match(flags({ itemList: { file: 'empty.json', checked } })[0] ?? '', /is empty/);
  assert.match(flags({ itemList: { file: 'papers.json', items: 116, checked } })[0] ?? '', /says 116 items, items\/papers\.json has 3/);
  assert.match(flags({ itemList: { manifest: 'E:/gone.csv', checked } })[0] ?? '', /gone/);
  assert.match(flags({ itemList: { file: 'papers.json', none: 'one book', checked } })[0] ?? '', /not 2/);
});
test('what is not held, or only cited, needs none', () => {
  assert.deepEqual(flags({ stage: { reached: 'not-held', extracted: 'none' } }), []);
  assert.deepEqual(flags({ citedOnly: { kind: 'book', noted: checked } }), []);
  assert.deepEqual(flags({ locations: [] }), []);
});
test('a held item that does not say how far it has been read is flagged; "not read" is an answer', () => {
  assert.match(flags({ itemList: { file: 'blank.json', checked } })[0] ?? '', /^no reading state: papers: 2 held items, such as a, b \(/);
  assert.deepEqual(flags({ itemList: { file: 'whole.json', checked } }), []);
  for (const extracted of ['all', 'none', 'not-applicable']) assert.deepEqual(flags({ stage: { reached: 'stored', extracted }, itemList: { file: 'blank.json', checked } }), []);
  assert.equal(flags({ stage: { reached: 'stored', extracted: 'unknown' }, itemList: { file: 'blank.json', checked } }).length, 1);
});
test('the items without a reading state when the rule came in are let be, and one more is flagged', () => {
  assert.deepEqual(flags({ itemList: { file: 'blank.json', noReading: 2, checked } }), []);
  assert.match(flags({ itemList: { file: 'blank.json', noReading: 1, checked } })[0] ?? '', /2 held items, 1 before/);
});
