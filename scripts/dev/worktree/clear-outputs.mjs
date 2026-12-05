#!/usr/bin/env node
/**
 * npm run worktree:clear-outputs -- [--dry-run]
 *
 * Delete the regenerable build output of finished worktrees: about 4.7 GB of tmp/records each,
 * which filled C: on 6 Dec 2026 (38 merged worktrees). The worktrees themselves stay (an agent's
 * worktree is the lander's to remove, with worktree:remove).
 *
 * Which worktrees: every linked worktree whose branch is merged into main (its tip is an ancestor
 * of main) and has commits of its own (its tip is not the commit it was cut from; a worktree made
 * moments ago from main is "merged" too, and is just starting). Skipped, and said so: the main
 * checkout, a detached worktree, one whose cut point git no longer knows, and one whose outputs
 * were written in the last `idleMinutes` (a build may be running there).
 *
 * What: config/worktrees.json clearOutputs.folders, each a folder of the worktree (tmp/records,
 * tmp/persons and the like): every file and folder in it, never the folder itself.
 *
 * NEVER through a link. Some tmp/records children are directory junctions into the shared
 * snapshot (<parent>/civgraph-artefacts/<fp>/), and node_modules entries are junctions to
 * the main checkout's: deleting through one wiped main's node_modules on 25 Nov 2026. So the walk
 * lstat()s every entry before it touches it; a junction or symbolic link (lib.mjs isLink) is left
 * exactly as it is, link and target, and so is the folder that holds it. A folder whose real path
 * is not its own path (a reparse point lstat does not call a link, or a link above it) is left
 * too. Nothing here calls a recursive delete.
 *
 * --dry-run deletes nothing and reports what it would free. land.mjs runs this after each queue.
 */
import { chmodSync, existsSync, lstatSync, readdirSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG, git, isInside, isLink, listWorktrees, samePath } from './lib.mjs';

/** @typedef {import('./lib.mjs').WorktreeInfo} WorktreeInfo */
/** @typedef {{ bytes: number, files: number, dirs: number, linksKept: string[], refused: string[] }} ClearResult */
/** @typedef {{ path: string, branch: string, verdict: 'clear' | 'skip', reason: string }} Choice */

/** @type {{ folders: string[], idleMinutes: number }} */
export const SETTINGS = CONFIG.clearOutputs;

/** The real path of `p`, or '' when it cannot be resolved. @param {string} p */
function real(p) {
  try { return realpathSync.native(p); } catch { return ''; }
}

/**
 * Delete everything inside `root` (not `root` itself), never following or deleting a link.
 * `within` is the folder every directory walked must really lie in (the worktree).
 * @param {string} root
 * @param {{ dryRun?: boolean, within: string }} options
 * @returns {ClearResult}
 */
export function clearFolder(root, { dryRun = false, within }) {
  /** @type {ClearResult} */
  const out = { bytes: 0, files: 0, dirs: 0, linksKept: [], refused: [] };
  if (!existsSync(root) && !isLink(root)) return out;
  if (isLink(root)) { out.linksKept.push(root); return out; }
  const stays = (/** @type {string} */ dir) => {
    const r = real(dir);
    return Boolean(r) && samePath(r, dir) && isInside(r, within);
  };
  if (!lstatSync(root).isDirectory() || !stays(root)) { out.refused.push(root); return out; }

  /** @returns {boolean} true when `dir` is empty afterwards (or would be, in a dry run) */
  const walk = (/** @type {string} */ dir) => {
    let emptied = true;
    for (const name of readdirSync(dir)) {
      const abs = path.join(dir, name);
      let st;
      try { st = lstatSync(abs); } catch { emptied = false; continue; }
      if (st.isSymbolicLink() || isLink(abs)) { out.linksKept.push(abs); emptied = false; continue; }
      if (st.isDirectory()) {
        if (!stays(abs)) { out.refused.push(abs); emptied = false; continue; }
        if (walk(abs)) {
          out.dirs += 1;
          if (!dryRun) {
            try { rmdirSync(abs); } catch { emptied = false; }
          }
        } else emptied = false;
        continue;
      }
      out.bytes += st.size;
      out.files += 1;
      if (dryRun) continue;
      try {
        unlinkSync(abs);
      } catch {
        // A read-only file (a copy of the snapshot's): make it writable, then delete it.
        try { chmodSync(abs, 0o666); unlinkSync(abs); } catch { out.bytes -= st.size; out.files -= 1; emptied = false; }
      }
    }
    return emptied;
  };
  walk(root);
  return out;
}

/**
 * Which worktrees are finished. Pure: git's answers come in through `ask`.
 * @param {WorktreeInfo[]} worktrees  git worktree list, the main checkout first
 * @param {{
 *   merged: (head: string) => boolean,
 *   cutFrom: (branch: string) => string,
 *   newestWrite: (wt: string) => number,
 *   now: number,
 *   idleMinutes: number,
 * }} ask  merged: the commit is an ancestor of main; cutFrom: the commit the branch was made at
 *   ('' unknown); newestWrite: the newest modification time (ms) under the worktree's output folders
 * @returns {Choice[]}
 */
export function chooseWorktrees(worktrees, ask) {
  return worktrees.slice(1).map((wt) => {
    const branch = wt.branch || '';
    const skip = (/** @type {string} */ reason) => /** @type {Choice} */ ({ path: wt.path, branch, verdict: 'skip', reason });
    if (!branch || wt.detached || !wt.head) return skip('detached');
    if (!ask.merged(wt.head)) return skip('not merged into main');
    const cut = ask.cutFrom(branch);
    if (!cut) return skip('cannot tell where the branch was cut (no reflog)');
    if (cut === wt.head) return skip('no commits of its own yet (just made)');
    const newest = ask.newestWrite(wt.path);
    if (newest && ask.now - newest < ask.idleMinutes * 60_000) return skip(`outputs written ${Math.round((ask.now - newest) / 60_000)} min ago (a build may be running)`);
    return /** @type {Choice} */ ({ path: wt.path, branch, verdict: 'clear', reason: 'merged into main' });
  });
}

/**
 * The newest modification time under `dir`, links not followed, to `depth` levels (a build writes
 * its top-level files and folders as it goes); 0 when empty or absent. It stops at the first entry
 * newer than `stopAfter` (ms), which is enough to skip the worktree.
 * @param {string} dir
 * @param {{ depth?: number, stopAfter?: number }} [options]
 */
export function newestWrite(dir, { depth = 3, stopAfter = Infinity } = {}) {
  let newest = 0;
  const walk = (/** @type {string} */ d, /** @type {number} */ level) => {
    let entries;
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (newest > stopAfter) return;
      const abs = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      try { newest = Math.max(newest, lstatSync(abs).mtimeMs); } catch { continue; }
      if (e.isDirectory() && level < depth) walk(abs, level + 1);
    }
  };
  walk(dir, 1);
  return newest;
}

/** The commit a branch was made at: the oldest entry of its reflog, or ''. @param {string} branch */
function cutFrom(branch) {
  const log = git(['reflog', 'show', '--format=%H', `refs/heads/${branch}`, '--'], { allowFail: true });
  if (log.status !== 0) return '';
  const lines = log.stdout.split(/\r?\n/).filter(Boolean);
  return lines[lines.length - 1] || '';
}

/** @param {number} bytes */
export const gb = (bytes) => `${(bytes / 1e9).toFixed(2)} GB`;

/**
 * Clear the outputs of every finished worktree.
 * @param {{ dryRun?: boolean, mainRef?: string, log?: (line: string) => void }} [options]
 * @returns {{ freed: number, cleared: number, choices: Choice[] }}
 */
export function clearMergedOutputs({ dryRun = false, mainRef = 'main', log = console.log } = {}) {
  const worktrees = listWorktrees();
  const mainSha = git(['rev-parse', `refs/heads/${mainRef}`]).stdout;
  const now = Date.now();
  const choices = chooseWorktrees(worktrees, {
    merged: (head) => git(['merge-base', '--is-ancestor', head, mainSha], { allowFail: true }).status === 0,
    cutFrom,
    newestWrite: (wt) => Math.max(0, ...SETTINGS.folders.map((f) => newestWrite(path.join(wt, f), { stopAfter: now - SETTINGS.idleMinutes * 60_000 }))),
    now,
    idleMinutes: SETTINGS.idleMinutes,
  });
  let freed = 0;
  let cleared = 0;
  for (const choice of choices) {
    if (choice.verdict === 'skip') { log(`skip   ${choice.branch || choice.path}: ${choice.reason}`); continue; }
    let bytes = 0;
    let links = 0;
    /** @type {string[]} */
    const refused = [];
    for (const folder of SETTINGS.folders) {
      const result = clearFolder(path.join(choice.path, folder), { dryRun, within: choice.path });
      bytes += result.bytes;
      links += result.linksKept.length;
      refused.push(...result.refused);
    }
    freed += bytes;
    if (bytes) cleared += 1;
    log(`${dryRun ? 'would ' : ''}clear ${choice.branch}: ${gb(bytes)}${links ? `; ${links} link(s) left as they are` : ''}${refused.length ? `; left ${refused.length} folder(s) that are not really inside it: ${refused.slice(0, 3).join(', ')}` : ''}`);
  }
  log(`${dryRun ? 'DRY RUN: would free' : 'freed'} ${gb(freed)} in ${cleared} finished worktree(s) of ${choices.length}`);
  return { freed, cleared, choices };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  try {
    clearMergedOutputs({ dryRun: args.includes('--dry-run') });
  } catch (error) {
    console.error(`FAIL: ${/** @type {Error} */ (error).message}`);
    process.exit(1);
  }
}
