// @ts-check
/**
 * The disagreement log: where two sources disagree, every value with its source and page, what was
 * chosen, why and by whom (owner, 23 and 25 Dec 2026). A correction says what was changed; the log
 * says what the other source printed, and can hold a question that is still open. It points to the
 * correction and never replaces it.
 *
 * Private: disagreements.json is beside the holdings list (scripts/lib/holdings.mjs) and is never
 * committed, uploaded or published. A reader's note in it is a draft until the owner approves it,
 * and nothing here puts one on the site. The rule for settling is packages/intake/src/disagreement-rule.mjs.
 *
 *   npm run disagreements            list, add, settle (scripts/build/disagreements.mjs)
 *   npm run disagreements:load       enter the corrections that name a second source
 *   npm run check:disagreements      every source and correction it names exists
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { validate } from '@civgraph/api/v1/json-schema.js';
import { REPO_ROOT } from '@civgraph/config/node';
import { settledBy } from '@civgraph/intake/disagreement-rule.mjs';
import { byName, masterDir, readMaster } from './holdings.mjs';
import { editPrivateJson } from './private-json.mjs';

/** @typedef {import('@civgraph/intake/disagreement-rule.mjs').Disagreement} Disagreement */
/** @typedef {{ schemaVersion: number, description?: string, entries: Disagreement[] }} DisagreementLog */

export const LOG_FILE = 'disagreements.json';
const SCHEMA = path.join(REPO_ROOT, 'config', 'disagreements.schema.json');
/** @type {DisagreementLog} */
const EMPTY = { schemaVersion: 1, description: 'Private: never commit, upload or share. Where sources disagree, and what was chosen (scripts/lib/disagreements.mjs).', entries: [] };

/** The log, or null where there is none (CI, another machine). @param {string | null} [dir] @returns {DisagreementLog | null} */
export function readLog(dir = masterDir()) {
  const file = dir && path.join(dir, LOG_FILE);
  return file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

/**
 * What is wrong with the log itself: its shape, two entries of one id, a letter that names no value,
 * and an entry marked settled that the rule does not settle.
 * @param {DisagreementLog} log
 * @returns {string[]}
 */
export function logErrors(log) {
  const errors = validate(JSON.parse(readFileSync(SCHEMA, 'utf8')), log, { limit: Infinity });
  if (errors.length) return errors;
  const ids = new Set();
  for (const d of log.entries) {
    if (ids.has(d.id)) errors.push(`${d.id}: entered twice`);
    ids.add(d.id);
    const refs = d.values.map((v) => v.ref);
    if (new Set(refs).size < refs.length) errors.push(`${d.id}: two values have one letter`);
    for (const c of d.copies) if (!refs.includes(c.from)) errors.push(`${d.id}: copies names ${c.from}, which is not one of its values`);
    const rule = settledBy(d);
    if (d.state === 'settled' && !rule.ok) errors.push(`${d.id}: marked settled, but it needs ${rule.needs.join(' and ')}`);
    if (d.state === 'settled' && !d.decided) errors.push(`${d.id}: marked settled, but not by whom or when`);
  }
  return errors;
}

/**
 * What the log names that does not exist: a source with no row in the holdings list, and a
 * correction that its file does not have.
 * @param {DisagreementLog} log
 * @param {import('./holdings.mjs').Master | null} master
 * @param {(file: string) => Set<string> | null} correctionsIn the sourceFile of every record in a corrections file, or null where there is no such file
 * @returns {string[]}
 */
export function brokenPointers(log, master, correctionsIn) {
  /** @type {string[]} */
  const errors = [];
  const rows = master && new Set(byName(master, 'batches').keys());
  for (const d of log.entries) {
    for (const v of d.values) if (rows && v.source && !rows.has(v.source)) errors.push(`${d.id}: source ${v.source} has no row in the holdings list`);
    if (!d.correction) continue;
    const { file, sourceFile } = d.correction;
    const there = correctionsIn(file);
    if (!there) errors.push(`${d.id}: ${file} does not exist`);
    else if (!there.has(sourceFile)) errors.push(`${d.id}: ${file} has no correction of ${sourceFile}`);
  }
  return errors;
}

/** The corrections in a file, by the contest file each is of; for brokenPointers. @param {string} [root] */
export function correctionFiles(root = REPO_ROOT) {
  /** @type {Map<string, Set<string> | null>} */
  const read = new Map();
  return (/** @type {string} */ file) => {
    if (!read.has(file)) {
      const full = path.join(root, file);
      const doc = existsSync(full) ? /** @type {{ records?: { sourceFile?: string }[] }} */ (JSON.parse(readFileSync(full, 'utf8'))) : null;
      read.set(file, doc && new Set((doc.records ?? []).map((r) => String(r.sourceFile))));
    }
    return read.get(file) ?? null;
  };
}

/**
 * Change the log (private-json.mjs), and copy it to the folder the holdings list is copied to.
 * @template T
 * @param {string} reason @param {(log: DisagreementLog) => T} change
 * @param {{ dir?: string | null, today?: string, waitMs?: number }} [options]
 * @returns {{ result: T, written: boolean, copied: boolean }}
 */
export function updateLog(reason, change, { dir = masterDir(), ...options } = {}) {
  const held = readMaster(dir);
  if (!dir || !held) throw new Error('no holdings list on this machine, so nowhere for the log');
  const file = path.join(dir, LOG_FILE);
  const done = editPrivateJson({ file, reason, what: 'disagreement log', change, errors: logErrors, empty: EMPTY, ...options });
  const to = held.master.copyTo;
  const copied = Boolean(done.written && to && existsSync(path.parse(to).root));
  if (copied && to) {
    mkdirSync(to, { recursive: true });
    copyFileSync(file, path.join(to, LOG_FILE));
  }
  return { ...done, copied };
}
