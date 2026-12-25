// @ts-check
/**
 * The one way a program changes the private holdings list (scripts/lib/holdings.mjs). Several
 * sessions edit it at once, so each change takes a lock, reads the list as it is now, changes it,
 * refuses a result with an error the list did not have before, keeps the old list beside it (one
 * backup a day for each reason) and puts the new one in place whole.
 */
import { closeSync, copyFileSync, existsSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MASTER_FILE, masterDir, masterErrors, readMaster } from './holdings.mjs';

/** @typedef {import('./holdings.mjs').Master} Master */

/** A lock older than this was left by a program that died. */
const STALE_LOCK_MS = 120_000;
const pause = (/** @type {number} */ ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** @param {string} lock @param {number} waitMs */
function takeLock(lock, waitMs) {
  for (const until = Date.now() + waitMs; ;) {
    try { closeSync(openSync(lock, 'wx')); return; } catch (err) {
      if (/** @type {NodeJS.ErrnoException} */ (err).code !== 'EEXIST') throw err;
      try { if (Date.now() - statSync(lock).mtimeMs > STALE_LOCK_MS) { rmSync(lock, { force: true }); continue; } } catch { continue; }
      if (Date.now() > until) throw new Error(`the holdings list is being changed by another program (${lock})`);
      pause(100);
    }
  }
}

/**
 * Change the list. `change` edits the list it is given, in place; what it returns is handed back.
 * Nothing is written when it throws, when it changes nothing, or when it leaves a new error.
 * @template T
 * @param {string} reason a few words, in the backup's name: letters, digits and hyphens
 * @param {(master: Master) => T} change
 * @param {{ dir?: string | null, today?: string, waitMs?: number }} [options]
 * @returns {{ result: T, written: boolean }}
 */
export function updateMaster(reason, change, { dir = masterDir(), today = new Date().toISOString().slice(0, 10), waitMs = 30_000 } = {}) {
  if (!/^[a-z0-9-]+$/.test(reason)) throw new Error(`not a reason for a file name: ${reason}`);
  const file = dir && path.join(dir, MASTER_FILE);
  if (!dir || !file || !existsSync(file)) throw new Error('no holdings list on this machine');
  const lock = `${file}.lock`;
  takeLock(lock, waitMs);
  try {
    const text = readFileSync(file, 'utf8');
    const { master } = /** @type {{ master: Master }} */ (readMaster(dir));
    const before = new Set(masterErrors(master));
    const same = JSON.stringify(master);
    const result = change(master);
    if (JSON.stringify(master) === same) return { result, written: false };
    const wrong = masterErrors(master).filter((e) => !before.has(e));
    if (wrong.length) throw new Error(`the holdings list was not changed:\n  ${wrong.join('\n  ')}`);
    const backup = `${file}.bak-${today}-${reason}`;
    if (!existsSync(backup)) copyFileSync(file, backup);
    const indent = /^\{\r?\n( +)"/.exec(text)?.[1]?.length ?? 1;
    writeFileSync(`${file}.next`, `${JSON.stringify(master, null, indent)}\n`);
    renameSync(`${file}.next`, file);
    return { result, written: true };
  } finally {
    rmSync(lock, { force: true });
  }
}
