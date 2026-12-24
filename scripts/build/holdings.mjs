#!/usr/bin/env node
// @ts-check
/**
 * Writes what is made from the private holdings master list (scripts/lib/holdings.mjs):
 *   - data/database/source-ledger.json in this checkout, the public ledger. It goes public with
 *     the next publish, so its diff is read before it is committed. Afterwards run
 *     `node scripts/check/rules/source-ledger.mjs --write` (citation counts and docs/source-ledger.md),
 *     `node scripts/build/build-licence-page.mjs` and `node scripts/build/elections-app/embed-licences.mjs`;
 *   - holdings.html beside the list, and a second copy of both in the list's `copyTo` folder.
 * Does nothing where the list does not exist.
 *
 *   node scripts/build/holdings.mjs [--page-only]
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MASTER_FILE, masterErrors, readMaster, toPublicLedger } from '../lib/holdings.mjs';
import { secondCopies } from '../lib/second-copies.mjs';
import { renderPage } from './holdings-page.mjs';
import { LEDGER, validateLedger } from '../check/rules/source-ledger.mjs';

const PAGE = 'holdings.html';
const held = readMaster();
if (!held) {
  console.log('holdings: no master list on this machine; nothing written');
  process.exit(0);
}
const { dir, master } = held;
const errors = masterErrors(master);
const ledger = errors.length ? null : toPublicLedger(master, JSON.parse(readFileSync(LEDGER, 'utf8')));
if (ledger) errors.push(...validateLedger(ledger));
if (errors.length || !ledger) {
  for (const e of errors) console.error(`FAIL: ${e}`);
  process.exit(1);
}
if (!process.argv.includes('--page-only')) writeFileSync(LEDGER, `${JSON.stringify(ledger, null, 1)}\n`);
writeFileSync(path.join(dir, PAGE), renderPage(master, secondCopies(master, existsSync)));
const copied = master.copyTo && existsSync(path.parse(master.copyTo).root);
if (master.copyTo && copied) {
  mkdirSync(master.copyTo, { recursive: true });
  for (const name of [MASTER_FILE, PAGE]) copyFileSync(path.join(dir, name), path.join(master.copyTo, name));
}
console.log(`holdings: ${master.sources.length} sources, ${ledger.sources.length} in the public ledger${copied ? '; second copy written' : '; NO second copy written'}`);
