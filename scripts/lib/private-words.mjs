// @ts-check
/**
 * Whether a text holds a word that may not appear in this public repository. The words are kept on
 * the owner's computer, out of the repository (28 Dec 2026): private-words.json, beside the central
 * index of sources (.claude/holdings in the main checkout; CIVGRAPH_PRIVATE_WORDS names another
 * file, which is how check:clean's export reads it). It holds the SHA-256 of each word.
 *
 * Where there is no central index (GitHub, anyone else's clone) the words cannot be looked for: the
 * checks that read them print "NOT RUN: ..." (notRun below; scripts/check/run.mjs repeats it in its
 * verdict) and their tests are skipped with that text. Where the index is there and the words are
 * not, every one of them fails.
 *
 * A text is read as its words: runs of a-z and 0-9, in lower case. An entry of several words matches
 * them in a row whatever stands between them ("two words", "two-words", "two_words"). An entry marked
 * `whole` matches whole words only; any other also matches inside a longer word, as a plain search does.
 *
 *   node scripts/lib/private-words.mjs "some words" [--whole]     print the entry for new words
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildVar } from '@civgraph/config/node';
import { mainCheckout } from '../dev/worktree/lib.mjs';

/** @typedef {{ sha256: string, words: number, length: number, whole?: boolean }} PrivateWord */

const SELF = fileURLToPath(import.meta.url);

/**
 * The lists, by the check that reads each: ledgerIds and ledgerText, the public ledger of sources
 * (source-ledger.mjs); pluginText, the import plugins; mapNotes, the notes on approximate boundary
 * segments; neverCopied, second-copies.mjs. A list only grows (private-words.test.mjs).
 * @typedef {'ledgerIds' | 'ledgerText' | 'pluginText' | 'mapNotes' | 'neverCopied'} ListName
 * @typedef {{ file: string | null, expected: boolean, lists: Record<ListName, PrivateWord[]> | null }} PrivateLists
 */
const FILE = 'private-words.json';

/**
 * The words' file as it is on this computer. `expected`: it should be here (a file is named, or the
 * central index is here), so its absence is an error.
 * @param {{ given?: string, holdings?: string | null }} [where]
 * @returns {PrivateLists}
 */
export function readPrivateWords({ given = buildVar('CIVGRAPH_PRIVATE_WORDS'), holdings = holdingsDir() } = {}) {
  const file = given ? path.resolve(given) : holdings && path.join(holdings, FILE);
  const expected = Boolean(given) || Boolean(holdings && existsSync(path.join(holdings, 'sources.json')));
  return { file: file || null, expected, lists: file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).lists : null };
}

/** The main checkout's private folder; null outside a git checkout. */
function holdingsDir() {
  try { return path.join(mainCheckout(), '.claude', 'holdings'); } catch { return null; }
}

/** @type {PrivateLists | undefined} */
let read;
const here = () => (read ??= readPrivateWords());

/**
 * One of the lists: empty where the words are not on this computer (notRun says so); an error where
 * they should be.
 * @param {ListName} name
 * @param {PrivateLists} [from]
 * @returns {PrivateWord[]}
 */
export function privateList(name, from = here()) {
  if (from.lists) return from.lists[name];
  if (from.expected) throw new Error(`the private words are missing: ${from.file} (its SHA-256 lists are kept beside the central index; restore it from a second copy)`);
  return [];
}

/**
 * What to print, or a test's reason to be skipped, where the words cannot be looked for; else false.
 * @param {PrivateLists} [from]
 * @returns {string | false}
 */
export const notRun = (from = here()) => (from.lists || from.expected ? false
  : 'NOT RUN: the search for private words. Their list is kept off this public repository and is not on this computer; the owner\'s computer runs it.');

/** The words' file where it is on this computer, for check:clean's export. */
export const privateWordsFile = () => (here().lists ? here().file : null);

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
