// @ts-check
/**
 * What the notes made from the owner's patterns are read from, for the step that writes them
 * (scripts/build/owner-notes.mjs) and the check that signs them off (scripts/check/rules/owner-wording.mjs):
 * every keyed line's English (data/i18n/strings/*.txt), and the census table a statistic draws,
 * read for its facts (packages/core/src/owner-notes.mjs censusTableFacts).
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/core/csv.mjs';
import { censusTableFacts } from '@civgraph/core/owner-notes.mjs';
import { parseStringFile } from '../i18n/string-files.mjs';

/**
 * Every keyed line's English, across the string files.
 * @param {string} root
 * @returns {Map<string, string>}
 */
export function keyedEnglish(root) {
  /** @type {Map<string, string>} */
  const keyed = new Map();
  const dir = path.join(root, 'data/i18n/strings');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.txt'))) {
    const { rows } = parseStringFile(readFileSync(path.join(dir, file), 'utf8'), { where: file, languages: ['en', 'ga', 'sco'], source: 'en' });
    for (const row of rows) if (row.key) keyed.set(row.key, row.text['en'] || '');
  }
  return keyed;
}

/** @type {Map<string, import('@civgraph/core/owner-notes.mjs').TableFacts | null>} */
const tables = new Map();

/**
 * The facts of the census table a statistic draws (its `csv`), or null when it has none on disk.
 * @param {string} root
 * @param {Record<string, unknown> | undefined} entry
 */
export function tableOfEntry(root, entry) {
  const csv = typeof entry?.['csv'] === 'string' ? entry['csv'] : '';
  if (!csv) return null;
  if (!tables.has(csv)) {
    const file = path.join(root, csv);
    tables.set(csv, existsSync(file) ? censusTableFacts(parseCsv(readFileSync(file, 'utf8')).rows) : null);
  }
  return tables.get(csv) ?? null;
}
