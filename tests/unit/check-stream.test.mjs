/**
 * npm run check:stream (scripts/check/stream.mjs; docs/streams.md): what it runs for the touched
 * files, how it reads person-id changes against the published database, and that it puts the
 * working tree back exactly as it found it.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { classifyChanges } from '../../scripts/build/rebuild-changed.mjs';
import { planStreamCheck } from '../../scripts/check/stream.mjs';
import { candidacyChanges, forumPersonIds, personIdChanges, touchedElectionKeys } from '../../scripts/check/stream-persons.mjs';
import { parseStatus, restoreTree, snapshotFile, snapshotTree, treeStatus } from '../../scripts/check/stream-tree.mjs';

const planFor = (/** @type {string[]} */ ...paths) => planStreamCheck(classifyChanges(paths.map((p) => ({ path: p, tracked: true }))));

test('CS-01 the checks follow the touched files', () => {
  const source = planFor('data/elections-source/data/elections/larne-borough-council/1946-09-18/a.json', 'data/elections/persons/label-blanked-identity-keys.csv');
  assert.deepEqual(source.statics, ['check:architecture', 'check:dir-names', 'check:candidate-name-party']);
  assert.equal(source.regenerate, true);
  assert.equal(source.code, false);
  assert.deepEqual(source.parse, ['data/elections-source/data/elections/larne-borough-council/1946-09-18/a.json']);

  const names = planFor('data/elections/ni-local/name-review-decisions.json');
  assert.equal(names.regenerate, true, 'the NI name decisions feed the bundles: regenerate');
  assert.ok(!names.statics.includes('check:candidate-name-party'));

  const maps = planFor('data/database/maps.json');
  assert.ok(maps.statics.includes('check:database-schemas'));
  assert.equal(maps.regenerate, false);

  const code = planFor('scripts/build/build-ni-local-grouped.mjs', 'data/elections/ni-local/round-status.json');
  assert.equal(code.code, true, 'code is told to rebuild as well');
  assert.ok(code.statics.includes('check:boundaries'));
});

test('CS-02 the touched elections are <body>__<date folder>', () => {
  assert.deepEqual(touchedElectionKeys([
    'data/elections-source/data/elections/larne-borough-council/1946-09-18/central.json',
    'data/elections-source/data/elections/larne-borough-council/1946-09-18/inver.json',
    'data/elections-source/data/elections/strabane-urban-district-council/1961/x.json',
    'data/elections-source/data/elections_index.json',
    'data/elections/persons/person_id_merges.csv',
  ]), ['larne-borough-council__1946-09-18', 'strabane-urban-district-council__1961']);
});

test('CS-03 published person ids: a merge redirects, a lost redirect or vanished id is named', () => {
  const published = { persons: new Set(['100', '101', '102', '103', '900005']), merges: new Map([['50', '100'], ['51', '101'], ['52', '102']]) };
  const after = {
    persons: new Set(['100', '102', '103', '200']),
    merges: new Map([['50', '100'], ['51', '102'], ['101', '100']]),
  };
  const c = personIdChanges(published, after);
  assert.deepEqual(c.redirected, [{ id: '101', keep: '100' }]);
  assert.deepEqual(c.retargeted, [{ id: '51', from: '101', to: '102' }]);
  assert.deepEqual(c.unredirected, [{ id: '52', was: '102' }]);
  assert.deepEqual(c.vanished, [], 'a registered non-candidate (900001+) is outside the check');
  assert.equal(c.minted, 1);
  const gone = personIdChanges(published, { persons: new Set(['100', '101', '102']), merges: published.merges });
  assert.deepEqual(gone.vanished, ['103']);
  // An id a 1996 Forum row still carries keeps its page outside the registry: not vanished (w58-records, 99944).
  const paged = personIdChanges(published, { persons: new Set(['100', '101', '102']), merges: published.merges, paged: new Set(['103']) });
  assert.deepEqual(paged.vanished, []);
});

test('CS-03b forumPersonIds reads the ids the Forum rows carry once the fixes are applied', () => {
  const ids = forumPersonIds(fileURLToPath(new URL('../..', import.meta.url)));
  // 99944 stays the Strangford candidate's; the fixes put 179001 in place of 87988 (William Clements).
  assert.deepEqual(['99944', '87988', '179001'].map((id) => ids.has(id)), [true, false, true]);
});

test('CS-04 candidacies compare on election key and candidate name, repeated names as lists', () => {
  const row = (/** @type {string} */ key, /** @type {string} */ candidateId, /** @type {string} */ personId) => ({ key, candidateId, personId });
  const published = [row('e', 'A|', '1'), row('e', 'B|', '2'), row('e', 'B|', '3'), row('e', 'C|', '4'), row('e', 'L|', '5')];
  // L's party label was filled: the candidate id changes, the person does not.
  const after = [row('e', 'A|', '1'), row('e', 'B|', '3'), row('e', 'B|', '2'), row('e', 'C|', '9'), row('e', 'D|', '10'), row('e', 'L|Ratepayers', '5')];
  const c = candidacyChanges(published, after, new Set(['1', '2', '3', '4', '5']));
  assert.deepEqual(c.changed, [
    { key: 'e', candidateId: 'C', from: ['4'], to: ['9'] },
    { key: 'e', candidateId: 'D', from: [], to: ['10'] },
  ]);
  assert.equal(c.newIds, 2);
  assert.equal(c.compared, 6);
});

test('CS-05 git status -z parses to path and code', () => {
  assert.deepEqual([...parseStatus(' M a b.txt\0?? new/x.json\0D  gone.csv\0')], [[ 'a b.txt', ' M' ], [ 'new/x.json', '??' ], [ 'gone.csv', 'D ' ]]);
});

/** A throwaway repository with one clean, one modified, one deleted and one untracked file. */
function repo() {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'cg-stream-')));
  const g = (/** @type {string[]} */ ...args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  g('init', '-q');
  g('config', 'user.email', 'test@example.invalid');
  g('config', 'user.name', 'test');
  g('config', 'core.autocrlf', 'false');
  writeFileSync(path.join(root, '.gitignore'), 'tmp/\n');
  for (const f of ['clean.json', 'edited.json', 'deleted.json']) writeFileSync(path.join(root, f), `${f} at HEAD\n`);
  mkdirSync(path.join(root, 'out'));
  writeFileSync(path.join(root, 'out', 'grouped.json'), 'HEAD\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'base');
  writeFileSync(path.join(root, 'edited.json'), 'the stream\'s uncommitted edit\n');
  rmSync(path.join(root, 'deleted.json'));
  writeFileSync(path.join(root, 'LANDING.md'), 'untracked note\n');
  return root;
}

test('CS-06 the tree comes back exactly: clean files to HEAD, edits and untracked files as they were, new files gone', () => {
  const root = repo();
  try {
    const backup = path.join(root, 'tmp', 'check-stream', 'tree');
    const before = [...treeStatus(root)].sort();
    snapshotTree(root, backup);
    assert.throws(() => snapshotTree(root, backup), /pending/, 'a second snapshot over a pending one is refused');
    // What a re-stamp and a grouped build do to the tree.
    writeFileSync(path.join(root, 'clean.json'), 'rewritten\n');
    writeFileSync(path.join(root, 'edited.json'), 'rewritten again\n');
    writeFileSync(path.join(root, 'deleted.json'), 'recreated\n');
    writeFileSync(path.join(root, 'LANDING.md'), 'clobbered\n');
    rmSync(path.join(root, 'out', 'grouped.json'));
    writeFileSync(path.join(root, 'out', 'new-year.json'), 'new\n');
    const { restored } = restoreTree(root, backup);
    assert.equal(restored.length, 6);
    assert.deepEqual([...treeStatus(root)].sort(), before);
    assert.equal(readFileSync(path.join(root, 'clean.json'), 'utf8'), 'clean.json at HEAD\n');
    assert.equal(readFileSync(path.join(root, 'edited.json'), 'utf8'), 'the stream\'s uncommitted edit\n');
    assert.equal(readFileSync(path.join(root, 'LANDING.md'), 'utf8'), 'untracked note\n');
    assert.equal(readFileSync(path.join(root, 'out', 'grouped.json'), 'utf8'), 'HEAD\n');
    assert.ok(!existsSync(path.join(root, 'deleted.json')));
    assert.ok(!existsSync(path.join(root, 'out', 'new-year.json')));
    assert.ok(!existsSync(snapshotFile(backup)), 'the backup goes once the tree is back');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
