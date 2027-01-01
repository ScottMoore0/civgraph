// @ts-check
/**
 * How far a source of the holdings list (scripts/lib/holdings.mjs) has got towards the site, as one
 * table of allowed moves, each with its proof (owner, 25 Dec 2026).
 *
 *     not-held --> raw --> stored --> extracted --> checked --> live
 *                                         |            ^
 *                                         +-> cleaned -+
 *
 *   raw        downloaded: the file list with checksums, the date and address, the licence as read
 *   stored     two copies on different disks, or it can be downloaded again
 *   extracted  every row of what was taken from it names the source and the page
 *   checked    an error rate from a sample
 *   live       in a batch the owner approved, and the publish finished: the publish alone says so
 *
 * A source goes back from any stage to an earlier one, with the reason. `unknown` is only where old
 * rows stand; a move out of it needs the proof of the stage it goes to. "Used on the site" is not a
 * stage: it is worked out (npm run holdings:used).
 */
import { defineMachine } from '@civgraph/core/state-machine.mjs';

/** @typedef {'not-held' | 'raw' | 'stored' | 'extracted' | 'cleaned' | 'checked' | 'live' | 'unknown'} SourceStage */

export const SOURCE_STAGE = defineMachine(/** @type {import('@civgraph/core/state-machine.mjs').MachineSpec<SourceStage>} */ ({
  name: 'source stage',
  initial: 'not-held',
  transitions: {
    'not-held': ['raw'],
    raw: ['stored', 'not-held'],
    stored: ['extracted', 'raw', 'not-held'],
    extracted: ['cleaned', 'checked', 'stored', 'raw', 'not-held'],
    cleaned: ['checked', 'extracted', 'stored', 'raw', 'not-held'],
    checked: ['live', 'cleaned', 'extracted', 'stored', 'raw', 'not-held'],
    live: ['checked', 'cleaned', 'extracted', 'stored', 'raw', 'not-held'],
    unknown: ['not-held', 'raw', 'stored', 'extracted', 'cleaned', 'checked'],
  },
}));

/** The stages in order; `unknown` has no place in it. */
const ORDER = /** @type {readonly SourceStage[]} */ (['not-held', 'raw', 'stored', 'extracted', 'cleaned', 'checked', 'live']);

/**
 * What a move is judged on: the row as it would be after it, and what is worked out beside it.
 * @typedef {object} AuditQuality
 * @property {number} sample
 * @property {number} errors
 * @property {number} [population]           total record count when < MIN_AUDIT_SAMPLE (full-population audit)
 * @property {boolean} [fullPopulation]      explicit marker that every record in a <100 population was audited
 * @property {string} [overrideReason]       owner-approved waiver reason when sample/rate gate is waived
 * @property {string} [overrideBy]           must be 'owner' for an overrideReason to take effect
 */

/**
 * @typedef {object} StageFacts
 * @property {string} rights                 the row's rights.class
 * @property {string} replaceable
 * @property {string} secondCopy             worked out from its locations (second-copies.mjs)
 * @property {string} extracted              the row's stage.extracted
 * @property {{ manifest: string } | undefined} [download]
 * @property {AuditQuality | undefined} [quality]
 */

/** Minimum measured sample size required for `checked` unless full population < 100 is audited. */
export const MIN_AUDIT_SAMPLE = 100;
/** Strict upper bound on measured error rate (`errors / sample < 0.005`, i.e. < 0.5%). */
export const MAX_AUDIT_ERROR_RATE = 0.005;

/**
 * Judge whether a measured quality audit passes the `<0.5%` gate:
 *   - `sample >= 100`, or full population audited when total population `< 100`;
 *   - `errors / sample < 0.005` (strictly below 0.5%);
 *   - unless an explicit owner-approved `overrideReason` is recorded (`overrideBy === 'owner'`,
 *     or `moveBy === 'owner'`).
 * @param {AuditQuality | undefined} quality
 * @param {{ moveBy?: string, overrideReason?: string }} [ctx]
 * @returns {string | null}
 */
export function auditGateError(quality, ctx = {}) {
  if (!quality) return 'record its error rate first: the sample, the errors found and how';
  const { sample, errors, population, fullPopulation } = quality;
  if (!Number.isInteger(sample) || sample < 1) return `quality.sample (${String(sample)}) must be a positive integer`;
  if (!Number.isInteger(errors) || errors < 0 || errors > sample) return `quality.errors (${String(errors)}) must be an integer between 0 and sample (${sample})`;

  const overrideReason = (quality.overrideReason ?? ctx.overrideReason ?? '').trim();
  const overrideApprovedByOwner = Boolean(overrideReason) && (quality.overrideBy === 'owner' || ctx.moveBy === 'owner');
  if (overrideApprovedByOwner) return null;

  const isFullPop = fullPopulation === true
    || (typeof population === 'number' && Number.isInteger(population) && population > 0 && population < MIN_AUDIT_SAMPLE && sample >= population);
  if (sample < MIN_AUDIT_SAMPLE && !isFullPop) {
    return `sample of ${sample} is below the minimum ${MIN_AUDIT_SAMPLE} audit sample (audit the full population if <${MIN_AUDIT_SAMPLE}, or pass an owner-approved overrideReason)`;
  }

  const rate = errors / sample;
  if (rate >= MAX_AUDIT_ERROR_RATE) {
    return `measured error rate ${(rate * 100).toFixed(2)}% (${errors}/${sample}) fails the <0.5% audit gate (fix errors and re-audit, or pass an owner-approved overrideReason)`;
  }
  return null;
}

/** The proof each stage needs of the row itself: null when it is there. @type {Readonly<Partial<Record<SourceStage, (f: StageFacts) => string | null>>>} */
export const STAGE_PROOFS = Object.freeze({
  raw: (/** @type {StageFacts} */ f) => (f.download ? null : 'record its download first: date, address, file list with checksums, licence as read'),
  stored: (/** @type {StageFacts} */ f) => (f.secondCopy === 'yes' || f.replaceable === 'yes' ? null : `it has ${f.secondCopy === 'part' ? 'a second copy of only part' : 'no second copy'} and cannot wholly be downloaded again`),
  extracted: (/** @type {StageFacts} */ f) => (['part', 'all'].includes(f.extracted) ? null : 'stage.extracted says nothing has been taken from it'),
  checked: (/** @type {StageFacts} */ f) => auditGateError(f.quality),
  live: (/** @type {StageFacts} */ f) => (f.rights === 'public' || f.rights === 'facts-only' ? null : `its rights are ${f.rights}`),
});

/**
 * Whether a source may move: the table, who may make the move, a reason or proof in words, and the
 * proof the row itself must hold.
 * @param {string} from @param {string} to @param {StageFacts} facts
 * @param {{ by: string, proof: string, overrideReason?: string }} move
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function checkSourceMove(from, to, facts, { by, proof, overrideReason }) {
  const refuse = (/** @type {string} */ reason) => /** @type {const} */ ({ ok: false, reason: `${from} -> ${to}: ${reason}` });
  for (const s of [from, to]) if (!SOURCE_STAGE.states.includes(/** @type {SourceStage} */ (s))) return refuse(`"${s}" is not a stage (${SOURCE_STAGE.states.join(', ')})`);
  const [a, b] = /** @type {[SourceStage, SourceStage]} */ ([from, to]);
  if (!SOURCE_STAGE.can(a, b)) return refuse(`not allowed (from ${a}: ${SOURCE_STAGE.transitions[a].join(', ')})`);
  if (!proof.trim()) return refuse('say what proves it, or why it goes back');
  if ((b === 'live') !== (by === 'publish')) return refuse(b === 'live' ? 'only a finished publish makes a source live' : 'a publish only makes sources live');
  if (a !== 'unknown' && ORDER.indexOf(b) < ORDER.indexOf(a)) return { ok: true };
  const missing = b === 'checked'
    ? auditGateError(facts.quality, { moveBy: by, ...(overrideReason !== undefined ? { overrideReason } : {}) })
    : STAGE_PROOFS[b]?.(facts);
  return missing ? refuse(missing) : { ok: true };
}
