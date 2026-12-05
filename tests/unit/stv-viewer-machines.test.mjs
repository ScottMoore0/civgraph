// The STV count viewer's state machines (packages/map/stv-viewer/state-machines.mjs, rule R7):
// each table pinned, every move it does not list shown to throw, the walks the viewer makes
// shown to work, and the classic scripts held to moving the machines rather than flags. The
// scripts cannot import the module, so the host hands it over as globalThis.civgraphViewerMachines.
//
//   node --test <this file>   (also run by npm run test:unit)
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { FORUM_PLAYBACK, PREVIEW_RESTORE, VIEWER_MACHINES } from '@civgraph/map/stv-viewer/state-machines.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');

/** Every (from, to) pair: the listed ones work from a run started there, the rest throw and leave the run where it was. */
function assertTableEnforced(machine) {
  for (const from of machine.states) {
    for (const to of machine.states) {
      const run = machine.start(from);
      if (machine.transitions[from].includes(to)) {
        assert.equal(run.to(to), to);
      } else {
        assert.throws(() => run.to(to), /is not a transition/, `${machine.name}: ${from} -> ${to} should throw`);
        assert.equal(run.state(), from, 'a refused move leaves the state as it was');
      }
    }
  }
}

test('FORUM_PLAYBACK: the table, and every move it does not list throws', () => {
  assert.equal(FORUM_PLAYBACK.initial, 'stopped');
  assert.deepEqual(FORUM_PLAYBACK.transitions, {
    stopped: ['stopped', 'playing', 'frozen'],
    playing: ['stopped', 'frozen'],
    frozen: ['stopped', 'playing'],
  });
  assertTableEnforced(FORUM_PLAYBACK);
  // The forbidden moves, by name: a frozen count is played, never frozen again; a playing one is
  // never started again.
  assert.throws(() => FORUM_PLAYBACK.assertTransition('frozen', 'frozen'), /frozen -> frozen is not a transition/);
  assert.throws(() => FORUM_PLAYBACK.assertTransition('playing', 'playing'), /playing -> playing is not a transition/);
});

test('FORUM_PLAYBACK: the walks the forum count makes', () => {
  // More than one count: it plays, the pause button freezes it, play resumes, the last count stops it.
  FORUM_PLAYBACK.assertPath(['playing', 'frozen', 'playing', 'stopped']);
  // One count only: it stops at once; step and restart stop it again; pause then freezes it.
  FORUM_PLAYBACK.assertPath(['stopped', 'stopped', 'frozen', 'stopped']);
  const run = FORUM_PLAYBACK.start();
  run.to('playing');
  run.to('frozen');
  assert.equal(run.done(), false);
  assert.deepEqual(run.history(), ['stopped', 'playing', 'frozen']);
});

test('PREVIEW_RESTORE: the table, and every move it does not list throws', () => {
  assert.equal(PREVIEW_RESTORE.initial, 'idle');
  assert.deepEqual(PREVIEW_RESTORE.transitions, {
    idle: ['restoring'],
    restoring: ['restored', 'empty'],
    restored: ['restoring'],
    empty: ['restoring'],
  });
  assertTableEnforced(PREVIEW_RESTORE);
  // A restore never starts inside another (the second is ignored before it moves the machine),
  // and a preview is never put back without restoring.
  assert.throws(() => PREVIEW_RESTORE.assertTransition('restoring', 'restoring'), /is not a transition/);
  assert.throws(() => PREVIEW_RESTORE.assertTransition('idle', 'restored'), /is not a transition/);
  PREVIEW_RESTORE.assertPath(['restoring', 'restored', 'restoring', 'empty', 'restoring', 'restored']);
});

test('VIEWER_MACHINES is what the classic scripts are handed', () => {
  assert.deepEqual(Object.keys(VIEWER_MACHINES).sort(), ['forumPlayback', 'previewRestore']);
  assert.equal(VIEWER_MACHINES.forumPlayback, FORUM_PLAYBACK);
  assert.equal(VIEWER_MACHINES.previewRestore, PREVIEW_RESTORE);
  assert.ok(Object.isFrozen(VIEWER_MACHINES));
});

test('the classic scripts move the machines, not flags, and the host hands them over', () => {
  const stages = read('packages/map/stv-viewer/stages2.js');
  assert.match(stages, /playback: viewerMachines\(\)\.forumPlayback\.start\(\)/);
  assert.doesNotMatch(stages, /pausedMidFrame|state\.isPaused|state\.playing\b/);
  const manager = read('packages/map/stv-viewer/animation_preview_manager.js');
  assert.match(manager, /restore: viewerMachines\(\)\.previewRestore\.start\(\)/);
  assert.doesNotMatch(manager, /\brestoring:|data\.restoring\b/);
  // The host (election-manager.js today; wherever its runtime loader lives) hands them over.
  const files = (dir) => readdirSync(path.join(ROOT, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (statSync(path.join(ROOT, rel)).isDirectory()) return name === 'build' ? [] : files(rel);
    return /\.m?js$/.test(name) ? [rel] : [];
  });
  const hosts = [...files('packages/map/app'), ...files('packages/map/src')].filter((file) => /civgraphViewerMachines \?\?= VIEWER_MACHINES/.test(read(file)));
  assert.equal(hosts.length, 1, 'one host module hands the classic scripts VIEWER_MACHINES');
});
