#!/usr/bin/env node
// @ts-check
/**
 * Is the private holdings master list (scripts/lib/holdings.mjs) still true of this machine?
 * Flags a folder or file under the known roots that no row names, a listed place that has gone,
 * a row not checked within the list's staleAfterDays, a list that breaks its schema, and a public
 * ledger that is not the one the list gives. One folder listing per root and one look per listed
 * path, so it takes seconds; it never walks a tree. The R2 bucket is a separate command
 * (npm run holdings:r2).
 *
 * In `npm run check` it only warns: a folder another stream has just made is not a fault of this
 * branch, and its private names stay out of the way of the other checks. --strict (npm run
 * holdings:check) exits 1 when anything is flagged. Where the list does not exist (CI, another
 * machine) it says so and passes.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { driveProblems, masterErrors, readMaster, staleRows, toPublicLedger } from '../../lib/holdings.mjs';
import { LEDGER } from './source-ledger.mjs';

/** The entries of a folder, or null when it cannot be read. @param {string} dir */
function list(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true }).map((e) => ({ name: e.name, dir: e.isDirectory() }));
  } catch { return null; }
}

const held = readMaster();
if (!held) {
  console.log('holdings OK: no master list on this machine, nothing to check');
  process.exit(0);
}
const { master } = held;
/** @type {string[]} */
const flags = masterErrors(master).map((e) => `list: ${e}`);
if (!flags.length) {
  const { unlisted, gone, skipped } = driveProblems(master, { list, exists: existsSync });
  flags.push(...unlisted.map((p) => `not in the list: ${p}`), ...gone.map((p) => `listed but gone: ${p}`), ...staleRows(master, new Date()).map((r) => `not checked for ${master.staleAfterDays} days: ${r}`));
  for (const p of skipped) console.log(`note: ${p} is not there (drive not connected?); not checked`);
  const committed = JSON.parse(readFileSync(LEDGER, 'utf8'));
  if (JSON.stringify(toPublicLedger(master, committed)) !== JSON.stringify(committed)) flags.push('data/database/source-ledger.json is not the ledger the list gives: npm run holdings:build, or the list is newer than this branch');
}
for (const f of flags) console.warn(`FLAG: ${f}`);
console.log(`holdings ${flags.length ? `${flags.length} flagged` : 'OK'}: ${master.sources.length} sources`);
if (flags.length && process.argv.includes('--strict')) process.exitCode = 1;
