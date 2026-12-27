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
 * @typedef {object} StageFacts
 * @property {string} rights                 the row's rights.class
 * @property {string} replaceable
 * @property {string} secondCopy             worked out from its locations (second-copies.mjs)
 * @property {string} extracted              the row's stage.extracted
 * @property {{ manifest: string } | undefined} [download]
 * @property {{ sample: number, errors: number } | undefined} [quality]
 */

/** The proof each stage needs of the row itself: null when it is there. @type {Readonly<Partial<Record<SourceStage, (f: StageFacts) => string | null>>>} */
export const STAGE_PROOFS = Object.freeze({
  raw: (/** @type {StageFacts} */ f) => (f.download ? null : 'record its download first: date, address, file list with checksums, licence as read'),
  stored: (/** @type {StageFacts} */ f) => (f.secondCopy === 'yes' || f.replaceable === 'yes' ? null : `it has ${f.secondCopy === 'part' ? 'a second copy of only part' : 'no second copy'} and cannot wholly be downloaded again`),
  extracted: (/** @type {StageFacts} */ f) => (['part', 'all'].includes(f.extracted) ? null : 'stage.extracted says nothing has been taken from it'),
  checked: (/** @type {StageFacts} */ f) => (f.quality ? null : 'record its error rate first: the sample, the errors found and how'),
  live: (/** @type {StageFacts} */ f) => (f.rights === 'public' || f.rights === 'facts-only' ? null : `its rights are ${f.rights}`),
});

/**
 * Whether a source may move: the table, who may make the move, a reason or proof in words, and the
 * proof the row itself must hold.
 * @param {string} from @param {string} to @param {StageFacts} facts
 * @param {{ by: string, proof: string }} move
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function checkSourceMove(from, to, facts, { by, proof }) {
  const refuse = (/** @type {string} */ reason) => /** @type {const} */ ({ ok: false, reason: `${from} -> ${to}: ${reason}` });
  for (const s of [from, to]) if (!SOURCE_STAGE.states.includes(/** @type {SourceStage} */ (s))) return refuse(`"${s}" is not a stage (${SOURCE_STAGE.states.join(', ')})`);
  const [a, b] = /** @type {[SourceStage, SourceStage]} */ ([from, to]);
  if (!SOURCE_STAGE.can(a, b)) return refuse(`not allowed (from ${a}: ${SOURCE_STAGE.transitions[a].join(', ')})`);
  if (!proof.trim()) return refuse('say what proves it, or why it goes back');
  if ((b === 'live') !== (by === 'publish')) return refuse(b === 'live' ? 'only a finished publish makes a source live' : 'a publish only makes sources live');
  if (a !== 'unknown' && ORDER.indexOf(b) < ORDER.indexOf(a)) return { ok: true };
  const missing = STAGE_PROOFS[b]?.(facts);
  return missing ? refuse(missing) : { ok: true };
}
