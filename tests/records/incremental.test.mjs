// The incremental records build at full size: the build in place (incremental or not) holds the
// same rows as a full build of the same tree (packages/loader/src/compare-records.mjs). It builds
// again with --full, so it is opt-in, as the determinism test is: RECORDS_INCREMENTAL=1.
// The unit test records-incremental.test.mjs holds the same property on a small database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { compareRecords } from '@civgraph/loader/compare-records.mjs';

const DB = path.join(REPO_ROOT, 'tmp/records/civgraph-records.sqlite');
const on = process.env['RECORDS_INCREMENTAL'] === '1';

test('the build in place equals a full build of the same tree', { skip: (!on || !existsSync(DB)) && 'set RECORDS_INCREMENTAL=1 with a build present', timeout: 3_600_000 }, () => {
  const kept = path.join(REPO_ROOT, 'tmp/records/incremental-check.sqlite');
  copyFileSync(DB, kept);
  try {
    const run = spawnSync(process.execPath, ['packages/loader/src/build-records-db.mjs', '--full'], { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    assert.equal(run.status, 0, run.stderr.slice(-2000));
    const result = compareRecords(kept, DB);
    const differing = Object.entries(result.tables).filter(([, c]) => c.a !== c.b || c.onlyA || c.onlyB);
    assert.deepEqual(differing, [], 'tables differ');
    assert.ok(result.identical, JSON.stringify(result.dataset));
  } finally {
    rmSync(kept, { force: true });
  }
});
