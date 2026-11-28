/**
 * The words of the results pane's count table (By Count), by the owner's decisions of 28 Nov 2026:
 *   - each body's word for one round of an STV count: "Stage" for the Northern Ireland bodies,
 *     "Count" for the Irish ones (the election-types registry's countWords);
 *   - a stage that passes votes on is headed by whose votes they are: "Exclusion of A, B" (all the
 *     candidates excluded together, in one header) or "Transfer of A's surplus";
 *   - a candidate's status gives the stage they were elected at (the stage they reached the quota)
 *     or excluded at (the stage at whose end they were lowest, of the stages), read by the shared
 *     rules (packages/core/src/stv-stages.mjs), and a candidate still in the count when the seats
 *     were filled is "Not elected".
 * Pure; every pattern is a line of data/i18n/strings/app.txt.
 */
import { countWordFor } from '../../../registries/src/browser/election-type-names.mjs';

/** @typedef {'stage' | 'count'} CountWord */

export const COUNT_WORDS_TEXT = Object.freeze({
  stage: Object.freeze({ word: 'Stage', column: 'Stage {count}', electedBadge: 'Elected Stage {count}', excludedBadge: 'Excluded Stage {count}/{total}' }),
  count: Object.freeze({ word: 'Count', column: 'Count {count}', electedBadge: 'Elected Count {count}', excludedBadge: 'Excluded Count {count}/{total}' }),
  exclusion: 'Exclusion of {names}',
  surplus: "Transfer of {name}'s surplus",
  surpluses: 'Transfer of the surpluses of {names}',
  mixed: "Transfer of {name}'s surplus; exclusion of {others}",
  mixedSurpluses: 'Transfer of the surpluses of {names}; exclusion of {others}',
  notElected: 'Not elected',
});

/** @param {string} pattern @param {Record<string, string | number>} values */
const fill = (pattern, values) => pattern.replace(/\{(\w+)\}/g, (all, k) => (values[k] === undefined ? all : String(values[k])));

/**
 * The word an election's count says: its body's (bodySlug, else the body part of its key).
 * @param {{ bodySlug?: unknown, key?: unknown } | null | undefined} election
 * @returns {CountWord}
 */
export function countWordOfElection(election) {
  const slug = election?.bodySlug || String(election?.key || '').split('__')[0];
  return countWordFor(slug);
}

/**
 * What a stage did, without its number, for the header's second line: "Exclusion of A, B",
 * "Transfer of A's surplus". Empty when nothing was passed on.
 * @param {{ surpluses?: string[], exclusions?: string[] }} moved  the names passed on, by kind
 */
export function transferOutLabel({ surpluses = [], exclusions = [] }) {
  const T = COUNT_WORDS_TEXT;
  if (surpluses.length && exclusions.length) {
    return surpluses.length === 1
      ? fill(T.mixed, { name: /** @type {string} */ (surpluses[0]), others: exclusions.join(', ') })
      : fill(T.mixedSurpluses, { names: surpluses.join(', '), others: exclusions.join(', ') });
  }
  if (surpluses.length) return surpluses.length === 1 ? fill(T.surplus, { name: /** @type {string} */ (surpluses[0]) }) : fill(T.surpluses, { names: surpluses.join(', ') });
  if (exclusions.length) return fill(T.exclusion, { names: exclusions.join(', ') });
  return '';
}

/**
 * A candidate's status cell, as text lines: ["Elected Stage 1"], ["Excluded Stage 2/6"],
 * ["Not elected"]. `display` turns a source stage number into the number the table shows.
 * @param {{ electedAt: number | null, excludedAt: number | null }} stage
 * @param {boolean} elected
 * @param {{ word: CountWord, total: number, display?: (n: number) => number }} options
 */
export function statusText(stage, elected, { word, total, display = (n) => n }) {
  const T = COUNT_WORDS_TEXT[word];
  if (elected) return stage.electedAt ? fill(T.electedBadge, { count: display(stage.electedAt) }) : 'Elected';
  if (stage.excludedAt) return fill(T.excludedBadge, { count: display(stage.excludedAt), total });
  return COUNT_WORDS_TEXT.notElected;
}
