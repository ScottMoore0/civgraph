// @ts-check
/**
 * Changing a private JSON file that several sessions edit at once (the holdings list and the
 * disagreement log): take a lock, read the file as it is now, change it, refuse a result with an
 * error it did not have before, keep the old one beside it (one backup a day for each reason) and
 * put the new one in place whole.
 */
import { closeSync, copyFileSync, existsSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';

/** A lock older than this was left by a program that died. */
const STALE_LOCK_MS = 120_000;
const pause = (/** @type {number} */ ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** @param {string} lock @param {number} waitMs @param {string} what */
function takeLock(lock, waitMs, what) {
  for (const until = Date.now() + waitMs; ;) {
    try { closeSync(openSync(lock, 'wx')); return; } catch (err) {
      if (/** @type {NodeJS.ErrnoException} */ (err).code !== 'EEXIST') throw err;
      try { if (Date.now() - statSync(lock).mtimeMs > STALE_LOCK_MS) { rmSync(lock, { force: true }); continue; } } catch { continue; }
      if (Date.now() > until) throw new Error(`the ${what} is being changed by another program (${lock})`);
      pause(100);
    }
  }
}

/**
 * `change` edits the document in place; what it returns is handed back. Nothing is written when it
 * throws, when it changes nothing, or when it leaves a new error.
 * @template D, T
 * @param {{ file: string, reason: string, what: string, change: (doc: D) => T, errors: (doc: D) => string[], empty?: D, today?: string, waitMs?: number }} edit
 *   `reason`: a few words for the backup's name; `empty`: the document to start from where there is no file yet
 * @returns {{ result: T, written: boolean }}
 */
export function editPrivateJson({ file, reason, what, change, errors, empty, today = new Date().toISOString().slice(0, 10), waitMs = 30_000 }) {
  if (!/^[a-z0-9-]+$/.test(reason)) throw new Error(`not a reason for a file name: ${reason}`);
  const lock = `${file}.lock`;
  takeLock(lock, waitMs, what);
  try {
    const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    if (!text && empty === undefined) throw new Error(`no ${what} on this machine`);
    const doc = /** @type {D} */ (text ? JSON.parse(text) : structuredClone(empty));
    const before = new Set(errors(doc));
    const same = JSON.stringify(doc);
    const result = change(doc);
    if (JSON.stringify(doc) === same) return { result, written: false };
    const wrong = errors(doc).filter((e) => !before.has(e));
    if (wrong.length) throw new Error(`the ${what} was not changed:\n  ${wrong.join('\n  ')}`);
    const backup = `${file}.bak-${today}-${reason}`;
    if (text && !existsSync(backup)) copyFileSync(file, backup);
    const indent = /^\{\r?\n( +)"/.exec(text)?.[1]?.length ?? 1;
    writeFileSync(`${file}.next`, `${JSON.stringify(doc, null, indent)}\n`);
    renameSync(`${file}.next`, file);
    return { result, written: true };
  } finally {
    rmSync(lock, { force: true });
  }
}
