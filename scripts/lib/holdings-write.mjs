// @ts-check
/**
 * The one way a program changes the private holdings list (scripts/lib/holdings.mjs); how it is kept
 * safe from another session's change is private-json.mjs.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { MASTER_FILE, masterDir, masterErrors } from './holdings.mjs';
import { editPrivateJson } from './private-json.mjs';

/** @typedef {import('./holdings.mjs').Master} Master */

/**
 * Change the list. `change` edits the list it is given, in place; what it returns is handed back.
 * Nothing is written when it throws, when it changes nothing, or when it leaves a new error.
 * @template T
 * @param {string} reason a few words, in the backup's name: letters, digits and hyphens
 * @param {(master: Master) => T} change
 * @param {{ dir?: string | null, today?: string, waitMs?: number }} [options]
 * @returns {{ result: T, written: boolean }}
 */
export function updateMaster(reason, change, { dir = masterDir(), ...options } = {}) {
  const file = dir && path.join(dir, MASTER_FILE);
  if (!file || !existsSync(file)) throw new Error('no holdings list on this machine');
  return editPrivateJson({ file, reason, what: 'holdings list', change, errors: masterErrors, ...options });
}
