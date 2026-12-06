/**
 * npm run worktree:clear-outputs (scripts/dev/worktree/clear-outputs.mjs): it deletes a finished
 * worktree's build output and never follows or deletes a junction or symbolic link (deleting through
 * one wiped main's node_modules on 25 Nov 2026), and it picks only worktrees that are merged and
 * have commits of their own.
 */
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chooseWorktrees, clearFolder, newestWrite, SETTINGS } from '../../scripts/dev/worktree/clear-outputs.mjs';

/** A temporary tree: a worktree with build output, and an outside folder its links point at. */
function fixture() {
  const top = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'cg-clear-')));
  const wt = path.join(top, 'wt');
  const outside = path.join(top, 'snapshot');
  const records = path.join(wt, 'tmp', 'records');
  mkdirSync(path.join(records, 'browse', 'persons'), { recursive: true });
  mkdirSync(path.join(records, 'graph'), { recursive: true });
  mkdirSync(path.join(outside, 'elections'), { recursive: true });
  mkdirSync(path.join(outside, 'deep', 'sub'), { recursive: true });
  writeFileSync(path.join(records, 'civgraph-records.sqlite'), 'x'.repeat(1000));
  writeFileSync(path.join(records, 'browse', 'persons', 'p1.json'), 'y'.repeat(200));
  writeFileSync(path.join(records, 'graph', 'g.json'), 'z'.repeat(30));
  writeFileSync(path.join(outside, 'elections', 'keep.json'), 'KEEP');
  writeFileSync(path.join(outside, 'deep', 'keep2.json'), 'KEEP2');
  writeFileSync(path.join(outside, 'deep', 'sub', 'keep3.json'), 'KEEP3');
  // A snapshot junction among tmp/records' children, as worktree:new makes them, and one deeper down.
  symlinkSync(path.join(outside, 'elections'), path.join(records, 'elections'), 'junction');
  symlinkSync(path.join(outside, 'deep'), path.join(records, 'graph', 'linked'), 'junction');
  return { top, wt, outside, records };
}

/** @param {string} p */
const isLink = (p) => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };

test('CO-01 the build output goes; every junction, and what it points at, stays', () => {
  const { top, wt, outside, records } = fixture();
  try {
    const dry = clearFolder(records, { dryRun: true, within: wt });
    assert.equal(dry.bytes, 1230);
    assert.equal(dry.files, 3);
    assert.ok(existsSync(path.join(records, 'civgraph-records.sqlite')), 'a dry run deletes nothing');

    const result = clearFolder(records, { within: wt });
    assert.equal(result.bytes, 1230);
    assert.equal(result.files, 3);
    assert.deepEqual(result.linksKept.map((p) => path.relative(records, p)).sort(), ['elections', path.join('graph', 'linked')].sort());
    assert.ok(!existsSync(path.join(records, 'civgraph-records.sqlite')));
    assert.ok(!existsSync(path.join(records, 'browse')), 'an emptied folder goes');
    // The links are still links, the folder holding one is kept, and the targets are untouched.
    assert.ok(isLink(path.join(records, 'elections')));
    assert.ok(isLink(path.join(records, 'graph', 'linked')));
    assert.equal(readFileSync(path.join(outside, 'elections', 'keep.json'), 'utf8'), 'KEEP');
    assert.equal(readFileSync(path.join(outside, 'deep', 'keep2.json'), 'utf8'), 'KEEP2');
    assert.ok(existsSync(records), 'the folder itself stays');
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});

test('CO-02 a folder that is itself a link, or lies behind one, is left whole', () => {
  const { top, wt, outside } = fixture();
  try {
    // The output folder itself a junction into the snapshot.
    const linked = path.join(wt, 'tmp', 'persons');
    symlinkSync(path.join(outside, 'elections'), linked, 'junction');
    const asLink = clearFolder(linked, { within: wt });
    assert.equal(asLink.bytes, 0);
    assert.deepEqual(asLink.linksKept, [linked]);
    // A path that reaches the snapshot through a junction above it: its real path is elsewhere.
    const behind = path.join(wt, 'tmp', 'records', 'graph', 'linked', 'sub');
    const through = clearFolder(behind, { within: wt });
    assert.equal(through.bytes, 0);
    assert.deepEqual(through.refused, [behind]);
    assert.equal(readFileSync(path.join(outside, 'deep', 'sub', 'keep3.json'), 'utf8'), 'KEEP3');
    // A real folder outside the worktree is refused.
    const away = clearFolder(path.join(outside, 'deep'), { within: wt });
    assert.equal(away.bytes, 0);
    assert.equal(away.refused.length, 1);
    assert.ok(existsSync(path.join(outside, 'deep', 'keep2.json')));
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});

test('CO-03 a file symbolic link is kept and its target survives (where the OS lets us make one)', (t) => {
  const { top, wt, outside, records } = fixture();
  try {
    const link = path.join(records, 'linked-file.json');
    try { symlinkSync(path.join(outside, 'elections', 'keep.json'), link, 'file'); } catch { t.skip('no privilege to make a file symlink here'); return; }
    const result = clearFolder(records, { within: wt });
    assert.ok(result.linksKept.includes(link));
    assert.ok(isLink(link));
    assert.equal(readFileSync(path.join(outside, 'elections', 'keep.json'), 'utf8'), 'KEEP');
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});

test('CO-04 only merged worktrees with commits of their own, idle for a while, are chosen', () => {
  const now = Date.UTC(2026, 11, 6, 12);
  const list = [
    { path: '/main', branch: 'main', head: 'm' },
    { path: '/wt/done', branch: 'done', head: 'd1' },
    { path: '/wt/fresh', branch: 'fresh', head: 'm' },
    { path: '/wt/open', branch: 'open', head: 'o1' },
    { path: '/wt/busy', branch: 'busy', head: 'b1' },
    { path: '/wt/old', branch: 'old', head: 'x1' },
    { path: '/wt/det', head: 'd1', detached: true },
  ];
  const choices = chooseWorktrees(list, {
    merged: (head) => head !== 'o1',
    cutFrom: (branch) => ({ done: 'm0', fresh: 'm', busy: 'm0', old: '' })[branch] ?? 'm0',
    newestWrite: (wt) => (wt === '/wt/busy' ? now - 5 * 60_000 : now - 3 * 3600_000),
    now,
    idleMinutes: 60,
  });
  const verdict = Object.fromEntries(choices.map((c) => [c.branch || c.path, `${c.verdict}: ${c.reason}`]));
  assert.equal(choices.length, 6, 'the main checkout is never a candidate');
  assert.match(verdict['done'], /^clear/);
  assert.match(verdict['fresh'], /^skip: no commits of its own/);
  assert.match(verdict['open'], /^skip: not merged/);
  assert.match(verdict['busy'], /^skip: outputs written 5 min ago/);
  assert.match(verdict['old'], /^skip: cannot tell/);
  assert.match(verdict['/wt/det'], /^skip: detached/);
});

test('CO-05 the idle check reads modification times without following links', () => {
  const { top, records } = fixture();
  try {
    const newest = newestWrite(records);
    assert.ok(newest > 0);
    assert.equal(newestWrite(path.join(top, 'absent')), 0);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});

test('CO-06 the settings name folders inside the worktree, never node_modules or the worktree itself', () => {
  assert.ok(SETTINGS.folders.length > 0 && SETTINGS.idleMinutes >= 30);
  for (const folder of SETTINGS.folders) {
    assert.match(folder, /^tmp\/[a-z-]+$/, folder);
    assert.ok(!/node_modules|\.git/.test(folder));
  }
});
