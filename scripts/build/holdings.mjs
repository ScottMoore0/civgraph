#!/usr/bin/env node
// @ts-check
/**
 * Writes what is made from the private holdings master list (scripts/lib/holdings.mjs):
 *   - data/database/source-ledger.json in this checkout, the public ledger. It goes public with
 *     the next publish, so its diff is read before it is committed. Afterwards run
 *     `node scripts/check/rules/source-ledger.mjs --write` (citation counts and docs/source-ledger.md),
 *     `node scripts/build/build-licence-page.mjs` and `node scripts/build/elections-app/embed-licences.mjs`;
 *   - holdings.html beside the list, the owner's private page (holdings-page.mjs), and a second copy
 *     of both in the list's `copyTo` folder.
 * Does nothing where the list does not exist.
 *
 *   npm run holdings:build    both; writes nothing when the list has an error
 *   npm run holdings:page     the page and its second copy only (--page-only). It is made whatever
 *                             else is wrong: a broken row is left out and named on the page, and a
 *                             file beside the list that is missing leaves its section saying so
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { countNoun, dateText } from '@civgraph/core/format.js';
import { bodyShortLabels } from '@civgraph/registries/election-bodies.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { LOG_FILE } from '../lib/disagreements.mjs';
import { MASTER_FILE, masterErrors, readMaster, soundPart, toPublicLedger } from '../lib/holdings.mjs';
import { deskOf, logEntries, usedFile } from '../lib/holdings-desk.mjs';
import { secondCopies } from '../lib/second-copies.mjs';
import { INDEX_FILE, creditIndex, threadsOf } from '../lib/source-thread.mjs';
import { renderPage } from './holdings-page.mjs';
import { LEDGER, validateLedger } from '../check/rules/source-ledger.mjs';

const PAGE = 'holdings.html';
const pageOnly = process.argv.includes('--page-only');
const held = readMaster();
if (!held) {
  console.log('holdings: no master list on this machine; nothing written');
  process.exit(0);
}
const { dir, master } = held;
const errors = masterErrors(master);
let listed = 0;
if (!pageOnly) {
  const ledger = errors.length ? null : toPublicLedger(master, JSON.parse(readFileSync(LEDGER, 'utf8')));
  if (ledger) errors.push(...validateLedger(ledger));
  if (errors.length || !ledger) {
    for (const e of errors) console.error(`FAIL: ${e}`);
    process.exit(1);
  }
  listed = ledger.sources.length;
  writeFileSync(LEDGER, `${JSON.stringify(ledger, null, 1)}\n`);
}

/**
 * What `read` makes of a file beside the list: null where it is not there, cannot be read or is not
 * in its shape. The page says so in its place.
 * @template T @param {string} name @param {(value: unknown) => T | null} read @returns {T | null}
 */
function beside(name, read) {
  const file = path.join(dir, name);
  if (!existsSync(file)) return null;
  let why = 'it is not in its shape';
  try {
    const value = read(JSON.parse(readFileSync(file, 'utf8')));
    if (value) return value;
  } catch (err) { why = /** @type {Error} */ (err).message; }
  console.warn(`FLAG: ${name} left out of the page: ${why}`);
  return null;
}

const { sound, broken } = soundPart(master);
for (const e of errors) console.warn(`FLAG: ${e}`);
const copies = secondCopies(sound, existsSync);
const log = beside(LOG_FILE, logEntries);
const used = beside('used.json', usedFile);
const today = new Date().toLocaleDateString('sv');
const away = [...new Set((sound.snapshots ?? []).filter((s) => !existsSync(s.at)).map((s) => s.at))];
writeFileSync(path.join(dir, `${PAGE}.next`), renderPage(sound, copies, {
  desk: deskOf({ sources: sound.sources, copies, log, used, today, copyDays: sound.staleAfterDays, away, settled: sound.settled ?? [], bodies: bodyShortLabels(loadRegistry('election-bodies')) }),
  threads: threadsOf({ sources: sound.sources, copies, used, log, index: beside(INDEX_FILE, creditIndex) }),
  made: `Page made ${dateText(today)}. List as of ${dateText(sound.asOf)}.`,
  notes: broken.length ? [`${countNoun(broken.length, 'source')} left out because the list has a mistake in ${broken.length === 1 ? 'it' : 'them'}: ${broken.map((b) => b.id).join(', ')}.`] : [],
}));
renameSync(path.join(dir, `${PAGE}.next`), path.join(dir, PAGE));
const copied = sound.copyTo && existsSync(path.parse(sound.copyTo).root);
if (sound.copyTo && copied) {
  mkdirSync(sound.copyTo, { recursive: true });
  for (const name of pageOnly ? [PAGE] : [MASTER_FILE, PAGE]) copyFileSync(path.join(dir, name), path.join(sound.copyTo, name));
}
console.log(`holdings: ${pageOnly ? 'page made, ' : ''}${sound.sources.length} sources${pageOnly ? '' : `, ${listed} in the public ledger`}${copied ? '; second copy written' : '; NO second copy written'}`);
if (pageOnly) console.log(`Open ${path.join(dir, PAGE)}`);
