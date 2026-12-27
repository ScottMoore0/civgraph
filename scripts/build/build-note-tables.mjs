#!/usr/bin/env node
// @ts-check
/**
 * Write data/elections/corrections/note-tables.json: the older notes on Irish council contests as
 * fields (scripts/lib/note-tables.mjs says how they are read and why they are kept apart).
 *
 *   node scripts/build/build-note-tables.mjs           write the tables; exit 1 and write nothing on a problem
 *   node scripts/build/build-note-tables.mjs --check   exit 1 when the file is not what the notes give
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { noteTables } from '../lib/note-tables.mjs';

const FILE = path.join(REPO_ROOT, 'data', 'elections', 'corrections', 'note-tables.json');
const read = (/** @type {string} */ file) => JSON.parse(readFileSync(file, 'utf8'));

/** @returns {{ text: string, count: number, tables: number, problems: string[] }} the file as the notes give it */
export function builtNoteTables() {
  const { description, byHand } = read(FILE);
  const { records } = read(path.join(REPO_ROOT, 'data', 'elections', 'corrections', 'source-checked-fixes.json'));
  const { count, tables, problems } = noteTables({
    records, byHand,
    countOf: (file) => { const full = path.join(REPO_ROOT, 'data', 'elections', 'roi-local-counts', file.replace(/^ireland-local\//, '')); return existsSync(full) ? read(full) : null; },
  });
  // A record a line, so a changed note is one changed line.
  const lines = (/** @type {unknown[]} */ list) => list.map((one) => `  ${JSON.stringify(one)}`).join(',\n');
  const text = `{\n "schemaVersion": 1,\n "description": ${JSON.stringify(description)},\n "byHand": [\n${lines(byHand)}\n ],\n "records": [\n${lines(tables)}\n ]\n}\n`;
  return { text, count, tables: tables.length, problems };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const { text, count, tables, problems } = builtNoteTables();
  for (const problem of problems) console.error(problem);
  const same = readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n') === text;
  if (process.argv.includes('--check')) {
    if (!same) console.error('note-tables.json is not what the notes give: run node scripts/build/build-note-tables.mjs');
  } else if (!problems.length) writeFileSync(FILE, text);
  console.log(`older notes: ${count}; as tables: ${tables}; problems: ${problems.length}`);
  if (problems.length || (process.argv.includes('--check') && !same)) process.exitCode = 1;
}
