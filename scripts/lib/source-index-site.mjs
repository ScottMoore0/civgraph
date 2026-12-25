// @ts-check
/**
 * What the central index of sources is made from: the credits of a checkout, and the reasons kept
 * beside the private holdings list. source-index.mjs ties them together.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { openSqlite } from '@civgraph/storage/node';
import { readCredits } from './source-credits.mjs';
import { recordsBuildOf } from './source-use-site.mjs';

/** The index, beside the list and as private as it. */
export const INDEX_FILE = 'index.json';
/** The credits that lead nowhere, each with its reason; and names to look for on the site (`words`). */
export const KNOWN_FILE = 'index-unresolved.json';

/** Every source credit of a checkout, from its files and its last records build. @param {string} root */
export async function creditsOf(root) {
  return readCredits(root, openSqlite(recordsBuildOf(root), { readOnly: true }));
}

/**
 * What is known of the credits that lead nowhere. Where the file is not there, none may.
 * @param {string} dir the list's folder
 * @returns {{ known: import('./source-index.mjs').KnownUnresolved, words: Record<string, string> }}
 */
export function readKnown(dir) {
  const file = path.join(dir, KNOWN_FILE);
  if (!existsSync(file)) return { known: { most: 0, known: [] }, words: {} };
  const { most, known, words = {} } = JSON.parse(readFileSync(file, 'utf8'));
  return { known: { most, known }, words };
}
