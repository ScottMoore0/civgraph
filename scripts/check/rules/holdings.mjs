#!/usr/bin/env node
// @ts-check
/**
 * Is the private holdings master list (scripts/lib/holdings.mjs) still true of this machine?
 * Flags a folder or file under the known roots that no row names, a listed place that has gone,
 * a row not checked within the list's staleAfterDays, a collection whose contents are not named one
 * by one, or whose held items do not say how far they have been read (item-lists.mjs), a list that
 * breaks its schema, a source that
 * cannot be had again and has one copy (worked out from different disks: second-copies.mjs), a
 * public ledger that is not the one the list gives, and a source credit on the site that leads to no
 * row and has no reason (source-index.mjs). A broken row is flagged and set aside: the rest
 * is still checked. One folder listing per root and one look per listed
 * path, so it takes seconds; it never walks a tree. The R2 bucket is a separate command
 * (npm run holdings:r2).
 *
 * In `npm run check` it only warns: a folder another stream has just made is not a fault of this
 * branch, and its private names stay out of the way of the other checks. --strict (npm run
 * holdings:check) exits 1 when anything is flagged, and reads the site's credits afresh; without it
 * the last index is read (npm run holdings:index). Where the list does not exist (CI, another
 * machine) it says so and passes.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { mainCheckout } from '../../dev/worktree/lib.mjs';
import { NOT_TO_SAY, disclosureOf, driveProblems, masterErrors, readMaster, soundPart, staleRows, toPublicLedger } from '../../lib/holdings.mjs';
import { itemListFlags } from '../../lib/item-lists.mjs';
import { atRisk } from '../../lib/second-copies.mjs';
import { againstKnown, buildIndex } from '../../lib/source-index.mjs';
import { creditsOf, readKnown } from '../../lib/source-index-site.mjs';
import { INDEX_FILE } from '../../lib/source-thread.mjs';
import { recordsBuildOf } from '../../lib/source-use-site.mjs';
import { LEDGER } from './source-ledger.mjs';

/** The entries of a folder, or null when it cannot be read. @param {string} dir */
function list(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true }).map((e) => ({ name: e.name, dir: e.isDirectory() }));
  } catch { return null; }
}

/** A list in the private items/ folder, or null when it cannot be read. @param {string} file @returns {import('../../lib/item-lists.mjs').List | null} */
function itemsIn(file) {
  try {
    const list = JSON.parse(readFileSync(path.join(/** @type {string} */ (dir), 'items', file), 'utf8'));
    return Array.isArray(list.items) ? list : null;
  } catch { return null; }
}

const held = readMaster();
if (!held) {
  console.log('holdings OK: no master list on this machine, nothing to check');
  process.exit(0);
}
const { master, dir } = held;
const strict = process.argv.includes('--strict');
const { sound, broken, paths } = soundPart(master);
/** @type {string[]} */
const flags = masterErrors(master).map((e) => `list: ${e}`);
const { unlisted, gone, skipped } = driveProblems(sound, { list, exists: existsSync }, paths);
flags.push(...unlisted.map((p) => `not in the list: ${p}`), ...gone.map((p) => `listed but gone: ${p}`), ...staleRows(sound, new Date()).map((r) => `not checked for ${sound.staleAfterDays} days: ${r}`));
flags.push(...atRisk(sound, existsSync).map((r) => `no second copy: ${r}`));
flags.push(...itemListFlags(sound.sources, { listOf: itemsIn, exists: existsSync }));
for (const p of skipped) console.log(`note: ${p} is not there (drive not connected?); not checked`);
if (broken.some((b) => b.public) || !sound.ledger || sound.sources.some((s) => s.public && NOT_TO_SAY.includes(disclosureOf(s)))) {
  flags.push('data/database/source-ledger.json not compared: a row with a public entry is broken or may not be said to be held, or the list has no ledger block');
} else {
  const committed = JSON.parse(readFileSync(LEDGER, 'utf8'));
  if (JSON.stringify(toPublicLedger(sound, committed)) !== JSON.stringify(committed)) flags.push('data/database/source-ledger.json is not the ledger the list gives: npm run holdings:build, or the list is newer than this branch');
}
flags.push(...await creditFlags());
for (const f of flags) console.warn(`FLAG: ${f}`);
console.log(`holdings ${flags.length ? `${flags.length} flagged` : 'OK'}: ${master.sources.length} sources`);
if (flags.length && strict) process.exitCode = 1;

/** The source credits that lead to no row: worked out now with --strict, else as the last index has them. */
async function creditFlags() {
  const root = existsSync(recordsBuildOf(REPO_ROOT)) ? REPO_ROOT : mainCheckout();
  const file = path.join(/** @type {string} */ (dir), INDEX_FILE);
  if (strict ? !existsSync(recordsBuildOf(root)) : !existsSync(file)) {
    console.log(`note: source credits not checked: ${strict ? 'no records build here' : 'no index yet (npm run holdings:index)'}`);
    return [];
  }
  const { known } = readKnown(/** @type {string} */ (dir));
  /** @type {Pick<import('../../lib/source-index.mjs').SourceIndex, 'unresolved'>} */
  const index = strict ? buildIndex(sound.sources, await creditsOf(root), known.known) : JSON.parse(readFileSync(file, 'utf8'));
  const { fresh, over } = againstKnown(index, known);
  return [
    ...fresh.map((u) => `source credit leads nowhere: ${u.kind} ${u.id}: ${u.text.slice(0, 160)}`),
    ...(over ? [`${over} more source credits lead nowhere than the ${known.most} there were`] : []),
  ];
}
