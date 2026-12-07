/**
 * The completeness lines of the Northern Ireland council rounds (data/elections/round-completeness.json):
 * "Results for 3 of 20 county electoral divisions. ...", shown wherever a partial round is.
 *
 * Most lines are written out. A round still being filled can follow its data instead: an entry with
 * `follow: true` gives the divisions expected, their unit and what is known of the rest, and its
 * count and text are made here from the contest files the round holds, one per division. Once every
 * division is filed the entry goes, and the round shows no line and reads complete.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * @typedef {object} RoundCompleteness
 * @property {number} [present]
 * @property {number | null} [expected]
 * @property {string} [unit]
 * @property {string} [text]
 * @property {boolean} [complete]
 * @property {boolean} [follow]  count and text follow the contest files
 * @property {string} [rest]     with follow: the sentence on the divisions not filed
 */

/**
 * An entry as the site shows it, given the divisions its round holds; null when it has them all.
 * An entry that does not follow its data is returned as it is.
 * @param {RoundCompleteness} entry
 * @param {number} present
 * @returns {RoundCompleteness | null}
 */
export function followedCompleteness(entry, present) {
  if (!entry.follow) return entry;
  const expected = Number(entry.expected) || 0;
  if (present >= expected) return null;
  return { present, expected, unit: entry.unit || 'divisions', text: `Results for ${present} of ${expected} ${entry.unit || 'divisions'}. ${entry.rest || ''}`.trim() };
}

/**
 * Every round's completeness entry, by election key.
 * @param {string} root the repository
 * @returns {Record<string, RoundCompleteness>}
 */
export function readRoundCompleteness(root) {
  const file = path.join(root, 'data', 'elections', 'round-completeness.json');
  if (!existsSync(file)) return {};
  /** @type {Record<string, RoundCompleteness>} */
  const rounds = JSON.parse(readFileSync(file, 'utf8')).rounds || {};
  /** @type {Record<string, RoundCompleteness>} */
  const out = {};
  for (const [key, entry] of Object.entries(rounds)) {
    const [body = '', date = ''] = key.split('__');
    const dir = path.join(root, 'data', 'elections-source', 'data', 'elections', body, date);
    const present = entry.follow && existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_')).length : 0;
    const shown = followedCompleteness(entry, present);
    if (shown) out[key] = shown;
  }
  return out;
}
