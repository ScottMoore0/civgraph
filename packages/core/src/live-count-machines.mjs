/**
 * Election night's states (owner decision O-D, 29 Nov 2026: built, not public), shared by the
 * operator's route that applies each count (packages/api/src/handlers/contributions/live-count.js,
 * through live-count.mjs applyLiveEvent) and the Elections app (site/apps/elections/state-machines.js
 * re-exports them), so the server and the page refuse the same moves.
 *
 *   LIVE_CONTEST   one contest: not started until its first count is in; counting while counts
 *                  arrive; declared once every seat is filled. The operator can reopen a declared
 *                  contest (a recount, a correction).
 *   LIVE_ELECTION  the election: open until the operator freezes it; frozen is final, and the
 *                  archive takes over.
 *
 * Tables over the shared helper (./state-machine.mjs). Tested: tests/unit/live-count.test.mjs and
 * ui-state-machines.test.mjs walk every move.
 */
import { defineMachine } from './state-machine.mjs';

export const LIVE_CONTEST = defineMachine({
  name: 'elections live contest',
  initial: 'not-started',
  transitions: {
    'not-started': ['counting', 'declared'],
    counting: ['counting', 'declared'],
    declared: ['counting', 'declared'],
  },
});

export const LIVE_ELECTION = defineMachine({
  name: 'elections live election',
  initial: 'open',
  transitions: { open: ['frozen'], frozen: [] },
});
