// When a long, narrow list flows into side-by-side blocks (packages/ui/src/columns.mjs, planColumns).
// The flowing itself is tested in the browser: tests/browser/person-page.spec.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planColumns } from '@civgraph/ui/columns.mjs';

test('a short list, or one with too little room, stays one block', () => {
  assert.deepEqual(planColumns({ count: 20, naturalWidth: 200, availableWidth: 2000 }), { columns: 1, perColumn: 20, slices: [[0, 20]] });
  assert.equal(planColumns({ count: 60, naturalWidth: 400, availableWidth: 799 }).columns, 1);
  // Twice the natural width and the gap between is the least that flows.
  assert.equal(planColumns({ count: 60, naturalWidth: 400, availableWidth: 815 }).columns, 1);
  assert.equal(planColumns({ count: 60, naturalWidth: 400, availableWidth: 816 }).columns, 2);
  assert.equal(planColumns({ count: 60, naturalWidth: 0, availableWidth: 2000 }).columns, 1);
  assert.equal(planColumns({ count: 0, naturalWidth: 100, availableWidth: 2000 }).columns, 1);
});

test('never more than three blocks, filled in order down each', () => {
  const plan = planColumns({ count: 87, naturalWidth: 200, availableWidth: 3000 });
  assert.equal(plan.columns, 3);
  assert.equal(plan.perColumn, 29);
  assert.deepEqual(plan.slices, [[0, 29], [29, 58], [58, 87]]);
  assert.equal(planColumns({ count: 87, naturalWidth: 200, availableWidth: 3000, maxColumns: 2 }).columns, 2);
});

test('no block is left nearly empty or empty', () => {
  // 21 rows: three blocks of 7 at the default 8 a block would be too thin, so two.
  const plan = planColumns({ count: 21, naturalWidth: 100, availableWidth: 3000 });
  assert.equal(plan.columns, 2);
  assert.deepEqual(plan.slices, [[0, 11], [11, 21]]);
  // 25 rows, room for three: 9, 9 and 7, never a fourth.
  const three = planColumns({ count: 25, naturalWidth: 100, availableWidth: 3000 });
  assert.deepEqual(three.slices, [[0, 9], [9, 18], [18, 25]]);
  for (const count of [21, 22, 33, 40, 41, 100]) {
    const p = planColumns({ count, naturalWidth: 100, availableWidth: 3000 });
    assert.equal(p.slices.length, p.columns);
    assert.equal(p.slices.at(-1)?.[1], count);
    assert.ok(p.slices.every(([a, b]) => b > a));
  }
});

test('the thresholds can be set', () => {
  assert.equal(planColumns({ count: 12, naturalWidth: 100, availableWidth: 3000, minRows: 10, minPerColumn: 4 }).columns, 3);
  assert.equal(planColumns({ count: 12, naturalWidth: 100, availableWidth: 3000 }).columns, 1);
});
