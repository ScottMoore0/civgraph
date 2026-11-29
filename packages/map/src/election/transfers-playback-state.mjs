/**
 * The SVG transfers view's playback (packages/map/src/stv-transfers.mjs): R7's table for the one
 * value with more than two states and several ways in (Play, Step, the slider, the keys, the end
 * of the count).
 *
 *   paused    a stage is shown at rest (the initial state; the slider, Previous and the keys land here)
 *   playing   stage after stage, each animated, until Pause or the last stage
 *   stepping  one stage animating after Next, then paused
 *   finished  the last stage at rest; Play starts again from the first
 *
 * Pure (the shared machine helper only).
 */
import { defineMachine } from '../../../core/src/state-machine.mjs';

/** @typedef {'paused' | 'playing' | 'stepping' | 'finished'} TransfersPlayback */

export const TRANSFERS_PLAYBACK = defineMachine({
  name: 'transfers playback',
  initial: /** @type {TransfersPlayback} */ ('paused'),
  transitions: /** @type {Record<TransfersPlayback, TransfersPlayback[]>} */ ({
    paused: ['playing', 'stepping', 'finished'],
    playing: ['paused', 'stepping', 'finished'],
    stepping: ['paused', 'playing', 'finished'],
    finished: ['paused', 'playing'],
  }),
});
