// @ts-check
/**
 * When two sources disagree: what settles it (owner, 23 and 25 Dec 2026). Pure; the log itself is
 * private (scripts/lib/disagreements.mjs).
 *
 *   A disagreement is settled when two sources that do not depend on each other give the figure
 *   chosen, and someone has said why they are independent, or when the owner has decided, in his
 *   words and with the date. Otherwise it is open.
 *
 *     open <--> owner       owner: it waits for his decision
 *      |  ^       |
 *      v  |       v
 *     settled <---+         back to open when something new turns up
 */
import { defineMachine } from '@civgraph/core/state-machine.mjs';

/** @typedef {'open' | 'owner' | 'settled'} DisagreementState */

export const DISAGREEMENT_STATE = defineMachine(/** @type {import('@civgraph/core/state-machine.mjs').MachineSpec<DisagreementState>} */ ({
  name: 'disagreement state',
  initial: 'open',
  transitions: { open: ['owner', 'settled'], owner: ['open', 'settled'], settled: ['open'] },
}));

/** @typedef {string | number | null} Figure */
/**
 * What one source gives. `value` is null where the correction names the source but not what it
 * gives; `reads` is the wording where it differs from the value it stands for ("Ind. U.").
 * `source` is a row of the holdings list, null where no row is known; `cited` is the citation.
 * @typedef {{ ref: string, value: Figure, reads?: string, source: string | null, cited: string | null, page?: string, url?: string, note?: string }} Reading
 */
/** One reading taken from another, or from an outside work, and how that is known. @typedef {{ from: string, of: string, why: string }} CopiedFrom */
/** @typedef {{ by: 'owner' | 'sources', date: string, words?: string }} Decided */
/**
 * @typedef {object} Disagreement
 * @property {string} id
 * @property {{ kind: 'contest' | 'map' | 'person' | 'statistic', key: string, name?: string }} subject
 * @property {string} field
 * @property {Reading[]} values
 * @property {Figure} [heldBefore]        what Civgraph's imported file holds, whatever its source was
 * @property {CopiedFrom[]} copies
 * @property {string} [independent]       why the sources that agree do not depend on each other
 * @property {number} [within]            how far apart two figures may be and still agree (a measured area)
 * @property {Figure} choice
 * @property {string | null} reason
 * @property {Decided} [decided]
 * @property {DisagreementState} state
 * @property {{ text: string, approved?: { date: string, words: string } }} [readerNote]   a draft until approved
 * @property {{ file: string, sourceFile: string }} [correction]
 * @property {string} date                 the day it was entered
 * @property {'by-hand' | 'corrections'} entered
 */

/** A figure as compared: digits without their commas; words without case or outer space. @param {Figure} v */
function plain(v) {
  const text = String(v ?? '').trim();
  return /^-?[\d,]+(\.\d+)?$/.test(text) ? Number(text.replace(/,/g, '')) : text.toLowerCase();
}

/** Whether two figures are the same, or within the distance the entry allows. @param {Figure} a @param {Figure} b @param {number} [within] */
export function sameFigure(a, b, within = 0) {
  if (a === null || b === null) return false;
  const [x, y] = [plain(a), plain(b)];
  return typeof x === 'number' && typeof y === 'number' ? Math.abs(x - y) <= within : x === y;
}

/** The work a reading comes from in the end, following who copied whom. @param {Disagreement} d @param {Reading} r */
function origin(d, r) {
  let at = r.ref;
  /** @type {string[]} */
  const seen = [];
  while (!seen.includes(at)) {
    seen.push(at);
    at = d.copies.find((c) => c.from === at)?.of ?? at;
  }
  // Two said to copy each other are one work, whichever is asked about.
  at = seen.slice(seen.indexOf(at)).sort()[0] ?? at;
  const last = d.values.find((v) => v.ref === at);
  // Two pages of one work are one source: the citation is compared without its page.
  return last ? (last.source ?? '') + '|' + (last.cited ?? '').replace(/,?\s*\(?(PDF )?pp?\. ?[\d ,-]+.*$/i, '').toLowerCase() : at;
}

/** The readings that give the figure chosen, one for each work that did not copy another. @param {Disagreement} d @returns {Reading[]} */
export function agreeing(d) {
  /** @type {Map<string, Reading>} */
  const works = new Map();
  for (const r of d.values) {
    if (!r.source && !r.cited) continue;
    if (sameFigure(r.value, d.choice, d.within) && !works.has(origin(d, r))) works.set(origin(d, r), r);
  }
  return [...works.values()];
}

/**
 * Whether an entry is settled, and by what; or what it still needs.
 * @param {Disagreement} d
 * @returns {{ ok: true, by: Decided['by'] } | { ok: false, needs: string[] }}
 */
export function settledBy(d) {
  if (d.choice === null) return { ok: false, needs: ['a choice'] };
  if (d.decided?.by === 'owner') {
    return d.decided.words?.trim() ? { ok: true, by: 'owner' } : { ok: false, needs: ["the owner's words"] };
  }
  const needs = [];
  if (agreeing(d).length < 2) needs.push('a second source that gives the figure chosen');
  if (!d.independent?.trim()) needs.push('why the sources that agree are independent');
  return needs.length ? { ok: false, needs } : { ok: true, by: 'sources' };
}

/** What the entry does not say. Counted, never filled in by guessing. @param {Disagreement} d @returns {string[]} */
export function gapsOf(d) {
  const other = d.values.some((v) => v.cited && v.value !== null && !sameFigure(v.value, d.choice, d.within));
  return [
    ...(d.choice === null ? ['the figure chosen'] : []),
    ...(other ? [] : ['a source for the other figure']),
    ...(d.values.some((v) => v.value === null) ? ['what a named source gives'] : []),
    ...(d.values.some((v) => v.cited && !v.page) ? ['a page'] : []),
    ...(d.values.some((v) => v.cited && !v.source) ? ['a row in the source list'] : []),
    ...(d.reason?.trim() ? [] : ['a reason']),
  ];
}

/**
 * Whether two sources, or a source and what Civgraph held, are known to give different figures.
 * An entry without this only records which sources a correction names.
 * @param {Disagreement} d
 */
export function knownToDiffer(d) {
  const all = [...d.values.map((v) => v.value), d.heldBefore ?? null].filter((v) => v !== null);
  return all.some((v) => !sameFigure(v, all[0] ?? null, d.within));
}

/**
 * Whether an entry may go from one state to another: the table, then the rule.
 * @param {Disagreement} d @param {string} to
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function checkDisagreementMove(d, to) {
  const known = DISAGREEMENT_STATE.states.find((s) => s === to);
  if (!known) return { ok: false, reason: `"${to}" is not a state (${DISAGREEMENT_STATE.states.join(', ')})` };
  if (!DISAGREEMENT_STATE.can(d.state, known)) return { ok: false, reason: `${d.state} -> ${to} is not allowed` };
  const rule = known === 'settled' ? settledBy(d) : null;
  return rule && !rule.ok ? { ok: false, reason: `${d.state} -> ${to}: it needs ${rule.needs.join(' and ')}` } : { ok: true };
}
