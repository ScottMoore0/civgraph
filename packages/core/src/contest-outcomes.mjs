/**
 * A contest's count as a record page shows it (owner, 28 Nov 2026): each STV candidate's outcome
 * with the stage or count it came at, in the body's word, the order of election, and the count
 * figures (a ballot paper's value, the non-transferable note). Words on the shared rules
 * (stv-stages.mjs) and the election-types registry; Browse's client page (site/browse/
 * record-model.js re-exports these) and the server-rendered contest page
 * (packages/ui/src/templates/records/election.js) both show them.
 */
import { contestStages, electionOrder, exclusionShownAt, ordinalKey } from './stv-stages.mjs';
import { countWordFor, nonTransferableNoteFor, paperValueFor } from '../../registries/src/browser/election-type-names.mjs';

/** A value parsed from a record answer. @typedef {ReturnType<JSON['parse']>} Json */

/** A contest's outcome words by its body's word for a round of the count (owner, 28 Nov 2026). */
export const STAGE_OUTCOME_TEXT = Object.freeze({
  stage: Object.freeze({ electedBadge: 'Elected Stage {n}', excludedBadge: 'Excluded Stage {n} of {total}' }),
  count: Object.freeze({ electedBadge: 'Elected Count {n}', excludedBadge: 'Excluded Count {n} of {total}' }),
});

/**
 * The word for one round of a contest's count (owner, 28 and 29 Nov 2026): "count" for an Irish
 * body, "stage" for a Northern Ireland one, and the university seats of the House of Commons
 * 1918-45 by their own (Dublin University and the National University of Ireland say count,
 * Queen's University Belfast says stage, whichever body the contest is filed under): the
 * election-types registry's countWords. Server pages, Browse, the Elections app and the map pane
 * all ask here.
 * @param {{ bodySlug?: Json, contest?: Json }} contest  the election's bodySlug and the contest's name
 * @returns {'stage' | 'count'}
 */
export function contestCountWord({ bodySlug = '', contest = '' } = {}) {
  return countWordFor(bodySlug, contest);
}

/** The heading of one round of a contest's count: "Stage" or "Count". @param {{ bodySlug?: Json, contest?: Json }} contest */
export const roundHeading = (contest) => (contestCountWord(contest) === 'stage' ? 'Stage' : 'Count');

/**
 * Each STV candidate's outcome with its stage, by the shared rules (packages/core/src/stv-stages.mjs):
 * "Elected Stage 1" (the stage they reached the quota), "Excluded Stage 3 of 6" (the stage that
 * passes their votes on, whose header names them: exclusionShownAt), "Not elected" for a candidate still in the count when the seats
 * were filled; "Count" for an Irish body, "Stage" for a Northern Ireland one. Null for a candidate
 * whose outcome has no stage (elected unopposed, or no stage known): the caller's own words stand.
 * The word is the contest's (contestCountWord): pass its name as `contest`.
 * @param {Json[]} candidates  the contest's candidates (elected, excluded, electedAt, excludedAt, counts)
 * @param {{ quota?: Json, bodySlug?: Json, contest?: Json, countNumbers?: Json }} contest
 * @returns {Array<string | null>}
 */
export function stageOutcomes(candidates, { quota = null, bodySlug = '', contest = '', countNumbers = null } = {}) {
  const stages = contestStages(candidates, { quota });
  const orders = electedOrders(candidates, { quota });
  const numbers = Array.isArray(countNumbers) && countNumbers.length ? countNumbers.map(Number) : candidates.flatMap((c) => (Array.isArray(c?.counts) ? c.counts : []).map((/** @type {Json} */ k) => Number(k?.count)));
  const total = Math.max(1, ...numbers.filter(Number.isFinite));
  const stageNumbers = [...new Set(numbers.filter(Number.isFinite))];
  const text = STAGE_OUTCOME_TEXT[contestCountWord({ bodySlug, contest })];
  return candidates.map((c, i) => {
    const s = stages[i];
    if (!s) return null;
    const place = orders[i]?.order ? ` · ${ORDER_OUTCOME_TEXT[ordinalKey(/** @type {number} */ (orders[i]?.order))].replace('{n}', String(orders[i]?.order))}` : '';
    if (c?.elected) return s.electedAt ? `${text.electedBadge.replace('{n}', String(s.electedAt))}${place}` : null;
    if (s.excludedAt) return text.excludedBadge.replace('{n}', String(exclusionShownAt(s.excludedAt, stageNumbers))).replace('{total}', String(total));
    return c?.excluded || c?.excludedAt || s.continuing ? 'Not elected' : null;
  });
}

/** The order of election (owner, 28 Nov 2026), one pattern an ordinal ending, and its note. */
export const ORDER_OUTCOME_TEXT = Object.freeze({
  st: '{n}st elected', nd: '{n}nd elected', rd: '{n}rd elected', th: '{n}th elected',
  derived: 'The order of election is derived from the count: the stage each candidate reached the quota, then the larger total. Candidates level at one stage have none.',
});

/**
 * Each candidate's place in the order of election: the records' (electedOrder) where they carry
 * one, else derived from the count where unambiguous (core electionOrder), marked derived.
 * @param {Json[]} candidates @param {{ quota?: Json }} contest
 * @returns {Array<{ order: number | null, derived: boolean }>}
 */
export function electedOrders(candidates, { quota = null } = {}) {
  if (candidates.some((c) => Number(c?.electedOrder) > 0)) {
    return candidates.map((c) => ({ order: Number(c?.electedOrder) > 0 ? Number(c.electedOrder) : null, derived: c?.electedOrderBasis !== 'source' }));
  }
  const stages = contestStages(candidates, { quota });
  return electionOrder(candidates.map((c, i) => ({ elected: c?.elected, electedAt: stages[i]?.electedAt ?? null, counts: c?.counts })), { quota })
    .map((o) => ({ order: o.order, derived: o.order !== null }));
}

/**
 * A contest's count figures as Browse shows them (owner, 28 Nov 2026): the value of one ballot
 * paper (the Seanad panels, 1,000: the figures show votes, with a switch to the printed values)
 * and the note on the non-transferable row by system.
 * @param {{ bodySlug?: Json, votingSystem?: Json, contest?: Json, validPoll?: Json }} contest  `contest`: the contest's name
 */
export function countFigures(contest) {
  return { paperValue: paperValueFor(contest), ntNote: nonTransferableNoteFor(contest) };
}

/** The non-transferable row's notes by system (the registry's nonTransferableNotes picks one). */
export const NT_NOTE_TEXT = Object.freeze({
  ni: 'Papers with no further usable preference, plus the votes lost by rounding fractional transfer values down to two decimal places.',
  irish: 'Non-transferable papers not effective: papers with no further preference for a candidate still in the count.',
  'seanad-panels': 'Papers with no further usable preference. The value lost by disregarding fractions is recorded separately on the result sheet.',
});
