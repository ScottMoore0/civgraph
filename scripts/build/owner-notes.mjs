#!/usr/bin/env node
// @ts-check
/**
 * Write the notes made from the owner's approved patterns into their places (data/owner-wording.json,
 * items whose status is "generated"; packages/core/src/owner-notes.mjs). Each note is its parts'
 * patterns, in the words keyed in data/i18n/strings/patterns.txt, filled from the facts recorded
 * with it or read from the census table of the statistic at the place. The places are a
 * statistic's field (data-entry:<id>:<field>, in data/database/data-entries/*.json) or a text of a
 * facts file (facts-text:<file>:<key>, data/facts/<file>.json). The census writers
 * (scripts/ingest/census/history_*.py) leave these fields to this step: run it after them, then
 * npm run build:data-entries. scripts/check/rules/owner-wording.mjs refuses the publish unless every
 * place holds exactly its note.
 *
 *   node scripts/build/owner-notes.mjs           write them      (npm run build:owner-notes)
 *   node scripts/build/owner-notes.mjs --check   fail if a place does not hold its note
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { composeNote, patternKey } from '@civgraph/core/owner-notes.mjs';
import { keyedEnglish, tableOfEntry } from '../lib/owner-note-sources.mjs';

const REGISTER = 'data/owner-wording.json';
const register = /** @type {import('@civgraph/core/owner-wording.mjs').WordingRegister} */ (JSON.parse(readFileSync(path.join(REPO_ROOT, REGISTER), 'utf8')));
const keyed = keyedEnglish(REPO_ROOT);
/** @param {string} id */
const words = (id) => keyed.get(patternKey(id)) ?? null;

/** Every statistic part file, by name, and where each statistic is. */
const partsDir = path.join(REPO_ROOT, 'data/database/data-entries');
/** @type {Map<string, { dataEntries: Record<string, unknown>[] }>} */
const partFiles = new Map(readdirSync(partsDir).filter((f) => f.endsWith('.json')).map((f) => [f, JSON.parse(readFileSync(path.join(partsDir, f), 'utf8'))]));
/** @type {Map<string, { file: string, entry: Record<string, unknown> }>} */
const entries = new Map();
for (const [file, doc] of partFiles) for (const entry of doc.dataEntries) entries.set(String(entry['id']), { file, entry });
/** @type {Map<string, { texts: Record<string, string> }>} */
const factFiles = new Map();

const changedParts = new Set();
const changedFacts = new Set();
/** @type {string[]} */
const problems = [];
let written = 0;
let same = 0;
for (const item of register.items) {
  if (item.status !== 'generated') continue;
  for (const place of item.at) {
    const [kind, ...rest] = place.split(':');
    let table = null;
    if (kind === 'data-entry' && item.parts?.some((p) => p.from === 'table')) table = tableOfEntry(REPO_ROOT, entries.get(String(rest[0]))?.entry);
    const { text, problems: wrong } = composeNote(item.parts || [], words, table);
    if (wrong.length) { problems.push(...wrong.map((w) => `${item.id}: ${w}`)); continue; }
    if (kind === 'data-entry') {
      const [id, field] = rest;
      const found = entries.get(String(id));
      if (!found) { problems.push(`${item.id}: no statistic ${id}`); continue; }
      const steps = String(field).split('.');
      /** @type {Record<string, unknown>} */
      let holder = found.entry;
      for (const step of steps.slice(0, -1)) holder = /** @type {Record<string, unknown>} */ (holder[step] ??= {});
      const last = /** @type {string} */ (steps[steps.length - 1]);
      if (holder[last] === text) { same += 1; continue; }
      holder[last] = text;
      changedParts.add(found.file);
      written += 1;
    } else if (kind === 'facts-text') {
      const [file, key] = rest;
      if (!/^[a-z0-9-]+$/.test(String(file))) { problems.push(`${item.id}: no facts file ${file}`); continue; }
      const name = String(file);
      if (!factFiles.has(name)) factFiles.set(name, JSON.parse(readFileSync(path.join(REPO_ROOT, 'data/facts', `${name}.json`), 'utf8')));
      const doc = /** @type {{ texts: Record<string, string> }} */ (factFiles.get(name));
      if (doc.texts?.[String(key)] === text) { same += 1; continue; }
      (doc.texts ??= {})[String(key)] = text;
      changedFacts.add(name);
      written += 1;
    } else problems.push(`${item.id}: a note from patterns cannot be written at ${place}`);
  }
}
if (problems.length) {
  console.error(`owner-notes: ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
if (process.argv.includes('--check')) {
  if (written) {
    console.error(`owner-notes: ${written} place(s) do not hold their note: run npm run build:owner-notes`);
    process.exit(1);
  }
  console.log(`owner-notes: all ${same} place(s) hold their note`);
} else {
  for (const file of changedParts) writeFileSync(path.join(partsDir, file), `${JSON.stringify(partFiles.get(file), null, 1)}\n`);
  for (const name of changedFacts) writeFileSync(path.join(REPO_ROOT, 'data/facts', `${name}.json`), `${JSON.stringify(factFiles.get(name), null, 1)}\n`);
  console.log(`owner-notes: ${written} written, ${same} already so (${[...changedParts, ...[...changedFacts].map((n) => `${n}.json`)].join(', ') || 'no file changed'})`);
}
