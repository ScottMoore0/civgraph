// The owner signs the statistics off as a batch (8 Dec 2026): a row covers the statistics its topics
// had that day, and stops covering them when one is added or taken away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { idsFingerprint, readSignOffs } from '../../scripts/lib/catalogue-signoffs.mjs';

const statistics = [{ id: 'a', topic: 'x' }, { id: 'b', topic: 'x' }, { id: 'c', topic: 'y' }, { id: 'old', topic: 'x' }];
const row = { topics: ['x'], maps: 2, sha256: idsFingerprint(['b', 'a']), by: 'owner', date: '2026-12-08' };
const known = new Set(['old']);

test('a batch sign-off covers its topics\' statistics, and no others', () => {
  const { signed, batches } = readSignOffs([{ id: 'map-1', by: 'owner', date: '2026-01-01' }, row], statistics, known);
  assert.deepEqual([...signed].sort(), ['a', 'b', 'map-1']);
  assert.deepEqual(batches.map((b) => [b.ids, b.matches]), [[['a', 'b'], true]]);
});

test('a statistic added, removed or swapped voids it, and so does a row nobody signed', () => {
  const covers = (list, r = row) => readSignOffs([r], list, known).signed.size;
  assert.equal(covers([...statistics, { id: 'new', topic: 'x' }]), 0);
  assert.equal(covers(statistics.slice(1)), 0);
  assert.equal(covers([{ id: 'z', topic: 'x' }, ...statistics.slice(1)]), 0);
  assert.equal(covers(statistics, { ...row, by: '' }), 0);
});
