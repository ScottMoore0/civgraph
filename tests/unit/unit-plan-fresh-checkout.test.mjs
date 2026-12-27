// The records build's first write on a fresh checkout, which has no tmp/records: writing a step's plan
// makes the folder. GitHub's test run stopped here (ENOENT) on every push from 30 November to
// 26 December 2026, and nothing after it ran.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { unitPlan, writeUnitPlan } from '@civgraph/loader/units.mjs';

test('a step plan is written where the build folder does not exist yet, and its command reads it back', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'civgraph-fresh-'));
  try {
    const dir = path.join(root, 'tmp', 'records');
    const file = writeUnitPlan(dir, { step: 'elections', readRun: null, writeRun: 'abc', known: ['a'], stale: [] });
    assert.equal(file, path.join(dir, 'units-plan-elections.json'));
    const plan = unitPlan({ CIVGRAPH_UNIT_PLAN: file, CIVGRAPH_UNIT_MODE: 'units' });
    assert.deepEqual([plan?.step, plan?.mode, plan?.dir, plan?.known], ['elections', 'all', dir, ['a']]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('records:build writes its plans only through writeUnitPlan', () => {
  const build = readFileSync(path.join(REPO_ROOT, 'packages/loader/src/build-records-db.mjs'), 'utf8');
  assert.match(build, /writeUnitPlan\(BUILD_ABS,/);
  assert.doesNotMatch(build, /units-plan-/);
});
