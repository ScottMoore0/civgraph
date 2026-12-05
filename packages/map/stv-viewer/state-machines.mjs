/**
 * The STV count viewer's state machines (architecture rule R7), as tables over the shared helper
 * (packages/core/src/state-machine.mjs). The viewer's classic scripts cannot import a module, so
 * the host page hands them VIEWER_MACHINES as globalThis.civgraphViewerMachines before it loads
 * them (packages/map/app/election-manager.js ensureElectionAnimationRuntime, beside
 * civgraphFormat and civgraphViewerColours). The unit test stv-viewer-machines.test.mjs walks every
 * move, the listed ones and the forbidden ones.
 */
import { defineMachine } from '@civgraph/core/state-machine.mjs';

/**
 * A forum (list) count's playback, in stages2.js animateForumElection. Stopped: the step and
 * restart buttons, a count marker, the last count, or a count of one round stop it. Playing: a
 * timer steps through the counts. Frozen: the pause button stopped it mid-frame, and play resumes
 * that frame first; window.__evAnimationPaused is true in this state only. Frozen never moves to
 * itself: the pause button plays when the count is frozen.
 */
export const FORUM_PLAYBACK = defineMachine({
  name: 'forum playback',
  initial: 'stopped',
  transitions: {
    stopped: ['stopped', 'playing', 'frozen'],
    playing: ['stopped', 'frozen'],
    frozen: ['stopped', 'playing'],
  },
});

/**
 * A results preview card put back after its animation stops, in animation_preview_manager.js
 * restorePreview. Idle until the first restore; restoring meanwhile (a second restore that
 * arrives then is ignored); then restored (the preview's nodes are back and its buttons work) or
 * empty (there was no preview to put back, so the container is hidden).
 */
export const PREVIEW_RESTORE = defineMachine({
  name: 'preview restore',
  initial: 'idle',
  transitions: {
    idle: ['restoring'],
    restoring: ['restored', 'empty'],
    restored: ['restoring'],
    empty: ['restoring'],
  },
});

/** What the host hands the classic scripts as globalThis.civgraphViewerMachines. */
export const VIEWER_MACHINES = Object.freeze({ forumPlayback: FORUM_PLAYBACK, previewRestore: PREVIEW_RESTORE });
