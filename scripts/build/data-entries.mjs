#!/usr/bin/env node
/**
 * Join the statistics' part files (data/database/data-entries/*.json) into
 * data/database/data-entries.json, the one file their readers load.
 *
 *   node scripts/build/data-entries.mjs            write it       (npm run build:data-entries)
 *   node scripts/build/data-entries.mjs --check    fail if it is not what the parts give (npm run check:data-entries)
 *
 * Either way the parts must be valid (packages/registries/src/data-entries.mjs and its schema).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { databaseFileErrors } from '@civgraph/registries/database.mjs';
import { JOINED_FILE, joinParts, readParts } from '@civgraph/registries/data-entries.mjs';

const errors = databaseFileErrors('data-entries', REPO_ROOT);
if (errors.length) {
  console.error(`data-entries: ${errors.length} problem(s) in the part files:`);
  for (const error of errors.slice(0, 40)) console.error(`  - ${error}`);
  process.exit(1);
}
const parts = readParts(REPO_ROOT);
const text = joinParts(parts);
const file = path.join(REPO_ROOT, JOINED_FILE);
const current = existsSync(file) && readFileSync(file, 'utf8') === text;
const summary = parts.map((p) => `${p.part} ${p.dataEntries.length}`).join(', ');
if (process.argv.includes('--check')) {
  if (!current) {
    console.error(`${JOINED_FILE} is not what its parts give: run npm run build:data-entries`);
    process.exit(1);
  }
  console.log(`data-entries: current (${summary})`);
} else {
  if (!current) writeFileSync(file, text);
  console.log(`data-entries: ${current ? 'unchanged' : 'written'} (${summary})`);
}
