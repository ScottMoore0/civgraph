// @ts-check
/**
 * The words of the Downloads page and of the combined files' README.txt: the keyed lines
 * pages.downloads.* of data/i18n/strings/pages.txt (R10), with their blanks filled here.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { parseStringFile } from '../../i18n/string-files.mjs';

const STRINGS = 'data/i18n/strings/pages.txt';
const PREFIX = 'pages.downloads.';

/** @typedef {(key: string, values?: Record<string, string>) => string} Words  a keyed line's English, its blanks filled; throws for a key or a blank there is none for */

/** @param {string} [root] @returns {Words} */
export function downloadWords(root = REPO_ROOT) {
  const { rows } = parseStringFile(readFileSync(path.join(root, STRINGS), 'utf8'), { where: STRINGS, languages: ['en', 'ga', 'sco'], source: 'en' });
  const words = new Map(rows.flatMap((row) => (row.key?.startsWith(PREFIX) ? [[row.key.slice(PREFIX.length), row.text['en'] || '']] : [])));
  return (key, values = {}) => {
    const line = words.get(key);
    if (!line) throw new Error(`${STRINGS}: no ${PREFIX}${key}`);
    return line.replace(/\{(\w+)\}/g, (_, name) => {
      const value = values[name];
      if (value === undefined) throw new Error(`${PREFIX}${key}: nothing for {${name}}`);
      return value;
    });
  };
}
