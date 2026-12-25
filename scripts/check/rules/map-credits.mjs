#!/usr/bin/env node
/**
 * Every map the site shows says who it is from and what it was made from (owner, 25 Dec 2026).
 *
 * Fails when a shown map (data/database/maps.json: not hidden, retired or replaced)
 *   - names no provider ('credit'); or
 *   - names no source ('source'): nothing in the one list of sources its Details and Browse pages
 *     show (Phelim Birch's sources in data/catalogue/map-about.json, then the map's own references:
 *     scripts/lib/map-sources.mjs combinedReferences), no publisher's file, no source credit and no
 *     boundary order.
 * A placeholder ("to be added") is not a map yet: it has no page and no lines, so nothing to credit.
 *
 * data/database/map-credit-pending.json lists the maps that still lack one, each with what is known.
 * The list only shrinks: a map that gains its source must leave it (a stale row fails), and
 * tests/unit/map-credits.test.mjs pins the most rows it may hold.
 *
 *   node scripts/check/rules/map-credits.mjs
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { combinedReferences } from '../../lib/map-sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** @typedef {import('../../lib/map-sources.mjs').SourceGroup} SourceGroup */
/** @typedef {import('../../lib/map-sources.mjs').Reference} Reference */
/** A map's part of map-about.json, as far as this reads it. @typedef {{ sources?: SourceGroup[], further?: Reference[], ours?: Reference[], downloads?: Reference[] }} About */
/**
 * A record of maps.json, as far as this reads it.
 * @typedef {{ id: string, provider?: string | string[], references?: Reference[], sourceDownloads?: unknown[],
 *   sourceCredits?: unknown[], boundaryOrders?: unknown[], hidden?: boolean, retired?: unknown,
 *   replacedBy?: unknown, placeholder?: boolean }} MapRecord
 */
/** @typedef {'credit' | 'source'} Missing */
/** @typedef {{ id: string, missing: Missing[], known: string }} Pending */

/** Whether the site shows the map as a map of its own. @param {MapRecord} map */
export const isShown = (map) => !map.hidden && !map.retired && !map.replacedBy && !map.placeholder;

/**
 * What a map does not say: who it is from, what it was made from, or both; [] when it says both.
 * @param {MapRecord} map
 * @param {About} [about]
 * @returns {Missing[]}
 */
export function missingCredit(map, about) {
  /** @type {Missing[]} */
  const missing = [];
  if (![map.provider].flat().some((name) => name?.trim())) missing.push('credit');
  const listed = combinedReferences(about, map.references || [], () => null);
  const sources = [listed, about?.downloads, map.sourceDownloads, map.sourceCredits, map.boundaryOrders];
  if (!sources.some((list) => list?.length)) missing.push('source');
  return missing;
}

/**
 * The problems, as sentences: shown maps that lack a credit or source and are not pending, and
 * pending rows that no longer hold.
 * @param {MapRecord[]} maps
 * @param {Record<string, About | undefined>} abouts
 * @param {Pending[]} pending
 * @returns {string[]}
 */
export function creditProblems(maps, abouts, pending) {
  /** @type {string[]} */
  const problems = [];
  const rows = new Map(pending.map((row) => [row.id, row]));
  if (rows.size !== pending.length) problems.push('a map is on the pending list twice');
  for (const map of maps.filter(isShown)) {
    const missing = missingCredit(map, abouts[map.id]).join(' and ');
    const row = rows.get(map.id);
    rows.delete(map.id);
    if (missing && !row) problems.push(`${map.id}: names no ${missing}. Add its provider and its references`);
    if (row && missing !== row.missing.join(' and ')) problems.push(`${map.id}: pending for "${row.missing.join(' and ')}", but lacks ${missing ? `"${missing}"` : 'nothing'}; correct or remove its row`);
    if (row && !row.known?.trim()) problems.push(`${map.id}: its pending row does not say what is known`);
  }
  for (const id of rows.keys()) problems.push(`${id}: pending, but not a map the site shows; remove its row`);
  return problems;
}

/** @param {string} rel */
const read = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));

function main() {
  /** @type {Pending[]} */
  const pending = read('data/database/map-credit-pending.json').maps;
  const problems = creditProblems(read('data/database/maps.json').maps, read('data/catalogue/map-about.json').maps, pending);
  if (problems.length) {
    console.error(`map-credits: ${problems.length} problem${problems.length === 1 ? '' : 's'}:`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`map-credits: OK (${pending.length} maps wait for a source)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
