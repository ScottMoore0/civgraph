/**
 * What the result screens show, against the records, for every contest (npm run check:screen-results,
 * scripts/check/screen-results.mjs; owner, 26 Dec 2026). Here so that CI and the rebuild before each
 * publish run it with the other tests of the records build. Skipped without a build.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { RECORDS_DB, REPO_ROOT } from '@civgraph/loader/paths.mjs';

const skip = !existsSync(RECORDS_DB) && 'no records build (npm run records:build)';

test('every contest is shown as it is stored: the map\'s panel, the Elections app and Browse', { skip }, () => {
  const run = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/check/screen-results.mjs')], { cwd: REPO_ROOT, encoding: 'utf8' });
  assert.equal(run.status, 0, `${run.stdout}${run.stderr}`.slice(-6000));
});
