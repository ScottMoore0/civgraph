// @ts-check
/**
 * Whether a text holds a word that may not appear in this public repository. The words themselves
 * are not written here: config/private-words.json holds the SHA-256 of each, so the checks run
 * everywhere, CI included, without saying what they look for. (A hash hides a word from a reader and
 * from a search; it does not hide a short word from someone who sets out to guess it.)
 *
 * A text is read as its words: runs of a-z and 0-9, in lower case. An entry of several words matches
 * them in a row whatever stands between them ("two words", "two-words", "two_words"). An entry marked
 * `whole` matches whole words only; any other also matches inside a longer word, as a plain search does.
 *
 *   node scripts/lib/private-words.mjs "some words" [--whole]     print the entry for new words
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** @typedef {{ sha256: string, words: number, length: number, whole?: boolean }} PrivateWord */

const SELF = fileURLToPath(import.meta.url);

/**
 * The lists of config/private-words.json, by the check that reads each.
 * @type {Record<'ledgerIds' | 'ledgerText' | 'pluginText' | 'mapNotes' | 'neverCopied', PrivateWord[]>}
 */
export const PRIVATE_WORDS = JSON.parse(readFileSync(path.resolve(path.dirname(SELF), '../../config/private-words.json'), 'utf8')).lists;

/** @param {string} text */
const wordsOf = (text) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
/** @param {string} text */
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/**
 * The entry for some words.
 * @param {string} text
 * @param {{ whole?: boolean }} [how]
 * @returns {PrivateWord}
 */
export function privateWord(text, { whole = false } = {}) {
  const words = wordsOf(text);
  const joined = words.join(' ');
  return { sha256: sha256(joined), words: words.length, length: joined.length, ...(whole ? { whole } : {}) };
}

/**
 * The entries a text holds, each with the words of the text that matched.
 * @param {string} text
 * @param {readonly PrivateWord[]} entries
 * @returns {{ entry: PrivateWord, found: string }[]}
 */
export function privateWordsIn(text, entries) {
  const words = wordsOf(text);
  /** @type {{ entry: PrivateWord, found: string }[]} */
  const hits = [];
  for (const count of new Set(entries.map((e) => e.words))) {
    const wanted = entries.filter((e) => e.words === count);
    /** @type {Set<string>} */
    const runs = new Set();
    for (let i = 0; i + count <= words.length; i += 1) runs.add(words.slice(i, i + count).join(' '));
    /** @type {Map<string, PrivateWord[]>} */
    const byHash = new Map();
    for (const e of wanted) byHash.set(e.sha256, [...(byHash.get(e.sha256) ?? []), e]);
    const lengths = new Set(wanted.filter((e) => !e.whole).map((e) => e.length));
    const wholeLengths = new Set(wanted.map((e) => e.length));
    /** @type {Set<string>} */
    const pieces = new Set();
    for (const run of runs) {
      if (wholeLengths.has(run.length)) pieces.add(run);
      // A piece starts in the run's first word and ends in its last, so it holds `count` words.
      const firstEnd = count === 1 ? run.length : run.indexOf(' ');
      const lastStart = run.lastIndexOf(' ') + 1;
      for (const length of lengths) {
        for (let at = 0; at < firstEnd && at + length <= run.length; at += 1) {
          if (at + length > lastStart) pieces.add(run.slice(at, at + length));
        }
      }
    }
    for (const piece of pieces) {
      for (const entry of byHash.get(sha256(piece)) ?? []) {
        if (!entry.whole || runs.has(piece)) hits.push({ entry, found: piece });
      }
    }
  }
  return hits;
}

/** How a finding names its entry: the start of the hash, never the word. @param {PrivateWord} entry */
export const entryName = (entry) => `private word ${entry.sha256.slice(0, 8)}`;

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  const [text = ''] = process.argv.slice(2).filter((a) => a !== '--whole');
  console.log(JSON.stringify(privateWord(text, { whole: process.argv.includes('--whole') })));
}
