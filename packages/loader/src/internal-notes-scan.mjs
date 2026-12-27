#!/usr/bin/env node
// @ts-check
/**
 * Whether a records database holds any of Civgraph's working notes (packages/core/src/internal-notes.mjs):
 * hidden-map reasons, licence reviews, job names, who agreed to a change, paths on a computer. The
 * loader takes them out of every row it writes (db.mjs TableWriter), so one found here got in another
 * way, or is worded as no note was before. npm run records:downloads runs this first and writes
 * nothing while one is found.
 *
 *   node packages/loader/src/internal-notes-scan.mjs [database]   (npm run check:internal-notes)
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAY_HOLD_NOTE } from '@civgraph/core/internal-notes.mjs';
import { openSqliteHandle } from '@civgraph/storage/node';
import { RECORDS_DB, REPO_ROOT } from './paths.mjs';

/** @typedef {{ table: string, column: string, rows: number, sample: string }} NoteFound */

/**
 * Every text column of the database that holds a working note.
 * @param {import('@civgraph/storage/node').SqliteHandle} db
 * @returns {NoteFound[]}
 */
export function internalNotesIn(db) {
  /** @type {NoteFound[]} */
  const found = [];
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => String(r['name']));
  for (const table of tables) {
    const columns = db.prepare(`PRAGMA table_info("${table}")`).all().filter((c) => /TEXT/i.test(String(c['type'])) && c['name'] !== 'row_hash').map((c) => String(c['name']));
    for (const column of columns) {
      let rows = 0;
      let sample = '';
      for (const r of db.prepare(`SELECT "${column}" AS v FROM "${table}" WHERE "${column}" IS NOT NULL`).iterate()) {
        const text = String(r['v']);
        const at = text.search(MAY_HOLD_NOTE);
        if (at < 0) continue;
        rows += 1;
        sample ||= text.slice(Math.max(0, at - 60), at + 100).replace(/\s+/g, ' ');
      }
      if (rows) found.push({ table, column, rows, sample });
    }
  }
  return found;
}

/** The findings as lines to print. @param {readonly NoteFound[]} found */
export const notesReport = (found) => found.map((f) => `${f.table}.${f.column}: ${f.rows} row(s), such as "${f.sample}"`);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.resolve(REPO_ROOT, process.argv[2] || RECORDS_DB);
  if (!existsSync(file)) { console.log(`skip: no records database at ${file}`); process.exit(0); }
  const found = internalNotesIn(openSqliteHandle(file, { readOnly: true }));
  if (found.length) { console.error(`FAIL: working notes in the records database:\n- ${notesReport(found).join('\n- ')}`); process.exit(1); }
  console.log('PASS: no working notes in the records database');
}
