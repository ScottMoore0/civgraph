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
import { countWordFor, nonTransferableNoteFor, paperValueFor } from '../../../registries/src/browser/election-type-names.mjs';
import { ordinalKey } from '../../../core/src/stv-stages.mjs';

/** @typedef {'stage' | 'count'} CountWord */

export const COUNT_WORDS_TEXT = Object.freeze({
  stage: Object.freeze({ word: 'Stage', column: 'Stage {count}', electedBadge: 'Elected Stage {count}', excludedBadge: 'Excluded Stage {count} of {total}' }),
  count: Object.freeze({ word: 'Count', column: 'Count {count}', electedBadge: 'Elected Count {count}', excludedBadge: 'Excluded Count {count} of {total}' }),
  exclusion: 'Exclusion of {names}',
  surplus: "Transfer of {name}'s surplus",
  // One operation a header: what a source merged into one column says so (owner, 28 Nov 2026).
  surpluses: 'Transfer of the surpluses of {names} (combined in the source)',
  mixed: "Transfer of {name}'s surplus and exclusion of {others} (combined in the source)",
  mixedSurpluses: 'Transfer of the surpluses of {names} and exclusion of {others} (combined in the source)',
  notElected: 'Not elected',
  // What the non-transferable row counts, by system (the registry's nonTransferableNotes).
  ntNotes: Object.freeze({
    ni: 'Papers with no further usable preference, plus the votes lost by rounding fractional transfer values down to two decimal places.',
    irish: 'Non-transferable papers not effective: papers with no further preference for a candidate still in the count.',
    'seanad-panels': 'Papers with no further usable preference. The value lost by disregarding fractions is recorded separately on the result sheet.',
  }),
  // The order of election, one pattern an ordinal ending.
  order: Object.freeze({ st: '{n}st elected', nd: '{n}nd elected', rd: '{n}rd elected', th: '{n}th elected' }),
  orderDerived: 'order derived from the count',
  showValues: 'Show values ({n} per vote)',
});

/**
 * "1st elected", "2nd elected" ...; '' for no order.
 * @param {number | null | undefined} order
 */
export function electedOrderText(order) {
  return order ? fill(COUNT_WORDS_TEXT.order[ordinalKey(order)], { n: order }) : '';
}

/**
 * The note on a contest's non-transferable row, or ''.
 * @param {{ bodySlug?: unknown, key?: unknown } | null | undefined} election @param {{ votingSystem?: unknown } | null | undefined} result
 */
export function nonTransferableNote(election, result) {
  const slug = election?.bodySlug || String(election?.key || '').split('__')[0];
  const note = nonTransferableNoteFor({ bodySlug: slug, votingSystem: result?.votingSystem || /** @type {{ votingSystem?: unknown }} */ (election || {}).votingSystem });
  return note ? COUNT_WORDS_TEXT.ntNotes[/** @type {keyof typeof COUNT_WORDS_TEXT.ntNotes} */ (note)] || '' : '';
}

/**
 * The value one ballot paper carries in a contest's printed figures (the Seanad panels: 1,000).
 * @param {{ bodySlug?: unknown, key?: unknown } | null | undefined} election @param {{ votingSystem?: unknown, validPoll?: unknown } | null | undefined} result
 */
export function paperValueOfResult(election, result) {
  const slug = election?.bodySlug || String(election?.key || '').split('__')[0];
  return paperValueFor({ bodySlug: slug, votingSystem: result?.votingSystem || /** @type {{ votingSystem?: unknown }} */ (election || {}).votingSystem, validPoll: result?.validPoll });
}

/**
 * A contest's count figures as votes: each figure the printed value divides by `value` (the
 * quota, valid poll, totals, transfers, first preferences and non-transferable rows; the
 * electorate and the poll of members are people, not values). The input is not changed.
 * @template {object} R
 * @template {object} C
 * @param {R} result @param {C[]} candidates @param {number} value
 * @returns {{ result: R, candidates: C[] }}
 */
export function countFiguresAsVotes(result, candidates, value) {
  if (!(value > 1)) return { result, candidates };
  /** @param {unknown} v */
  const d = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? v : Number(v) / value);
  /** @param {Record<string, unknown>} k */
  const row = (k) => ({ ...k, total: d(k['total']), transfers: d(k['transfers']), firstPrefs: d(k['firstPrefs']) });
  /** @param {unknown} list */
  const rows = (list) => (Array.isArray(list) ? list.map((k) => row(/** @type {Record<string, unknown>} */ (k))) : list);
  const r = /** @type {Record<string, unknown>} */ (result);
  return {
    result: /** @type {R} */ ({ ...r, quota: d(r['quota']), validPoll: d(r['validPoll']), totalVotes: d(r['totalVotes']), nonTransferable: rows(r['nonTransferable']) }),
    candidates: candidates.map((candidate) => {
      const c = /** @type {Record<string, unknown>} */ (candidate);
      return /** @type {C} */ ({ ...c, firstPrefs: d(c['firstPrefs']), votes: d(c['votes']), finalVotes: d(c['finalVotes']), counts: rows(c['counts']) });
    }),
  };
}

/** @param {string} pattern @param {Record<string, string | number>} values */
const fill = (pattern, values) => pattern.replace(/\{(\w+)\}/g, (all, k) => (values[k] === undefined ? all : String(values[k])));

/**
 * The word an election's count says: its body's (bodySlug, else the body part of its key), or the
 * contest's own where the registry names it (the university seats of 1918-45; core contestCountWord).
 * @param {{ bodySlug?: unknown, key?: unknown } | null | undefined} election
 * @param {unknown} [contestName]  the contest's name, when one contest is shown
 * @returns {CountWord}
 */
export function countWordOfElection(election, contestName) {
  const slug = election?.bodySlug || String(election?.key || '').split('__')[0];
  return countWordFor(slug, contestName);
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
 * A candidate's status cell, as text lines: ["Elected Stage 1"], ["Excluded Stage 3 of 6"] (the
 * stage that passes their votes on, as its header says: the next shown after excludedAt, fix 7),
 * ["Not elected"]. `display` turns a source stage number into the number the table shows.
 * @param {{ electedAt: number | null, excludedAt: number | null }} stage
 * @param {boolean} elected
 * @param {{ word: CountWord, total: number, display?: (n: number) => number }} options
 */
export function statusText(stage, elected, { word, total, display = (n) => n }) {
  const T = COUNT_WORDS_TEXT[word];
  if (elected) return stage.electedAt ? fill(T.electedBadge, { count: display(stage.electedAt) }) : 'Elected';
  if (stage.excludedAt) return fill(T.excludedBadge, { count: Math.min(display(stage.excludedAt) + 1, total), total });
  return COUNT_WORDS_TEXT.notElected;
}
