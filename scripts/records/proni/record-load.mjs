#!/usr/bin/env node
/**
 * Records a load of the PRONI eCatalogue into the proni-catalogue D1 database: run it once the load
 * is verified (docs/proni-search-deploy.md, "Record the load"). Appends { date, rows, what } to
 * data/proni/catalogue-loads.json; the sitemap build dates the PRONI pages by the latest load
 * (scripts/build/build-sitemap.mjs, scripts/build/sitemap-lastmod.mjs), so commit the file with the load's other changes.
 * Then set PRONI_DATASET (packages/api/src/handlers/proni/_read.js) to the load's date: it keys
 * every edge-cached PRONI answer and record page, and a function test holds it to the latest load.
 *
 *   node scripts/records/proni/record-load.mjs --what "full re-import of the 2027 crawl" [--rows 1538177] [--date YYYY-MM-DD]
 *
 * --date defaults to today (UTC). A date before the latest recorded load, or a second entry for
 * the same day, is refused: a load is recorded once, in order.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { PRONI_LOADS_FILE, isCalendarDay, latestProniLoad } from '../../build/sitemap-lastmod.mjs';

/** @typedef {{ date: string, rows?: number, what: string, evidence?: string }} ProniLoad */
/** @typedef {{ schemaVersion: number, description: string, loads: ProniLoad[] }} ProniLoads */

/**
 * The loads document with one more load, or an Error saying why it cannot be added. Pure.
 * @param {ProniLoads} doc
 * @param {{ date: string, rows?: number | null, what: string }} load
 * @returns {ProniLoads | Error}
 */
export function addLoad(doc, load) {
  if (!isCalendarDay(load.date)) return new Error(`date ${load.date}: not a YYYY-MM-DD day`);
  if (!String(load.what || '').trim()) return new Error('--what: say what was loaded');
  if (load.rows !== undefined && load.rows !== null && !(Number.isInteger(load.rows) && load.rows > 0)) return new Error(`rows ${load.rows}: not a positive whole number`);
  const latest = latestProniLoad(doc);
  if (latest && load.date <= latest) return new Error(`date ${load.date}: the latest recorded load is ${latest}; a load is recorded once, in order`);
  /** @type {ProniLoad} */
  const entry = { date: load.date, ...(load.rows ? { rows: load.rows } : {}), what: String(load.what).trim() };
  return { ...doc, loads: [...doc.loads, entry] };
}

function main() {
  const arg = (/** @type {string} */ flag) => {
    const i = process.argv.indexOf(flag);
    return i >= 0 ? process.argv[i + 1] ?? null : null;
  };
  const file = path.join(REPO_ROOT, PRONI_LOADS_FILE);
  if (!existsSync(file)) throw new Error(`${PRONI_LOADS_FILE} is missing`);
  /** @type {ProniLoads} */
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  const rows = arg('--rows');
  const next = addLoad(doc, {
    date: arg('--date') || new Date().toISOString().slice(0, 10),
    rows: rows === null ? null : Number(rows),
    what: arg('--what') || '',
  });
  if (next instanceof Error) {
    console.error(`FAIL: ${next.message}`);
    process.exit(1);
  }
  writeFileSync(file, `${JSON.stringify(next, null, 1)}\n`);
  console.log(`recorded the PRONI load of ${next.loads[next.loads.length - 1]?.date} in ${PRONI_LOADS_FILE}; rebuild the sitemaps (node scripts/build/build-sitemap.mjs)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
