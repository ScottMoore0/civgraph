#!/usr/bin/env node
/**
 * Whether two records databases hold the same rows: the proof that an incremental build equals a
 * full build of the same inputs (incremental.mjs).
 *
 *   node packages/loader/src/compare-records.mjs <a.sqlite> <b.sqlite>     exit 1 when they differ
 *
 * Per table of the schema, the rows of each that the other lacks (every column compared, as a set:
 * each table has a primary key). The documents table compares its row_hash in place of the body,
 * as the publish does: a body's build stamps (schema.mjs volatileJson) change with every run of
 * the transforms. The dataset rows that describe the content (version, table_checksums, ord_seed,
 * votes_from, unstamped_candidacies, inputs_hash) must match too.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSqliteHandle } from '@civgraph/storage/node';
import { TABLES } from '@civgraph/schema';

export const CONTENT_KEYS = Object.freeze(['version', 'table_checksums', 'ord_seed', 'votes_from', 'unstamped_candidacies', 'inputs_hash']);

/**
 * @typedef {{ a: number, b: number, onlyA: number, onlyB: number }} TableComparison
 * @typedef {{ identical: boolean, tables: Record<string, TableComparison>, dataset: Record<string, [string | null, string | null]> }} Comparison
 */

/**
 * @param {string} aFile
 * @param {string} bFile
 * @returns {Comparison}
 */
export function compareRecords(aFile, bFile) {
  const db = openSqliteHandle(path.resolve(aFile), { readOnly: true });
  try {
    db.exec(`ATTACH DATABASE '${path.resolve(bFile).replace(/'/g, "''")}' AS b`);
    /** @type {Record<string, TableComparison>} */
    const tables = {};
    let identical = true;
    for (const t of TABLES) {
      if (t.name === 'dataset') continue;
      const cols = t.columns.map((c) => c.name).filter((c) => !(t.volatileJson && c === t.volatileJson.column)).join(', ');
      const one = (/** @type {string} */ sql) => Number(db.prepare(sql).get()?.['n'] ?? 0);
      const c = {
        a: one(`SELECT COUNT(*) AS n FROM main.${t.name}`),
        b: one(`SELECT COUNT(*) AS n FROM b.${t.name}`),
        onlyA: one(`SELECT COUNT(*) AS n FROM (SELECT ${cols} FROM main.${t.name} EXCEPT SELECT ${cols} FROM b.${t.name})`),
        onlyB: one(`SELECT COUNT(*) AS n FROM (SELECT ${cols} FROM b.${t.name} EXCEPT SELECT ${cols} FROM main.${t.name})`),
      };
      tables[t.name] = c;
      if (c.a !== c.b || c.onlyA || c.onlyB) identical = false;
    }
    /** @type {Record<string, [string | null, string | null]>} */
    const dataset = {};
    const value = (/** @type {string} */ schema, /** @type {string} */ key) => /** @type {string | null} */ (db.prepare(`SELECT value FROM ${schema}.dataset WHERE key = ?`).get(key)?.['value'] ?? null);
    for (const key of CONTENT_KEYS) {
      const pair = /** @type {[string | null, string | null]} */ ([value('main', key), value('b', key)]);
      dataset[key] = pair;
      if (pair[0] !== pair[1]) identical = false;
    }
    db.exec('DETACH DATABASE b');
    return { identical, tables, dataset };
  } finally {
    db.close();
  }
}

const samePath = (/** @type {string} */ a, /** @type {string} */ b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const [a, b] = process.argv.slice(2);
  if (!a || !b) {
    console.error('usage: compare-records.mjs <a.sqlite> <b.sqlite>');
    process.exit(2);
  }
  const result = compareRecords(a, b);
  for (const [name, c] of Object.entries(result.tables)) {
    if (c.a !== c.b || c.onlyA || c.onlyB) console.log(`  DIFFERS ${name}: ${c.a} vs ${c.b} rows, ${c.onlyA} only in the first, ${c.onlyB} only in the second`);
  }
  for (const [key, [x, y]] of Object.entries(result.dataset)) if (x !== y) console.log(`  DIFFERS dataset ${key}: ${String(x).slice(0, 60)} vs ${String(y).slice(0, 60)}`);
  const rows = Object.values(result.tables).reduce((n, c) => n + c.a, 0);
  console.log(result.identical ? `IDENTICAL: ${Object.keys(result.tables).length} tables, ${rows} rows, version ${result.dataset['version']?.[0]}` : 'DIFFERENT');
  process.exit(result.identical ? 0 : 1);
}
