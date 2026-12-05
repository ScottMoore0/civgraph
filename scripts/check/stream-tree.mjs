/**
 * Undo what a check:stream step wrote into the working tree (scripts/check/stream.mjs).
 *
 * check:stream predicts the lander's rebuild: it runs the person-id re-stamp and the grouped NI
 * builder, which rewrite tracked files (data/elections/persons/*, the election anchors, the grouped
 * NI years), then the checks and unit tests against that tree. A stream does not commit those
 * outputs (the lander regenerates them once, after all the merges), so the tree goes back exactly
 * as it was afterwards:
 *
 *   snapshotTree  git status (tracked changes and untracked files, ignored files left out), and a
 *                 copy of every file it lists, in the backup folder with snapshot.json;
 *   restoreTree   every path whose status or bytes differ goes back: a file that was clean returns
 *                 to HEAD (git checkout), one that was dirty or untracked gets its copy back, one
 *                 the step created is deleted. It then checks the status equals the snapshot's.
 *
 * A run that stops between the two (killed, crashed) leaves snapshot.json behind; the next
 * check:stream refuses to start until `npm run check:stream -- --restore` puts the tree back.
 * Ignored files (tmp/, the scratch build) are not part of the tree and are not restored.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** @typedef {{ path: string, code: string, saved: boolean }} TreeEntry */
/** @typedef {{ head: string, made: string, entries: TreeEntry[] }} TreeSnapshot */

/**
 * @param {string} root
 * @param {string[]} args
 * @param {string} [input]
 */
function git(root, args, input) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', input, maxBuffer: 512 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${(r.stderr || '').trim()}`);
  return r.stdout;
}

/**
 * `git status --porcelain -z` as path -> two-letter code (renames off: a rename is a delete and an add).
 * @param {string} text
 * @returns {Map<string, string>}
 */
export function parseStatus(text) {
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const item of text.split('\0')) {
    if (item.length < 4) continue;
    out.set(item.slice(3), item.slice(0, 2));
  }
  return out;
}

/** @param {string} root */
export function treeStatus(root) {
  return parseStatus(git(root, ['-c', 'core.quotePath=false', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames']));
}

/** @param {string} p */
const isFile = (p) => { try { return lstatSync(p).isFile(); } catch { return false; } };

/** @param {string} backupDir */
export const snapshotFile = (backupDir) => path.join(backupDir, 'snapshot.json');

/**
 * Record the tree's state and copy every changed or untracked file.
 * @param {string} root
 * @param {string} backupDir  an ignored folder of the worktree (tmp/check-stream/tree)
 * @returns {TreeSnapshot}
 */
export function snapshotTree(root, backupDir) {
  if (existsSync(snapshotFile(backupDir))) throw new Error(`a check:stream snapshot is pending at ${backupDir}: run npm run check:stream -- --restore first`);
  rmSync(backupDir, { recursive: true, force: true });
  mkdirSync(backupDir, { recursive: true });
  /** @type {TreeEntry[]} */
  const entries = [];
  for (const [rel, code] of treeStatus(root)) {
    const abs = path.join(root, rel);
    const saved = isFile(abs);
    if (saved) {
      const copy = path.join(backupDir, 'files', rel);
      mkdirSync(path.dirname(copy), { recursive: true });
      copyFileSync(abs, copy);
    }
    entries.push({ path: rel, code, saved });
  }
  /** @type {TreeSnapshot} */
  const snapshot = { head: git(root, ['rev-parse', 'HEAD']).trim(), made: new Date().toISOString(), entries };
  writeFileSync(snapshotFile(backupDir), `${JSON.stringify(snapshot, null, 1)}\n`);
  return snapshot;
}

/** @param {string} a @param {string} b */
const sameBytes = (a, b) => isFile(a) && isFile(b) && readFileSync(a).equals(readFileSync(b));

/**
 * Put the tree back as the snapshot found it, then delete the backup.
 * @param {string} root
 * @param {string} backupDir
 * @returns {{ restored: string[] }}
 */
export function restoreTree(root, backupDir) {
  /** @type {TreeSnapshot} */
  const snapshot = JSON.parse(readFileSync(snapshotFile(backupDir), 'utf8'));
  const head = git(root, ['rev-parse', 'HEAD']).trim();
  if (head !== snapshot.head) throw new Error(`HEAD moved from ${snapshot.head.slice(0, 10)} to ${head.slice(0, 10)} since the snapshot; restore by hand from ${backupDir}`);
  const before = new Map(snapshot.entries.map((e) => [e.path, e]));
  const after = treeStatus(root);
  /** @type {string[]} */
  const toHead = [];
  /** @type {string[]} */
  const restored = [];
  for (const rel of new Set([...before.keys(), ...after.keys()])) {
    const abs = path.join(root, rel);
    const was = before.get(rel);
    if (was) {
      const copy = path.join(backupDir, 'files', rel);
      if (was.saved && !sameBytes(abs, copy)) {
        mkdirSync(path.dirname(abs), { recursive: true });
        copyFileSync(copy, abs);
        restored.push(rel);
      } else if (!was.saved && isFile(abs)) {
        unlinkSync(abs);
        restored.push(rel);
      }
    } else if (after.get(rel) === '??') {
      unlinkSync(abs);
      restored.push(rel);
    } else {
      toHead.push(rel);
    }
  }
  if (toHead.length) {
    git(root, ['checkout', 'HEAD', '--pathspec-from-file=-', '--pathspec-file-nul'], toHead.join('\0'));
    restored.push(...toHead);
  }
  const now = treeStatus(root);
  const differ = [...new Set([...before.keys(), ...now.keys()])].filter((rel) => (before.get(rel)?.code ?? '') !== (now.get(rel) ?? ''));
  if (differ.length) throw new Error(`the tree is not as it was after the restore (${differ.slice(0, 5).join(', ')}); the copies are in ${backupDir}`);
  rmSync(backupDir, { recursive: true, force: true });
  return { restored };
}
